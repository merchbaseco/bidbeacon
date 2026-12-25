import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { target } from '@/db/schema';
import { buildTarget } from '@/operations/testing/fixtures';
import { TargetCache } from './target-cache';

const testDatabase = vi.hoisted(() => ({ current: undefined as undefined | Awaited<ReturnType<typeof import('@/operations/testing/create-test-database').createTestDatabase>> }));

vi.mock('@/db/index', async () => {
    const { createTestDatabase } = await import('@/operations/testing/create-test-database');
    testDatabase.current = await createTestDatabase();
    return { db: testDatabase.current.db };
});

const AD_GROUP_ID = '200000000000001';

describe('matching report rows to targets', () => {
    let cache: TargetCache;

    beforeAll(async () => {
        await testDatabase.current?.db
            .insert(target)
            .values([
                stored('keyword-exact', { targetType: 'KEYWORD', targetKeyword: 'deck the palms', targetMatchType: 'EXACT' }),
                stored('keyword-phrase', { targetType: 'KEYWORD', targetKeyword: 'deck the palms', targetMatchType: 'PHRASE' }),
                stored('keyword-broad', { targetType: 'KEYWORD', targetKeyword: 'deck the palms', targetMatchType: 'BROAD' }),
                stored('keyword-other-ad-group', { adGroupId: '200000000000002', targetType: 'KEYWORD', targetKeyword: 'surfing santa', targetMatchType: 'EXACT' }),
                stored('product-exact', { targetType: 'PRODUCT', targetAsin: 'B0TEST0001', targetMatchType: 'PRODUCT_EXACT' }),
                stored('product-similar', { targetType: 'PRODUCT', targetAsin: 'B0TEST0001', targetMatchType: 'PRODUCT_SIMILAR' }),
                stored('auto-close', { targetType: 'AUTO', targetMatchType: 'SEARCH_CLOSE_MATCH' }),
                stored('auto-loose', { targetType: 'AUTO', targetMatchType: 'SEARCH_LOOSE_MATCH' }),
                stored('auto-substitutes', { targetType: 'AUTO', targetMatchType: 'PRODUCT_SUBSTITUTES' }),
                stored('auto-complements', { targetType: 'AUTO', targetMatchType: 'PRODUCT_COMPLEMENTS' }),
            ]);
        cache = await TargetCache.build([AD_GROUP_ID, '200000000000002']);
    });

    afterAll(async () => {
        await testDatabase.current?.close();
    });

    it.each([
        ['deck the palms', 'EXACT', 'keyword-exact'],
        ['deck the palms', 'PHRASE', 'keyword-phrase'],
        ['deck the palms', 'BROAD', 'keyword-broad'],
        ['asin="B0TEST0001"', 'TARGETING_EXPRESSION', 'product-exact'],
        ['asin-expanded="B0TEST0001"', 'TARGETING_EXPRESSION', 'product-similar'],
        ['close-match', 'TARGETING_EXPRESSION_PREDEFINED', 'auto-close'],
        ['loose-match', 'TARGETING_EXPRESSION_PREDEFINED', 'auto-loose'],
        ['substitutes', 'TARGETING_EXPRESSION_PREDEFINED', 'auto-substitutes'],
        ['complements', 'TARGETING_EXPRESSION_PREDEFINED', 'auto-complements'],
    ])('matches %s (%s) to %s', (value, matchType, targetId) => {
        expect(cache.getTargetId(AD_GROUP_ID, value, matchType)).toBe(targetId);
    });

    it.each([
        ['a null value', null, 'EXACT'],
        ['a null match type', 'deck the palms', null],
        ['an unknown keyword', 'unknown keyword', 'EXACT'],
        ['a keyword of another ad group', 'surfing santa', 'EXACT'],
        ['an unknown product', 'asin="B0TEST0009"', 'TARGETING_EXPRESSION'],
        ['an unknown automatic group', 'some-new-match', 'TARGETING_EXPRESSION_PREDEFINED'],
    ])('throws on %s', (_label, value, matchType) => {
        expect(() => cache.getTargetId(AD_GROUP_ID, value, matchType)).toThrow();
    });
});

const stored = (targetId: string, overrides: Parameters<typeof buildTarget>[0]) => buildTarget({ id: targetId, targetId, adGroupId: AD_GROUP_ID, targetAsin: null, targetKeyword: null, ...overrides });
