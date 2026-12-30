---
name: empirical-research
description: "Use to decide whether a BidBeacon idea would help an advertiser, agent or operator, test an assumption or diagnose a regression with offline evidence."
---

# Find the smallest test that separates two explanations

For a new idea, name whose decision would improve, which [design principle](../design-principles/SKILL.md) it serves and how to measure the benefit against a specific [project goal](../project-goals/SKILL.md). Consider why today's workflow might already suffice. Before building, compare it with a sketch on the same task and synthetic data. Decide up front what gain would justify proceeding and what result would make you drop the idea. Fixtures can expose mistakes. User preference needs evidence from users.

For a regression, write down what you saw, a rival cause and the observation that would change your mind. In either case, freeze the clock, account, resource and input. Change one variable. Keep a control that should stay unchanged. Capture both results before changing behavior.

Start with a pure helper. For SQL or writes, use [PGlite fixtures](../../../src/operations/testing/) via `createTestDatabase` and [createFakeAmazonAdsGateway](../../../src/operations/amazon-ads-gateway.ts). Follow [testing](../../../docs/testing.md). Run the nearest suite with `bun run test:integration <path>` for SQL or `bun run test --run <path>` for unit tests. Use synthetic data only. Never run the real worker or live smoke test.

## Pick the comparison that could reverse the decision

- **Wrong account or wrong date?** Give two accounts the same Amazon ID and different spend. Deny one UUID and check isolation. Separately, switch browser zones at a fixed instant near midnight. Compare inclusive account dates. Keep UTC bucket starts distinct through the repeated local hour. Compare [periods](../../../docs/performance-api.md) by time, never array position.
- **Quiet or missing?** For a named resource, verify the ID with Search first. Performance can return zeros for an unknown ID. Keep the rows empty and vary only the report record. Read coverage for the requested interval and each period. With complete coverage, compare zero spend with and without impressions. Only the latter has zero `activity.impressionDays` and supports a claim of no delivery.
- **Math or formatting?** Compare [public ratios](../../../src/operations/search-metrics.ts) with [dashboard ACOS](../../../src/lib/acos.ts). Public ACOS is percentage points, ROAS a multiplier. Spend with no sales gives null ACOS and zero ROAS. Sales with no spend give zero public ACOS and null ROAS. Check private routes separately. The dashboard table takes an ACOS fraction, the chart takes percentage points. Render null as a dash and keep true zero.
- **Correction or incomplete hour?** Reports [skip Stream-owned hours](../../../src/lib/parse-report/handlers/hourly-target.ts) even for increases. For an eligible hour sum all targets. An interim drop in clicks **or** spend in cents holds the whole hour. Check a rising adjacent hour. Vary only report creation time across [three account-local days from period start](../../../src/lib/parse-report/utils/interim-hour-guard.ts). Missing time is interim. At or after the boundary a decrease can land. This is no guarantee of accuracy.
- **Empty history or missing scope?** [Check each event type's scope](../../../src/amazon-ads/get-change-history.test.ts) before accepting an empty result. Fail a later page and verify no partial merge. Replay with a confirmed duplicate and a bid that changes away and back across midnight. [Match once per source](../../../src/lib/merge-change-history.ts) to the closest eligible event. An intervening different value prevents a match. With fake fetch and timers, a history 429 should leave bid edits free to proceed.
- **Rejected or accepted before timeout?** Pair a fake rejection with a simulated successful write whose reply was lost. Compare request order, IDs, the stale local read and a read after simulated sync. A call log alone proves neither acceptance nor delivery.

For running-app evidence use [verify-bidbeacon](../../../.cursor/skills/verify-bidbeacon/SKILL.md) on loopback with a confirmed fake gateway. Omit title fields to avoid external lookups. Fixtures establish local behavior only. Report which real-world questions remain open.
