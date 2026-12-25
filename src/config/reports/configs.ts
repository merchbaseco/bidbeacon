/**
 * Centralized report configuration map.
 * Maps aggregation -> entityType -> ReportConfig
 */

import type { AggregationType, EntityType, ReportConfig, ReportConfigMap } from '@/types/reports';
import { dailySearchTermReportConfig } from './daily-search-term';
import { dailyTargetReportConfig } from './daily-target';
import { hourlyTargetReportConfig } from './hourly-target';

const reportConfigs: ReportConfigMap = {
    hourly: {
        target: hourlyTargetReportConfig,
    },
    daily: {
        target: dailyTargetReportConfig,
        search_term: dailySearchTermReportConfig,
    },
};

export const getReportConfig = (aggregation: AggregationType, entityType: EntityType): ReportConfig => {
    const config = reportConfigs[aggregation][entityType];
    if (!config) {
        throw new Error(`No ${aggregation} ${entityType} report exists.`);
    }
    return config;
};
