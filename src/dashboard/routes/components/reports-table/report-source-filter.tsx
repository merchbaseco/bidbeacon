import { useAtom, useSetAtom } from 'jotai';
import { ToggleGroup, ToggleGroupItem } from '@/dashboard/components/ui/toggle-group';
import { offsetAtom, sourceAtom } from './atoms';

export const ReportSourceFilter = () => {
    const [source, setSource] = useAtom(sourceAtom);
    const setOffset = useSetAtom(offsetAtom);

    const handleValueChange = (value: unknown[]) => {
        const next = value[0];
        // A segmented control always keeps one choice; ignore attempts to deselect.
        if (next !== 'target' && next !== 'search_term') {
            return;
        }
        setSource(next);
        setOffset(0);
    };

    return (
        <ToggleGroup aria-label="Report source" className="ink-raised ink-segmented" onValueChange={handleValueChange} size="sm" value={[source]}>
            <ToggleGroupItem value="target">Targets</ToggleGroupItem>
            <ToggleGroupItem value="search_term">Search terms</ToggleGroupItem>
        </ToggleGroup>
    );
};
