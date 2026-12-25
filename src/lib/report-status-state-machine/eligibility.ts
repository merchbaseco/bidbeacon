import { formatInTimeZone } from 'date-fns-tz';
import { getSearchTermReportWindow } from '@/lib/report-retention';
import { AGGREGATION_TYPES, type AggregationType, ENTITY_TYPES, type EntityType } from '@/types/reports';
import { zonedAddDays, zonedAddHours } from '@/utils/date';
import { getTimezoneForCountry } from '@/utils/timezones';

// WARNING: Keep 43. A conversion can be restated up to 42 days after the click, and no earlier report would show it (unverified).
const DAILY_REFRESH_DAYS = [1, 3, 15, 43] as const;
const HOURLY_FIRST_DAY_HOURS = [3, 6, 9, 12, 15, 18, 21, 24] as const;

const DAILY_VERIFICATION_SAMPLE_DATE = '2026-11-10';
const DAILY_VERIFICATION_SAMPLE_DAYS = 60;

export const getRefreshSchedule = (periodStart: Date, aggregation: AggregationType, countryCode: string, entityType: EntityType): Date[] => {
    const timezone = getTimezoneForCountry(countryCode);

    if (aggregation === 'daily') {
        const days: number[] = [...DAILY_REFRESH_DAYS];
        if (formatInTimeZone(periodStart, timezone, 'yyyy-MM-dd') === DAILY_VERIFICATION_SAMPLE_DATE) {
            days.push(DAILY_VERIFICATION_SAMPLE_DAYS);
        }
        return days.map(day => zonedAddDays(periodStart, day, timezone));
    }

    if (entityType !== 'target') {
        return [];
    }

    const dayClose = zonedAddDays(periodStart, 1, timezone);
    return [
        ...HOURLY_FIRST_DAY_HOURS.map(hours => zonedAddHours(dayClose, hours, timezone)),
        zonedAddDays(periodStart, 3, timezone),
        zonedAddDays(periodStart, 7, timezone),
        zonedAddHours(zonedAddDays(periodStart, 13, timezone), 21, timezone),
    ];
};

export const isEligibleForReport = (
    periodStart: Date,
    aggregation: AggregationType,
    entityType: EntityType,
    lastReportCreatedAt: Date | null,
    countryCode: string,
    now: Date = new Date()
): boolean => {
    if (!(isAggregationType(aggregation) && isEntityType(entityType))) {
        return false;
    }
    if (isPastReportCreationWindow(periodStart, entityType, countryCode, now)) {
        return false;
    }

    return getRefreshSchedule(periodStart, aggregation, countryCode, entityType).some(milestone => milestone <= now && (!lastReportCreatedAt || lastReportCreatedAt < milestone));
};

export const getNextRefreshTime = (
    row: {
        reportId: string | null;
        periodStart: Date;
        aggregation: AggregationType | string;
        entityType: EntityType | string;
        lastReportCreatedAt: Date | null;
        countryCode: string;
    },
    now: Date = new Date()
): Date | null => {
    if (row.reportId) {
        return new Date(now.getTime() + 5 * 60 * 1000);
    }

    if (!(isAggregationType(row.aggregation) && isEntityType(row.entityType))) {
        return null;
    }
    if (isPastReportCreationWindow(row.periodStart, row.entityType, row.countryCode, now)) {
        return null;
    }

    return getRefreshSchedule(row.periodStart, row.aggregation, row.countryCode, row.entityType).find(milestone => !row.lastReportCreatedAt || row.lastReportCreatedAt < milestone) ?? null;
};

export const isPastReportCreationWindow = (periodStart: Date, entityType: EntityType, countryCode: string, now: Date = new Date()): boolean =>
    entityType === 'search_term' && periodStart < getSearchTermReportWindow(now, getTimezoneForCountry(countryCode)).earliestPeriodStart;

const isAggregationType = (value: string | AggregationType): value is AggregationType => AGGREGATION_TYPES.includes(value as AggregationType);

const isEntityType = (value: string | EntityType): value is EntityType => ENTITY_TYPES.includes(value as EntityType);
