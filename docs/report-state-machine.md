# Report State Machine

## Overview

The report state machine manages the lifecycle of Amazon Ads reports, from creation through processing. It ensures reports are created at appropriate intervals, polled for completion, and processed efficiently.

## Key Database Columns

The `reportDatasetMetadata` table tracks the state of each report dataset:

- **`reportId`**: The current Amazon Ads report ID (null after processing)
- **`lastProcessedReportId`**: The most recently processed report ID (for debugging)
- **`status`**: Current status (`missing`, `fetching`, `parsing`, `completed`, `error`)
- **`refreshing`**: Whether a refresh is currently in progress (prevents concurrent processing)
- **`nextRefreshAt`**: When this record should be checked next (drives polling)
- **`lastReportCreatedAt`**: When the last report was created (used for eligibility calculations)
- **`periodStart`**: The UTC instant for the account-local report date's midnight
- **`aggregation`**: Report type (`hourly` or `daily`)
- **`entityType`**: Canonical report source: `target` (feeds the performance archive) or `search_term` (daily only, feeds `search_term_daily`; see ADR 0015)

## Scheduled Job and Polling

The scheduler uses two intentionally separate jobs:

1. **`update-report-datasets` every 5 minutes** creates and cleans up metadata rows within each report retention window (via `update-report-dataset-for-account`). Target rows cover 15 months (daily) and 14 dates (hourly). Search-term rows are created for Amazon's 65-day search-term window and kept 13 months as coverage evidence; a backfill is simply those rows starting at `missing`. A search-term report is never created or retried for a date outside the 65-day window: the planner clears `nextRefreshAt` on such rows and marks a date that never produced a report `expired`.
2. **`dispatch-due-reports` every minute** only queries `nextRefreshAt <= now AND refreshing = false`, atomically claims rows, and enqueues `update-report-status`. In-flight reports go first; new reports are newest-first and limited to one in progress per account so report creation cannot build a queue behind Amazon's endpoint-wide cooldown.

   Target dispatch runs first and is unchanged by search terms. A separate, lower search-term branch then polls in-flight search-term reports and offers at most one new search-term report per account, only for a date inside the 65-day window, only when the account's `search_term` source is switched on, and only when no enabled account in the region has a target create due, due within the next six minutes, or claimed and waiting.

This polling mechanism ensures:
- Due work begins within about one minute; pending Amazon reports are checked every ~5 minutes until they complete
- Completed reports wait until the next eligibility offset before creating a new report
- Only records that are actually due get processed (efficient)

## State Machine Logic

The `getNextAction` function determines what action to take:

1. **If `reportId` exists**: Fetch status from Amazon Ads API
   - If `COMPLETED` → return `'process'`
   - If Amazon marks it failed or cancelled → return `'fail'`, clear the dead report ID, and advance to the next reconciliation milestone
   - If still pending → return `'none'` (wait)
2. **If no `reportId`**: Check eligibility
   - If eligible → return `'create'`
   - If not eligible → return `'none'`

## Actions and Transitions

### `'create'` Action

- Creates a new report via Amazon Ads API
- Sets `reportId`, `status = 'fetching'`, `lastReportCreatedAt`
- Sets `nextRefreshAt = now + 5 minutes` (poll for completion)
- If the regional report governor is pacing or cooling down, releases the job immediately and sets `nextRefreshAt` to the gate deadline. The dataset returns to `completed` when it has prior processed data or `missing` otherwise; an expected governor deferral is not a dataset error.

### `'process'` Action

- Sets `status = 'parsing'`
- Downloads and parses the report data. A daily report replaces its account-local date in one transaction (see `performance-data.md`, Source Precedence)
- Sets `status = 'completed'`
- Clears `reportId`, sets `lastProcessedReportId` to the old `reportId`
- Recalculates `nextRefreshAt` to the next eligibility offset
- For target reports, enqueues `summarize-daily-target-stream-for-account`, which re-applies daily/hourly source precedence for today and the two most recent closed dates. Search-term reports skip this step; they never touch the target archive

### `'none'` Action

- If report is pending (reportId exists but not completed): Sets `nextRefreshAt = now + 5 minutes` (poll again soon)
- If not eligible: Sets `nextRefreshAt` to the next eligibility offset

## Refresh Milestones

Reports are eligible for refresh at specific time offsets after the dataset timestamp:

