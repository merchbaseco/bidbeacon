import { and, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '@/db/index';
import { reportDatasetMetadata } from '@/db/schema';
import { getSearchTermReportWindow } from '@/lib/report-retention';
import { emitEvent } from '@/utils/events';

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
