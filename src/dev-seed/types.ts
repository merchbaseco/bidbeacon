import type { InferInsertModel } from 'drizzle-orm';
import type {
    accountDatasetMetadata,
    ad,
    adGroup,
    advertiserAccount,
    amsMetrics,
    apiMetrics,
    campaign,
    changeHistorySyncState,
    entityChangeHistory,
    events,
    jobMetrics,
    performanceDaily,
    performanceHourly,
    reportDatasetMetadata,
    target,
    userAccountAccess,
    userPreferences,
} from '@/db/schema';

export interface DevSeedOptions {
    accountId: string;
    accountName: string;
    campaignCount: number;
    countryCode: string;
    dayCount: number;
    merchbaseUserId: string;
    now: Date;
    seed: string;
}

export interface SeedTarget {
    adGroupId: string;
    adId: string;
    campaignId: string;
    bidAmount: number;
    conversionRate: number;
    negative: boolean;
    salesWeight: number;
    startDayOffset: number;
    state: string;
    targetId: string;
    unitPrice: number;
}

export interface SeedAdStructure {
    ads: InferInsertModel<typeof ad>[];
    adGroups: InferInsertModel<typeof adGroup>[];
    campaigns: InferInsertModel<typeof campaign>[];
    targets: InferInsertModel<typeof target>[];
    servingTargets: SeedTarget[];
}

export interface DevSeedPlan {
    accountId: string;
    advertiserAccountId: string;
    countryCode: string;
    fromDay: string | null;
    merchbaseUserId: string;
    rows: {
        accountDatasetMetadata: InferInsertModel<typeof accountDatasetMetadata>[];
        ad: InferInsertModel<typeof ad>[];
        adGroup: InferInsertModel<typeof adGroup>[];
        advertiserAccount: InferInsertModel<typeof advertiserAccount>[];
        amsMetrics: InferInsertModel<typeof amsMetrics>[];
        apiMetrics: InferInsertModel<typeof apiMetrics>[];
        campaign: InferInsertModel<typeof campaign>[];
        changeHistorySyncState: InferInsertModel<typeof changeHistorySyncState>[];
        entityChangeHistory: InferInsertModel<typeof entityChangeHistory>[];
        events: InferInsertModel<typeof events>[];
        jobMetrics: InferInsertModel<typeof jobMetrics>[];
        performanceDaily: InferInsertModel<typeof performanceDaily>[];
        performanceHourly: InferInsertModel<typeof performanceHourly>[];
        reportDatasetMetadata: InferInsertModel<typeof reportDatasetMetadata>[];
        target: InferInsertModel<typeof target>[];
        userAccountAccess: InferInsertModel<typeof userAccountAccess>[];
        userPreferences: InferInsertModel<typeof userPreferences>[];
    };
    summary: Record<string, number>;
    throughDay: string | null;
    timezone: string;
}
