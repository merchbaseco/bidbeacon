export const roundUpToNearestMinute = (date: Date): Date => {
    return new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
};

export const formatDate = (input: string, showTime = true) => {
    return new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: showTime ? 'short' : undefined,
    }).format(new Date(input));
};
