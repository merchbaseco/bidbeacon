import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowReloadHorizontalIcon } from '@hugeicons-pro/core-solid-rounded';
import { Button } from '@/dashboard/components/ui/button';
import { ButtonGroup } from '@/dashboard/components/ui/button-group';
import { Spinner } from '@/dashboard/components/ui/spinner';
import { useRefreshReportsTable } from '@/dashboard/routes/hooks/use-refresh-reports-table';
import { useReports } from '@/dashboard/routes/hooks/use-reports';
import { useSelectedAccountId } from '@/dashboard/routes/hooks/use-selected-accountid';

export const RefreshButton = () => {
    const accountId = useSelectedAccountId();
    const { isLoading } = useReports();
    const { refresh, pending } = useRefreshReportsTable(accountId);
    const isRefreshing = pending || isLoading;

    return (
        <ButtonGroup className="ml-auto">
            <Button className="inline-flex items-center gap-2" disabled={isRefreshing} onClick={refresh} variant="ghost">
                {isRefreshing ? <Spinner className="size-4" /> : <HugeiconsIcon color="currentColor" icon={ArrowReloadHorizontalIcon} size={16} />}
            </Button>
        </ButtonGroup>
    );
};
