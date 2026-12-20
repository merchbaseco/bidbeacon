import { describe, expect, it } from 'vitest';
import { findHeldHours, isFinalHourlyReport } from './interim-hour-guard';

const TIMEZONE = 'America/Los_Angeles';
// Dec 14, 2026 in the US account's local calendar.
const PERIOD_START = new Date('2026-12-14T08:00:00.000Z');

describe('isFinalHourlyReport', () => {
    it('treats the first-day reconciliation reports as interim', () => {
        // The Dec 16 05:00Z report wrote the incomplete Dec 14 evening.
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-15T11:00:27.347Z'), TIMEZONE)).toBe(false);
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-16T05:00:27.421Z'), TIMEZONE)).toBe(false);
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-17T07:59:59.999Z'), TIMEZONE)).toBe(false);
    });

    it('treats the day-3 report as interim', () => {
        // The Dec 17 08:22Z day-3 report restored Dec 14, but Dec 13's day-3 report was still short.
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-17T08:22:08.218Z'), TIMEZONE)).toBe(false);
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-21T07:59:59.999Z'), TIMEZONE)).toBe(false);
    });

    it('treats a report created on or after T+7 local days as final', () => {
        expect(isFinalHourlyReport(PERIOD_START, new Date('2026-12-21T08:00:00.000Z'), TIMEZONE)).toBe(true);
        // Dec 13's day-7 report, loaded Dec 20 08:34Z, filled in its 21:00-24:00 PT clicks.
        expect(isFinalHourlyReport(new Date('2026-12-13T08:00:00.000Z'), new Date('2026-12-20T08:34:00.000Z'), TIMEZONE)).toBe(true);
    });

    it('treats a report with an unknown creation time as interim', () => {
        expect(isFinalHourlyReport(PERIOD_START, null, TIMEZONE)).toBe(false);
    });

    it('measures T+7 on the local calendar across a DST change', () => {
        // Nov 1, 2026 is the US fall-back day; T+7 local midnight is Nov 8 08:00Z, not 07:00Z.
        const fallBack = new Date('2026-11-01T07:00:00.000Z');
        expect(isFinalHourlyReport(fallBack, new Date('2026-11-08T07:30:00.000Z'), TIMEZONE)).toBe(false);
        expect(isFinalHourlyReport(fallBack, new Date('2026-11-08T08:00:00.000Z'), TIMEZONE)).toBe(true);
    });
});

describe('findHeldHours', () => {
    it('holds the Dec 14 evening hours that arrived with impressions but no clicks or spend', () => {
        // Production Stream totals for Dec 14 17:00-20:00 PT, and the interim report shape.
        const stored = [hour('2026-12-15T01:00:00.000Z', 128, '44.19'), hour('2026-12-15T02:00:00.000Z', 160, '53.83'), hour('2026-12-15T03:00:00.000Z', 145, '50.46')];
        const report = [hour('2026-12-15T01:00:00.000Z', 128, 44.19), hour('2026-12-15T02:00:00.000Z', 0, 0), hour('2026-12-15T03:00:00.000Z', 0, 0)];

        expect(findHeldHours(report, stored)).toEqual([
            { bucketStart: '2026-12-15T02:00:00.000Z', report: { clicks: 0, spend: 0 }, stored: { clicks: 160, spend: 53.83 } },
            { bucketStart: '2026-12-15T03:00:00.000Z', report: { clicks: 0, spend: 0 }, stored: { clicks: 145, spend: 50.46 } },
        ]);
    });

    it('holds a near-zero hour too, without a threshold', () => {
        // Dec 13 21:00 PT: the report kept 5 of Stream's 116 clicks.
        const stored = [hour('2026-12-14T05:00:00.000Z', 116, '38.90')];
        const report = [hour('2026-12-14T05:00:00.000Z', 5, 1.88)];

        expect(findHeldHours(report, stored).map(held => held.bucketStart)).toEqual(['2026-12-14T05:00:00.000Z']);
    });

    it('sums every target row in the hour before comparing', () => {
        const stored = [hour('2026-12-15T02:00:00.000Z', 3, '1.20', 'target-a'), hour('2026-12-15T02:00:00.000Z', 2, '0.80', 'target-b')];
        // One target lost a click, another gained one: the hour as a whole did not drop.
        const report = [hour('2026-12-15T02:00:00.000Z', 2, 0.8, 'target-a'), hour('2026-12-15T02:00:00.000Z', 3, 1.2, 'target-b')];

        expect(findHeldHours(report, stored)).toEqual([]);
    });

    it('lets a report raise an hour or fill one with nothing stored', () => {
        const stored = [hour('2026-12-15T01:00:00.000Z', 79, '28.25')];
        const report = [hour('2026-12-15T01:00:00.000Z', 80, 28.7), hour('2026-12-15T04:00:00.000Z', 119, 43.17)];

        expect(findHeldHours(report, stored)).toEqual([]);
    });

    it('holds an hour whose spend drops even when clicks do not', () => {
        const stored = [hour('2026-12-15T01:00:00.000Z', 10, '4.00')];
        const report = [hour('2026-12-15T01:00:00.000Z', 10, 3.99)];

        expect(findHeldHours(report, stored)).toHaveLength(1);
    });

    it('compares spend in whole cents so float sums do not create phantom drops', () => {
        const stored = [hour('2026-12-15T01:00:00.000Z', 2, '0.30')];
        const report = [hour('2026-12-15T01:00:00.000Z', 1, 0.1, 'target-a'), hour('2026-12-15T01:00:00.000Z', 1, 0.2, 'target-b')];

        expect(findHeldHours(report, stored)).toEqual([]);
    });
});

const hour = (bucketStart: string, clicks: number, spend: string | number, entityId = 'target-1') => ({ bucketStart: new Date(bucketStart), clicks, spend, entityId });
