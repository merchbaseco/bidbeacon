---
name: design-principles
description: "Use before choosing a BidBeacon product or architecture approach for advertiser access, campaign controls, reporting or shared operations."
---

# Choose a BidBeacon design

A seller looking at a chart and an agent reading a row may both act on the answer. An operator has to explain what changed afterward. Name the decision, the person who bears the cost of a wrong answer and the shortcut you'd reject. Resolve conflicts in this order.

1. **Protect the advertiser.** One Amazon ads account ID can span marketplaces. Start with the authorized BidBeacon account UUID from `list_advertiser_accounts`. Resolve it on every scoped operation, even for reads. A dashboard selection, profile ID or matching ASIN can't substitute. Carry the marketplace, timezone and currency through joins and comparisons. Keep different currencies separate.
2. **Keep observation separate from spending.** A review or recommendation ends with evidence and proposed absolute values. Show the exact account, resource, current value and proposed change before a person authorizes a write. A product aggregates ads and is read-only. Find the actual ad or target first. An enabled campaign can spend and archiving is permanent. [MCP approval belongs to the host](../../../docs/mcp.md).
3. **Leave a recoverable result.** Validate a composite launch up front, create paused, enable last only if requested, and wait for the answer. Preserve successful IDs and the failed step. After an enable timeout, the campaign may already be live despite a paused response. Check state and children with [Search](../../../src/operations/search-query.ts). It reads stored data. If the last sync predates the attempt or the outcome is uncertain, stop. Any further write needs approval. Never replay the composite or clean up automatically. A missing keyword has a primitive. A missing automatic target has none, so any archive and replacement needs explicit approval. See [launch recovery](../../../skills/bidbeacon-amazon-ads/references/recover-partial-launch.md).
4. **Preserve what the evidence means.** Search returns pages of resources. Metric searches summarize the full filtered set. Joining children to a parent row can multiply spend. Use Performance for a complete series, with coverage. A zero-filled point alone proves neither inactivity nor a paused state. Keep history when an upstream answer is empty or partial. A possible duplicate costs less than losing the explanation for a bid change.
5. **Respect source ownership.** [Hourly reports](../../../src/lib/parse-report/handlers/hourly-target.ts) skip Stream-owned hours. Elsewhere, hold the whole hour on an interim drop in total clicks or spend and allow later corrections. Taking the maximum of each metric invents an hour neither source observed. Keep history retries independent of bid edits.
6. **Share behavior before adding convenience.** Put public defaults, validation and errors in [operations](../../../src/operations/). Keep `bb`, MCP and the typed client usable without recipes. Keep dashboard-only work private.

Check the [vocabulary](../../../CONTEXT.md), [decisions](../../../docs/decisions.md) and [public contract](../../../docs/cli-spec.md) before extending a resource. Use only synthetic accounts and fake writes to test designs.
