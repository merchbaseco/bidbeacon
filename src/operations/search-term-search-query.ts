import { type SQL, sql } from 'drizzle-orm';
import { adGroup, campaign, searchTermDaily, target } from '@/db/schema';
import { OTHER_SEARCH_TERM, UNKNOWN_SEARCH_TERM } from '@/lib/search-terms/search-term-values';
import type { OperationContext } from './operation-context';
import { getSearchField } from './search-field-registry';
import type { SearchMetricTotals } from './search-metrics';
import type { SearchFilter, SearchFilterValue, SearchOrder, SearchPlan } from './search-planner';
import type { SearchRow } from './search-query';

export type SearchTermSearchPage = {
    rows: SearchRow[];
    hasNextPage: boolean;
    totals: SearchMetricTotals;
};

/**
 * Search-term rows: one customer search term under one ad and one target in one marketplace,
 * with metrics summed over the requested date range (ADR 0015). Aggregation, filtering,
 * ordering, keyset continuation, the page limit, and the filtered-result summary all run in
 * Postgres, so a page never pulls the whole range into the process. Ancestor names and target
 * settings come from the current entity tables; a row whose entities are no longer synced
 * still returns its IDs and metrics.
 */
export const querySearchTermSearchPage = async (
    context: OperationContext,
    account: { adsAccountId: string; countryCode: string },
    plan: SearchPlan,
    boundary: readonly unknown[] | undefined
): Promise<SearchTermSearchPage> => {
    const rowsCte = buildRowsCte(account, plan);
    const filterCondition = joinAnd(plan.filters.map(buildFilterCondition));
    const keysetCondition = boundary ? buildKeysetCondition(plan.orderBy, boundary, 0) : sql`TRUE`;
    const orderBy = sql.join(
        plan.orderBy.map(order => sql`${column(order.field)}${isTextField(order.field) ? sql` COLLATE "C"` : sql``} ${order.direction === 'asc' ? sql`ASC` : sql`DESC`} NULLS LAST`),
        sql`, `
    );

    const [pageResult, summaryResult] = await Promise.all([
        context.db.execute(sql`${rowsCte} SELECT * FROM search_term_rows WHERE ${filterCondition} AND ${keysetCondition} ORDER BY ${orderBy} LIMIT ${plan.limit + 1}`),
        context.db.execute(sql`${rowsCte}
            SELECT
                coalesce(sum("metrics.impressions"), 0)::bigint AS impressions,
                coalesce(sum("metrics.clicks"), 0)::bigint AS clicks,
                coalesce(sum(raw_spend), 0) AS spend,
                coalesce(sum("metrics.orders"), 0)::bigint AS orders,
                coalesce(sum(raw_sales), 0) AS sales
            FROM search_term_rows WHERE ${filterCondition}`),
    ]);

    const pageRows = readRows(pageResult);
    const summary = readRows(summaryResult)[0] ?? {};
    return {
        rows: pageRows.slice(0, plan.limit).map(toSearchRow),
        hasNextPage: pageRows.length > plan.limit,
        totals: {
            impressions: Number(summary.impressions ?? 0),
            clicks: Number(summary.clicks ?? 0),
            spend: Number(summary.spend ?? 0),
            orders: Number(summary.orders ?? 0),
            sales: Number(summary.sales ?? 0),
        },
    };
};

const OUTPUT_FIELDS = [
    'searchTerm.text',
    'searchTerm.type',
    'ad.id',
    'ad.asin',
    'target.id',
    'target.type',
    'target.keyword',
    'target.asin',
    'target.matchType',
    'adGroup.id',
    'adGroup.name',
    'campaign.id',
    'campaign.name',
    'campaign.targetingMode',
    'metrics.impressions',
    'metrics.clicks',
    'metrics.spend',
    'metrics.orders',
    'metrics.sales',
    'metrics.acos',
    'metrics.cpc',
    'metrics.ctr',
    'metrics.roas',
    'metrics.cvr',
] as const;

