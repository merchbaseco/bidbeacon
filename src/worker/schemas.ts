import { z } from 'zod';

// WARNING: Keep these schemas loose. Entity messages break Amazon's published schema, and a rejected message ends up in the dead-letter queue.
const baseAmsPayloadSchema = z.object({
    dataset_id: z.string(),
});

export const spTrafficSchema = baseAmsPayloadSchema
    .extend({
        idempotency_id: z.string(),
        dataset_id: z.string(),
        marketplace_id: z.string(),
        currency: z.string(),
        advertiser_id: z.string(),
        campaign_id: z.string(),
        ad_group_id: z.string(),
        ad_id: z.string(),
        keyword_id: z.string(),
        keyword_text: z.string(),
        match_type: z.string(),
        placement: z.string(),
        time_window_start: z.string(),
        clicks: z.number().int(),
        impressions: z.number().int(),
        cost: z.number(),
    })
    .passthrough();

export const spConversionSchema = baseAmsPayloadSchema
    .extend({
        idempotency_id: z.string(),
        dataset_id: z.string(),
        marketplace_id: z.string(),
        currency: z.string(),
        advertiser_id: z.string(),
        campaign_id: z.string(),
        ad_group_id: z.string(),
        ad_id: z.string(),
        keyword_id: z.string(),
        placement: z.string(),
        time_window_start: z.string(),
        attributed_conversions_1d: z.number().int().optional(),
        attributed_conversions_7d: z.number().int().optional(),
        attributed_conversions_14d: z.number().int().optional(),
        attributed_conversions_30d: z.number().int().optional(),
        attributed_conversions_1d_same_sku: z.number().int().optional(),
        attributed_conversions_7d_same_sku: z.number().int().optional(),
        attributed_conversions_14d_same_sku: z.number().int().optional(),
        attributed_conversions_30d_same_sku: z.number().int().optional(),
        attributed_sales_1d: z.number().optional(),
        attributed_sales_7d: z.number().optional(),
        attributed_sales_14d: z.number().optional(),
        attributed_sales_30d: z.number().optional(),
        attributed_sales_1d_same_sku: z.number().optional(),
        attributed_sales_7d_same_sku: z.number().optional(),
        attributed_sales_14d_same_sku: z.number().optional(),
        attributed_sales_30d_same_sku: z.number().optional(),
        attributed_units_ordered_1d: z.number().int().optional(),
        attributed_units_ordered_7d: z.number().int().optional(),
        attributed_units_ordered_14d: z.number().int().optional(),
        attributed_units_ordered_30d: z.number().int().optional(),
        attributed_units_ordered_1d_same_sku: z.number().int().optional(),
        attributed_units_ordered_7d_same_sku: z.number().int().optional(),
        attributed_units_ordered_14d_same_sku: z.number().int().optional(),
        attributed_units_ordered_30d_same_sku: z.number().int().optional(),
    })
    .passthrough();

export const budgetUsageSchema = baseAmsPayloadSchema
    .extend({
        dataset_id: z.string(),
        advertiser_id: z.string(),
        marketplace_id: z.string(),
        budget_scope_id: z.string(),
        budget_scope_type: z.string(),
        advertising_product_type: z.string(),
        budget: z.number(),
        budget_usage_percentage: z.number().min(0),
        usage_updated_timestamp: z.string(),
    })
    .passthrough();

export const campaignSchema = baseAmsPayloadSchema
    .extend({
        dataset_id: z.string(),
        campaign_id: z.string(),
        portfolio_id: z.string().optional(),
        ad_product: z.string(),
        marketplace_scope: z.string().optional(),
        marketplaces: z.array(z.string()).optional(),
        name: z.string(),
        skan_app_id: z.string().optional(),
        start_date_time: z.string().optional(),
        end_date_time: z.string().optional(),
        creation_date_time: z.string().optional(),
        last_updated_date_time: z.string().optional(),
        targets_amazon_deal: z.boolean().optional(),
        brand_id: z.string().optional(),
        cost_type: z.string().optional(),
        sales_channel: z.string().optional(),
        is_multi_ad_groups_enabled: z.boolean().optional(),
        purchase_order_number: z.string().optional(),
        state: z
            .union([
                z.string(),
                z.object({
                    state: z.string().optional(),
                    marketplace_settings: z
                        .array(
                            z.object({
                                marketplace: z.string().optional(),
                                state: z.string().optional(),
                            })
                        )
                        .optional(),
                }),
            ])
            .optional(),
        status: z
            .object({
                delivery_status: z.string().optional(),
                delivery_reasons: z.array(z.string()).nullable().optional(),
                marketplace_settings: z
                    .array(
                        z.object({
                            marketplace: z.string().optional(),
                            delivery_status: z.string().optional(),
                            delivery_reasons: z.array(z.string()).optional(),
                        })
                    )
                    .optional(),
            })
            .optional(),
        tags: z
            .array(
                z.object({
                    key: z.string(),
                    value: z.string(),
                })
            )
            .optional(),
        budgets: z.union([z.record(z.unknown()), z.array(z.unknown())]).optional(),
        frequencies: z.record(z.unknown()).optional(),
        auto_creation_settings: z
            .object({
                auto_create_targets: z.boolean().optional(),
            })
            .optional(),
        optimizations: z.record(z.unknown()).optional(),
        fee: z.record(z.unknown()).optional(),
        flights: z.record(z.unknown()).optional(),
    })
    .passthrough();

