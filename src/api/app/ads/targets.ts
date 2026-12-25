import { buildTargetsRouter } from '@/api/shared/ads/targets-router';
import { privateProcedure } from '@/api/trpc';

export const targetsRouter = buildTargetsRouter(privateProcedure);
