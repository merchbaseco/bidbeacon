import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { assertReleaseVersionSync } from './lib/release-version-sync';

const tempDirs: string[] = [];

afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

const CHANGELOG = '# Changelog\n\n## v3.2.0 - 2026-10-23\n\n## v3.1.0 - 2026-08-10\n';

describe('release version sync', () => {
    it('keeps the app, client and CLI versions aligned with the changelog', async () => {
        await expect(assertReleaseVersionSync()).resolves.toBeUndefined();
    });

    it('accepts matching versions', async () => {
        const root = await writeFixture({ releaseVersion: '3.2.0', apiClientVersion: '3.2.0', cliVersion: '3.2.0', changelog: CHANGELOG });

        await expect(assertReleaseVersionSync(root)).resolves.toBeUndefined();
    });

    it('rejects a client package that is behind the app release', async () => {
        const root = await writeFixture({ releaseVersion: '3.2.0', apiClientVersion: '3.1.0', cliVersion: '3.2.0', changelog: CHANGELOG });

        await expect(assertReleaseVersionSync(root)).rejects.toThrow('Release version sync check failed:\npackages/bidbeacon-api-client/package.json version is 3.1.0; expected 3.2.0.');
    });

    it('rejects a CLI package that is behind the app release', async () => {
        const root = await writeFixture({ releaseVersion: '3.2.0', apiClientVersion: '3.2.0', cliVersion: '3.1.0', changelog: CHANGELOG });

        await expect(assertReleaseVersionSync(root)).rejects.toThrow('Release version sync check failed:\npackages/bidbeacon-cli/package.json version is 3.1.0; expected 3.2.0.');
    });

    it('rejects a changelog that does not start at the release', async () => {
        const root = await writeFixture({ releaseVersion: '3.3.0', apiClientVersion: '3.3.0', cliVersion: '3.3.0', changelog: CHANGELOG });

        await expect(assertReleaseVersionSync(root)).rejects.toThrow('Release version sync check failed:\nCHANGELOG.md starts at 3.2.0; expected 3.3.0.');
    });
});

type ReleaseFixture = {
    releaseVersion: string;
    apiClientVersion: string;
    cliVersion: string;
    changelog: string;
};

const writeFixture = async (fixture: ReleaseFixture) => {
    const root = await mkdtemp(join(tmpdir(), 'bidbeacon-release-'));
    tempDirs.push(root);
    await mkdir(join(root, 'packages', 'bidbeacon-api-client'), { recursive: true });
    await mkdir(join(root, 'packages', 'bidbeacon-cli'), { recursive: true });
    await writeFile(join(root, 'package.json'), JSON.stringify({ version: fixture.releaseVersion }));
    await writeFile(join(root, 'packages', 'bidbeacon-api-client', 'package.json'), JSON.stringify({ version: fixture.apiClientVersion }));
    await writeFile(join(root, 'packages', 'bidbeacon-cli', 'package.json'), JSON.stringify({ version: fixture.cliVersion }));
    await writeFile(join(root, 'CHANGELOG.md'), fixture.changelog);
    return root;
};
