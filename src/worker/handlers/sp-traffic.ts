import { db } from '@/db/index';
import { amsSpTraffic } from '@/db/schema';
import { trackAmsEvent } from '@/utils/ams-metrics';
import { createContextLogger } from '@/utils/logger';
import { spTrafficSchema } from '@/worker/schemas';

/**
 * Handle Sponsored Products Traffic events
 */
export const handleSpTraffic = async (payload: unknown): Promise<void> => {
    return trackAmsEvent('spTraffic', async () => {
        // Validate payload with Zod (AMS uses snake_case)
        const validationResult = spTrafficSchema.safeParse(payload);
        if (!validationResult.success) {
            const datasetId = typeof payload === 'object' && payload !== null && 'dataset_id' in payload ? String(payload.dataset_id) : 'unknown';
            const logger = createContextLogger({ component: 'handler', handler: 'spTraffic', datasetId });
            logger.error({ err: validationResult.error, validationErrors: validationResult.error.format() }, 'Validation failed');
            throw new Error(`Invalid sp-traffic payload: ${validationResult.error.message}`);
        }

        const data = validationResult.data;

        // Map from snake_case (AMS) to camelCase (Drizzle schema)
        const record = {
            idempotencyId: data.idempotency_id,
            receivedAt: new Date(),
            datasetId: data.dataset_id,
            marketplaceId: data.marketplace_id,
            currency: data.currency,
            advertiserId: data.advertiser_id,
            campaignId: data.campaign_id,
            adGroupId: data.ad_group_id,
            adId: data.ad_id,
            keywordId: data.keyword_id,
            keywordText: data.keyword_text,
            matchType: data.match_type,
            placement: data.placement,
            timeWindowStart: new Date(data.time_window_start),
            clicks: data.clicks,
            impressions: data.impressions,
            cost: data.cost,
        };

        // Upsert with idempotency
        // Redeliveries refresh receivedAt too: it records the latest Stream arrival, not first sight.
        await db.insert(amsSpTraffic).values(record).onConflictDoUpdate({
            target: amsSpTraffic.idempotencyId,
            set: record,
        });
    });
};
