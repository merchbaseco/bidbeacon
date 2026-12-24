# Remote MCP

The MCP server runs inside the API server, at `https://bidbeacon.merchbase.co/mcp`. `https://bidbeacon-api.merchbase.co/mcp` is an alias. Its tools are the operations in [cli-spec.md](cli-spec.md); their descriptions and the server instructions are in `src/mcp/operation-definitions.ts`.

- It is stateless and offers tools only. It needs no sticky sessions.
- A failed operation is a normal tool result with `isError` and our error JSON. `server.ts` replaces the SDK's call handler so that bad input gets that shape too.
- Tool annotations are hints. Creating something enabled can start spending, so approval belongs to the MCP host.

## Sign-in

- Only a person's OAuth token through Cloudflare Access works. API keys are refused.
- Account access is looked up on every request.
- Clients find the sign-in server at `/.well-known/oauth-protected-resource`, with or without `/mcp` at the end. The answer names the host that was asked, so the proxy must pass the original `Host` on. Any other host gets a 404.
- Requests from a web page are accepted only from `https://bidbeacon.merchbase.co`. Native clients send no `Origin`.
- `401` means sign in again, `403` means no access, and `503` means the access check is down.
- In development there is no token. Use a loopback host and send its own address as `Origin` on POST. `BIDBEACON_MCP_RESOURCE_URL` is only used there, and must end in `/mcp`.

## Icon

Clients refuse an SVG icon or one from another host, so both hosts serve `icon.png`. Rebuild it with `bun run brand:icon`.

## Amazon Ads skill

`skills/bidbeacon-amazon-ads` holds optional recipes for reviews, launches and recovery. They hold judgment, not copies of the schemas. The tools must work without them.

## Tests

`src/mcp/*.test.ts` run with `bun run test`. `server.integration-check.ts` needs `bun run test:integration`.
