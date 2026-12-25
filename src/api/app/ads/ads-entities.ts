import { buildAdsEntitiesRouter } from '@/api/shared/ads/ads-entities-router';
import { privateProcedure } from '@/api/trpc';

export const adsEntitiesRouter = buildAdsEntitiesRouter(privateProcedure);
