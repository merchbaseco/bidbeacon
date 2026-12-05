import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

type PackageJson = {
    version: string;
};

const CHANGELOG_VERSION_REGEX = /^## v(\d+\.\d+\.\d+) - \d{4}-\d{2}-\d{2}\s*$/;

export const assertReleaseVersionSync = async (repoRoot = resolve(import.meta.dirname, '../..')) => {
    const [rootPackageJson, apiClientPackageJson, cliPackageJson, changelog] = await Promise.all([
        readPackageJson(join(repoRoot, 'package.json')),
        readPackageJson(join(repoRoot, 'packages/bidbeacon-api-client/package.json')),
        readPackageJson(join(repoRoot, 'packages/bidbeacon-cli/package.json')),
        readFile(join(repoRoot, 'CHANGELOG.md'), 'utf8'),
    ]);

    const releaseVersion = rootPackageJson.version;
    const problems: string[] = [];

    if (apiClientPackageJson.version !== releaseVersion) {
        problems.push(`packages/bidbeacon-api-client/package.json version is ${apiClientPackageJson.version}; expected ${releaseVersion}.`);
    }

    if (cliPackageJson.version !== releaseVersion) {
        problems.push(`packages/bidbeacon-cli/package.json version is ${cliPackageJson.version}; expected ${releaseVersion}.`);
    }

    const latestChangelogVersion = readLatestChangelogVersion(changelog);
    if (latestChangelogVersion !== releaseVersion) {
        problems.push(`CHANGELOG.md starts at ${latestChangelogVersion ?? 'no version'}; expected ${releaseVersion}.`);
    }

    if (problems.length > 0) {
        throw new Error(['Release version sync check failed:', ...problems].join('\n'));
    }
};

const readPackageJson = async (path: string): Promise<PackageJson> => JSON.parse(await readFile(path, 'utf8')) as PackageJson;

const readLatestChangelogVersion = (changelog: string) => {
    for (const line of changelog.split('\n')) {
        const match = CHANGELOG_VERSION_REGEX.exec(line);
        if (match?.[1]) {
            return match[1];
        }
    }
    return undefined;
};
