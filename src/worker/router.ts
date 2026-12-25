import { createContextLogger } from '@/utils/logger';
import { handleAdGroups } from './handlers/ad-groups';
import { handleAds } from './handlers/ads';
import { handleBudgetUsage } from './handlers/budget-usage';
import { handleCampaigns } from './handlers/campaigns';
import { handleSpConversion } from './handlers/sp-conversion';
import { handleSpTraffic } from './handlers/sp-traffic';
import { handleTargets } from './handlers/targets';

export const routePayload = async (payload: unknown): Promise<void> => {
    if (Array.isArray(payload)) {
        for (const record of payload) {
            await routeSinglePayload(record);
        }
        return;
    }

    await routeSinglePayload(payload);
};

const routeSinglePayload = async (payload: unknown): Promise<void> => {
    if (typeof payload !== 'object' || payload === null) {
        throw new Error('Payload must be an object');
    }

    const payloadObj = payload as Record<string, unknown>;
    const datasetId = payloadObj.dataset_id;

    if (typeof datasetId !== 'string') {
        throw new TypeError('Payload must contain a string dataset_id field');
    }

    const routerLogger = createContextLogger({ component: 'router', datasetId });

    if (datasetId.startsWith('sp-traffic')) {
        await handleSpTraffic(payload);
    } else if (datasetId.startsWith('sp-conversion')) {
        await handleSpConversion(payload);
    } else if (datasetId.startsWith('budget-usage')) {
        await handleBudgetUsage(payload);
    } else if (datasetId.startsWith('ads-campaign-management-campaigns')) {
        await handleCampaigns(payload);
    } else if (datasetId.startsWith('ads-campaign-management-adgroups')) {
        await handleAdGroups(payload);
    } else if (datasetId.startsWith('ads-campaign-management-ads')) {
        await handleAds(payload);
    } else if (datasetId.startsWith('ads-campaign-management-targets')) {
        await handleTargets(payload);
    } else {
        routerLogger.error({ datasetId }, 'Unknown datasetId - message will be retried and eventually routed to DLQ');
        throw new Error(`Unknown datasetId: ${datasetId}. Message will be retried and eventually routed to DLQ.`);
    }
};
