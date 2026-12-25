import { PgBoss } from 'pg-boss';
import { getDatabaseConfig } from '@/db/database-config';
import { logger } from '@/utils/logger';
import { Job, type JobData } from './job';

class BossWrapper {
    private instance: PgBoss | null = null;
    private readonly jobs: { register: () => Promise<void> }[] = [];

    createJob<T extends JobData = JobData>(name: string): Job<T> {
        const job = new Job<T>(this, name);
        this.jobs.push(job);
        return job;
    }

    getInstance(): PgBoss {
        if (!this.instance) {
            throw new Error('PgBoss not started. Call boss.start() first.');
        }
        return this.instance;
    }

    async start(): Promise<void> {
        if (this.instance) {
            return;
        }

        const connectionString = buildConnectionString();
        this.instance = new PgBoss({
            connectionString,
            schema: 'pgboss',
        });

        this.instance.on('error', error => {
            logger.error({ err: error }, 'PgBoss error');
        });

        await this.instance.start();
    }

    async registerAll(): Promise<void> {
        for (const job of this.jobs) {
            try {
                await job.register();
            } catch (error) {
                if (error instanceof Error && error.message.includes('no work function')) {
                    continue;
                }
                throw error;
            }
        }
    }

    async stop(): Promise<void> {
        if (!this.instance) {
            return;
        }

        await this.instance.stop();
        this.instance = null;
    }

    get isStarted(): boolean {
        return this.instance !== null;
    }
}

const buildConnectionString = (): string => {
    const { host, port, name, user, password } = getDatabaseConfig();
    return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
};

export const boss = new BossWrapper();
