import { api } from '@/dashboard/lib/trpc';

export const useSearchTermSource = (accountId: string) => {
    const apiUtils = api.useUtils();
    const input = { accountId, entityType: 'search_term' } as const;
    const { data, isLoading } = api.reportSources.status.useQuery(input);
    const mutation = api.reportSources.setEnabled.useMutation({
        onSuccess: result => {
            apiUtils.reportSources.status.setData(input, result);
        },
    });

    return {
        enabled: data?.enabled ?? false,
        isLoading,
        isSaving: mutation.isPending,
        setEnabled: (enabled: boolean) => mutation.mutate({ ...input, enabled }),
    };
};
