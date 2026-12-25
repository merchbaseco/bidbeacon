import { createStore, Provider } from 'jotai';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { PerformanceTable } from '@/dashboard/routes/components/performance-table';
import type { PerformanceTableOutput } from '@/types/performance-api';

const buildRow = (name: string, acos: number | null): PerformanceTableOutput['rows'][number] => ({
    dimension: 'campaign',
    campaignId: name,
    name,
    state: 'ENABLED',
    adProduct: 'SPONSORED_PRODUCTS',
    startDate: '2026-08-01',
    endDate: null,
    metrics: { impressions: 100, clicks: 10, purchases: 3, spend: 12.5, sales: 0, ctr: 0.1, cpc: 1.25, roas: 0, acos },
});

vi.mock('@/dashboard/routes/hooks/use-selected-accountid', () => ({ useSelectedAccountId: () => 'ads-account-1' }));
vi.mock('@/dashboard/routes/hooks/use-selected-country-code', () => ({ useSelectedCountryCode: () => 'US' }));
vi.mock('@/dashboard/routes/components/entity-details-dialog', () => ({ EntityDetailsDialog: () => null }));
vi.mock('@/dashboard/routes/hooks/use-performance-table', () => ({
    usePerformanceTable: () => ({ data: { rows: [buildRow('No sales', null), buildRow('Free sales', 0), buildRow('Half', 0.5)], nextCursor: null }, isFetching: false, isLoading: false }),
}));

it('shows a dash for a blank ACOS and keeps a real 0%', () => {
    const markup = renderToStaticMarkup(createElement(Provider, { store: createStore() }, createElement(PerformanceTable)));
    const acosByCampaign = Object.fromEntries(
        [...markup.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)]
            .map(([, row = '']) => [...row.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map(([, cell = '']) => cell.replaceAll(/<[^>]+>/g, '')))
            .filter(cells => cells.length === 8)
            .map(cells => [cells[0], cells[5]])
    );

    expect(acosByCampaign).toEqual({ 'No sales': '-', 'Free sales': '0.0%', Half: '50.0%' });
});
