import { HugeiconsIcon } from '@hugeicons/react';
import { Moon02Icon, MoreVerticalIcon, Sun03Icon } from '@hugeicons-pro/core-solid-rounded';
import { DatabaseSync01Icon, Key01Icon } from '@hugeicons-pro/core-stroke-rounded';
import { useAtomValue, useSetAtom } from 'jotai';
import { toast } from 'sonner';
import { api } from '@/dashboard/lib/trpc';
import { cn } from '@/dashboard/lib/utils';
import { syncAccountsInProgressAtom } from '@/dashboard/routes/atoms';
import { useTheme } from '@/dashboard/routes/hooks/use-theme';
import { buttonVariants } from './ui/button';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from './ui/menu';

export const MoreMenu = () => {
    const utils = api.useUtils();
    const isSyncing = useAtomValue(syncAccountsInProgressAtom);
    const setIsSyncing = useSetAtom(syncAccountsInProgressAtom);
    const { theme, toggleTheme } = useTheme();

    const syncMutation = api.accounts.sync.useMutation({
        onSuccess: () => {
            // Close loading toast and show success toast
            toast.success('Accounts synced', {
                description: 'Advertising accounts table has been updated',
                duration: 5000, // Auto-dismiss after 5 seconds
            });

            // Invalidate advertising accounts query to refresh the UI
            // Note: API metrics chart will refresh automatically via the api-metrics:updated event
            utils.accounts.list.invalidate();
        },
        onError: err => {
            toast.error('Sync failed', {
                description: err.message || 'Failed to sync advertiser accounts',
            });
        },
    });

    const handleSyncAccounts = async () => {
        setIsSyncing(true);

        // Show loading toast
        const toastId = toast.loading('Syncing accounts', {
            description: 'Fetching advertiser accounts from Amazon Ads API...',
        });

        try {
            await syncMutation.mutateAsync(undefined);
        } finally {
            toast.dismiss(toastId);
            setIsSyncing(false);
        }
    };

    return (
        <Menu>
            <MenuTrigger className={cn(buttonVariants({ variant: 'secondary', size: 'icon' }))} disabled={isSyncing}>
                <HugeiconsIcon icon={MoreVerticalIcon} size={24} />
            </MenuTrigger>
            <MenuPopup>
                <MenuItem onClick={() => window.open('https://merchbase.co/account/api-keys', '_blank', 'noopener,noreferrer')}>
                    <HugeiconsIcon icon={Key01Icon} size={20} />
                    Manage API keys
                </MenuItem>
                <MenuItem disabled={isSyncing} onClick={handleSyncAccounts}>
                    <HugeiconsIcon icon={DatabaseSync01Icon} size={20} />
                    {isSyncing ? 'Syncing...' : 'Sync accounts'}
                </MenuItem>
                <MenuItem onClick={toggleTheme}>
                    <HugeiconsIcon icon={theme === 'dark' ? Sun03Icon : Moon02Icon} size={20} />
                    {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                </MenuItem>
            </MenuPopup>
        </Menu>
    );
};
