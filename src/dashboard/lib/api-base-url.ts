const TRAILING_SLASH_REGEX = /\/$/;

const PRODUCTION_API_BASE_URL = 'https://bidbeacon.merchbase.co';

const resolveDefaultApiBaseUrl = () => {
    if (import.meta.env.DEV && typeof window !== 'undefined') {
        return window.location.origin;
    }

    return PRODUCTION_API_BASE_URL;
};

const resolveApiBaseUrl = () => {
    const envApi = import.meta.env?.VITE_BIDBEACON_API_URL ? import.meta.env.VITE_BIDBEACON_API_URL : undefined;

    const baseUrl = (envApi ?? resolveDefaultApiBaseUrl()).replace(TRAILING_SLASH_REGEX, '');
    return baseUrl;
};

export const apiBaseUrl = resolveApiBaseUrl();
