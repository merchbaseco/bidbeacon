import { and, desc, eq, gte, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { db } from '@/db/index';
import { advertiserAccount, reportDatasetMetadata } from '@/db/schema';
import { gateAccountWork } from '@/jobs/account-access-gate';
import { boss } from '@/jobs/boss';
import { getSearchTermReportWindow } from '@/lib/report-retention';
import { isReportSourceEnabled } from '@/lib/report-source-control';
import type { EntityType } from '@/types/reports';
import { emitEvent } from '@/utils/events';
import { withJobMetrics } from '@/utils/job-metrics';
import { getTimezoneForCountry } from '@/utils/timezones';
import { updateReportStatusJob } from './update-report-status';

const MAX_NEW_REPORT_JOBS_PER_ACCOUNT = 1;

export const dispatchDueReportsJob = boss
    .createJob('dispatch-due-reports')
    .schedule({
        cron: '* * * * *',
    })
    .work(async jobs => {
        await Promise.all(
            jobs.map(job =>
                withJobMetrics(
                    {
                        jobName: 'dispatch-due-reports',
                        bossJobId: job.id,
                        input: job.data,
                    },
                    async recorder => {
                        const accounts = await db
                            .select({
                                accountId: advertiserAccount.adsAccountId,
                                countryCode: advertiserAccount.countryCode,
                            })
                            .from(advertiserAccount)
                            .where(eq(advertiserAccount.enabled, true));

                        const accountsById = new Map<string, typeof accounts>();
                        for (const account of accounts) {
                            const accountCountries = accountsById.get(account.accountId) ?? [];
                            accountCountries.push(account);
                            accountsById.set(account.accountId, accountCountries);
                        }
                        const results = (
                            await Promise.all(
                                [...accountsById.values()].map(async accountCountries => {
                                    const firstAccount = accountCountries[0];
                                    if (!(firstAccount && (await gateAccountWork({ ...firstAccount, recorder })))) {
                                        return [];
                                    }

                                    const accountResults: Array<{ claimedCount: number }> = [];
                                    for (const account of accountCountries) {
                                        accountResults.push(await dispatchAccountDueReports(account.accountId, account.countryCode));
                                    }
                                    return accountResults;
                                })
                            )
                        ).flat();
                        recorder.addEvent({
                            message: null,
                            payload: {
                                accountCount: accounts.length,
                                claimedCount: results.reduce((total, result) => total + result.claimedCount, 0),
                            },
                        });
                    }
                )
            )
        );
    });

export const dispatchAccountDueReports = async (accountId: string, countryCode: string): Promise<{ claimedCount: number }> => {
    const target = await dispatchAccountDueTargetReports(accountId, countryCode);
    const searchTerm = await dispatchAccountDueSearchTermReports(accountId, countryCode, target.newReportBusy);
    return { claimedCount: target.claimedCount + searchTerm.claimedCount };
};

// Target reports: unchanged from before search terms existed. They always dispatch first.
const dispatchAccountDueTargetReports = async (accountId: string, countryCode: string): Promise<{ claimedCount: number; newReportBusy: boolean }> => {
    const now = new Date();
    const baseConditions = [
        eq(reportDatasetMetadata.accountId, accountId),
        eq(reportDatasetMetadata.countryCode, countryCode),
        eq(reportDatasetMetadata.entityType, 'target'),
        eq(reportDatasetMetadata.refreshing, false),
        lte(reportDatasetMetadata.nextRefreshAt, now),
    ];

    const activeReports = await db
        .select()
        .from(reportDatasetMetadata)
        .where(and(...baseConditions, isNotNull(reportDatasetMetadata.reportId)))
        .orderBy(desc(reportDatasetMetadata.periodStart));

    const [newReportInProgress] = await db
        .select({ uid: reportDatasetMetadata.uid })
        .from(reportDatasetMetadata)
        .where(and(eq(reportDatasetMetadata.accountId, accountId), eq(reportDatasetMetadata.entityType, 'target'), eq(reportDatasetMetadata.refreshing, true), isNull(reportDatasetMetadata.reportId)))
        .limit(1);

    const newReports = newReportInProgress
        ? []
        : await db
              .select()
              .from(reportDatasetMetadata)
              .where(and(...baseConditions, isNull(reportDatasetMetadata.reportId)))
              .orderBy(desc(reportDatasetMetadata.periodStart))
              .limit(MAX_NEW_REPORT_JOBS_PER_ACCOUNT);

    const claimed = await Promise.all([...activeReports, ...newReports].map(claimAndEnqueue));
    return { claimedCount: claimed.filter(Boolean).length, newReportBusy: Boolean(newReportInProgress) || newReports.length > 0 };
};

/**
 * Search-term reports have the lowest priority. In-flight reports are always polled. A new
 * search-term report is offered only when no target report is due, about to come due, or being
 * created for any enabled account in the region (the report-create governor is first-come, so
 * this is what keeps target creates first across accounts), when this account has no other
 * search-term report being created, when its source is switched on, and only for dates inside
 * Amazon's 65-day search-term window.
 */
const dispatchAccountDueSearchTermReports = async (accountId: string, countryCode: string, targetNewReportBusy: boolean): Promise<{ claimedCount: number }> => {
    const now = new Date();
    const baseConditions = [
        eq(reportDatasetMetadata.accountId, accountId),
        eq(reportDatasetMetadata.countryCode, countryCode),
        eq(reportDatasetMetadata.entityType, 'search_term'),
        eq(reportDatasetMetadata.refreshing, false),
        lte(reportDatasetMetadata.nextRefreshAt, now),
    ];

    const activeReports = await db
        .select()
        .from(reportDatasetMetadata)
        .where(and(...baseConditions, isNotNull(reportDatasetMetadata.reportId)))
        .orderBy(desc(reportDatasetMetadata.periodStart));

    const offerNewReport =
        !targetNewReportBusy && (await isReportSourceEnabled(accountId, 'search_term')) && !(await hasNewReportInProgress(accountId, 'search_term')) && !(await isAnyTargetCreateWaiting(now));

    const { earliestPeriodStart } = getSearchTermReportWindow(now, getTimezoneForCountry(countryCode));
    const newReports = offerNewReport
        ? await db
              .select()
              .from(reportDatasetMetadata)
              .where(and(...baseConditions, isNull(reportDatasetMetadata.reportId), gte(reportDatasetMetadata.periodStart, earliestPeriodStart)))
              .orderBy(desc(reportDatasetMetadata.periodStart))
              .limit(MAX_NEW_REPORT_JOBS_PER_ACCOUNT)
        : [];

    const claimed = await Promise.all([...activeReports, ...newReports].map(claimAndEnqueue));
    return { claimedCount: claimed.filter(Boolean).length };
};

const hasNewReportInProgress = async (accountId: string, entityType: EntityType): Promise<boolean> => {
    const [row] = await db
        .select({ uid: reportDatasetMetadata.uid })
        .from(reportDatasetMetadata)
        .where(
            and(eq(reportDatasetMetadata.accountId, accountId), eq(reportDatasetMetadata.entityType, entityType), eq(reportDatasetMetadata.refreshing, true), isNull(reportDatasetMetadata.reportId))
        )
        .limit(1);
    return Boolean(row);
};

// One report-create slot plus a minute of dispatcher granularity. A target row deferred by the
// governor to its next slot (or to the end of a 429 pause) counts as waiting from this far out.
const TARGET_CREATE_LOOKAHEAD_MS = 6 * 60 * 1000;

/** Whether any enabled account in the region has a target report create due, imminent, or claimed. */
const isAnyTargetCreateWaiting = async (now: Date): Promise<boolean> => {
    const [row] = await db
        .select({ uid: reportDatasetMetadata.uid })
        .from(reportDatasetMetadata)
        .innerJoin(
            advertiserAccount,
            and(eq(advertiserAccount.adsAccountId, reportDatasetMetadata.accountId), eq(advertiserAccount.countryCode, reportDatasetMetadata.countryCode), eq(advertiserAccount.enabled, true))
        )
        .where(
            and(
                eq(reportDatasetMetadata.entityType, 'target'),
                isNull(reportDatasetMetadata.reportId),
                or(eq(reportDatasetMetadata.refreshing, true), lte(reportDatasetMetadata.nextRefreshAt, new Date(now.getTime() + TARGET_CREATE_LOOKAHEAD_MS)))
            )
        )
        .limit(1);
    return Boolean(row);
};

const claimAndEnqueue = async (row: typeof reportDatasetMetadata.$inferSelect): Promise<boolean> => {
    const [claimedRow] = await db
        .update(reportDatasetMetadata)
        .set({ refreshing: true })
        .where(and(eq(reportDatasetMetadata.uid, row.uid), eq(reportDatasetMetadata.refreshing, false)))
        .returning();

    if (!claimedRow) {
        return false;
    }

    emitEvent({ type: 'report:refreshed', row: claimedRow });

    try {
        const jobId = await updateReportStatusJob.emit({
            accountId: claimedRow.accountId,
            countryCode: claimedRow.countryCode,
            timestamp: claimedRow.periodStart.toISOString(),
            aggregation: claimedRow.aggregation as 'hourly' | 'daily',
            entityType: claimedRow.entityType as EntityType,
            claimed: true,
        });

        if (!jobId) {
            throw new Error(`Failed to enqueue report metadata ${claimedRow.uid}`);
        }
        return true;
    } catch (error) {
        const [releasedRow] = await db.update(reportDatasetMetadata).set({ refreshing: false }).where(eq(reportDatasetMetadata.uid, claimedRow.uid)).returning();
        if (releasedRow) {
            emitEvent({ type: 'report:refreshed', row: releasedRow });
        }
        throw error;
    }
};
