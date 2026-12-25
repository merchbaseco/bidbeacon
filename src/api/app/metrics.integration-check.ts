import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { metricsRouter } from '@/api/app/metrics';
import { performanceDaily, performanceHourly } from '@/db/schema';
import { createTestDatabase, type TestDatabase } from '@/operations/testing/create-test-database';
import { buildPerformanceDaily, buildPerformanceHourly } from '@/operations/testing/fixtures';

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

const HOURS = [
    { date: '2026-08-04', hour: 9, spend: '10.00', sales: '50.00' },
    { date: '2026-08-04', hour: 23, spend: '3.00', sales: '0.00' },
    { date: '2026-08-05', hour: 9, spend: '10.00', sales: '40.00' },
    { date: '2026-08-05', hour: 10, spend: '6.00', sales: '0.00' },
    { date: '2026-08-06', hour: 9, spend: '7.00', sales: '0.00' },
    { date: '2026-08-07', hour: 9, spend: '5.00', sales: '20.00' },
];

const DAYS = [
    { date: '2026-01-15', spend: '4.00', sales: '0.00' },
    { date: '2026-02-15', spend: '5.00', sales: '20.00' },
    { date: '2026-03-15', spend: '5.00', sales: '0.00' },
    { date: '2026-08-04', spend: '13.00', sales: '0.00' },
    { date: '2026-08-05', spend: '16.00', sales: '40.00' },
    { date: '2026-08-06', spend: '7.00', sales: '0.00' },
];

let database: TestDatabase;

beforeAll(async () => {
    database = await createTestDatabase();
    live.database = database.db as unknown as Record<string, unknown>;
    await database.db.insert(performanceHourly).values(
        HOURS.map(({ date, hour, spend, sales }) =>
            buildPerformanceHourly({
                accountId: ACCOUNT_ID,
                bucketStart: new Date(`${date}T${String(hour).padStart(2, '0')}:00:00.000-07:00`),
                bucketDate: date,
                bucketHour: hour,
                spend,
                sales,
            })
        )
    );
    await database.db.insert(performanceDaily).values(DAYS.map(({ date, spend, sales }) => buildPerformanceDaily({ accountId: ACCOUNT_ID, bucketDate: date, spend, sales })));
});

afterAll(async () => {
    await database.close();
});

describe('hourlyPerformance when there are no sales', () => {
    it('blanks the ACOS of each hour without sales, and of the leading hour', async () => {
        const { granularity, points, leadingPoint } = await readPerformance('2026-08-05', '2026-08-05');

        expect(granularity).toBe('hour');
        expect(points[9]).toMatchObject({ spend: 10, acos: 25 });
        expect(points[10]).toMatchObject({ spend: 6, acos: null });
        expect(points[11]).toMatchObject({ spend: 0, acos: null });
        expect(leadingPoint).toMatchObject({ spend: 3, acos: null });
    });

    it('counts spend without sales in the totals and the change', async () => {
        const { totals, changes } = await readPerformance('2026-08-05', '2026-08-05');

        expect(totals).toMatchObject({ spend: 16, acos: 40 });
        expect(changes.acos).toBeCloseTo(((40 - 26) / 26) * 100);
    });

    it('blanks the total and gives no ACOS change when the range has no sales', async () => {
        const { totals, changes } = await readPerformance('2026-08-06', '2026-08-06');

        expect(totals).toMatchObject({ spend: 7, acos: null });
        expect(changes.acos).toBe(0);
        expect(changes.spend).toBeCloseTo(((7 - 16) / 16) * 100);
    });

    it('gives no ACOS change when the previous range has no sales', async () => {
        const { totals, changes } = await readPerformance('2026-08-07', '2026-08-07');

        expect(totals.acos).toBe(25);
        expect(changes.acos).toBe(0);
    });

    it('blanks the ACOS of days without sales, and of the leading day', async () => {
        const { granularity, points, leadingPoint } = await readPerformance('2026-08-05', '2026-08-07');

        expect(granularity).toBe('day');
        expect(points.map(point => point.acos)).toEqual([40, null, null]);
        expect(leadingPoint).toMatchObject({ spend: 13, acos: null });
    });

    it('blanks the ACOS of months without sales, and of the leading month', async () => {
        const { granularity, points, leadingPoint } = await readPerformance('2026-02-01', '2026-06-30');

        expect(granularity).toBe('month');
        expect(points.map(point => point.acos)).toEqual([25, null, null, null, null]);
        expect(leadingPoint).toMatchObject({ spend: 4, acos: null });
    });
});

const readPerformance = (start: string, end: string) =>
    metricsRouter.createCaller(createContext()).hourlyPerformance({ accountId: ACCOUNT_ID, timezone: 'America/Los_Angeles', customRange: { start, end } });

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
