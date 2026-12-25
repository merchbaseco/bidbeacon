import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { parseCommitSha, readExpectedRevision, removeRevisionStamp, writeRevisionStamp } from '@/health/revision-stamp';

const bootstrapName = 'DEPLOY_AGENT_PRODUCTION_OP_TOKEN';
const operatorIdentity = 'op://Automation/Production Varlock - Mac Mini/credential';
const installTokenName = 'MERCHBASE_GITHUB_NPM_TOKEN';
const hugeiconsTokenName = 'MERCHBASE_HUGEICONS_LICENSE_KEY';
const projectName = 'bidbeacon';

const deployArgv = process.argv.slice(2);
const dryRun = deployArgv.includes('--dry-run');

let expectedRevision: string | undefined;
try {
    expectedRevision = readExpectedRevision(deployArgv);
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
}

const readHeadCommitSha = (): string => {
    const resolved = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
    if (resolved.status !== 0) {
        console.error('git rev-parse HEAD failed; cannot determine deploy revision.');
        process.exit(resolved.status ?? 1);
    }

    try {
        return parseCommitSha((resolved.stdout ?? '').trim());
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
};

const assertRevisionMatchesExpected = (headSha: string) => {
    if (expectedRevision !== undefined && headSha !== expectedRevision) {
        console.error(`Expected revision ${expectedRevision} but HEAD is ${headSha}.`);
        process.exit(1);
    }
};

const installHostCli = () => {
    const located = spawnSync('bash', ['-c', 'command -v bun'], { encoding: 'utf8' });
    const bunPath = (located.stdout ?? '').trim();
    if (located.status !== 0 || bunPath.length === 0) {
        console.error('bun is required to install the host bb wrapper.');
        process.exit(located.status ?? 1);
    }

    const wrapperPath = join(dirname(bunPath), 'bb');
    const cliPath = join(process.cwd(), 'packages/bidbeacon-cli/src/index.ts');
    writeFileSync(
        wrapperPath,
        `#!/usr/bin/env bash
set -euo pipefail

if ! command -v bun >/dev/null 2>&1; then
  echo "Error: bun is required for BidBeacon CLI but is not installed." >&2
  exit 1
fi

export BB_BASE_URL="\${BB_BASE_URL:-http://localhost:8091}"
exec bun ${JSON.stringify(cliPath)} "$@"
`
    );
    chmodSync(wrapperPath, 0o755);
};

if (expectedRevision !== undefined) {
    const headSha = readHeadCommitSha();
    assertRevisionMatchesExpected(headSha);
}

if (existsSync('.env')) {
    console.error(
        'A .env file exists in the deploy checkout. Varlock loads it at higher precedence than .env.schema, ' +
            'which silently overrides resolved values and breaks op() resolution. Move it aside before deploying: ' +
            'every value it holds now lives in 1Password.'
    );
    process.exit(1);
}

const environment: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: [join(process.cwd(), 'node_modules', '.bin'), process.env.PATH ?? ''].join(delimiter),
    // WARNING: Keep this pinned. Without it .env.schema falls back to development, and the deploy uses Development-vault credentials.
    VARLOCK_ENV: 'production',
};

if (!process.env[bootstrapName]) {
    const reexec = spawnSync('op', ['run', '--', 'bun', process.argv[1] ?? '', ...process.argv.slice(2)], {
        env: { ...environment, [bootstrapName]: operatorIdentity },
        stdio: 'inherit',
    });
    process.exit(reexec.status ?? 1);
}

const varlockRun = (args: string[], env = environment) => spawnSync('bunx', ['varlock', 'run', '--', ...args], { env, stdio: 'inherit' });

const printenv = (name: string, extraEnv: NodeJS.ProcessEnv = {}) => {
    const fetched = spawnSync('bunx', ['varlock', 'printenv', name], {
        env: { ...environment, ...extraEnv },
        encoding: 'utf8',
    });
    return fetched.status === 0 ? (fetched.stdout ?? '').trim() : '';
};

for (const name of [installTokenName, hugeiconsTokenName]) {
    if (environment[name]) {
        continue;
    }

    const token = printenv(name, { VARLOCK_ENV: 'development', BIDBEACON_RESOLVE_INSTALL_TOKENS: 'true' });
    if (token) {
        environment[name] = token;
    }

    if (!environment[name]) {
        console.error(`${name} did not resolve; the image build cannot install its packages.`);
        process.exit(1);
    }
}

// WARNING: Don't build under `varlock run`. It strips @internal items, so the install tokens arrive empty and the package install fails.
const buildEnvironment: NodeJS.ProcessEnv = { ...environment };
const argNames = [...readFileSync('Dockerfile', 'utf8').matchAll(/^ARG\s+([A-Z][A-Z0-9_]*)/gmu)].map(match => match[1]);

for (const name of argNames) {
    buildEnvironment[name] = printenv(name);
}

const composeArgs = ['-p', projectName, '-f', 'compose.yml'];

if (dryRun) {
    const rendered = spawnSync('bunx', ['varlock', 'run', '--', 'docker', 'compose', ...composeArgs, 'config'], {
        env: buildEnvironment,
        encoding: 'utf8',
    });

    if (rendered.status !== 0) {
        console.error('Dry run failed to render the Compose configuration.');
        console.error(rendered.stderr ?? '');
        process.exit(rendered.status ?? 1);
    }

    // WARNING: Never print rendered.stdout, even on failure. `docker compose config` writes resolved secrets into it, and Varlock only redacts exact matches.
    const services = [...(rendered.stdout ?? '').matchAll(/^ {2}([a-z][a-z0-9-]*):$/gmu)].map(match => match[1]);
    console.log(`Dry run OK: schema resolved and Compose rendered ${services.length} services (${services.join(', ')}).`);
    process.exit(0);
}

console.log('Building images. Compose warnings about unset runtime variables are expected here: the build only consumes build arguments and the install tokens.');

const headSha = readHeadCommitSha();
assertRevisionMatchesExpected(headSha);
writeRevisionStamp(process.cwd(), headSha);

let buildStatus: number | null = 1;
try {
    const build = spawnSync('docker', ['compose', ...composeArgs, 'build'], { env: buildEnvironment, stdio: 'inherit' });
    buildStatus = build.status;
} finally {
    removeRevisionStamp(process.cwd());
}

if (buildStatus !== 0) {
    console.error('Image build failed; deploy not attempted.');
    process.exit(buildStatus ?? 1);
}

const up = varlockRun(['docker', 'compose', ...composeArgs, 'up', '-d']);
if (up.status !== 0) {
    process.exit(up.status ?? 1);
}

varlockRun(['docker', 'compose', ...composeArgs, 'ps']);

const verified = spawnSync('bun', ['scripts/verify-deployed-secrets.ts'], { env: environment, stdio: 'inherit' });

spawnSync('docker', ['image', 'prune', '-f'], { env: environment, stdio: 'inherit' });

if ((verified.status ?? 1) !== 0) {
    process.exit(verified.status ?? 1);
}

installHostCli();
process.exit(0);
