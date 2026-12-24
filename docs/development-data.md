# Synthetic development data

`bun run db:seed:dev` fills a **local** database with one invented advertiser account: six campaigns, two weeks of performance ending today, reports in every state, and an event stream. It writes local rows only and never calls Amazon.

```bash
BIDBEACON_DATABASE_HOST=127.0.0.1 BIDBEACON_DATABASE_PORT=5432 bun run db:seed:dev
```

- **It refuses any database that is not on loopback,** with no way to override. "Not production" would not be safe enough for a script that writes invented spend.
- It applies migrations first, then grants the account to the shared development user, then writes data. Without that grant the data is invisible to every request.
- It prints what it wrote. Boot scripts must keep that output: a seed that wrote nothing otherwise looks the same as one that worked.
- The same `--seed` always gives the same account. The other flags are in `scripts/seed-dev-data.ts`.

In development the dashboard needs no sign-in: open the loopback URL and you are the development user.

Cloud agents seed their own Postgres on every boot through `.agents/cloud/start.sh`, because data anchored to today goes stale in a snapshot.

`src/dev-seed/plan.test.ts` and `seed-dev-data.integration-check.ts` say what the seed must cover. Extend both when you add a page that needs data.
