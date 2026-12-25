import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableRange } from '@/dashboard/routes/components/performance-table-range';

const timezone = 'America/Los_Angeles';
const originalTimezone = process.env.TZ;

const NOON_PACIFIC = new Date('2026-08-05T19:00:00.000Z');
const LATE_EVENING_PACIFIC = new Date('2026-08-06T06:30:00.000Z');

describe.each([
    { browserTimezone: 'America/New_York', localHourAtNoonUtc: 8 },
    { browserTimezone: 'UTC', localHourAtNoonUtc: 12 },
    { browserTimezone: 'Asia/Tokyo', localHourAtNoonUtc: 21 },
])('getTableRange for a Pacific account in a $browserTimezone browser', ({ browserTimezone, localHourAtNoonUtc }) => {
    beforeEach(() => {
        process.env.TZ = browserTimezone;
        vi.useFakeTimers({ now: NOON_PACIFIC, toFake: ['Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        if (originalTimezone === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = originalTimezone;
        }
    });

    it('runs in the browser timezone it names', () => {
        expect(new Date('2026-08-05T12:00:00.000Z').getHours()).toBe(localHourAtNoonUtc);
    });

    it.each([
        { moment: 'noon', now: NOON_PACIFIC },
        { moment: 'late evening, when UTC is already on the next day', now: LATE_EVENING_PACIFIC },
    ])('uses the account days at $moment', ({ now }) => {
        vi.setSystemTime(now);

        expect(getTableRange({ range: 'today', customRange: null, timezone })).toEqual({ startDate: '08-05-2026', endDate: '08-05-2026' });
        expect(getTableRange({ range: 'yesterday', customRange: null, timezone })).toEqual({ startDate: '08-04-2026', endDate: '08-04-2026' });
        expect(getTableRange({ range: 'last_30_days', customRange: null, timezone })).toEqual({ startDate: '07-07-2026', endDate: '08-05-2026' });
        expect(getTableRange({ range: 'this_month', customRange: null, timezone })).toEqual({ startDate: '08-01-2026', endDate: '08-05-2026' });
    });

    it('keeps the first and last day of a custom range', () => {
        expect(getTableRange({ range: 'today', customRange: { start: '2026-07-10', end: '2026-07-12' }, timezone })).toEqual({ startDate: '07-10-2026', endDate: '07-12-2026' });
    });
});
