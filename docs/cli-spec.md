# Public operations

The MCP server, the `bb` CLI and the typed client all call the same operations in `src/operations/`. Names, inputs, defaults, outputs and errors are the same everywhere, so put no business logic in an adapter. Only Sponsored Products is supported.

Exact inputs and outputs are in `src/operations/*-schemas.ts` and `search-planner.ts`. The operation list is `src/api/public/operation-router.ts`. This page holds what those don't show. See also:

- [search-field-catalog.md](search-field-catalog.md): what Search fields and values mean
- [performance-api.md](performance-api.md): time series and their limits
- [mcp.md](mcp.md): the MCP endpoint
- [decisions.md](decisions.md): why it is shaped this way

## Conventions

- `accountId` is our own UUID from `list_advertiser_accounts`. The Amazon ids in that answer are for reference and are not accepted in its place.
- Every id is a string. Never turn one into a number.
- Dates are inclusive, `YYYY-MM-DD`, in the account's timezone.
- Money and bids are plain numbers in the account's currency.
- ACOS, CTR and CVR are percentage points: `24.45` means 24.45%. ROAS is a multiplier.
- A ratio is `null` when its denominator is zero. With spend and no sales, ACOS is `null` and ROAS is `0`.

## Search

```bash
bb search campaign \
  --account 00000000-0000-4000-8000-000000000001 \
  --fields campaign.id,campaign.name,metrics.spend,metrics.orders \
  --where 'campaign.state in ["ENABLED","PAUSED"]' \
  --where 'metrics.spend>=25' \
  --start-date 2026-07-01 --end-date 2026-07-07
```

