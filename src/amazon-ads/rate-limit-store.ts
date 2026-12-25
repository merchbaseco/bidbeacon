import { eq } from 'drizzle-orm';
import { db } from '@/db/index';
import { apiRateLimitState } from '@/db/schema';
import { logger } from '@/utils/logger';

export type StoredRateLimitState = {
    cooldownUntil: number;
    lastGovernorCooldownMs: number;
    lastRateLimitAt: number;
};

export const loadRateLimitState = async (key: string): Promise<StoredRateLimitState | null> => {
    try {
        const row = await db.query.apiRateLimitState.findFirst({
            where: eq(apiRateLimitState.key, key),
        });
        if (!row) {
            return null;
        }
        return {
            cooldownUntil: row.cooldownUntil.getTime(),
            lastGovernorCooldownMs: row.lastGovernorCooldownMs,
            lastRateLimitAt: row.lastRateLimitAt.getTime(),
        };
    } catch {
        return null;
    }
};

export const saveRateLimitState = async (key: string, state: StoredRateLimitState): Promise<void> => {
    try {
        await db
            .insert(apiRateLimitState)
            .values({
                key,
                cooldownUntil: new Date(state.cooldownUntil),
                lastGovernorCooldownMs: state.lastGovernorCooldownMs,
                lastRateLimitAt: new Date(state.lastRateLimitAt),
                updatedAt: new Date(),
            })
            .onConflictDoUpdate({
                target: apiRateLimitState.key,
                set: {
                    cooldownUntil: new Date(state.cooldownUntil),
                    lastGovernorCooldownMs: state.lastGovernorCooldownMs,
                    lastRateLimitAt: new Date(state.lastRateLimitAt),
                    updatedAt: new Date(),
                },
            });
    } catch (error) {
        logger.warn({ err: error }, 'Failed to save the Amazon rate-limit state');
    }
};
