import { zonedAddDays } from '@/utils/date';

/**
 * Amazon's hourly pipeline is final from the T+7 hourly report. An hourly-grain report created
 * before then is interim: Amazon has been seen to return hours with impressions but almost no
 * clicks or spend that a later report restores (Dec 14, 2026 at T+1, restored at T+3; Dec 13,
 * 2026 still short 21:00-24:00 PT at T+3, restored at T+7).
 */
const FINAL_REPORT_AGE_DAYS = 7;

type HourTotals = { clicks: number; spendCents: number };

export type HeldHour = {
    bucketStart: string;
    report: { clicks: number; spend: number };
    stored: { clicks: number; spend: number };
};

/**
 * A report created on or after T+7 local days is final, and its hours are mirrored exactly.
 * A report without a known creation time is treated as interim.
 */
export const isFinalHourlyReport = (periodStart: Date, reportCreatedAt: Date | null, timezone: string): boolean =>
    reportCreatedAt !== null && reportCreatedAt >= zonedAddDays(periodStart, FINAL_REPORT_AGE_DAYS, timezone);

/**
 * Return the hours an interim report must not write: those where it reports fewer clicks or
 * less spend than the rows already stored for that hour (Stream, or an earlier report).
 * Until a report is final, it can raise an hour's clicks and spend but never lower them.
 */
export const findHeldHours = (reportRows: HourRow[], storedRows: HourRow[]): HeldHour[] => {
    const report = sumByHour(reportRows);
    const stored = sumByHour(storedRows);
    const held: HeldHour[] = [];

    for (const [bucketStart, reportTotals] of report) {
        const storedTotals = stored.get(bucketStart);
        if (!storedTotals) {
            continue;
        }
        if (reportTotals.clicks < storedTotals.clicks || reportTotals.spendCents < storedTotals.spendCents) {
            held.push({ bucketStart, report: toMetrics(reportTotals), stored: toMetrics(storedTotals) });
        }
    }

    return held.sort((left, right) => left.bucketStart.localeCompare(right.bucketStart));
};

type HourRow = { bucketStart: Date; clicks: number; spend: string | number };

const sumByHour = (rows: HourRow[]) => {
    const totals = new Map<string, HourTotals>();
    for (const row of rows) {
        const key = row.bucketStart.toISOString();
        const current = totals.get(key) ?? { clicks: 0, spendCents: 0 };
        current.clicks += row.clicks;
        // Stored spend is numeric(7,2), so compare in whole cents.
        current.spendCents += Math.round(Number(row.spend) * 100);
        totals.set(key, current);
    }
    return totals;
};

const toMetrics = (totals: HourTotals) => ({ clicks: totals.clicks, spend: totals.spendCents / 100 });
