import { zonedStartOfDay, zonedSubtractDays } from '@/utils/date';

const HOURLY_RETENTION_DATE_COUNT = 14;

/**
 * Amazon exposes hourly-grain data for 14 account-local dates, including today.
 * Share the inclusive boundary between metadata creation and cleanup.
 */
export const getHourlyReportRetentionWindow = (now: Date, timezone: string) => {
    const latestPeriodStart = zonedStartOfDay(now, timezone);

    return {
        earliestPeriodStart: zonedSubtractDays(latestPeriodStart, HOURLY_RETENTION_DATE_COUNT - 1, timezone),
        latestPeriodStart,
    };
};

/** BidBeacon keeps search terms 13 months: search_term_daily rows and their report metadata. */
export const SEARCH_TERM_RETENTION_MONTHS = 13;

// Amazon keeps Sponsored Products search-term report data for 65 days.
const SEARCH_TERM_REPORT_DATE_COUNT = 65;

/**
 * Account-local dates Amazon can still serve a search-term report for, including today.
 * Search-term metadata rows are created inside this window; they are kept for 13 months.
 */
export const getSearchTermReportWindow = (now: Date, timezone: string) => {
    const latestPeriodStart = zonedStartOfDay(now, timezone);

    return {
        earliestPeriodStart: zonedSubtractDays(latestPeriodStart, SEARCH_TERM_REPORT_DATE_COUNT - 1, timezone),
        latestPeriodStart,
    };
};
