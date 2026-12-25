import { TRPCError } from '@trpc/server';
import { and, eq } from 'drizzle-orm';
import type { apiProcedure } from '@/api/trpc';
import { router } from '@/api/trpc';
import { db } from '@/db/index';
import { campaign } from '@/db/schema';
import { campaignDetailInputSchema, campaignDetailOutputSchema } from '@/types/ads-api';
import { formatDate, formatDateTime, parseNumeric } from './shared';

export const buildCampaignsRouter = (procedure: typeof apiProcedure) =>
    router({
        get: procedure
            .input(campaignDetailInputSchema)
            .output(campaignDetailOutputSchema)
            .query(async ({ ctx, input }) => {
                ctx.assertAccountAccess(input.accountId);

                const [row] = await db
                    .select({
                        campaignId: campaign.campaignId,
                        accountId: campaign.accountId,
                        countryCode: campaign.countryCode,
                        name: campaign.name,
                        adProduct: campaign.adProduct,
                        state: campaign.state,
                        deliveryStatus: campaign.deliveryStatus,
                        targetingSettings: campaign.targetingSettings,
                        bidStrategy: campaign.bidStrategy,
                        budgetType: campaign.budgetType,
                        budgetPeriod: campaign.budgetPeriod,
                        budgetAmount: campaign.budgetAmount,
                        startDate: campaign.startDate,
                        endDate: campaign.endDate,
                        creationDateTime: campaign.creationDateTime,
                        lastUpdatedDateTime: campaign.lastUpdatedDateTime,
                    })
                    .from(campaign)
                    .where(and(eq(campaign.accountId, input.accountId), eq(campaign.campaignId, input.campaignId)))
                    .limit(1);

                if (!row) {
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: 'Campaign not found for this account.',
                    });
                }

                return formatCampaignRow(row);
            }),
    });

const formatCampaignRow = (row: {
    campaignId: string | null;
    accountId: string | null;
    countryCode: string | null;
    name: string | null;
    adProduct: string | null;
    state: string | null;
    deliveryStatus: string | null;
    targetingSettings: string | null;
    bidStrategy: string | null;
    budgetType: string | null;
    budgetPeriod: string | null;
    budgetAmount: string | number | null;
    startDate: string | Date | null;
    endDate: string | Date | null;
    creationDateTime: Date | string | null;
    lastUpdatedDateTime: Date | string | null;
}) => ({
    campaignId: String(row.campaignId ?? ''),
    accountId: String(row.accountId ?? ''),
    countryCode: row.countryCode ?? null,
    name: String(row.name ?? ''),
    adProduct: String(row.adProduct ?? ''),
    state: String(row.state ?? ''),
    deliveryStatus: String(row.deliveryStatus ?? ''),
    targetingSettings: String(row.targetingSettings ?? ''),
    bidStrategy: row.bidStrategy ? String(row.bidStrategy) : null,
    budgetType: row.budgetType ? String(row.budgetType) : null,
    budgetPeriod: row.budgetPeriod ? String(row.budgetPeriod) : null,
    budgetAmount: parseNumeric(row.budgetAmount),
    startDate: formatDate(row.startDate),
    endDate: row.endDate ? formatDate(row.endDate) : null,
    creationDateTime: formatDateTime(row.creationDateTime),
    lastUpdatedDateTime: formatDateTime(row.lastUpdatedDateTime),
});
