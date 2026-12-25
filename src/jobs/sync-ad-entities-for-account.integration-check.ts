import { gzipSync } from 'node:zlib';
import { asc } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ad, adGroup, advertiserAccount, campaign, target } from '@/db/schema';
import { runJob } from '@/operations/testing/fake-boss';
import { buildAd, buildAdGroup, buildAdvertiserAccount, buildCampaign, buildTarget } from '@/operations/testing/fixtures';
import './sync-ad-entities-for-account';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});
vi.mock('@/jobs/boss', async () => ({ boss: (await import('@/operations/testing/fake-boss')).fakeBoss }));
vi.mock('@/jobs/account-access-gate', () => ({ gateAccountWork: async () => true }));
vi.mock('@/amazon-ads/export-campaigns', () => ({ exportCampaigns: async () => completedExport('campaigns') }));
vi.mock('@/amazon-ads/export-ad-groups', () => ({ exportAdGroups: async () => completedExport('adGroups') }));
vi.mock('@/amazon-ads/export-ads', () => ({ exportAds: async () => completedExport('ads') }));
vi.mock('@/amazon-ads/export-targets', () => ({ exportTargets: async () => completedExport('targets') }));

const ACCOUNT_ID = 'amzn1.ads-account.g.test';

describe('ad entity sync', () => {
    beforeEach(async () => {
        const db = getDb();
        for (const table of [target, ad, adGroup, campaign, advertiserAccount]) {
            await db.delete(table);
        }
        await db.insert(advertiserAccount).values(buildAdvertiserAccount({ adsAccountId: ACCOUNT_ID, profileId: '1000000001' }));
    });

    afterAll(async () => {
        vi.unstubAllGlobals();
        await testDatabase.current?.close();
    });

    it('stores the settings Amazon exports over the ones we had', async () => {
        await getDb()
            .insert(campaign)
            .values(buildCampaign({ id: '100000000000001', campaignId: '100000000000001', accountId: ACCOUNT_ID, state: 'PAUSED', budgetAmount: '5.00' }));
        stubExports({});

        await sync();

        expect(await getDb().select().from(campaign)).toMatchObject([
            {
                campaignId: '100000000000001',
                accountId: ACCOUNT_ID,
                countryCode: 'US',
                name: 'Test campaign',
                state: 'ENABLED',
                startDate: '2026-08-01',
                endDate: null,
                targetingSettings: 'MANUAL',
                bidStrategy: 'SALES_DOWN_ONLY',
                placementBidAdjustments: { topOfSearch: 165, productPages: 30 },
                budgetType: 'MONETARY',
                budgetPeriod: 'DAILY',
                budgetAmount: '12.50',
            },
        ]);
        expect(await getDb().select().from(adGroup)).toMatchObject([{ adGroupId: '200000000000001', campaignId: '100000000000001', state: 'ENABLED', bidAmount: '0.75' }]);
        expect(await getDb().select().from(ad)).toMatchObject([{ adId: '300000000000001', adGroupId: '200000000000001', state: 'PAUSED', productAsin: 'B0TEST0001' }]);
        expect(await getDb().select().from(target).orderBy(asc(target.targetId))).toMatchObject([
            { targetId: '400000000000001', targetKeyword: 'deck the palms', targetAsin: null, targetMatchType: 'EXACT', bidAmount: '0.45', negative: false },
            { targetId: '400000000000002', targetKeyword: null, targetAsin: 'B0TEST0002', targetMatchType: 'PRODUCT_EXACT', bidAmount: '0.60', negative: false },
            { targetId: '400000000000003', adGroupId: null, targetKeyword: 'free', targetMatchType: 'PHRASE', bidAmount: null, negative: true },
        ]);
    });

    it('stores {} when the export leaves out placement adjustments', async () => {
        const { optimization: _optimization, ...withoutOptimization } = exportedCampaign;
        stubExports({
            campaigns: [
                { ...exportedCampaign, optimization: { bidStrategy: 'MANUAL' } },
                { ...withoutOptimization, campaignId: '100000000000002' },
            ],
        });

        await sync();

        expect((await getDb().select().from(campaign).orderBy(asc(campaign.campaignId))).map(row => row.placementBidAdjustments)).toEqual([{}, {}]);
    });

    it('keeps stored campaigns, ad groups, ads and targets that the export no longer lists', async () => {
        await getDb()
            .insert(campaign)
            .values(buildCampaign({ id: 'gone', campaignId: 'gone', accountId: ACCOUNT_ID }));
        await getDb()
            .insert(adGroup)
            .values(buildAdGroup({ id: 'gone', adGroupId: 'gone', campaignId: 'gone' }));
        await getDb()
            .insert(ad)
            .values(buildAd({ id: 'gone', adId: 'gone', adGroupId: 'gone', campaignId: 'gone' }));
        await getDb()
            .insert(target)
            .values(buildTarget({ id: 'gone', targetId: 'gone', adGroupId: 'gone', campaignId: 'gone' }));
        const before = await storedGone();
        stubExports({});

        await sync();

        expect(await storedGone()).toEqual(before);
        expect(before.map(rows => rows.length)).toEqual([1, 1, 1, 1]);
        expect(await getDb().select().from(campaign)).toHaveLength(2);
    });
});

