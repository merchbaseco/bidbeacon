import { buildAdGroupsRouter } from '@/api/shared/ads/ad-groups-router';
import { privateProcedure } from '@/api/trpc';

export const adGroupsRouter = buildAdGroupsRouter(privateProcedure);
