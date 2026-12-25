import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as HistoryModule from '@/amazon-ads/get-change-history';
import type { ChangeHistoryEvent, GetChangeHistoryOptions, GetChangeHistoryResponse } from '@/amazon-ads/get-change-history';
import { advertiserAccount, changeHistorySyncState, entityChangeHistory } from '@/db/schema';
import type { TestDatabase } from '@/operations/testing/create-test-database';
import { jobExpirySeconds, runJob } from '@/operations/testing/fake-boss';
import { buildAdvertiserAccount, buildEntityChangeHistory } from '@/operations/testing/fixtures';
import './sync-change-history-for-account';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | TestDatabase }));
const getChangeHistory = vi.hoisted(() => vi.fn<(options: GetChangeHistoryOptions) => Promise<GetChangeHistoryResponse>>());

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});
vi.mock('@/jobs/boss', async () => ({ boss: (await import('@/operations/testing/fake-boss')).fakeBoss }));
vi.mock('@/jobs/account-access-gate', () => ({ gateAccountWork: async () => true }));
vi.mock('@/amazon-ads/get-change-history', async importOriginal => ({ ...(await importOriginal<typeof HistoryModule>()), getChangeHistory }));
vi.mock('@/amazon-ads/reauth', () => ({ refreshAccessToken: async () => 'test-token' }));

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const NOW = new Date('2026-08-20T18:00:00.000Z');
const YESTERDAY = '2026-08-19';
const TODAY = '2026-08-20';

