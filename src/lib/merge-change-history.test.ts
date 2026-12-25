import { describe, expect, it } from 'vitest';
import { mergeChangeHistory } from './merge-change-history';

const NOON = Date.parse('2026-08-19T19:00:00.000Z');
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const change = (overrides: { changedAt?: number; source?: string; newValue?: string | null; fieldName?: string; entityId?: string; entityType?: string } = {}) => ({
    accountId: 'account',
    countryCode: 'US',
    localDate: '2026-08-19',
    entityType: 'target',
    entityId: 'target-1',
    eventType: 'bid_change',
    fieldName: 'bidAmount',
    previousValue: '0.45',
    newValue: '0.6',
    source: 'change_history',
    ...overrides,
    changedAt: new Date(overrides.changedAt ?? NOON),
});
const stored = (id: string, overrides: Parameters<typeof change>[0] = {}) => ({ ...change({ source: 'bidbeacon', ...overrides }), id });

describe('merging Amazon change history into stored changes', () => {
    it('removes nothing when Amazon returns nothing', () => {
        expect(mergeChangeHistory([stored('ours'), stored('stream', { source: 'ams' }), stored('amazon', { source: 'change_history' })], [])).toEqual({ rowsToInsert: [], duplicateIds: [] });
    });

    it.each([
        ['our own record first', ['bidbeacon', 'ams', 'change_history'], ['ams', 'change_history']],
        ['the Stream record when we have none', ['change_history', 'ams'], ['change_history']],
        ['a lone record', ['ams'], []],
    ])('keeps %s', (...[, sources, removed]) => {
        const rows = sources.map(source => stored(source, { source }));
        expect(mergeChangeHistory(rows, [change()])).toEqual({ rowsToInsert: [], duplicateIds: removed });
    });

    it.each([
        ['written as 0.60', { newValue: '0.60' }],
        ['dated five minutes later', { changedAt: NOON + 5 * MINUTE }],
        ['dated just before', { changedAt: NOON - 2 * SECOND }],
    ])('sees the same change when ours is %s', (...[, overrides]) => {
        expect(mergeChangeHistory([stored('ours', overrides)], [change()]).rowsToInsert).toEqual([]);
    });

    it("matches Amazon's 30.0 to our 30", () => {
        expect(mergeChangeHistory([stored('ours', { newValue: '30' })], [change({ newValue: '30.0' })]).rowsToInsert).toEqual([]);
    });

    it.each([
        ['more than five minutes away', { changedAt: NOON + 5 * MINUTE + 1 }],
        ['to another value', { newValue: '0.7' }],
        ['to another field', { fieldName: 'state' }],
        ['on another target', { entityId: 'target-2' }],
        ['on another kind of entity', { entityType: 'adGroup' }],
        ['to no value', { newValue: null }],
    ])('treats a stored change %s as a different one', (...[, overrides]) => {
        expect(mergeChangeHistory([stored('ours', overrides)], [change()])).toEqual({ rowsToInsert: [change()], duplicateIds: [] });
    });

    it('matches each record to the closest change and to only one', () => {
        const early = change({ changedAt: NOON });
        const late = change({ changedAt: NOON + 3 * MINUTE });

        expect(mergeChangeHistory([stored('ours', { changedAt: NOON + 3 * MINUTE + 2 * SECOND })], [early, late])).toEqual({ rowsToInsert: [early], duplicateIds: [] });
    });

    it('counts an event Amazon repeats across pages once', () => {
        expect(mergeChangeHistory([stored('ours')], [change(), change()])).toEqual({ rowsToInsert: [], duplicateIds: [] });
        expect(mergeChangeHistory([], [change(), change()]).rowsToInsert).toEqual([change()]);
    });

    it('gives two quick records of one source to two changes', () => {
        const rows = [stored('first', { changedAt: NOON + SECOND }), stored('second', { changedAt: NOON + 10 * SECOND })];
        expect(mergeChangeHistory(rows, [change(), change({ changedAt: NOON + MINUTE })])).toEqual({ rowsToInsert: [], duplicateIds: [] });
    });

    it('adds an Amazon change close to one stored earlier', () => {
        const next = change({ changedAt: NOON + MINUTE });
        expect(mergeChangeHistory([stored('amazon', { source: 'change_history' })], [next])).toEqual({ rowsToInsert: [next], duplicateIds: [] });
    });

    describe('when a value changes and returns within five minutes', () => {
        const ours = stored('ours', { newValue: '0.6', changedAt: NOON + SECOND });
        const away = { newValue: '0.7', changedAt: NOON + MINUTE };
        const back = { newValue: '0.6', changedAt: NOON + 2 * MINUTE };

        it('keeps every record when Amazon returns only the first change', () => {
            const rows = [ours, stored('away', { ...away, source: 'ams' }), stored('back', { ...back, source: 'ams' })];
            expect(mergeChangeHistory(rows, [change()])).toEqual({ rowsToInsert: [], duplicateIds: [] });
        });

        it('adds the return when only Amazon knows it', () => {
            expect(mergeChangeHistory([ours], [change(away), change(back)])).toEqual({ rowsToInsert: [change(away), change(back)], duplicateIds: [] });
        });

        it('adds the return when the change before it was stored the night before', () => {
            expect(mergeChangeHistory([ours, stored('away', { ...away, source: 'change_history' })], [change(back)])).toEqual({ rowsToInsert: [change(back)], duplicateIds: [] });
        });
    });
});
