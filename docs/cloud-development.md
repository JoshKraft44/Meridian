# Shuttle development environment

Railway project: `superb-mercy` (`768bf79b-04cb-4d1d-87f4-dbe351794d98`).
Environment: `development` (`bbafe1ed-3fc1-40da-b026-01d88990114e`).
App: `shuttle-dev` (`838adfe1-db66-48f8-ad12-a9a3dd318735`).
Database: `Postgres-kY4r`, separate from production with no copied records or OAuth tokens.
URL: https://shuttle-dev-development.up.railway.app

## Cloud setup

Use the Meridian repository with Node 22. Copy variables from the local, ignored `.env.cloud` into the cloud environment; copy values without the surrounding quotes. Preserve dollar signs in `ADMIN_PASSWORD_HASH`. This uses the existing Meridian login with a separate session secret.

Setup command:

```sh
bash bin/cloud-setup.sh
```

`.env.cloud` uses the approved external development database endpoint, `caboose.proxy.rlwy.net:22954`, with `sslmode=require`. Prisma connectivity and an active TLS session were verified. The deployed Railway app uses the private database address. Allow outbound TCP to this host and port in the coding environment; Railway private hostnames are not reachable from external coding environments.

For a local preview, use `npm run dev -- --host 0.0.0.0 --port 3000`. Override `ORIGIN` with the preview URL if testing the built server. Keep `PUBLIC_APP_URL` on the stable Railway URL for OAuth callbacks; a local preview cannot receive a callback intended for the Railway app.

The cloud environment needs package registry access, Prisma engine downloads, GitHub, the Shopify shop hostname, `api.etsy.com`, `openapi.etsy.com`, image hosts used by fixtures, and the development database endpoint. Railway deployment also needs `backboard.railway.com` and the upload hosts used by its CLI. PostgreSQL uses TCP, so an HTTPS-only allowlist is insufficient.

## Development deployment

The initial deployment is uploaded from this checkout; it does not automatically follow the production branch. Future cloud work needs an environment-scoped `RAILWAY_TOKEN` to deploy. The local Railway OAuth login returned `Not Authorized` when creating a project token. Create a project token scoped to **development** in Railway project settings, then add it as `RAILWAY_TOKEN` in the cloud environment. Do not copy the local Railway login or use a workspace-wide token.

With Railway CLI installed:

```sh
railway up --project 768bf79b-04cb-4d1d-87f4-dbe351794d98 --environment bbafe1ed-3fc1-40da-b026-01d88990114e --service 838adfe1-db66-48f8-ad12-a9a3dd318735 --detach
```

The development service runs `npx prisma generate && npm run build`, initializes its schema with `npx prisma db push`, then starts `node build`. Existing migrations lack a complete initial baseline, so `prisma migrate deploy` alone cannot initialize an empty database. Establish a migration baseline during the rebuild before adopting migration-only deployments. Never use `db push --accept-data-loss` against shared data.

`.railway/railway.ts` manages the production Meridian service. Do not apply that configuration to development. Keep development targets explicit in deployment commands.

## Account connections

The app credentials in `.env.cloud` belong to live Shopify and Etsy accounts. `DISABLE_SCHEDULER=true` disables automatic sync, review writes and social publishing; it does not restrict manual API writes. Do not run live mutation tests. Build fixtures and preview/dry-run behavior before enabling inventory or listing changes.

OAuth tokens are intentionally not copied from production. Add these callback URLs to the existing apps without removing their production callbacks, then authorize the development instance when integration testing requires it:

- Shopify: `https://shuttle-dev-development.up.railway.app/api/shopify/callback`
- Etsy: `https://shuttle-dev-development.up.railway.app/api/etsy/callback`

These registrations and browser authorizations are not completed by setting environment variables. Confirm required scopes and Etsy order-address access before building fulfillment imports. Do not refresh or reuse production Etsy OAuth tokens in development.

Meta and Gemini credentials are excluded because the Shuttle rebuild does not need them. `JUDGEME_API_TOKEN` is only needed if Judge.me review imports are included. No Redis, object storage or separate worker has been added; start with the existing monolith and Postgres.

## Long task checkpoints

Commit the environment preparation first. Build mapping/import previews next, then idempotent sync and its tests, then UI. Record completed checks and the next step in a tracked task note at each milestone. Export and verify existing Shuttle mappings/settings before cutover, and keep a single owner of inventory updates.
