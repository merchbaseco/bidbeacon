import { api } from '@/dashboard/lib/trpc';

export const useAdvertisingAccounts = () => {
    const utils = api.useUtils();

    const { data, isLoading, error, ...rest } = api.accounts.list.useQuery();

    const { mutate: toggle } = api.accounts.toggle.useMutation({
        onSettled: () => {
            utils.accounts.list.invalidate();
        },
    });

    return {
        data,
        isLoading,
        error,
        toggle,
        ...rest,
    };
};
