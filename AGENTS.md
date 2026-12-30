# BidBeacon

Amazon Ads data and controls for people and agents: a Fastify and tRPC API, a worker that reads Amazon Marketing Stream, a React dashboard, the `bb` CLI and a remote MCP server. This is pre-beta, so prefer clean breaks to compatibility layers.

**This app changes real campaigns and spends real money.** Never create, change or archive anything on Amazon to test something. The normal test commands use a fake gateway.

## Read first

| Before you | Read |
| --- | --- |
| change anything that talks to Amazon, AWS, RankWrangler, Cloudflare or 1Password | [docs/providers.md](docs/providers.md). Check the facts you rely on against the vendor's live docs, fix or delete what is wrong, and add what you learn |
| "fix" something that looks odd | [docs/decisions.md](docs/decisions.md) |
| change `.env.schema`, `compose.yml`, the `Dockerfile` or a workflow | [docs/infrastructure.md](docs/infrastructure.md) |
| change a public operation | [docs/cli-spec.md](docs/cli-spec.md), [docs/search-field-catalog.md](docs/search-field-catalog.md), [docs/performance-api.md](docs/performance-api.md) |
| name something in the product | [CONTEXT.md](CONTEXT.md) |
| bump the version | [docs/release-process.md](docs/release-process.md) |

## Choosing a repo skill

- Before a product or architecture tradeoff, read [design-principles](.agents/skills/design-principles/SKILL.md).
- Before planning work or deciding whether a change is ready, read [project-goals](.agents/skills/project-goals/SKILL.md).
- Before deciding whether an idea is worth pursuing, testing an assumption or diagnosing a regression, read [empirical-research](.agents/skills/empirical-research/SKILL.md).

Read all three for a substantial new feature. Skip them for mechanical edits.

## Checks

- `bun run check:fast` is what CI runs. `bun run check` adds the integration tests and the build. Run it before pushing server code: **CI doesn't run most of the tests that check what we send to Amazon.**
- Use `bun run test`, not `bun test`.
- `bun run fix` formats and repairs lint. Fix the code instead of disabling a rule; our own rules are in `lint/`, the settings and every exception's reason in `oxlint.config.ts`.
- To see a change working, use the `verify-bidbeacon` skill. It runs on synthetic data and a fake Amazon.

## Shipping

- **Every push to `main` deploys production once Quality passes, docs included.** It restarts the server, worker and Caddy, and applies migrations at server start.
- `GET /api/live` reports the deployed commit. `GET /api/health` lists stale jobs.
- Never write to the production database without Zach's yes. Reading is fine.
- Never create a `.env`. It silently overrides `.env.schema` and has taken production down.
- After changing the schema in `src/db/schema.ts`, run `bun run db:generate` and read the SQL.
- After changing a public operation, run `bun run api-client:build`.

## Code

- No comments. Lint allows one-line `// WARNING:` for a trap the code can't show, mostly about outside systems.
- Resolve the account with `resolveAdvertiserAccount` in every operation that has one. Never fall back to the selected account.
- Use `privateProcedure` for anything only the signed-in dashboard may call.
- Wrap Amazon calls with `withTracking`, and wait for Amazon's answer before responding.
- `bucket_start` is UTC. `bucket_date` and `bucket_hour` are account-local. Never query one with the other's timezone.
- The server returns complete chart arrays with the gaps filled. The dashboard doesn't invent points.
- Memoize `Date` objects used in query keys, or the query refetches forever.
- Dashboard components come from coss ui (Base UI and Tailwind), copied into `src/dashboard/components/ui`.

## Elsewhere

- Issues live in Linear, team Products (`PRD`), label `BidBeacon`.
- Failed Stream messages: `bun run peek-dlq`.
- `.agents/cloud/bootstrap.sh` is a copy owned by the `zknicker/agents` repo. Don't edit it here.
