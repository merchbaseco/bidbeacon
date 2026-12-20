// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps
// this file out of the default Vitest discovery (`vitest.config.ts` includes
// `*.test.ts` only) on purpose: every test here boots a WebAssembly Postgres
// and applies the production migrations, which costs seconds per test and far
// more on a cold CI runner. It runs in the `test:integration` lane instead, via
// `vitest.integration.config.ts`. `bun run check` runs both lanes; the Quality
// workflow runs `check:fast`, the fast lane only. Add new database-backed
// suites with the same suffix — the lane is structural, with no list to keep.

import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { ad, advertiserAccount, campaign, finalHourlyReport, performanceDaily, performanceHourly, reportDatasetMetadata } from '@/db/schema';
import { createFakeAmazonAdsGateway } from './amazon-ads-gateway';
import { createOperationContext } from './operation-context';
import { performance } from './performance';
import { createTestDatabase, type TestDatabase } from './testing/create-test-database';
import { buildAd, buildAdvertiserAccount, buildCampaign, buildPerformanceDaily, buildPerformanceHourly, buildReportDatasetMetadata } from './testing/fixtures';

const ACCOUNT_ID = '00000000-0000-4000-8000-000000000001';

describe('Performance operation', () => {
    let database: TestDatabase | undefined;

    afterEach(async () => {
        await database?.close();
        database = undefined;
    });

    it('returns one complete zero-filled Account series with selected totals and coverage', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(performanceDaily).values([
            buildPerformanceDaily({ bucketStart: new Date('2026-08-05T07:00:00.000Z'), bucketDate: '2026-08-05', entityType: 'target', entityId: 'target-1' }),
            buildPerformanceDaily({
                bucketStart: new Date('2026-08-07T07:00:00.000Z'),
                bucketDate: '2026-08-07',
                entityType: 'target',
                entityId: 'target-1',
                impressions: 50,
                clicks: 5,
                spend: '2.50',
                sales: '10.00',
                purchases: 1,
            }),
        ]);
        await database.db.insert(reportDatasetMetadata).values([metadataFor('2026-08-05'), metadataFor('2026-08-06', { totalRecords: 0, successRecords: 0 }), metadataFor('2026-08-07')]);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-07' },
            metrics: ['impressions', 'spend', 'sales', 'roas'],
        });

        expect(result).toEqual({
            context: {
                account: { id: ACCOUNT_ID, timezone: 'America/Los_Angeles', currency: 'USD' },
                dimension: 'account',
                interval: 'day',
                metrics: ['impressions', 'spend', 'sales', 'roas'],
                dateRange: { startDate: '2026-08-05', endDate: '2026-08-07' },
                coverage: { status: 'COMPLETE', issues: [] },
            },
            totals: { impressions: 150, spend: 15, sales: 60, roas: 4 },
            points: [
                { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 100, spend: 12.5, sales: 50, roas: 4 } },
                { date: '2026-08-06', status: 'SETTLED', metrics: { impressions: 0, spend: 0, sales: 0, roas: null } },
                { date: '2026-08-07', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 50, spend: 2.5, sales: 10, roas: 4 } },
            ],
            activity: { impressionDays: 2, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-07' },
        });
        expect('nextCursor' in result).toBe(false);
        expect('complete' in result).toBe(false);
    });

    it('returns bounded Product series in request order and preserves zero-activity Products', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(ad).values(buildAd({ productAsin: 'B0PRODUCT01' }));
        await database.db
            .insert(performanceDaily)
            .values(buildPerformanceDaily({ bucketStart: new Date('2026-08-05T07:00:00.000Z'), bucketDate: '2026-08-05', entityType: 'target', entityId: 'target-1' }));

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'product',
            entityIds: ['B0MISSING01', 'b0product01'],
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
            metrics: ['orders', 'cvr'],
        });

        expect(result.context.dimension).toBe('product');
        if (!('series' in result)) {
            throw new Error('Expected Product Performance result.');
        }
        expect(result.series).toEqual([
            {
                entityId: 'B0MISSING01',
                totals: { orders: 0, cvr: null },
                points: [
                    { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { orders: 0, cvr: null } },
                    { date: '2026-08-06', status: 'SETTLED', metrics: { orders: 0, cvr: null } },
                ],
                activity: { impressionDays: 0, firstImpressionDate: null, lastImpressionDate: null },
            },
            {
                entityId: 'B0PRODUCT01',
                totals: { orders: 2, cvr: 20 },
                points: [
                    { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { orders: 2, cvr: 20 } },
                    { date: '2026-08-06', status: 'SETTLED', metrics: { orders: 0, cvr: null } },
                ],
                activity: { impressionDays: 1, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-05' },
            },
        ]);
    });

    it('groups exact Ad and Target series independently, preserves input order, and isolates the Account', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(performanceDaily).values([
            buildPerformanceDaily({ entityType: 'target', entityId: 'target-1', adId: 'ad-1' }),
            buildPerformanceDaily({ entityType: 'target', entityId: 'target-2', adId: 'ad-1', impressions: 50, clicks: 5, spend: '2.50', sales: '10.00', purchases: 1 }),
            buildPerformanceDaily({ entityType: 'target', entityId: 'target-3', adId: 'ad-2', impressions: 20, clicks: 2, spend: '4.00', sales: '0.00', purchases: 0 }),
            buildPerformanceDaily({
                accountId: 'ads-account-2',
                entityType: 'target',
                entityId: 'target-1',
                adId: 'ad-1',
                impressions: 999,
                clicks: 999,
                spend: '999.00',
                sales: '999.00',
                purchases: 999,
            }),
        ]);

        const adResult = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'ad',
            entityIds: ['ad-2', 'ad-missing', 'ad-1'],
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
            metrics: ['impressions', 'clicks', 'spend', 'orders', 'sales', 'cvr', 'roas'],
        });
        if (!('series' in adResult)) {
            throw new Error('Expected Ad Performance result.');
        }
        expect(adResult.series.map(series => series.entityId)).toEqual(['ad-2', 'ad-missing', 'ad-1']);
        expect(adResult.series[0]).toMatchObject({
            totals: { impressions: 20, clicks: 2, spend: 4, orders: 0, sales: 0, cvr: 0, roas: 0 },
            points: [
                { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 20, clicks: 2, spend: 4, orders: 0, sales: 0, cvr: 0, roas: 0 } },
                { date: '2026-08-06', status: 'SETTLED', metrics: { impressions: 0, clicks: 0, spend: 0, orders: 0, sales: 0, cvr: null, roas: null } },
            ],
        });
        expect(adResult.series[1]?.totals).toEqual({ impressions: 0, clicks: 0, spend: 0, orders: 0, sales: 0, cvr: null, roas: null });
        expect(adResult.series[2]?.totals).toEqual({ impressions: 150, clicks: 15, spend: 15, orders: 3, sales: 60, cvr: 20, roas: 4 });

        const targetResult = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'target',
            entityIds: ['target-2', 'target-1'],
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
            metrics: ['impressions', 'spend', 'orders', 'cvr'],
        });
        if (!('series' in targetResult)) {
            throw new Error('Expected Target Performance result.');
        }
        expect(targetResult.series).toEqual([
            {
                entityId: 'target-2',
                totals: { impressions: 50, spend: 2.5, orders: 1, cvr: 20 },
                points: [{ date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 50, spend: 2.5, orders: 1, cvr: 20 } }],
                activity: { impressionDays: 1, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-05' },
            },
            {
                entityId: 'target-1',
                totals: { impressions: 100, spend: 12.5, orders: 2, cvr: 20 },
                points: [{ date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 100, spend: 12.5, orders: 2, cvr: 20 } }],
                activity: { impressionDays: 1, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-05' },
            },
        ]);
    });

    it('keeps a day an estimate until its final daily report matches the final hourly report, then settles it', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        // Dec 13, 2026 (PT): the day-7 hourly report loaded and summed to $831.06 and 2,335 clicks,
        // while the day-3 daily report still showed $761.85 and 2,133 clicks.
        await database.db
            .insert(performanceHourly)
            .values([
                buildPerformanceHourly({ bucketStart: new Date('2026-12-13T20:00:00.000Z'), bucketDate: '2026-12-13', bucketHour: 12, entityId: 'target-1', clicks: 1500, spend: '531.06' }),
                buildPerformanceHourly({ bucketStart: new Date('2026-12-14T06:00:00.000Z'), bucketDate: '2026-12-13', bucketHour: 22, entityId: 'target-2', clicks: 835, spend: '300.00' }),
            ]);
        await database.db
            .insert(performanceDaily)
            .values([
                buildPerformanceDaily({ bucketStart: new Date('2026-12-12T08:00:00.000Z'), bucketDate: '2026-12-12', entityType: 'target', entityId: 'target-1', clicks: 100, spend: '50.00' }),
                buildPerformanceDaily({ bucketStart: new Date('2026-12-13T08:00:00.000Z'), bucketDate: '2026-12-13', entityType: 'target', entityId: 'target-1', clicks: 1500, spend: '531.06' }),
                buildPerformanceDaily({ bucketStart: new Date('2026-12-13T08:00:00.000Z'), bucketDate: '2026-12-13', entityType: 'target', entityId: 'target-2', clicks: 633, spend: '230.79' }),
            ]);
        await database.db.insert(finalHourlyReport).values({ accountId: 'ads-account-1', bucketDate: '2026-12-13', reportCreatedAt: new Date('2026-12-20T08:34:00.000Z') });
        const accountInput = {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2026-12-12', endDate: '2026-12-13' },
            comparisonDateRange: { startDate: '2026-12-13', endDate: '2026-12-13' },
            metrics: ['clicks', 'spend'],
        } as const;

        const beforeDaily = await performance(createContext(database), accountInput);

        if (!('points' in beforeDaily)) {
            throw new Error('Expected Account Performance result.');
        }
        expect(beforeDaily.points).toEqual([
            { date: '2026-12-12', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { clicks: 100, spend: 50 } },
            { date: '2026-12-13', status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH', metrics: { clicks: 2335, spend: 831.06 } },
        ]);
        expect(beforeDaily.totals.clicks).toBe(2435);
        expect(beforeDaily.totals.spend).toBeCloseTo(881.06, 2);
        expect(beforeDaily.comparison?.points).toEqual([{ date: '2026-12-13', status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH', metrics: { clicks: 2335, spend: 831.06 } }]);

        const targetBeforeDaily = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'target',
            entityIds: ['target-2'],
            interval: 'day',
            dateRange: { startDate: '2026-12-13', endDate: '2026-12-13' },
            metrics: ['clicks', 'spend'],
        });
        if (!('series' in targetBeforeDaily)) {
            throw new Error('Expected Target Performance result.');
        }
        expect(targetBeforeDaily.series[0]?.points).toEqual([{ date: '2026-12-13', status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH', metrics: { clicks: 835, spend: 300 } }]);

        // A later daily report for Dec 13 lands and agrees with the hourly report.
        await database.db
            .update(performanceDaily)
            .set({ clicks: 835, spend: '300.00' })
            .where(and(eq(performanceDaily.bucketDate, '2026-12-13'), eq(performanceDaily.entityId, 'target-2')));

        const afterDaily = await performance(createContext(database), accountInput);

        if (!('points' in afterDaily)) {
            throw new Error('Expected Account Performance result.');
        }
        expect(afterDaily.points).toEqual([
            { date: '2026-12-12', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { clicks: 100, spend: 50 } },
            { date: '2026-12-13', status: 'SETTLED', metrics: { clicks: 2335, spend: 831.06 } },
        ]);
        expect(afterDaily.comparison?.points).toEqual([{ date: '2026-12-13', status: 'SETTLED', metrics: { clicks: 2335, spend: 831.06 } }]);
    });

    it('settles days before the final-report horizon on the daily-vs-hourly match alone', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db
            .insert(performanceHourly)
            .values([
                buildPerformanceHourly({ bucketStart: new Date('2026-11-20T20:00:00.000Z'), bucketDate: '2026-11-20', bucketHour: 12, clicks: 1800, spend: '640.12' }),
                buildPerformanceHourly({ bucketStart: new Date('2026-11-21T20:00:00.000Z'), bucketDate: '2026-11-21', bucketHour: 12, clicks: 1702, spend: '581.40' }),
            ]);
        await database.db
            .insert(performanceDaily)
            .values([
                buildPerformanceDaily({ bucketStart: new Date('2026-11-20T08:00:00.000Z'), bucketDate: '2026-11-20', entityType: 'target', entityId: 'target-1', clicks: 1800, spend: '640.12' }),
                buildPerformanceDaily({ bucketStart: new Date('2026-11-21T08:00:00.000Z'), bucketDate: '2026-11-21', entityType: 'target', entityId: 'target-1', clicks: 1750, spend: '600.00' }),
            ]);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2026-11-20', endDate: '2026-11-21' },
            metrics: ['clicks', 'spend'],
        });

        if (!('points' in result)) {
            throw new Error('Expected Account Performance result.');
        }
        expect(result.points).toEqual([
            { date: '2026-11-20', status: 'SETTLED', metrics: { clicks: 1800, spend: 640.12 } },
            { date: '2026-11-21', status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH', metrics: { clicks: 1702, spend: 581.4 } },
        ]);
    });

    it('keeps bounded Target hourly points unambiguous across DST fall-back', async () => {
        database = await createTestDatabase();
        await seedAccount(database);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'target',
            entityIds: ['target-1'],
            interval: 'hour',
            dateRange: { startDate: '2026-11-01', endDate: '2026-11-01' },
            metrics: ['spend'],
        });

        if (!('series' in result)) {
            throw new Error('Expected Target Performance result.');
        }
        expect(result.series[0]?.points).toHaveLength(25);
        expect(new Set(result.series[0]?.points.map(point => ('start' in point ? point.start : ''))).size).toBe(25);
    });

    it('rejects exact cardinality overflow before reading performance rows', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        const entityIds = Array.from({ length: 25 }, (_, index) => `target-${index}`);
        let beganQuery = false;

        await expect(
            performance(
                createContext(database),
                {
                    accountId: ACCOUNT_ID,
                    dimension: 'target',
                    entityIds,
                    interval: 'day',
                    dateRange: { startDate: '2026-01-01', endDate: '2026-07-20' },
                    metrics: ['spend'],
                },
                {
                    beforeQuery: async () => {
                        beganQuery = true;
                    },
                }
            )
        ).rejects.toMatchObject({
            code: 'RESULT_TOO_LARGE',
            details: { estimatedPoints: 5025, maxPoints: 5000, dimensions: { dimension: 'target', interval: 'day', entities: 25 } },
        });
        expect(beganQuery).toBe(false);

        await expect(
            performance(createContext(database), {
                accountId: ACCOUNT_ID,
                dimension: 'target',
                entityIds,
                interval: 'day',
                dateRange: { startDate: '2025-01-01', endDate: '2026-02-05' },
                metrics: ['spend'],
            })
        ).rejects.toMatchObject({ code: 'RESULT_TOO_LARGE', details: { maxPoints: 5000 } });
    });

    it('accepts the exact 5,000-point boundary and groups daily observations into calendar months', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        const entityIds = Array.from({ length: 25 }, (_, index) => `B0${String(index).padStart(8, '0')}`);

        const boundary = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'product',
            entityIds,
            interval: 'day',
            dateRange: { startDate: '2026-01-01', endDate: '2026-07-19' },
            metrics: ['spend'],
        });
        if (!('series' in boundary)) {
            throw new Error('Expected Product Performance result.');
        }
        expect(boundary.series).toHaveLength(25);
        expect(boundary.series.reduce((count, series) => count + series.points.length, 0)).toBe(5000);

        await database.db.insert(performanceDaily).values([
            buildPerformanceDaily({ bucketStart: new Date('2026-02-15T08:00:00.000Z'), bucketDate: '2026-02-15', entityType: 'target', entityId: 'target-1', spend: '3.00' }),
            buildPerformanceDaily({
                bucketStart: new Date('2026-02-16T08:00:00.000Z'),
                bucketDate: '2026-02-16',
                entityType: 'target',
                entityId: 'target-2',
                impressions: 1,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
        ]);
        const monthly = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'month',
            dateRange: { startDate: '2026-01-20', endDate: '2026-03-10' },
            metrics: ['spend'],
        });
        if (!('points' in monthly)) {
            throw new Error('Expected Account Performance result.');
        }
        expect(monthly.points).toEqual([
            { month: '2026-01', metrics: { spend: 0 } },
            { month: '2026-02', metrics: { spend: 3 } },
            { month: '2026-03', metrics: { spend: 0 } },
        ]);
        expect(monthly.activity).toEqual({ impressionDays: 2, firstImpressionDate: '2026-02-15', lastImpressionDate: '2026-02-16' });
    });

    it('reports incomplete coverage, authorization failures, and post-query byte limits separately', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(reportDatasetMetadata).values(metadataFor('2026-08-05', { status: 'failed' }));

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
            metrics: ['spend'],
        });
        expect(result.context.coverage).toEqual({
            status: 'INCOMPLETE',
            issues: [
                { date: '2026-08-05', status: 'FAILED' },
                { date: '2026-08-06', status: 'UNKNOWN' },
            ],
        });

        await expect(
            performance(createContext(database, []), {
                accountId: ACCOUNT_ID,
                dimension: 'account',
                interval: 'day',
                dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
                metrics: ['spend'],
            })
        ).rejects.toMatchObject({ code: 'ACCOUNT_ACCESS_DENIED' });

        await expect(
            performance(createContext(database), {
                accountId: ACCOUNT_ID,
                dimension: 'ad',
                interval: 'day',
                dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
                metrics: ['spend'],
            })
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

        await expect(
            performance(createContext(database), {
                accountId: ACCOUNT_ID,
                dimension: 'account',
                entityIds: ['ad-1'],
                interval: 'day',
                dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
                metrics: ['spend'],
            })
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

        await expect(
            performance(
                createContext(database),
                {
                    accountId: ACCOUNT_ID,
                    dimension: 'account',
                    interval: 'day',
                    dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
                    metrics: ['spend'],
                },
                { maxResponseBytes: 1 }
            )
        ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE', details: { maxResponseBytes: 1 } });

        await expect(
            performance(
                createContext(database),
                {
                    accountId: ACCOUNT_ID,
                    dimension: 'account',
                    interval: 'day',
                    dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
                    metrics: ['spend'],
                },
                { beforeQuery: () => new Promise(resolve => setTimeout(resolve, 20)), timeoutMs: 1 }
            )
        ).rejects.toMatchObject({ code: 'EXECUTION_TIMEOUT', details: { timeoutMs: 1 } });
    });

    it('returns a zero-filled series for a campaign id with no rows', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(performanceDaily).values([
            buildPerformanceDaily({ entityType: 'target', entityId: 'target-1', campaignId: 'campaign-1', impressions: 40, clicks: 4, spend: '1.00', sales: '0.00', purchases: 0 }),
            buildPerformanceDaily({
                entityType: 'target',
                entityId: 'target-2',
                campaignId: 'campaign-1',
                adId: 'ad-2',
                impressions: 10,
                clicks: 1,
                spend: '0.50',
                sales: '0.00',
                purchases: 0,
            }),
            buildPerformanceDaily({ entityType: 'target', entityId: 'target-9', campaignId: 'campaign-other', adId: 'ad-9', impressions: 999 }),
        ]);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'campaign',
            entityIds: ['campaign-missing', 'campaign-1'],
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-06' },
            metrics: ['impressions', 'clicks', 'spend'],
        });

        if (!('series' in result)) {
            throw new Error('Expected Campaign Performance result.');
        }
        expect(result.series).toEqual([
            {
                entityId: 'campaign-missing',
                totals: { impressions: 0, clicks: 0, spend: 0 },
                points: [
                    { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 0, clicks: 0, spend: 0 } },
                    { date: '2026-08-06', status: 'SETTLED', metrics: { impressions: 0, clicks: 0, spend: 0 } },
                ],
                activity: { impressionDays: 0, firstImpressionDate: null, lastImpressionDate: null },
            },
            {
                entityId: 'campaign-1',
                totals: { impressions: 50, clicks: 5, spend: 1.5 },
                points: [
                    { date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 50, clicks: 5, spend: 1.5 } },
                    { date: '2026-08-06', status: 'SETTLED', metrics: { impressions: 0, clicks: 0, spend: 0 } },
                ],
                activity: { impressionDays: 1, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-05' },
            },
        ]);
    });

    it('returns comparison coverage separately when the comparison archive is unknown', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db
            .insert(performanceDaily)
            .values(buildPerformanceDaily({ bucketDate: '2026-08-05', entityType: 'target', entityId: 'target-1', impressions: 8, clicks: 1, spend: '1.00', sales: '0.00', purchases: 0 }));
        await database.db.insert(reportDatasetMetadata).values(metadataFor('2026-08-05'));

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2026-08-05', endDate: '2026-08-05' },
            comparisonDateRange: { startDate: '2025-08-05', endDate: '2025-08-06' },
            metrics: ['impressions'],
        });

        expect(result.context.coverage).toEqual({ status: 'COMPLETE', issues: [] });
        expect(result.context.comparison).toEqual({
            dateRange: { startDate: '2025-08-05', endDate: '2025-08-06' },
            coverage: {
                status: 'UNKNOWN',
                issues: [
                    { date: '2025-08-05', status: 'UNKNOWN' },
                    { date: '2025-08-06', status: 'UNKNOWN' },
                ],
            },
        });
        if (!('comparison' in result && result.comparison)) {
            throw new Error('Expected a comparison window.');
        }
        expect(result.points).toEqual([{ date: '2026-08-05', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 8 } }]);
        expect(result.activity).toEqual({ impressionDays: 1, firstImpressionDate: '2026-08-05', lastImpressionDate: '2026-08-05' });
        expect(result.comparison.points).toEqual([
            { date: '2025-08-05', status: 'SETTLED', metrics: { impressions: 0 } },
            { date: '2025-08-06', status: 'SETTLED', metrics: { impressions: 0 } },
        ]);
        expect(result.comparison.activity).toEqual({ impressionDays: 0, firstImpressionDate: null, lastImpressionDate: null });
        expect(result.comparison.totals).toEqual({ impressions: 0 });
    });

    it('rejects a comparison that pushes combined points over 5000 before querying', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        const entityIds = Array.from({ length: 25 }, (_, index) => `campaign-${index}`);
        let beganQuery = false;

        await expect(
            performance(
                createContext(database),
                {
                    accountId: ACCOUNT_ID,
                    dimension: 'campaign',
                    entityIds,
                    interval: 'day',
                    dateRange: { startDate: '2026-01-01', endDate: '2026-07-19' },
                    comparisonDateRange: { startDate: '2025-01-01', endDate: '2025-01-01' },
                    metrics: ['spend'],
                },
                {
                    beforeQuery: async () => {
                        beganQuery = true;
                    },
                }
            )
        ).rejects.toMatchObject({
            code: 'RESULT_TOO_LARGE',
            details: { estimatedPoints: 5025, maxPoints: 5000, dimensions: { dimension: 'campaign', interval: 'day', entities: 25 } },
        });
        expect(beganQuery).toBe(false);
    });

    it('keeps unequal leap-day ranges as separate point lists', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(performanceDaily).values([
            buildPerformanceDaily({
                bucketStart: new Date('2024-02-29T08:00:00.000Z'),
                bucketDate: '2024-02-29',
                entityType: 'target',
                entityId: 'target-1',
                impressions: 4,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
            buildPerformanceDaily({
                bucketStart: new Date('2023-02-28T08:00:00.000Z'),
                bucketDate: '2023-02-28',
                entityType: 'target',
                entityId: 'target-1',
                impressions: 2,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
        ]);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'account',
            interval: 'day',
            dateRange: { startDate: '2024-02-28', endDate: '2024-03-01' },
            comparisonDateRange: { startDate: '2023-02-28', endDate: '2023-03-01' },
            metrics: ['impressions'],
        });

        if (!('comparison' in result && result.comparison)) {
            throw new Error('Expected a comparison window.');
        }
        expect(result.points.map(point => ('date' in point ? point.date : ''))).toEqual(['2024-02-28', '2024-02-29', '2024-03-01']);
        expect(result.comparison.points.map(point => ('date' in point ? point.date : ''))).toEqual(['2023-02-28', '2023-03-01']);
        expect(result.points[1]).toEqual({ date: '2024-02-29', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 4 } });
        expect(result.comparison.points[0]).toEqual({ date: '2023-02-28', status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED', metrics: { impressions: 2 } });
        expect(result.activity).toEqual({ impressionDays: 1, firstImpressionDate: '2024-02-29', lastImpressionDate: '2024-02-29' });
        expect(result.comparison.activity).toEqual({ impressionDays: 1, firstImpressionDate: '2023-02-28', lastImpressionDate: '2023-02-28' });
    });

    it('counts hourly impression days in account-local dates across DST fall-back', async () => {
        database = await createTestDatabase();
        await seedAccount(database);
        await database.db.insert(performanceHourly).values([
            buildPerformanceHourly({
                bucketStart: new Date('2026-11-01T08:00:00.000Z'),
                bucketDate: '2026-11-01',
                bucketHour: 1,
                impressions: 10,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
            buildPerformanceHourly({
                bucketStart: new Date('2026-11-01T09:00:00.000Z'),
                bucketDate: '2026-11-01',
                bucketHour: 1,
                impressions: 7,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
            buildPerformanceHourly({
                bucketStart: new Date('2026-11-02T08:00:00.000Z'),
                bucketDate: '2026-11-02',
                bucketHour: 0,
                impressions: 3,
                clicks: 0,
                spend: '0.00',
                sales: '0.00',
                purchases: 0,
            }),
        ]);

        const result = await performance(createContext(database), {
            accountId: ACCOUNT_ID,
            dimension: 'target',
            entityIds: ['target-1'],
            interval: 'hour',
            dateRange: { startDate: '2026-11-01', endDate: '2026-11-02' },
            metrics: ['impressions'],
        });

        if (!('series' in result)) {
            throw new Error('Expected Target Performance result.');
        }
        expect(result.series[0]?.points).toHaveLength(49);
        expect(result.series[0]?.activity).toEqual({ impressionDays: 2, firstImpressionDate: '2026-11-01', lastImpressionDate: '2026-11-02' });
        expect(result.series[0]?.totals).toEqual({ impressions: 20 });
    });
});

const seedAccount = async (database: TestDatabase) => {
    await database.db.insert(advertiserAccount).values(buildAdvertiserAccount());
    await database.db.insert(campaign).values(buildCampaign());
};

const metadataFor = (date: string, overrides: Partial<ReturnType<typeof buildReportDatasetMetadata>> = {}) =>
    buildReportDatasetMetadata({ periodStart: new Date(`${date}T07:00:00.000Z`), reportId: `report-${date}`, lastProcessedReportId: `report-${date}`, ...overrides });

const createContext = (database: TestDatabase, accessibleAccountIds: string[] = [ACCOUNT_ID]) =>
    createOperationContext({
        amazonAds: createFakeAmazonAdsGateway(),
        db: database.db,
        principal: { accessibleAccountIds, credentialKind: 'session', merchbaseUserId: 'user-1' },
    });
