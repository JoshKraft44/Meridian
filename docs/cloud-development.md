# Shuttle development

Use the existing Meridian checkout on `codex/shuttle-cloud-setup`. Read AGENTS.md and the tracked [preflight](shuttle-preflight.md). Production deployment, inventory automation and storefront mutations require separate authorization.

| Railway target | Value |
| --- | --- |
| Project | superb-mercy · `768bf79b-04cb-4d1d-87f4-dbe351794d98` |
| Environment | development · `bbafe1ed-3fc1-40da-b026-01d88990114e` |
| Service | shuttle-dev · `838adfe1-db66-48f8-ad12-a9a3dd318735` |
| Database | Postgres-kY4r, private to development |
| App | https://shuttle-dev-development.up.railway.app/shuttle |

## Local development

Use Node 22 and PostgreSQL client/server tools. The cloud installation prepares these tools. On this machine `bin/shuttle-local.sh` uses a certificate-verified TLS connection to an isolated cluster on 127.0.0.1:55432. It starts PostgreSQL when needed, overrides the inherited database URL, clears store and Railway credentials in its child process and disables the scheduler. The local account is `shuttle-local`; its generated password is in the owner-only file `/workspace/.shuttle-local/login-password`. Keep the local database and credentials outside Git.

```sh
bash bin/cloud-setup.sh
bash bin/shuttle-local.sh npm run test:shuttle
bash bin/shuttle-local.sh python3 tests/shuttle-browser.py
bash bin/shuttle-local.sh
```

The setup runs npm ci, Prisma generation, local schema initialization, type checking and the production build. The browser test uses installed Playwright Python and Chromium with the built app. The last command starts the fixture UI on local port 5317. A later machine must restart these processes. No gateway or public PostgreSQL route is needed.

## Deployment

Push the reviewed milestone to the development branch. Use an environment-scoped Railway project token and direct runtime bindings for RAILWAY_PROJECT_ID, RAILWAY_ENVIRONMENT_ID and RAILWAY_SERVICE_ID. The deployment command verifies the token, domain and service database before uploading the committed branch archive. Set SHUTTLE_RAILWAY_CLI to the official CLI executable if it is outside PATH.

```sh
NODE_USE_ENV_PROXY=1 node bin/deploy-shuttle.mjs
```

The script excludes the production `.railway/railway.ts`, sets the pre-deploy command and readiness path on the verified development service through Railway’s API, then reads those settings back before upload. The Railway pre-deploy applies only the additive Shuttle tables in the existing development database. It starts a private copy of the built app with temporary local credentials and tests sign-in, a selective preview, fixture apply and a persistent notification. The public development app reads that receipt from its own process at `/api/shuttle/health` and returns the exact revision. Watch the deployment through SUCCESS and verify that revision over HTTPS.

The legacy Meridian migrations lack a complete initial baseline. The development service already has that baseline. Never reset the service database or use forced schema reconciliation.

## Account access and field mapping

The dev workspace exposes the read-only Meridian dashboard and the Shuttle tab. See the [workspace guide](shuttle-workspace.md) for catalog filters, draft transfers, selected update previews and sale polling. Fixture execution is isolated in the development database. A verified read-only Shopify/Etsy public sample can be rerun with `NODE_USE_ENV_PROXY=1 node bin/shuttle-audit.mjs` from the configured outer shell. Only aggregate results are printed.

Register the additional Etsy callback `https://shuttle-dev-development.up.railway.app/api/etsy/callback` on the existing Etsy app. Log into the hosted workspace and select **Connections → Connect Etsy**. It requests listings_r, shops_r, profile_r and transactions_r and stores the new grant in ShuttleEtsyConnection. **Test refresh and seller reads** rotates that development token, persists the result, and checks listings, offerings, images, dimensions, update timestamps and shipping profiles. The first release check after a new grant runs the seller reads and a bounded catalog audit. It records the capability results in the development workspace and prints aggregate evidence in Railway. Keep existing production callbacks and tokens separate. Shopify catalog reads use the app’s authorized client credentials. See the [field compatibility table](shuttle-fields.md).

The in-app notification list stores fixture receipts and live matched-sale alerts. No external notification channel or storefront automation is enabled.
