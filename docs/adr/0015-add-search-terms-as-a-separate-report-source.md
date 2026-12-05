---
summary: Records why customer search terms are a separate daily report source, archive, and Search resource at ad grain.
read_when:
  - changing search-term ingestion, the search_term Search resource, or report-source scheduling
  - changing daily report refresh milestones
---

# Add search terms as a separate report source

BidBeacon ingests Amazon's daily Sponsored Products search-term report as a second report source, `search_term`, and exposes it as the `search_term` Search resource. This is the case [ADR 0012](0012-decouple-performance-ingestion-from-search-grain.md) allows: the customer's query cannot be derived from the Target-grain archive or the advertising topology. Search terms are a resource, not a caller-selectable mode of another resource.

**One job system.** A search-term date is a `report_dataset_metadata` row with `entity_type = 'search_term'` and `aggregation = 'daily'`, planned, dispatched, created, polled, and parsed by the same jobs as Target reports. There is no backfill job: the planner creates rows for Amazon's 65-day search-term window starting at `missing`, and the dispatcher drains them newest-first. Rows are kept 13 months as coverage evidence, the same principle as [ADR 0008](0008-derive-performance-coverage-from-report-metadata.md), and `search_term_daily` rows age out on that boundary in the hourly retention job. A report is only ever created for a date inside the 65-day window: older rows are never dispatched or retried, and a date that aged out before any report was created is parked as `expired` (reported as `UNKNOWN` coverage).

**Targets keep priority.** Search-term creations share the regional report-creation gate, which is first-come at slot time, so queue priority alone cannot order them. The dispatcher therefore offers a new search-term report only when no enabled account in the region has a Target create due, due within the next slot, or claimed and waiting; search terms also run one at a time per account and take the gate's lowest priority for same-instant ties. Once a search-term create holds a slot it is not preempted, so a Target create can wait at most one slot behind it. A per-account switch (`report_source_control`) turns new search-term planning and creation off for that account on every creation path without touching Target reports; it is per account so authorization is ordinary account access.

**Ad grain, per marketplace.** Rows are keyed by account, marketplace (`country_code` of the report-dataset row), date, ad group, ad, target, and search term, with the ad's ASIN stored. A parse replaces only its own account, marketplace, and date, and Search reads only the requested Advertiser account's marketplace, so currencies never mix. Most Joy Haus ad groups advertise many shirts, so ad-group search terms could not say which shirt a search landed on. A December 2026 probe confirmed that the unified report returns `ad.id` with `searchTerm.value` and reconciles exactly with the Target report on clicks and spend.

**Mirror Amazon.** Amazon names only search terms that received clicks and returns impressions for the rest as one `(Other)` term per ad and target. BidBeacon stores those rows unchanged, which keeps totals reconcilable, and labels them `searchTerm.type = OTHER`. The rare clicked row with a null term is stored as `(Unknown)` (`UNKNOWN`), because the term is part of the key. Both sentinels are documented on the Field.

**Shared daily cadence.** Daily Target and search-term reports refresh at T+1, T+3, T+15, and T+43 days instead of Target's previous eight milestones. Amazon finishes validating clicks within 3 days, the attribution window closes by T+15, and Amazon restates each conversion 1, 7, and 28 days after it, so the last restatement lands by T+43. One sample date also refreshes at T+60 until a parse there confirms nothing moves after T+43. Hourly Target milestones are unchanged.

`search_term_daily` is separate from `performance_daily`, which keeps its Target-only meaning. Search-term ingestion never re-summarizes the Target archive. BidBeacon holds no harvesting or negative-targeting logic; those workflows stay in the caller and the optional skill.
