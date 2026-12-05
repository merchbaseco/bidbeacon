// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import { asc } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportDatasetMetadata } from '@/db/schema';
import { buildReportDatasetMetadata } from '@/operations/testing/fixtures';
import { parkExpiredSearchTermRows } from './park-expired-search-term-rows';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});
vi.mock('@/utils/events', () => ({ emitEvent: vi.fn() }));

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const NOW = new Date('2026-12-05T18:00:00.000Z');
const DUE = new Date('2026-12-05T17:00:00.000Z');

describe('parkExpiredSearchTermRows', () => {
    beforeEach(async () => {
        await getDb().delete(reportDatasetMetadata);
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it('retires a never-created search-term date that aged past day 65 and keeps it as coverage evidence', async () => {
        await getDb()
            .insert(reportDatasetMetadata)
            .values([
                row('2026-09-30', { status: 'missing' }),
                row('2026-09-29', { status: 'error', error: 'Amazon rejected the date' }),
                row('2026-09-28', { status: 'completed', lastProcessedReportId: 'done', lastReportCreatedAt: new Date('2026-09-29T08:00:00.000Z') }),
                row('2026-09-27', { status: 'fetching', reportId: 'in-flight' }),
                row('2026-09-26', { status: 'missing', refreshing: true }),
                row('2026-10-02', { status: 'missing' }),
                row('2026-09-25', { status: 'missing', entityType: 'target' }),
            ]);

        expect(await parkExpiredSearchTermRows(ACCOUNT_ID, 'US', NOW, 'America/Los_Angeles')).toBe(3);
        expect(await parkExpiredSearchTermRows(ACCOUNT_ID, 'US', NOW, 'America/Los_Angeles')).toBe(0);

        const rows = await getDb().select().from(reportDatasetMetadata).orderBy(asc(reportDatasetMetadata.periodStart));
        expect(rows.map(stored => [stored.entityType, stored.periodStart.toISOString().slice(0, 10), stored.status, stored.nextRefreshAt?.toISOString() ?? null])).toEqual([
            ['target', '2026-09-25', 'missing', DUE.toISOString()],
            ['search_term', '2026-09-26', 'missing', DUE.toISOString()],
            ['search_term', '2026-09-27', 'fetching', DUE.toISOString()],
            ['search_term', '2026-09-28', 'completed', null],
            ['search_term', '2026-09-29', 'expired', null],
            ['search_term', '2026-09-30', 'expired', null],
            ['search_term', '2026-10-02', 'missing', DUE.toISOString()],
        ]);
    });
});

const row = (date: string, overrides: Partial<NonNullable<Parameters<typeof buildReportDatasetMetadata>[0]>>) =>
    buildReportDatasetMetadata({
        accountId: ACCOUNT_ID,
        countryCode: 'US',
        periodStart: new Date(`${date}T07:00:00.000Z`),
        aggregation: 'daily',
        entityType: 'search_term',
        refreshing: false,
        nextRefreshAt: DUE,
        reportId: null,
        lastReportCreatedAt: null,
        lastProcessedReportId: null,
        ...overrides,
    });

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};
