import { expect, it } from 'vitest';
import { updateTargetBidInputSchema } from '@/types/ads-api';

const accepts = (bidAmount: number) => updateTargetBidInputSchema.safeParse({ accountId: 'acc_123', targetId: 't_123', bidAmount }).success;

it('accepts only positive target bids in whole cents', () => {
    expect([10, 1.23].map(accepts)).toEqual([true, true]);
    expect([0, -1, 1.234].map(accepts)).toEqual([false, false, false]);
});
