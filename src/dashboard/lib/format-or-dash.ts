export const formatOrDash = (value: number | null, format: (value: number) => string) => (value === null ? '-' : format(value));
