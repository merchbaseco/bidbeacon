import { describe, expect, it } from 'vitest';
import { getHourlyReportRetentionWindow, getSearchTermReportWindow } from '@/lib/report-retention';

describe('hourly report retention', () => {
    it('keeps exactly 14 account-local dates including today', () => {
        const window = getHourlyReportRetentionWindow(new Date('2026-07-21T23:30:00.000Z'), 'America/Los_Angeles');

        expect(window.latestPeriodStart.toISOString()).toBe('2026-07-21T07:00:00.000Z');
        expect(window.earliestPeriodStart.toISOString()).toBe('2026-07-08T07:00:00.000Z');
    });

    it('uses local calendar days across daylight-saving changes', () => {
        const window = getHourlyReportRetentionWindow(new Date('2026-03-10T18:00:00.000Z'), 'America/Los_Angeles');

        expect(window.latestPeriodStart.toISOString()).toBe('2026-03-10T07:00:00.000Z');
        expect(window.earliestPeriodStart.toISOString()).toBe('2026-02-25T08:00:00.000Z');
    });
});

describe('search-term report window', () => {
    it("covers Amazon's 65 account-local dates including today", () => {
        const window = getSearchTermReportWindow(new Date('2026-12-05T18:00:00.000Z'), 'America/Los_Angeles');

        expect(window.latestPeriodStart.toISOString()).toBe('2026-12-05T08:00:00.000Z');
        expect(window.earliestPeriodStart.toISOString()).toBe('2026-10-02T07:00:00.000Z');
    });
});
