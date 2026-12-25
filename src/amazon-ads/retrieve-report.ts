import { z } from 'zod';
import { withTracking } from '@/utils/api-tracker';
import { type ApiRegion, getApiBaseUrl } from './config';
import { refreshAccessToken } from './reauth';
import { AMAZON_ADS_API_RETRY, throttledFetch } from './throttled-fetch';

const datePeriodSchema = z.object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const periodSchema = z.object({
    datePeriod: datePeriodSchema,
});

const reportQuerySchema = z.object({
    fields: z.array(z.string()),
    filter: z.unknown().nullable().optional(),
});

const linkedAccountSchema = z.object({
    advertiserAccountId: z.string(),
});

const completedReportPartSchema = z.object({
    sizeInBytes: z.number().int(),
    url: z.string().url(),
    urlExpirationDateTime: z.string(),
});

const reportResponseSchema = z.object({
    reportId: z.string(),
    status: z.string(),
    creationDateTime: z.string(),
    lastUpdatedDateTime: z.string(),
    format: z.string(),
    periods: z.array(periodSchema),
    query: reportQuerySchema,
    linkedAccounts: z.array(linkedAccountSchema),
    completedDateTime: z.string().nullable().optional(),
    completedReportParts: z.array(completedReportPartSchema).nullable().optional(),
    url: z.string().url().nullable().optional(),
    currencyOfView: z.string().nullable().optional(),
    failureCode: z.string().nullable().optional(),
    failureReason: z.string().nullable().optional(),
    formatOptions: z.unknown().nullable().optional(),
    locale: z.string().nullable().optional(),
    timeZoneMode: z.string().nullable().optional(),
});

const successItemSchema = z.object({
    index: z.number().int(),
    report: reportResponseSchema,
});

const retrieveReportRequestSchema = z.object({
    reportIds: z.array(z.string()).min(1),
});

const retrieveReportResponseSchema = z.object({
    error: z.unknown().nullable(),
    success: z.array(successItemSchema),
});

export type RetrieveReportRequest = z.infer<typeof retrieveReportRequestSchema>;
export type RetrieveReportResponse = z.infer<typeof retrieveReportResponseSchema>;
export type ReportResponse = z.infer<typeof reportResponseSchema>;
export type DatePeriod = z.infer<typeof datePeriodSchema>;
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export interface RetrieveReportOptions {
    reportIds: string[];
}

export const retrieveReport = async (options: RetrieveReportOptions, region: ApiRegion = 'na'): Promise<RetrieveReportResponse> => {
    return withTracking({ apiName: 'retrieveReport', region }, async recordRequestMetrics => {
        const accessToken = await refreshAccessToken();
        const clientId = process.env.BIDBEACON_ADS_API_CLIENT_ID;

        if (!clientId) {
            throw new Error('Missing BIDBEACON_ADS_API_CLIENT_ID environment variable');
        }

        const baseUrl = getApiBaseUrl(region);
        const url = `${baseUrl}/adsApi/v1/retrieve/reports`;

        const requestBody: RetrieveReportRequest = {
            reportIds: options.reportIds,
        };

        const validatedRequestBody = retrieveReportRequestSchema.parse(requestBody);

        const headers: Record<string, string> = {
            'Amazon-Advertising-API-ClientId': clientId,
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        };

        const response = await throttledFetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(validatedRequestBody),
            timeoutMs: 30_000,
            retry: AMAZON_ADS_API_RETRY,
            onMetrics: recordRequestMetrics,
        });

        const statusCode = response.status;

        if (!response.ok) {
            const errorText = await response.text();
            const error = new Error(`Failed to retrieve report: ${response.status} ${response.statusText}. ${errorText}`);
            (error as Error & { statusCode?: number }).statusCode = statusCode;
            throw error;
        }

        const jsonData = await response.json();
        const result = retrieveReportResponseSchema.parse(jsonData);
        (result as typeof result & { statusCode?: number }).statusCode = statusCode;
        return result;
    });
};
