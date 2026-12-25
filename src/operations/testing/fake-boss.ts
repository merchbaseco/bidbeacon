type JobHandler = (jobs: Array<{ id: string; data: Record<string, unknown> }>) => unknown;

const handlers = new Map<string, JobHandler>();

const createJob = (name: string) => {
    const job = {
        input: () => job,
        retry: () => job,
        delay: () => job,
        debounce: () => job,
        schedule: () => job,
        options: () => job,
        work: (handler: JobHandler) => {
            handlers.set(name, handler);
            return job;
        },
        emit: async () => null,
    };
    return job;
};

export const fakeBoss = { createJob };

export const runJob = async (name: string, data: Record<string, unknown>) => {
    const handler = handlers.get(name);
    if (!handler) {
        throw new Error(`Job "${name}" has no handler. Import its module first.`);
    }
    await handler([{ id: `${name}-run`, data }]);
};
