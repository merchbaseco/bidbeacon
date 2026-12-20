import { fromZonedTime } from 'date-fns-tz';
import { and, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import { finalHourlyReport, performanceDaily, performanceHourly } from '@/db/schema';
import type { OperationContext } from './operation-context';
import type { DayEstimateReason } from './performance-schemas';

export type DaySettlement = { status: 'ESTIMATE'; reason: DayEstimateReason } | { status: 'SETTLED' };

type DayTotals = { bucketDate: string; clicks: number | string; spend: number | string };

/**
 * Dates before this one predate `final_hourly_report`: migration 0067 could only backfill the 14
 * account-local dates of hourly report metadata on hand when it shipped. Such a date settles on the
 * daily-vs-hourly match alone. A fixed date, so no day can move from settled back to estimate as
 * time passes. It must sit between 13 and 7 days before the deploy that runs 0067: earlier leaves
 * days with no record, later settles days that have not reached T+7.
 */
export const FINAL_HOURLY_REPORT_HORIZON = '2026-12-13';

/**
 * Whether each account-local date in the range is settled or still an estimate.
 *
 * A day is settled when its daily total matches the sum of its hourly points (spend within $0.01,
 * clicks exact) and, from `FINAL_HOURLY_REPORT_HORIZON` on, Amazon's final hourly report (T+7 or
 * later, see `isFinalHourlyReport`) has loaded for it with no parse errors. Everything else is an
 * estimate, including days still covered by Stream or an interim report.
 */
export const queryDaySettlement = async (
    db: OperationContext['db'],
    account: { adsAccountId: string },
    dateRange: { startDate: string; endDate: string },
    timezone: string
): Promise<Map<string, DaySettlement>> => {
    const dates = dateSequence(dateRange);
    const finalDates = (
        await db
            .select({ bucketDate: finalHourlyReport.bucketDate })
            .from(finalHourlyReport)
            .where(and(eq(finalHourlyReport.accountId, account.adsAccountId), gte(finalHourlyReport.bucketDate, dateRange.startDate), lte(finalHourlyReport.bucketDate, dateRange.endDate)))
    ).map(row => row.bucketDate);
    const final = new Set(finalDates);
    const checkedDates = dates.filter(date => final.has(date) || date < FINAL_HOURLY_REPORT_HORIZON);
    if (checkedDates.length === 0) {
        return resolveDaySettlement(dates, finalDates, [], []);
    }

    const daily = await db
        .select({
            bucketDate: performanceDaily.bucketDate,
            clicks: sql<number>`coalesce(sum(${performanceDaily.clicks}), 0)`,
            spend: sql<string>`coalesce(sum(${performanceDaily.spend}), 0)`,
        })
        .from(performanceDaily)
        .where(and(eq(performanceDaily.accountId, account.adsAccountId), eq(performanceDaily.entityType, 'target'), inArray(performanceDaily.bucketDate, checkedDates)))
        .groupBy(performanceDaily.bucketDate);
    const hourly = await db
        .select({
            bucketDate: performanceHourly.bucketDate,
            clicks: sql<number>`coalesce(sum(${performanceHourly.clicks}), 0)`,
            spend: sql<string>`coalesce(sum(${performanceHourly.spend}), 0)`,
        })
        .from(performanceHourly)
        .where(
            and(
                eq(performanceHourly.accountId, account.adsAccountId),
                eq(performanceHourly.entityType, 'target'),
                gte(performanceHourly.bucketStart, fromZonedTime(`${dateRange.startDate}T00:00:00`, timezone)),
                lt(performanceHourly.bucketStart, fromZonedTime(`${nextDate(dateRange.endDate)}T00:00:00`, timezone)),
                inArray(performanceHourly.bucketDate, checkedDates)
            )
        )
        .groupBy(performanceHourly.bucketDate);

    return resolveDaySettlement(dates, finalDates, daily, hourly);
};

/**
 * Decide each date's status from the final-report record and the account's daily and hourly totals.
 * A date before the horizon with daily rows but no hourly rows has nothing to check against, so it
 * stays an estimate and keeps its daily figure.
 */
export const resolveDaySettlement = (dates: string[], finalDates: string[], daily: DayTotals[], hourly: DayTotals[]): Map<string, DaySettlement> => {
    const final = new Set(finalDates);
    const dailyByDate = new Map(daily.map(row => [String(row.bucketDate), toCents(row)]));
    const hourlyByDate = new Map(hourly.map(row => [String(row.bucketDate), toCents(row)]));

    return new Map(
        dates.map((date): [string, DaySettlement] => {
            const beforeHorizon = date < FINAL_HOURLY_REPORT_HORIZON;
            if (!(final.has(date) || beforeHorizon) || (beforeHorizon && dailyByDate.has(date) && !hourlyByDate.has(date))) {
                return [date, { status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED' }];
            }
            const dailyTotals = dailyByDate.get(date) ?? { clicks: 0, spendCents: 0 };
            const hourlyTotals = hourlyByDate.get(date) ?? { clicks: 0, spendCents: 0 };
            const matches = dailyTotals.clicks === hourlyTotals.clicks && Math.abs(dailyTotals.spendCents - hourlyTotals.spendCents) <= SPEND_TOLERANCE_CENTS;
            return [date, matches ? { status: 'SETTLED' } : { status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH' }];
        })
    );
};

const SPEND_TOLERANCE_CENTS = 1;

const toCents = (row: DayTotals) => ({ clicks: Number(row.clicks), spendCents: Math.round(Number(row.spend) * 100) });

const dateSequence = (dateRange: { startDate: string; endDate: string }) => {
    const dates: string[] = [];
    for (let cursor = dateRange.startDate; cursor <= dateRange.endDate; cursor = nextDate(cursor)) {
        dates.push(cursor);
    }
    return dates;
};

// Calendar arithmetic in UTC, so the process time zone's DST changes cannot repeat or skip a date.
const nextDate = (date: string) => new Date(Date.parse(`${date}T00:00:00.000Z`) + DAY_MS).toISOString().slice(0, 10);

const DAY_MS = 86_400_000;
