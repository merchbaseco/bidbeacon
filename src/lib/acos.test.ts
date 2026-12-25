import { describe, expect, it } from 'vitest';
import { calculateAcos, calculateAcosPercent } from '@/lib/acos';

describe('ACOS', () => {
    it('divides spend by sales, as a fraction or a percentage', () => {
        expect(calculateAcos({ spend: 10, sales: 40 })).toBe(0.25);
        expect(calculateAcosPercent({ spend: 10, sales: 40 })).toBe(25);
    });

    it('is zero when there are sales without spend', () => {
        expect(calculateAcos({ spend: 0, sales: 40 })).toBe(0);
        expect(calculateAcosPercent({ spend: 0, sales: 40 })).toBe(0);
    });

    it.each([10, 0])('is blank when %s spend brought no sales', spend => {
        expect(calculateAcos({ spend, sales: 0 })).toBeNull();
        expect(calculateAcosPercent({ spend, sales: 0 })).toBeNull();
    });
});
