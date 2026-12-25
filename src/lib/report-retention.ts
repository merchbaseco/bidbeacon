import { zonedStartOfDay, zonedSubtractDays } from '@/utils/date';

const HOURLY_RETENTION_DATE_COUNT = 14;

export const getHourlyReportRetentionWindow = (now: Date, timezone: string) => {
    const latestPeriodStart = zonedStartOfDay(now, timezone);

    return {
        earliestPeriodStart: zonedSubtractDays(latestPeriodStart, HOURLY_RETENTION_DATE_COUNT - 1, timezone),
        latestPeriodStart,
    };
};

export const SEARCH_TERM_RETENTION_MONTHS = 13;

// WARNING: 65 is unverified. A create outside Amazon's window fails and wastes the region's only report slot.
const SEARCH_TERM_REPORT_DATE_COUNT = 65;

export const getSearchTermReportWindow = (now: Date, timezone: string) => {
    const latestPeriodStart = zonedStartOfDay(now, timezone);

    return {
        earliestPeriodStart: zonedSubtractDays(latestPeriodStart, SEARCH_TERM_REPORT_DATE_COUNT - 1, timezone),
        latestPeriodStart,
    };
};
