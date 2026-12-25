# Search fields

The fields, their operators and each resource's defaults are in `src/operations/search-field-registry.ts`. Asking for a field a resource doesn't have returns the ones it does. This page says what the values mean. For ranges, paging, coverage and units, see [cli-spec.md](cli-spec.md).

## Which resource to use

| Resource | One row is | Can also show |
| --- | --- | --- |
| `campaign` | A campaign | |
| `ad_group` | An ad group | Its campaign |
| `ad` | An ad | Its ad group and campaign |
| `target` | A keyword, product or automatic target, negatives included | Its ad group and campaign |
| `product` | An advertised ASIN, added up over all its ads | |
| `search_term` | A customer's search under one ad and one target | Names and ids of its ad, target, ad group and campaign |
| `change_event` | One change to a setting | |

- `product` is read-only and doesn't list its ads. Search `ad` with `ad.asin` equal to the `product.asin` to find them.
- You can filter or sort by a field without selecting it. The two title fields are the exception: they can only be shown.

## Values that need explaining

| Field | Meaning |
| --- | --- |
| `campaign.bidStrategy` | Not a default field. `null` when Amazon uses a strategy we don't offer, such as rule-based |
| `campaign.placementBidAdjustments` | Not a default field. `null`: not synced yet. `{}`: synced, and there are none. Otherwise percent increases on the bid: `165` turns a `0.17` bid into about `0.45`. Look here when CPC is above the bid |
| `campaign.targetingMode` | For a manual campaign it is worked out from its targets, so it is `null` when they don't settle it |
| `target.scope` | `CAMPAIGN` for campaign-level negatives. Their ad group fields are `null` |
| `target.bid` | `null` for negatives |
| `target.keyword`, `target.asin` | Only the one that fits `target.type` is filled |
| `ad.productTitle`, `product.title` | `null` when RankWrangler doesn't know the product or doesn't answer. Always `null` in development |

## Search terms

- Amazon only names terms that were clicked. `searchTerm.type` tells the real ones from the rest:

| Type | Meaning |
| --- | --- |
| `KEYWORD` | Something a customer typed |
| `ASIN` | A product page. Block it with a negative product target, not a negative keyword |
| `OTHER` | Amazon's `(Other)` row: the impressions of all terms it didn't name, per ad and target. Kept so totals match |
| `UNKNOWN` | Our `(Unknown)` label for a clicked row Amazon sent without a term |

- `OTHER` and `UNKNOWN` are not searches. Leave them out with `searchTerm.type in ["KEYWORD","ASIN"]`.
- A range may cover at most 90 dates. We keep 13 months.
- `ad.asin` is the one advertised when the report was read. Names come from today's settings and are `null` for a resource we no longer have. Ids and metrics are always there.

## Change events

- Values use the public names and types, for example `dailyBudget` and not Amazon's name. Placement adjustments are objects, and filters compare their content, not their key order.
- `changeEvent.source` is `BIDBEACON` (a change made through us), `AMAZON_MARKETING_STREAM` or `AMAZON_CHANGE_HISTORY`.
- A change can appear twice, from us and from the Stream. After the account's day is over we add Amazon's own history once; when it confirms the change, only the first of the three sources above that has it stays. Nothing else is ever removed. A Stream event that arrives later stays as well.
- History starts about 89 days before an account's first sync and includes changes made outside BidBeacon.
- Without a range you get the last seven dates. There are no metrics or coverage.
