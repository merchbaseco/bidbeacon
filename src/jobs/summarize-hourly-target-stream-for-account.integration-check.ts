import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advertiserAccount, amsSpConversion, amsSpTraffic, performanceHourly } from '@/db/schema';
import { runJob } from '@/operations/testing/fake-boss';
import { buildAdvertiserAccount } from '@/operations/testing/fixtures';
import { buildConversionMessage, buildTrafficMessage } from '@/operations/testing/stream-fixtures';
import { handleSpConversion } from '@/worker/handlers/sp-conversion';
import { handleSpTraffic } from '@/worker/handlers/sp-traffic';
import './summarize-hourly-target-stream-for-account';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});
vi.mock('@/jobs/boss', async () => ({ boss: (await import('@/operations/testing/fake-boss')).fakeBoss }));
vi.mock('@/jobs/account-access-gate', () => ({ gateAccountWork: async () => true }));

const ACCOUNT_ID = 'amzn1.ads-account.g.test';
const NOW = new Date('2026-08-05T18:20:00.000Z');

describe('hourly Stream rollup', () => {
    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        const db = getDb();
        await db.delete(performanceHourly);
        await db.delete(amsSpTraffic);
        await db.delete(amsSpConversion);
        await db.delete(advertiserAccount);
        await db.insert(advertiserAccount).values(buildAdvertiserAccount({ adsAccountId: ACCOUNT_ID, entityId: 'ENTITYTEST0000001' }));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it('adds up the deltas of each hour, including negative corrections', async () => {
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'first', impressions: 120, clicks: 6, cost: 3.1 }));
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'other-placement', placement: 'Detail Page on-Amazon', impressions: 40, clicks: 2, cost: 0.9 }));
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'correction', impressions: -15, clicks: -1, cost: -0.5 }));
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'next-hour', time_window_start: '2026-08-05T17:00:00.000Z', impressions: 10, clicks: 1, cost: 0.4 }));

        await rollUp();

        expect(await storedHours()).toMatchObject([
            { bucketStart: new Date('2026-08-05T16:00:00.000Z'), impressions: 145, clicks: 7, spend: '3.50' },
            { bucketStart: new Date('2026-08-05T17:00:00.000Z'), impressions: 10, clicks: 1, spend: '0.40' },
        ]);
    });

    it('counts redelivered messages once, also when the rollup runs again', async () => {
        const traffic = buildTrafficMessage({ impressions: 100, clicks: 5, cost: 2.5 });
        const conversion = buildConversionMessage({ attributed_conversions_14d: 1, attributed_sales_14d: 19.99 });
        await handleSpTraffic(traffic);
        await handleSpConversion(conversion);
        await rollUp();
        await handleSpTraffic(traffic);
        await handleSpConversion(conversion);
        await rollUp();

        expect(await storedHours()).toMatchObject([{ impressions: 100, clicks: 5, spend: '2.50', purchases: 1, sales: '19.99' }]);
    });

    it('attaches conversions once, to the exact campaign, ad group, ad, target and hour', async () => {
        const slices = [
            {},
            { keyword_id: '400000000000002' },
            { ad_id: '300000000000002' },
            { ad_id: '300000000000003', ad_group_id: '200000000000002' },
            { ad_id: '300000000000004', ad_group_id: '200000000000003', campaign_id: '100000000000002' },
            { time_window_start: '2026-08-05T17:00:00.000Z' },
        ];
        for (const [index, slice] of slices.entries()) {
            for (const placement of ['Top of Search on-Amazon', 'Detail Page on-Amazon', 'Other on-Amazon']) {
                await handleSpTraffic(buildTrafficMessage({ ...slice, idempotency_id: `traffic-${index}-${placement}`, placement }));
            }
        }
        await handleSpConversion(buildConversionMessage({ idempotency_id: 'conversion-1', attributed_conversions_14d: 2, attributed_sales_14d: 39.98 }));
        await handleSpConversion(buildConversionMessage({ idempotency_id: 'conversion-2', attributed_conversions_14d: 1, attributed_sales_14d: 19.99 }));

        await rollUp();

        const rows = await storedHours();
        expect(rows).toHaveLength(slices.length);
        expect(rows.filter(row => row.purchases !== 0 || row.sales !== '0.00')).toMatchObject([
            {
                bucketStart: new Date('2026-08-05T16:00:00.000Z'),
                campaignId: '100000000000001',
                adGroupId: '200000000000001',
                adId: '300000000000001',
                entityId: '400000000000001',
                clicks: 15,
                purchases: 3,
                sales: '59.97',
            },
        ]);
    });

    it('keeps conversions that arrive without traffic', async () => {
        await handleSpConversion(buildConversionMessage({ attributed_conversions_14d: 2, attributed_sales_14d: 39.98 }));

        await rollUp();

        expect(await storedHours()).toMatchObject([{ entityId: '400000000000001', impressions: 0, clicks: 0, spend: '0.00', purchases: 2, sales: '39.98' }]);
    });

    it("files each hour under the account's local date and hour", async () => {
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'before-midnight', time_window_start: '2026-08-05T06:00:00.000Z' }));
        await handleSpTraffic(buildTrafficMessage({ idempotency_id: 'after-midnight', time_window_start: '2026-08-05T07:00:00.000Z' }));

        await rollUp();

        expect(await storedHours()).toMatchObject([
            { bucketStart: new Date('2026-08-05T06:00:00.000Z'), bucketDate: '2026-08-04', bucketHour: 23 },
            { bucketStart: new Date('2026-08-05T07:00:00.000Z'), bucketDate: '2026-08-05', bucketHour: 0 },
        ]);
    });
});

const getDb = () => {
    if (!testDatabase.current) {
        throw new Error('Test database was not created.');
    }
    return testDatabase.current.db;
};

const rollUp = () => runJob('summarize-hourly-target-stream-for-account', { accountId: ACCOUNT_ID, countryCode: 'US' });

const storedHours = () => getDb().select().from(performanceHourly).orderBy(asc(performanceHourly.bucketStart));
