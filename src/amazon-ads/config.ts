export type ApiRegion = 'na' | 'eu' | 'fe';

export const getApiBaseUrl = (region: ApiRegion = 'na'): string => {
    const baseUrls: Record<ApiRegion, string> = {
        na: 'https://advertising-api.amazon.com',
        eu: 'https://advertising-api-eu.amazon.com',
        fe: 'https://advertising-api-fe.amazon.com',
    };
    return baseUrls[region];
};
