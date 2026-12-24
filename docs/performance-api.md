# Performance

`performance` returns one complete time series for the account or for up to 25 products, ads, targets or campaigns. Use it for charts and for comparing periods. Use Search for tables and range totals, and never page through Search to build a chart. Inputs and outputs are in `src/operations/performance-schemas.ts`; units and coverage statuses are in [cli-spec.md](cli-spec.md).

## Limits

| What | Limit | Error |
| --- | --- | --- |
| Hourly range | 7 dates | `RESULT_TOO_LARGE` |
| Daily range | 400 dates | `RESULT_TOO_LARGE` |
| Monthly range | 60 months | `RESULT_TOO_LARGE` |
| Points: ids × buckets, both periods together | 5,000 | `RESULT_TOO_LARGE` |
| Ids | 25 | `INVALID_INPUT` |
| Response size | 5 MiB | `RESPONSE_TOO_LARGE` |
| Run time | 10 seconds | `EXECUTION_TIMEOUT` |

Each period must fit the range limit on its own. Ranges and points are checked before any performance data is read. Asking for fewer metrics only helps with the response size. On a timeout the database query is cancelled too.

## Reading the answer

- Series come back in the order you asked for them. ASINs come back in upper case.
- **An unknown id is not an error.** It gives a series of zeros, so check ids with Search first. Campaign names come from Search too.
- Every bucket is present, with zeros where nothing happened. A zero can also mean missing data, so read `coverage`. Hourly requests use hourly report records, daily and monthly ones use daily records.
- A month at the edge of the range holds only the dates you asked for.
- Hourly points carry UTC start and end times, because one local hour happens twice when the clocks go back.
- A product only counts ads we still have, so products may add up to less than the account.

## Comparing two periods

- `comparisonDateRange` is an explicit second range. There are no presets such as "last year".
- The answer holds both periods, each with its own coverage. It has no differences.
- Don't match points by position. A leap day or a clock change can make the lists different lengths.

## Did it run?

`activity.impressionDays` counts the dates with at least one impression, whichever metrics you ask for.

- Above zero: it served.
- Zero with `COMPLETE` coverage: it did not serve.
- Zero with any other coverage: we can't tell.

There is no count of days enabled. For when something was paused or enabled, search `change_event`; see [what it covers](search-field-catalog.md#change-events).