export const adGroupSchema = baseAmsPayloadSchema
    .extend({
        dataset_id: z.string(),
        ad_group_id: z.string(),
        campaign_id: z.string(),
        ad_product: z.string(),
        marketplace_scope: z.string().optional(),
        marketplaces: z.array(z.string()).optional(),
        name: z.string(),
        creation_date_time: z.string().optional(),
        last_updated_date_time: z.string().optional(),
        start_date_time: z.string().optional(),
        end_date_time: z.string().optional(),
        inventory_type: z.string().optional(),
        creative_rotation_type: z.string().optional(),
        purchase_order_number: z.string().optional(),
        advertised_product_category_ids: z.array(z.string()).optional(),
        state: z
            .union([
                z.string(),
                z.object({
                    state: z.string().optional(),
                    marketplace_settings: z
                        .array(
                            z.object({
                                marketplace: z.string().optional(),
                                state: z.string().optional(),
                            })
                        )
                        .optional(),
                }),
            ])
            .optional(),
        status: z.record(z.unknown()).optional(),
        bid: z
            .object({
                bid: z
                    .object({
                        default_bid: z.number().optional(),
                        base_bid: z.number().optional(),
                        currency_code: z.string().optional(),
                        max_average_bid: z.number().optional(),
                    })
                    .optional(),
                marketplace_settings: z.record(z.unknown()).optional(),
            })
            .optional(),
        optimization: z
            .object({
                bid_strategy: z.string().optional(),
                budget_settings: z.record(z.unknown()).optional(),
            })
            .optional(),
        budgets: z.record(z.unknown()).optional(),
        pacing: z.record(z.unknown()).optional(),
        frequencies: z.record(z.unknown()).optional(),
        targeting_settings: z.record(z.unknown()).optional(),
        tags: z
            .array(
                z.object({
                    key: z.string(),
                    value: z.string(),
                })
            )
            .optional(),
        fees: z.record(z.unknown()).optional(),
    })
    .passthrough();

export const adSchema = baseAmsPayloadSchema
    .extend({
        dataset_id: z.string(),
        ad_id: z.string(),
        ad_group_id: z.string().optional(),
        campaign_id: z.string().optional(),
        ad_product: z.string(),
        marketplace_scope: z.string().optional(),
        marketplaces: z.array(z.string()).optional(),
        name: z.string().optional(),
        creation_date_time: z.string().optional(),
        last_updated_date_time: z.string().optional(),
        ad_type: z.string().optional(),
        state: z
            .union([
                z.string(),
                z.object({
                    state: z.string().optional(),
                    marketplace_settings: z
                        .array(
                            z.object({
                                marketplace: z.string().optional(),
                                state: z.string().optional(),
                            })
                        )
                        .optional(),
                }),
            ])
            .optional(),
        status: z
            .object({
                delivery_status: z.string().nullable().optional(),
                delivery_reasons: z.array(z.string()).nullable().optional(),
                marketplace_settings: z.union([z.record(z.unknown()), z.array(z.unknown())]).optional(),
            })
            .optional(),
        creative: z
            .object({
                product_creative: z.record(z.unknown()).optional(),
            })
            .optional(),
        tags: z
            .array(
                z.object({
                    key: z.string(),
                    value: z.string(),
                })
            )
            .optional(),
    })
    .passthrough();

export const targetSchema = baseAmsPayloadSchema
    .extend({
        dataset_id: z.string(),
        target_id: z.string(),
        ad_group_id: z.string(),
        campaign_id: z.string(),
        ad_product: z.string(),
        marketplace_scope: z.string().optional(),
        marketplaces: z.array(z.string()).optional(),
        negative: z.boolean().optional(),
        target_level: z.string().optional(),
        creation_date_time: z.string().optional(),
        last_updated_date_time: z.string().optional(),
        target_type: z.string().optional(),
        state: z
            .union([
                z.string(),
                z.object({
                    state: z.string().optional(),
                    marketplace_settings: z
                        .array(
                            z.object({
                                marketplace: z.string().optional(),
                                state: z.string().optional(),
                            })
                        )
                        .optional(),
                }),
            ])
            .optional(),
        status: z.record(z.unknown()).optional(),
        bid: z
            .object({
                bid: z
                    .union([
                        z.number(),
                        z.object({
                            bid: z.number().optional(),
                            currency_code: z.string().optional(),
                        }),
                    ])
                    .optional(),
                marketplace_settings: z.union([z.record(z.unknown()), z.array(z.unknown())]).optional(),
            })
            .optional(),
        target_details: z
            .object({
                keyword_target: z
                    .object({
                        match_type: z.string().optional(),
                        keyword: z.record(z.unknown()).optional(),
                        native_language_locale: z.string().optional(),
                    })
                    .optional(),
            })
            .optional(),
        tags: z
            .array(
                z.object({
                    key: z.string(),
                    value: z.string(),
                })
            )
            .optional(),
    })
    .passthrough();
