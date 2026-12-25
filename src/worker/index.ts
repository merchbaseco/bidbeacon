import Bottleneck from 'bottleneck';
import { eq } from 'drizzle-orm';
import { db, testConnection } from '@/db/index';
import { workerControl } from '@/db/schema';
import { hasCurrentAccountAccess } from '@/jobs/account-access-gate';
import { createContextLogger } from '@/utils/logger';
import { resolveAmsAccountIds } from './account-resolution';
import { createDatabaseAmsAccountLookup } from './database-account-resolution';
import { type AmsMessage, processAmsMessage } from './message-processor';
import { recordAmsPoll } from './record-ams-poll';
import { routePayload } from './router';
import { deleteMessage, receiveMessages, testAwsConnection } from './sqs-client';

const logger = createContextLogger({ component: 'worker' });

logger.info('Starting Amazon Marketing Stream worker');

let shuttingDown = false;

const accountLookup = createDatabaseAmsAccountLookup(db);

const processMessage = async (message: AmsMessage): Promise<void> => {
    try {
        const result = await processAmsMessage(message, {
            checkAccountAccess: hasCurrentAccountAccess,
            deleteMessage,
            resolveAccountIds: payload => resolveAmsAccountIds(payload, accountLookup),
            routePayload,
        });

        if (result.status === 'skipped') {
            logger.warn(
                {
                    accountIds: result.accountIds,
                    datasetId: result.datasetId,
                    messageId: message.MessageId || 'unknown',
                    reason: result.reason,
                },
                'Skipped AMS message; it remains queued for a future retry'
            );
        }
    } catch (error) {
        logger.error({ errorType: error instanceof Error ? error.name : 'unknown', messageId: message.MessageId || 'unknown' }, 'Failed to process AMS message; it remains queued for retry');
        throw error;
    }
};

const startMessage = (message: AmsMessage, limiter: Bottleneck | null): Promise<void> => {
    if (shuttingDown) {
        return Promise.resolve();
    }
    return limiter ? limiter.schedule(() => processMessage(message)) : processMessage(message);
};

const getWorkerConfig = async (): Promise<{ enabled: boolean; messagesPerSecond: number }> => {
    try {
        const control = await db.select().from(workerControl).where(eq(workerControl.id, 'main')).limit(1);

        if (control.length === 0) {
            try {
                await db.insert(workerControl).values({ id: 'main', enabled: true, messagesPerSecond: 0 });
            } catch (error) {
                logger.warn({ err: error }, 'Could not create the worker control row; another process may have created it');
            }
            return { enabled: true, messagesPerSecond: 0 };
        }

        return {
            enabled: control[0].enabled,
            messagesPerSecond: control[0].messagesPerSecond ?? 0,
        };
    } catch (error) {
        logger.error({ err: error }, 'Error checking worker control state');
        return { enabled: true, messagesPerSecond: 0 };
    }
};

const runWorker = async (): Promise<void> => {
    while (!shuttingDown) {
        try {
            const config = await getWorkerConfig();
            if (!config.enabled) {
                logger.info('Queue processing is disabled. Waiting 5 seconds before checking again');
                await new Promise(resolve => setTimeout(resolve, 5000));
                continue;
            }

            const limiter =
                config.messagesPerSecond > 0
                    ? new Bottleneck({
                          minTime: 1000 / config.messagesPerSecond,
                          maxConcurrent: 1,
                      })
                    : null;

            const waitTimeSeconds = 10;
            const messages = await receiveMessages(waitTimeSeconds);

            try {
                await recordAmsPoll(db, new Date());
            } catch (error) {
                logger.error({ err: error }, 'Failed to record AMS poll');
            }

            if (shuttingDown) {
                break;
            }

            if (messages.length === 0) {
                await new Promise(resolve => setTimeout(resolve, 60_000));
                continue;
            }

            await Promise.allSettled(messages.map(message => startMessage(message, limiter)));
            logger.info({ messageCount: messages.length }, 'Completed processing batch');
        } catch (error) {
            if (shuttingDown) {
                break;
            }

            logger.error({ err: error }, 'Error during polling');
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }

    logger.info('Worker loop exited');
};

const shutdown = (signal: string): void => {
    logger.info({ signal }, 'Received shutdown signal, shutting down gracefully');
    logger.info('Stopping message polling. Current batch will finish processing.');
    shuttingDown = true;
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
    logger.error({ err: reason, promise }, 'Unhandled rejection');
});

process.on('uncaughtException', error => {
    logger.error({ err: error }, 'Uncaught exception');
    process.exit(1);
});

(async () => {
    try {
        await testConnection();
        logger.info('Database connection verified');

        let awsReady = false;
        try {
            await testAwsConnection();
            logger.info('AWS credentials verified');
            awsReady = true;
        } catch (error) {
            logger.error(
                {
                    err: error,
                    message: 'AWS credentials not available',
                    fix: 'Set BIDBEACON_AWS_ACCESS_KEY_ID and BIDBEACON_AWS_SECRET_ACCESS_KEY env vars, configure IAM role with SQS permissions, or mount ~/.aws/credentials file',
                },
                'AWS credentials error - Worker will not start SQS polling until credentials are configured'
            );
        }

        if (!awsReady) {
            logger.info('Waiting for AWS credentials to be configured');
            await new Promise(() => {});
        }

        logger.info(
            {
                queue: process.env.BIDBEACON_AMS_QUEUE_URL,
                region: process.env.BIDBEACON_AWS_REGION,
            },
            'BidBeacon Worker Ready'
        );

        await runWorker();

        logger.info('Shutdown complete');
        process.exit(0);
    } catch (error) {
        logger.error({ err: error }, 'Fatal startup error');
        process.exit(1);
    }
})();
