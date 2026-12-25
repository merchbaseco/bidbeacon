import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repositoryRoot = process.cwd();
const schemaPath = join(repositoryRoot, '.env.schema');
const composePath = join(repositoryRoot, 'compose.yml');
const dockerfilePath = join(repositoryRoot, 'Dockerfile');

const varlockBuiltins = new Set(['VARLOCK_ENV']);

const schemaItemPattern = /^([A-Z][A-Z0-9_]*)=/u;
const envReadPattern = /^.*\.env\./u;
const composeEntryPattern = /^\s*(?:-\s*([A-Z][A-Z0-9_]*)(?:[:=]|\s*$)|([A-Z][A-Z0-9_]*)[:=])/u;
const dockerfileArgPattern = /^ARG\s+([A-Z][A-Z0-9_]*)/gmu;
const nonSpacePattern = /\S/u;

const postgresImageNames = new Set(['POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD']);

const outOfContractNames = new Set(['MERCHBASE_API_KEY', 'BB_BASE_URL', 'BB_STORAGE_DIR', 'NODE_ENV', 'HOME', 'PATH', 'DEV']);

const notDeliveredNames = new Map([
    ['BIDBEACON_DASHBOARD_API_PROXY_TARGET', 'development-only Vite dev-server proxy target'],
    ['BIDBEACON_DEV_HOST', 'development-only Vite dev-server bind address'],
    ['BIDBEACON_AMAZON_ADS_GATEWAY', 'development-only fake Amazon Ads gateway selector; production containers must not receive it'],
    ['BIDBEACON_SEARCH_CURSOR_SECRET', 'optional and unprovisioned; the server falls back to a per-process key'],
    ['BIDBEACON_RUN_LIVE_SMOKE', 'opt-in live smoke switch, operator-supplied'],
    ['BIDBEACON_LIVE_ACCOUNT_ID', 'opt-in live smoke input, operator-supplied'],
    ['BIDBEACON_LIVE_ASIN', 'opt-in live smoke input, operator-supplied'],
    ['VITE_BIDBEACON_API_URL', 'build-time dashboard input, not a runtime value'],
]);

interface SchemaItem {
    hasExplicitSensitivity: boolean;
    isInternal: boolean;
    isSensitive: boolean;
    name: string;
}

const readSchemaItems = (): SchemaItem[] => {
    const contents = readFileSync(schemaPath, 'utf8');
    const dividerIndex = contents.indexOf('\n# ---');
    const body = dividerIndex === -1 ? contents : contents.slice(dividerIndex + 6);

    const items: SchemaItem[] = [];
    let decorators: string[] = [];

    for (const line of body.split('\n')) {
        if (line.startsWith('#')) {
            decorators.push(line);
            continue;
        }

        const match = schemaItemPattern.exec(line);
        if (match) {
            const attached = decorators.join(' ');
            items.push({
                name: match[1],
                isInternal: attached.includes('@internal'),
                isSensitive: attached.includes('@sensitive'),
                hasExplicitSensitivity: attached.includes('@sensitive') || attached.includes('@public'),
            });
        }

        decorators = [];
    }

    return items;
};

const sourceScanArgs = [
    'src',
    'scripts',
    'packages',
    'vite.config.dashboard.ts',
    'drizzle.config.ts',
    '--include=*.ts',
    '--include=*.tsx',
    '--exclude=*.test.ts',
    '--exclude=*.test.tsx',
    '--exclude=*.d.ts',
    '--exclude=env-contract-check.ts',
];

const grepSource = (args: string[]): string => {
    try {
        return execFileSync('grep', [...args, ...sourceScanArgs], { cwd: repositoryRoot, encoding: 'utf8' });
    } catch {
        return '';
    }
};

const readExplicitSourceNames = (): Set<string> => {
    const output = grepSource(['-rhoE', '(process|import\\.meta)\\.env\\.[A-Z][A-Z0-9_]*']);
    const names = new Set<string>();
    for (const match of output.split('\n')) {
        const name = match.replace(envReadPattern, '').trim();
        if (name) {
            names.add(name);
        }
    }
    return names;
};

const isMentionedInSource = (name: string): boolean => grepSource(['-rlF', name]).trim().length > 0;

