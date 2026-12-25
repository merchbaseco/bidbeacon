import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/dashboard/lib/trpc';
import { useSelectedCountryCode } from './use-selected-country-code';
import { useWebSocketEvents } from './use-websocket-events';

export const useRefreshReportsTable = (accountId: string | null) => {
    const countryCode = useSelectedCountryCode();
    const [isWaitingForCompletion, setIsWaitingForCompletion] = useState(false);
    const mutation = api.reports.triggerUpdate.useMutation({
        onSuccess: () => {
            setIsWaitingForCompletion(true);
        },
        onError: error => {
            setIsWaitingForCompletion(false);
            toast.error('Failed to queue refresh', {
                description: error.message || 'An error occurred while queuing the refresh job.',
            });
        },
    });

    useWebSocketEvents('reports:refreshed', event => {
        if (event.accountId === accountId) {
            setIsWaitingForCompletion(false);
        }
    });

    return {
        refresh: () => {
            if (!accountId) {
                return;
            }
            mutation.mutate({ accountId, countryCode });
        },
        pending: mutation.isPending || isWaitingForCompletion,
    };
};
