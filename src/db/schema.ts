import { bigint, boolean, date, doublePrecision, index, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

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
        endDate: date('end_date'),
        targetingSettings: text('targeting_settings').notNull(),
        bidStrategy: text('bid_strategy'),
        placementBidAdjustments: jsonb('placement_bid_adjustments'),
        budgetType: text('budget_type'),
        budgetPeriod: text('budget_period'),
        budgetAmount: numeric('budget_amount', { precision: 6, scale: 2 }),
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
        bidAmount: numeric('bid_amount', { precision: 4, scale: 2 }),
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
        deliveryStatus: text('delivery_status').notNull(),
        productAsin: text('product_asin'),
        creationDateTime: timestamp('creation_date_time').notNull(),
        lastUpdatedDateTime: timestamp('last_updated_date_time').notNull(),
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
        adGroupId: text('ad_group_id'),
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

export const entityChangeHistory = pgTable(
    'entity_change_history',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        accountId: text('account_id').notNull(),
        countryCode: text('country_code'),
        localDate: date('local_date').notNull(),
        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        eventType: text('event_type').notNull(),
        fieldName: text('field_name').notNull(),
        previousValue: text('previous_value'),
        newValue: text('new_value'),
        changedAt: timestamp('changed_at', { withTimezone: true, mode: 'date' }).notNull(),
        source: text('source').notNull(),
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

export const accountDatasetMetadata = pgTable(
    'account_dataset_metadata',
    {
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        lastSyncStarted: timestamp('last_sync_started', { withTimezone: false, mode: 'date' }),
        lastSyncCompleted: timestamp('last_sync_completed', { withTimezone: false, mode: 'date' }),
        campaignsCount: integer('campaigns_count'),
        adGroupsCount: integer('ad_groups_count'),
        adsCount: integer('ads_count'),
        targetsCount: integer('targets_count'),
        error: text('error'),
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

export const reportDatasetMetadata = pgTable(
    'report_dataset_metadata',
    {
        uid: uuid('uid').primaryKey().defaultRandom(),
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        periodStart: timestamp('period_start', { withTimezone: true, mode: 'date' }).notNull(),
        aggregation: text('aggregation').notNull(),
        entityType: text('entity_type').notNull(),

        status: text('status').notNull(),
        refreshing: boolean('refreshing').notNull().default(false),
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

export const performanceHourly = pgTable(
    'performance_hourly',
    {
        accountId: text('account_id').notNull(),

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(),
        bucketDate: date('bucket_date').notNull(),
        bucketHour: smallint('bucket_hour').notNull(),

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        targetMatchType: text('target_match_type'),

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

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(),
        bucketDate: date('bucket_date').notNull(),

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        targetMatchType: text('target_match_type'),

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

export const searchTermDaily = pgTable(
    'search_term_daily',
    {
        accountId: text('account_id').notNull(),
        countryCode: text('country_code').notNull(),
        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(),
        bucketDate: date('bucket_date').notNull(),

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),
        asin: text('asin'),
        targetId: text('target_id').notNull(),
        keywordText: text('keyword_text'),
        matchType: text('match_type'),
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

export const reportSourceControl = pgTable(
    'report_source_control',
    {
        accountId: text('account_id').notNull(),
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

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(),
        bucketMonth: date('bucket_month').notNull(),

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        targetMatchType: text('target_match_type'),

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

        bucketStart: timestamp('bucket_start', { withTimezone: true, mode: 'date' }).notNull(),
        bucketYear: integer('bucket_year').notNull(),

        campaignId: text('campaign_id').notNull(),
        adGroupId: text('ad_group_id').notNull(),
        adId: text('ad_id').notNull(),

        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        targetMatchType: text('target_match_type'),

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

export const amsCmCampaigns = pgTable(
    'ams_cm_campaigns',
    {
        datasetId: text('dataset_id').notNull(),
        campaignId: text('campaign_id').notNull(),
        portfolioId: text('portfolio_id'),
        adProduct: text('ad_product').notNull(),
        marketplaceScope: text('marketplace_scope'),
        marketplaces: jsonb('marketplaces'),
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
        brandId: text('brand_id'),
        costType: text('cost_type'),
        salesChannel: text('sales_channel'),
        isMultiAdGroupsEnabled: boolean('is_multi_ad_groups_enabled'),
        purchaseOrderNumber: text('purchase_order_number'),
        state: jsonb('state'),
        status: jsonb('status'),
        tags: jsonb('tags'),
        budgets: jsonb('budgets'),
        frequencies: jsonb('frequencies'),
        autoCreationSettings: jsonb('auto_creation_settings'),
        optimizations: jsonb('optimizations'),
        fee: jsonb('fee'),
        flights: jsonb('flights'),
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
        marketplaceScope: text('marketplace_scope'),
        marketplaces: jsonb('marketplaces'),
        name: text('name').notNull(),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        startDateTime: timestamp('start_date_time', { withTimezone: true, mode: 'date' }),
        endDateTime: timestamp('end_date_time', { withTimezone: true, mode: 'date' }),
        inventoryType: text('inventory_type'),
        creativeRotationType: text('creative_rotation_type'),
        purchaseOrderNumber: text('purchase_order_number'),
        advertisedProductCategoryIds: jsonb('advertised_product_category_ids'),
        state: jsonb('state'),
        status: jsonb('status'),
        bid: jsonb('bid'),
        optimization: jsonb('optimization'),
        budgets: jsonb('budgets'),
        pacing: jsonb('pacing'),
        frequencies: jsonb('frequencies'),
        targetingSettings: jsonb('targeting_settings'),
        tags: jsonb('tags'),
        fees: jsonb('fees'),
    },
    table => [primaryKey({ columns: [table.adGroupId, table.campaignId] })]
);

export const amsCmAds = pgTable(
    'ams_cm_ads',
    {
        datasetId: text('dataset_id').notNull(),
        adId: text('ad_id').notNull(),
        adGroupId: text('ad_group_id'),
        campaignId: text('campaign_id'),
        adProduct: text('ad_product').notNull(),
        marketplaceScope: text('marketplace_scope'),
        marketplaces: jsonb('marketplaces'),
        name: text('name').notNull(),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        adType: text('ad_type'),
        state: jsonb('state'),
        status: jsonb('status'),
        creative: jsonb('creative'),
        tags: jsonb('tags'),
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
        adProduct: text('ad_product').notNull(),
        marketplaceScope: text('marketplace_scope'),
        marketplaces: jsonb('marketplaces'),
        negative: boolean('negative'),
        targetLevel: text('target_level'),
        creationDateTime: timestamp('creation_date_time', { withTimezone: true, mode: 'date' }),
        lastUpdatedDateTime: timestamp('last_updated_date_time', {
            withTimezone: true,
            mode: 'date',
        }),
        targetType: text('target_type'),
        state: jsonb('state'),
        status: jsonb('status'),
        bid: jsonb('bid'),
        targetDetails: jsonb('target_details'),
        tags: jsonb('tags'),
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
        entityType: text('entity_type').notNull(),
        success: boolean('success').notNull(),
        durationMs: integer('duration_ms').notNull(),
        error: text('error'),
    },
    table => [index('ams_metrics_timestamp_idx').on(table.timestamp)]
);

export const advertiserAccount = pgTable(
    'advertiser_account',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        adsAccountId: text('ads_account_id').notNull(),
        accountName: text('account_name').notNull(),
        status: text('status').notNull(),
        countryCode: text('country_code').notNull(),
        profileId: text('profile_id'),
        entityId: text('entity_id'),
        enabled: boolean('enabled').notNull().default(true),
    },
    table => [
        uniqueIndex('advertiser_account_unique_idx').on(table.adsAccountId, table.countryCode, table.profileId, table.entityId),
        uniqueIndex('advertiser_account_ads_account_id_profile_id_idx').on(table.adsAccountId, table.profileId),
        index('advertiser_account_ads_account_id_idx').on(table.adsAccountId),
    ]
);

export const workerControl = pgTable('worker_control', {
    id: text('id').primaryKey().default('main'),
    enabled: boolean('enabled').notNull().default(true),
    messagesPerSecond: bigint('messages_per_second', { mode: 'number' }).notNull().default(0),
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

export const apiMetrics = pgTable(
    'api_metrics',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        apiName: text('api_name').notNull(),
        region: text('region').notNull(),
        statusCode: integer('status_code'),
        success: boolean('success').notNull(),
        durationMs: integer('duration_ms').notNull(),
        attemptCount: integer('attempt_count').notNull().default(1),
        retryCount: integer('retry_count').notNull().default(0),
        rateLimitCount: integer('rate_limit_count').notNull().default(0),
        amazonRetryAfterMs: integer('amazon_retry_after_ms'),
        governorCooldownMs: integer('governor_cooldown_ms'),
        rateLimitRequestId: text('rate_limit_request_id'),
        rateLimitResponseContentType: text('rate_limit_response_content_type'),
        rateLimitResponseServer: text('rate_limit_response_server'),
        queueWaitMs: integer('queue_wait_ms').notNull().default(0),
        itemCount: integer('item_count'),
        timestamp: timestamp('timestamp', {
            withTimezone: true,
            mode: 'date',
        }).notNull(),
        error: text('error'),
    },
    table => [index('api_metrics_api_name_timestamp_idx').on(table.apiName, table.timestamp), index('api_metrics_timestamp_idx').on(table.timestamp)]
);

export const apiRateLimitState = pgTable('api_rate_limit_state', {
    key: text('key').primaryKey(),
    cooldownUntil: timestamp('cooldown_until', { withTimezone: true, mode: 'date' }).notNull(),
    lastRateLimitAt: timestamp('last_rate_limit_at', { withTimezone: true, mode: 'date' }).notNull(),
    lastGovernorCooldownMs: integer('last_governor_cooldown_ms').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const jobMetrics = pgTable(
    'job_metrics',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        jobName: text('job_name').notNull(),
        bossJobId: text('boss_job_id').notNull(),
        status: text('status').notNull().default('running'),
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
        outcome: text('outcome').notNull(),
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

export const userAccountAccess = pgTable(
    'user_account_access',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        merchbaseUserId: text('merchbase_user_id').notNull(),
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

export const userPreferences = pgTable('user_preferences', {
    merchbaseUserId: text('merchbase_user_id').primaryKey(),
    selectedAdsAccountId: text('selected_ads_account_id'),
    selectedProfileId: text('selected_profile_id'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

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
