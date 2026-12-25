import { buildReportsRouter } from '@/api/shared/reports-router';
import { privateProcedure } from '@/api/trpc';

export const reportsRouter = buildReportsRouter(privateProcedure);
