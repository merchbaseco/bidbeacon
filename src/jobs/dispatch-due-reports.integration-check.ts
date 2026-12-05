// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advertiserAccount, reportDatasetMetadata, reportSourceControl } from '@/db/schema';
import { buildAdvertiserAccount, buildReportDatasetMetadata } from '@/operations/testing/fixtures';
import { dispatchAccountDueReports } from './dispatch-due-reports';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));
const emitMock = vi.hoisted(() => vi.fn(async (job: { entityType: string; aggregation: string; timestamp: string }) => (job ? 'job-id' : null)));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});

vi.mock('@/jobs/boss', () => {
    const job = { schedule: () => job, input: () => job, options: () => job, work: () => job };
    return { boss: { createJob: () => job } };
});

vi.mock('./update-report-status', () => ({ updateReportStatusJob: { emit: emitMock } }));
vi.mock('@/utils/events', () => ({ emitEvent: vi.fn() }));

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const OTHER_ACCOUNT_ID = 'amzn1.ads-account.g.other';
const NOW = new Date('2026-12-05T18:00:00.000Z');
const DUE = new Date('2026-12-05T17:00:00.000Z');

describe('dispatchAccountDueReports', () => {
    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        emitMock.mockClear();
        await getDb().delete(reportDatasetMetadata);
        await getDb().delete(reportSourceControl);
        await getDb().delete(advertiserAccount);
        await getDb()
            .insert(advertiserAccount)
            .values([
                buildAdvertiserAccount({ id: '00000000-0000-4000-8000-0000000000a1', adsAccountId: ACCOUNT_ID, countryCode: 'US', enabled: true }),
                buildAdvertiserAccount({ id: '00000000-0000-4000-8000-0000000000a2', adsAccountId: OTHER_ACCOUNT_ID, countryCode: 'US', enabled: true }),
            ]);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it('dispatches target reports exactly as before: every due in-flight report plus the newest due new report', async () => {
        await insertRows([
            row('target', '2026-11-30', { reportId: 'polling-1' }),
            row('target', '2026-11-29', { reportId: 'polling-2' }),
            row('target', '2026-12-02', { reportId: null }),
            row('target', '2026-12-03', { reportId: null }),
            row('target', '2026-12-04', { reportId: null, nextRefreshAt: new Date('2099-01-01T00:00:00.000Z') }),
            row('target', '2026-12-01', { reportId: null, aggregation: 'hourly' }),
        ]);

        expect(await dispatchAccountDueReports(ACCOUNT_ID, 'US')).toEqual({ claimedCount: 3 });
        expect(emitted()).toEqual([
            ['target', 'daily', '2026-11-30'],
            ['target', 'daily', '2026-11-29'],
            ['target', 'daily', '2026-12-03'],
        ]);
        expect(emitMock.mock.calls[0]?.[0]).toEqual({
            accountId: ACCOUNT_ID,
            countryCode: 'US',
            timestamp: localStart('2026-11-30').toISOString(),
            aggregation: 'daily',
            entityType: 'target',
            claimed: true,
        });
    });

    it('waits for a target report that is still being created before claiming another target report', async () => {
        await insertRows([row('target', '2026-12-01', { reportId: null, refreshing: true }), row('target', '2026-12-03', { reportId: null })]);

        expect(await dispatchAccountDueReports(ACCOUNT_ID, 'US')).toEqual({ claimedCount: 0 });
    });

    it('offers no new search-term report while a target report is due, but still polls in-flight search terms', async () => {
        await insertRows([row('target', '2026-12-03', { reportId: null }), row('search_term', '2026-12-03', { reportId: null }), row('search_term', '2026-11-20', { reportId: 'st-polling' })]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');

        expect(emitted()).toEqual([
            ['target', 'daily', '2026-12-03'],
            ['search_term', 'daily', '2026-11-20'],
        ]);
    });

    it('offers no new search-term report while a target report is being created', async () => {
        await insertRows([row('target', '2026-12-03', { reportId: null, refreshing: true }), row('search_term', '2026-12-03', { reportId: null })]);

        expect(await dispatchAccountDueReports(ACCOUNT_ID, 'US')).toEqual({ claimedCount: 0 });
    });

    it('claims the newest due search-term date when no target report is due or being created', async () => {
        await insertRows([
            row('target', '2026-11-30', { reportId: 'target-polling' }),
            row('target', '2026-12-03', { reportId: null, nextRefreshAt: new Date('2099-01-01T00:00:00.000Z') }),
            row('search_term', '2026-10-05', { reportId: null }),
            row('search_term', '2026-12-03', { reportId: null }),
        ]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');

        expect(emitted()).toEqual([
            ['target', 'daily', '2026-11-30'],
            ['search_term', 'daily', '2026-12-03'],
        ]);
    });

    it('creates one search-term report at a time per account', async () => {
        await insertRows([row('search_term', '2026-12-02', { reportId: null, refreshing: true }), row('search_term', '2026-12-03', { reportId: null })]);

        expect(await dispatchAccountDueReports(ACCOUNT_ID, 'US')).toEqual({ claimedCount: 0 });
    });

    it("keeps target creates first across accounts: another account's due or about-to-be-due target create holds back new search terms", async () => {
        await insertRows([
            row('search_term', '2026-12-03', { reportId: null }),
            row('search_term', '2026-11-20', { reportId: 'st-polling' }),
            row('target', '2026-12-03', { accountId: OTHER_ACCOUNT_ID, reportId: null, nextRefreshAt: new Date(NOW.getTime() + 3 * 60 * 1000) }),
        ]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');
        expect(emitted()).toEqual([['search_term', 'daily', '2026-11-20']]);

        // A target create claimed and waiting for its slot on another account also holds them back.
        await getDb().delete(reportDatasetMetadata);
        emitMock.mockClear();
        await insertRows([row('search_term', '2026-12-03', { reportId: null }), row('target', '2026-12-02', { accountId: OTHER_ACCOUNT_ID, reportId: null, refreshing: true })]);
        await dispatchAccountDueReports(ACCOUNT_ID, 'US');
        expect(emitted()).toEqual([]);
    });

    it('ignores target work that is far off, in flight, or on disabled accounts when offering search terms', async () => {
        await getDb()
            .insert(advertiserAccount)
            .values(buildAdvertiserAccount({ id: '00000000-0000-4000-8000-0000000000a3', adsAccountId: 'amzn1.ads-account.g.disabled', countryCode: 'US', enabled: false }));
        await insertRows([
            row('search_term', '2026-12-03', { reportId: null }),
            row('target', '2026-12-03', { accountId: OTHER_ACCOUNT_ID, reportId: null, nextRefreshAt: new Date(NOW.getTime() + 2 * 60 * 60 * 1000) }),
            row('target', '2026-12-02', { accountId: OTHER_ACCOUNT_ID, reportId: 'target-polling', nextRefreshAt: new Date(NOW.getTime() + 60 * 1000) }),
            row('target', '2026-12-01', { accountId: 'amzn1.ads-account.g.disabled', reportId: null }),
        ]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');

        expect(emitted()).toEqual([['search_term', 'daily', '2026-12-03']]);
    });

    it("never offers a new search-term report for a date past Amazon's 65-day window, but still polls one in flight", async () => {
        await insertRows([row('search_term', '2026-09-30', { reportId: null }), row('search_term', '2026-09-29', { reportId: 'st-old-polling' })]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');
        expect(emitted()).toEqual([['search_term', 'daily', '2026-09-29']]);

        await getDb().delete(reportDatasetMetadata);
        emitMock.mockClear();
        await insertRows([row('search_term', '2026-09-30', { reportId: null }), row('search_term', '2026-10-02', { reportId: null })]);
        await dispatchAccountDueReports(ACCOUNT_ID, 'US');
        expect(emitted()).toEqual([['search_term', 'daily', '2026-10-02']]);
    });

    it('stops new search-term reports when the source is switched off, leaving target and in-flight polling alone', async () => {
        await getDb().insert(reportSourceControl).values({ accountId: ACCOUNT_ID, entityType: 'search_term', enabled: false });
        await insertRows([
            row('target', '2026-11-30', { reportId: 'target-polling' }),
            row('search_term', '2026-12-03', { reportId: null }),
            row('search_term', '2026-11-20', { reportId: 'st-polling' }),
        ]);

        await dispatchAccountDueReports(ACCOUNT_ID, 'US');

        expect(emitted()).toEqual([
            ['target', 'daily', '2026-11-30'],
            ['search_term', 'daily', '2026-11-20'],
        ]);
    });
});

type Overrides = Partial<NonNullable<Parameters<typeof buildReportDatasetMetadata>[0]>>;

const row = (entityType: 'target' | 'search_term', date: string, overrides: Overrides) =>
    buildReportDatasetMetadata({
        accountId: ACCOUNT_ID,
        countryCode: 'US',
        periodStart: localStart(date),
        aggregation: 'daily',
        entityType,
        status: overrides.reportId ? 'fetching' : 'missing',
        refreshing: false,
        nextRefreshAt: DUE,
        lastReportCreatedAt: null,
        lastProcessedReportId: null,
        ...overrides,
    });

const insertRows = async (rows: ReturnType<typeof row>[]) => {
    await getDb().insert(reportDatasetMetadata).values(rows);
};

const emitted = () => emitMock.mock.calls.map(([job]) => [job.entityType, job.aggregation, new Date(new Date(job.timestamp).getTime() - 8 * 60 * 60 * 1000).toISOString().slice(0, 10)]);

const localStart = (date: string) => new Date(`${date}T08:00:00.000Z`);

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};
