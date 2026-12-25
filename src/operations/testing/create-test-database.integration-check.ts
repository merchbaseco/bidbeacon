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
