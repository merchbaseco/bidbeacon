import { z } from 'zod';
import { withTracking } from '@/utils/api-tracker';
import { type ApiRegion, getApiBaseUrl } from './config';
import { refreshAccessToken } from './reauth';
import { AMAZON_ADS_REPORT_CREATE_RETRY, type ThrottledResponse, throttledFetch } from './throttled-fetch';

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

const reportRequestSchema = z.object({
    format: z.string(),
    periods: z.array(periodSchema),
    query: reportQuerySchema,
    formatOptions: z.unknown().optional(),
});

const accessRequestedAccountSchema = z.object({
    advertiserAccountId: z.string(),
});

const createReportRequestSchema = z.object({
    accessRequestedAccounts: z.array(accessRequestedAccountSchema),
    reports: z.array(reportRequestSchema),
});

const linkedAccountSchema = z.object({
    advertiserAccountId: z.string(),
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

const createReportResponseSchema = z.object({
    error: z.unknown().nullable(),
    success: z.array(successItemSchema),
});

export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;
export type CreateReportResponse = z.infer<typeof createReportResponseSchema>;
export type ReportResponse = z.infer<typeof reportResponseSchema>;
export type DatePeriod = z.infer<typeof datePeriodSchema>;
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export interface CreateReportOptions {
    accessRequestedAccounts: Array<{ advertiserAccountId: string }>;
    reports: Array<{
        format: string;
        periods: Array<{
            datePeriod: {
                startDate: string;
                endDate: string;
            };
        }>;
        query: {
            fields: string[];
            filter?: unknown;
        };
        formatOptions?: unknown;
    }>;
}

export const createReport = async (options: CreateReportOptions, region: ApiRegion = 'na', priority = 5): Promise<CreateReportResponse> => {
    return withTracking({ apiName: 'createReport', region }, async recordRequestMetrics => {
        const accessToken = await refreshAccessToken();
        const clientId = process.env.BIDBEACON_ADS_API_CLIENT_ID;

        if (!clientId) {
            throw new Error('Missing BIDBEACON_ADS_API_CLIENT_ID environment variable');
        }

        const baseUrl = getApiBaseUrl(region);
        const url = `${baseUrl}/adsApi/v1/create/reports`;

        const requestBody: CreateReportRequest = {
            accessRequestedAccounts: options.accessRequestedAccounts,
            reports: options.reports,
        };

        const validatedRequestBody = createReportRequestSchema.parse(requestBody);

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
            retry: AMAZON_ADS_REPORT_CREATE_RETRY,
            throttle: {
                group: 'report-create',
                key: region,
                priority,
            },
            onMetrics: recordRequestMetrics,
        });

        const statusCode = response.status;

        if (!response.ok) {
            const errorText = await response.text();
            const error = new Error(`Failed to create report: ${response.status} ${response.statusText}. ${errorText}`);
            const trackedError = error as Error & { governorRetryAt?: number; statusCode?: number };
            trackedError.statusCode = statusCode;
            trackedError.governorRetryAt = (response as ThrottledResponse).governorRetryAt;
            throw error;
        }

        const jsonData = await response.json();
        const result = createReportResponseSchema.parse(jsonData);
        (result as typeof result & { statusCode?: number }).statusCode = statusCode;
        return result;
    });
};
