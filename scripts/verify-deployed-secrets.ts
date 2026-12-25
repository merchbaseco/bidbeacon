import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const serverContainer = 'bidbeacon-server';
const workerContainer = 'bidbeacon-worker';

const imageProvidedNames = new Set(['PATH', 'NODE_ENV', 'NODE_VERSION', 'YARN_VERSION', 'HOSTNAME', 'HOME', 'TERM']);

const schema = readFileSync('.env.schema', 'utf8');
const declared = new Set<string>();
const sensitive = new Set<string>();
const requiredInProduction = new Set<string>();

let decorators = '';
for (const line of schema.split('\n')) {
    if (line.startsWith('#')) {
        decorators += ` ${line}`;
        continue;
    }

    const item = /^([A-Z][A-Z0-9_]*)=/u.exec(line);
    if (item) {
        const name = item[1];
        if (!decorators.includes('@internal')) {
            declared.add(name);
            if (decorators.includes('@sensitive')) {
                sensitive.add(name);
                if (/ @required(\s|$)/u.test(decorators) || decorators.includes('@required=forEnv(production')) {
                    requiredInProduction.add(name);
                }
            }
        }
    }

    decorators = '';
}

const deliveredNamesFor = (container: string): string[] => {
    const inspected = spawnSync('docker', ['inspect', container, '--format', '{{json .Config.Env}}'], {
        encoding: 'utf8',
        env: process.env,
    });

    if (inspected.status !== 0) {
        console.error(`Unable to inspect the ${container} container.`);
        console.error(inspected.stderr ?? '');
        process.exit(1);
    }

    let entries: string[];
    try {
        entries = JSON.parse(inspected.stdout ?? '[]');
    } catch {
        console.error(`Could not parse the environment of ${container}.`);
        process.exit(1);
    }

    // WARNING: Report names only, never an entry. `docker inspect` returns the secret values too, and this output goes to the deploy log.
    return entries.map(entry => entry.slice(0, entry.indexOf('='))).filter(name => name.length > 0 && !imageProvidedNames.has(name));
};

const failures: string[] = [];
const summaries: string[] = [];

for (const container of [serverContainer, workerContainer]) {
    const deliveredNames = deliveredNamesFor(container);

    for (const name of deliveredNames) {
        if (!declared.has(name)) {
            failures.push(`${container}: delivered variable ${name} is not a deliverable .env.schema item (stale name?).`);
        }
    }

    const deliveredSensitive = deliveredNames.filter(name => sensitive.has(name)).length;
    summaries.push(`${container}: ${deliveredNames.length} variables (${deliveredSensitive} sensitive)`);

    if (container === serverContainer) {
        for (const name of [...requiredInProduction].sort()) {
            if (!deliveredNames.includes(name)) {
                failures.push(`${container}: production-required sensitive item ${name} never reached the container.`);
            }
        }
    }
}

if (failures.length > 0) {
    for (const failure of failures) {
        console.error(failure);
    }
    process.exit(1);
}

console.log(`Delivered environment matches the schema: ${summaries.join('; ')}; ${requiredInProduction.size} production-required items verified on ${serverContainer}.`);
