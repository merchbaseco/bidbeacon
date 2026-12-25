import { TRPCError } from '@trpc/server';
import { addDays, addHours, addMonths, format, startOfDay, startOfMonth, subMonths } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';
import { and, desc, eq, gte, lt, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { privateProcedure, router } from '@/api/trpc';
import { db } from '@/db/index';
import { amsMetrics, events, performanceDaily, performanceHourly } from '@/db/schema';
import { getPerformanceRange } from '@/lib/performance-range';
import { getTimezoneForCountry } from '@/utils/timezones';

const PERFORMANCE_RANGES = ['today', 'yesterday', 'this_week', 'this_month', 'this_year', 'last_30_days', 'last_6_months', 'last_12_months', 'all_time'] as const;

export const metricsRouter = router({
    events: privateProcedure
        .input(
            z.object({
                accountId: z.string(),
                countryCode: z.string(),
                from: z.string().datetime(),
                to: z.string().datetime(),
                filterFrom: z.string().datetime().optional(),
                filterTo: z.string().datetime().optional(),
                limit: z.number().min(1).max(200).default(100),
                jobName: z.string().optional(),
            })
        )
        .query(async ({ ctx, input }) => {
            ctx.assertAccountAccess(input.accountId);

            if (ctx.accessibleAccountIds.length === 0) {
                return { events: [], histogram: [], timezone: getTimezoneForCountry(input.countryCode), from: input.from, to: input.to };
            }

            const limit = input.limit ?? 100;
            const from = new Date(input.from);
            const to = new Date(input.to);
            const listFrom = input.filterFrom ? new Date(input.filterFrom) : from;
            const listTo = input.filterTo ? new Date(input.filterTo) : to;

            const baseConditions = [eq(events.accountId, input.accountId), eq(events.countryCode, input.countryCode)];

            if (input.jobName) {
                baseConditions.push(eq(events.jobName, input.jobName));
            }

            const listConditions = [...baseConditions, gte(events.createdAt, listFrom), lte(events.createdAt, listTo)];
            const histogramConditions = [...baseConditions, gte(events.createdAt, from), lte(events.createdAt, to)];

            const rows = await db
                .select({
                    id: events.id,
                    jobName: events.jobName,
                    outcome: events.outcome,
                    message: events.message,
                    badges: events.badges,
                    payload: events.payload,
                    createdAt: events.createdAt,
                })
                .from(events)
                .where(and(...listConditions))
                .orderBy(desc(events.createdAt))
                .limit(limit);

            const bucketRows = await db
                .select({
                    interval: sql<string>`date_trunc('hour', ${events.createdAt}) + floor(extract(minute from ${events.createdAt}) / 5) * interval '5 minutes'`.as('interval'),
                    count: sql<number>`count(*)`.as('count'),
                })
                .from(events)
                .where(and(...histogramConditions))
                .groupBy(sql`date_trunc('hour', ${events.createdAt}) + floor(extract(minute from ${events.createdAt}) / 5) * interval '5 minutes'`)
                .orderBy(sql`date_trunc('hour', ${events.createdAt}) + floor(extract(minute from ${events.createdAt}) / 5) * interval '5 minutes'`);

            const roundedFrom = new Date(from);
            roundedFrom.setSeconds(0, 0);
            roundedFrom.setMinutes(Math.floor(roundedFrom.getMinutes() / 5) * 5);
            const roundedTo = new Date(to);
            roundedTo.setSeconds(0, 0);
            roundedTo.setMinutes(Math.ceil(roundedTo.getMinutes() / 5) * 5);

            const bucketMap = new Map<string, number>();
            for (const row of bucketRows) {
                const interval = new Date(row.interval).toISOString();
                bucketMap.set(interval, Number(row.count));
            }

            const histogram: Array<{ interval: string; count: number }> = [];
            for (let ts = roundedFrom.getTime(); ts <= roundedTo.getTime(); ts += 5 * 60 * 1000) {
                const date = new Date(ts);
                const interval = date.toISOString();
                histogram.push({
                    interval,
                    count: bucketMap.get(interval) ?? 0,
                });
            }

            return {
                events: rows.map(row => ({
                    id: row.id,
                    jobName: row.jobName,
                    outcome: row.outcome,
                    message: row.message ?? null,
                    badges: (row.badges ?? null) as string[] | null,
                    payload: (row.payload ?? null) as Record<string, unknown> | null,
                    createdAt: row.createdAt.toISOString(),
                })),
                histogram,
                timezone: getTimezoneForCountry(input.countryCode),
                from: roundedFrom.toISOString(),
                to: roundedTo.toISOString(),
            };
        }),
    // Real-time AMS metrics with 5-minute granularity for the last 60 minutes
    amsRecent: privateProcedure.query(async ({ ctx }) => {
        // Only show operational metrics to users with account access
        if (ctx.accessibleAccountIds.length === 0) {
            return { data: {}, entityTypes: [], lastActivity: {} };
        }

        const now = new Date();
        const from = new Date(now.getTime() - 60 * 60 * 1000); // 60 minutes ago

        const data = await db
            .select({
                // Truncate to 5-minute intervals
                interval: sql<string>`date_trunc('hour', ${amsMetrics.timestamp}) + 
                    INTERVAL '5 minutes' * FLOOR(EXTRACT(MINUTE FROM ${amsMetrics.timestamp}) / 5)`.as('interval'),
                entityType: amsMetrics.entityType,
                count: sql<number>`count(*)`.as('count'),
            })
            .from(amsMetrics)
            .where(and(gte(amsMetrics.timestamp, from), lte(amsMetrics.timestamp, now)))
            .groupBy(
                sql`date_trunc('hour', ${amsMetrics.timestamp}) + 
                    INTERVAL '5 minutes' * FLOOR(EXTRACT(MINUTE FROM ${amsMetrics.timestamp}) / 5)`,
                amsMetrics.entityType
            )
            .orderBy(
                sql`date_trunc('hour', ${amsMetrics.timestamp}) + 
                    INTERVAL '5 minutes' * FLOOR(EXTRACT(MINUTE FROM ${amsMetrics.timestamp}) / 5)`
            );

        const entityTypes = ['campaign', 'adGroup', 'ad', 'target', 'spTraffic', 'spConversion'] as const;

        const chartData: Record<string, Array<{ interval: string; count: number }>> = {};
        for (const entityType of entityTypes) {
            chartData[entityType] = [];
        }

        for (const row of data) {
            const interval = new Date(row.interval).toISOString();
            if (chartData[row.entityType]) {
                chartData[row.entityType].push({
                    interval,
                    count: Number(row.count),
                });
            }
        }

        // Also return the last message timestamp for each entity type
        const lastActivity = await db
            .select({
                entityType: amsMetrics.entityType,
                lastTimestamp: sql<string>`max(${amsMetrics.timestamp})`.as('last_timestamp'),
            })
            .from(amsMetrics)
            .where(gte(amsMetrics.timestamp, from))
            .groupBy(amsMetrics.entityType);

        const lastActivityMap: Record<string, string> = {};
        for (const row of lastActivity) {
            lastActivityMap[row.entityType] = new Date(row.lastTimestamp).toISOString();
        }

        return {
            data: chartData,
            entityTypes: [...entityTypes],
            lastActivity: lastActivityMap,
        };
    }),
    hourlyPerformance: privateProcedure
        .input(
            z
                .object({
                    accountId: z.string(),
                    countryCode: z.string().min(1).optional(),
                    timezone: z.string().min(1).optional(),
                    range: z.enum(PERFORMANCE_RANGES).default('today'),
                    customRange: z
                        .object({
                            start: z.string(),
                            end: z.string(),
                        })
                        .nullable()
                        .optional(),
                    entityFilters: z
                        .array(
                            z.object({
                                type: z.enum(['campaign', 'adGroup', 'ad', 'target']),
                                id: z.string(),
                            })
                        )
                        .optional(),
                })
                .refine(data => data.countryCode || data.timezone, {
                    message: 'hourlyPerformance requires countryCode or timezone',
                })
        )
        .query(async ({ ctx, input }) => {
            ctx.assertAccountAccess(input.accountId);
            const accountTimezone = input.countryCode ? getTimezoneForCountry(input.countryCode) : input.timezone;
            if (!accountTimezone) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'hourlyPerformance requires countryCode or timezone',
                });
            }
            const now = new Date();
            const activeEntityFilters = input.entityFilters?.length ? input.entityFilters : null;
            const hourlyEntityFilterCondition = activeEntityFilters
                ? or(
                      ...activeEntityFilters.map(filter => {
                          if (filter.type === 'campaign') {
                              return eq(performanceHourly.campaignId, filter.id);
                          }
                          if (filter.type === 'adGroup') {
                              return eq(performanceHourly.adGroupId, filter.id);
                          }
                          if (filter.type === 'ad') {
                              return eq(performanceHourly.adId, filter.id);
                          }
                          return and(eq(performanceHourly.entityType, 'target'), eq(performanceHourly.entityId, filter.id));
                      })
                  )
                : null;
            const dailyEntityFilterCondition = activeEntityFilters
                ? or(
                      ...activeEntityFilters.map(filter => {
                          if (filter.type === 'campaign') {
                              return eq(performanceDaily.campaignId, filter.id);
                          }
                          if (filter.type === 'adGroup') {
                              return eq(performanceDaily.adGroupId, filter.id);
                          }
                          if (filter.type === 'ad') {
                              return eq(performanceDaily.adId, filter.id);
                          }
                          return and(eq(performanceDaily.entityType, 'target'), eq(performanceDaily.entityId, filter.id));
                      })
                  )
                : null;
            let allTimeStartUtc: Date | null = null;
            if (input.range === 'all_time' && !input.customRange) {
                const [earliest] = await db
                    .select({
                        firstSeen: sql<Date>`min(${performanceHourly.bucketStart})`.as('first_seen'),
                    })
                    .from(performanceHourly)
                    .where(and(eq(performanceHourly.accountId, input.accountId), ...(hourlyEntityFilterCondition ? [hourlyEntityFilterCondition] : [])));

                allTimeStartUtc = earliest?.firstSeen ? new Date(earliest.firstSeen) : null;
            }

            const rangeResult = getPerformanceRange({
                range: input.range,
                timezone: accountTimezone,
                now,
                allTimeStartUtc,
                customRange: input.customRange ?? null,
            });

            const {
                rangeStartZoned,
                rangeEndZoned,
                rangeStartUtc,
                rangeEndUtc,
                rangeEndExclusiveUtc,
                granularity,
                shouldCompare,
                compareStartZoned,
                compareEndExclusiveZoned,
                compareStartUtc,
                compareEndExclusiveUtc,
            } = rangeResult;
            let previousTotals: { impressions: number; clicks: number; purchases: number; spend: number; sales: number } | null = null;

            if (shouldCompare && compareStartUtc && compareEndExclusiveUtc) {
                const [previousTotalsRow] =
                    granularity === 'hour'
                        ? await db
                              .select({
                                  impressions: sql<number>`sum(${performanceHourly.impressions})`.as('impressions'),
                                  clicks: sql<number>`sum(${performanceHourly.clicks})`.as('clicks'),
                                  purchases: sql<number>`sum(${performanceHourly.purchases})`.as('purchases'),
                                  spend: sql<string>`sum(${performanceHourly.spend})`.as('spend'),
                                  sales: sql<string>`sum(${performanceHourly.sales})`.as('sales'),
                              })
                              .from(performanceHourly)
                              .where(
                                  and(
                                      eq(performanceHourly.accountId, input.accountId),
                                      gte(performanceHourly.bucketStart, compareStartUtc),
                                      lt(performanceHourly.bucketStart, compareEndExclusiveUtc),
                                      ...(hourlyEntityFilterCondition ? [hourlyEntityFilterCondition] : [])
                                  )
                              )
                        : await db
                              .select({
                                  impressions: sql<number>`sum(${performanceDaily.impressions})`.as('impressions'),
                                  clicks: sql<number>`sum(${performanceDaily.clicks})`.as('clicks'),
                                  purchases: sql<number>`sum(${performanceDaily.purchases})`.as('purchases'),
                                  spend: sql<string>`sum(${performanceDaily.spend})`.as('spend'),
                                  sales: sql<string>`sum(${performanceDaily.sales})`.as('sales'),
                              })
                              .from(performanceDaily)
                              .where(
                                  and(
                                      eq(performanceDaily.accountId, input.accountId),
                                      compareStartZoned ? gte(performanceDaily.bucketDate, format(compareStartZoned, 'yyyy-MM-dd')) : sql`true`,
                                      compareEndExclusiveZoned ? lt(performanceDaily.bucketDate, format(compareEndExclusiveZoned, 'yyyy-MM-dd')) : sql`true`,
                                      ...(dailyEntityFilterCondition ? [dailyEntityFilterCondition] : [])
                                  )
                              );

                previousTotals = {
                    impressions: Number(previousTotalsRow?.impressions ?? 0),
                    clicks: Number(previousTotalsRow?.clicks ?? 0),
                    purchases: Number(previousTotalsRow?.purchases ?? 0),
                    spend: Number(previousTotalsRow?.spend ?? 0),
                    sales: Number(previousTotalsRow?.sales ?? 0),
                };
            }

            const points: Array<{
                intervalStart: string;
                impressions: number;
                clicks: number;
                purchases: number;
                spend: number;
                acos: number;
            }> = [];

            const totals = {
                impressions: 0,
                clicks: 0,
                purchases: 0,
                spend: 0,
                sales: 0,
            };

            let leadingPoint: {
                intervalStart: string;
                impressions: number;
                clicks: number;
                purchases: number;
                spend: number;
                acos: number;
            } | null = null;

            if (granularity === 'hour') {
                const hourlyData = await db
                    .select({
                        bucketHour: performanceHourly.bucketHour,
                        impressions: sql<number>`sum(${performanceHourly.impressions})`.as('impressions'),
                        clicks: sql<number>`sum(${performanceHourly.clicks})`.as('clicks'),
                        purchases: sql<number>`sum(${performanceHourly.purchases})`.as('purchases'),
                        spend: sql<string>`sum(${performanceHourly.spend})`.as('spend'),
                        sales: sql<string>`sum(${performanceHourly.sales})`.as('sales'),
                    })
                    .from(performanceHourly)
                    .where(
                        and(
                            eq(performanceHourly.accountId, input.accountId),
                            gte(performanceHourly.bucketStart, rangeStartUtc),
                            lt(performanceHourly.bucketStart, rangeEndExclusiveUtc),
                            ...(hourlyEntityFilterCondition ? [hourlyEntityFilterCondition] : [])
                        )
                    )
                    .groupBy(performanceHourly.bucketHour)
                    .orderBy(performanceHourly.bucketHour);

                const hourlyMap = new Map<number, { impressions: number; clicks: number; purchases: number; spend: number; sales: number }>();
                for (const row of hourlyData) {
                    hourlyMap.set(row.bucketHour, {
                        impressions: Number(row.impressions),
                        clicks: Number(row.clicks),
                        purchases: Number(row.purchases),
                        spend: Number(row.spend),
                        sales: Number(row.sales),
                    });
                }

                const dayStartZoned = startOfDay(rangeStartZoned);
                for (let hour = 0; hour < 24; hour++) {
                    const hourData = hourlyMap.get(hour) ?? {
                        impressions: 0,
                        clicks: 0,
                        purchases: 0,
                        spend: 0,
                        sales: 0,
                    };

                    totals.impressions += hourData.impressions;
                    totals.clicks += hourData.clicks;
                    totals.purchases += hourData.purchases;
                    totals.spend += hourData.spend;
                    totals.sales += hourData.sales;

                    const acos = hourData.sales > 0 ? (hourData.spend / hourData.sales) * 100 : 0;
                    const hourStartZoned = addHours(dayStartZoned, hour);
                    const intervalStartUtc = fromZonedTime(hourStartZoned, accountTimezone);

                    points.push({
                        intervalStart: intervalStartUtc.toISOString(),
                        impressions: hourData.impressions,
                        clicks: hourData.clicks,
                        purchases: hourData.purchases,
                        spend: hourData.spend,
                        acos,
                    });
                }

                // Always include a leading point (even for custom ranges) so charts can render
                // a contextual lead-in and shift the visible window consistently.
                const previousHourStartZoned = addHours(dayStartZoned, -1);
                const previousHourStartUtc = fromZonedTime(previousHourStartZoned, accountTimezone);
                const previousHourEndUtc = fromZonedTime(addHours(previousHourStartZoned, 1), accountTimezone);

                const [previousHourRow] = await db
                    .select({
                        impressions: sql<number>`sum(${performanceHourly.impressions})`.as('impressions'),
                        clicks: sql<number>`sum(${performanceHourly.clicks})`.as('clicks'),
                        purchases: sql<number>`sum(${performanceHourly.purchases})`.as('purchases'),
                        spend: sql<string>`sum(${performanceHourly.spend})`.as('spend'),
                        sales: sql<string>`sum(${performanceHourly.sales})`.as('sales'),
                    })
                    .from(performanceHourly)
                    .where(
                        and(
                            eq(performanceHourly.accountId, input.accountId),
                            gte(performanceHourly.bucketStart, previousHourStartUtc),
                            lt(performanceHourly.bucketStart, previousHourEndUtc),
                            ...(hourlyEntityFilterCondition ? [hourlyEntityFilterCondition] : [])
                        )
                    );

                const previousHourData = {
                    impressions: Number(previousHourRow?.impressions ?? 0),
                    clicks: Number(previousHourRow?.clicks ?? 0),
                    purchases: Number(previousHourRow?.purchases ?? 0),
                    spend: Number(previousHourRow?.spend ?? 0),
                    sales: Number(previousHourRow?.sales ?? 0),
                };

                const previousHourAcos = previousHourData.sales > 0 ? (previousHourData.spend / previousHourData.sales) * 100 : 0;

                leadingPoint = {
                    intervalStart: previousHourStartUtc.toISOString(),
                    impressions: previousHourData.impressions,
                    clicks: previousHourData.clicks,
                    purchases: previousHourData.purchases,
                    spend: previousHourData.spend,
                    acos: previousHourAcos,
                };
            }

            if (granularity === 'day' || granularity === 'month') {
                const intervalExpr = granularity === 'day' ? sql`${performanceDaily.bucketDate}` : sql`date_trunc('month', ${performanceDaily.bucketDate})`;
                const intervalLabel = granularity === 'day' ? sql<string>`to_char(${intervalExpr}, 'YYYY-MM-DD')`.as('interval') : sql<string>`to_char(${intervalExpr}, 'YYYY-MM-01')`.as('interval');

                const rangeStartDate = format(rangeStartZoned, 'yyyy-MM-dd');
                const rangeEndDate = format(rangeEndZoned, 'yyyy-MM-dd');

                const groupedData = await db
                    .select({
                        interval: intervalLabel,
                        impressions: sql<number>`sum(${performanceDaily.impressions})`.as('impressions'),
                        clicks: sql<number>`sum(${performanceDaily.clicks})`.as('clicks'),
                        purchases: sql<number>`sum(${performanceDaily.purchases})`.as('purchases'),
                        spend: sql<string>`sum(${performanceDaily.spend})`.as('spend'),
                        sales: sql<string>`sum(${performanceDaily.sales})`.as('sales'),
                    })
                    .from(performanceDaily)
                    .where(
                        and(
                            eq(performanceDaily.accountId, input.accountId),
                            gte(performanceDaily.bucketDate, rangeStartDate),
                            lte(performanceDaily.bucketDate, rangeEndDate),
                            ...(dailyEntityFilterCondition ? [dailyEntityFilterCondition] : [])
                        )
                    )
                    .groupBy(intervalExpr)
                    .orderBy(intervalExpr);

                const groupedMap = new Map<string, { impressions: number; clicks: number; purchases: number; spend: number; sales: number }>();
                for (const row of groupedData) {
                    groupedMap.set(row.interval, {
                        impressions: Number(row.impressions),
                        clicks: Number(row.clicks),
                        purchases: Number(row.purchases),
                        spend: Number(row.spend),
                        sales: Number(row.sales),
                    });
                }

                if (granularity === 'day') {
                    const startDay = startOfDay(rangeStartZoned);
                    const endDay = startOfDay(rangeEndZoned);

                    for (let cursor = startDay; cursor <= endDay; cursor = addDays(cursor, 1)) {
                        const key = format(cursor, 'yyyy-MM-dd');
                        const dayData = groupedMap.get(key) ?? { impressions: 0, clicks: 0, purchases: 0, spend: 0, sales: 0 };

                        totals.impressions += dayData.impressions;
                        totals.clicks += dayData.clicks;
                        totals.purchases += dayData.purchases;
                        totals.spend += dayData.spend;
                        totals.sales += dayData.sales;

                        const acos = dayData.sales > 0 ? (dayData.spend / dayData.sales) * 100 : 0;
                        const intervalStartUtc = fromZonedTime(cursor, accountTimezone);

                        points.push({
                            intervalStart: intervalStartUtc.toISOString(),
                            impressions: dayData.impressions,
                            clicks: dayData.clicks,
                            purchases: dayData.purchases,
                            spend: dayData.spend,
                            acos,
                        });
                    }
                }

                if (granularity === 'month') {
                    const startMonth = startOfMonth(rangeStartZoned);
                    const endMonth = startOfMonth(rangeEndZoned);

                    for (let cursor = startMonth; cursor <= endMonth; cursor = addMonths(cursor, 1)) {
                        const key = format(cursor, 'yyyy-MM-01');
                        const monthData = groupedMap.get(key) ?? { impressions: 0, clicks: 0, purchases: 0, spend: 0, sales: 0 };

                        totals.impressions += monthData.impressions;
                        totals.clicks += monthData.clicks;
                        totals.purchases += monthData.purchases;
                        totals.spend += monthData.spend;
                        totals.sales += monthData.sales;

                        const acos = monthData.sales > 0 ? (monthData.spend / monthData.sales) * 100 : 0;
                        const intervalStartUtc = fromZonedTime(cursor, accountTimezone);

                        points.push({
                            intervalStart: intervalStartUtc.toISOString(),
                            impressions: monthData.impressions,
                            clicks: monthData.clicks,
                            purchases: monthData.purchases,
                            spend: monthData.spend,
                            acos,
                        });
                    }
                }

                if (granularity === 'day') {
                    const leadingDayStartZoned = addDays(startOfDay(rangeStartZoned), -1);
                    const leadingDayDate = format(leadingDayStartZoned, 'yyyy-MM-dd');

                    const [leadingDayRow] = await db
                        .select({
                            impressions: sql<number>`sum(${performanceDaily.impressions})`.as('impressions'),
                            clicks: sql<number>`sum(${performanceDaily.clicks})`.as('clicks'),
                            purchases: sql<number>`sum(${performanceDaily.purchases})`.as('purchases'),
                            spend: sql<string>`sum(${performanceDaily.spend})`.as('spend'),
                            sales: sql<string>`sum(${performanceDaily.sales})`.as('sales'),
                        })
                        .from(performanceDaily)
                        .where(
                            and(eq(performanceDaily.accountId, input.accountId), eq(performanceDaily.bucketDate, leadingDayDate), ...(dailyEntityFilterCondition ? [dailyEntityFilterCondition] : []))
                        );

                    const leadingDayData = {
                        impressions: Number(leadingDayRow?.impressions ?? 0),
                        clicks: Number(leadingDayRow?.clicks ?? 0),
                        purchases: Number(leadingDayRow?.purchases ?? 0),
                        spend: Number(leadingDayRow?.spend ?? 0),
                        sales: Number(leadingDayRow?.sales ?? 0),
                    };

                    const leadingDayAcos = leadingDayData.sales > 0 ? (leadingDayData.spend / leadingDayData.sales) * 100 : 0;

                    leadingPoint = {
                        intervalStart: fromZonedTime(leadingDayStartZoned, accountTimezone).toISOString(),
                        impressions: leadingDayData.impressions,
                        clicks: leadingDayData.clicks,
                        purchases: leadingDayData.purchases,
                        spend: leadingDayData.spend,
                        acos: leadingDayAcos,
                    };
                }

                if (granularity === 'month') {
                    const rangeMonthStartZoned = startOfMonth(rangeStartZoned);
                    const leadingMonthStartZoned = startOfMonth(subMonths(rangeMonthStartZoned, 1));
                    const leadingMonthStartDate = format(leadingMonthStartZoned, 'yyyy-MM-dd');
                    const rangeMonthStartDate = format(rangeMonthStartZoned, 'yyyy-MM-dd');

                    const [leadingMonthRow] = await db
                        .select({
                            impressions: sql<number>`sum(${performanceDaily.impressions})`.as('impressions'),
                            clicks: sql<number>`sum(${performanceDaily.clicks})`.as('clicks'),
                            purchases: sql<number>`sum(${performanceDaily.purchases})`.as('purchases'),
                            spend: sql<string>`sum(${performanceDaily.spend})`.as('spend'),
                            sales: sql<string>`sum(${performanceDaily.sales})`.as('sales'),
                        })
                        .from(performanceDaily)
                        .where(
                            and(
                                eq(performanceDaily.accountId, input.accountId),
                                gte(performanceDaily.bucketDate, leadingMonthStartDate),
                                lt(performanceDaily.bucketDate, rangeMonthStartDate),
                                ...(dailyEntityFilterCondition ? [dailyEntityFilterCondition] : [])
                            )
                        );

                    const leadingMonthData = {
                        impressions: Number(leadingMonthRow?.impressions ?? 0),
                        clicks: Number(leadingMonthRow?.clicks ?? 0),
                        purchases: Number(leadingMonthRow?.purchases ?? 0),
                        spend: Number(leadingMonthRow?.spend ?? 0),
                        sales: Number(leadingMonthRow?.sales ?? 0),
                    };

                    const leadingMonthAcos = leadingMonthData.sales > 0 ? (leadingMonthData.spend / leadingMonthData.sales) * 100 : 0;

                    leadingPoint = {
                        intervalStart: fromZonedTime(leadingMonthStartZoned, accountTimezone).toISOString(),
                        impressions: leadingMonthData.impressions,
                        clicks: leadingMonthData.clicks,
                        purchases: leadingMonthData.purchases,
                        spend: leadingMonthData.spend,
                        acos: leadingMonthAcos,
                    };
                }
            }

            const totalAcos = totals.sales > 0 ? (totals.spend / totals.sales) * 100 : 0;
            const previousAcos = previousTotals && previousTotals.sales > 0 ? (previousTotals.spend / previousTotals.sales) * 100 : 0;

            const calculateChange = (current: number, previous: number) => {
                if (!shouldCompare) {
                    return 0;
                }
                if (previous === 0) {
                    return current > 0 ? 100 : 0;
                }
                return ((current - previous) / previous) * 100;
            };

            return {
                granularity,
                points,
                leadingPoint,
                timezone: accountTimezone,
                range: {
                    start: rangeStartUtc.toISOString(),
                    end: rangeEndUtc.toISOString(),
                },
                totals: {
                    impressions: totals.impressions,
                    clicks: totals.clicks,
                    purchases: totals.purchases,
                    spend: totals.spend,
                    acos: totalAcos,
                },
                changes: {
                    impressions: calculateChange(totals.impressions, previousTotals?.impressions ?? 0),
                    clicks: calculateChange(totals.clicks, previousTotals?.clicks ?? 0),
                    purchases: calculateChange(totals.purchases, previousTotals?.purchases ?? 0),
                    spend: calculateChange(totals.spend, previousTotals?.spend ?? 0),
                    acos: calculateChange(totalAcos, previousAcos),
                },
            };
        }),
});
