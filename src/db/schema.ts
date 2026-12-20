import { bigint, boolean, date, doublePrecision, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * ----------------------------------------------------------------------------
 * Ad Structure
 * ----------------------------------------------------------------------------
 */
export const campaign = pgTable(
    'campaign',
    {
        id: text('id').primaryKey(),
        campaignId: text('campaign_id').notNull(),
        accountId: text('account_id'),
        countryCode: text('country_code'),
        name: text('name').notNull(),
        adProduct: text('ad_product').notNull(),
        state: text('state').notNull(),
        deliveryStatus: text('delivery_status').notNull(),
        startDate: date('start_date').notNull(),
        endDate: date('end_date'), // Optional - only some campaigns have this
        targetingSettings: text('targeting_settings').notNull(), // AUTO or MANUAL
        bidStrategy: text('bid_strategy'), // From optimization.bidStrategy
        placementBidAdjustments: jsonb('placement_bid_adjustments'),
        budgetType: text('budget_type'), // From budgetCaps.budgetType
        budgetPeriod: text('budget_period'), // From budgetCaps.recurrenceTimePeriod
        budgetAmount: numeric('budget_amount', { precision: 6, scale: 2 }), // From budgetCaps.budgetValue.monetaryBudget.amount
        creationDateTime: timestamp('creation_date_time').notNull(),
        lastUpdatedDateTime: timestamp('last_updated_date_time').notNull(),
    },
    table => [uniqueIndex('campaign_campaign_id_idx').on(table.campaignId)]
);

export const adGroup = pgTable(
    'ad_group',
    {
        id: text('id').primaryKey(),
        adGroupId: text('ad_group_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        name: text('name').notNull(),
        adProduct: text('ad_product').notNull(),
        state: text('state').notNull(),
        deliveryStatus: text('delivery_status').notNull(),
        bidAmount: numeric('bid_amount', { precision: 4, scale: 2 }), // From bid.defaultBid
        creationDateTime: timestamp('creation_date_time').notNull(),
        lastUpdatedDateTime: timestamp('last_updated_date_time').notNull(),
    },
    table => [uniqueIndex('ad_group_ad_group_id_idx').on(table.adGroupId), index('ad_group_campaign_id_idx').on(table.campaignId)]
);

export const ad = pgTable(
    'ad',
    {
        id: text('id').primaryKey(),
        adId: text('ad_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        adProduct: text('ad_product').notNull(),
        adType: text('ad_type').notNull(),
        state: text('state').notNull(),
        deliveryStatus: text('delivery_status').notNull(), // vvvv below is from creative.products[0] array.
        productAsin: text('product_asin'), // May need to support multiple ASINs in the future with a M:M...
        creationDateTime: timestamp('creation_date_time').notNull(), // but for now, since we only support SP,
        lastUpdatedDateTime: timestamp('last_updated_date_time').notNull(), // just take the first in the export.
    },
    table => [
        uniqueIndex('ad_ad_id_idx').on(table.adId),
        index('ad_ad_group_id_idx').on(table.adGroupId),
        index('ad_product_asin_idx').on(table.productAsin),
        index('ad_product_asin_state_idx').on(table.productAsin, table.state),
    ]
);

export const target = pgTable(
    'target',
    {
        id: text('id').primaryKey(),
        campaignId: text('campaign_id').notNull(),
        targetId: text('target_id').notNull(),
        adGroupId: text('ad_group_id'), // Campaign-level targets won't have an adGroupId.
        adProduct: text('ad_product').notNull(),
        state: text('state').notNull(),
        negative: boolean('negative').notNull(),
        bidAmount: numeric('bid_amount', { precision: 4, scale: 2 }),
        targetMatchType: text('target_details_match_type'),
        targetAsin: text('target_details_asin'),
        targetKeyword: text('target_details_keyword'),
        targetType: text('target_type').notNull(),
        deliveryStatus: text('delivery_status').notNull(),
        creationDateTime: timestamp('creation_date_time').notNull(),
        lastUpdatedDateTime: timestamp('last_updated_date_time').notNull(),
    },
    table => [uniqueIndex('target_target_id_idx').on(table.targetId), index('target_ad_group_id_idx').on(table.adGroupId)]
);

/**
 * ----------------------------------------------------------------------------
 * Entity Change History
 * ----------------------------------------------------------------------------
 *
 * Canonical history for optimization-impacting entity changes. Sub-daily sources
 * (BidBeacon + AMS) and daily authoritative sources (Amazon Change History API)
 * all write into this table.
 */
export const entityChangeHistory = pgTable(
    'entity_change_history',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        accountId: text('account_id').notNull(),
        countryCode: text('country_code'),
        localDate: date('local_date').notNull(),
        entityType: text('entity_type').notNull(), // campaign | adGroup | ad | target
        entityId: text('entity_id').notNull(),
        eventType: text('event_type').notNull(), // bid_change | state_change | budget_change
        fieldName: text('field_name').notNull(), // bidAmount | state | budgetAmount
        previousValue: text('previous_value'),
        newValue: text('new_value'),
        changedAt: timestamp('changed_at', { withTimezone: true, mode: 'date' }).notNull(),
        source: text('source').notNull(), // bidbeacon | ams | change_history
        rawPayload: jsonb('raw_payload'),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [
        uniqueIndex('entity_change_history_dedupe_idx').on(
            table.accountId,
            table.countryCode,
            table.entityType,
            table.entityId,
            table.eventType,
            table.fieldName,
            table.changedAt,
            table.newValue,
            table.source
        ),
        index('entity_change_history_entity_time_idx').on(table.accountId, table.countryCode, table.entityType, table.entityId, table.changedAt),
        index('entity_change_history_account_day_idx').on(table.accountId, table.countryCode, table.localDate),
    ]
);

/**
 * Tracks which local calendar dates have been reconciled from the authoritative
 * Amazon Change History API for each account.
 */
export const changeHistorySyncState = pgTable(
    'change_history_sync_state',
    {
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        localDate: date('local_date').notNull(),
        reconciledAt: timestamp('reconciled_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [primaryKey({ columns: [table.accountId, table.countryCode, table.localDate] })]
);

/**
 * ----------------------------------------------------------------------------
 * Account Dataset Metadata
 * ----------------------------------------------------------------------------
 * Tracks when ad entity exports (campaigns, ad groups, ads, targets) were last
 * synced for a given account+countryCode combination.
 */
export const accountDatasetMetadata = pgTable(
    'account_dataset_metadata',
    {
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        lastSyncStarted: timestamp('last_sync_started', { withTimezone: false, mode: 'date' }), // utc
        lastSyncCompleted: timestamp('last_sync_completed', { withTimezone: false, mode: 'date' }), // utc
        campaignsCount: integer('campaigns_count'),
        adGroupsCount: integer('ad_groups_count'),
        adsCount: integer('ads_count'),
        targetsCount: integer('targets_count'),
        error: text('error'),
        // Per-export type fetching status
        fetchingCampaigns: boolean('fetching_campaigns').default(false),
        fetchingCampaignsPollCount: integer('fetching_campaigns_poll_count').default(0),
        fetchingAdGroups: boolean('fetching_ad_groups').default(false),
        fetchingAdGroupsPollCount: integer('fetching_ad_groups_poll_count').default(0),
        fetchingAds: boolean('fetching_ads').default(false),
        fetchingAdsPollCount: integer('fetching_ads_poll_count').default(0),
        fetchingTargets: boolean('fetching_targets').default(false),
        fetchingTargetsPollCount: integer('fetching_targets_poll_count').default(0),
    },
    table => [primaryKey({ columns: [table.accountId, table.countryCode] })]
);

/**
 * ----------------------------------------------------------------------------
 * Report Dataset Metadata
 * ----------------------------------------------------------------------------
 * Tracks when report datasets were last synced for a given account+countryCode combination.
 * Each row represents a specific aggregation + entityType combination at a timestamp.
 */
export const reportDatasetMetadata = pgTable(
    'report_dataset_metadata',
    {
        uid: uuid('uid').primaryKey().defaultRandom(),
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        periodStart: timestamp('period_start', { withTimezone: true, mode: 'date' }).notNull(),
        aggregation: text('aggregation').notNull(), // hourly, daily
        entityType: text('entity_type').notNull(), // target; historical product rows may remain

        status: text('status').notNull(), // enum: missing, fetching, parsing, completed, failed
        refreshing: boolean('refreshing').notNull().default(false), // whether a refresh is currently in progress
        totalRecords: integer('total_records').notNull().default(0),
        successRecords: integer('success_records').notNull().default(0),
        errorRecords: integer('error_records').notNull().default(0),

        nextRefreshAt: timestamp('next_refresh_at', { withTimezone: true, mode: 'date' }),
        lastReportCreatedAt: timestamp('last_report_created_at', { withTimezone: true, mode: 'date' }),
        reportId: text('report_id'),
        lastProcessedReportId: text('last_processed_report_id'),
        error: text('error'),
    },
    table => [
        uniqueIndex('report_dataset_metadata_unique_idx').on(table.accountId, table.periodStart, table.aggregation, table.entityType),
        index('report_dataset_metadata_due_idx').on(table.refreshing, table.nextRefreshAt),
    ]
);

/**
 * One row per account-local date whose final hourly-grain report (created at or after T+7, see
 * `isFinalHourlyReport`) loaded with no parse errors. Hourly report metadata is kept only 14 dates,
 * so this durable record is what lets Performance call older days settled. Settlement also needs the
 * day's daily total to match its hourly sum, which is checked when the day is read.
 */
export const finalHourlyReport = pgTable(
    'final_hourly_report',
    {
        accountId: text('account_id').notNull(),
        bucketDate: date('bucket_date').notNull(), // account-local date
        reportCreatedAt: timestamp('report_created_at', { withTimezone: true, mode: 'date' }).notNull(),
        loadedAt: timestamp('loaded_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [primaryKey({ columns: [table.accountId, table.bucketDate] })]
);

/**
 * =====================================================================================
 * Performance Tables
 * =====================================================================================
 *
 * We use four performance tables, one per granularity:
 *   - performance_hourly
 *   - performance_daily
 *   - performance_monthly
 *   - performance_annual
 *
 * Each table stores performance data exactly as reported by Amazon at that resolution.
 * We do not derive higher-level aggregates from lower-level data, since different
 * reports can have different backfill windows and may not perfectly reconcile.
 * Exception: performance_daily Target rows for today and the two most recent closed
 * dates are re-derived from performance_hourly when it is fresher than the daily
 * report (see docs/performance-data.md, Source Precedence).
 *
 * Time columns:
 *   - bucketStart (TIMESTAMPTZ, UTC)
 *       Canonical bucket identity used for ordering, uniqueness, and Timescale
 *       hypertables. This represents the actual start instant of the bucket.
 *
 *   - Local calendar labels
 *       • Hourly:  bucketDate (DATE), bucketHour (0–23)
 *       • Daily:   bucketDate (DATE)
 *       • Monthly: bucketMonth (DATE, first of month)
 *       • Annual:  bucketYear (INT)
 *
 * Local calendar labels match the account’s reporting timezone and are what most
 * queries and UI views should use.
 *
 * DST handling:
 *   - On DST fall-back days, the same local hour can occur twice.
 *   - Hourly tables allow duplicate (bucketDate, bucketHour) values.
 *   - bucketStart remains unique and unambiguous.
 *   - To combine duplicate hours for display, group by bucketDate and bucketHour.
 *
 * Query patterns:
 *   - Daily totals:        GROUP BY bucketDate
 *   - Hourly breakdowns:  GROUP BY bucketDate, bucketHour
 *   - Precise windows:    filter by bucketStart
 *
 * Entity model:
 *   - entityType: 'target' | 'asin'
 *   - entityId:   targetId or ASIN
 *   - targetMatchType applies only to target rows and is nullable for ASIN rows.
 *
 * =====================================================================================
 */

export const performanceHourly = pgTable(
    'performance_hourly',
    {
        accountId: text('account_id').notNull(),

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(), // UTC
        bucketDate: date('bucket_date').notNull(), // account-local day label
        bucketHour: smallint('bucket_hour').notNull(), // 0–23 (can duplicate on DST)

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(), // 'target' | 'asin' | 'search_term'
        entityId: text('entity_id').notNull(), // targetId, ASIN, or search term
        targetMatchType: text('target_match_type'), // nullable for ASIN and search term rows

        impressions: integer('impressions').notNull(),
        clicks: integer('clicks').notNull(),
        spend: numeric('spend', { precision: 7, scale: 2 }).notNull(),
        sales: numeric('sales', { precision: 10, scale: 2 }).notNull(),
        purchases: integer('purchases').notNull(),
    },
    table => [
        primaryKey({
            columns: [table.accountId, table.bucketStart, table.adId, table.entityType, table.entityId],
        }),

        index('idx_perf_hourly_campaign_time').on(table.campaignId, table.bucketStart),
        index('idx_perf_hourly_adgroup_time').on(table.adGroupId, table.bucketStart),
        index('idx_perf_hourly_ad_time').on(table.adId, table.bucketStart),
        index('idx_perf_hourly_entity_time').on(table.entityType, table.entityId, table.bucketStart),
    ]
);

export const performanceDaily = pgTable(
    'performance_daily',
    {
        accountId: text('account_id').notNull(),

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(), // UTC start-of-day
        bucketDate: date('bucket_date').notNull(), // account-local day label

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(), // 'target' | 'asin' | 'search_term'
        entityId: text('entity_id').notNull(), // targetId, ASIN, or search term
        targetMatchType: text('target_match_type'), // nullable for ASIN and search term rows

        impressions: integer('impressions').notNull(),
        clicks: integer('clicks').notNull(),
        spend: numeric('spend', { precision: 7, scale: 2 }).notNull(),
        sales: numeric('sales', { precision: 10, scale: 2 }).notNull(),
        purchases: integer('purchases').notNull(),
    },
    table => [
        primaryKey({
            columns: [table.accountId, table.bucketDate, table.adId, table.entityType, table.entityId],
        }),

        index('idx_perf_daily_campaign_date').on(table.campaignId, table.bucketDate),
        index('idx_perf_daily_adgroup_date').on(table.adGroupId, table.bucketDate),
        index('idx_perf_daily_ad_date').on(table.adId, table.bucketDate),
        index('idx_perf_daily_entity_date').on(table.entityType, table.entityId, table.bucketDate),
    ]
);

/**
 * Daily Sponsored Products search terms, one row per ad, target and customer search term
 * for one account-local date (ADR 0015). Separate from performance_daily, which keeps its
 * target-only meaning. Amazon names only terms that received clicks; unnamed impressions
 * arrive as the `(Other)` term, and the rare clicked row with no term is stored as `(Unknown)`.
 * Kept 13 months (cleanup-ams-metrics); report metadata uses entity_type 'search_term'.
 */
export const searchTermDaily = pgTable(
    'search_term_daily',
    {
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(), // marketplace of the report-dataset row that produced it
        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(), // UTC start-of-day
        bucketDate: date('bucket_date').notNull(), // account-local day label

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),
        asin: text('asin'), // advertised ASIN of ad_id at parse time
        targetId: text('target_id').notNull(),
        keywordText: text('keyword_text'), // raw target.value from the report
        matchType: text('match_type'), // raw target.matchType from the report
        searchTerm: text('search_term').notNull(),

        impressions: integer('impressions').notNull(),
        clicks: integer('clicks').notNull(),
        spend: numeric('spend', { precision: 10, scale: 2 }).notNull(),
        sales: numeric('sales', { precision: 10, scale: 2 }).notNull(),
        purchases: integer('purchases').notNull(),
    },
    table => [
        primaryKey({
            name: 'search_term_daily_pkey',
            columns: [table.accountId, table.countryCode, table.bucketDate, table.adGroupId, table.adId, table.targetId, table.searchTerm],
        }),
        index('idx_search_term_daily_campaign_date').on(table.campaignId, table.bucketDate),
        index('idx_search_term_daily_adgroup_date').on(table.adGroupId, table.bucketDate),
        index('idx_search_term_daily_asin_date').on(table.asin, table.bucketDate),
        index('idx_search_term_daily_account_term').on(table.accountId, table.countryCode, table.searchTerm),
    ]
);

/**
 * Per-account switch for an optional report source (today only `search_term`). A missing row
 * means the source is enabled. Off stops new planning and report creation for that account's
 * source; in-flight reports still finish. Target reports never consult it.
 */
export const reportSourceControl = pgTable(
    'report_source_control',
    {
        accountId: text('account_id').notNull(), // Amazon ads account id, like report_dataset_metadata.account_id
        entityType: text('entity_type').notNull(),
        enabled: boolean('enabled').notNull().default(true),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [primaryKey({ name: 'report_source_control_pkey', columns: [table.accountId, table.entityType] })]
);

export const performanceMonthly = pgTable(
    'performance_monthly',
    {
        accountId: text('account_id').notNull(),

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(), // UTC start-of-month
        bucketMonth: date('bucket_month').notNull(), // e.g. 2023-12-01

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(), // 'target' | 'asin' | 'search_term'
        entityId: text('entity_id').notNull(), // targetId, ASIN, or search term
        targetMatchType: text('target_match_type'), // nullable for ASIN and search term rows

        impressions: integer('impressions').notNull(),
        clicks: integer('clicks').notNull(),
        spend: numeric('spend', { precision: 7, scale: 2 }).notNull(),
        sales: numeric('sales', { precision: 10, scale: 2 }).notNull(),
        purchases: integer('purchases').notNull(),
    },
    table => [
        primaryKey({
            columns: [table.accountId, table.bucketMonth, table.adId, table.entityType, table.entityId],
        }),

        index('idx_perf_monthly_campaign_month').on(table.campaignId, table.bucketMonth),
        index('idx_perf_monthly_entity_month').on(table.entityType, table.entityId, table.bucketMonth),
    ]
);

export const performanceAnnual = pgTable(
    'performance_annual',
    {
        accountId: text('account_id').notNull(),

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(), // UTC Jan 1
        bucketYear: integer('bucket_year').notNull(), // e.g. 2023

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(), // 'target' | 'asin' | 'search_term'
        entityId: text('entity_id').notNull(), // targetId, ASIN, or search term
        targetMatchType: text('target_match_type'), // nullable for 'target' and 'asin' entities

        impressions: integer('impressions').notNull(),
        clicks: integer('clicks').notNull(),
        spend: numeric('spend', { precision: 7, scale: 2 }).notNull(),
        sales: numeric('sales', { precision: 10, scale: 2 }).notNull(),
        purchases: integer('purchases').notNull(),
    },
    table => [
        primaryKey({
            columns: [table.accountId, table.bucketYear, table.adId, table.entityType, table.entityId],
        }),

        index('idx_perf_annual_campaign_year').on(table.campaignId, table.bucketYear),
        index('idx_perf_annual_entity_year').on(table.entityType, table.entityId, table.bucketYear),
    ]
);

/**
 * ----------------------------------------------------------------------------
 * Marketing Streams
 * ----------------------------------------------------------------------------
 */
export const amsCmCampaigns = pgTable(
    'ams_cm_campaigns',
    {
        datasetId: text('dataset_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        portfolioId: text('portfolio_id'),
        adProduct: text('ad_product').notNull(),
        marketplaceScope: text('marketplace_scope'), // enum: GLOBAL vs SINGLE_MARKETPLACE
        marketplaces: jsonb('marketplaces'), // enum[] - Array of marketplace strings
        name: text('name').notNull(),
        skanAppId: text('skan_app_id'),
        startDateTime: timestamp('start_date_time', { withTimezone: true, mode: 'date' }),
        endDateTime: timestamp('end_date_time', { withTimezone: true, mode: 'date' }),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        targetsAmazonDeal: boolean('targets_amazon_deal'),
        brandId: text('brand_id'), // 16 chars
        costType: text('cost_type'), // enum: CPC / vCPM
        salesChannel: text('sales_channel'), // enum: AMAZON / OFF_AMAZON
        isMultiAdGroupsEnabled: boolean('is_multi_ad_groups_enabled'),
        purchaseOrderNumber: text('purchase_order_number'),
        // Nested objects stored as jsonb
        state: jsonb('state'), // { state: enum, marketplace_settings: [...] }
        status: jsonb('status'), // { delivery_status: enum, delivery_reasons: [], marketplace_settings: [...] }
        tags: jsonb('tags'), // Array of { key: string, value: string }
        budgets: jsonb('budgets'), // Mixed structure - all budget caps and marketplace budget settings
        frequencies: jsonb('frequencies'), // Mixed structure - frequency capping settings
        autoCreationSettings: jsonb('auto_creation_settings'), // { auto_create_targets: boolean }
        optimizations: jsonb('optimizations'), // Mixed structure - bid strategies, goals, budget allocation
        fee: jsonb('fee'), // Mixed structure - third-party fee metadata
        flights: jsonb('flights'), // Mixed structure - flight scheduling and budgets
    },
    table => [primaryKey({ columns: [table.campaignId] })]
);

export const amsCmAdgroups = pgTable(
    'ams_cm_adgroups',
    {
        datasetId: text('dataset_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        adProduct: text('ad_product').notNull(),
        marketplaceScope: text('marketplace_scope'), // enum: Global/single marketplace
        marketplaces: jsonb('marketplaces'), // enum[] - Array of marketplace strings
        name: text('name').notNull(),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        startDateTime: timestamp('start_date_time', { withTimezone: true, mode: 'date' }),
        endDateTime: timestamp('end_date_time', { withTimezone: true, mode: 'date' }),
        inventoryType: text('inventory_type'), // enum: What inventory this ad group can appear on
        creativeRotationType: text('creative_rotation_type'), // enum: RANDOM / WEIGHTED
        purchaseOrderNumber: text('purchase_order_number'),
        advertisedProductCategoryIds: jsonb('advertised_product_category_ids'), // string[] - Product category IDs
        // Nested objects stored as jsonb
        state: jsonb('state'), // { state: enum, marketplace_settings: {...} }
        status: jsonb('status'), // Delivery info - enum
        bid: jsonb('bid'), // { bid: { default_bid, base_bid, currency_code, max_average_bid }, marketplace_settings: {...} }
        optimization: jsonb('optimization'), // { bid_strategy: enum, budget_settings: {...} }
        budgets: jsonb('budgets'), // Budget caps and marketplace budget settings
        pacing: jsonb('pacing'), // Delivery pacing
        frequencies: jsonb('frequencies'), // Frequency caps
        targetingSettings: jsonb('targeting_settings'), // Language, viewability, audience, etc.
        tags: jsonb('tags'), // Array of { key: string, value: string }
        fees: jsonb('fees'), // Fee metadata
    },
    table => [primaryKey({ columns: [table.adGroupId, table.campaignId] })]
);

export const amsCmAds = pgTable(
    'ams_cm_ads',
    {
        datasetId: text('dataset_id').notNull(),
        adId: text('ad_id').notNull(),
        adGroupId: text('ad_group_id'), // Optional - may be missing due to AMS data quality issues
        campaignId: text('campaign_id'), // Optional - may be missing due to AMS data quality issues
        adProduct: text('ad_product').notNull(), // enum: SP / SB / DSP
        marketplaceScope: text('marketplace_scope'), // enum: Global/single marketplace
        marketplaces: jsonb('marketplaces'), // enum[] - Array of marketplace strings
        name: text('name').notNull(),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        adType: text('ad_type'), // enum: VIDEO / COMPONENT / PRODUCT_AD
        // Nested objects stored as jsonb
        state: jsonb('state'), // { state: enum, marketplace_settings: {...} }
        status: jsonb('status'), // { delivery_status: enum, delivery_reasons: enum[], marketplace_settings: {...} }
        creative: jsonb('creative'), // { product_creative: {...} } - Advertised product + headline + store settings
        tags: jsonb('tags'), // Array of { key: string, value: string }
    },
    table => [primaryKey({ columns: [table.adId] })]
);

export const amsCmTargets = pgTable(
    'ams_cm_targets',
    {
        datasetId: text('dataset_id').notNull(),
        targetId: text('target_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        adProduct: text('ad_product').notNull(), // enum: Ad product
        marketplaceScope: text('marketplace_scope'), // enum: Global/single marketplace
        marketplaces: jsonb('marketplaces'), // enum[] - Array of marketplace strings
        negative: boolean('negative'), // Is negative target
        targetLevel: text('target_level'), // enum: CAMPAIGN / AD_GROUP
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        targetType: text('target_type'), // enum: Massive list of target types
        // Nested objects stored as jsonb
        state: jsonb('state'), // { state: enum, marketplace_settings: {...} }
        status: jsonb('status'), // Delivery info - enum
        bid: jsonb('bid'), // { bid: { bid: double, currency_code: enum }, marketplace_settings: {...} }
        targetDetails: jsonb('target_details'), // { keyword_target: { match_type: enum, keyword: {...}, native_language_locale: enum } }
        tags: jsonb('tags'), // Array of { key: string, value: string }
    },
    table => [primaryKey({ columns: [table.targetId] })]
);

export const amsSpTraffic = pgTable(
    'ams_sp_traffic',
    {
        idempotencyId: text('idempotency_id').notNull(),
        datasetId: text('dataset_id').notNull(),
        marketplaceId: text('marketplace_id').notNull(),
        currency: text('currency').notNull(),
        advertiserId: text('advertiser_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),
        keywordId: text('keyword_id').notNull(),
        keywordText: text('keyword_text').notNull(),
        matchType: text('match_type').notNull(),
        placement: text('placement').notNull(),
        timeWindowStart: timestamp('time_window_start', {
            withTimezone: true,
            mode: 'date',
        }).notNull(),
        clicks: bigint('clicks', { mode: 'number' }).notNull(),
        impressions: bigint('impressions', { mode: 'number' }).notNull(),
        cost: doublePrecision('cost').notNull(),
        // When the worker last stored this message; proves Stream data is still arriving.
        receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [
        primaryKey({ columns: [table.idempotencyId] }),
        index('ams_sp_traffic_time_window_start_idx').on(table.timeWindowStart),
        index('ams_sp_traffic_advertiser_received_idx').on(table.advertiserId, table.receivedAt),
    ]
);

export const amsSpConversion = pgTable(
    'ams_sp_conversion',
    {
        idempotencyId: text('idempotency_id').notNull(),
        datasetId: text('dataset_id').notNull(),
        marketplaceId: text('marketplace_id').notNull(),
        currency: text('currency').notNull(),
        advertiserId: text('advertiser_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),
        keywordId: text('keyword_id').notNull(),
        placement: text('placement').notNull(),
        timeWindowStart: timestamp('time_window_start', {
            withTimezone: true,
            mode: 'date',
        }).notNull(),
        attributedConversions1d: bigint('attributed_conversions_1d', { mode: 'number' }),
        attributedConversions7d: bigint('attributed_conversions_7d', { mode: 'number' }),
        attributedConversions14d: bigint('attributed_conversions_14d', { mode: 'number' }),
        attributedConversions30d: bigint('attributed_conversions_30d', { mode: 'number' }),
        attributedConversions1dSameSku: bigint('attributed_conversions_1d_same_sku', {
            mode: 'number',
        }),
        attributedConversions7dSameSku: bigint('attributed_conversions_7d_same_sku', {
            mode: 'number',
        }),
        attributedConversions14dSameSku: bigint('attributed_conversions_14d_same_sku', {
            mode: 'number',
        }),
        attributedConversions30dSameSku: bigint('attributed_conversions_30d_same_sku', {
            mode: 'number',
        }),
        attributedSales1d: doublePrecision('attributed_sales_1d'),
        attributedSales7d: doublePrecision('attributed_sales_7d'),
        attributedSales14d: doublePrecision('attributed_sales_14d'),
        attributedSales30d: doublePrecision('attributed_sales_30d'),
        attributedSales1dSameSku: doublePrecision('attributed_sales_1d_same_sku'),
        attributedSales7dSameSku: doublePrecision('attributed_sales_7d_same_sku'),
        attributedSales14dSameSku: doublePrecision('attributed_sales_14d_same_sku'),
        attributedSales30dSameSku: doublePrecision('attributed_sales_30d_same_sku'),
        attributedUnitsOrdered1d: bigint('attributed_units_ordered_1d', { mode: 'number' }),
        attributedUnitsOrdered7d: bigint('attributed_units_ordered_7d', { mode: 'number' }),
        attributedUnitsOrdered14d: bigint('attributed_units_ordered_14d', { mode: 'number' }),
        attributedUnitsOrdered30d: bigint('attributed_units_ordered_30d', { mode: 'number' }),
        attributedUnitsOrdered1dSameSku: bigint('attributed_units_ordered_1d_same_sku', {
            mode: 'number',
        }),
        attributedUnitsOrdered7dSameSku: bigint('attributed_units_ordered_7d_same_sku', {
            mode: 'number',
        }),
        attributedUnitsOrdered14dSameSku: bigint('attributed_units_ordered_14d_same_sku', {
            mode: 'number',
        }),
        attributedUnitsOrdered30dSameSku: bigint('attributed_units_ordered_30d_same_sku', {
            mode: 'number',
        }),
        // When the worker last stored this message; proves Stream data is still arriving.
        receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [
        primaryKey({ columns: [table.idempotencyId] }),
        index('ams_sp_conversion_time_window_start_idx').on(table.timeWindowStart),
        index('ams_sp_conversion_advertiser_received_idx').on(table.advertiserId, table.receivedAt),
    ]
);

export const amsBudgetUsage = pgTable(
    'ams_budget_usage',
    {
        advertiserId: text('advertiser_id').notNull(),
        marketplaceId: text('marketplace_id').notNull(),
        datasetId: text('dataset_id').notNull(),
        budgetScopeId: text('budget_scope_id').notNull(),
        budgetScopeType: text('budget_scope_type').notNull(),
        advertisingProductType: text('advertising_product_type').notNull(),
        budget: doublePrecision('budget').notNull(),
        budgetUsagePercentage: doublePrecision('budget_usage_percentage').notNull(),
        usageUpdatedTimestamp: timestamp('usage_updated_timestamp', {
            withTimezone: true,
            mode: 'date',
        }).notNull(),
    },
    table => [
        primaryKey({
            columns: [table.advertiserId, table.marketplaceId, table.budgetScopeId, table.usageUpdatedTimestamp],
        }),
    ]
);

export const amsMetrics = pgTable(
    'ams_metrics',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        timestamp: timestamp('timestamp', { withTimezone: true, mode: 'date' }).notNull(),
        entityType: text('entity_type').notNull(), // 'campaign' | 'adGroup' | 'ad' | 'target' | 'spTraffic' | 'spConversion' | 'budgetUsage'
        success: boolean('success').notNull(),
        durationMs: integer('duration_ms').notNull(),
        error: text('error'), // Only populated on failure
    },
    table => [index('ams_metrics_timestamp_idx').on(table.timestamp)]
);

/**
 * ----------------------------------------------------------------------------
 * Amazon Ads API Authentication & Account Management
 * ----------------------------------------------------------------------------
 */
export const advertiserAccount = pgTable(
    'advertiser_account',
    {
        id: uuid('id').primaryKey().defaultRandom(), // Random UUID primary key
        adsAccountId: text('ads_account_id').notNull(), // e.g., "amzn1.ads-account.g.38rle97xonvbq66bhw6gsyl4g"
        accountName: text('account_name').notNull(),
        status: text('status').notNull(), // e.g., "CREATED"
        countryCode: text('country_code').notNull(), // Individual country code (denormalized)
        profileId: text('profile_id'), // Optional profile ID from alternateIds
        entityId: text('entity_id'), // Optional entity ID from alternateIds
        enabled: boolean('enabled').notNull().default(true), // Whether this account is enabled
    },
    table => [
        // Unique constraint to prevent duplicate entries for the same combination
        uniqueIndex('advertiser_account_unique_idx').on(table.adsAccountId, table.countryCode, table.profileId, table.entityId),
        // Unique constraint: adsAccountId + profileId should be unique
        uniqueIndex('advertiser_account_ads_account_id_profile_id_idx').on(table.adsAccountId, table.profileId),
        // Index for querying by adsAccountId
        index('advertiser_account_ads_account_id_idx').on(table.adsAccountId),
    ]
);

/**
 * ----------------------------------------------------------------------------
 * Worker Control
 * ----------------------------------------------------------------------------
 *
 * Worker control table - stores whether the queue processor is enabled
 * This table should only ever have one row (id = 'main')
 */
export const workerControl = pgTable('worker_control', {
    id: text('id').primaryKey().default('main'),
    enabled: boolean('enabled').notNull().default(true),
    messagesPerSecond: bigint('messages_per_second', { mode: 'number' }).notNull().default(0), // max messages per second (0 = unlimited)
    lastPolledAt: timestamp('last_polled_at', {
        withTimezone: true,
        mode: 'date',
    }),
    updatedAt: timestamp('updated_at', {
        withTimezone: true,
        mode: 'date',
    })
        .notNull()
        .defaultNow(),
});

/**
 * ----------------------------------------------------------------------------
 * API Metrics Tracking
 * ----------------------------------------------------------------------------
 *
 * Tracks invocations of external APIs (e.g., Amazon Ads API) for monitoring
 * and analytics purposes. Aggregated by hour for efficient querying.
 */
export const apiMetrics = pgTable(
    'api_metrics',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        apiName: text('api_name').notNull(), // e.g., 'createReport', 'retrieveReport', 'listAdvertiserAccounts'
        region: text('region').notNull(), // e.g., 'na', 'eu', 'fe'
        statusCode: integer('status_code'), // HTTP status code (null if request failed before response)
        success: boolean('success').notNull(), // Whether the request succeeded
        durationMs: integer('duration_ms').notNull(), // Request duration in milliseconds
        attemptCount: integer('attempt_count').notNull().default(1), // Total HTTP attempts, including the initial request
        retryCount: integer('retry_count').notNull().default(0), // Retry attempts after the initial request
        rateLimitCount: integer('rate_limit_count').notNull().default(0), // 429 responses across all attempts
        amazonRetryAfterMs: integer('amazon_retry_after_ms'), // Largest Retry-After value Amazon actually returned
        governorCooldownMs: integer('governor_cooldown_ms'), // Largest effective local cooldown applied
        rateLimitRequestId: text('rate_limit_request_id'), // Amazon request ID from the latest 429
        rateLimitResponseContentType: text('rate_limit_response_content_type'), // Distinguishes API JSON from edge HTML responses
        rateLimitResponseServer: text('rate_limit_response_server'), // Identifies the server layer that issued the latest 429
        queueWaitMs: integer('queue_wait_ms').notNull().default(0), // Total time spent waiting in the API governor
        itemCount: integer('item_count'), // Number of logical items in a batched request
        timestamp: timestamp('timestamp', {
            withTimezone: true,
            mode: 'date',
        }).notNull(), // When the API call was made
        error: text('error'), // Error message if request failed
    },
    table => [
        // Index for querying metrics by API name and time range
        index('api_metrics_api_name_timestamp_idx').on(table.apiName, table.timestamp),
        // Index for querying by timestamp (for time-series queries)
        index('api_metrics_timestamp_idx').on(table.timestamp),
    ]
);

export const apiRateLimitState = pgTable('api_rate_limit_state', {
    key: text('key').primaryKey(),
    cooldownUntil: timestamp('cooldown_until', { withTimezone: true, mode: 'date' }).notNull(),
    lastRateLimitAt: timestamp('last_rate_limit_at', { withTimezone: true, mode: 'date' }).notNull(),
    lastGovernorCooldownMs: integer('last_governor_cooldown_ms').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

/**
 * ----------------------------------------------------------------------------
 * Job Metrics + Events
 * ----------------------------------------------------------------------------
 *
 * Job metrics capture end-to-end metadata for each pg-boss job execution.
 * Events capture user-visible milestones tied to those runs.
 */
export const jobMetrics = pgTable(
    'job_metrics',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        jobName: text('job_name').notNull(),
        bossJobId: text('boss_job_id').notNull(),
        status: text('status').notNull().default('running'), // running, succeeded, failed
        startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
        finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
        error: text('error'),
        input: jsonb('input'),
    },
    table => [index('job_metrics_job_name_started_idx').on(table.jobName, table.startedAt), index('job_metrics_finished_idx').on(table.finishedAt)]
);

export const events = pgTable(
    'events',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        jobMetricId: uuid('job_metric_id')
            .notNull()
            .references(() => jobMetrics.id, { onDelete: 'cascade' }),
        jobName: text('job_name').notNull(),
        accountId: text('account_id'),
        countryCode: text('country_code'),
        outcome: text('outcome').notNull(), // ok, error
        message: text('message'),
        badges: jsonb('badges'),
        payload: jsonb('payload'),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    },
    table => [
        index('events_account_created_idx').on(table.accountId, table.createdAt),
        index('events_job_name_created_idx').on(table.jobName, table.createdAt),
        index('events_created_at_idx').on(table.createdAt),
        index('events_job_metric_idx').on(table.jobMetricId),
    ]
);

/**
 * ----------------------------------------------------------------------------
 * User Account Access
 * ----------------------------------------------------------------------------
 *
 * Links stable Merchbase Users to shared advertiser accounts they can access.
 * A user can access multiple accounts, and an account can be accessed by multiple users.
 */
export const userAccountAccess = pgTable(
    'user_account_access',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        merchbaseUserId: text('merchbase_user_id').notNull(),
        // PRD-185 compatibility bridge for the legacy dashboard and adapters.
        adsAccountId: text('ads_account_id').notNull(),
        advertiserAccountId: uuid('advertiser_account_id')
            .notNull()
            .references(() => advertiserAccount.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at').notNull().defaultNow(),
    },
    table => [
        uniqueIndex('user_account_access_user_account_idx').on(table.merchbaseUserId, table.advertiserAccountId),
        index('user_account_access_user_idx').on(table.merchbaseUserId),
        index('user_account_access_ads_account_idx').on(table.adsAccountId),
    ]
);

/**
 * ----------------------------------------------------------------------------
 * User Preferences
 * ----------------------------------------------------------------------------
 *
 * Stores per-user preferences like last selected account/profile.
 * One row per stable Merchbase User.
 */
export const userPreferences = pgTable('user_preferences', {
    merchbaseUserId: text('merchbase_user_id').primaryKey(),
    selectedAdsAccountId: text('selected_ads_account_id'),
    selectedProfileId: text('selected_profile_id'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

/**
 * ----------------------------------------------------------------------------
 * Merchbase Access Projection
 * ----------------------------------------------------------------------------
 *
 * Verified authority snapshots and local cold-load reconciliation project the
 * shared Access Profile into this product database. The event table makes
 * deliveries idempotent; the projection source timestamp is monotonic.
 */
export const accessProjectionEvent = pgTable(
    'access_projection_event',
    {
        eventId: text('event_id').primaryKey(),
        issuer: text('issuer').notNull(),
        subject: text('subject').notNull(),
        sourceUpdatedAt: bigint('source_updated_at', { mode: 'number' }).notNull(),
        receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    },
    table => [index('access_projection_event_identity_idx').on(table.issuer, table.subject, table.receivedAt)]
);

export const accessProjection = pgTable(
    'access_projection',
    {
        issuer: text('issuer').notNull(),
        subject: text('subject').notNull(),
        state: text('state', { enum: ['active', 'tombstone'] }).notNull(),
        merchbaseUserId: text('merchbase_user_id'),
        access: text('access', { enum: ['granted', 'not_granted'] }),
        accessValidUntil: bigint('access_valid_until', { mode: 'number' }),
        sourceUpdatedAt: bigint('source_updated_at', { mode: 'number' }).notNull(),
        lastEventId: text('last_event_id').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        primaryKey({ columns: [table.issuer, table.subject], name: 'access_projection_issuer_subject_pk' }),
        index('access_projection_merchbase_user_idx').on(table.merchbaseUserId, table.sourceUpdatedAt),
    ]
);
