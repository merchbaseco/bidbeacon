/**
 * Centralized report configuration map.
 * Maps aggregation -> entityType -> ReportConfig
 */

import type { AggregationType, EntityType, ReportConfig, ReportConfigMap } from '@/types/reports.js';
import { dailySearchTermReportConfig } from './daily-search-term.js';
import { dailyTargetReportConfig } from './daily-target.js';
import { hourlyTargetReportConfig } from './hourly-target.js';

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
