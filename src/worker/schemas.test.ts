import { describe, expect, it } from 'vitest';
import { buildTrafficMessage } from '@/operations/testing/stream-fixtures';
import { adGroupSchema, adSchema, budgetUsageSchema, campaignSchema, spTrafficSchema, targetSchema } from './schemas';

const shared = {
    advertiser_id: 'ENTITYTEST0000001',
    marketplace_id: 'ATVPDKIKX0DER',
    marketplaces: ['US'],
    marketplace_scope: 'SINGLE_MARKETPLACE',
    ad_product: 'SPONSORED_PRODUCTS',
    creation_date_time: '2026-08-01T02:05Z',
    last_updated_date_time: '2026-08-04T16:46Z',
    state: 'ENABLED',
};
const campaign = { ...shared, dataset_id: 'ads-campaign-management-campaigns', campaign_id: '100000000000001', name: 'Test campaign', tags: [] };
const adGroup = { ...shared, dataset_id: 'ads-campaign-management-adgroups', campaign_id: '100000000000001', ad_group_id: '200000000000001', name: 'Test ad group' };
const ad = { ...shared, dataset_id: 'ads-campaign-management-ads', ad_id: '300000000000001', ad_type: 'PRODUCT_AD' };
const target = { ...shared, dataset_id: 'ads-campaign-management-targets', campaign_id: '100000000000001', ad_group_id: '200000000000001', target_id: '400000000000001' };
const budgetUsage = {
    advertiser_id: 'ENTITYTEST0000001',
    marketplace_id: 'ATVPDKIKX0DER',
    dataset_id: 'budget-usage',
    budget_scope_id: '100000000000001',
    budget_scope_type: 'CAMPAIGN',
    advertising_product_type: 'SP',
    budget: 10,
    budget_usage_percentage: 137.5,
    usage_updated_timestamp: '2026-08-04T16:46:10.000Z',
};
const stateObject = { state: 'PAUSED', marketplace_settings: [{ marketplace: 'US', state: 'PAUSED' }] };

describe('Marketing Stream messages', () => {
    it.each([
        ['a campaign without account_id and version, with tags as an empty list', campaignSchema, campaign],
        ['a campaign with null delivery reasons', campaignSchema, { ...campaign, status: { delivery_status: 'DELIVERING', delivery_reasons: null } }],
        ['budget usage above 100%', budgetUsageSchema, budgetUsage],
        ['a campaign state object', campaignSchema, { ...campaign, state: stateObject }],
        ['an ad group state string', adGroupSchema, adGroup],
        ['an ad group state object', adGroupSchema, { ...adGroup, state: stateObject }],
        ['an ad without a name, campaign id or ad group id', adSchema, ad],
        ['an ad state object', adSchema, { ...ad, state: stateObject }],
        ['an ad with a null delivery status', adSchema, { ...ad, status: { marketplace_settings: [], delivery_reasons: ['OTHER'], delivery_status: null } }],
        ['an ad with null delivery reasons', adSchema, { ...ad, status: { delivery_status: 'DELIVERING', delivery_reasons: null } }],
        ['a target state object', targetSchema, { ...target, state: stateObject }],
        ['a target bid number', targetSchema, { ...target, bid: { bid: 0.45, marketplace_settings: [] } }],
        ['a target bid object', targetSchema, { ...target, bid: { bid: { bid: 0.45, currency_code: 'USD' } } }],
        ['negative traffic deltas', spTrafficSchema, buildTrafficMessage({ impressions: -12, clicks: -1, cost: -0.45 })],
    ])('accepts %s and keeps its values', (_label, schema, message) => {
        expect(schema.safeParse(message)).toEqual({ success: true, data: message });
    });
});
