import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReport } from '@/amazon-ads/create-report';
import { db } from '@/db/index';
import { isReportSourceEnabled } from '@/lib/report-source-control';
import { createReportForDataset } from './index';

vi.mock('@/amazon-ads/create-report', () => ({
    createReport: vi.fn(),
}));

vi.mock('@/lib/report-source-control', () => ({
    isReportSourceEnabled: vi.fn(),
}));

vi.mock('@/db/index', () => ({
    db: {
        query: {
            advertiserAccount: {
                findFirst: vi.fn(),
            },
        },
    },
}));

describe('createReportForDataset', () => {
    const createReportMock = vi.mocked(createReport);
    const findFirstMock = vi.mocked(db.query.advertiserAccount.findFirst);
    const sourceEnabledMock = vi.mocked(isReportSourceEnabled);

    beforeEach(() => {
        createReportMock.mockReset();
        findFirstMock.mockReset();
        sourceEnabledMock.mockReset();
        sourceEnabledMock.mockResolvedValue(true);

        findFirstMock.mockResolvedValue({ adsAccountId: 'amzn-account' } as Awaited<ReturnType<typeof db.query.advertiserAccount.findFirst>>);
        createReportMock.mockResolvedValue({
            success: [{ report: { reportId: 'report-123' } }],
        } as Awaited<ReturnType<typeof createReport>>);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('formats report dates in the account timezone (JST)', async () => {
        const reportId = await createReportForDataset({
            accountId: 'amzn-account',
            countryCode: 'JP',
            timestamp: '2026-01-04T15:00:00.000Z',
            aggregation: 'daily',
            entityType: 'target',
        });

        expect(reportId).toBe('report-123');
        const request = createReportMock.mock.calls[0]?.[0];
        const datePeriod = request?.reports?.[0]?.periods?.[0]?.datePeriod;

        expect(datePeriod).toEqual({
            startDate: '2026-01-05',
            endDate: '2026-01-05',
        });
    });

    it('requests one complete local date for hourly-grain reports', async () => {
        await createReportForDataset({
            accountId: 'amzn-account',
            countryCode: 'US',
            timestamp: '2026-07-19T07:00:00.000Z',
            aggregation: 'hourly',
            entityType: 'target',
        });

        const request = createReportMock.mock.calls[0]?.[0];
        expect(request?.reports?.[0]?.periods?.[0]?.datePeriod).toEqual({
            startDate: '2026-07-19',
            endDate: '2026-07-19',
        });
    });

    it('prioritizes fresh periods ahead of historical backfills', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-05T12:00:00.000Z'));

        await createReportForDataset({
            accountId: 'amzn-account',
            countryCode: 'US',
            timestamp: '2026-01-04T12:00:00.000Z',
            aggregation: 'hourly',
            entityType: 'target',
        });
        await createReportForDataset({
            accountId: 'amzn-account',
            countryCode: 'US',
            timestamp: '2025-11-01T12:00:00.000Z',
            aggregation: 'daily',
            entityType: 'target',
        });

        expect(createReportMock.mock.calls[0]?.[2]).toBe(0);
        expect(createReportMock.mock.calls[1]?.[2]).toBe(8);
    });

    it('requests search terms with the probe-proven fields at the lowest priority', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-05T12:00:00.000Z'));

        await createReportForDataset({
            accountId: 'amzn-account',
            countryCode: 'US',
            timestamp: '2026-12-04T08:00:00.000Z',
            aggregation: 'daily',
            entityType: 'search_term',
        });

        const request = createReportMock.mock.calls[0]?.[0];
        expect(request?.reports?.[0]?.query.fields).toEqual([
            'date.value',
            'budgetCurrency.value',
            'campaign.id',
            'campaign.name',
            'adGroup.id',
            'adGroup.name',
            'ad.id',
            'target.value',
            'target.matchType',
            'searchTerm.value',
            'metric.impressions',
            'metric.clicks',
            'metric.purchases',
            'metric.sales',
            'metric.totalCost',
        ]);
        expect(request?.reports?.[0]?.periods?.[0]?.datePeriod).toEqual({ startDate: '2026-12-04', endDate: '2026-12-04' });
        // Even a fresh search-term date yields to a 15-month-old target backfill (priority 8).
        expect(createReportMock.mock.calls[0]?.[2]).toBe(9);
    });

    it('rejects a search-term report at hourly grain', async () => {
        await expect(
            createReportForDataset({
                accountId: 'amzn-account',
                countryCode: 'US',
                timestamp: '2026-12-04T08:00:00.000Z',
                aggregation: 'hourly',
                entityType: 'search_term',
            })
        ).rejects.toThrow('No hourly search_term report exists.');
        expect(createReportMock).not.toHaveBeenCalled();
    });

    it('refuses to create a report for a source switched off for the account, on every creation path', async () => {
        sourceEnabledMock.mockResolvedValue(false);

        await expect(
            createReportForDataset({
                accountId: 'amzn-account',
                countryCode: 'US',
                timestamp: '2026-12-04T08:00:00.000Z',
                aggregation: 'daily',
                entityType: 'search_term',
            })
        ).rejects.toThrow('search_term reports are switched off for account amzn-account.');
        expect(sourceEnabledMock).toHaveBeenCalledWith('amzn-account', 'search_term');
        expect(createReportMock).not.toHaveBeenCalled();
    });
});
