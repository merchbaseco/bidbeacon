import { zonedAddDays } from '@/utils/date';

// WARNING: T+3 is not always final. Three evening hours were still nearly empty at T+3 (2026-12), and such a report replaces better Stream numbers.
const FINAL_REPORT_AGE_DAYS = 3;

type HourTotals = { clicks: number; spendCents: number };

export type HeldHour = {
    bucketStart: string;
    report: { clicks: number; spend: number };
    stored: { clicks: number; spend: number };
};

export const isFinalHourlyReport = (periodStart: Date, reportCreatedAt: Date | null, timezone: string): boolean =>
    reportCreatedAt !== null && reportCreatedAt >= zonedAddDays(periodStart, FINAL_REPORT_AGE_DAYS, timezone);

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
        current.spendCents += Math.round(Number(row.spend) * 100);
        totals.set(key, current);
    }
    return totals;
};

const toMetrics = (totals: HourTotals) => ({ clicks: totals.clicks, spend: totals.spendCents / 100 });