- **Daily reports (target and search term)**: local-calendar T+1, T+3, T+15, T+43 days, aligned to Amazon's revision windows. T+1 gives first numbers; Amazon finishes validating clicks within 3 days; the 14-day attribution window (7 days for sellers) has closed by T+15; and Amazon restates each conversion 1, 7 and 28 days after it happens, so the last restatement for a date lands by T+43. Temporary: the one sample date `2026-11-10` also refreshes at T+60, so its T+60 parse (the event's changed-row count) shows whether anything moves after T+43. Remove `DAILY_VERIFICATION_SAMPLE_DATE` once that is confirmed.
- **Hourly-grain reports**: every 3 hours during the first day after the local date closes, then local-calendar T+3 days, T+7 days, and T+13 days 21 hours

All milestones are constructed in the account timezone and stored as UTC instants. They therefore remain on the intended local clock across daylight-saving transitions.

A report is eligible if:
1. The age (NOW - timestamp) has reached or exceeded one of the eligible offsets
2. No report was already created at that offset (based on `lastReportCreatedAt`)

## Flow Diagram

```mermaid
flowchart TD
    subgraph maintenanceJob [update-report-datasets - every 5min]
        CreateRows[Create new metadata rows per account]
    end
    subgraph dispatchJob [dispatch-due-reports - every 1min]
        QueryDue["Query: nextRefreshAt <= now AND refreshing = false"]
        Claim[Atomically claim due rows]
        EnqueueStatus[Enqueue update-report-status jobs]
        QueryDue --> Claim --> EnqueueStatus
    end
    
    subgraph stateMachine [update-report-status job]
        CheckReportId{reportId exists?}
        FetchAmazon[Fetch status from Amazon]
        CheckCompleted{COMPLETED?}
        Process[Parse report]
        ClearId["Clear reportId, set lastProcessedReportId, nextRefreshAt = next offset"]
        StillPending["nextRefreshAt = now + 5min"]
        CheckEligible{Eligible?}
        CreateReport["Create report, nextRefreshAt = now + 5min"]
        NotEligible["nextRefreshAt = next offset"]
        
        CheckReportId -->|Yes| FetchAmazon
        CheckReportId -->|No| CheckEligible
        FetchAmazon --> CheckCompleted
        CheckCompleted -->|Yes| Process --> ClearId
        CheckCompleted -->|No| StillPending
        CheckEligible -->|Yes| CreateReport
        CheckEligible -->|No| NotEligible
    end
```

## Key Design Decisions

1. **`reportId` is cleared after processing**: Prevents reprocessing the same report. The state machine checks eligibility for a new report instead.

2. **`nextRefreshAt` drives polling**: Instead of polling all records, we only check records where `nextRefreshAt <= now`. This is efficient and scales well.

3. **Short polling interval for pending reports**: When a report is created or still pending, `nextRefreshAt` is set to 5 minutes in the future. This ensures users see data quickly without excessive API calls.

4. **Atomic work claims**: The dispatcher changes `refreshing` from false to true before enqueueing. Manual refresh jobs claim inside `update-report-status`. Duplicate jobs therefore cannot issue duplicate Amazon API calls for the same dataset row.

5. **Eligibility based on creation time**: The `lastReportCreatedAt` timestamp determines eligibility, not when the report was processed. This ensures we don't miss eligibility windows even if processing takes a long time. It is also the report's data as-of time for daily/hourly source precedence.

6. **Bounded parse diagnostics**: Report processing records counts and up to five distinct error messages with the job event. Raw failed report rows are not retained.

7. **Regional report creation gate**: Accounts in one Amazon API region share a single report-creation gate. A 429 pauses creation for that region, but status polling, downloads, Marketing Stream processing, summaries, and other Amazon API operations continue.

8. **Search terms yield to targets**: The report-create gate is first-come at slot time, so the dispatcher enforces target-first across accounts: no new search-term create is offered while any enabled account in the region has a target create due, due within the next slot, or claimed. A search-term create already holding a slot is not preempted, so a target create waits at most one slot. Search terms also use the lowest gate priority (9; target reports use 0, 4, or 8 by age) for same-instant ties. Each account has a search-term off switch (`report_source_control`, the switch on the dashboard Reports table's Search terms view, authorized by account access). Off stops new search-term planning and report creation on every path, including manual refresh and `reports.create`; in-flight reports still finish. Target reports never consult the switch.
