import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { DEFAULT_CHANGE_HISTORY_EVENT_TYPES, getChangeHistory } from './get-change-history';
import { spRequest } from './sp-api';

const fetchAmazon = vi.fn<(url: string, options: { body: string }) => Promise<Response>>();

vi.mock('@/utils/api-tracker', () => ({ withTracking: (...[, call]: [unknown, (record: () => void) => unknown]) => call(() => undefined) }));
vi.mock('./reauth', () => ({ refreshAccessToken: async () => 'test-token' }));
vi.mock('./rate-limit-store', () => ({ loadRateLimitState: async () => null, saveRateLimitState: async () => undefined }));

const WINDOW = { profileId: 1, fromDate: Date.parse('2026-12-19T08:00:00Z'), toDate: Date.parse('2026-12-20T08:00:00Z') };

const WHOLE_WINDOW = { ...WINDOW, eventTypes: DEFAULT_CHANGE_HISTORY_EVENT_TYPES };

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
        fetchAmazon.mockReset().mockImplementation(answerLikeAmazon);
        vi.stubGlobal('fetch', fetchAmazon);
        vi.stubEnv('BIDBEACON_ADS_API_CLIENT_ID', 'test-client');
        vi.useFakeTimers();
    });

    afterEach(async () => {
        await vi.runAllTimersAsync();
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it('asks for the whole account, because Amazon answers an unscoped request with no events', async () => {
        const answer = getChangeHistory(WHOLE_WINDOW);
        await vi.runAllTimersAsync();
        const { events } = await answer;

        expect(events).toEqual([budgetEvent, createdEvent]);
        const sent = JSON.parse(fetchAmazon.mock.calls[0]?.[1].body ?? '{}') as { eventTypes: EventTypes };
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
        expect(fetchAmazon).not.toHaveBeenCalled();
    });

    it('lets other Amazon calls through at once while a refused history call waits', async () => {
        fetchAmazon.mockImplementation(async url => (url.endsWith('/history') ? new Response('', { status: 429 }) : Response.json({ ok: true })));
        const history = getChangeHistory(WHOLE_WINDOW).catch((error: Error) => error);
        await vi.advanceTimersByTimeAsync(1000);
        expect(fetchAmazon).toHaveBeenCalledTimes(1);

        const bidEdit = spRequest({ apiName: 'spUpdateTargets', path: '/test', profileId: 1, body: {}, responseSchema: z.object({ ok: z.boolean() }) });
        await vi.advanceTimersByTimeAsync(1000);

        expect(fetchAmazon.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/history', '/test']);
        await expect(bidEdit).resolves.toEqual({ ok: true });
        await vi.runAllTimersAsync();
        await expect(history).resolves.toMatchObject({ statusCode: 429 });
    });

    it('keeps asking through nine refusals, at least 30 seconds apart and never sooner than Amazon says', async () => {
        vi.setSystemTime(Date.now() + 24 * 60 * 60_000);
        const askedAt: number[] = [];
        fetchAmazon.mockImplementation(async (...request) => {
            askedAt.push(Date.now());
            if (askedAt.length > 9) {
                return answerLikeAmazon(...request);
            }
            return new Response('', { status: 429, headers: askedAt.length === 5 ? { 'Retry-After': '200' } : {} });
        });

        const answer = getChangeHistory(WHOLE_WINDOW);
        await vi.runAllTimersAsync();

        await expect(answer).resolves.toMatchObject({ events: [budgetEvent, createdEvent] });
        const waits = askedAt.slice(1).map((...[time, index]) => time - (askedAt[index] ?? 0));
        expect(Math.min(...waits)).toBeGreaterThanOrEqual(30_000);
        expect(waits[4]).toBeGreaterThanOrEqual(200_000);
    });
});
