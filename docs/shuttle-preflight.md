# Shuttle development preflight

Target `codex/shuttle-cloud-setup` → Railway **development / shuttle-dev**. Only the reviewed branch archive may be uploaded. Never apply `.railway/railway.ts`. Local development and automated tests use an isolated PostgreSQL cluster. Schema changes for the hosted app run **on Railway** and are checked through the development HTTPS app. No gateway, VPN, or cloud-to-Railway SQL connection is required.

| Check | Evidence / next action |
| --- | --- |
| Checkout | Read AGENTS.md and docs/cloud-development.md at 8e6bec9. Remote branch matched. |
| Credentials and deployment | Railway projectToken and serviceInstance verified development / shuttle-dev, with all three saved IDs matching. The remote branch accepted the preflight commit. Verify the new deployment separately. |
| Node, installation, Prisma, checks and build | Node 22.23.5, npm ci, Prisma generate, isolated db push, npm run check and npm run build passed on the baseline. Check reported 16 pre-existing UI warnings. |
| Local persistence | Passed on 127.0.0.1:55432 with Prisma and TLS 1.3. Created the schema; a fresh client connection read the persisted fixture, manual match, receipt and read state. |
| Hosted schema and persistence | Initial upload 937e16e served the new app, but its readiness endpoint returned 503. Railway used its saved service commands. The deploy helper now sets and verifies the development service commands. On 87616c7 Railway logged TLS 1.3 and the authenticated fixture apply/read-back; the separate public process returned HTTP 200 and the persisted receipt for that SHA. |
| Shopify | Read-only Admin API 2026-10 sample: first 40 products, 50 variants, 275 images, one location. All 40 product and 50 variant timestamps and 50 weights were present. Variant image reads succeeded with no assigned variant images. No missing grants for these reads. |
| Etsy | Etsy key ping passed. After owner consent the development callback redirected successfully and the hosted workspace loaded. The separate development token refreshed and persisted. Verified listing timestamp, dimensions and units, weight and unit, one inventory product/offer, 10 images and 13 shipping profiles. A broader seller inventory sample hit an Etsy per-request rate limit; the audit now spaces reads and honors Retry-After. |
| Matching and field compatibility | First 40 products: 20 distinct shuttle.etsy_id values, 2/50 variants with a SKU (the same SKU on 2 products), zero explicit image-ID metafields, 272/275 image filenames with an Etsy-like ID. Four filename IDs occur on multiple products. Public Etsy reads confirmed 10/10 sampled listing IDs, 95 images, 87 filename IDs on the expected product and 10 timestamps. Other links, offerings and catalog-wide ambiguity remain unverified. More Shopify pages exist. |
| Design | Original Shuttle screens and update-menu screenshot pending from owner. No visual parity claim. |
| Notifications and safety | Five automated tests passed, including simultaneous retries, deduplication, stale and reverse previews, field restrictions, receipt persistence and locked targets. The in-app notification is the test destination. External delivery is unconfigured. |
| Browser and resilience | Local Chromium passed normal authentication, manual conflict review, filters, empty results, sorting, both directions, selective previews, apply, read state across reload, mobile overflow, blocked legacy sync and sign-out. Public hosted sign-in is tracked separately. |

Keep fixture results separate from live integration results. Record deployment ID and browser evidence before marking the hosted build complete.

> Finish a deployed, usable development app with working fixture-based flows wherever live access is blocked. Clearly distinguish implemented, tested-live, simulated and blocked features. Don’t stop at a plan, and don’t enable live storefront writes or inventory automation without my approval.
