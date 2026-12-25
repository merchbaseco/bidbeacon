import { retrieveReport } from '@/amazon-ads/retrieve-report';
import type { AggregationType, EntityType } from '@/types/reports';
import { isEligibleForReport } from './eligibility';
import type { NextAction } from './types';

/**
 * Determine the next action to take for a report datum based on its state.
 *
 * State machine logic:
 * 1. If report exists AND status is COMPLETED → 'process'
 * 2. If report exists AND status is terminal → 'fail'
 * 3. If report exists AND status is still pending → 'none'
 * 3. If no report AND eligible → 'create'
 * 4. If no report AND not eligible → 'none'
 *
 * @param timestamp - Report timestamp
 * @param aggregation - Report aggregation type
 * @param entityType - Canonical report source (`target` or `search_term`)
 * @param lastReportCreatedAt - Last time a report was created for this datum
 * @param reportId - Report ID if a report exists, null otherwise
 * @param countryCode - Country code for timezone calculations
 * @param now - Current time (defaults to new Date())
 * @returns The next action to take
 * @throws {Error} if reportId exists but report cannot be fetched
 */
export const getNextAction = async (
    timestamp: Date,
    aggregation: AggregationType,
    entityType: EntityType,
    lastReportCreatedAt: Date | null,
    reportId: string | null,
    countryCode: string,
    now: Date = new Date()
): Promise<NextAction> => {
    // If reportId exists, fetch its status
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

            // Report exists - check its status
            if (report.status === 'COMPLETED') {
                return 'process';
            }
            if (report.failureCode || report.failureReason || ['FAILED', 'CANCELLED'].includes(report.status)) {
                return 'fail';
            }
            // Report exists but not ready
            return 'none';
        } catch (error) {
            // Wrap error with context about what we were trying to do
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