describe('change history sync', () => {
    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        getChangeHistory.mockReset();
        const db = getDb();
        await db.delete(entityChangeHistory);
        await db.delete(changeHistorySyncState);
        await db.delete(advertiserAccount);
        await db.insert(advertiserAccount).values(buildAdvertiserAccount({ adsAccountId: ACCOUNT_ID, profileId: '1000000001' }));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it('keeps every change we recorded when Amazon returns nothing', async () => {
        await store(ourBudgetChange, streamStateChange, strategyChange, placementChange);
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [] });

        await sync();

        expect(await storedRows()).toEqual(before);
        expect(await reconciledDays()).toContain(YESTERDAY);
    });

    it('adds what only Amazon knows and keeps what Amazon leaves out', async () => {
        await store(ourBudgetChange, streamStateChange, strategyChange, placementChange);
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [budgetEvent], nextToken: 'page-2' }).mockResolvedValueOnce({ events: [bidEvent] });

        await sync();

        expect(getChangeHistory.mock.calls.map(([options]) => options.nextToken)).toEqual([undefined, 'page-2']);
        const after = await storedRows();
        expect(after).toEqual(expect.arrayContaining(before));
        expect(after.filter(row => row.source === 'change_history')).toMatchObject([{ entityId: TARGET_ID, eventType: 'bid_change', previousValue: '0.45', newValue: '0.6', localDate: YESTERDAY }]);
        expect(after).toHaveLength(before.length + 1);
    });

    it('keeps one record of a change that we, the Stream and Amazon all reported', async () => {
        await store(ourBidChange, stored({ ...ourBidChange, id: undefined, source: 'ams', newValue: '0.60', changedAt: new Date(bidEvent.timestamp) }));
        getChangeHistory.mockResolvedValueOnce({ events: [bidEvent] });

        await sync();

        expect(await storedRows()).toMatchObject([{ entityId: TARGET_ID, newValue: '0.6', source: 'bidbeacon' }]);
    });

    it('keeps the settings we recorded at creation, which Amazon reports only as CREATED', async () => {
        await store({ ...ourBidChange, previousValue: null }, stored({ ...ourBidChange, id: undefined, eventType: 'state_change', fieldName: 'state', previousValue: null, newValue: 'ENABLED' }));
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [{ ...bidEvent, changeType: 'CREATED', previousValue: null, newValue: 'CREATED' }] });

        await sync();

        expect(await storedRows()).toEqual(before);
    });

    it('keeps two changes to one entity on the same day, even back to the same value', async () => {
        await store(ourBidChange);
        getChangeHistory.mockResolvedValueOnce({
            events: [
                bidEvent,
                { ...bidEvent, previousValue: '0.6', newValue: '0.7', timestamp: bidEvent.timestamp + MINUTE },
                { ...bidEvent, previousValue: '0.7', timestamp: bidEvent.timestamp + 2 * MINUTE },
            ],
        });

        await sync();

        expect((await storedRows()).map(row => [row.newValue, row.source])).toEqual([
            ['0.6', 'bidbeacon'],
            ['0.7', 'change_history'],
            ['0.6', 'change_history'],
        ]);
    });

    it('matches a change that Amazon dates just before midnight and we date just after', async () => {
        const midnight = Date.parse('2026-08-20T07:00:00.000Z');
        await store({ ...ourBidChange, localDate: TODAY, changedAt: new Date(midnight + 2000) });
        getChangeHistory.mockResolvedValueOnce({ events: [{ ...bidEvent, timestamp: midnight - 1000 }] });

        await sync();

        expect((await storedRows()).map(row => [row.localDate, row.source])).toEqual([[TODAY, 'bidbeacon']]);
    });

    it('refreshes yesterday alone once older days are done, and still sees our record from just before midnight', async () => {
        const midnight = Date.parse('2026-08-19T07:00:00.000Z');
        const lastNight = new Date('2026-08-19T08:20:00.000Z');
        const days = Array.from({ length: 89 }, (...[, index]) => new Date(Date.parse(YESTERDAY) - index * DAY).toISOString().slice(0, 10));
        await getDb()
            .insert(changeHistorySyncState)
            .values(days.map(localDate => ({ accountId: ACCOUNT_ID, countryCode: 'US', localDate, reconciledAt: lastNight })));
        await store({ ...ourBidChange, localDate: '2026-08-18', changedAt: new Date(midnight - 500) });
        getChangeHistory.mockResolvedValueOnce({ events: [{ ...bidEvent, timestamp: midnight + 500 }] });

        await sync();

        expect(getChangeHistory.mock.calls[0]?.[0]).toMatchObject({ fromDate: midnight, toDate: midnight + DAY });
        expect((await storedRows()).map(row => [row.localDate, row.source])).toEqual([['2026-08-18', 'bidbeacon']]);
        const refreshed = (await getDb().select().from(changeHistorySyncState)).filter(row => row.reconciledAt > lastNight);
        expect(refreshed.map(row => row.localDate)).toEqual([YESTERDAY]);
    });

    it('stores more changes than one insert holds', async () => {
        getChangeHistory.mockResolvedValueOnce({ events: Array.from({ length: 1001 }, (...[, index]) => ({ ...bidEvent, entityId: String(index) })) });

        await sync();

        expect(await storedRows()).toHaveLength(1001);
    });

    it('gets through 11 pages in one run when Amazon refuses each page three times', async () => {
        const amazon = await vi.importActual<typeof HistoryModule>('@/amazon-ads/get-change-history');
        getChangeHistory.mockImplementation(amazon.getChangeHistory);
        vi.stubEnv('BIDBEACON_ADS_API_CLIENT_ID', 'test-client');
        const requestedPages: number[] = [];
        vi.stubGlobal('fetch', async (...[, options]: [string, { body: string }]) => {
            const page = Number((JSON.parse(options.body) as { nextToken?: string }).nextToken ?? 1);
            requestedPages.push(page);
            if (requestedPages.filter(requested => requested === page).length <= 3) {
                return new Response('', { status: 429 });
            }
            return Response.json({ events: [{ ...bidEvent, entityId: String(page) }], nextToken: page < 11 ? String(page + 1) : undefined });
        });
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });

        let isRunning = true;
        const run = sync().finally(() => {
            isRunning = false;
        });
        while (isRunning) {
            await vi.advanceTimersByTimeAsync(1000);
        }
        await run;

        expect(requestedPages).toHaveLength(44);
        expect(await storedRows()).toHaveLength(11);
        expect(Date.now() - NOW.getTime()).toBeLessThan(jobExpirySeconds('sync-change-history-for-account') * 1000);
    });

    it('leaves stored rows alone when a later page fails, and finishes on the next run', async () => {
        await store(ourBudgetChange, streamStateChange);
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [bidEvent], nextToken: 'page-2' }).mockRejectedValueOnce(new Error('Failed to fetch change history: 500'));

        await expect(sync()).rejects.toThrow('500');
        expect(await storedRows()).toEqual(before);
        expect(await reconciledDays()).toEqual([]);

        getChangeHistory.mockResolvedValueOnce({ events: [bidEvent] });
        await sync();
        expect((await storedRows()).map(row => row.source)).toEqual(['ams', 'bidbeacon', 'change_history']);
    });

    it('gives the same rows when a day is synced again', async () => {
        await store(ourBudgetChange, ourBidChange, streamStateChange, strategyChange);
        const events = [budgetEvent, bidEvent, { ...bidEvent, previousValue: '0.6', newValue: '0.7', timestamp: bidEvent.timestamp + MINUTE }];
        getChangeHistory.mockResolvedValue({ events });
        await sync();
        const first = await storedRows();

        await getDb().delete(changeHistorySyncState);
        await sync();

        expect(first).toHaveLength(5);
        expect(await storedRows()).toEqual(first);
    });

    it('leaves today, other accounts and other countries alone', async () => {
        await store(
            stored({ ...ourBidChange, id: undefined, localDate: TODAY, changedAt: new Date('2026-08-20T15:00:00.000Z') }),
            stored({ ...ourBidChange, id: undefined, accountId: 'amzn1.ads-account.g.other' }),
            stored({ ...ourBidChange, id: undefined, countryCode: 'CA' }),
            stored({ ...ourBidChange, id: undefined, countryCode: 'CA', source: 'ams' })
        );
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [bidEvent, { ...bidEvent, newValue: '0.9', timestamp: NOW.getTime() - MINUTE }] });

        await sync();

        const after = await storedRows();
        expect(after).toEqual(expect.arrayContaining(before));
        expect(after).toHaveLength(before.length + 1);
        expect(after.filter(row => row.source === 'change_history')).toMatchObject([{ accountId: ACCOUNT_ID, countryCode: 'US', localDate: YESTERDAY }]);
    });
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CAMPAIGN_ID = '100000000000001';
const TARGET_ID = '400000000000001';

