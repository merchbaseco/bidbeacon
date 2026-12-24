// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps
// this file out of the default Vitest discovery (`vitest.config.ts` includes
// `*.test.ts` only) on purpose: every test here boots a WebAssembly Postgres
// and applies the production migrations, which costs seconds per test and far
// more on a cold CI runner. It runs in the `test:integration` lane instead, via
// `vitest.integration.config.ts`. `bun run check` runs both lanes; the Quality
// workflow runs `check:fast`, the fast lane only. Add new database-backed
// suites with the same suffix — the lane is structural, with no list to keep.
import { afterEach, describe, expect, it } from 'vitest';
import { performanceDaily } from '@/db/schema';
import { createTestDatabase, type TestDatabase } from './create-test-database';
import { buildPerformanceDaily } from './fixtures';

describe('createTestDatabase', () => {
    let database: TestDatabase | undefined;

    afterEach(async () => {
        await database?.close();
    });

    it('applies the production migrations', async () => {
        database = await createTestDatabase();
        await database.db.insert(performanceDaily).values(
            buildPerformanceDaily({
                accountId: 'account-us',
                bucketDate: '2026-08-05',
                adId: 'ad-1',
                entityId: 'asin-1',
            })
        );

        const rows = await database.db
            .select({
                accountId: performanceDaily.accountId,
                bucketDate: performanceDaily.bucketDate,
                adId: performanceDaily.adId,
                entityId: performanceDaily.entityId,
            })
            .from(performanceDaily);

        expect(rows).toEqual([
            {
                accountId: 'account-us',
                bucketDate: '2026-08-05',
                adId: 'ad-1',
                entityId: 'asin-1',
            },
        ]);
    });
});
