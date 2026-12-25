import { db } from '@/db/index';
import { amsMetrics } from '@/db/schema';
import { logger } from '@/utils/logger';

export const trackAmsEvent = async <T>(entityType: string, handler: () => Promise<T>): Promise<T> => {
    const startTime = performance.now();
    try {
        const result = await handler();
        const durationMs = Math.round(performance.now() - startTime);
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
        db.insert(amsMetrics)
            .values({
                timestamp: new Date(),
                entityType,
                success: false,
                durationMs,
                error: error instanceof Error ? error.message : String(error),
            })
            .catch(recordFailure);
        throw error;
    }
};

const recordFailure = (error: unknown) => logger.warn({ err: error }, 'Failed to record an AMS metric');
