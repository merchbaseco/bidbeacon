import { keepPreviousData } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { api, type RouterOutputs } from '@/dashboard/lib/trpc';
import { aggregationAtom, limitAtom, offsetAtom, sourceAtom, statusFilterAtom } from '@/dashboard/routes/components/reports-table/atoms';
import { roundUpToNearestMinute } from '@/dashboard/routes/utils';
import { useSelectedAccountId } from './use-selected-accountid';
import { useSelectedCountryCode } from './use-selected-country-code';

export type ReportSummary = RouterOutputs['reports']['summary']['data'][number];
export type ReportDatasetMetadata = RouterOutputs['reports']['get'];

export const useReports = () => {
    const [searchParams] = useSearchParams();
    const accountId = useSelectedAccountId();
    const countryCode = useSelectedCountryCode();
    const source = useAtomValue(sourceAtom);
    // Search-term reports exist only at daily grain.
    const selectedAggregation = useAtomValue(aggregationAtom);
    const aggregation = source === 'search_term' ? 'daily' : selectedAggregation;
    const statusFilter = useAtomValue(statusFilterAtom);
    const limit = useAtomValue(limitAtom);
    const offset = useAtomValue(offsetAtom);
    const days = Number(searchParams.get('days')) || 360;
    const apiUtils = api.useUtils();

    const dateRange = useMemo(() => {
        // Round dates up to nearest minute to ensure stable query keys across components
        // This prevents multiple components from creating separate queries due to
        // millisecond-level timestamp differences
        const now = new Date();
        const roundedNow = roundUpToNearestMinute(now);
        const from = new Date(roundedNow.getTime() - days * 24 * 60 * 60 * 1000);
        return { from: from.toISOString(), to: roundedNow.toISOString() };
    }, [days]);

    const { data, isLoading, isFetching, ...rest } = api.reports.summary.useQuery(
        {
            accountId: accountId ?? '',
            countryCode,
            aggregation,
            entityType: source,
            statusFilter,
            from: dateRange.from,
            to: dateRange.to,
            limit,
            offset,
        },
        {
            enabled: !!accountId && !!countryCode,
            staleTime: Number.POSITIVE_INFINITY, // Never refetch due to staleness - rely on WebSocket events for invalidation
            placeholderData: keepPreviousData, // Keep previous page visible while fetching new page
        }
    );

    // Populate reports.get cache with data from summary so individual queries don't fire
    // This data is fresh since it comes from the summary query
    // Both queries use staleTime: Infinity, so they won't refetch until invalidated via WebSocket events
    useEffect(() => {
        if (data?.data) {
            for (const report of data.data) {
                apiUtils.reports.get.setData({ uid: report.uid }, report);
            }
        }
    }, [data?.data, apiUtils]);

    return {
        data: data?.data ?? [],
        total: data?.total ?? 0,
        isLoading,
        isFetching,
        ...rest,
    };
};
