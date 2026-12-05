import { z } from 'zod';
import type { ReportConfig } from '@/types/reports.js';

/**
 * Daily Sponsored Products search-term report (unified v1 reporting).
 *
 * One row per ad, target and customer search term for one account-local date. Amazon only
 * names a search term that received clicks; impressions for unnamed terms arrive as a single
 * `(Other)` term per ad and target. A small number of clicked rows carry a null term.
 * `matchedTarget.value` is always null in this report, so it is not requested.
 */
export const dailySearchTermReportRowSchema = z.object({
    'date.value': z.string(),
    'budgetCurrency.value': z.string(),
    'campaign.id': z.coerce.string(),
    'campaign.name': z.string(),
    'adGroup.id': z.coerce.string(),
    'adGroup.name': z.coerce.string(),
    'ad.id': z.coerce.string(),
    'target.value': z.string().nullable(),
    'target.matchType': z.string().nullable(),
    'searchTerm.value': z.string().nullable(),
    'metric.impressions': z.number(),
    'metric.clicks': z.number(),
    'metric.purchases': z.number(),
    'metric.sales': z.number(),
    'metric.totalCost': z.number(),
});

const fields = Object.keys(dailySearchTermReportRowSchema.shape) as string[];

export const dailySearchTermReportConfig: ReportConfig = {
    aggregation: 'daily',
    entityType: 'search_term',
    fields,
    rowSchema: dailySearchTermReportRowSchema,
    format: 'GZIP_JSON',
};
