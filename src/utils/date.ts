/**
 * Date utility functions using date-fns-tz for timezone-aware date operations.
 * All functions work with UTC timezone by default.
 */

import { addDays, addHours, startOfDay, startOfHour, subDays, subHours, subMonths } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

/**
 * Get the current date/time in UTC.
 */
export function utcNow(): Date {
    return new Date();
}

/**
 * Subtract hours from a date in UTC.
 */
export function utcSubtractHours(date: Date, hours: number): Date {
    return subHours(date, hours);
}

// ============================================================================
// Timezone-aware date functions
// ============================================================================

/**
 * Get the start of the hour in the specified timezone for a given date.
 */
export function zonedTopOfHour(date: Date, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const startOfHourZoned = startOfHour(zonedDate);
    return fromZonedTime(startOfHourZoned, timezone);
}

/**
 * Oldest complete hourly bucket owned by the trailing Marketing Stream window.
 * Reports own strictly older buckets, so both writers use the same boundary.
 */
export const getHourlyStreamOwnershipStart = (now: Date, timezone: string): Date => zonedTopOfHour(utcSubtractHours(now, 24), timezone);

/**
 * Get the start of the day in the specified timezone for a given date.
 */
export function zonedStartOfDay(date: Date, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const startOfDayZoned = startOfDay(zonedDate);
    return fromZonedTime(startOfDayZoned, timezone);
}

/**
 * Get the current date/time (always returns UTC Date object).
 * The timezone parameter is kept for API consistency but not used.
 */
export function zonedNow(_timezone: string): Date {
    return new Date();
}

/**
 * Add hours to a date in the specified timezone.
 */
export function zonedAddHours(date: Date, hours: number, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const added = addHours(zonedDate, hours);
    return fromZonedTime(added, timezone);
}

/**
 * Subtract hours from a date in the specified timezone.
 */
export function zonedSubtractHours(date: Date, hours: number, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subHours(zonedDate, hours);
    return fromZonedTime(subtracted, timezone);
}

/**
 * Add days to a date in the specified timezone.
 */
export function zonedAddDays(date: Date, days: number, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const added = addDays(zonedDate, days);
    return fromZonedTime(added, timezone);
}

/**
 * Subtract days from a date in the specified timezone.
 */
export function zonedSubtractDays(date: Date, days: number, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subDays(zonedDate, days);
    return fromZonedTime(subtracted, timezone);
}

/**
 * Subtract months from a date in the specified timezone.
 */
export function zonedSubtractMonths(date: Date, months: number, timezone: string): Date {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subMonths(zonedDate, months);
    return fromZonedTime(subtracted, timezone);
}
