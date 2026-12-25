import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { performanceRouter } from '@/api/app/performance';
import { campaign, performanceDaily } from '@/db/schema';
import { createTestDatabase, type TestDatabase } from '@/operations/testing/create-test-database';
import { buildCampaign, buildPerformanceDaily } from '@/operations/testing/fixtures';

const live = vi.hoisted(() => ({ database: null as unknown as Record<string, unknown> }));
vi.mock('@/db/index', () => ({
    db: new Proxy(
        {},
        {
            get: (proxied, property: string) => {
                const value = live.database[property];
                return typeof value === 'function' ? value.bind(live.database) : value;
            },
        }
    ),
}));

const ACCOUNT_ID = 'ads-account-1';

const CAMPAIGNS = [
    { id: 'a-spend-no-sales', spend: '30.00', sales: '0.00' },
    { id: 'b-half', spend: '10.00', sales: '20.00' },
    { id: 'c-idle', spend: '0.00', sales: '0.00' },
    { id: 'd-tenth', spend: '2.00', sales: '20.00' },
    { id: 'e-tenth', spend: '1.00', sales: '10.00' },
    { id: 'f-free-sales', spend: '0.00', sales: '15.00' },
];

let database: TestDatabase;

beforeAll(async () => {
    database = await createTestDatabase();
    live.database = database.db as unknown as Record<string, unknown>;
    await database.db.insert(campaign).values(CAMPAIGNS.map(({ id }) => buildCampaign({ id, campaignId: id, name: id })));
    await database.db
        .insert(performanceDaily)
        .values(
            CAMPAIGNS.map(({ id, spend, sales }) =>
                buildPerformanceDaily({ accountId: ACCOUNT_ID, campaignId: id, adGroupId: id, adId: id, entityType: 'target', entityId: id, bucketDate: '2026-08-05', spend, sales })
            )
        );
});

afterAll(async () => {
    await database.close();
});

describe('the performance table when a campaign has no sales', () => {
    it('answers a blank ACOS and leaves ROAS at zero', async () => {
        const { rows } = await readTable({ field: 'spend', direction: 'desc' });
        const metrics = new Map(rows.map(row => [row.campaignId, row.metrics]));

        expect(metrics.get('a-spend-no-sales')).toMatchObject({ spend: 30, sales: 0, acos: null, roas: 0 });
        expect(metrics.get('c-idle')).toMatchObject({ spend: 0, sales: 0, acos: null, roas: 0 });
        expect(metrics.get('b-half')).toMatchObject({ acos: 0.5, roas: 2 });
        expect(metrics.get('f-free-sales')).toMatchObject({ acos: 0 });
    });

    it.each([
        { direction: 'asc' as const, expected: ['f-free-sales', 'd-tenth', 'e-tenth', 'b-half', 'a-spend-no-sales', 'c-idle'] },
        { direction: 'desc' as const, expected: ['b-half', 'd-tenth', 'e-tenth', 'f-free-sales', 'a-spend-no-sales', 'c-idle'] },
    ])('sorts blank ACOS last when sorting $direction, on one page and across pages', async ({ direction, expected }) => {
        const { rows } = await readTable({ field: 'acos', direction });
        expect(rows.map(row => row.campaignId)).toEqual(expected);

        const paged: string[] = [];
        let cursor: string | undefined;
        do {
            const page = await readTable({ field: 'acos', direction }, { limit: 1, cursor });
            paged.push(...page.rows.map(row => row.campaignId));
            cursor = page.nextCursor ?? undefined;
        } while (cursor);
        expect(paged).toEqual(expected);
    });
});

const readTable = async (sort: { field: 'acos' | 'spend'; direction: 'asc' | 'desc' }, pagination?: { limit: number; cursor?: string }) => {
    const { rows, nextCursor } = await performanceRouter
        .createCaller(createContext())
        .table({ accountId: ACCOUNT_ID, dimension: 'campaign', range: { startDate: '08-05-2026', endDate: '08-05-2026' }, sort, pagination });
    return { rows: rows.filter(row => row.dimension === 'campaign'), nextCursor };
};

const createContext = () => ({
    accessCredential: null,
    accessError: null,
    accessibleAccountIds: [ACCOUNT_ID],
    accessibleAdvertiserAccountIds: [],
    authType: 'access' as const,
    credentialKind: 'session' as const,
    request: null,
    user: { merchbaseUserId: 'mbu_performance_test' },
});
