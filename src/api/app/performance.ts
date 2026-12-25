import { buildPerformanceRouter } from '@/api/shared/performance-router';
import { privateProcedure } from '@/api/trpc';

export const performanceRouter = buildPerformanceRouter(privateProcedure);
