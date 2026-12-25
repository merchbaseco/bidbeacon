import type { PgBoss } from 'pg-boss';
import type { z } from 'zod';
import { logger } from '@/utils/logger';

// ============================================================================
// Types
// ============================================================================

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

interface WorkOptions {
    batchSize?: number; // Number of jobs to fetch and process per handler invocation
}

type WorkHandler<T> = (jobs: Array<{ id: string; data: T }>) => Promise<void>;

interface PgBossSource {
    getInstance: () => PgBoss;
}

// ============================================================================
// Job Builder
// ============================================================================

export class Job<T extends JobData> {
    private readonly bossWrapper: PgBossSource;
    private readonly jobName: string;
    private inputSchema?: z.ZodType<T>;
    private retryOptions?: RetryOptions;
    private delayOptions?: DelayOptions;
    private debounceOptions?: DebounceOptions<T>;
    private scheduleOptions?: ScheduleOptions<T>;
    private workFn?: WorkHandler<T>;
    private workOpts?: WorkOptions;

    constructor(bossWrapper: PgBossSource, name: string) {
        this.bossWrapper = bossWrapper;
        this.jobName = name;
    }

    /**
     * Define the input schema for job data validation.
     */
    input<U extends JobData>(schema: z.ZodType<U>): Job<U> {
        const job = this as unknown as Job<U>;
        job.inputSchema = schema;
        return job;
    }

    /**
     * Configure retry behavior.
     */
    retry(options: RetryOptions): this {
        this.retryOptions = options;
        return this;
    }

    /**
     * Configure delay before job execution.
     */
    delay(options: DelayOptions): this {
        this.delayOptions = options;
        return this;
    }

    /**
     * Configure debouncing to prevent duplicate jobs.
     */
    debounce(options: DebounceOptions<T>): this {
        this.debounceOptions = options;
        return this;
    }

    /**
     * Configure a cron schedule for recurring jobs.
     */
    schedule(options: ScheduleOptions<T>): this {
        this.scheduleOptions = options;
        return this;
    }

    /**
     * Configure work options (batchSize, teamSize, etc.).
     */
    options(options: WorkOptions): this {
        this.workOpts = { ...this.workOpts, ...options };
        return this;
    }

    /**
     * Define the work function for this job.
     */
    work(fn: WorkHandler<T>): this {
        this.workFn = fn;
        return this;
    }

    /**
     * Register this job with pg-boss (starts worker and schedule if configured).
     * Called automatically by boss.registerAll() or can be called manually.
     */
    async register(): Promise<void> {
        if (!this.workFn) {
            throw new Error(`Job "${this.jobName}" has no work function defined. Use .work() first.`);
        }

        const pgBoss = this.bossWrapper.getInstance();
        const workOptions: Record<string, unknown> = {};
        if (this.workOpts?.batchSize) {
            workOptions.batchSize = this.workOpts.batchSize;
        }

        // pg-boss v10+ requires explicit queue creation before work() or schedule()
        await pgBoss.createQueue(this.jobName);

        // Always unschedule first (in case schedule was removed from code)
        // This ensures that if a schedule is removed, it gets cleaned up on restart
        try {
            await pgBoss.unschedule(this.jobName);
        } catch (error) {
            logger.warn({ err: error, jobName: this.jobName }, 'Failed to remove the old job schedule');
        }

        // Set up schedule if configured
        if (this.scheduleOptions) {
            await pgBoss.schedule(this.jobName, this.scheduleOptions.cron, this.scheduleOptions.data ?? {}, { tz: 'UTC' });
        }

        // Register the worker with automatic tracking
        await pgBoss.work<T>(this.jobName, workOptions, async jobs => {
            await this.workFn?.(jobs.map(j => ({ id: j.id, data: j.data })));
        });
    }

    /**
     * Emit a job to be processed.
     */
    async emit(data: T): Promise<string | null> {
        const pgBoss = this.bossWrapper.getInstance();

        // Validate input if schema is defined
        if (this.inputSchema) {
            this.inputSchema.parse(data);
        }

        // pg-boss v10+ requires explicit queue creation before send()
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
