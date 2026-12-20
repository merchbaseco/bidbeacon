---
summary: Remote stateless MCP transport, Cloudflare OAuth contract, tool inventory, and deployment checks.
read_when:
  - implementing or reviewing BidBeacon's remote MCP endpoint
  - deploying or integrating an MCP client with BidBeacon
---

# Remote MCP

BidBeacon exposes a remote, stateless MCP server at `https://bidbeacon.merchbase.co/mcp` and keeps `https://bidbeacon-api.merchbase.co/mcp` as an alias.
The endpoint uses the official TypeScript MCP SDK's Streamable HTTP transport. It is mounted in the existing Fastify API server and does not open a separate port or require a local Postgres service.

## Authentication

MCP requests on either exact hostname use a person OAuth access token through Cloudflare Access's API audience. The origin verifies the gateway assertion against that audience and maps its person binding to the canonical local grant. Customer service keys cannot use MCP. Discovery is served at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp` on the requested hostname; metadata and Bearer challenges keep that resource origin and advertise the configured Cloudflare issuer as the authorization server.

Each request resolves a fresh canonical Merchbase User and its explicit many-to-many advertiser-account memberships. Tools other than `list_advertiser_accounts` require `accountId`; dashboard selection never grants access. Browser-origin requests accept only the product UI origin. Native clients omit cookies and Origin.

Development uses the guarded offline identity on a loopback host and local database; send the local UI Origin on POST requests. No development token is minted. `BIDBEACON_MCP_RESOURCE_URL` supplies the HTTPS resource metadata fallback for loopback development and must end in `/mcp`, with no query or fragment. Hosted discovery derives the resource from the admitted request hostname.

## Tool contract

The public tool inventory is deliberately limited to the shared operation layer:

`list_advertiser_accounts`, `search`, `performance`, `create_sponsored_products_campaign`, `create_campaign`, `create_ad_group`, `create_ad`, `create_keyword_target`, `create_product_target`, `create_negative_keyword`, `create_negative_product_target`, `update_campaign`, `update_ad_group`, `update_ad`, and `update_target`.

Search returns paginated resource snapshots and range-aggregated resource metrics. Performance returns complete bounded Account, Product, Ad, Target, or Campaign time series without cursors. An explicit `comparisonDateRange` adds a second window, and `activity.impressionDays` says whether that subject served. Each daily point's `status` says whether the day is `SETTLED` or still an `ESTIMATE` that can move. See [the Performance contract](performance-api.md).

The server exposes tools only. It does not expose MCP resources, prompts, sampling, Apps, stdio transport, or selected-account/session state. Input and output JSON Schemas are generated from the operation schemas. Successful calls return the same JSON value as portable text content and `structuredContent`. Operation failures use the stable `{ error: { code, message, details } }` envelope documented in [the CLI contract](cli-spec.md).

Server info advertises the website and a same-origin 128x128 PNG icon at `/icon.png` (SEP-973). Clients require the icon to share the `/mcp` origin and refuse SVG, so both hosted origins serve the raster `icon.png` from `src/dashboard/public/`, through the reverse proxy's static file server. The icon and `favicon.ico` are rendered from the lighthouse source in `design/brand/icon/` (`bun run brand:icon`).

## Optional Amazon Ads skill

The public repository exposes the independently installable `bidbeacon-amazon-ads` Agent Skill in the skills.sh-compatible `skills/bidbeacon-amazon-ads` folder. Install it with `npx skills add merchbaseco/bidbeacon --skill bidbeacon-amazon-ads -g`. A production build also copies the same independently readable folder to `dist/skills/bidbeacon-amazon-ads`. Its compact router progressively discloses one recipe for the active job: account review, Campaign or ASIN investigation, optimization, campaign launch, negative targeting, pause/archive, partial-failure recovery, or explicit user-requested skill extension. Recipes contain high-level judgment, branching, and completion bounds without copying MCP schemas or worked request bodies.

The skill is optional. The MCP remains self-sufficient: tool names, generated schemas, validation errors, canonical outputs, and universal server instructions are enough for correct calls when the skill is absent.

## Deployment checks

The reverse proxy must forward `/mcp` and the two resource discovery paths for both hosted MCP hostnames to the API server, preserving the original `Host`, `CF-Access-Jwt-Assertion`, `Origin`, `Accept`, `Content-Type`, `Mcp-Protocol-Version`, `Mcp-Session-Id`, and `Last-Event-ID` headers. The server is stateless, so do not add sticky-session or in-memory session requirements.

Verify without opening a listening test port:

```bash
bun run test --run src/mcp/auth.test.ts src/mcp/http.test.ts src/mcp/server.test.ts
bun run test:integration src/mcp/server.integration-check.ts
```

`server.integration-check.ts` boots PGlite, so it belongs to the integration lane and takes the second command; see "Two lanes, on purpose" in `docs/testing.md`.

The MCP tests use the SDK's linked in-memory transport and Fastify injection. They do not contact an identity provider, Amazon Ads, or a database service.
