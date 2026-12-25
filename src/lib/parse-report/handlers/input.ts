import type { HeldHour } from '@/lib/parse-report/utils/interim-hour-guard';
import type { ReportConfig } from '@/types/reports';

export type ParseReportInput = {
    reportUid: string;
    accountId: string;
    periodStart: Date;
    reportCreatedAt: Date | null;
    reportConfig: ReportConfig;
    countryCode: string;
    reportUrl: string;
};

export type ParseReportOutput = {
    successCount: number;
    changedCount: number;
    removedCount?: number;
    errorCount: number;
    rowsProcessed: number;
    errorSamples: string[];
    heldHours?: HeldHour[];
};
