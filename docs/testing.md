# Testing

| Command | What it runs | When |
| --- | --- | --- |
| `bun run check:fast` | Environment contract, format, lint, types, `*.test.ts` | CI, on every push and pull request |
| `bun run test:integration` | `*.integration-check.ts`: real SQL on an in-memory Postgres (PGlite) | By hand |
| `bun run check` | Both, plus the build | By hand, before pushing server code |

**Neither CI nor the deploy runs the integration tests.** They hold the exact checks of campaign, ad group and ad writes to Amazon, most checks of the numbers, and all SQL. CI stays near a minute on purpose, so don't move them into it or widen the `include` in `vitest.config.ts`. A new test that needs a database takes the `.integration-check.ts` suffix.

## Rules

- Tests never reach the network. `tests/refuse-network.ts` refuses every host but this machine. It can't see inside programs a test starts.
- Test operations through the operation layer with `createTestDatabase` and `createFakeAmazonAdsGateway`, not by mocking the database.
- For anything a vendor sends us, use a recorded shape, with ids and amounts changed. Amazon's published schemas are not what arrives.
- A bug fix comes with a test that fails without it.

The fixture builders are in `src/operations/testing/`.

## The one live test

`bun run smoke:live-amazon` creates a real paused campaign, edits it and archives it. No other command finds it, and it skips itself unless `BIDBEACON_RUN_LIVE_SMOKE=true`. Never run it without Zach's explicit yes.