const buildRowsCte = (account: { adsAccountId: string; countryCode: string }, plan: SearchPlan): SQL => {
    const pushdowns = plan.filters.flatMap(buildPushdownCondition);
    const archiveFilter = joinAnd([
        sql`${searchTermDaily.accountId} = ${account.adsAccountId}`,
        sql`${searchTermDaily.countryCode} = ${account.countryCode}`,
        sql`${searchTermDaily.bucketDate} >= ${plan.dateRange?.startDate ?? ''}::date`,
        sql`${searchTermDaily.bucketDate} <= ${plan.dateRange?.endDate ?? ''}::date`,
        ...pushdowns,
    ]);

    return sql`
        WITH search_term_totals AS (
            SELECT
                ${searchTermDaily.adId} AS ad_id,
                ${searchTermDaily.targetId} AS target_id,
                ${searchTermDaily.searchTerm} AS search_term,
                ${searchTermDaily.adGroupId} AS ad_group_id,
                ${searchTermDaily.campaignId} AS campaign_id,
                max(${searchTermDaily.asin}) AS asin,
                max(${searchTermDaily.matchType}) AS report_match_type,
                sum(${searchTermDaily.impressions})::bigint AS impressions,
                sum(${searchTermDaily.clicks})::bigint AS clicks,
                sum(${searchTermDaily.spend}) AS spend,
                sum(${searchTermDaily.purchases})::bigint AS orders,
                sum(${searchTermDaily.sales}) AS sales
            FROM ${searchTermDaily}
            WHERE ${archiveFilter}
            GROUP BY 1, 2, 3, 4, 5
        ),
        search_term_joined AS (
            SELECT
                totals.*,
                ${adGroup.name} AS ad_group_name,
                ${campaign.campaignId} AS joined_campaign_id,
                ${campaign.name} AS campaign_name,
                upper(${campaign.targetingSettings}) AS targeting_settings,
                ${target.targetKeyword} AS target_keyword,
                ${target.targetAsin} AS target_asin,
                ${target.targetMatchType} AS target_match_type,
                CASE
                    WHEN ${target.targetId} IS NULL THEN NULL
                    WHEN upper(${target.targetType}) LIKE 'AUTO%' THEN 'AUTO'
                    WHEN ${target.targetAsin} IS NOT NULL OR upper(${target.targetType}) LIKE 'PRODUCT%' OR upper(${target.targetType}) LIKE '%ASIN%' THEN 'PRODUCT'
                    ELSE 'KEYWORD'
                END AS target_type
            FROM search_term_totals AS totals
            LEFT JOIN ${campaign}
                ON ${campaign.campaignId} = totals.campaign_id
                AND ${campaign.accountId} = ${account.adsAccountId}
                AND ${campaign.countryCode} = ${account.countryCode}
                AND ${campaign.adProduct} = 'SPONSORED_PRODUCTS'
            LEFT JOIN ${adGroup}
                ON ${adGroup.adGroupId} = totals.ad_group_id
                AND ${adGroup.campaignId} = totals.campaign_id
                AND ${adGroup.adProduct} = 'SPONSORED_PRODUCTS'
            LEFT JOIN ${target}
                ON ${target.targetId} = totals.target_id
                AND ${target.campaignId} = totals.campaign_id
                AND ${target.adProduct} = 'SPONSORED_PRODUCTS'
        ),
        search_term_rows AS (
            SELECT
                search_term AS "searchTerm.text",
                CASE
                    WHEN search_term = ${OTHER_SEARCH_TERM} THEN 'OTHER'
                    WHEN search_term = ${UNKNOWN_SEARCH_TERM} THEN 'UNKNOWN'
                    WHEN search_term ~* '^b0[0-9a-z]{8}$' THEN 'ASIN'
                    ELSE 'KEYWORD'
                END AS "searchTerm.type",
                ad_id AS "ad.id",
                asin AS "ad.asin",
                target_id AS "target.id",
                target_type AS "target.type",
                CASE WHEN target_type = 'KEYWORD' THEN target_keyword END AS "target.keyword",
                CASE WHEN target_type = 'PRODUCT' THEN target_asin END AS "target.asin",
                coalesce(target_match_type, report_match_type) AS "target.matchType",
                ad_group_id AS "adGroup.id",
                ad_group_name AS "adGroup.name",
                campaign_id AS "campaign.id",
                campaign_name AS "campaign.name",
                CASE
                    WHEN joined_campaign_id IS NULL THEN NULL
                    WHEN targeting_settings IN ('AUTO', 'MANUAL_KEYWORD', 'MANUAL_PRODUCT') THEN targeting_settings
                    WHEN targeting_settings = 'MANUAL' AND target_type = 'KEYWORD' THEN 'MANUAL_KEYWORD'
                    WHEN targeting_settings = 'MANUAL' AND target_type = 'PRODUCT' THEN 'MANUAL_PRODUCT'
                    ELSE NULL
                END AS "campaign.targetingMode",
                impressions AS "metrics.impressions",
                clicks AS "metrics.clicks",
                round(spend, 2) AS "metrics.spend",
                orders AS "metrics.orders",
                round(sales, 2) AS "metrics.sales",
                CASE WHEN sales = 0 THEN NULL ELSE round(spend / sales * 100, 2) END AS "metrics.acos",
                CASE WHEN clicks = 0 THEN NULL ELSE round(spend / clicks, 2) END AS "metrics.cpc",
                CASE WHEN impressions = 0 THEN NULL ELSE round(clicks::numeric / impressions * 100, 2) END AS "metrics.ctr",
                CASE WHEN spend = 0 THEN NULL ELSE round(sales / spend, 2) END AS "metrics.roas",
                CASE WHEN clicks = 0 THEN NULL ELSE round(orders::numeric / clicks * 100, 2) END AS "metrics.cvr",
                spend AS raw_spend,
                sales AS raw_sales
            FROM search_term_joined
        )`;
};

const column = (field: string) => sql.identifier(field);

