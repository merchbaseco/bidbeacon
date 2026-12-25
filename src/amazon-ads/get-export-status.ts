import { z } from 'zod';
import { withTracking } from '@/utils/api-tracker';
import { type ApiRegion, getApiBaseUrl } from './config';
import { refreshAccessToken } from './reauth';
import { AMAZON_ADS_API_RETRY, throttledFetch } from './throttled-fetch';

const exportResponseSchema = z.object({
    exportId: z.string(),
    status: z.enum(['COMPLETED', 'FAILED', 'PROCESSING']),
    createdAt: z.string().datetime().optional(),
    generatedAt: z.string().datetime().optional(),
    url: z.string().url().optional(),
    urlExpiresAt: z.string().datetime().optional(),
    fileSize: z.number().optional(),
    error: z
        .object({
            errorCode: z.enum(['INTERNAL_ERROR', 'TIMED_OUT']).optional(),
            message: z.string(),
        })
        .optional(),
});

export type ExportStatusResponse = z.infer<typeof exportResponseSchema>;

export type ExportContentType = 'application/vnd.campaignsexport.v1+json' | 'application/vnd.adgroupsexport.v1+json' | 'application/vnd.adsexport.v1+json' | 'application/vnd.targetsexport.v1+json';

export interface GetExportStatusOptions {
    profileId: number;
    exportId: string;
    // WARNING: Use the media type that created the export, as Amazon's exports guide does. What another type does is untested.
    contentType: ExportContentType;
}

export const getExportStatus = async (options: GetExportStatusOptions, region: ApiRegion = 'na'): Promise<ExportStatusResponse> => {
    return withTracking({ apiName: 'getExportStatus', region }, async recordRequestMetrics => {
        const accessToken = await refreshAccessToken();
        const clientId = process.env.BIDBEACON_ADS_API_CLIENT_ID;

        if (!clientId) {
            throw new Error('Missing BIDBEACON_ADS_API_CLIENT_ID environment variable');
        }

        const baseUrl = getApiBaseUrl(region);
        const url = `${baseUrl}/exports/${encodeURIComponent(options.exportId)}`;

        const headers: Record<string, string> = {
            'Amazon-Advertising-API-ClientId': clientId,
            'Amazon-Advertising-API-Scope': String(options.profileId),
            Authorization: `Bearer ${accessToken}`,
            Accept: options.contentType,
        };

        const response = await throttledFetch(url, {
            method: 'GET',
            headers,
            timeoutMs: 30_000,
            retry: AMAZON_ADS_API_RETRY,
            onMetrics: recordRequestMetrics,
        });

        const statusCode = response.status;

        if (!response.ok) {
            const errorText = await response.text();
            const error = new Error(`Failed to get export status: ${response.status} ${response.statusText}. ${errorText}`);
            (error as Error & { statusCode?: number }).statusCode = statusCode;
            throw error;
        }

        const jsonData = await response.json();
        const result = exportResponseSchema.parse(jsonData);
        (result as typeof result & { statusCode?: number }).statusCode = statusCode;
        return result;
    });
};
