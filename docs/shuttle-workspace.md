# Shuttle in Meridian

The Shuttle tab opens the live development catalog. All listings represents each matched pair once and includes listings available on only one platform. Shopify and Etsy change the search, state and organization filters. Both storefronts remain visible on a pair. Use the updated-date sort for either platform or sort by title. Inventory counts may be unavailable for untracked listings. Creation, last catalog read and transfer dates appear in listing details.

The catalog shows 100 rows per page by default. Choose 25, 50, 100 or 200 under **Rows per page**. Changing the size returns to the first page with the current filters. Use **Previous** and **Next** above or below the table.

Use **Quick Edit** to set a listing’s title, quantity or status. A matched row shows both storefronts, with separate inputs for variants where available. Save keeps the popup open. Close it with **×**, Escape or a click outside. In Fixtures, Save updates the catalog. In the live catalog, Save draft records the intended changes in Meridian for review.

Use **View** to open a listing on either storefront in a new tab. When a listing sold before it was copied, use **Ignore** in its row or open its details to confirm the sale if stock does not show it as sold out. Use **Match → Ignored** to find and restore these listings.

When both listings in an automatic match were excluded in the original Shuttle, they appear together under **Ignored**. **Restore pair** returns both listings to the catalog and preserves the link. A match with only one excluded listing stays visible. Confirming a match manually clears both exclusions.

## Matching and updates

The importer reads Shopify and Etsy through the existing authorized development connections and replaces each complete catalog snapshot atomically. A failed refresh preserves the previous snapshot. The matching pass uses stored Etsy listing IDs, Etsy image IDs confirmed against imported listings, and exact nonempty SKUs. Shared or contradictory evidence goes to review. A manual unlink persists across refreshes. Shopify's legacy `shuttle.variant_ids` maps Etsy product IDs to Shopify variants. Stale mappings do not identify an existing variant.

Use **Diff** to compare in either direction or **Update** to select a destination. The update preview starts from the destination's current value and shows the proposed value. It supports changed-field selection, word-level description review, visible shipping restrictions, and additive images when identity is clear. Existing destination images and variants are retained. Variant additions, deletions and structural changes require mapping and are review-only. The [field table](shuttle-fields.md) documents the rules.

Use **Fixtures** for execution. The update transaction rechecks listing versions, match and field values, then changes the selected fields and persists one receipt. Transfers create a draft with zero starting stock, save the pair, and report any missing field requirements before creation. Choose a known destination shipping profile from the preview if a mapping is missing. A retry returns the same draft or receipt. Live catalog actions prepare previews for review. Publishing to either storefront needs a separately approved write path and a test-store rollout.

## Sales

The development poll checks recent paid Shopify orders and Etsy receipts on a 15-minute interval. Poll checkpoints and notices live in PostgreSQL. The order or transaction line ID deduplicates each notice. A sale and the current observed stock are separate facts. Where the platform reports a variant quantity, the notice shows it alongside listing availability. Pair and bundle labels require a component-stock check. The poll writes only to the development database. Use **Check sales** for an immediate read, or **Simulate matched sales** in Fixtures to exercise the zero-stock and still-in-stock cases.

Etsy catalog access uses the existing read-only development grant. Existing grants require **Connections → Reconnect Etsy** to authorize the additional read-only `transactions_r` scope for receipt polling. Shopify uses `read_orders`. In-app notifications are the development destination. External delivery requires an authorized channel and recipient.

The storefront badges use Etsy’s site favicon and the Shopify bag icon from Simple Icons.
