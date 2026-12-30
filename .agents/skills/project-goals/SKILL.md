---
name: project-goals
description: "Use when planning BidBeacon work, defining acceptance criteria or deciding whether advertiser controls, metrics, Stream ingestion or sync changes are ready to ship."
---

# Decide whether BidBeacon is ready

A Sponsored Products advertiser or agent should be able to explain performance near real time, make an intentional change and recover its history. For each affected path, record the current result on a fixed synthetic fixture, the expected improvement, and one result that blocks shipping. Compare the same account, dates and inputs before and after. Use these existing behaviors as baselines.

| Path | What must survive a change | Block shipping if |
| --- | --- | --- |
| Account access | Two marketplaces sharing an Amazon ID return only the requested account's resources. Unknown and forbidden UUIDs both give `ACCOUNT_ACCESS_DENIED`. | A denied request reveals another account or reaches a write. |
| Campaign controls | A review produces zero mutations. An approved fake launch creates one paused campaign, builds children and enables last if requested. Inspect call order, payloads and stored state. | A failed child triggers enable, IDs vanish, recovery repeats the launch or a stale read after timeout is taken as proof spend stopped. |
| Search and dashboard | Changing page size or browser timezone leaves the full filtered totals for the same account dates intact. Compute ratios from sums. | A join doubles spend, null ACOS and 0% become indistinguishable, or a percentage is scaled twice. |
| Performance | Every requested bucket appears. Check each period's coverage independently. For the account or a verified campaign, complete coverage and zero `activity.impressionDays` indicate no impressions. Zero spend alone cannot establish that. Check campaign state separately. | Missing reports look like known inactivity, a repeated hour disappears or the UI fills gaps. |
| Stream | Check access for the entire message before routing. A redelivery counts once and a negative Stream delta still counts. | A denied batch partly lands, or a failed handler causes a queue deletion. |
| [Hourly reports](../../../src/lib/parse-report/handlers/hourly-target.integration-check.ts) | Skip Stream-owned hours. For eligible hours, hold an interim drop in summed clicks or spend across all targets. Allow later downward corrections once the guard expires. | A report replaces a Stream-owned hour, mixes per-metric maxima, overwrites a held hour or rejects a valid decrease. |
| Change history | Empty responses and replays preserve recorded edits, including a bid changed away and back across midnight. A fake bid edit proceeds while history backs off. | A merge loses a distinct change or a history throttle stalls controls. |

Use the [Performance limits](../../../docs/performance-api.md) as actual constraints. Test 5,000 points across both periods and reject overflow before reading performance rows. Compare [public operations](../../../docs/cli-spec.md) across adapters including errors. For [operators](../../../docs/decisions.md), a live server can still have stale jobs. Check freshness separately.

Label a proposed latency or freshness target as a proposal until measured and agreed. A quick response with incomplete coverage doesn't establish accuracy. Report fixture results, remaining uncertainty and the [checks](../../../docs/testing.md) that ran.
