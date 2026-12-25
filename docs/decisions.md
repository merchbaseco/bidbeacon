# Decisions that look odd

Deliberate choices the code can't explain. Change them on purpose, not by accident.

## Accounts and access

- **Public operations take our own Advertiser Account UUID, never Amazon's id.** One Amazon ads account id covers several countries, so it cannot say which currency or profile is meant.
- **There is no fallback to the account selected in the dashboard.** `list_advertiser_accounts` is the only operation without an account.
- **The worker asks for access before it stores a message.** Denied, unknown and failed messages stay queued.

## Search and Performance

- **Search returns pages of resources; Performance returns one complete time series.** Time buckets inside Search made a chart depend on reading every page, so they were removed on purpose (v3.0.0).
- **The chosen Search resource sets the row grain.** Fields may come from its parents, never its children, because children would multiply the metrics.
- **One Target-level daily table feeds every resource.** A second product report would store the same numbers and create two answers. Search terms are the exception, because they can't be derived: they live in `search_term_daily`, per ad and per country.
- **Coverage comes from report records, not from rows.** A quiet day has no rows, so missing rows prove nothing.
- **Search uses cursors, not offsets,** and defaults to 20 rows to suit an agent's context.
- **Product titles are display-only.** They are fetched from RankWrangler after paging, so they can't filter or sort. We store none.
- **Ratios are blank when the denominator is zero.** Zero sales with spend is not 0% ACOS.

## Writing to Amazon

- **Launching a campaign creates it paused and enables it last.** Amazon has no transactions. If a step fails, everything made so far stays under a paused campaign and the error lists it. We don't clean up automatically, because cleanup can fail too, and we never re-run the whole launch.
- **One update operation per resource, with absolute values.** No pause, archive or "raise the bid by 10%" operations.
- **Creating campaign-level negatives is not offered.** Existing ones can be read and archived.
- **Calls wait for Amazon,** including retries and queueing. Nothing answers early.

## Performance numbers

- **The freshest source owns a recent day.** Stream and hourly reports refill `performance_daily` for today and the two most recent closed dates until a newer daily report lands. Readers never choose between tables.
- **Reports are shown as best effort.** We don't label days as settled or estimated (Zach, 2026-12-20).
- **Search-term reports yield to target reports,** because all accounts in a region share one report-creation slot.

## Change history

- **Amazon's change history adds to our records and never replaces them.** Until 2026-12 it replaced each finished day, because Amazon was seen as the authority and our own rows as provisional. But its answers can be empty or partial, and it never says who made a change.
- **One change gets one record.** Amazon's event is a change we already have when the resource, field and new value match, the times are at most five minutes apart, and no other value was recorded in between. Each record matches one event, the closest. We keep our own record, then the Stream's, then Amazon's, and remove a duplicate only when Amazon's event confirms it. In doubt both stay: a duplicate does less harm than a lost change.

## Database

- **Never point a foreign key at `advertiser_account.ads_account_id`.** It is not unique.
- **Drizzle applies a migration only if its journal time is newer than the last one applied.** An older one is skipped without an error. This left a table without its primary key in production (2026-10-11). It does not compare file hashes. After a rebase, regenerate the migration.
- **Don't drop an index because its scan count is low.** Check representative queries first; `pg_stat_statements` is on for this.
- **Deleting a migration file** also means removing its journal entry and snapshot.

## Building and running

- **CI runs only the fast checks.** Integration tests and builds run locally with `bun run check` before a push.
- **`/api/live` and `/api/health` differ on purpose.** The server and Caddy probe `live`, which only checks the database. `health` also reports stale jobs. The worker and Caddy wait for a healthy server, so probing `health` would let one late job block a deploy.
- **Amazon Ads skill recipes are optional.** The MCP tools must be usable without them.
