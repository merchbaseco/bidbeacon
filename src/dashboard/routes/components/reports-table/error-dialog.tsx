import { useState } from 'react';
import { Button } from '@/dashboard/components/ui/button';
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from '@/dashboard/components/ui/dialog';
import type { ReportDatasetMetadata } from '@/dashboard/routes/hooks/use-reports';

export const ErrorDialog = ({ row, children }: { row: ReportDatasetMetadata; children: React.ReactNode }) => {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleCopy = async () => {
        if (row.error) {
            await navigator.clipboard.writeText(row.error);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    return (
        <Dialog onOpenChange={setOpen} open={open}>
            <DialogTrigger disabled={!row.error}>{children}</DialogTrigger>
            <DialogPopup className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Error Details</DialogTitle>
                    <DialogDescription>Error message for this report dataset</DialogDescription>
                </DialogHeader>
                <DialogPanel>
                    <div className="rounded-lg border bg-muted/50 p-4">
                        <pre className="overflow-auto whitespace-pre-wrap break-words text-sm">
                            <code>{row.error}</code>
                        </pre>
                    </div>
                </DialogPanel>
                <DialogFooter>
                    <Button onClick={handleCopy} variant="outline">
                        {copied ? 'Copied!' : 'Copy Error'}
                    </Button>
                    <DialogClose>
                        <Button>Close</Button>
                    </DialogClose>
                </DialogFooter>
            </DialogPopup>
        </Dialog>
    );
};
