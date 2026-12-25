import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CHANGE_HISTORY_EVENT_TYPES, getChangeHistory } from './get-change-history';

const throttledFetch = vi.hoisted(() => vi.fn<(url: string, options: { body: string }) => Promise<Response>>());

vi.mock('@/utils/api-tracker', () => ({ withTracking: (...[, call]: [unknown, (record: () => void) => unknown]) => call(() => undefined) }));
vi.mock('./reauth', () => ({ refreshAccessToken: async () => 'test-token' }));
vi.mock('./throttled-fetch', () => ({ AMAZON_ADS_API_RETRY: {}, throttledFetch }));

const WINDOW = { profileId: 1, fromDate: Date.parse('2026-12-19T08:00:00Z'), toDate: Date.parse('2026-12-20T08:00:00Z') };

const budgetEvent = {
    changeType: 'BUDGET_AMOUNT',
    previousValue: '300.0',
    newValue: '30.0',
    timestamp: Date.parse('2026-12-19T19:27:33.089Z'),
    entityType: 'CAMPAIGN',
    entityId: '100000000000001',
    metadata: { campaignBudgetType: 'DAILY_BUDGET' },
};
const createdEvent = { ...budgetEvent, changeType: 'CREATED', previousValue: null, newValue: 'CREATED' };

type EventTypes = Record<string, { eventTypeIds?: string[]; parents?: unknown[] }>;

const answerLikeAmazon = async (...[, options]: [string, { body: string }]) => {
    const { eventTypes } = JSON.parse(options.body) as { eventTypes: EventTypes };
    const inScope = Boolean(eventTypes.CAMPAIGN?.eventTypeIds?.length || eventTypes.CAMPAIGN?.parents?.length);
    const events = inScope ? [budgetEvent, createdEvent] : [];
    return Response.json({ events, pageSize: 200, pageOffset: 0, maxPageNumber: inScope ? 1 : 0, totalRecords: events.length });
};

describe('Amazon change history request', () => {
    beforeEach(() => {
        throttledFetch.mockReset().mockImplementation(answerLikeAmazon);
    });

    it('asks for the whole account, because Amazon answers an unscoped request with no events', async () => {
        const { events } = await getChangeHistory({ ...WINDOW, eventTypes: DEFAULT_CHANGE_HISTORY_EVENT_TYPES });

        expect(events).toEqual([budgetEvent, createdEvent]);
        const sent = JSON.parse(throttledFetch.mock.calls[0]?.[1].body ?? '{}') as { eventTypes: EventTypes };
        const wholeAccount = expect.objectContaining({ parents: [{ useProfileIdAdvertiser: true }] });
        expect(sent.eventTypes).toEqual({
            CAMPAIGN: wholeAccount,
            AD_GROUP: wholeAccount,
            AD: wholeAccount,
            KEYWORD: wholeAccount,
            PRODUCT_TARGETING: wholeAccount,
            NEGATIVE_KEYWORD: wholeAccount,
        });
    });

    it('refuses an event type without a scope instead of reporting no changes', async () => {
        await expect(getChangeHistory({ ...WINDOW, eventTypes: { ...DEFAULT_CHANGE_HISTORY_EVENT_TYPES, AD: { filters: ['STATUS'] } } })).rejects.toThrow('eventTypeIds or parents');
        expect(throttledFetch).not.toHaveBeenCalled();
    });
});
