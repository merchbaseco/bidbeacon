import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { parseCommitSha, readExpectedRevision, removeRevisionStamp, writeRevisionStamp } from '../src/health/revision-stamp';

/**
 * The production deploy runs under the deploy-agent role: every venue that
 * deploys supplies its own 1Password identity under
 * DEPLOY_AGENT_PRODUCTION_OP_TOKEN. The self-hosted GitHub Actions runner on
 * the Mac mini injects the GitHub deploy agent's token from the `production`
 * environment (main only) —
 * the preferred path. When no identity is present this is a supervised operator
 * run, so the script re-execs itself under `op run`, resolving the Mac Mini
 * identity through 1Password desktop authorization.
 *
 * Delivery is Docker Compose: the schema resolves into the process environment
 * and Compose interpolates `${VAR}` from there. No `--env-file`, and no
 * generated plaintext env file anywhere in this path.
 *
 * Runtime steps run under `varlock run`. The image build cannot, because
 * `varlock run` strips @internal items and the build needs the install token —
 * so it gets an explicitly constructed environment instead.
 */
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

// A leftover .env in the deploy checkout silently poisons the whole resolution:
// varlock loads it at higher precedence than the schema, so its stale values win,
// its `$` sequences are parsed as ref() expressions, and — once one item fails to
// parse — every op() reference in the file reports "Unable to authenticate with
// 1Password". That is how a superseded .env took production down after the
// migration: the database password arrived truncated at its first `$`.
if (existsSync('.env')) {
    console.error(
        'A .env file exists in the deploy checkout. Varlock loads it at higher precedence than .env.schema, ' +
            'which silently overrides resolved values and breaks op() resolution. Move it aside before deploying — ' +
            'every value it holds now lives in 1Password.'
    );
    process.exit(1);
}

const environment: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: [join(process.cwd(), 'node_modules', '.bin'), process.env.PATH ?? ''].join(delimiter),
    // The schema's `@currentEnv=$VARLOCK_ENV` otherwise falls back to varlock's
    // own inference, which resolves `development` anywhere outside CI. That
    // would deliver Development-vault credentials to the production stack, so
    // the production lifecycle is pinned here rather than left to the
    // operator's shell.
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

// `varlock run` strips @internal items from the child environment, so the image
// build cannot run under it: Compose would see empty BuildKit secrets and the
// package install would fail. Build with an explicit environment instead. Every
// build argument is @public, and the ARG list in the Dockerfile is the single
// source for which ones exist — the contract check keeps it in step with
// compose.
const buildEnvironment: NodeJS.ProcessEnv = { ...environment };
const argNames = [...readFileSync('Dockerfile', 'utf8').matchAll(/^ARG\s+([A-Z][A-Z0-9_]*)/gmu)].map(match => match[1]);

for (const name of argNames) {
    buildEnvironment[name] = printenv(name);
}

const composeArgs = ['-p', projectName, '-f', 'compose.yml'];

// Dry run stops here: rendering the Compose configuration forces every op()
// reference in the schema to resolve and every `${VAR}` in compose.yml to
// interpolate, so a missing 1Password item or an unset name fails before
// anything is built or replaced.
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

    // The rendered document contains resolved secrets, so only its shape is
    // reported — never its contents.
    const services = [...(rendered.stdout ?? '').matchAll(/^ {2}([a-z][a-z0-9-]*):$/gmu)].map(match => match[1]);
    console.log(`Dry run OK: schema resolved and Compose rendered ${services.length} services (${services.join(', ')}).`);
    process.exit(0);
}

console.log('Building images. Compose warnings about unset runtime variables are expected here — the build only consumes build arguments and the install tokens.');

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

// Migrations run automatically on server startup (src/db/migrate.ts), so `up`
// is the whole delivery step.
const up = varlockRun(['docker', 'compose', ...composeArgs, 'up', '-d']);
if (up.status !== 0) {
    process.exit(up.status ?? 1);
}

varlockRun(['docker', 'compose', ...composeArgs, 'ps']);

// Deploy-time guard: name-diff what Docker actually baked into the containers
// against the schema's sensitivity split.
const verified = spawnSync('bun', ['scripts/verify-deployed-secrets.ts'], { env: environment, stdio: 'inherit' });

// Mac mini hygiene. Every deploy rebuilds the images and leaves the previous
// ones dangling, so without this they pool on the host between deploys.
// Dangling images only — never volumes, and never a blanket `system prune`.
spawnSync('docker', ['image', 'prune', '-f'], { env: environment, stdio: 'inherit' });

if ((verified.status ?? 1) !== 0) {
    process.exit(verified.status ?? 1);
}

installHostCli();
process.exit(0);
