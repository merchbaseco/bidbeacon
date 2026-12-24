# Infrastructure

BidBeacon runs as a Docker Compose stack on the Mac mini: `bidbeacon-server`, `bidbeacon-worker`, `bidbeacon-caddy` and `bidbeacon-postgres`. Caddy listens on `127.0.0.1:8091`, and the `mac-mini-srv` Cloudflare tunnel publishes it at `https://bidbeacon.merchbase.co`. Postgres is bound to loopback, so nothing off the mini can reach it.

## Environment

`.env.schema` is the only place variables are declared. There is no `.env` for development, CI or deploys, and creating one breaks things: see [providers.md](providers.md).

| Where | How values arrive |
| --- | --- |
| Local development | `varlock run` reads the 1Password Development vault |
| CI | Offline. `VARLOCK_ENV=test` gives fake values. Only the install step reads 1Password |
| Deploy | `scripts/deploy-with-varlock.ts` reads the Production vault and hands values to Compose |
| Running containers | Values are fixed when the container is created. Containers never contact 1Password |

Credentials issued to this project are named `BIDBEACON_*`. Shared ones keep their owner's prefix (`MERCHBASE_*`) and point at the shared 1Password item. `MERCHBASE_API_KEY`, `BB_BASE_URL` and `BB_STORAGE_DIR` are not in the schema because the CLI reads them on other people's machines.

| Identity | Can read | Held by |
| --- | --- | --- |
| `GH_DEPLOY_AGENT_PRODUCTION_OP_TOKEN` | Production and Development vaults | GitHub `production` environment, `main` only |
| `GH_CI_OP_TOKEN` | CI vault: copies of the two install keys | GitHub repository secret |
| `CLOUD_AGENTS_DEVELOPMENT_OP_TOKEN` | Development vault | Each cloud agent platform |

### Adding a variable

1. Declare it in `.env.schema` with `@sensitive` or `@public`, a `test` value and its `op()` references.
2. Add its bare name to `environment:` for each service that reads it. If no container may have it, add it to `notDeliveredNames` in `scripts/env-contract-check.ts` with the reason.
3. Run `bun run env:contract`.

The three `POSTGRES_*` names are the only ones Compose still interpolates, because the image demands them. They are read only when the data volume is first created, so give a recreated database a password without a `$`.

### Development-only settings

- `BIDBEACON_AMAZON_ADS_GATEWAY=fake` records the creates, updates and archives made through operations instead of sending them. Dashboard bid edits, reports and exports don't go through it; the fake credentials that come with it make those fail. Production refuses to start operations with it.
- `BIDBEACON_DEV_HOST` is the dashboard dev server's address, loopback by default. Cursor needs `0.0.0.0` to find the port, and sets it in `.cursor/environment.json`.
- `BIDBEACON_DISABLE_SERVER_JOB_RUNNER` is on in development, so a local server does not run jobs.

## Deploying

A push to `main` deploys once Quality passes for that commit. To redeploy or roll back to a commit on `main`:

```bash
gh workflow run "Deploy Stack" -R merchbaseco/bidbeacon --ref main -f ref=<40-character-sha>
```

The shared workflow in `merchbaseco/workflows` syncs `/Users/zknicker/srv/bidbeacon` and runs `bun run deploy`. That builds the images, starts the stack, compares the secrets in each container with the schema, and installs the `bb` wrapper on the mini. Migrations run when the server starts. The workflow then waits for `/api/live` to report the new commit.

**A rollback does not undo migrations.** Old code then runs against the newer schema, so check what the migrations since that commit dropped.

`bun run deploy:dry-run` proves that every secret reference resolves without shipping anything.

## Health

| URL | Meaning | Who reads it |
| --- | --- | --- |
| `/api/live` | The database answers. Includes the deployed commit | The server and Caddy probes, and the deploy check |
| `/api/health` | 503 when a job or the Stream poll is stale, naming which in `failing` | The outside watcher |

The checks and their limits are in `src/health/health-checks.ts`. A paused worker fails `ams-stream` after five minutes. Never point a container probe at `/api/health`: the worker and Caddy wait for a healthy server, so one late job would block them from starting.

## Sign-in

- Production uses Cloudflare Access with Google. The browser, the API and internal calls have separate audiences.
- The access authority pushes who-may-do-what snapshots to `https://bidbeacon-internal.merchbase.co/api/internal/access-snapshot`. Ordinary checks read our local copy. A revoked user's live connections close.
- The server holds its own service credential. The worker gets only the authority's address.
- Development has no sign-in. It needs `NODE_ENV=development` and a loopback database.