const isTextField = (field: string) => getSearchField(field)?.kind !== 'number';

const typedValue = (field: string, value: SearchFilterValue | unknown) => (isTextField(field) ? sql`${String(value)}::text` : sql`${Number(value)}::numeric`);

const buildFilterCondition = (filter: SearchFilter): SQL => {
    const target = column(filter.field);
    switch (filter.operator) {
        case 'eq':
            return filter.value === null ? sql`${target} IS NULL` : sql`${target} = ${typedValue(filter.field, filter.value)}`;
        case 'in': {
            const values = Array.isArray(filter.value) ? filter.value : [];
            const nonNull = values.filter(value => value !== null);
            const parts: SQL[] = [];
            if (nonNull.length > 0) {
                parts.push(
                    sql`${target} IN (${sql.join(
                        nonNull.map(value => typedValue(filter.field, value)),
                        sql`, `
                    )})`
                );
            }
            if (nonNull.length < values.length) {
                parts.push(sql`${target} IS NULL`);
            }
            return parts.length === 0 ? sql`FALSE` : sql`(${sql.join(parts, sql` OR `)})`;
        }
        case 'contains':
            return sql`position(lower(${String(filter.value)}::text) in lower(${target})) > 0`;
        case 'gt':
            return sql`${target} > ${typedValue(filter.field, filter.value)}`;
        case 'gte':
            return sql`${target} >= ${typedValue(filter.field, filter.value)}`;
        case 'lt':
            return sql`${target} < ${typedValue(filter.field, filter.value)}`;
        case 'lte':
            return sql`${target} <= ${typedValue(filter.field, filter.value)}`;
        default:
            return sql`FALSE`;
    }
};

// Rows strictly after the cursor boundary under the requested order, with nulls last in either direction.
const buildKeysetCondition = (orderBy: readonly SearchOrder[], boundary: readonly unknown[], index: number): SQL => {
    const order = orderBy[index];
    if (!order) {
        return sql`FALSE`;
    }
    const target = isTextField(order.field) ? sql`${column(order.field)} COLLATE "C"` : column(order.field);
    const value = boundary[index];
    const after =
        value === null || value === undefined ? sql`FALSE` : sql`(${target} ${order.direction === 'asc' ? sql`>` : sql`<`} ${typedValue(order.field, value)} OR ${column(order.field)} IS NULL)`;
    const equal = value === null || value === undefined ? sql`${column(order.field)} IS NULL` : sql`${column(order.field)} = ${typedValue(order.field, value)}`;
    if (index === orderBy.length - 1) {
        return after;
    }
    return sql`(${after} OR (${equal} AND ${buildKeysetCondition(orderBy, boundary, index + 1)}))`;
};

// Narrow the archive scan by stored identifiers before aggregation.
const PUSHDOWN_COLUMNS = {
    'searchTerm.text': searchTermDaily.searchTerm,
    'ad.id': searchTermDaily.adId,
    'ad.asin': searchTermDaily.asin,
    'target.id': searchTermDaily.targetId,
    'adGroup.id': searchTermDaily.adGroupId,
    'campaign.id': searchTermDaily.campaignId,
} as const;

const buildPushdownCondition = (filter: SearchFilter): SQL[] => {
    const archiveColumn = PUSHDOWN_COLUMNS[filter.field as keyof typeof PUSHDOWN_COLUMNS];
    if (!archiveColumn) {
        return [];
    }
    if (filter.operator === 'eq' && typeof filter.value === 'string') {
        return [sql`${archiveColumn} = ${filter.value}`];
    }
    if (filter.operator === 'in' && Array.isArray(filter.value) && filter.value.length > 0 && filter.value.every(value => typeof value === 'string')) {
        return [
            sql`${archiveColumn} IN (${sql.join(
                (filter.value as string[]).map(value => sql`${value}`),
                sql`, `
            )})`,
        ];
    }
    return [];
};

const joinAnd = (conditions: SQL[]): SQL => (conditions.length === 0 ? sql`TRUE` : sql.join(conditions, sql` AND `));

const readRows = (result: unknown): Record<string, unknown>[] => {
    if (Array.isArray(result)) {
        return result as Record<string, unknown>[];
    }
    return ((result as { rows?: Record<string, unknown>[] }).rows ?? []) as Record<string, unknown>[];
};

const toSearchRow = (row: Record<string, unknown>): SearchRow => {
    const values: Record<string, unknown> = { 'segments.date': null };
    for (const field of OUTPUT_FIELDS) {
        const value = row[field];
        values[field] = value === null || value === undefined ? null : isTextField(field) ? String(value) : Number(value);
    }
    return {
        values,
        metricTotals: {
            impressions: Number(row['metrics.impressions'] ?? 0),
            clicks: Number(row['metrics.clicks'] ?? 0),
            spend: Number(row.raw_spend ?? 0),
            orders: Number(row['metrics.orders'] ?? 0),
            sales: Number(row.raw_sales ?? 0),
        },
    };
};
