/**
 * Round a date up to the nearest minute boundary.
 * This ensures stable query keys across components by preventing
 * millisecond-level timestamp differences from creating separate queries.
 */
export const roundUpToNearestMinute = (date: Date): Date => {
    return new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
};

export const formatDate = (input: string, showTime = true) => {
    return new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: showTime ? 'short' : undefined,
    }).format(new Date(input));
};
