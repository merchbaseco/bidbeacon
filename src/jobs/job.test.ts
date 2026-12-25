import type { PgBoss } from 'pg-boss';
import { describe, expect, it, vi } from 'vitest';
import { Job } from './job';

const createSource = () => {
    const send = vi.fn(async () => 'job-id');
    const sendDebounced = vi.fn(async () => 'job-id');
    const instance = { createQueue: async () => undefined, send, sendDebounced } as unknown as PgBoss;
    return { source: { getInstance: () => instance }, send, sendDebounced };
};

describe('job expiry', () => {
    it('gives a long job the time it asked for', async () => {
        const { source, sendDebounced } = createSource();

        await new Job(source, 'long-job').debounce({ seconds: 60 }).expire({ seconds: 3600 }).emit({});

        expect(sendDebounced).toHaveBeenCalledWith('long-job', {}, { expireInSeconds: 3600 }, 60, 'long-job');
    });

    it('leaves other jobs on the pg-boss default', async () => {
        const { source, send } = createSource();

        await new Job(source, 'short-job').emit({});

        expect(send).toHaveBeenCalledWith('short-job', {}, {});
    });
});
