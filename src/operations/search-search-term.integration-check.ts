// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import type { InferInsertModel } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { adGroup, advertiserAccount, campaign, reportDatasetMetadata, searchTermDaily, target } from '@/db/schema';
import { createFakeAmazonAdsGateway } from './amazon-ads-gateway';
import { createOperationContext, type OperationContext } from './operation-context';
import { search } from './search';
import { createTestDatabase, type TestDatabase } from './testing/create-test-database';
import {
    buildSearchTarget,
    buildSearchTargetAdGroup,
    buildSearchTargetAdGroupId,
    buildSearchTargetAdvertiserAccount,
    buildSearchTargetCampaign,
    buildSearchTargetReportMetadata,
    SEARCH_TARGET_ACCOUNT_ID,
} from './testing/search-target-fixtures';

const ADS_ACCOUNT_ID = 'search-target-ads-account-1';

describe('Search Term Search operation', () => {
    let database: TestDatabase | undefined;

    afterEach(async () => {
        await database?.close();
        database = undefined;
    });

    it('returns one row per search term, ad and target, summed over the range, with labeled sentinel terms and search-term coverage', async () => {
        database = await seed();
        await database.db
            .insert(searchTermDaily)
            .values([
                term({ date: '2026-08-05', searchTerm: 'funny cat shirt for women', clicks: 3, spend: '1.20', purchases: 1, sales: '16.95' }),
                term({ date: '2026-08-06', searchTerm: 'funny cat shirt for women', clicks: 2, spend: '0.80', purchases: 1, sales: '16.95' }),
                term({ date: '2026-08-06', searchTerm: 'funny cat shirt for women', adId: 'ad-2', asin: 'B0SHIRT002', clicks: 1, spend: '0.40' }),
                term({ date: '2026-08-06', searchTerm: 'b0abcdefgh', clicks: 1, spend: '0.30' }),
                term({ date: '2026-08-06', searchTerm: '(Other)', impressions: 400, clicks: 0, spend: '0.00' }),
                term({ date: '2026-08-06', searchTerm: '(Unknown)', clicks: 1, spend: '0.25' }),
                term({ date: '2026-08-06', accountId: 'another-ads-account', searchTerm: 'not mine', clicks: 50, spend: '50.00' }),
            ]);
        await database.db.insert(reportDatasetMetadata).values([searchTermMetadata('2026-08-05'), searchTermMetadata('2026-08-06')]);

        const result = await search(createSearchContext(database), {
            accountId: SEARCH_TARGET_ACCOUNT_ID,
            resource: 'search_term',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
        });

        expect(result.context).toMatchObject({
            resource: 'search_term',
            fields: [
                'searchTerm.text',
                'searchTerm.type',
                'ad.id',
                'ad.asin',
                'target.id',
                'target.keyword',
                'target.matchType',
                'adGroup.id',
                'adGroup.name',
                'campaign.id',
                'campaign.name',
                'campaign.targetingMode',
                'metrics.impressions',
                'metrics.clicks',
                'metrics.spend',
                'metrics.orders',
                'metrics.sales',
                'metrics.acos',
                'metrics.cpc',
                'metrics.ctr',
                'metrics.roas',
                'metrics.cvr',
            ],
            orderBy: [
                { field: 'metrics.spend', direction: 'desc' },
                { field: 'searchTerm.text', direction: 'asc' },
                { field: 'ad.id', direction: 'asc' },
                { field: 'target.id', direction: 'asc' },
            ],
            coverage: { status: 'COMPLETE', issues: [] },
        });
        expect(result.rows.map(row => [row['searchTerm.text'], row['searchTerm.type'], row['ad.id'], row['ad.asin'], row['metrics.clicks'], row['metrics.spend'], row['metrics.orders']])).toEqual([
            ['funny cat shirt for women', 'KEYWORD', 'ad-1', 'B0SHIRT001', 5, 2, 2],
            ['funny cat shirt for women', 'KEYWORD', 'ad-2', 'B0SHIRT002', 1, 0.4, 0],
            ['b0abcdefgh', 'ASIN', 'ad-1', 'B0SHIRT001', 1, 0.3, 0],
            ['(Unknown)', 'UNKNOWN', 'ad-1', 'B0SHIRT001', 1, 0.25, 0],
            ['(Other)', 'OTHER', 'ad-1', 'B0SHIRT001', 0, 0, 0],
        ]);
        expect(result.rows[0]).toMatchObject({
            'target.id': 'search-target-keyword-1',
            'target.keyword': 'funny cat shirt',
            'target.matchType': 'EXACT',
            'adGroup.id': buildSearchTargetAdGroupId,
            'adGroup.name': 'Search target ad group',
            'campaign.id': 'search-target-campaign-1',
            'campaign.name': 'Search target campaign',
            'campaign.targetingMode': 'MANUAL_KEYWORD',
            'metrics.cvr': 40,
        });
        expect(result.summary).toMatchObject({ 'metrics.clicks': 8, 'metrics.spend': 2.95, 'metrics.orders': 2, 'metrics.impressions': 480 });
    });

    it('supports harvest and waste reads with metric filters, term filters and ASIN scoping', async () => {
        database = await seed();
        await database.db
            .insert(searchTermDaily)
            .values([
                term({ date: '2026-08-06', searchTerm: 'cat dad shirt', clicks: 4, purchases: 3, sales: '50.85', spend: '1.60' }),
                term({ date: '2026-08-06', searchTerm: 'cat costume', clicks: 18, purchases: 0, sales: '0.00', spend: '6.30' }),
                term({ date: '2026-08-06', searchTerm: 'cat dad shirt', adId: 'ad-2', asin: 'B0SHIRT002', clicks: 2, purchases: 2, sales: '33.90', spend: '0.80' }),
            ]);
        await database.db.insert(reportDatasetMetadata).values(searchTermMetadata('2026-08-06'));
        const context = createSearchContext(database);
        const base = { accountId: SEARCH_TARGET_ACCOUNT_ID, resource: 'search_term', dateRange: { startDate: '2026-08-06', endDate: '2026-08-06' } } as const;

        const harvest = await search(context, {
            ...base,
            fields: ['searchTerm.text', 'ad.asin', 'metrics.orders'],
            filters: [{ field: 'metrics.orders', operator: 'gte', value: 2 }],
            orderBy: [{ field: 'metrics.orders', direction: 'desc' }],
        });
        expect(harvest.rows).toEqual([
            { 'searchTerm.text': 'cat dad shirt', 'ad.asin': 'B0SHIRT001', 'metrics.orders': 3 },
            { 'searchTerm.text': 'cat dad shirt', 'ad.asin': 'B0SHIRT002', 'metrics.orders': 2 },
        ]);

        const waste = await search(context, {
            ...base,
            fields: ['searchTerm.text', 'metrics.clicks', 'metrics.orders'],
            filters: [
                { field: 'metrics.clicks', operator: 'gte', value: 15 },
                { field: 'metrics.orders', operator: 'eq', value: 0 },
            ],
        });
        expect(waste.rows).toEqual([{ 'searchTerm.text': 'cat costume', 'metrics.clicks': 18, 'metrics.orders': 0 }]);

        const shirt = await search(context, { ...base, fields: ['searchTerm.text'], filters: [{ field: 'ad.asin', operator: 'eq', value: 'B0SHIRT002' }] });
        expect(shirt.rows).toEqual([{ 'searchTerm.text': 'cat dad shirt' }]);

        const contains = await search(context, { ...base, fields: ['searchTerm.text'], filters: [{ field: 'searchTerm.text', operator: 'contains', value: 'COSTUME' }] });
        expect(contains.rows).toEqual([{ 'searchTerm.text': 'cat costume' }]);
    });

    it('reports coverage from search-term metadata, not target metadata', async () => {
        database = await seed();
        await database.db.insert(reportDatasetMetadata).values([buildSearchTargetReportMetadata('2026-08-06'), searchTermMetadata('2026-08-05')]);

        const result = await search(createSearchContext(database), {
            accountId: SEARCH_TARGET_ACCOUNT_ID,
            resource: 'search_term',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
        });

        expect(result.context.coverage).toEqual({ status: 'INCOMPLETE', issues: [{ date: '2026-08-06', status: 'UNKNOWN' }] });
        expect(result.rows).toEqual([]);
    });

    it('keeps marketplaces apart when one Amazon ads account spans several', async () => {
        database = await seed();
        await database.db
            .insert(searchTermDaily)
            .values([
                term({ date: '2026-08-06', searchTerm: 'cat shirt', clicks: 2, spend: '0.80' }),
                term({ date: '2026-08-06', searchTerm: 'chemise chat', countryCode: 'CA', clicks: 9, spend: '9.00' }),
            ]);

        const result = await search(createSearchContext(database), {
            accountId: SEARCH_TARGET_ACCOUNT_ID,
            resource: 'search_term',
            fields: ['searchTerm.text', 'metrics.spend'],
            dateRange: { startDate: '2026-08-06', endDate: '2026-08-06' },
        });

        expect(result.rows).toEqual([{ 'searchTerm.text': 'cat shirt', 'metrics.spend': 0.8 }]);
        expect(result.summary).toMatchObject({ 'metrics.spend': 0.8, 'metrics.clicks': 2 });
    });

    it('pages in SQL with a stable cursor, nulls last, and a summary over the whole filtered result', async () => {
        database = await seed();
        await database.db
            .insert(searchTermDaily)
            .values([
                term({ date: '2026-08-06', searchTerm: 'alpha', clicks: 3, spend: '3.00', purchases: 1, sales: '10.00' }),
                term({ date: '2026-08-06', searchTerm: 'bravo', clicks: 3, spend: '3.00' }),
                term({ date: '2026-08-06', searchTerm: 'charlie', clicks: 1, spend: '1.00', purchases: 1, sales: '20.00' }),
                term({ date: '2026-08-06', searchTerm: 'delta', clicks: 2, spend: '2.00' }),
                term({ date: '2026-08-06', searchTerm: 'echo', clicks: 0, spend: '0.00', impressions: 5 }),
            ]);
        const context = createSearchContext(database);
        const base = {
            accountId: SEARCH_TARGET_ACCOUNT_ID,
            resource: 'search_term',
            fields: ['searchTerm.text', 'metrics.acos'],
            dateRange: { startDate: '2026-08-06', endDate: '2026-08-06' },
            filters: [{ field: 'metrics.impressions', operator: 'gt', value: 0 }],
            orderBy: [{ field: 'metrics.acos', direction: 'asc' }],
            limit: 2,
        } as const;

        const first = await search(context, base);
        expect(first.rows).toEqual([
            { 'searchTerm.text': 'charlie', 'metrics.acos': 5 },
            { 'searchTerm.text': 'alpha', 'metrics.acos': 30 },
        ]);
        expect(first.summary).toMatchObject({ 'metrics.spend': 9, 'metrics.orders': 2, 'metrics.sales': 30, 'metrics.acos': 30 });
        const second = await search(context, { ...base, cursor: first.nextCursor });
        expect(second.rows).toEqual([
            { 'searchTerm.text': 'bravo', 'metrics.acos': null },
            { 'searchTerm.text': 'delta', 'metrics.acos': null },
        ]);
        const third = await search(context, { ...base, cursor: second.nextCursor });
        expect(third.rows).toEqual([{ 'searchTerm.text': 'echo', 'metrics.acos': null }]);
        expect(third.nextCursor).toBeUndefined();
        expect(third.summary).toEqual(first.summary);
    });

    it('caps the date range at 90 account-local dates', async () => {
        database = await seed();
        const context = createSearchContext(database);

        await expect(search(context, { accountId: SEARCH_TARGET_ACCOUNT_ID, resource: 'search_term', dateRange: { startDate: '2026-05-01', endDate: '2026-07-29' } })).resolves.toMatchObject({
            context: { resource: 'search_term' },
        });
        await expect(search(context, { accountId: SEARCH_TARGET_ACCOUNT_ID, resource: 'search_term', dateRange: { startDate: '2026-05-01', endDate: '2026-07-30' } })).rejects.toMatchObject({
            code: 'INVALID_INPUT',
            details: { maxDates: 90 },
        });
    });

    it('rejects fields from other resources', async () => {
        database = await seed();

        await expect(search(createSearchContext(database), { accountId: SEARCH_TARGET_ACCOUNT_ID, resource: 'search_term', fields: ['searchTerm.text', 'target.bid'] })).rejects.toMatchObject({
            code: 'INVALID_INPUT',
        });
    });
});

