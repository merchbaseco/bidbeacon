import { buildCampaignsRouter } from '@/api/shared/ads/campaigns-router';
import { privateProcedure } from '@/api/trpc';

export const campaignsRouter = buildCampaignsRouter(privateProcedure);
