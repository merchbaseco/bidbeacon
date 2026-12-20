// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import { gzipSync } from 'node:zlib';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hourlyTargetReportConfig } from '@/config/reports/hourly-target';
import { finalHourlyReport, performanceHourly, reportDatasetMetadata, target } from '@/db/schema';
import { buildPerformanceHourly, buildReportDatasetMetadata, buildTarget } from '@/operations/testing/fixtures';
import { handleHourlyTarget } from './hourly-target';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const REPORT_UID = '00000000-0000-4000-8000-0000000000e1';
// Dec 14, 2026 in America/Los_Angeles, the date the interim report emptied.
const PERIOD_START = new Date('2026-12-14T08:00:00.000Z');
const INTERIM_CREATED_AT = new Date('2026-12-16T05:00:27.421Z');
const DAY_3_CREATED_AT = new Date('2026-12-17T08:22:08.218Z');
const FINAL_CREATED_AT = new Date('2026-12-21T08:22:08.218Z');

// Dec 14 17:00, 18:00 and 19:00 PT, with the production Stream totals for those hours.
const STREAM_HOURS = [
    { hour: 17, bucketStart: '2026-12-15T01:00:00.000Z', impressions: 21_300, clicks: 128, spend: 44.19 },
    { hour: 18, bucketStart: '2026-12-15T02:00:00.000Z', impressions: 24_593, clicks: 160, spend: 53.83 },
    { hour: 19, bucketStart: '2026-12-15T03:00:00.000Z', impressions: 22_835, clicks: 145, spend: 50.46 },
];

describe('handleHourlyTarget interim hours', () => {
    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(INTERIM_CREATED_AT);
        const db = getDb();
        await db.delete(performanceHourly);
        await db.delete(finalHourlyReport);
        await db.delete(reportDatasetMetadata);
        await db.delete(target);
        await db
            .insert(target)
            .values(buildTarget({ id: 'row-1', targetId: 'target-1', adGroupId: 'ad-group-1', targetKeyword: 'christmas palm', targetAsin: null, targetMatchType: 'EXACT', targetType: 'KEYWORD' }));
        await db.insert(reportDatasetMetadata).values(buildReportDatasetMetadata({ uid: REPORT_UID, accountId: ACCOUNT_ID, periodStart: PERIOD_START, aggregation: 'hourly' }));
        await db.insert(performanceHourly).values(STREAM_HOURS.map(stream => stored(stream)));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        await testDatabase.current?.close();
    });

    it('keeps Stream for the hours an interim report returns with impressions but no clicks or spend', async () => {
        stubReport([
            reportRow({ hour: 17, impressions: 21_310, clicks: 129, spend: 44.61 }),
            reportRow({ hour: 18, impressions: 24_400, clicks: 0, spend: 0 }),
            reportRow({ hour: 19, impressions: 22_700, clicks: 0, spend: 0 }),
        ]);

        const result = await handleHourlyTarget(input(INTERIM_CREATED_AT));

        expect(result).toMatchObject({ successCount: 3, changedCount: 1, errorCount: 0, rowsProcessed: 3 });
        expect(result.heldHours).toEqual([
            { bucketStart: '2026-12-15T02:00:00.000Z', report: { clicks: 0, spend: 0 }, stored: { clicks: 160, spend: 53.83 } },
            { bucketStart: '2026-12-15T03:00:00.000Z', report: { clicks: 0, spend: 0 }, stored: { clicks: 145, spend: 50.46 } },
        ]);
        expect(await hours()).toEqual([
            [17, 21_310, 129, '44.61'],
            [18, 24_593, 160, '53.83'],
            [19, 22_835, 145, '50.46'],
        ]);
    });

    it('still holds hours the day-3 report would lower, and records no final report', async () => {
        vi.setSystemTime(DAY_3_CREATED_AT);
        stubReport([
            reportRow({ hour: 17, impressions: 21_300, clicks: 128, spend: 44.19 }),
            reportRow({ hour: 18, impressions: 24_593, clicks: 160, spend: 53.83 }),
            reportRow({ hour: 19, impressions: 22_700, clicks: 0, spend: 0 }),
        ]);

        const result = await handleHourlyTarget(input(DAY_3_CREATED_AT));

        expect(result.heldHours).toEqual([{ bucketStart: '2026-12-15T03:00:00.000Z', report: { clicks: 0, spend: 0 }, stored: { clicks: 145, spend: 50.46 } }]);
        expect(await hours()).toContainEqual([19, 22_835, 145, '50.46']);
        expect(await finalReports()).toEqual([]);
    });

    it('mirrors the day-7 report exactly, including a drop Amazon still reports, and records it as final', async () => {
        vi.setSystemTime(FINAL_CREATED_AT);
        stubReport([
            reportRow({ hour: 17, impressions: 21_300, clicks: 127, spend: 43.81 }),
            reportRow({ hour: 18, impressions: 24_593, clicks: 160, spend: 53.83 }),
            reportRow({ hour: 19, impressions: 22_700, clicks: 0, spend: 0 }),
        ]);

        const result = await handleHourlyTarget(input(FINAL_CREATED_AT));

        expect(result.heldHours).toEqual([]);
        expect(await hours()).toEqual([
            [17, 21_300, 127, '43.81'],
            [18, 24_593, 160, '53.83'],
            [19, 22_700, 0, '0.00'],
        ]);
        expect(await finalReports()).toEqual([{ bucketDate: '2026-12-14', reportCreatedAt: FINAL_CREATED_AT }]);
    });

    it('does not record a final report that had rows it could not parse', async () => {
        vi.setSystemTime(FINAL_CREATED_AT);
        stubReport([reportRow({ hour: 17, impressions: 21_300, clicks: 127, spend: 43.81 }), { ...reportRow({ hour: 18, impressions: 1, clicks: 0, spend: 0 }), 'target.value': 'unknown target' }]);

        const result = await handleHourlyTarget(input(FINAL_CREATED_AT));

        expect(result.errorCount).toBe(1);
        expect(await finalReports()).toEqual([]);
    });

    it('lets a later interim report fill the hour once Amazon has the clicks', async () => {
        stubReport([reportRow({ hour: 18, impressions: 24_600, clicks: 161, spend: 54.2 })]);

        const result = await handleHourlyTarget(input(INTERIM_CREATED_AT));

        expect(result.heldHours).toEqual([]);
        expect(await hours()).toContainEqual([18, 24_600, 161, '54.20']);
    });

    it('treats a report without a creation time as interim', async () => {
        stubReport([reportRow({ hour: 18, impressions: 24_400, clicks: 0, spend: 0 })]);

        const result = await handleHourlyTarget(input(null));

        expect(result.heldHours).toHaveLength(1);
        expect(await hours()).toContainEqual([18, 24_593, 160, '53.83']);
    });
});

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};

