export const COUNTRY_TIMEZONES: Record<string, string> = {
    US: 'America/Los_Angeles',
    MX: 'America/Los_Angeles',
    CA: 'America/Los_Angeles',

    // WARNING: London time is probably wrong for DE, ES, FR and IT (unverified). Check profiles.timezone before enabling such an account.
    DE: 'Europe/London',
    ES: 'Europe/London',
    FR: 'Europe/London',
    IT: 'Europe/London',
    GB: 'Europe/London',

    JP: 'Asia/Tokyo',
};

export const getTimezoneForCountry = (countryCode: string): string => {
    return COUNTRY_TIMEZONES[countryCode] ?? 'UTC';
};
