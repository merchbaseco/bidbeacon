const streamKeys = {
    marketplace_id: 'ATVPDKIKX0DER',
    currency: 'USD',
    advertiser_id: 'ENTITYTEST0000001',
    campaign_id: '100000000000001',
    ad_group_id: '200000000000001',
    ad_id: '300000000000001',
    keyword_id: '400000000000001',
    placement: 'Top of Search on-Amazon',
    time_window_start: '2026-08-05T16:00:00.000Z',
};

export const buildTrafficMessage = (overrides: Record<string, unknown> = {}) => ({
    ...streamKeys,
    idempotency_id: 'test-traffic-1',
    dataset_id: 'sp-traffic',
    keyword_text: 'deck the palms',
    match_type: 'EXACT',
    impressions: 100,
    clicks: 5,
    cost: 2.5,
    ...overrides,
});

export const buildConversionMessage = (overrides: Record<string, unknown> = {}) => ({
    ...streamKeys,
    idempotency_id: 'test-conversion-1',
    dataset_id: 'sp-conversion',
    attributed_conversions_14d: 1,
    attributed_sales_14d: 19.99,
    ...overrides,
});
