import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    plugins: [tsconfigPaths()],
    test: {
        environment: 'node',
        setupFiles: ['tests/refuse-network.ts'],
        include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
        testTimeout: 30_000,
        hookTimeout: 30_000,
    },
});
