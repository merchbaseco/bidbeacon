import { and, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { reportDatasetMetadata } from '@/db/schema';
import { getSearchTermReportWindow } from '@/lib/report-retention';
import { emitEvent } from '@/utils/events';

/**
 * Retire search-term rows that fell out of Amazon's 65-day window without a report in flight.
 * They stay as coverage evidence for 13 months but are never dispatched again: nextRefreshAt
 * is cleared, and a date that never produced a report is marked `expired`. Rows with a report
 * in flight or a claim in progress are left alone, so polling and parsing still finish.
 */
export const parkExpiredSearchTermRows = async (accountId: string, countryCode: string, now: Date, timezone: string): Promise<number> => {
    const { earliestPeriodStart } = getSearchTermReportWindow(now, timezone);
    const parked = await db
        .update(reportDatasetMetadata)
        .set({
            nextRefreshAt: null,
            status: sql`CASE WHEN ${reportDatasetMetadata.lastProcessedReportId} IS NULL THEN 'expired' ELSE ${reportDatasetMetadata.status} END`,
        })
        .where(
            and(
                eq(reportDatasetMetadata.accountId, accountId),
                eq(reportDatasetMetadata.countryCode, countryCode),
                eq(reportDatasetMetadata.entityType, 'search_term'),
                lt(reportDatasetMetadata.periodStart, earliestPeriodStart),
                isNull(reportDatasetMetadata.reportId),
                eq(reportDatasetMetadata.refreshing, false),
                or(isNotNull(reportDatasetMetadata.nextRefreshAt), and(isNull(reportDatasetMetadata.lastProcessedReportId), ne(reportDatasetMetadata.status, 'expired')))
            )
        )
        .returning();

    for (const row of parked) {
        emitEvent({ type: 'report:refreshed', row });
    }
    return parked.length;
};
