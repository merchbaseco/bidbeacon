const SEED_UUID_PREFIX = '5eed0000';
const HEX_RADIX = 16;
const COUNTER_WIDTH = 12;

export const SEED_UUID_LIKE_PATTERN = `${SEED_UUID_PREFIX}-%`;

export const createSeedIds = () => {
    let counter = 0;

    return {
        next: () => {
            counter += 1;
            return `${SEED_UUID_PREFIX}-0000-4000-8000-${counter.toString(HEX_RADIX).padStart(COUNTER_WIDTH, '0')}`;
        },
    };
};

export type SeedIds = ReturnType<typeof createSeedIds>;
