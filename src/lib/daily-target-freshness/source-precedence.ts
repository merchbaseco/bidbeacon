import { formatInTimeZone } from 'date-fns-tz';
import { getHourlyStreamOwnershipStart, zonedAddDays, zonedStartOfDay, zonedSubtractDays } from '@/utils/date';

const FRESHNESS_WINDOW_DAYS = 3;
// WARNING: Healthy Stream gaps last 20-40 minutes (measured 2026-11-08). A much shorter limit marks a working Stream as stale.
const STREAM_RECEIPT_MAX_AGE_MS = 90 * 60 * 1000;

type ReportFreshness = {
    lastReportCreatedAt: Date | null;
    lastProcessedReportId: string | null;
    reportId: string | null;
    status: string;
};

export type FreshnessDate = {
    bucketDate: string;
    periodStart: Date;
    periodEnd: Date;
};

export type DailyTargetSourceDecision = {
    source: 'hourly' | 'daily';
    reason: 'no-hourly-data' | 'no-daily-report' | 'hourly-newer' | 'daily-newer';
    hourlyAsOf: Date | null;
    dailyAsOf: Date | null;
    streamAsOf: Date | null;
    hourlyReportAsOf: Date | null;
};

export const getFreshnessDates = (now: Date, timezone: string): FreshnessDate[] => {
    const todayStart = zonedStartOfDay(now, timezone);
    return Array.from({ length: FRESHNESS_WINDOW_DAYS }, (_, offset) => {
        const periodStart = zonedSubtractDays(todayStart, offset, timezone);
        return {
            bucketDate: formatInTimeZone(periodStart, timezone, 'yyyy-MM-dd'),
            periodStart,
            periodEnd: zonedAddDays(periodStart, 1, timezone),
        };
    });
};

export const resolveStreamAsOf = (input: { hasEntityId: boolean; rollupStartedAt: Date | null; latestReceivedAt: Date | null; now: Date }): Date | null => {
    if (!(input.hasEntityId && input.rollupStartedAt && input.latestReceivedAt)) {
        return null;
    }
    if (input.now.getTime() - input.latestReceivedAt.getTime() > STREAM_RECEIPT_MAX_AGE_MS) {
        return null;
    }
    return input.latestReceivedAt < input.rollupStartedAt ? input.latestReceivedAt : input.rollupStartedAt;
};

export const chooseDailyTargetSource = (input: {
    period: Pick<FreshnessDate, 'periodEnd'>;
    daily: Pick<ReportFreshness, 'lastReportCreatedAt'> | null;
    hourly: ReportFreshness | null;
    streamRolledUpAt: Date | null;
    timezone: string;
}): DailyTargetSourceDecision => {
    const streamAsOf = input.streamRolledUpAt && input.period.periodEnd > getHourlyStreamOwnershipStart(input.streamRolledUpAt, input.timezone) ? input.streamRolledUpAt : null;
    const hourlyReportAsOf = getProcessedReportAsOf(input.hourly);
    const hourlyAsOf = latest(streamAsOf, hourlyReportAsOf);
    const dailyAsOf = input.daily?.lastReportCreatedAt ?? null;
    const decision = { hourlyAsOf, dailyAsOf, streamAsOf, hourlyReportAsOf };

    if (!hourlyAsOf) {
        return { source: 'daily', reason: 'no-hourly-data', ...decision };
    }
    if (!dailyAsOf) {
        return { source: 'hourly', reason: 'no-daily-report', ...decision };
    }
    if (hourlyAsOf > dailyAsOf) {
        return { source: 'hourly', reason: 'hourly-newer', ...decision };
    }
    return { source: 'daily', reason: 'daily-newer', ...decision };
};

const getProcessedReportAsOf = (report: ReportFreshness | null): Date | null => {
    if (!report?.lastProcessedReportId || report.reportId || report.status !== 'completed') {
        return null;
    }
    return report.lastReportCreatedAt;
};

const latest = (left: Date | null, right: Date | null): Date | null => {
    if (!left) {
        return right;
    }
    if (!right) {
        return left;
    }
    return left > right ? left : right;
};
