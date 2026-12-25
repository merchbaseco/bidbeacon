import { addDays, addHours, startOfDay, startOfHour, subDays, subHours, subMonths } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

export const utcNow = (): Date => {
    return new Date();
};

export const utcSubtractHours = (date: Date, hours: number): Date => {
    return subHours(date, hours);
};

export const zonedTopOfHour = (date: Date, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const startOfHourZoned = startOfHour(zonedDate);
    return fromZonedTime(startOfHourZoned, timezone);
};

export const getHourlyStreamOwnershipStart = (now: Date, timezone: string): Date => zonedTopOfHour(utcSubtractHours(now, 24), timezone);

export const zonedStartOfDay = (date: Date, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const startOfDayZoned = startOfDay(zonedDate);
    return fromZonedTime(startOfDayZoned, timezone);
};

export const zonedNow = (): Date => {
    return new Date();
};

export const zonedAddHours = (date: Date, hours: number, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const added = addHours(zonedDate, hours);
    return fromZonedTime(added, timezone);
};

export const zonedSubtractHours = (date: Date, hours: number, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subHours(zonedDate, hours);
    return fromZonedTime(subtracted, timezone);
};

export const zonedAddDays = (date: Date, days: number, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const added = addDays(zonedDate, days);
    return fromZonedTime(added, timezone);
};

export const zonedSubtractDays = (date: Date, days: number, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subDays(zonedDate, days);
    return fromZonedTime(subtracted, timezone);
};

export const zonedSubtractMonths = (date: Date, months: number, timezone: string): Date => {
    const zonedDate = toZonedTime(date, timezone);
    const subtracted = subMonths(zonedDate, months);
    return fromZonedTime(subtracted, timezone);
};