const budgetEvent: ChangeHistoryEvent = {
    changeType: 'BUDGET_AMOUNT',
    entityId: CAMPAIGN_ID,
    entityType: 'CAMPAIGN',
    metadata: { campaignBudgetType: 'DAILY_BUDGET' },
    previousValue: '10.0',
    newValue: '12.50',
    timestamp: Date.parse('2026-08-19T16:00:00.000Z'),
};

const bidEvent: ChangeHistoryEvent = {
    changeType: 'BID_AMOUNT',
    entityId: TARGET_ID,
    entityType: 'KEYWORD',
    metadata: { campaignId: '100000000000001', adGroupId: '200000000000001', keyword: 'deck the palms', keywordType: 'KEYWORD_EXACT' },
    previousValue: '0.45',
    newValue: '0.6',
    timestamp: Date.parse('2026-08-20T06:30:00.000Z'),
};

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};

const stored = (overrides: Parameters<typeof buildEntityChangeHistory>[0]) =>
    buildEntityChangeHistory({ accountId: ACCOUNT_ID, localDate: YESTERDAY, changedAt: new Date('2026-08-19T15:00:00.000Z'), ...overrides });

const ourBudgetChange = stored({
    entityId: CAMPAIGN_ID,
    entityType: 'campaign',
    eventType: 'budget_change',
    fieldName: 'budgetAmount',
    previousValue: '10',
    newValue: '12.5',
    source: 'bidbeacon',
    changedAt: new Date(budgetEvent.timestamp + 1500),
});
const ourBidChange = stored({
    entityId: TARGET_ID,
    entityType: 'target',
    eventType: 'bid_change',
    fieldName: 'bidAmount',
    previousValue: '0.45',
    newValue: '0.6',
    source: 'bidbeacon',
    changedAt: new Date(bidEvent.timestamp + 1500),
});
const streamStateChange = stored({ entityId: '200000000000001', source: 'ams' });
const strategyChange = stored({
    entityId: CAMPAIGN_ID,
    entityType: 'campaign',
    eventType: 'bid_change',
    fieldName: 'bidStrategy',
    previousValue: 'FIXED',
    newValue: 'DYNAMIC_DOWN_ONLY',
    source: 'bidbeacon',
});
const placementChange = stored({
    entityId: CAMPAIGN_ID,
    entityType: 'campaign',
    eventType: 'bid_change',
    fieldName: 'placementBidAdjustments',
    previousValue: '{}',
    newValue: '{"TOP_OF_SEARCH":20}',
    source: 'bidbeacon',
});

const store = async (...rows: Array<typeof entityChangeHistory.$inferInsert>) => {
    await getDb().insert(entityChangeHistory).values(rows);
};

const sync = () => runJob('sync-change-history-for-account', { accountId: ACCOUNT_ID, countryCode: 'US' });

const storedRows = async () => getDb().select().from(entityChangeHistory).orderBy(asc(entityChangeHistory.changedAt), asc(entityChangeHistory.id));

const reconciledDays = async () => (await getDb().select().from(changeHistorySyncState)).map(row => row.localDate);
