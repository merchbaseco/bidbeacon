# What the words mean

BidBeacon keeps a lasting copy of an Amazon advertiser's data and lets people and agents act on it, with extra support for Merch sellers. Use these words in code, docs and issues. How things behave is in [docs/cli-spec.md](docs/cli-spec.md) and the pages it links to.

## Accounts

**Advertiser account**: one Amazon advertising profile in one marketplace, with its resources and history.
_Not_: user account, Amazon account

**Account ID**: our own id for an advertiser account. Amazon's account, profile and marketplace ids describe the account but don't replace it.
_Not_: Amazon ads account id, profile id

## Advertising

**Advertising resource**: a campaign, ad group, ad, target or change event that belongs to an account.
_Not_: entity

**Ad**: what promotes a product inside an ad group. The ASIN is one of its attributes.
_Not_: advertised product, product ad

**Product**: a read-only view of one advertised ASIN, added up over all its ads. You change ads, not products.
_Not_: another word for ad

**ASIN**: Amazon's id for a catalog product.
_Not_: ad id

**Target**: a keyword, a product or an automatic group that an ad group bids on.

**Product target**: a target on one ASIN. Categories, brands, prices and ratings are not offered.
_Not_: category target

**Negative target**: a keyword or ASIN to stay away from. It is a target with `negative = true`. We create them on ad groups; campaign-level ones made elsewhere can be read and archived.
_Not_: a separate kind of resource

**Automatic target**: one of Amazon's four groups: close match, loose match, substitutes, complements.

**Search term**: what a customer searched for when an ad was shown. A keyword is what we bid on; a search term is what the customer did.
_Not_: keyword, customer query, matched target

**Targeting mode**: `AUTO`, `MANUAL_KEYWORD` or `MANUAL_PRODUCT`. A campaign we launch has one; they are not mixed.

**Bid strategy**: `FIXED`, `DYNAMIC_DOWN_ONLY` or `DYNAMIC_UP_AND_DOWN`, as in Amazon's console.
_Not_: Amazon's API names `MANUAL`, `SALES_DOWN_ONLY`, `SALES_UP_AND_DOWN`

**Placement bid adjustment**: a percent increase on a campaign's bids for top of search, rest of search, product pages or Amazon Business.

**Daily budget**: a campaign's budget per day, `dailyBudget`.
_Not_: `budgetAmount`, budget type, budget period

**State**: what we asked for: `ENABLED`, `PAUSED` or `ARCHIVED`. Archived is final.
_Not_: **delivery status**, which is what Amazon says is happening

**Change event**: one recorded change to a resource's state, bid or budget settings.
_Not_: history record, audit row

## Numbers

**Order**: a customer order Amazon credits to an ad, `metrics.orders`. Amazon's reports and our tables call it a purchase.
_Not_: purchase, in anything public

**CVR**: orders divided by clicks, `metrics.cvr`.
_Not_: `conversionRate`

**Standard metrics**: impressions, clicks, spend, orders, sales, ACOS, CPC, CTR, ROAS and CVR.

**Performance archive**: our daily and hourly numbers per target. Every other view except search terms is added up from it.
_Not_: a separate archive per report or per product

**Report source**: the kind of Amazon report a record tracks: `target` or `search_term`.
_Not_: report type, job type

**Coverage**: whether we hold Amazon's reports for the dates asked about. Missing rows don't prove missing data; a quiet day has none.
_Not_: a complete response. Performance always answers in full, even when coverage is not complete

## Reading

**Search**: the read operation for pages of resources, with settings, totals over a date range, or change history.
_Not_: get, list, metrics table, time series

**Search resource**: what one Search row stands for.
_Not_: group by, root entity

**Metric search**: a Search that involves metrics, and so covers a date range.
_Not_: performance search

**Field**: a name we own for an attribute or metric, such as `campaign.name`.
_Not_: Amazon report column

**Default fields**: what Search returns when you don't choose fields.
_Not_: all fields

**Cursor**: the opaque token for the next Search page.
_Not_: page number, offset

**Performance**: the read operation for one complete time series.
_Not_: chart operation, report job

**Dimension**: whose series it is: the account, or named products, ads, targets or campaigns.
_Not_: Search resource

**Interval**: the size of each point: hour, day or month, in the account's timezone.
_Not_: the viewer's timezone

**Activity**: on how many dates something had impressions.
_Not_: days enabled, which we don't know

## Changing

**Composite launch**: `create_sponsored_products_campaign`, which makes a whole campaign in one call. The normal way to launch.
_Not_: a background job

**Primitive**: an operation that creates one resource. For adding to a campaign, unusual setups and repairs.
_Not_: the normal way to launch

**Update**: one operation per resource, setting absolute values. Pausing and archiving are updates to `state`.
_Not_: pause, resume, delete, "raise by 10%"
