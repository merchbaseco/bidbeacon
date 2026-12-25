import { Switch } from '@/dashboard/components/ui/switch';
import { useSearchTermSource } from '@/dashboard/routes/hooks/use-search-term-source';
import { useSelectedAccountId } from '@/dashboard/routes/hooks/use-selected-accountid';

/**
 * Off switch for the selected account's search-term reports. Off stops new search-term
 * reports and planning; reports already in flight finish, and target reports are never affected.
 */
export const SearchTermSourceSwitch = () => {
    const accountId = useSelectedAccountId();
    if (!accountId) {
        return null;
    }
    return <AccountSearchTermSourceSwitch accountId={accountId} />;
};

const AccountSearchTermSourceSwitch = ({ accountId }: { accountId: string }) => {
    const { enabled, isLoading, isSaving, setEnabled } = useSearchTermSource(accountId);

    return (
        <div className="ml-auto flex items-center gap-2">
            <div className="font-medium text-muted-foreground text-sm">Search-term reports</div>
            <Switch aria-label="Search-term reports" checked={enabled} disabled={isLoading || isSaving} onCheckedChange={() => setEnabled(!enabled)} />
        </div>
    );
};