- There is no default state filter. Archived resources come back too.
- `--fields` replaces the default fields; it does not add to them.
- Any metric in the fields, filters or ordering makes it a metric search. It covers the last seven account-local dates, today included, unless you give a range. The answer says which range it used.
- A settings-only search rejects a date range and returns no `summary` or `coverage`. Only [`change_event`](search-field-catalog.md#change-events) takes dates without metrics.
- `summary` holds the totals of everything that matched, not of the page. Ratios in it are computed from the totals.
- Metric searches order by spend, highest first. Null ratios sort last in both directions, and never match a comparison such as `metrics.acos<30`.
- Settings are our stored copy. A resource made in Amazon's console is unknown here until the daily sync at 03:00 UTC.

### Paging

- A cursor only works with the same account, resource, fields, filters, dates and order. `limit` may change.
- Cursors stop working when the server restarts, so every deploy breaks them. A default date range also breaks them at the account's midnight. Give explicit dates for a long read, and start again on `CURSOR_INVALID`.
- `--all` follows the cursors and prints one array of rows. **It drops `summary` and `coverage`.** Run the same search once without it if you need them. If a page fails, nothing is printed.

### Coverage

Coverage says whether we hold Amazon's reports for the dates. It is a normal part of the answer, not an error.

| Status | Meaning |
| --- | --- |
| `COMPLETE` | Every date has a finished report without parse errors. Zeros are real |
| `INCOMPLETE` | At least one date has an issue. The numbers may be low |
| `UNKNOWN` | We have no report record for any of the dates |

| Issue | Meaning |
| --- | --- |
| `PENDING` | The report is not finished |
| `FAILED` | The report failed |
| `PARSE_ERRORS` | Some rows could not be read; `errorCount` says how many |
| `UNKNOWN` | No record, or the date left Amazon's window before we asked |

`COMPLETE` does not mean Amazon's numbers are final. See [providers.md](providers.md).

## Performance

```bash
bb performance \
  --account 00000000-0000-4000-8000-000000000001 \
  --dimension account --interval day \
  --start-date 2026-07-01 --end-date 2026-07-30 \
  --metrics spend,sales,orders
```

It returns everything or an error, never a page. See [performance-api.md](performance-api.md).

## Writes

**These change real campaigns and can spend money.** Each call waits for Amazon, retries and queueing included, so it can be slow.

### Launch a campaign

```bash
bb create sponsored-products-campaign \
  --account 00000000-0000-4000-8000-000000000001 \
  --json @campaign.json
```

```json
{
  "campaign": {
    "name": "Shirts - Exact",
    "state": "PAUSED",
    "dailyBudget": 20,
    "bidStrategy": "DYNAMIC_DOWN_ONLY"
  },
  "adGroup": { "name": "Default", "defaultBid": 0.35 },
  "asins": ["B0EXAMPLE1"],
  "targeting": {
    "mode": "MANUAL_KEYWORD",
    "keywords": [{ "keyword": "funny cat shirt", "matchType": "EXACT", "bid": 0.45 }]
  },
  "negatives": { "keywords": [{ "keyword": "free", "matchType": "PHRASE" }] }
}
```

- One call makes one campaign with one ad group and one targeting mode.
- The whole request is checked before anything is sent to Amazon.
- Ads and targets are always created enabled, so the campaign's state alone decides whether it spends. A paused launch goes live with one `update_campaign`.
- `startDate` defaults to today in the account's timezone.
- In `AUTO` mode, a group without its own bid gets the ad group's default bid.

If a step fails after the campaign exists, you get `COMPOSITE_PARTIAL_FAILURE`. Its `details` hold the campaign, everything created, and the failed step with its exact input and Amazon's reason.

1. **Don't run the launch again.** It would make a second campaign.
2. Check with Search whether the failed item exists after all.
3. Add what is missing with the single-resource operations, then enable the campaign. Or archive it.

If the failed step is `create_auto_target`, there is no public operation to add the target. Archive the campaign and launch a new one.

If it is `update_campaign`, only the last step failed. Check the campaign's state: after a timeout it may be enabled, although the message says it is paused.

### Single resources

```bash
bb create negative-keyword \
  --account 00000000-0000-4000-8000-000000000001 \
  --campaign-id campaign_123 --ad-group-id ad_group_123 \
  --keyword free --match-type PHRASE --state ENABLED

bb update target \
  --account 00000000-0000-4000-8000-000000000001 \
  --target-id target_123 --bid 0.45
```

- `create_campaign` with `AUTO` lets Amazon add the automatic targets. They are not in the answer.
- Updates set absolute values. What you leave out stays as it is.
- `ARCHIVED` is final and must be the only change in the call.
- A placement adjustment of `50` raises the bid by 50% there. `0` removes it. We send Amazon only the placements you name.
- Negative targets have no bid. A campaign-level negative can only be archived.
- Amazon often returns little more than an id, so the rest of a write's answer is filled from your request and our stored copy. `deliveryStatus` can be a guess, placement adjustments you didn't change are left out, and a manual product campaign can come back as `MANUAL_KEYWORD` after an update. Use Search to confirm those.

## Errors

Every surface gives `{ "error": { "code", "message", "details" } }`. In the typed client the code is `error.data.operationCode` and the details are `error.data.details`.

| Code | What to do |
| --- | --- |
| `AUTHENTICATION_REQUIRED` | Fix the credential. The typed client has no `operationCode` when sign-in fails, only tRPC's `data.code` |
| `ACCOUNT_ACCESS_DENIED` | Use an id from `list_advertiser_accounts`. An unknown id looks the same as a forbidden one |
| `INVALID_INPUT` | Fix the request. `details` name the bad field, and for Search the allowed ones |
| `RESOURCE_NOT_FOUND` | Check the id and the account. The resource may also not be synced yet |
| `CURSOR_INVALID` | Start again from the first page |
| `RESULT_TOO_LARGE`, `RESPONSE_TOO_LARGE`, `EXECUTION_TIMEOUT` | Performance only. Ask for less; `details.suggestions` says how |
| `AMAZON_REJECTED` | Read `details.amazon` and fix the request. Repeating it unchanged won't help. If the message says Amazon returned an invalid or missing result, the write may have gone through |
| `AMAZON_UNAVAILABLE` | Retries are used up. **A create may still have gone through**, so check before repeating it |
| `COMPOSITE_PARTIAL_FAILURE` | See [Launch a campaign](#launch-a-campaign) |
| `INTERNAL_ERROR` | Our fault, or a local CLI problem such as a missing `@file` |

`details.amazon` has Amazon's code and message and, when Amazon sends them, the field and trigger. With several errors, `errors` lists them all. Tokens are removed.

## The CLI

Run it from a checkout with `bun run bb -- <command>`. Commands and flags are in `bb --help`.

- Results are JSON on stdout. `--help` and `--version` print text.
- Any failure prints the error JSON on stderr and exits with `1`. Success is `0`. There are no other exit codes, so read `error.code`.
- `create`, `update` and `performance` take `--json` as a literal, `@file` or `-` for stdin. Search does not. Leave `accountId` out of the JSON, and don't set a property in both places.
- **Quote ids in `--where`:** `--where 'campaign.id="123456"'`. An unquoted number is read as a number and rejected.
- Other `--where` values are JSON or one plain word. Repeated `--where` flags must all match; use `in` for alternatives.

### Key and settings

- `MERCHBASE_API_KEY` wins over the saved key.
- `bb auth set --stdin` saves the key in the macOS Keychain or, on Linux, the Secret Service (`secret-tool`): service `co.merchbase.cli`, account `api-key`. Other Merchbase tools share that entry. Elsewhere, use the variable.
- Keys start with `mbk_v1.`. No command prints one.
- The base URL defaults to `https://bidbeacon-api.merchbase.co`. The dashboard's host does not accept API keys.
- Settings are in `~/.bidbeacon/config.json`. `BB_BASE_URL` and `BB_STORAGE_DIR` win over saved ones. No account is ever saved.

## The typed client

`packages/bidbeacon-api-client` is private to this repo. Its [README](../packages/bidbeacon-api-client/README.md) shows how to use it.

- Pass `credential` for an `mbk_v1` key or `accessToken` for a person's OAuth token, not both.
- It sends no cookies and does not follow redirects.
- Up to 20 calls share one request. A single read whose URL passes 2,000 characters fails with "Input is too big for a single dispatch". Set `batch: false` or raise `batchMaxURLLength`.
- After changing an operation, run `bun run api-client:build` and commit `src/app-router.d.ts` and `dist/`.
