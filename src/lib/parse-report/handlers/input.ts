import type { ReportConfig } from '@/types/reports';
import type { HeldHour } from '../utils/interim-hour-guard';

export type ParseReportInput = {
    reportUid: string;
    accountId: string;
    periodStart: Date;
    /** When the report being parsed was requested from Amazon (`lastReportCreatedAt`). */
    reportCreatedAt: Date | null;
    reportConfig: ReportConfig;
    countryCode: string;
    reportUrl: string;
};

export type ParseReportOutput = {
    successCount: number;
    changedCount: number;
    /** Daily target rows removed because the report no longer contains them. */
    removedCount?: number;
    errorCount: number;
    rowsProcessed: number;
    errorSamples: string[];
    /** Hourly report hours left as stored because an interim report would have lowered them. */
    heldHours?: HeldHour[];
};
