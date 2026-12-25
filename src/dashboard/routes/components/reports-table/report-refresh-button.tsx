import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowReloadHorizontalIcon } from '@hugeicons-pro/core-solid-rounded';
import { Button } from '@/dashboard/components/ui/button';
import { api } from '@/dashboard/lib/trpc';
import type { ReportDatasetMetadata } from '@/dashboard/routes/hooks/use-reports';
import type { EntityType } from '@/types/reports';

interface ReportRefreshButtonProps {
    row: ReportDatasetMetadata;
    accountId: string | null;
}

export const ReportRefreshButton = ({ row, accountId }: ReportRefreshButtonProps) => {
    const apiUtils = api.useUtils();
    const mutation = api.reports.refresh.useMutation({});

    const handleClick = () => {
        if (!(accountId && row.countryCode)) {
            return;
        }
        mutation.mutate({
            accountId,
            countryCode: row.countryCode,
            timestamp: row.periodStart,
            aggregation: row.aggregation as 'hourly' | 'daily',
            entityType: row.entityType as EntityType,
        });
        apiUtils.reports.get.setData({ uid: row.uid }, prev => {
            if (!prev) {
                return prev;
            }
            return {
                ...prev,
                refreshing: true,
            };
        });
    };

    return (
        <Button disabled={row.refreshing} onClick={handleClick} size="icon" variant="secondary">
            <HugeiconsIcon icon={ArrowReloadHorizontalIcon} size={20} />
        </Button>
    );
};
