import { z } from 'zod';
import { privateProcedure, router } from '@/api/trpc';
import { isReportSourceEnabled, setReportSourceEnabled } from '@/lib/report-source-control';

const switchableSourceSchema = z.enum(['search_term']);

export const reportSourcesRouter = router({
    status: privateProcedure.input(z.object({ accountId: z.string(), entityType: switchableSourceSchema })).query(async ({ ctx, input }) => {
        ctx.assertAccountAccess(input.accountId);
        return { accountId: input.accountId, entityType: input.entityType, enabled: await isReportSourceEnabled(input.accountId, input.entityType) };
    }),

    setEnabled: privateProcedure.input(z.object({ accountId: z.string(), entityType: switchableSourceSchema, enabled: z.boolean() })).mutation(async ({ ctx, input }) => {
        ctx.assertAccountAccess(input.accountId);
        return { accountId: input.accountId, entityType: input.entityType, enabled: await setReportSourceEnabled(input.accountId, input.entityType, input.enabled) };
    }),
});
