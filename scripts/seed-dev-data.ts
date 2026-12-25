#!/usr/bin/env node

import { createDevCloudflareAccess, DEV_ACCESS_AUTHORITY_ORIGIN, DEV_SIGN_IN_MERCHBASE_USER_ID } from '@merchbaseco/access/dev';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { getDatabaseConfig } from '@/db/database-config';
import type { Database } from '@/db/index';
import { runMigrations } from '@/db/migrate';
import { assertLocalSeedTarget, describeTarget, type SeedDatabaseTarget } from '@/dev-seed/local-database-guard';
import { buildDevSeedPlan, DEFAULT_SEED_OPTIONS } from '@/dev-seed/plan';
import { type SeedDatabase, writeDevSeedPlan } from '@/dev-seed/write-plan';
import { createAccessProjectionStore } from '@/services/access/access-projection-store';

const args = new Map(
    process.argv.slice(2).map(value => {
        const [name, ...rest] = value.split('=');
        return [name, rest.join('=')] as const;
    })
);

const toDatabaseUrl = (seedTarget: SeedDatabaseTarget) => {
    const host = seedTarget.host.includes(':') ? `[${seedTarget.host}]` : seedTarget.host;
    return `postgres://${host}:${seedTarget.port}/${seedTarget.database}`;
};

const readInt = (name: string, fallback: number) => {
    const raw = args.get(name);
    if (!raw) {
        return fallback;
    }

    const parsed = Number.parseInt(raw, 10);
    if (!(Number.isFinite(parsed) && parsed > 0)) {
        throw new Error(`${name} must be a positive integer.`);
    }

    return parsed;
};

const databaseConfig = getDatabaseConfig();
const target = assertLocalSeedTarget({
    database: databaseConfig.name,
    host: databaseConfig.host,
    nodeEnv: process.env.NODE_ENV,
    port: databaseConfig.port,
});

const now = new Date();
const options = {
    accountId: args.get('--account-id') || DEFAULT_SEED_OPTIONS.accountId,
    accountName: DEFAULT_SEED_OPTIONS.accountName,
    campaignCount: readInt('--campaigns', DEFAULT_SEED_OPTIONS.campaignCount),
    countryCode: args.get('--country') || DEFAULT_SEED_OPTIONS.countryCode,
    dayCount: readInt('--days', DEFAULT_SEED_OPTIONS.dayCount),
    merchbaseUserId: args.get('--merchbase-user-id') || DEFAULT_SEED_OPTIONS.merchbaseUserId,
    now,
    seed: args.get('--seed') || DEFAULT_SEED_OPTIONS.seed,
};

const startedAt = Date.now();
await runMigrations();

const client = postgres({
    database: databaseConfig.name,
    host: databaseConfig.host,
    max: 1,
    password: databaseConfig.password,
    port: databaseConfig.port,
    username: databaseConfig.user,
});

try {
    const database = drizzle(client) as unknown as Database;

    await createDevCloudflareAccess({
        databaseUrl: toDatabaseUrl(target),
        projections: createAccessProjectionStore(database, DEV_ACCESS_AUTHORITY_ORIGIN),
        resolveServicePrincipal: async ({ merchbaseUserId }) => ({ merchbaseUserId }),
        service: 'bidbeacon',
    });

    const plan = buildDevSeedPlan(options);
    await writeDevSeedPlan(database as unknown as SeedDatabase, plan);

    const receipt = {
        access: { issuer: DEV_ACCESS_AUTHORITY_ORIGIN, merchbaseUserId: DEV_SIGN_IN_MERCHBASE_USER_ID, service: 'bidbeacon' },
        accountId: plan.accountId,
        countryCode: plan.countryCode,
        dayCount: options.dayCount,
        durationMs: Date.now() - startedAt,
        fromDay: plan.fromDay,
        merchbaseUserId: plan.merchbaseUserId,
        rows: plan.summary,
        seed: options.seed,
        target: describeTarget(target),
        throughDay: plan.throughDay,
        timezone: plan.timezone,
        totalRows: Object.values(plan.summary).reduce((sum, count) => sum + count, 0),
    };

    console.log(
        `[seed] ${receipt.totalRows} rows into ${receipt.target} through ${receipt.throughDay} (${plan.timezone}), granted to ${plan.merchbaseUserId}` +
            (plan.merchbaseUserId === DEV_SIGN_IN_MERCHBASE_USER_ID ? ' (shared Dev Sign-In user)' : '')
    );
    console.log(JSON.stringify(receipt, null, 2));
} finally {
    await client.end();
}
