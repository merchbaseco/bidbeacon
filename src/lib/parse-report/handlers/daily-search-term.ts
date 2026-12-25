import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { formatInTimeZone } from 'date-fns-tz';
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { dailySearchTermReportRowSchema } from '@/config/reports/daily-search-term';
import { db } from '@/db/index';
import { withDatabaseRetry } from '@/db/retry';
import { ad, reportDatasetMetadata, searchTermDaily } from '@/db/schema';
import { parseDailyTimestamp } from '@/lib/parse-report/utils/parse-period-start-timestamp';
import { TargetCache } from '@/lib/parse-report/utils/target-cache';
import { UNKNOWN_SEARCH_TERM } from '@/lib/search-terms/search-term-values';
import { emitEvent } from '@/utils/events';
import { getTimezoneForCountry } from '@/utils/timezones';
import type { ParseReportInput, ParseReportOutput } from './input';

const gunzipAsync = promisify(gunzip);
const BATCH_SIZE = 1000;

type SearchTermInsert = typeof searchTermDaily.$inferInsert;

/**
 * Parse a daily search-term report into search_term_daily, replacing its date in one
 * transaction. Mirrors the daily target parser: target IDs resolve through TargetCache, rows
 * that fail lookup are counted as errors, and stored rows for those ads are kept.
 */