const times = { creationDateTime: '2026-08-01T12:00:00.000Z', lastUpdatedDateTime: '2026-08-05T12:00:00.000Z' };
const delivering = { adProduct: 'SPONSORED_PRODUCTS', state: 'ENABLED', deliveryStatus: 'DELIVERING', ...times };

const exportedCampaign = {
    ...delivering,
    campaignId: '100000000000001',
    name: 'Test campaign',
    startDate: '2026-08-01',
    tags: [],
    targetingSettings: 'MANUAL',
    optimization: {
        bidStrategy: 'SALES_DOWN_ONLY',
        placementBidAdjustments: [
            { placement: 'TOP_OF_SEARCH', percentage: 165 },
            { placement: 'PRODUCT_PAGE', percentage: 30 },
            { placement: 'REST_OF_SEARCH', percentage: 0 },
        ],
    },
    budgetCaps: { recurrenceTimePeriod: 'DAILY', budgetType: 'MONETARY', budgetValue: { monetaryBudget: { currencyCode: 'USD', amount: 12.5 } } },
};

const parents = { campaignId: '100000000000001', adGroupId: '200000000000001' };

const exportedEntities = {
    campaigns: [exportedCampaign] as unknown[],
    adGroups: [{ ...delivering, ...parents, name: 'Test ad group', bid: { defaultBid: 0.75, currencyCode: 'USD' } }],
    ads: [
        {
            ...delivering,
            ...parents,
            adId: '300000000000001',
            adType: 'PRODUCT_AD',
            state: 'PAUSED',
            deliveryStatus: 'NOT_DELIVERING',
            deliveryReasons: ['AD_PAUSED'],
            creative: { products: [{ productIdType: 'ASIN', productId: 'B0TEST0001' }] },
        },
    ],
    targets: [
        {
            ...delivering,
            ...parents,
            targetId: '400000000000001',
            targetType: 'KEYWORD',
            targetLevel: 'AD_GROUP',
            negative: false,
            bid: 0.45,
            targetDetails: { matchType: 'EXACT', keyword: 'deck the palms' },
        },
        {
            ...delivering,
            ...parents,
            targetId: '400000000000002',
            targetType: 'PRODUCT',
            targetLevel: 'AD_GROUP',
            negative: false,
            bid: { currencyCode: 'USD', bid: 0.6 },
            targetDetails: { matchType: 'PRODUCT_EXACT', asin: 'B0TEST0002' },
        },
        {
            ...delivering,
            campaignId: '100000000000001',
            targetId: '400000000000003',
            targetType: 'KEYWORD',
            targetLevel: 'CAMPAIGN',
            negative: true,
            targetDetails: { matchType: 'PHRASE', keyword: 'free' },
        },
    ],
};

type ExportName = keyof typeof exportedEntities;

const completedExport = (name: ExportName) => ({ exportId: `test-${name}`, status: 'COMPLETED', url: `https://exports.example.test/${name}` });

const stubExports = (overrides: Partial<typeof exportedEntities>) => {
    const files = { ...exportedEntities, ...overrides };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => new Response(gzipSync(Buffer.from(JSON.stringify(files[url.split('/').at(-1) as ExportName])))))
    );
};

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};

const sync = () => runJob('sync-ad-entities-for-account', { accountId: ACCOUNT_ID, countryCode: 'US' });

const storedGone = async () => [
    (await getDb().select().from(campaign)).filter(row => row.campaignId === 'gone'),
    (await getDb().select().from(adGroup)).filter(row => row.adGroupId === 'gone'),
    (await getDb().select().from(ad)).filter(row => row.adId === 'gone'),
    (await getDb().select().from(target)).filter(row => row.targetId === 'gone'),
];
