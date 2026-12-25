import { api } from '@/dashboard/lib/trpc';
import { useWebSocketEvents } from './use-websocket-events';

interface UseReportOptions {
    uid: string | null | undefined;
}

export const useReport = ({ uid }: UseReportOptions) => {
    const apiUtils = api.useUtils();
    const {
        data: report,
        isLoading,
        ...rest
    } = api.reports.get.useQuery(
        { uid: uid ?? '' },
        {
            enabled: !!uid,
            staleTime: Number.POSITIVE_INFINITY, // Never refetch due to staleness - rely on WebSocket events for invalidation
        }
    );

    // Update this specific report's cache directly when it's refreshed
    // Using setData instead of invalidate to avoid re-fetching - the event contains the full row data
    // Note: dates are ISO strings (no superjson transformer on tRPC client)
    useWebSocketEvents('report:refreshed', event => {
        if (uid && event.row.uid === uid) {
            const serializedRow = {
                ...event.row,
                periodStart: event.row.periodStart.toISOString(),
                nextRefreshAt: event.row.nextRefreshAt ? event.row.nextRefreshAt.toISOString() : null,
                lastReportCreatedAt: event.row.lastReportCreatedAt ? event.row.lastReportCreatedAt.toISOString() : null,
            };
            apiUtils.reports.get.setData({ uid }, prev => (prev ? { ...prev, ...serializedRow } : undefined));
        }
    });

    return {
        report,
        isLoading,
        ...rest,
    };
};
