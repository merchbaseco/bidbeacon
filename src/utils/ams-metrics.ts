import { db } from '@/db/index';
import { amsMetrics } from '@/db/schema';
import { logger } from '@/utils/logger';

/**
 * Track AMS event processing metrics
 * Wraps handler execution and records success/failure with timing
 */
export const trackAmsEvent = async <T>(entityType: string, handler: () => Promise<T>): Promise<T> => {
    const startTime = performance.now();
    try {
        const result = await handler();
        const durationMs = Math.round(performance.now() - startTime);
        // Insert success metric (don't await - fire and forget)
        db.insert(amsMetrics)
            .values({
                timestamp: new Date(),
                entityType,
                success: true,
                durationMs,
            })
            .catch(recordFailure);
        return result;
    } catch (error) {
        const durationMs = Math.round(performance.now() - startTime);
        // Insert failure metric (don't await)
        db.insert(amsMetrics)
            .values({
                timestamp: new Date(),
                entityType,
                success: false,
                durationMs,
                error: error instanceof Error ? error.message : String(error),
            })
            .catch(recordFailure);
        throw error; // Re-throw to let SQS handle retries
    }
};

const recordFailure = (error: unknown) => logger.warn({ err: error }, 'Failed to record an AMS metric');
