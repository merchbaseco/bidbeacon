import { and, eq } from 'drizzle-orm';
import { db } from '@/db/index';
import { reportSourceControl } from '@/db/schema';
import type { EntityType } from '@/types/reports';

export const isReportSourceEnabled = async (accountId: string, entityType: EntityType): Promise<boolean> => {
    if (entityType === 'target') {
        return true;
    }
    const [row] = await db
        .select({ enabled: reportSourceControl.enabled })
        .from(reportSourceControl)
        .where(and(eq(reportSourceControl.accountId, accountId), eq(reportSourceControl.entityType, entityType)))
        .limit(1);
    return row?.enabled ?? true;
};

export const setReportSourceEnabled = async (accountId: string, entityType: EntityType, enabled: boolean): Promise<boolean> => {
    const [row] = await db
        .insert(reportSourceControl)
        .values({ accountId, entityType, enabled, updatedAt: new Date() })
        .onConflictDoUpdate({ target: [reportSourceControl.accountId, reportSourceControl.entityType], set: { enabled, updatedAt: new Date() } })
        .returning({ enabled: reportSourceControl.enabled });
    return row?.enabled ?? enabled;
};
