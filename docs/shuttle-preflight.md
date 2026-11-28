# Shuttle development preflight

Target `codex/shuttle-cloud-setup` → Railway **development / shuttle-dev**. Only the reviewed branch archive may be uploaded. Never apply `.railway/railway.ts`. Local development and automated tests use an isolated PostgreSQL cluster. Schema changes for the hosted app run **on Railway** and are checked through the development HTTPS app. No gateway, VPN, or cloud-to-Railway SQL connection is required.

| Check | Evidence / next action |
| --- | --- |
| Checkout | Read AGENTS.md and docs/cloud-development.md at 8e6bec9. Remote branch matched. |
| Credentials and deployment | Direct runtime bindings were present. Railway's token identity returned production in this instance and refused the development service lookup. Do not deploy until the token verifies against the development environment. The existing development login endpoint served HTTP 200; that does not prove this branch is deployed. |
| Node, installation, Prisma, checks and build | Run the Node 22 local setup and tests. |
| Local persistence | Check the isolated local database with Prisma across connections. |
| Hosted schema and persistence | Run development pre-deploy inside Railway. Verify a fixture preview and a persistent notification through the deployed app after signing in. |
| Shopify | Live Admin 2026-10 read succeeded for products, variants, updatedAt, images, metafields, locations and shipping weights. Catalog coverage is tracked separately. |
| Etsy | Application key ping previously passed. Independent development callback, consent, refresh, listings, inventory, images, shipping profiles, dimensions and timestamps still need live evidence. No production tokens. |
| Matching and field compatibility | Measure catalog evidence; ambiguous and unsupported changes need review. |
| Design | Original Shuttle screens and update-menu screenshot pending from owner. No visual parity claim. |
| Notifications and safety | In-app test destination first. No live writes, inventory changes or automatic sync. |
| Browser and resilience | Exercise both directions, filters, sorting, manual matches, selected previews, retries, replay, duplicate suppression, reverse sync and persistence. |

Keep fixture results separate from live integration results. Record deployment ID and browser evidence before marking the hosted build complete.

> Finish a deployed, usable development app with working fixture-based flows wherever live access is blocked. Clearly distinguish implemented, tested-live, simulated and blocked features. Don’t stop at a plan, and don’t enable live storefront writes or inventory automation without my approval.
