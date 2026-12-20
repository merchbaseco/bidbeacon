import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { formatInTimeZone } from 'date-fns-tz';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { hourlyReportRowSchema } from '@/config/reports/hourly-target';
import { db } from '@/db/index';
import { withDatabaseRetry } from '@/db/retry';
import { finalHourlyReport, performanceHourly, reportDatasetMetadata } from '@/db/schema';
import { getHourlyStreamOwnershipStart } from '@/utils/date';
import { emitEvent } from '@/utils/events';
import { getTimezoneForCountry } from '@/utils/timezones';
import { findHeldHours, isFinalHourlyReport } from '../utils/interim-hour-guard';
import { normalizeHourlyValue, parseHourlyTimestamp } from '../utils/parse-period-start-timestamp';
import { TargetCache } from '../utils/target-cache';
import type { ParseReportInput, ParseReportOutput } from './input';

const gunzipAsync = promisify(gunzip);

export async function handleHourlyTarget(input: ParseReportInput): Promise<ParseReportOutput> {
    const timezone = getTimezoneForCountry(input.countryCode);
    const streamOwnershipCutoff = getHourlyStreamOwnershipStart(new Date(), timezone);

    const response = await fetch(input.reportUrl, {
        signal: AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
        throw new Error(`Failed to download report: ${response.status} ${response.statusText}`);
    }

    const compressedData = await response.arrayBuffer();
    const decompressedData = await gunzipAsync(Buffer.from(compressedData));

    const rawJson = JSON.parse(decompressedData.toString());
    const rows = z.array(hourlyReportRowSchema).parse(rawJson);

    // Pre-fetch all targets for batch lookup
    const uniqueAdGroupIds = [...new Set(rows.map(r => r['adGroup.id']))];
    const targetCache = await TargetCache.build(uniqueAdGroupIds);

    // Build insert values, tracking any target lookup errors
    let valuesToInsert: (typeof performanceHourly.$inferInsert)[] = [];
    const errors: { error: string }[] = [];
    let streamOwnedRows = 0;

    for (const row of rows) {
        try {
            const normalizedHourValue = normalizeHourlyValue(row['hour.value'], row['date.value']);
            const { bucketStart, bucketDate, bucketHour } = parseHourlyTimestamp(normalizedHourValue, timezone);

            if (bucketStart >= streamOwnershipCutoff) {
                streamOwnedRows += 1;
                continue;
            }

            const entityId = targetCache.getTargetId(row['adGroup.id'], row['target.value'], row['target.matchType']);
            valuesToInsert.push({
                accountId: input.accountId,
                bucketStart,
                bucketDate,
                bucketHour,
                campaignId: row['campaign.id'],
                adGroupId: row['adGroup.id'],
                adId: row['ad.id'],
                entityType: input.reportConfig.entityType,
                entityId,
                impressions: row['metric.impressions'],
                clicks: row['metric.clicks'],
                spend: String(row['metric.totalCost']),
                sales: String(row['metric.sales']),
                purchases: row['metric.purchases'],
            });
        } catch (error) {
            errors.push({
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    // An interim report may not lower an hour below what is stored; a final one is mirrored exactly.
    const isFinal = isFinalHourlyReport(input.periodStart, input.reportCreatedAt, timezone);
    const heldHours = isFinal ? [] : findHeldHours(valuesToInsert, await loadStoredHours(input, valuesToInsert));
    let heldRowCount = 0;
    if (heldHours.length > 0) {
        const heldBuckets = new Set(heldHours.map(hour => hour.bucketStart));
        heldRowCount = valuesToInsert.filter(value => heldBuckets.has(value.bucketStart.toISOString())).length;
        valuesToInsert = valuesToInsert.filter(value => !heldBuckets.has(value.bucketStart.toISOString()));
        console.warn(
            `[hourly-target] Held ${heldHours.length} interim report hour(s) below stored clicks or spend`,
            JSON.stringify({ accountId: input.accountId, periodStart: input.periodStart.toISOString(), reportUid: input.reportUid, heldRowCount, heldHours })
        );
    }

    // Stream-owned and held rows parsed cleanly; the stored values stand for them.
    const keptRows = streamOwnedRows + heldRowCount;

    // Batch insert performance data with progress updates
    const BATCH_SIZE = 1000;
    let insertedCount = 0;
    let changedCount = 0;
    valuesToInsert.sort((left, right) =>
        [left.bucketStart.toISOString(), left.adId, left.entityType, left.entityId].join('|').localeCompare([right.bucketStart.toISOString(), right.adId, right.entityType, right.entityId].join('|'))
    );

    for (let i = 0; i < valuesToInsert.length; i += BATCH_SIZE) {
        const batch = valuesToInsert.slice(i, i + BATCH_SIZE);
        const changedRows = await withDatabaseRetry(() =>
            db
                .insert(performanceHourly)
                .values(batch)
                .onConflictDoUpdate({
                    target: [performanceHourly.accountId, performanceHourly.bucketStart, performanceHourly.adId, performanceHourly.entityType, performanceHourly.entityId],
                    set: {
                        campaignId: sql`excluded.campaign_id`,
                        adGroupId: sql`excluded.ad_group_id`,
                        impressions: sql`excluded.impressions`,
                        clicks: sql`excluded.clicks`,
                        spend: sql`excluded.spend`,
                        sales: sql`excluded.sales`,
                        purchases: sql`excluded.purchases`,
                    },
                    setWhere: sql`(
                        ${performanceHourly.campaignId},
                        ${performanceHourly.adGroupId},
                        ${performanceHourly.impressions},
                        ${performanceHourly.clicks},
                        ${performanceHourly.spend},
                        ${performanceHourly.sales},
                        ${performanceHourly.purchases}
                    ) IS DISTINCT FROM (
                        excluded.campaign_id,
                        excluded.ad_group_id,
                        excluded.impressions,
                        excluded.clicks,
                        excluded.spend,
                        excluded.sales,
                        excluded.purchases
                    )`,
                })
                .returning({ accountId: performanceHourly.accountId })
        );
        changedCount += changedRows.length;
        insertedCount += batch.length;
        await updateProgress(input.reportUid, rows.length, insertedCount + keptRows, errors.length);
    }

    // Final progress update (in case there were no values to insert)
    if (valuesToInsert.length === 0) {
        await updateProgress(input.reportUid, rows.length, keptRows, errors.length);
    }

    // A final report mirrored with no parse errors is the hourly half of a settled day.
    if (isFinal && input.reportCreatedAt && errors.length === 0) {
        await recordFinalHourlyReport(input.accountId, formatInTimeZone(input.periodStart, timezone, 'yyyy-MM-dd'), input.reportCreatedAt);
    }

    return {
        successCount: valuesToInsert.length + keptRows,
        changedCount,
        errorCount: errors.length,
        rowsProcessed: rows.length,
        errorSamples: [...new Set(errors.map(error => error.error))].slice(0, 5),
        heldHours,
    };
}

const loadStoredHours = async (input: ParseReportInput, values: (typeof performanceHourly.$inferInsert)[]) => {
    if (values.length === 0) {
        return [];
    }
    let first = values[0].bucketStart;
    let last = values[0].bucketStart;
    for (const value of values) {
        first = value.bucketStart < first ? value.bucketStart : first;
        last = value.bucketStart > last ? value.bucketStart : last;
    }
    return withDatabaseRetry(() =>
        db
            .select({ bucketStart: performanceHourly.bucketStart, clicks: performanceHourly.clicks, spend: performanceHourly.spend })
            .from(performanceHourly)
            .where(
                and(
                    eq(performanceHourly.accountId, input.accountId),
                    eq(performanceHourly.entityType, input.reportConfig.entityType),
                    gte(performanceHourly.bucketStart, first),
                    lte(performanceHourly.bucketStart, last)
                )
            )
    );
};

const recordFinalHourlyReport = (accountId: string, bucketDate: string, reportCreatedAt: Date) =>
    withDatabaseRetry(() =>
        db
            .insert(finalHourlyReport)
            .values({ accountId, bucketDate, reportCreatedAt })
            .onConflictDoUpdate({
                target: [finalHourlyReport.accountId, finalHourlyReport.bucketDate],
                set: { reportCreatedAt: sql`excluded.report_created_at`, loadedAt: sql`now()` },
                setWhere: sql`${finalHourlyReport.reportCreatedAt} <= excluded.report_created_at`,
            })
    );

async function updateProgress(reportUid: string, totalRecords: number, successRecords: number, errorRecords: number) {
    const [updatedRow] = await db.update(reportDatasetMetadata).set({ totalRecords, successRecords, errorRecords }).where(eq(reportDatasetMetadata.uid, reportUid)).returning();
    emitEvent({
        type: 'report:refreshed',
        row: updatedRow,
    });
}
