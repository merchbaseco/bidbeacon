import { formatInTimeZone } from 'date-fns-tz';
import type { PerformanceRange } from '@/dashboard/routes/components/performance-metrics-config';
import { getPerformanceRange } from '@/lib/performance-range';

const ALL_TIME_FALLBACK_START = new Date(Date.UTC(2000, 0, 1));

export const getTableRange = ({ range, customRange, timezone }: { range: PerformanceRange; customRange: { start: string; end: string } | null; timezone: string }) => {
    const hasCustomRange = Boolean(customRange?.start && customRange?.end);
    const { rangeStartUtc, rangeEndUtc } = getPerformanceRange({
        range,
        timezone,
        customRange: hasCustomRange ? customRange : null,
        allTimeStartUtc: range === 'all_time' ? ALL_TIME_FALLBACK_START : null,
    });

    return {
        startDate: formatInTimeZone(rangeStartUtc, timezone, 'MM-dd-yyyy'),
        endDate: formatInTimeZone(rangeEndUtc, timezone, 'MM-dd-yyyy'),
    };
};