const seed = async () => {
    const database = await createTestDatabase();
    await database.db.insert(advertiserAccount).values(buildSearchTargetAdvertiserAccount());
    await database.db.insert(campaign).values(buildSearchTargetCampaign());
    await database.db.insert(adGroup).values(buildSearchTargetAdGroup());
    await database.db.insert(target).values(buildSearchTarget());
    return database;
};

const term = (overrides: Partial<InferInsertModel<typeof searchTermDaily>> & { date: string; searchTerm: string; clicks: number; spend: string }): InferInsertModel<typeof searchTermDaily> => {
    const { date, ...rest } = overrides;
    return {
        accountId: ADS_ACCOUNT_ID,
        countryCode: 'US',
        bucketStart: new Date(`${date}T07:00:00.000Z`),
        bucketDate: date,
        campaignId: 'search-target-campaign-1',
        adGroupId: buildSearchTargetAdGroupId,
        adId: 'ad-1',
        asin: 'B0SHIRT001',
        targetId: 'search-target-keyword-1',
        keywordText: 'funny cat shirt',
        matchType: 'EXACT',
        impressions: overrides.clicks * 10,
        sales: '0.00',
        purchases: 0,
        ...rest,
    };
};

const searchTermMetadata = (date: string) =>
    buildSearchTargetReportMetadata(date, { entityType: 'search_term', reportId: `search-term-report-${date}`, lastProcessedReportId: `search-term-report-${date}` });

const createSearchContext = (database: TestDatabase): OperationContext =>
    createOperationContext({
        amazonAds: createFakeAmazonAdsGateway(),
        db: database.db,
        principal: {
            accessibleAccountIds: [SEARCH_TARGET_ACCOUNT_ID],
            credentialKind: 'session',
            merchbaseUserId: 'search-term-test-user',
        },
    });
