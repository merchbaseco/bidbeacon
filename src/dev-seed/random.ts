const MODULUS = 2_147_483_647;
const MULTIPLIER = 48_271;
const HASH_MULTIPLIER = 31;

export interface SeededRandom {
    between(min: number, max: number): number;
    chance(probability: number): boolean;
    int(min: number, max: number): number;
    next(): number;
    pick<T>(values: readonly T[]): T;
    poisson(mean: number): number;
    shuffle<T>(values: readonly T[]): T[];
}

export const createSeededRandom = (seed: string): SeededRandom => {
    let state = hashSeed(seed);

    const next = () => {
        state = (state * MULTIPLIER) % MODULUS;
        return (state - 1) / (MODULUS - 1);
    };

    const between = (min: number, max: number) => min + next() * (max - min);
    const int = (min: number, max: number) => Math.floor(between(min, max + 1));

    const pick = <T>(values: readonly T[]): T => {
        const value = values[int(0, values.length - 1)];
        if (value === undefined) {
            throw new Error('Cannot pick from an empty list.');
        }
        return value;
    };

    const poisson = (mean: number) => {
        if (mean <= 0) {
            return 0;
        }
        const limit = Math.exp(-mean);
        let count = 0;
        let product = next();
        while (product > limit) {
            count += 1;
            product *= next();
        }
        return count;
    };

    const shuffle = <T>(values: readonly T[]) => {
        const shuffled = [...values];
        for (let index = shuffled.length - 1; index > 0; index -= 1) {
            const swapIndex = int(0, index);
            const current = shuffled[index];
            const swap = shuffled[swapIndex];
            if (current !== undefined && swap !== undefined) {
                shuffled[index] = swap;
                shuffled[swapIndex] = current;
            }
        }
        return shuffled;
    };

    return {
        between,
        chance: (probability: number) => next() < probability,
        int,
        next,
        pick,
        poisson,
        shuffle,
    };
};

const hashSeed = (seed: string) => {
    let hash = 7;
    for (let index = 0; index < seed.length; index += 1) {
        hash = (hash * HASH_MULTIPLIER + seed.charCodeAt(index)) % MODULUS;
    }

    return hash === 0 ? 1 : hash;
};
