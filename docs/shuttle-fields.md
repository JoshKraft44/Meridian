# Shuttle fixture fields

A confirmed pair provides two independent previews. Values come from the selected source. Applying a preview updates only the selected fields on its development fixture and increments its version. Replaying the same preview keeps one receipt. Changing a match or either listing invalidates a pending preview. All times in the UI use America/Edmonton.

| Field | Shopify → Etsy | Etsy → Shopify |
| --- | --- | --- |
| Identity | Look up a stored `shuttle.etsy_id`, verified Etsy image IDs, and exact nonempty trimmed variant SKUs. Keep all candidates. Conflicting, stale and shared IDs require manual review. Shopify media IDs and photo dimensions do not identify an Etsy listing. | Use the same confirmed one-to-one pair. A title is display text, never an automatic match. Offering SKUs need live seller access to reconcile both catalogs. |
| Title and description | Copy plain text in fixtures. Flag titles over 140 characters, HTML markup and HTML entities. | Plain text stays plain. An existing rich Shopify description requires review before replacement. |
| Tags | Compare unordered, case-preserving tag lists. A list over 13 entries or a tag over 20 characters is blocked. | Preserve separate tags. No truncation, deduplication or automatic translations. |
| Weight | A known shipping weight on a single mapped inventory item maps to listing weight. Convert g, kg, oz and lb into the target unit. | A single mapped Shopify variant is required. Preserve target units. Weights use four decimal places on conversion and a 0.05 g comparison tolerance. |
| Dimensions | Three explicitly mapped product measurements and their units map to Etsy item length, width and height. Missing or implicit mappings require review. | Convert cm and in into the dimension metafields configured for the fixture. Four decimal places, with 0.002 cm equivalence per axis. Actual Shopify metafield definitions and other units require review. |
| Shipping profile | Only the explicit fixture pair `shopify-standard` ↔ `etsy-standard` is comparable. Other profile identities require a configured pair. | The same map is reversible. Names, rates, zone coverage and delivery promises are never inferred. Real profile IDs still need verification. |
| Variations | Show differing options. A Shopify variant needs an explicit Etsy product/property/offer mapping before a transfer is supported. | Differences remain review-only. |
| Images | Show native media IDs and compare actual Etsy listing-image IDs during matching. An Etsy-like filename is a candidate until confirmed against Etsy. | Review native associations. Media transfers are disabled. |
| Inventory | Display quantity differences. | Inventory updates and automation are disabled. |

Fixture changes exercise field selection and database persistence. Real platform mutations require separate approval. The comparison covers the fields above. A catalog sample's actual update timestamps are independent of photo timestamps, local import times and fixture edit times.
