// PGlite database-simulation suite. The `.integration-check.ts` suffix keeps this file in the
// heavy `test:integration` lane (`vitest.integration.config.ts`), not the fast `*.test.ts` lane.
import { PGlite } from '@electric-sql/pglite';
import { asc } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { describe, expect, it } from 'vitest';
import { finalHourlyReport, reportDatasetMetadata } from '@/db/schema';
import { applyProductionMigrations } from '@/operations/testing/create-test-database';
import { buildReportDatasetMetadata } from '@/operations/testing/fixtures';

const beforeTag = '0066_search_term_daily';
const backfillTag = '0067_final_hourly_report';

describe('final_hourly_report backfill', () => {
    it('records only processed, error-free hourly reports created at or after local T+7', async () => {
        const client = new PGlite('memory://');
        const db = drizzle(client);
        try {
            await applyProductionMigrations(client, { throughTag: beforeTag });
            await db.insert(reportDatasetMetadata).values([
                // Dec 13 PT: the day-7 report loaded Dec 20 08:34Z.
                hourly({ accountId: 'us', periodStart: new Date('2026-12-13T08:00:00.000Z'), lastReportCreatedAt: new Date('2026-12-20T08:34:00.000Z') }),
                // Dec 14 PT: only the day-3 report so far.
                hourly({ accountId: 'us', periodStart: new Date('2026-12-14T08:00:00.000Z'), lastReportCreatedAt: new Date('2026-12-17T08:22:08.218Z') }),
                // A day-7 report still in flight.
                hourly({ accountId: 'us', periodStart: new Date('2026-12-12T08:00:00.000Z'), lastReportCreatedAt: new Date('2026-12-19T08:30:00.000Z'), reportId: 'in-flight' }),
                // A day-7 report with rows that failed target lookup.
                hourly({ accountId: 'us', periodStart: new Date('2026-12-11T08:00:00.000Z'), lastReportCreatedAt: new Date('2026-12-18T08:30:00.000Z'), errorRecords: 2 }),
                // Dec 13 JST starts Dec 12 15:00Z; its day-7 report counts on the Tokyo calendar.
                hourly({ accountId: 'jp', countryCode: 'JP', periodStart: new Date('2026-12-12T15:00:00.000Z'), lastReportCreatedAt: new Date('2026-12-19T15:10:00.000Z') }),
                // The daily report for Dec 13 PT is not hourly evidence.
                buildReportDatasetMetadata({
                    accountId: 'us',
                    periodStart: new Date('2026-12-13T08:00:00.000Z'),
                    aggregation: 'daily',
                    lastReportCreatedAt: new Date('2026-12-21T08:00:00.000Z'),
                    reportId: null,
                }),
            ]);

            await applyProductionMigrations(client, { fromTag: beforeTag, throughTag: backfillTag });

            expect(
                await db
                    .select({ accountId: finalHourlyReport.accountId, bucketDate: finalHourlyReport.bucketDate, reportCreatedAt: finalHourlyReport.reportCreatedAt })
                    .from(finalHourlyReport)
                    .orderBy(asc(finalHourlyReport.accountId))
            ).toEqual([
                { accountId: 'jp', bucketDate: '2026-12-13', reportCreatedAt: new Date('2026-12-19T15:10:00.000Z') },
                { accountId: 'us', bucketDate: '2026-12-13', reportCreatedAt: new Date('2026-12-20T08:34:00.000Z') },
            ]);
        } finally {
            await client.close();
        }
    });
});

const hourly = (overrides: Partial<ReturnType<typeof buildReportDatasetMetadata>>) =>
    buildReportDatasetMetadata({ aggregation: 'hourly', reportId: null, lastProcessedReportId: 'processed', ...overrides });