export const handleDailySearchTerm = async (input: ParseReportInput): Promise<ParseReportOutput> => {
    const timezone = getTimezoneForCountry(input.countryCode);

    const response = await fetch(input.reportUrl, {
        signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
        throw new Error(`Failed to download report: ${response.status} ${response.statusText}`);
    }

    const decompressedData = await gunzipAsync(Buffer.from(await response.arrayBuffer()));
    const rows = z.array(dailySearchTermReportRowSchema).parse(JSON.parse(decompressedData.toString()));

    const targetCache = await TargetCache.build([...new Set(rows.map(row => row['adGroup.id']))]);
    const asinByAdId = await loadAdAsins([...new Set(rows.map(row => row['ad.id']))]);

    const valuesByKey = new Map<string, SearchTermInsert>();
    const errors: string[] = [];
    const errorAdIds = new Set<string>();

    for (const row of rows) {
        try {
            const targetId = targetCache.getTargetId(row['adGroup.id'], row['target.value'], row['target.matchType']);
            const { bucketStart, bucketDate } = parseDailyTimestamp(row['date.value'], timezone);
            const searchTerm = row['searchTerm.value'] ?? UNKNOWN_SEARCH_TERM;
            const key = [bucketDate, row['adGroup.id'], row['ad.id'], targetId, searchTerm].join('\u0000');
            const existing = valuesByKey.get(key);

            if (existing) {
                // Two report rows that resolve to the same stored identity are summed, never dropped.
                existing.impressions += row['metric.impressions'];
                existing.clicks += row['metric.clicks'];
                existing.purchases += row['metric.purchases'];
                existing.spend = addMoney(existing.spend, row['metric.totalCost']);
                existing.sales = addMoney(existing.sales, row['metric.sales']);
                continue;
            }

            valuesByKey.set(key, {
                accountId: input.accountId,
                countryCode: input.countryCode,
                bucketStart,
                bucketDate,
                campaignId: row['campaign.id'],
                adGroupId: row['adGroup.id'],
                adId: row['ad.id'],
                asin: asinByAdId.get(row['ad.id']) ?? null,
                targetId,
                keywordText: row['target.value'],
                matchType: row['target.matchType'],
                searchTerm,
                impressions: row['metric.impressions'],
                clicks: row['metric.clicks'],
                spend: addMoney('0', row['metric.totalCost']),
                sales: addMoney('0', row['metric.sales']),
                purchases: row['metric.purchases'],
            });
        } catch (error) {
            errorAdIds.add(row['ad.id']);
            errors.push(error instanceof Error ? error.message : String(error));
        }
    }

    const valuesToInsert = [...valuesByKey.values()];
    const bucketDate = formatInTimeZone(input.periodStart, timezone, 'yyyy-MM-dd');
    const erroredAdIds = [...errorAdIds];

    await updateProgress(input.reportUid, valuesToInsert.length, 0, errors.length);

    const { changedCount, removedCount } = await withDatabaseRetry(() =>
        db.transaction(async tx => {
            let changed = 0;

            for (let i = 0; i < valuesToInsert.length; i += BATCH_SIZE) {
                const changedRows = await tx
                    .insert(searchTermDaily)
                    .values(valuesToInsert.slice(i, i + BATCH_SIZE))
                    .onConflictDoUpdate({
                        target: [
                            searchTermDaily.accountId,
                            searchTermDaily.countryCode,
                            searchTermDaily.bucketDate,
                            searchTermDaily.adGroupId,
                            searchTermDaily.adId,
                            searchTermDaily.targetId,
                            searchTermDaily.searchTerm,
                        ],
                        set: {
                            bucketStart: sql`excluded.bucket_start`,
                            campaignId: sql`excluded.campaign_id`,
                            asin: sql`excluded.asin`,
                            keywordText: sql`excluded.keyword_text`,
                            matchType: sql`excluded.match_type`,
                            impressions: sql`excluded.impressions`,
                            clicks: sql`excluded.clicks`,
                            spend: sql`excluded.spend`,
                            sales: sql`excluded.sales`,
                            purchases: sql`excluded.purchases`,
                        },
                        setWhere: sql`(
                            ${searchTermDaily.campaignId},
                            ${searchTermDaily.asin},
                            ${searchTermDaily.keywordText},
                            ${searchTermDaily.matchType},
                            ${searchTermDaily.impressions},
                            ${searchTermDaily.clicks},
                            ${searchTermDaily.spend},
                            ${searchTermDaily.sales},
                            ${searchTermDaily.purchases}
                        ) IS DISTINCT FROM (
                            excluded.campaign_id,
                            excluded.asin,
                            excluded.keyword_text,
                            excluded.match_type,
                            excluded.impressions,
                            excluded.clicks,
                            excluded.spend,
                            excluded.sales,
                            excluded.purchases
                        )`,
                    })
                    .returning({ accountId: searchTermDaily.accountId });

                changed += changedRows.length;
            }

            // The report is the whole date for this account and marketplace: drop stored rows it no longer contains. An empty
            // report is treated as suspect and removes nothing; rows for ads whose report rows
            // failed target lookup are kept.
            const removed =
                valuesToInsert.length === 0
                    ? []
                    : await tx
                          .delete(searchTermDaily)
                          .where(
                              and(
                                  eq(searchTermDaily.accountId, input.accountId),
                                  eq(searchTermDaily.countryCode, input.countryCode),
                                  eq(searchTermDaily.bucketDate, bucketDate),
                                  erroredAdIds.length > 0 ? notInArray(searchTermDaily.adId, erroredAdIds) : undefined,
                                  sql`NOT EXISTS (
                                      SELECT 1 FROM jsonb_to_recordset(${JSON.stringify(
                                          valuesToInsert.map(row => ({ ad_group_id: row.adGroupId, ad_id: row.adId, target_id: row.targetId, search_term: row.searchTerm }))
                                      )}::jsonb)
                                          AS report_row(ad_group_id text, ad_id text, target_id text, search_term text)
                                      WHERE report_row.ad_group_id = ${searchTermDaily.adGroupId}
                                          AND report_row.ad_id = ${searchTermDaily.adId}
                                          AND report_row.target_id = ${searchTermDaily.targetId}
                                          AND report_row.search_term = ${searchTermDaily.searchTerm}
                                  )`
                              )
                          )
                          .returning({ accountId: searchTermDaily.accountId });

            return { changedCount: changed + removed.length, removedCount: removed.length };
        })
    );

    await updateProgress(input.reportUid, valuesToInsert.length, valuesToInsert.length, errors.length);

    return {
        successCount: valuesToInsert.length,
        changedCount,
        removedCount,
        errorCount: errors.length,
        rowsProcessed: valuesToInsert.length + errors.length,
        errorSamples: [...new Set(errors)].slice(0, 5),
    };
};

const loadAdAsins = async (adIds: string[]): Promise<Map<string, string>> => {
    const asins = new Map<string, string>();
    for (let i = 0; i < adIds.length; i += BATCH_SIZE) {
        const rows = await db
            .select({ adId: ad.adId, asin: ad.productAsin })
            .from(ad)
            .where(inArray(ad.adId, adIds.slice(i, i + BATCH_SIZE)));
        for (const row of rows) {
            if (row.asin) {
                asins.set(row.adId, row.asin);
            }
        }
    }
    return asins;
};

// Sum currency in integer cents so repeated additions never drift.
const addMoney = (current: string, amount: number): string => ((Math.round(Number(current) * 100) + Math.round(amount * 100)) / 100).toFixed(2);

const updateProgress = async (reportUid: string, totalRecords: number, successRecords: number, errorRecords: number) => {
    const [updatedRow] = await db.update(reportDatasetMetadata).set({ totalRecords, successRecords, errorRecords }).where(eq(reportDatasetMetadata.uid, reportUid)).returning();
    emitEvent({
        type: 'report:refreshed',
        row: updatedRow,
    });
};
