import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db/index';
import { userPreferences } from '@/db/schema';
import { privateProcedure, router } from '../trpc';

export const usersRouter = router({
    me: privateProcedure.query(async ({ ctx }) => {
        return {
            merchbaseUserId: ctx.user.merchbaseUserId,
            accessibleAccountIds: ctx.accessibleAccountIds,
        };
    }),

    getSelectedAccount: privateProcedure.query(async ({ ctx }) => {
        const prefs = await db.query.userPreferences.findFirst({
            where: eq(userPreferences.merchbaseUserId, ctx.user.merchbaseUserId),
        });

        if (!prefs?.selectedAdsAccountId) {
            return null;
        }

        // Verify user still has access to this account
        if (!ctx.accessibleAccountIds.includes(prefs.selectedAdsAccountId)) {
            return null;
        }

        return {
            adsAccountId: prefs.selectedAdsAccountId,
            profileId: prefs.selectedProfileId,
        };
    }),

    setSelectedAccount: privateProcedure
        .input(
            z.object({
                adsAccountId: z.string(),
                profileId: z.string(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            // Verify user has access to this account
            ctx.assertAccountAccess(input.adsAccountId);

            await db
                .insert(userPreferences)
                .values({
                    merchbaseUserId: ctx.user.merchbaseUserId,
                    selectedAdsAccountId: input.adsAccountId,
                    selectedProfileId: input.profileId,
                    updatedAt: new Date(),
                })
                .onConflictDoUpdate({
                    target: userPreferences.merchbaseUserId,
                    set: {
                        selectedAdsAccountId: input.adsAccountId,
                        selectedProfileId: input.profileId,
                        updatedAt: new Date(),
                    },
                });

            return true;
        }),
});
