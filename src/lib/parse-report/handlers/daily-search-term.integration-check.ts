// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import { gzipSync } from 'node:zlib';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { dailySearchTermReportConfig } from '@/config/reports/daily-search-term';
import { ad, performanceDaily, reportDatasetMetadata, searchTermDaily, target } from '@/db/schema';
import { buildAd, buildReportDatasetMetadata, buildTarget } from '@/operations/testing/fixtures';
import { handleDailySearchTerm } from './daily-search-term';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const REPORT_UID = '00000000-0000-4000-8000-0000000000e1';
const PERIOD_START = new Date('2026-12-03T08:00:00.000Z');

describe('handleDailySearchTerm', () => {
    beforeEach(async () => {
        const db = getDb();
        await db.delete(searchTermDaily);
        await db.delete(performanceDaily);
        await db.delete(reportDatasetMetadata);
        await db.delete(target);
        await db.delete(ad);
        await db
            .insert(target)
            .values([
                buildTarget({ id: 'row-1', targetId: 'target-loose', adGroupId: 'omni-1', targetKeyword: null, targetAsin: null, targetMatchType: 'SEARCH_LOOSE_MATCH', targetType: 'AUTO' }),
                buildTarget({ id: 'row-2', targetId: 'target-kw', adGroupId: 'omni-1', targetKeyword: 'hamster shirt', targetAsin: null, targetMatchType: 'EXACT', targetType: 'KEYWORD' }),
            ]);
        await db
            .insert(ad)
            .values([
                buildAd({ id: 'ad-row-1', adId: 'ad-1', adGroupId: 'omni-1', productAsin: 'B0SHIRT001' }),
                buildAd({ id: 'ad-row-2', adId: 'ad-2', adGroupId: 'omni-1', productAsin: 'B0SHIRT002' }),
            ]);
        await db
            .insert(reportDatasetMetadata)
            .values(buildReportDatasetMetadata({ uid: REPORT_UID, accountId: ACCOUNT_ID, periodStart: PERIOD_START, aggregation: 'daily', entityType: 'search_term' }));
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        await testDatabase.current?.close();
    });

    it('stores one row per ad, target and search term with the ad ASIN, keeping (Other) and mapping a null term to (Unknown)', async () => {
        stubReport([
            reportRow({ adId: 'ad-1', term: 'funny hamster shirt', clicks: 3, purchases: 1, sales: 16.95, cost: 1.2 }),
            reportRow({ adId: 'ad-2', term: 'funny hamster shirt', clicks: 1, cost: 0.35 }),
            reportRow({ adId: 'ad-1', term: '(Other)', impressions: 19, clicks: 0 }),
            reportRow({ adId: 'ad-1', term: null, clicks: 1, cost: 0.29 }),
            reportRow({ adId: 'ad-1', term: 'b0abcdefgh', clicks: 2, cost: 0.8, targetValue: 'hamster shirt', matchType: 'EXACT' }),
        ]);

        const result = await handleDailySearchTerm(input());

        expect(result).toMatchObject({ successCount: 5, errorCount: 0, removedCount: 0, changedCount: 5 });
        expect(await rows()).toEqual([
            ['ad-1', 'B0SHIRT001', 'target-kw', 'b0abcdefgh', 'hamster shirt', 'EXACT', 2, '0.80'],
            ['ad-1', 'B0SHIRT001', 'target-loose', '(Other)', 'loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 0, '0.00'],
            ['ad-1', 'B0SHIRT001', 'target-loose', '(Unknown)', 'loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 1, '0.29'],
            ['ad-1', 'B0SHIRT001', 'target-loose', 'funny hamster shirt', 'loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 3, '1.20'],
            ['ad-2', 'B0SHIRT002', 'target-loose', 'funny hamster shirt', 'loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 1, '0.35'],
        ]);
        // The target archive is untouched.
        expect(await getDb().select().from(performanceDaily)).toEqual([]);
    });

    it('replaces the date, reports zero changes on an identical re-pull, and keeps rows for ads that failed lookup', async () => {
        await getDb()
            .insert(target)
            .values(buildTarget({ id: 'row-3', targetId: 'target-ad9', adGroupId: 'omni-1', targetKeyword: 'ad nine', targetAsin: null, targetMatchType: 'PHRASE', targetType: 'KEYWORD' }));
        stubReport([
            reportRow({ adId: 'ad-1', term: 'hamster', clicks: 2 }),
            reportRow({ adId: 'ad-1', term: 'gerbil', clicks: 1 }),
            reportRow({ adId: 'ad-9', term: 'kept', clicks: 1, targetValue: 'ad nine', matchType: 'PHRASE' }),
        ]);
        await handleDailySearchTerm(input());

        const identical = await handleDailySearchTerm(input());
        expect(identical).toMatchObject({ changedCount: 0, removedCount: 0 });

        // Next pull: gerbil is gone, hamster restated, and ad-9's row can no longer resolve its target.
        stubReport([
            reportRow({ adId: 'ad-1', term: 'hamster', clicks: 2, purchases: 1, sales: 17.99 }),
            reportRow({ adId: 'ad-9', term: 'kept', clicks: 1, targetValue: 'unsynced', matchType: 'PHRASE' }),
        ]);
        const result = await handleDailySearchTerm(input());

        expect(result).toMatchObject({ successCount: 1, errorCount: 1, removedCount: 1, changedCount: 2 });
        expect((await rows()).map(row => [row[0], row[3], row[6]])).toEqual([
            ['ad-1', 'hamster', 2],
            ['ad-9', 'kept', 1],
        ]);
    });

    it("replaces only its own marketplace's rows for the date", async () => {
        await getDb().insert(searchTermDaily).values({
            accountId: ACCOUNT_ID,
            countryCode: 'CA',
            bucketStart: PERIOD_START,
            bucketDate: '2026-12-03',
            campaignId: 'campaign-ca',
            adGroupId: 'omni-1',
            adId: 'ad-1',
            asin: 'B0SHIRT001',
            targetId: 'target-loose',
            keywordText: 'loose-match',
            matchType: 'TARGETING_EXPRESSION_PREDEFINED',
            searchTerm: 'chemise hamster',
            impressions: 10,
            clicks: 1,
            spend: '0.30',
            sales: '0.00',
            purchases: 0,
        });
        stubReport([reportRow({ adId: 'ad-1', term: 'hamster', clicks: 2 })]);

        const result = await handleDailySearchTerm(input());

        expect(result).toMatchObject({ successCount: 1, removedCount: 0 });
        const stored = await getDb().select().from(searchTermDaily).orderBy(asc(searchTermDaily.countryCode));
        expect(stored.map(row => [row.countryCode, row.searchTerm])).toEqual([
            ['CA', 'chemise hamster'],
            ['US', 'hamster'],
        ]);
    });

    it('treats an empty report as suspect and removes nothing', async () => {
        stubReport([reportRow({ adId: 'ad-1', term: 'hamster', clicks: 2 })]);
        await handleDailySearchTerm(input());
        stubReport([]);

        expect(await handleDailySearchTerm(input())).toMatchObject({ successCount: 0, removedCount: 0 });
        expect(await rows()).toHaveLength(1);
    });
});

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};

const input = () => ({
    reportUid: REPORT_UID,
    accountId: ACCOUNT_ID,
    periodStart: PERIOD_START,
    reportCreatedAt: null,
    reportConfig: dailySearchTermReportConfig,
    countryCode: 'US',
    reportUrl: 'https://reports.example.test/search-terms.json.gz',
});

const reportRow = (row: { adId: string; term: string | null; clicks: number; impressions?: number; purchases?: number; sales?: number; cost?: number; targetValue?: string; matchType?: string }) => ({
    'date.value': '2026-12-03',
    'budgetCurrency.value': 'USD',
    'campaign.id': 'campaign-1',
    'campaign.name': 'Omni - ALL - Auto',
    'adGroup.id': 'omni-1',
    'adGroup.name': 'Hamster',
    'ad.id': row.adId,
    'target.value': row.targetValue ?? 'loose-match',
    'target.matchType': row.matchType ?? 'TARGETING_EXPRESSION_PREDEFINED',
    'searchTerm.value': row.term,
    'metric.impressions': row.impressions ?? row.clicks * 10,
    'metric.clicks': row.clicks,
    'metric.purchases': row.purchases ?? 0,
    'metric.sales': row.sales ?? 0,
    'metric.totalCost': row.cost ?? 0,
});

const stubReport = (reportRows: unknown[]) => {
    const body = gzipSync(Buffer.from(JSON.stringify(reportRows)));
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(body))
    );
};

const rows = async () =>
    (
        await getDb()
            .select()
            .from(searchTermDaily)
            .where(and(eq(searchTermDaily.accountId, ACCOUNT_ID), eq(searchTermDaily.countryCode, 'US'), eq(searchTermDaily.bucketDate, '2026-12-03')))
            .orderBy(asc(searchTermDaily.adId), asc(searchTermDaily.targetId), asc(searchTermDaily.searchTerm))
    ).map(row => [row.adId, row.asin, row.targetId, row.searchTerm, row.keywordText, row.matchType, row.clicks, row.spend]);
