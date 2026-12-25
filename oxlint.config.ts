import { core, react } from '@zknicker/lint';
import { defineConfig, type OxlintOverride } from 'oxlint';
import { styleRulesOff } from './lint/style-rules-off.mjs';

const tests = ['**/*.test.{ts,tsx}', '**/*.integration-check.ts', '**/*.live-check.ts', 'src/operations/testing/**', 'tests/**'];

const effectHooks = {
    importNames: ['useEffect', 'useLayoutEffect', 'useInsertionEffect'],
    message: 'Derive the value while rendering, load it with a query, or handle it in the event. Effects are only for outside systems.',
    name: 'react',
};

const forbid = (files: string[], group: string[], message: string, paths: (typeof effectHooks)[] = []): OxlintOverride => ({
    excludeFiles: tests,
    files,
    rules: { 'no-restricted-imports': ['error', { paths, patterns: [{ allowTypeImports: true, group, message }] }] },
});

const serverCode = ['@/api/**', '@/db/**', '@/jobs/**', '@/mcp/**', '@/operations/**', '@/services/**', '@/worker/**', '@/amazon-ads/**'];
const serverCodeInBrowser = 'This would put server code in the browser bundle. Import its types, or call the API.';

export default defineConfig({
    extends: [core, react],
    env: { ...core.env, browser: true, node: true },
    globals: { Bun: 'readonly' },
    ignorePatterns: [
        ...(core.ignorePatterns ?? []),
        '**/dist/**',
        '.agents/**',
        // Links to .cursor/skills, which is linted.
        '.claude/**',
        'drizzle/**',
        'tooling/**',
        // Generated from the server's router.
        'packages/bidbeacon-api-client/src/app-router.d.ts',
        // Copied from coss ui and the chart kit. Rewriting them to our rules would make every update a merge by hand.
        'src/dashboard/components/{charts,ui}/**',
    ],
    jsPlugins: [{ name: 'bidbeacon', specifier: './lint/plugin.mjs' }],
    rules: {
        ...styleRulesOff,
        'bidbeacon/kebab-case-file': 'error',
        'bidbeacon/local-import-path': 'error',
        eqeqeq: ['error', 'always', { null: 'ignore' }],
        'func-style': ['error', 'expression'],
        'import/no-cycle': 'error',
        'landmines/no-comments': ['error', { allow: ['WARNING'], publicApi: ['/packages/[^/]+/src/'] }],
        'landmines/no-silent-catch': 'error',
        'no-console': 'error',
        'no-empty': 'error',
        'no-underscore-dangle': ['error', { allow: ['_def'], allowFunctionParams: false }],
        'no-use-before-define': ['error', { classes: false, functions: false, variables: false }],
        'no-unused-vars': ['error', { ignoreRestSiblings: true }],
        'typescript/no-explicit-any': 'error',
        'typescript/no-non-null-assertion': 'error',
        'zknicker/no-em-dash-copy': 'error',
    },
    overrides: [
        {
            // Every exception here says why it exists.
            files: ['oxlint.config.ts'],
            rules: { 'landmines/no-comments': 'off' },
        },
        {
            // These tests check the built CLI as a process, so starting one is the point.
            files: ['src/bidbeacon-cli-build.test.ts', 'tests/account-management-skill-package.test.ts', 'tests/cli/*.test.ts'],
            rules: { 'landmines/no-cold-start-in-test': 'off' },
        },
        {
            // Starting a CLI process or an in-memory Postgres is slow on a cold CI runner.
            files: ['vitest.config.ts', 'vitest.integration.config.ts', 'tests/live/*.ts'],
            rules: { 'landmines/no-flake-masking': 'off' },
        },
        {
            // The MCP transport takes its close handler as a property.
            files: ['src/mcp/http.ts'],
            rules: { 'unicorn/prefer-add-event-listener': 'off' },
        },
        {
            // Programs that print to a terminal, and the logger itself.
            files: ['scripts/**', 'design/**', '.cursor/**', 'src/utils/logger.ts'],
            rules: { 'no-console': 'off' },
        },
        forbid(['src/dashboard/**'], serverCode, serverCodeInBrowser, [effectHooks]),
        forbid(
            [
                // A canvas, a timer, the theme class and a socket: outside systems.
                'src/dashboard/components/header-lighthouse-canvas.tsx',
                'src/dashboard/routes/components/event-stream.tsx',
                'src/dashboard/routes/hooks/{use-realtime-ticket,use-theme,use-websocket}.ts',
                // Older effects that copy data into state. Don't add to them.
                'src/dashboard/routes/components/entity-details-dialog.tsx',
                'src/dashboard/routes/hooks/{use-reports,use-selected-account}.ts',
            ],
            serverCode,
            serverCodeInBrowser
        ),
        forbid(
            ['packages/**'],
            ['**/src/{api,db,jobs,mcp,operations,services,worker,amazon-ads,lib,utils}/**', '@/**'],
            'The packages talk to the server over HTTP. Only the generated types cross over.'
        ),
        forbid(['src/{db,utils,lib,operations,amazon-ads}/**'], ['@/api/**', '@/mcp/**', '@/worker/**', '@/dashboard/**'], 'Lower layers must not depend on the surfaces that call them.'),
        forbid(['src/worker/**'], ['@/api/**', '@/mcp/**', '@/dashboard/**'], 'The Stream worker runs without the API server.'),
    ],
});
