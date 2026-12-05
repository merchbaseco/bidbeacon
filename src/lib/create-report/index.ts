import { formatInTimeZone } from 'date-fns-tz';
import { eq } from 'drizzle-orm';
import { createReport } from '@/amazon-ads/create-report.js';
import { getReportConfig } from '@/config/reports/configs.js';
import { db } from '@/db/index.js';
import { advertiserAccount } from '@/db/schema.js';
import { isReportSourceEnabled } from '@/lib/report-source-control.js';
import type { AggregationType, EntityType } from '@/types/reports.js';
import { getTimezoneForCountry } from '@/utils/timezones';

export type CreateReportForDatasetInput = {
    accountId: string;
    countryCode: string;
    timestamp: string;
    aggregation: AggregationType;
    entityType: EntityType;
};

/**
 * Creates a report via Amazon Ads API.
 * Returns the reportId if successful, throws an error otherwise.
 */
export async function createReportForDataset(input: CreateReportForDatasetInput): Promise<string> {
    const reportConfig = getReportConfig(input.aggregation, input.entityType);

    // Every creation path (dispatcher, manual refresh, reports.create) honors the source's off switch.
    if (!(await isReportSourceEnabled(input.accountId, input.entityType))) {
        throw new Error(`${input.entityType} reports are switched off for account ${input.accountId}.`);
    }
    const date = new Date(input.timestamp);

    // Find the advertiser account
    const account = await db.query.advertiserAccount.findFirst({
        where: eq(advertiserAccount.adsAccountId, input.accountId),
        columns: {
            adsAccountId: true,
        },
    });

    if (!account) {
        throw new Error('Advertiser account not found');
    }

    // Calculate date window
    const windowStart = new Date(input.timestamp);

    const timezone = getTimezoneForCountry(input.countryCode);
    const formatDate = (date: Date): string => formatInTimeZone(date, timezone, 'yyyy-MM-dd');

    const startDate = formatDate(windowStart);
    const endDate = startDate;

    // Create the report via Amazon Ads API
    let reportId: string;
    try {
        const response = await createReport(
            {
                accessRequestedAccounts: [
                    {
                        advertiserAccountId: account.adsAccountId,
                    },
                ],
                reports: [
                    {
                        format: reportConfig.format,
                        periods: [
                            {
                                datePeriod: {
                                    startDate,
                                    endDate,
                                },
                            },
                        ],
                        query: {
                            fields: reportConfig.fields,
                        },
                    },
                ],
            },
            'na',
            getReportPriority(date, input.entityType)
        );

        if (!response.success || response.success.length === 0) {
            throw new Error(
                `Failed to create ${input.aggregation} ${input.entityType} report - API response did not contain success data (account: ${input.accountId}, period: ${input.timestamp}, date range: ${startDate} to ${endDate})`
            );
        }

        reportId = response.success[0]?.report?.reportId || '';
        if (!reportId) {
            throw new Error(`Failed to create ${input.aggregation} ${input.entityType} report - no reportId returned from API (account: ${input.accountId}, period: ${input.timestamp})`);
        }
    } catch (error) {
        // Wrap error with context about what we were trying to create
        if (error instanceof Error) {
            throw new Error(
                `Failed to create ${input.aggregation} ${input.entityType} report for account ${input.accountId} (period: ${input.timestamp}, date range: ${startDate} to ${endDate}): ${error.message}`,
                { cause: error }
            );
        }
        throw error;
    }

    return reportId;
}

// Lower numbers run first when creates are queued in the governor at the same moment. The
// governor itself is first-come at slot time, so cross-account target-first ordering is
// enforced by the dispatcher (it offers no search-term create while any target create is
// due or waiting in the region); this priority only breaks same-instant ties.
const SEARCH_TERM_REPORT_PRIORITY = 9;

const getReportPriority = (periodStart: Date, entityType: EntityType): number => {
    if (entityType === 'search_term') {
        return SEARCH_TERM_REPORT_PRIORITY;
    }
    const ageMs = Math.max(0, Date.now() - periodStart.getTime());
    const ageDays = ageMs / (24 * 60 * 60 * 1000);
    if (ageDays <= 3) {
        return 0;
    }
    if (ageDays <= 14) {
        return 4;
    }
    return 8;
};
