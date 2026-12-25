import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeHistoryEvent, GetChangeHistoryOptions, GetChangeHistoryResponse } from '@/amazon-ads/get-change-history';
import { advertiserAccount, changeHistorySyncState, entityChangeHistory } from '@/db/schema';
import { runJob } from '@/operations/testing/fake-boss';
import { buildAdvertiserAccount, buildEntityChangeHistory } from '@/operations/testing/fixtures';
import './sync-change-history-for-account';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));
const getChangeHistory = vi.hoisted(() => vi.fn<(options: GetChangeHistoryOptions) => Promise<GetChangeHistoryResponse>>());

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});
vi.mock('@/jobs/boss', async () => ({ boss: (await import('@/operations/testing/fake-boss')).fakeBoss }));
vi.mock('@/jobs/account-access-gate', () => ({ gateAccountWork: async () => true }));
vi.mock('@/amazon-ads/get-change-history', () => ({ DEFAULT_CHANGE_HISTORY_EVENT_TYPES: {}, getChangeHistory }));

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
        await db
            .insert(entityChangeHistory)
            .values([
                stored({ entityId: 'own-budget-change', eventType: 'budget_change', fieldName: 'budgetAmount', source: 'bidbeacon', changedAt: new Date('2026-08-19T15:00:01.500Z') }),
                stored({ entityId: 'stream-state-change', source: 'ams' }),
                stored({ entityId: 'older-amazon-answer', source: 'change_history' }),
                stored({ entityId: 'changed-today', source: 'bidbeacon', localDate: TODAY, changedAt: new Date('2026-08-20T15:00:00.000Z') }),
                stored({ entityId: 'other-account', accountId: 'amzn1.ads-account.g.other', source: 'bidbeacon' }),
            ]);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it("replaces a finished day with Amazon's answer and leaves today and other accounts alone", async () => {
        getChangeHistory.mockResolvedValueOnce({ events: [budgetEvent], nextToken: 'page-2' }).mockResolvedValueOnce({ events: [bidEvent] });

        await sync();

        expect(getChangeHistory.mock.calls.map(([options]) => options.nextToken)).toEqual([undefined, 'page-2']);
        expect(await storedRows()).toEqual([
            [YESTERDAY, 'other-account', 'state_change', 'PAUSED', 'ENABLED', 'bidbeacon'],
            [YESTERDAY, '100000000000001', 'budget_change', '10', '12.5', 'change_history'],
            [YESTERDAY, '400000000000001', 'bid_change', '0.45', '0.6', 'change_history'],
            [TODAY, 'changed-today', 'state_change', 'PAUSED', 'ENABLED', 'bidbeacon'],
        ]);
    });

    it('leaves stored rows alone when Amazon fails, and rebuilds the day on the next run', async () => {
        const before = await storedRows();
        getChangeHistory.mockResolvedValueOnce({ events: [budgetEvent], nextToken: 'page-2' }).mockRejectedValueOnce(new Error('Failed to fetch change history: 500'));

        await expect(sync()).rejects.toThrow('500');
        expect(await storedRows()).toEqual(before);

        getChangeHistory.mockResolvedValueOnce({ events: [budgetEvent] });
        await sync();
        expect((await storedRows()).map(row => row[1])).toEqual(['other-account', '100000000000001', 'changed-today']);
    });
});

const budgetEvent: ChangeHistoryEvent = {
    changeType: 'BUDGET_AMOUNT',
    entityId: '100000000000001',
    entityType: 'CAMPAIGN',
    metadata: { campaignBudgetType: 'DAILY_BUDGET' },
    previousValue: '10',
    newValue: '12.5',
    timestamp: Date.parse('2026-08-19T16:00:00.000Z'),
};

const bidEvent: ChangeHistoryEvent = {
    changeType: 'BID_AMOUNT',
    entityId: '400000000000001',
    entityType: 'KEYWORD',
    metadata: { campaignId: '100000000000001', adGroupId: '200000000000001', keyword: 'deck the palms', keywordType: 'EXACT' },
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

const sync = () => runJob('sync-change-history-for-account', { accountId: ACCOUNT_ID, countryCode: 'US' });

const storedRows = async () =>
    (await getDb().select().from(entityChangeHistory).orderBy(asc(entityChangeHistory.changedAt), asc(entityChangeHistory.entityId))).map(row => [
        row.localDate,
        row.entityId,
        row.eventType,
        row.previousValue,
        row.newValue,
        row.source,
    ]);
