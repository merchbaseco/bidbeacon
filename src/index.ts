import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { eq, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createContext } from '@/api/context';
import { createBidBeaconRealtimeTicketStore, registerRealtimeTicketRoute, sendAccessError } from '@/api/events/realtime';
import { registerWebSocketRoute } from '@/api/events/websocket';
import { appRouter } from '@/api/router';
import { db, testConnection } from '@/db/index';
import { runMigrations } from '@/db/migrate';
import { accountDatasetMetadata, reportDatasetMetadata } from '@/db/schema';
import { pingDatabase, readHealthSignals } from '@/health/read-health-signals';
import { registerHealthRoute } from '@/health/register-health-route';
import { startJobs, stopJobs } from '@/jobs/index';
import { createBidBeaconMcpAuth } from '@/mcp/auth';
import { registerBidBeaconMcpRoutes } from '@/mcp/http';
import { createProductionOperationContext } from '@/operations/production-operation-context';
import { createServer, getMcpResourceUrl } from '@/server-config';
import { getServerRuntimeFlags } from '@/server-runtime';
import { getBidBeaconAccess } from '@/services/access/bidbeacon-access';
import { emitEvent } from '@/utils/events';
import { logger } from '@/utils/logger';

const PORT = Number(process.env.BIDBEACON_PORT) || 8080;
const healthProcessStartedAt = new Date();

const main = async () => {
    logger.info('Starting BidBeacon Server');
    const access = getBidBeaconAccess();

    const runtimeFlags = getServerRuntimeFlags();
    logger.info(runtimeFlags, 'Server runtime flags');

    const fastify = createServer();

    await registerPlugins(fastify);
    registerErrorHandlers(fastify);
    registerShutdownHandlers(fastify);

    await runMigrations();
    await testConnection();
    await access.initialize();
    await registerRoutes(fastify);

    await performStartupCleanup();

    if (runtimeFlags.runServerJobRunner) {
        await startJobs();
    } else {
        logger.info('Server job runner disabled via BIDBEACON_DISABLE_SERVER_JOB_RUNNER');
    }

    await fastify.listen({ port: PORT, host: '0.0.0.0' });

    logger.info(`BidBeacon Server ready on port ${PORT}`);
};

const performStartupCleanup = async () => {
    logger.info('Performing startup cleanup tasks');

    try {
        await db.update(reportDatasetMetadata).set({ refreshing: false }).where(eq(reportDatasetMetadata.refreshing, true));

        await db.update(reportDatasetMetadata).set({ status: 'fetching' }).where(eq(reportDatasetMetadata.status, 'parsing'));

        await db
            .update(accountDatasetMetadata)
            .set({
                fetchingCampaigns: false,
                fetchingAdGroups: false,
                fetchingAds: false,
                fetchingTargets: false,
            })
            .where(
                or(
                    eq(accountDatasetMetadata.fetchingCampaigns, true),
                    eq(accountDatasetMetadata.fetchingAdGroups, true),
                    eq(accountDatasetMetadata.fetchingAds, true),
                    eq(accountDatasetMetadata.fetchingTargets, true)
                )
            );

        logger.info('Startup cleanup complete: reset stuck refreshing and fetching flags');
    } catch (error) {
        logger.error({ err: error }, 'Error during startup cleanup');
        throw error;
    }
};

const registerPlugins = async (fastify: FastifyInstance) => {
    await fastify.register(helmet);
    await fastify.register(websocket);
    await fastify.register(cors, {
        origin: (origin, callback) => {
            const allowedOrigins = ['https://bidbeacon.merchbase.co'];

            if (!origin) {
                return callback(null, true);
            }

            if (allowedOrigins.includes(origin)) {
                return callback(null, true);
            }

            try {
                const url = new URL(origin);
                if (process.env.NODE_ENV === 'development' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
                    return callback(null, true);
                }
            } catch {
                return callback(new Error('Not allowed by CORS'), false);
            }

            return callback(new Error('Not allowed by CORS'), false);
        },
        credentials: true,
    });
};

const registerRoutes = async (fastify: FastifyInstance) => {
    const access = getBidBeaconAccess();
    const ticketStore = createBidBeaconRealtimeTicketStore();

    registerHealthRoute(fastify, {
        pingDatabase: () => pingDatabase(db),
        readSignals: () => readHealthSignals(db, healthProcessStartedAt),
    });

    fastify.post(
        '/api/internal/access-snapshot',
        {
            bodyLimit: 1_048_576,
            onRequest: async (request, reply) => {
                if (request.headers.host !== 'bidbeacon-internal.merchbase.co') {
                    return reply.code(401).send();
                }
                const assertion = request.headers['cf-access-jwt-assertion'];
                if (typeof assertion !== 'string') {
                    return reply.code(401).send();
                }
                try {
                    await access.authorizeSnapshot(assertion);
                } catch (error) {
                    return sendAccessError(reply, error);
                }
            },
        },
        async (request, reply) => {
            if (request.headers.host !== 'bidbeacon-internal.merchbase.co' || !access.projectionHandler) {
                return reply.code(401).send();
            }
            const headers = new Headers();
            for (const [name, value] of Object.entries(request.headers)) {
                if (typeof value === 'string') {
                    headers.set(name, value);
                }
            }
            const response = await access.projectionHandler(new Request(`https://bidbeacon-internal.merchbase.co${request.raw.url}`, { method: 'POST', headers, body: JSON.stringify(request.body) }));
            return reply.code(response.status).send();
        }
    );
    registerRealtimeTicketRoute(fastify, { access, ticketStore });
    registerWebSocketRoute(fastify, { access, ticketStore });
    await registerBidBeaconMcpRoutes(fastify, {
        auth: createBidBeaconMcpAuth(access),
        createContext: ({ accessibleAccountIds, merchbaseUserId }) =>
            createProductionOperationContext({
                accessibleAccountIds,
                credentialKind: 'oauth',
                merchbaseUserId,
            }),
        issuer: process.env.NODE_ENV === 'development' ? 'https://identity.merchbase.invalid' : requireEnvironment('MERCHBASE_ACCESS_ISSUER'),
        resourceUrl: getMcpResourceUrl(),
    });

    await fastify.register(fastifyTRPCPlugin, {
        prefix: '/api',
        trpcOptions: {
            router: appRouter,
            createContext,
        },
    });
};

const requireEnvironment = (name: string) => {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`${name} is required for BidBeacon server startup.`);
    }
    return value;
};

const registerErrorHandlers = (fastify: FastifyInstance) => {
    fastify.setNotFoundHandler(async (request, reply) => {
        reply.status(404);
        return { success: false, error: 'Route not found' };
    });

    fastify.setErrorHandler(async (error: unknown, request, reply) => {
        const errorMessage = error instanceof Error ? error.message : 'Internal server error';
        const errorStack = error instanceof Error ? error.stack : undefined;

        logger.error({ err: error }, 'Unhandled error');

        emitEvent({
            type: 'error',
            message: errorMessage,
            details: errorStack,
        });

        reply.status(500);
        return { success: false, error: 'Internal server error' };
    });
};

const registerShutdownHandlers = (fastify: FastifyInstance) => {
    const shutdown = async (signal: string) => {
        logger.info(`Received shutdown signal (${signal}), shutting down gracefully`);

        try {
            await stopJobs();
            await fastify.close();
            logger.info('Shutdown complete');
            process.exit(0);
        } catch (error) {
            logger.error({ err: error }, 'Error during shutdown');
            process.exit(1);
        }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
};

main().catch(err => {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
});
