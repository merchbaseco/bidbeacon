import { fromZonedTime } from 'date-fns-tz';
import { describe, expect, it } from 'vitest';
import { getNextRefreshTime, getRefreshSchedule, isEligibleForReport, isPastReportCreationWindow } from '@/lib/report-status-state-machine/eligibility';

const PACIFIC = 'America/Los_Angeles';

describe('report refresh scheduling', () => {
    it('reconciles an hourly-grain date every three hours during its first post-close day', () => {
        const periodStart = localDate(2026, 7, 19);
        const schedule = getRefreshSchedule(periodStart, 'hourly', 'US', 'target');

        expect(schedule.slice(0, 8).map(date => date.toISOString())).toEqual([
            '2026-07-20T10:00:00.000Z',
            '2026-07-20T13:00:00.000Z',
            '2026-07-20T16:00:00.000Z',
            '2026-07-20T19:00:00.000Z',
            '2026-07-20T22:00:00.000Z',
            '2026-07-21T01:00:00.000Z',
            '2026-07-21T04:00:00.000Z',
            '2026-07-21T07:00:00.000Z',
        ]);
    });

    it('adds the 3-day, 7-day, and just-inside-14-day hourly reconciliations', () => {
        const schedule = getRefreshSchedule(localDate(2026, 7, 19), 'hourly', 'US', 'target');

        expect(schedule.slice(8).map(date => date.toISOString())).toEqual(['2026-07-22T07:00:00.000Z', '2026-07-26T07:00:00.000Z', '2026-08-02T04:00:00.000Z']);
    });

    it('advances to the first milestone after the last report creation', () => {
        const periodStart = localDate(2026, 7, 19);
        const firstMilestone = getRefreshSchedule(periodStart, 'hourly', 'US', 'target')[0] ?? null;

        const nextRefreshAt = getNextRefreshTime(
            {
                reportId: null,
                periodStart,
                aggregation: 'hourly',
                entityType: 'target',
                lastReportCreatedAt: firstMilestone,
                countryCode: 'US',
            },
            new Date('2026-07-20T10:01:00.000Z')
        );

        expect(nextRefreshAt?.toISOString()).toBe('2026-07-20T13:00:00.000Z');
    });

    it('marks overdue milestones eligible until a report covers them', () => {
        const periodStart = localDate(2026, 7, 19);
        const schedule = getRefreshSchedule(periodStart, 'hourly', 'US', 'target');

        expect(isEligibleForReport(periodStart, 'hourly', 'target', schedule[0] ?? null, 'US', new Date('2026-07-20T14:00:00.000Z'))).toBe(true);
        expect(isEligibleForReport(periodStart, 'hourly', 'target', schedule[1] ?? null, 'US', new Date('2026-07-20T14:00:00.000Z'))).toBe(false);
    });

    it('uses account-local calendar days across daylight-saving changes', () => {
        const periodStart = localDate(2026, 3, 7);
        const schedule = getRefreshSchedule(periodStart, 'daily', 'US', 'target');

        // T+1 is still standard time; T+3 lands after the spring-forward change.
        expect(schedule[0]?.toISOString()).toBe('2026-03-08T08:00:00.000Z');
        expect(schedule[1]?.toISOString()).toBe('2026-03-10T07:00:00.000Z');
    });

    it('refreshes a closed daily target dataset at T+1, T+3, T+15 and T+43', () => {
        const periodStart = localDate(2026, 11, 5);
        const schedule = getRefreshSchedule(periodStart, 'daily', 'US', 'target');

        expect(schedule.map(milestone => milestone.toISOString())).toEqual(['2026-11-06T08:00:00.000Z', '2026-11-08T08:00:00.000Z', '2026-11-20T08:00:00.000Z', '2026-12-18T08:00:00.000Z']);
        expect(
            getNextRefreshTime({ reportId: null, periodStart, aggregation: 'daily', entityType: 'target', lastReportCreatedAt: new Date('2026-11-06T08:00:14.557Z'), countryCode: 'US' })?.toISOString()
        ).toBe('2026-11-08T08:00:00.000Z');
    });

    it('gives daily search-term reports the same milestones as daily target reports', () => {
        const periodStart = localDate(2026, 11, 5);

        expect(getRefreshSchedule(periodStart, 'daily', 'US', 'search_term')).toEqual(getRefreshSchedule(periodStart, 'daily', 'US', 'target'));
    });

    it('has no hourly search-term schedule', () => {
        const periodStart = localDate(2026, 11, 5);

        expect(getRefreshSchedule(periodStart, 'hourly', 'US', 'search_term')).toEqual([]);
        expect(isEligibleForReport(periodStart, 'hourly', 'search_term', null, 'US', new Date('2026-12-30T00:00:00.000Z'))).toBe(false);
        expect(getNextRefreshTime({ reportId: null, periodStart, aggregation: 'hourly', entityType: 'search_term', lastReportCreatedAt: null, countryCode: 'US' })).toBeNull();
    });

    it('adds the temporary T+60 verification pull to the one sample date only', () => {
        const sample = localDate(2026, 11, 10);

        for (const entityType of ['target', 'search_term'] as const) {
            expect(getRefreshSchedule(sample, 'daily', 'US', entityType).map(milestone => milestone.toISOString())).toEqual([
                '2026-11-11T08:00:00.000Z',
                '2026-11-13T08:00:00.000Z',
                '2026-11-25T08:00:00.000Z',
                '2026-12-23T08:00:00.000Z',
                '2027-01-09T08:00:00.000Z',
            ]);
        }
        expect(getRefreshSchedule(localDate(2026, 11, 11), 'daily', 'US', 'target')).toHaveLength(4);
    });

    it('moves a row scheduled under the old milestones to the next new milestone', () => {
        const periodStart = localDate(2026, 11, 5);
        // Created at the retired T+5 milestone; T+7 is no longer a milestone.
        const lastReportCreatedAt = new Date('2026-11-10T08:00:10.000Z');

        expect(isEligibleForReport(periodStart, 'daily', 'target', lastReportCreatedAt, 'US', new Date('2026-11-12T08:00:00.000Z'))).toBe(false);
        expect(getNextRefreshTime({ reportId: null, periodStart, aggregation: 'daily', entityType: 'target', lastReportCreatedAt, countryCode: 'US' })?.toISOString()).toBe('2026-11-20T08:00:00.000Z');
    });

    it('covers every passed milestone with one report for an old date', () => {
        const periodStart = localDate(2026, 10, 5);
        const now = new Date('2026-12-05T00:00:00.000Z');

        expect(isEligibleForReport(periodStart, 'daily', 'search_term', null, 'US', now)).toBe(true);
        expect(isEligibleForReport(periodStart, 'daily', 'search_term', now, 'US', now)).toBe(false);
        expect(getNextRefreshTime({ reportId: null, periodStart, aggregation: 'daily', entityType: 'search_term', lastReportCreatedAt: now, countryCode: 'US' })).toBeNull();
    });

    it('polls an in-flight report five minutes from now', () => {
        const now = new Date('2026-07-20T10:01:00.000Z');
        const nextRefreshAt = getNextRefreshTime(
            {
                reportId: 'report-id',
                periodStart: localDate(2026, 7, 19),
                aggregation: 'hourly',
                entityType: 'target',
                lastReportCreatedAt: null,
                countryCode: 'US',
            },
            now
        );

        expect(nextRefreshAt?.toISOString()).toBe('2026-07-20T10:06:00.000Z');
    });

    it("never creates a search-term report for a date past Amazon's 65-day window", () => {
        const now = new Date('2026-12-05T18:00:00.000Z');
        const day64 = localDate(2026, 10, 2); // earliest date in the window
        const day66 = localDate(2026, 9, 30);

        expect(isEligibleForReport(day64, 'daily', 'search_term', null, 'US', now)).toBe(true);
        expect(isEligibleForReport(day66, 'daily', 'search_term', null, 'US', now)).toBe(false);
        expect(isPastReportCreationWindow(day66, 'search_term', 'US', now)).toBe(true);
        expect(getNextRefreshTime({ reportId: null, periodStart: day66, aggregation: 'daily', entityType: 'search_term', lastReportCreatedAt: null, countryCode: 'US' }, now)).toBeNull();
        // An in-flight report for that date is still polled.
        expect(
            getNextRefreshTime({ reportId: 'in-flight', periodStart: day66, aggregation: 'daily', entityType: 'search_term', lastReportCreatedAt: null, countryCode: 'US' }, now)?.toISOString()
        ).toBe('2026-12-05T18:05:00.000Z');
        // Target rows have no such window here; the planner deletes them at their own retention edge.
        expect(isPastReportCreationWindow(day66, 'target', 'US', now)).toBe(false);
    });
});

const localDate = (year: number, month: number, day: number): Date => fromZonedTime(new Date(year, month - 1, day), PACIFIC);
