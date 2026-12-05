import { db } from '@/db/index';
import { accountsRouter } from './app/accounts';
import { adsRouter } from './app/ads';
import { createEntityHistoryRouter } from './app/entity-history';
import { metricsRouter } from './app/metrics';
import { performanceRouter } from './app/performance';
import { reportSourcesRouter } from './app/report-sources';
import { reportsRouter } from './app/reports';
import { usersRouter } from './app/users';
import { workerRouter } from './app/worker';
import { publicOperationProcedures } from './public/operation-router';
import { publicApiRouter } from './public/router';
import { router } from './trpc';

export const appRouter = router({
    reports: reportsRouter,
    reportSources: reportSourcesRouter,
    accounts: accountsRouter,
    ads: adsRouter,
    entityHistory: createEntityHistoryRouter(db),
    api: publicApiRouter,
    metrics: metricsRouter,
    performanceTable: performanceRouter,
    users: usersRouter,
    worker: workerRouter,
    ...publicOperationProcedures,
});

export type AppRouter = typeof appRouter;
