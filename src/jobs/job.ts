import type { PgBoss } from 'pg-boss';
import type { z } from 'zod';
import { logger } from '@/utils/logger';

export type JobData = Record<string, unknown>;

interface RetryOptions {
    limit?: number;
    delay?: number;
    backoff?: boolean;
}

interface DelayOptions {
    seconds?: number;
}

interface DebounceOptions<T> {
    seconds: number;
    key?: (data: T) => string;
}

interface ScheduleOptions<T> {
    cron: string;
    data?: T;
}

interface ExpireOptions {
    seconds: number;
}

interface WorkOptions {
    batchSize?: number;
}

type WorkHandler<T> = (jobs: Array<{ id: string; data: T }>) => Promise<void>;

interface PgBossSource {
    getInstance: () => PgBoss;
}

export class Job<T extends JobData> {
    private readonly bossWrapper: PgBossSource;
    private readonly jobName: string;
    private inputSchema?: z.ZodType<T>;
    private retryOptions?: RetryOptions;
    private delayOptions?: DelayOptions;
    private debounceOptions?: DebounceOptions<T>;
    private scheduleOptions?: ScheduleOptions<T>;
    private expireOptions?: ExpireOptions;
    private workFn?: WorkHandler<T>;
    private workOpts?: WorkOptions;

    constructor(bossWrapper: PgBossSource, name: string) {
        this.bossWrapper = bossWrapper;
        this.jobName = name;
    }

    input<U extends JobData>(schema: z.ZodType<U>): Job<U> {
        const job = this as unknown as Job<U>;
        job.inputSchema = schema;
        return job;
    }

    retry(options: RetryOptions): this {
        this.retryOptions = options;
        return this;
    }

    delay(options: DelayOptions): this {
        this.delayOptions = options;
        return this;
    }

    debounce(options: DebounceOptions<T>): this {
        this.debounceOptions = options;
        return this;
    }

    schedule(options: ScheduleOptions<T>): this {
        this.scheduleOptions = options;
        return this;
    }

    expire(options: ExpireOptions): this {
        this.expireOptions = options;
        return this;
    }

    options(options: WorkOptions): this {
        this.workOpts = { ...this.workOpts, ...options };
        return this;
    }

    work(fn: WorkHandler<T>): this {
        this.workFn = fn;
        return this;
    }

    async register(): Promise<void> {
        if (!this.workFn) {
            throw new Error(`Job "${this.jobName}" has no work function defined. Use .work() first.`);
        }

        const pgBoss = this.bossWrapper.getInstance();
        const workOptions: Record<string, unknown> = {};
        if (this.workOpts?.batchSize) {
            workOptions.batchSize = this.workOpts.batchSize;
        }

        await pgBoss.createQueue(this.jobName);

        // WARNING: pg-boss keeps schedules in the database. This only clears one while its job still exists, so before deleting a whole job, unschedule it by name.
        try {
            await pgBoss.unschedule(this.jobName);
        } catch (error) {
            logger.warn({ err: error, jobName: this.jobName }, 'Failed to remove the old job schedule');
        }

        if (this.scheduleOptions) {
            await pgBoss.schedule(this.jobName, this.scheduleOptions.cron, this.scheduleOptions.data ?? {}, { tz: 'UTC' });
        }

        await pgBoss.work<T>(this.jobName, workOptions, async jobs => {
            await this.workFn?.(jobs.map(j => ({ id: j.id, data: j.data })));
        });
    }

    async emit(data: T): Promise<string | null> {
        const pgBoss = this.bossWrapper.getInstance();

        if (this.inputSchema) {
            this.inputSchema.parse(data);
        }

        await pgBoss.createQueue(this.jobName);

        const options: Record<string, unknown> = {};

        if (this.retryOptions) {
            if (this.retryOptions.limit !== undefined) {
                options.retryLimit = this.retryOptions.limit;
            }
            if (this.retryOptions.delay !== undefined) {
                options.retryDelay = this.retryOptions.delay;
            }
            if (this.retryOptions.backoff !== undefined) {
                options.retryBackoff = this.retryOptions.backoff;
            }
        }

        if (this.delayOptions?.seconds) {
            options.startAfter = this.delayOptions.seconds;
        }

        if (this.expireOptions) {
            options.expireInSeconds = this.expireOptions.seconds;
        }

        let jobId: string | null;
        if (this.debounceOptions) {
            const key = this.debounceOptions.key?.(data) ?? this.jobName;
            jobId = await pgBoss.sendDebounced(this.jobName, data, options, this.debounceOptions.seconds, key);
        } else {
            jobId = await pgBoss.send(this.jobName, data, options);
        }
        return jobId;
    }
}
