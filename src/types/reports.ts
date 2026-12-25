import type { z } from 'zod';

export const AGGREGATION_TYPES = ['hourly', 'daily'] as const;
export type AggregationType = (typeof AGGREGATION_TYPES)[number];

export const ENTITY_TYPES = ['target', 'search_term'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export interface ReportConfig {
    aggregation: AggregationType;
    entityType: EntityType;
    fields: string[];
    rowSchema: z.ZodTypeAny;
    // WARNING: PARTITIONED_* formats split a report into parts. We read only the first, so the other rows would be lost silently.
    format: 'GZIP_JSON';
}

export type ReportConfigMap = Record<AggregationType, Partial<Record<EntityType, ReportConfig>>>;
