# Outside systems: what we learned the hard way

Read this before changing anything that talks to Amazon Ads, Marketing Stream, AWS, RankWrangler, Cloudflare or 1Password. Check the facts you rely on against the vendor's live docs, fix or delete what is wrong, and add what you learn with a date.

Dates say when we learned something. "Measured" means we saw it in production data. "Unverified" means nobody has proved it here.

Amazon's docs pages need JavaScript. The same pages are plain markdown at `https://d3a0d0y2hgofx6.cloudfront.net/en-us/<path>.md`, for example `reference/concepts/limits`.

## Dates to act on

| When | What |
| --- | --- |
| 365 days after consent | A refresh token issued on or after 2026-07-30 expires, and using it does not extend it (Amazon release note, 2026-05-26). We run on one token, `BIDBEACON_ADS_API_REFRESH_TOKEN`. **Its issue date is not recorded: write it here once known** |
| 2027-06-30 | Marketing Stream v1 shuts off. The worker depends on it. v2 writes Parquet files to S3 with totals instead of deltas, and drops budget-usage and entity-change messages |
| 2027-07 | `POST /adsAccounts/list` shuts off. Replacement: `POST /adsApi/v1/query/advertiserAccounts` |
| 2027-01-09 | Our own check: the 2026-11-10 sample refreshes at T+60. If nothing moved, delete `DAILY_VERIFICATION_SAMPLE_DATE` |

## Amazon Ads: which id is which

| Id | Used for |
| --- | --- |
| Ads account id | Reports. **Not unique:** one id covers several countries, each with its own profile and currency |
| Profile id | Header on create, update, archive and history calls |
| Entity id | Marketing Stream's `advertiser_id`, for non-seller accounts. Can be the same in several marketplaces (unverified), and our Stream rollup filters on it alone: add `marketplace_id` before enabling a second country |

- `performance_hourly`, `performance_daily` and the unique index on `report_dataset_metadata` have no country column. If two countries of one account are ever enabled together, their numbers mix and one gets no reports. Only one US account had data on 2026-12-24.
- Reports, exports and the account list always call the North America host.
- `alternateIds` lists the profile id and the entity id in separate entries, per country (2025-12-13).

## Amazon Ads: reports

- **An early hourly report can be missing clicks and spend for the day's last hours.** Measured 2026-12-17: one day's spend dropped by over a third until a later report restored it. The hours are not always zero, so compare clicks and spend per hour. `interim-hour-guard.ts` does this for reports made before T+3.
- **T+3 is not final.** Dec 13 21:00-24:00 Pacific was still nearly empty at T+3 and had not recovered by 2026-12-24. The guard trusts a report from T+3 on and copies it exactly, so a short one still replaces better Stream numbers.
- Amazon disagrees with itself about when clicks settle: 72 hours in one page, "wait five days" in another. Conversions are restated 1, 7 and 28 days after they happen.
- A T+1 daily report is low: 91 clicks against 97 in the console (measured, 2026-11-08).
- Hourly and daily reports come from different pipelines and never add up exactly.
- **Retention:** hourly reports reach back 14 account-local dates including today; daily target reports 24 months, at most 120 days a request (15 months until 2026-08-26, and our planner still uses 15); search terms 65 dates (unverified). A create outside the window fails and wastes the region's only slot.
- **`CANCELLED` usually means the date is not published yet.** From Zach; unverified here, and Amazon's docs do not list the status. A failed or cancelled report never recovers.
- **An empty report is normal for a quiet day, and is also what a too-early report looks like.** It must never delete stored rows.
- `target.value` can be null. Do not add `matchedTarget.value` or `searchTerm.value` to the target report to fill it: they are extra dimensions and split rows (December 2025, 15 fixes).
- Reports have no target id and name targets differently from exports: `asin="B0…"` is `PRODUCT_EXACT`, `asin-expanded="B0…"` is `PRODUCT_SIMILAR`, `close-match` is `SEARCH_CLOSE_MATCH`. `target-cache.ts` maps them.
- `hour.value` is sometimes a bare 0-23 instead of a time, so request `date.value` too (2025-12-19).
- Request the account in the body, not in a header. The file link is `completedReportParts[].url`. Only `PARTITIONED_*` formats return several parts; we use `GZIP_JSON` and read the first.
- **Search terms:** only clicked terms are named. The rest arrive as one `(Other)` row per ad and target, 6,800 of 8,573 rows in one sample. A few clicked rows have no term. `matchedTarget.value` is always null. `ad.id` combines with `searchTerm.value` and reconciles exactly (measured 2026-12-05).
- A search term shaped like an ASIN comes from a product page. Block it with a negative product target; a negative keyword does nothing.

## Amazon Ads: days and hours

- Report dates are in the account's timezone, never the viewer's. A US account runs on Pacific time wherever it is viewed from.
- We derive the timezone from the country (`timezones.ts`). DE, ES, FR and IT are mapped to London, which is probably wrong (unverified; no such account is active). Amazon's own field is `profiles.timezone`.
- In autumn the repeated local hour cannot be told apart in a report. We book it to the earlier one.