const input = (reportCreatedAt: Date | null) => ({
    reportUid: REPORT_UID,
    accountId: ACCOUNT_ID,
    periodStart: PERIOD_START,
    reportCreatedAt,
    reportConfig: hourlyTargetReportConfig,
    countryCode: 'US',
    reportUrl: 'https://reports.example.test/hourly.json.gz',
});

const stored = (stream: (typeof STREAM_HOURS)[number]) =>
    buildPerformanceHourly({
        accountId: ACCOUNT_ID,
        bucketStart: new Date(stream.bucketStart),
        bucketDate: '2026-12-14',
        bucketHour: stream.hour,
        adGroupId: 'ad-group-1',
        adId: 'ad-1',
        entityType: 'target',
        entityId: 'target-1',
        impressions: stream.impressions,
        clicks: stream.clicks,
        spend: stream.spend.toFixed(2),
        sales: '0.00',
        purchases: 0,
    });

const reportRow = (row: { hour: number; impressions: number; clicks: number; spend: number }) => ({
    'date.value': '2026-12-14',
    'hour.value': String(row.hour),
    'budgetCurrency.value': 'USD',
    'campaign.id': 'campaign-1',
    'campaign.name': 'Christmas - ALL',
    'adGroup.id': 'ad-group-1',
    'adGroup.name': 'Ad group',
    'ad.id': 'ad-1',
    'target.value': 'christmas palm',
    'target.matchType': 'EXACT',
    'metric.impressions': row.impressions,
    'metric.clicks': row.clicks,
    'metric.purchases': 0,
    'metric.sales': 0,
    'metric.totalCost': row.spend,
});

const stubReport = (reportRows: unknown[]) => {
    const body = gzipSync(Buffer.from(JSON.stringify(reportRows)));
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body))
    );
};

const hours = async () =>
    (
        await getDb()
            .select()
            .from(performanceHourly)
            .where(and(eq(performanceHourly.accountId, ACCOUNT_ID), eq(performanceHourly.bucketDate, '2026-12-14')))
            .orderBy(asc(performanceHourly.bucketStart))
    ).map(row => [row.bucketHour, row.impressions, row.clicks, row.spend]);

const finalReports = async () =>
    getDb().select({ bucketDate: finalHourlyReport.bucketDate, reportCreatedAt: finalHourlyReport.reportCreatedAt }).from(finalHourlyReport).where(eq(finalHourlyReport.accountId, ACCOUNT_ID));
