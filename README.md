# BidBeacon

BidBeacon keeps a Sponsored Products advertiser's Amazon Ads data close to live, and lets people and agents read it and change campaigns. It combines Amazon Marketing Stream, Amazon's reports and its change history into one set of numbers, and offers them four ways:

- a **dashboard** at https://bidbeacon.merchbase.co
- a **remote MCP server** at `https://bidbeacon.merchbase.co/mcp` ([docs/mcp.md](docs/mcp.md))
- the **`bb` CLI** ([packages/bidbeacon-cli](packages/bidbeacon-cli/README.md))
- a **typed HTTP client** ([packages/bidbeacon-api-client](packages/bidbeacon-api-client/README.md))

## Run it

```bash
bun install --frozen-lockfile
bun run dev
```

The dashboard opens on http://127.0.0.1:4173 with no sign-in. It needs a Postgres on this machine; `bun run db:seed:dev` fills one with invented data ([docs/development-data.md](docs/development-data.md)). Settings come from 1Password through `.env.schema`. Don't create a `.env`.

| Command | What it does |
| --- | --- |
| `bun run dev` | API server and dashboard, without background jobs |
| `bun run worker` | The Marketing Stream worker. **It consumes real queue messages** |
| `bun run bb -- <command>` | The CLI, from this checkout |
| `bun run check:fast` | What CI runs |
| `bun run check` | That, plus integration tests and the build |

## Amazon Ads skill

An optional agent skill with recipes for account reviews, launches and optimization:

```bash
npx skills add merchbaseco/bidbeacon --skill bidbeacon-amazon-ads -g
```

## Where to go next

- [AGENTS.md](AGENTS.md): rules for working in this repo
- [CONTEXT.md](CONTEXT.md): what the words mean
- [docs/providers.md](docs/providers.md): what we learned about Amazon and other outside systems
- [docs/decisions.md](docs/decisions.md): choices that look odd and why
- [docs/infrastructure.md](docs/infrastructure.md): environment, deploys and health
- [docs/testing.md](docs/testing.md) and [docs/release-process.md](docs/release-process.md)