## Amazon Ads: limits and retries

- Limits are per region, change with load and are not published.
- **Create one report at a time per region, five minutes apart.** Nine changes between 2025-12 and 2026-08 tried to be cleverer and failed. After a 429 on a create, do not retry in the same call: honor `Retry-After`, or wait about an hour. One success does not mean the region has recovered. The wait is stored in the database so a deploy cannot erase it.
- Other calls share one limiter and get three attempts in total on 408, 409, 429, 5xx and network errors, with a 30-second timeout per attempt. Change history has its own limiter and ten attempts.
- **A create that times out may have gone through.** Amazon gives us no idempotency key, and single creates still use that retry. Whether Amazon rejects the duplicate is unknown.
- Bid and budget limits differ by country: see `reference/concepts/limits`. We do not check them ourselves.

## Amazon Ads: creating, changing, archiving

- The v1 update rejects `state: ARCHIVED` (2026-08-07). Archive through the older v3 delete endpoints. "Delete" there means archive, and it is final.
- There are six target delete endpoints: keyword or product, negative or not, campaign or ad-group level. The wrong one answers "not found", which we count as already archived.
- **A rejected change still answers HTTP 207.** The reason is nested in `errors[].errorValue.<variant>` and the variant names vary (measured 2026-10-12, twice in one day).
- A parent ASIN cannot be advertised. Use a child.
- When an export leaves out placement adjustments, there are none (measured 2026-10-18; 2,405 campaigns showed blank).
- Campaign start and end are the UTC instants of local midnight and 23:59:59.999.
- Campaign-level negatives can only be archived.
- Amazon's product metadata API leaves out Merch ASINs. Don't go back to it (2026-08-08).

## Amazon Ads: change history

- Call `POST /history` on the regional host. The host in Amazon's docs answers 403 (measured 2026-02-12).
- Start the window at local midnight 89 days back. 90 is rejected.
- **Each event type needs `eventTypeIds` or `parents`.** Without either, Amazon answers 200 with no events, and its reference doesn't say so. `useProfileIdAdvertiser` covers the whole account. For 2026-12-19 and 20 that found 512 changes, where the request without it found none (measured 2026-12-25).
- An empty or partial answer does not mean nothing changed. Never delete what we recorded because Amazon left it out: until 2026-12 that deleted our own rows every night.
- Creating something is one `CREATED` event without the settings it was created with. Money arrives as `30.0`.
- The limit is unpublished and tight. Of 35 calls at least 30 seconds apart, 13 got a 429 without `Retry-After` (2026-12-25). A page holds 200 events; 89 days of the main account took 11 pages. Over the 30 days before, only history calls were refused in the limiter they shared with reports and edits, so history now waits on its own: a refusal must not hold up someone's bid change. A full backfill can take half an hour, so its job may run for an hour instead of the pg-boss default of 15 minutes.
- We ask for state, budget and bid only. Bid-strategy and placement changes exist only in what we recorded ourselves.

## Marketing Stream and AWS

- Our queue delivers raw records or arrays of them, with no SNS envelope (2025-11-29).
- Traffic rows are deltas and can be negative. Add them up.
- **Entity messages do not match Amazon's schema.** `state` can be a string or an object, `bid` a number or an object, names, ids and reasons can be missing, times can lack seconds, and messages arrive out of order. Nine fixes between 2025-11 and 2026-08; so `src/worker/schemas.ts` is loose on purpose.
- Budget usage can exceed 100%.
- **Conversions can arrive without traffic.** Joining on less than campaign, ad group, ad, target and hour once counted 180 times too many orders (measured 2025-12-28).
- Traffic arrives in bursts with healthy gaps of 20-40 minutes. Call it stale after 90.
- A message for an unknown account stays queued until the queue gives up on it (dead-letter queue or expiry; the policy lives in AWS).
- The AWS key needs `sqs:GetQueueAttributes` on the queue and its dead-letter queue, and `cloudwatch:GetMetricStatistics`. **Without the first, the worker starts but never reads the queue.** Without the second, only the charts go blank.

## RankWrangler

- Used only for product titles, once per final Search page and unbatched. A failure gives a null title, never an error.
- We call it with our own service login plus the user id header, not the caller's token.

## Cloudflare Access, 1Password, Compose, GitHub

- Interactive, API and internal logins have separate audiences.
- **A stray `.env` beats `.env.schema`.** One bad value in it makes every `op()` reference report "Unable to authenticate with 1Password". This took production down on 2026-08-22.
- **Compose cuts `${VAR}` at a `$`.** List the bare name so the value passes through. This took production down on 2026-08-21.
- Writing `@internal` anywhere in the comment above a schema item marks that item for our own checks (`env-contract-check.ts`, `verify-deployed-secrets.ts`), even in prose, and they stop checking its delivery.
- A workflow's `github.token` cannot download another repo's private package.
- Pull-request CI must never hold a token that can read production secrets.
- MPTCP is off in every container because of CVE-2026-98432 (2026-11-01).
