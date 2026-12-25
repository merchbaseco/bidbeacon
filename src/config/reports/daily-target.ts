import { z } from 'zod';
import type { ReportConfig } from '@/types/reports';

// WARNING: Don't add matchedTarget.value or searchTerm.value. They are extra dimensions and split rows (2025-12).
export const dailyReportRowSchema = z.object({
    'date.value': z.string(),
    'budgetCurrency.value': z.string(),
    'campaign.id': z.coerce.string(),
    'campaign.name': z.string(),
    'adGroup.id': z.coerce.string(),
    'adGroup.name': z.coerce.string(),
    'ad.id': z.coerce.string(),
    'target.value': z.string().nullable(),
    'target.matchType': z.string().nullable(),
    'metric.impressions': z.number(),
    'metric.clicks': z.number(),
    'metric.purchases': z.number(),
    'metric.sales': z.number(),
    'metric.totalCost': z.number(),
});

const fields = Object.keys(dailyReportRowSchema.shape) as string[];

export const dailyTargetReportConfig: ReportConfig = {
    aggregation: 'daily',
    entityType: 'target',
    fields,
    rowSchema: dailyReportRowSchema,
    format: 'GZIP_JSON',
};
