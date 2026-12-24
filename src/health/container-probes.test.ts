import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const compose = readFileSync(new URL('../../compose.yml', import.meta.url), 'utf8');
const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');
const deployWorkflow = readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8');

describe('container and deploy probes', () => {
    it('wait on liveness, so one stale job cannot block a deploy', () => {
        expect(serviceBlock('server', '\n  worker:\n')).toContain('/api/live');
        expect(serviceBlock('worker', '\n  caddy:\n')).toContain('dist/worker-healthcheck.js');
        expect(serviceBlock('caddy', '\nvolumes:\n')).toContain('/api/live');
        expect(dockerfile).toContain('/api/live');
        expect(deployWorkflow).toContain('/api/live');
        for (const config of [compose, dockerfile, deployWorkflow]) {
            expect(config).not.toContain('/api/health');
        }
    });
});

const serviceBlock = (service: string, nextMarker: string) => {
    const start = compose.indexOf(`\n  ${service}:\n`);
    const end = compose.indexOf(nextMarker, start);
    if (start < 0 || end < 0) {
        throw new Error(`Could not isolate ${service} before ${nextMarker} in compose.yml.`);
    }
    return compose.slice(start, end);
};
