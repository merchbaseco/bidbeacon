import { retrieveReport } from '@/amazon-ads/retrieve-report';
import type { AggregationType, EntityType } from '@/types/reports';
import { isEligibleForReport } from './eligibility';
import type { NextAction } from './types';

export const getNextAction = async (
    timestamp: Date,
    aggregation: AggregationType,
    entityType: EntityType,
    lastReportCreatedAt: Date | null,
    reportId: string | null,
    countryCode: string,
    now: Date = new Date()
): Promise<NextAction> => {
    if (reportId) {
        try {
            const retrieveResponse = await retrieveReport(
                {
                    reportIds: [reportId],
                },
                'na'
            );

            const report = retrieveResponse.success?.[0]?.report;
            if (!report) {
                throw new Error(`Report ${reportId} not found in retrieve API response for ${aggregation} ${entityType} report (timestamp: ${timestamp.toISOString()})`);
            }

            if (report.status === 'COMPLETED') {
                return 'process';
            }
            if (report.failureCode || report.failureReason || ['FAILED', 'CANCELLED'].includes(report.status)) {
                return 'fail';
            }
            return 'none';
        } catch (error) {
            if (!(error instanceof Error)) {
                throw error;
            }
            throw new Error(`Failed to retrieve report status for reportId ${reportId} (${aggregation} ${entityType}, timestamp: ${timestamp.toISOString()}): ${error.message}`, { cause: error });
        }
    }

    if (isEligibleForReport(timestamp, aggregation, entityType, lastReportCreatedAt, countryCode, now)) {
        return 'create';
    }

    return 'none';
};
