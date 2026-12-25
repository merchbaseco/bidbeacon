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
    const selectedAggregation = useAtomValue(aggregationAtom);
    const aggregation = source === 'search_term' ? 'daily' : selectedAggregation;
    const statusFilter = useAtomValue(statusFilterAtom);
    const limit = useAtomValue(limitAtom);
    const offset = useAtomValue(offsetAtom);
    const days = Number(searchParams.get('days')) || 360;
    const apiUtils = api.useUtils();

    const dateRange = useMemo(() => {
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
            staleTime: Number.POSITIVE_INFINITY,
            placeholderData: keepPreviousData,
        }
    );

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
