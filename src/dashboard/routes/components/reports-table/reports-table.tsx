import { useAtom, useAtomValue } from 'jotai';
import { useMemo } from 'react';
import { cn } from '@/dashboard/lib/utils.js';
import { Frame, FrameFooter } from '../../../components/ui/frame.js';
import { Spinner } from '../../../components/ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../../components/ui/table.js';
import { useReports } from '../../hooks/use-reports.js';
import { limitAtom, offsetAtom, sourceAtom } from './atoms.js';
import { EntityAggregationFilter } from './entity-aggregation-filter.js';
import { RefreshButton } from './refresh-button.js';
import { ReportRow } from './report-row.js';
import { ReportSourceFilter } from './report-source-filter.js';
import { SearchTermSourceSwitch } from './search-term-source-switch.js';
import { StatusFilter } from './status-filter.js';
import { TablePagination } from './table-pagination.js';
import { TableResultsRange } from './table-results-range.js';

export const ReportsTable = ({ className }: { className?: string }) => {
    const limit = useAtomValue(limitAtom);
    const source = useAtomValue(sourceAtom);
    const [offset, setOffset] = useAtom(offsetAtom);
    const { data: rows = [], total, isLoading, isFetching } = useReports();

    // Calculate current page from offset/limit for pagination components
    const currentPage = useMemo(() => Math.floor(offset / limit) + 1, [offset, limit]);
    const totalPages = useMemo(() => Math.ceil(total / limit), [total, limit]);

    const handlePageChange = (page: number) => {
        setOffset((page - 1) * limit);
    };

    return (
        <div className={cn('w-full', className)}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
                <ReportSourceFilter />
                {source === 'target' && <EntityAggregationFilter />}
                <StatusFilter />
                <RefreshButton />
                {source === 'search_term' && <SearchTermSourceSwitch />}
            </div>
            <Frame className="w-full">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[280px]">Dataset</TableHead>
                            <TableHead className="w-[150px]">Status</TableHead>
                            <TableHead className="w-[150px]">Next refresh</TableHead>
                            <TableHead className="w-[100px]">Records</TableHead>
                            <TableHead className="w-[100px]">Errors</TableHead>
                            <TableHead className="w-[200px]">Report ID</TableHead>
                            <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody className={cn(isFetching && !isLoading && 'opacity-50 transition-opacity')}>
                        {isLoading ? (
                            <TableRow>
                                <TableCell className="py-12" colSpan={7}>
                                    <div className="flex items-center justify-center">
                                        <Spinner className="size-5 text-muted-foreground" />
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : rows.length === 0 ? (
                            <TableRow>
                                <TableCell className="py-12" colSpan={7}>
                                    <p className="text-center text-muted-foreground text-sm">No datasets found for this time window</p>
                                </TableCell>
                            </TableRow>
                        ) : (
                            rows.map(summary => <ReportRow key={summary.uid} summary={summary} />)
                        )}
                    </TableBody>
                </Table>
                {total > 0 && (
                    <FrameFooter className="p-2">
                        <div className="flex items-center justify-between gap-2">
                            <TableResultsRange currentPage={currentPage} onPageChange={handlePageChange} pageSize={limit} totalPages={totalPages} totalResults={total} />
                            {totalPages > 1 && <TablePagination currentPage={currentPage} onPageChange={handlePageChange} totalPages={totalPages} />}
                        </div>
                    </FrameFooter>
                )}
            </Frame>
        </div>
    );
};