const isMentionedAnywhere = (name: string): boolean => {
    if (isMentionedInSource(name)) {
        return true;
    }

    try {
        return execFileSync('grep', ['-rlF', name, 'tests'], { cwd: repositoryRoot, encoding: 'utf8' }).trim().length > 0;
    } catch {
        return false;
    }
};

const readComposeBlocks = (blockHeader: string, headerIndent: number) => {
    const lines = readFileSync(composePath, 'utf8').split('\n');
    const names: string[] = [];
    let inside = false;

    for (const line of lines) {
        const indent = line.search(nonSpacePattern);
        const isHeader = line.trimEnd().endsWith(blockHeader) && indent === headerIndent;

        if (!inside) {
            inside = isHeader;
            continue;
        }

        if (line.trim() === '' || line.trimStart().startsWith('#')) {
            continue;
        }

        if (indent <= headerIndent) {
            inside = isHeader;
            continue;
        }

        const match = composeEntryPattern.exec(line);
        if (match) {
            names.push(match[1] ?? match[2]);
        }
    }

    return names;
};

const readDockerfileArgs = (): string[] => [...readFileSync(dockerfilePath, 'utf8').matchAll(dockerfileArgPattern)].map(match => match[1]);

const sorted = (names: Iterable<string>) => [...names].sort();

const schemaItems = readSchemaItems();
const deliverableNames = new Set(schemaItems.filter(item => !(item.isInternal || varlockBuiltins.has(item.name))).map(item => item.name));
const explicitSourceNames = readExplicitSourceNames();
const composeEnvNames = new Set(readComposeBlocks('environment:', 4));
const composeBuildArgNames = new Set(readComposeBlocks('args:', 6));
const dockerfileArgNames = new Set(readDockerfileArgs());

const issues: string[] = [];

for (const item of schemaItems) {
    if (!item.hasExplicitSensitivity) {
        issues.push(`${item.name} does not declare @sensitive or @public in .env.schema.`);
    }
}

for (const item of schemaItems) {
    if (item.name.startsWith('VITE_') && item.isSensitive) {
        issues.push(`${item.name} is @sensitive but VITE_ values are inlined into the public dashboard bundle.`);
    }
}

for (const name of sorted(explicitSourceNames)) {
    if (outOfContractNames.has(name) || name.startsWith('VITE_')) {
        continue;
    }

    if (!deliverableNames.has(name)) {
        issues.push(`${name} is read by the source but is not a deliverable .env.schema item.`);
    } else if (!(composeEnvNames.has(name) || notDeliveredNames.has(name))) {
        issues.push(`${name} is read by the source but is not delivered in any compose \`environment:\` block.`);
    }
}

for (const name of sorted(composeEnvNames)) {
    if (postgresImageNames.has(name)) {
        continue;
    }

    if (!deliverableNames.has(name)) {
        issues.push(`${name} is delivered by compose but is not a deliverable .env.schema item.`);
    }

    if (!isMentionedInSource(name)) {
        issues.push(`${name} is delivered by compose but is not read anywhere in the source.`);
    }
}

for (const item of schemaItems) {
    if (item.isInternal || varlockBuiltins.has(item.name) || !deliverableNames.has(item.name)) {
        continue;
    }

    if (!(isMentionedAnywhere(item.name) || composeEnvNames.has(item.name) || composeBuildArgNames.has(item.name))) {
        issues.push(`${item.name} is declared in .env.schema but nothing reads or delivers it.`);
    }
}

for (const name of sorted(composeBuildArgNames)) {
    if (!dockerfileArgNames.has(name)) {
        issues.push(`${name} is passed as a compose build argument but is not declared as an ARG in Dockerfile (Docker would silently discard it).`);
    }

    if (!deliverableNames.has(name)) {
        issues.push(`${name} is passed as a compose build argument but is not a deliverable .env.schema item.`);
    }
}

for (const name of sorted(dockerfileArgNames)) {
    if (!composeBuildArgNames.has(name)) {
        issues.push(`${name} is declared as an ARG in Dockerfile but is never passed by compose.`);
    }
}

if (issues.length > 0) {
    console.error('Environment contract is out of sync:');
    for (const issue of issues) {
        console.error(`- ${issue}`);
    }
    process.exit(1);
}

console.log(
    `Environment contract is in sync (${deliverableNames.size} deliverable schema variables, ${explicitSourceNames.size} read directly by the source, ${composeEnvNames.size} delivered by compose, ${dockerfileArgNames.size} build arguments).`
);
