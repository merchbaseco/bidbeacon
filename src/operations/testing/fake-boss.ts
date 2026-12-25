type JobHandler = (jobs: Array<{ id: string; data: Record<string, unknown> }>) => unknown;

const PG_BOSS_DEFAULT_EXPIRY_SECONDS = 15 * 60;
const handlers = new Map<string, JobHandler>();
const expirySeconds = new Map<string, number>();

const createJob = (name: string) => {
    const job = {
        input: () => job,
        retry: () => job,
        delay: () => job,
        debounce: () => job,
        schedule: () => job,
        options: () => job,
        expire: ({ seconds }: { seconds: number }) => {
            expirySeconds.set(name, seconds);
            return job;
        },
        work: (handler: JobHandler) => {
            handlers.set(name, handler);
            return job;
        },
        emit: async () => null,
    };
    return job;
};

export const fakeBoss = { createJob };

export const jobExpirySeconds = (name: string) => expirySeconds.get(name) ?? PG_BOSS_DEFAULT_EXPIRY_SECONDS;

export const runJob = async (name: string, data: Record<string, unknown>) => {
    const handler = handlers.get(name);
    if (!handler) {
        throw new Error(`Job "${name}" has no handler. Import its module first.`);
    }
    await handler([{ id: `${name}-run`, data }]);
};
