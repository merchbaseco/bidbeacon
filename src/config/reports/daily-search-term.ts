import { z } from 'zod';
import type { ReportConfig } from '@/types/reports';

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
