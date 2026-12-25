/**
 * PgBoss wrapper with a fluent builder pattern for job creation.
 */
import { PgBoss } from 'pg-boss';
import { getDatabaseConfig } from '@/db/database-config';
import { logger } from '@/utils/logger';
import { Job, type JobData } from './job';

// ============================================================================
// Boss Wrapper
// ============================================================================

class BossWrapper {
    private instance: PgBoss | null = null;
    private readonly jobs: { register: () => Promise<void> }[] = [];

    /**
     * Create a new job with the given name.
     */
    createJob<T extends JobData = JobData>(name: string): Job<T> {
        const job = new Job<T>(this, name);
        this.jobs.push(job);
        return job;
    }

    /**
     * Get the pg-boss instance (throws if not started).
     */
    getInstance(): PgBoss {
        if (!this.instance) {
            throw new Error('PgBoss not started. Call boss.start() first.');
        }
        return this.instance;
    }

    /**
     * Start PgBoss with the database connection.
     */
    async start(): Promise<void> {
        if (this.instance) {
            return;
        }

        const connectionString = buildConnectionString();
        this.instance = new PgBoss({
            connectionString,
            schema: 'pgboss',
        });

        // Handle errors to prevent unhandled error crashes
        this.instance.on('error', error => {
            logger.error({ err: error }, 'PgBoss error');
        });

        await this.instance.start();
    }

    /**
     * Register all created jobs that have handlers.
     */
    async registerAll(): Promise<void> {
        for (const job of this.jobs) {
            try {
                await job.register();
            } catch (error) {
                // Skip jobs without work functions (they might be emit-only)
                if (error instanceof Error && error.message.includes('no work function')) {
                    continue;
                }
                throw error;
            }
        }
    }

    /**
     * Stop PgBoss gracefully.
     */
    async stop(): Promise<void> {
        if (!this.instance) {
            return;
        }

        await this.instance.stop();
        this.instance = null;
    }

    /**
     * Check if PgBoss is started.
     */
    get isStarted(): boolean {
        return this.instance !== null;
    }
}

// ============================================================================
// Connection String Builder
// ============================================================================

// Built from the same canonical names the server uses. The former
// PG_BOSS_CONNECTION_STRING / DATABASE_URL escape hatches are gone: nothing set
// them, and a second source for the connection would be a second owner.
const buildConnectionString = (): string => {
    const { host, port, name, user, password } = getDatabaseConfig();
    return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
};

// ============================================================================
// Singleton Export
// ============================================================================

export const boss = new BossWrapper();
