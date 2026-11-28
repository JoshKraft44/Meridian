import { setTimeout as delay } from 'node:timers/promises';
import { etsyRead } from '../src/lib/server/shuttle/etsy-read.mjs';
import { allowedTarget, hostedDevelopment } from '../src/lib/server/shuttle/target.mjs';

const seller = process.argv.includes('--seller');
if (seller && !(allowedTarget() && hostedDevelopment())) throw new Error('Seller checks require the hosted development database');

const { SHOPIFY_SHOP: shop, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET, ETSY_KEYSTRING, ETSY_SHARED_SECRET } = process.env;
if (!/^[a-z0-9-]+\.myshopify\.com$/i.test(shop ?? '')) throw new Error('Expected a configured myshopify.com domain');

const auth = await fetch(`https://${shop}/admin/oauth/access_token`, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: SHOPIFY_CLIENT_ID, client_secret: SHOPIFY_CLIENT_SECRET })
});
if (!auth.ok) throw new Error(`Shopify token request returned HTTP ${auth.status}`);
const { access_token } = await auth.json();
async function query(query, variables = {}) {
  for (let i = 0; i < 4; i++) {
    const response = await fetch(`https://${shop}/admin/api/2026-10/graphql.json`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': access_token },
      body: JSON.stringify({ query, variables })
    });
    if (!response.ok) throw new Error(`Shopify read returned HTTP ${response.status}`);
    const body = await response.json();
    if (!body.errors) return body.data;
    if (body.errors.every(e => e.extensions?.code === 'THROTTLED') && i < 3) { await delay(1500 * (i + 1)); continue; }
    throw new Error(body.errors.map(e => [e.path?.join('.'), e.extensions?.code, e.message].filter(Boolean).join(' ')).join('; '));
  }
}
const grants = await query('{currentAppInstallation{accessScopes{handle}} locations(first:5){nodes{id}}}');
const scopes = new Set(grants.currentAppInstallation.accessScopes.map(s => s.handle));
const missingScopes = ['read_products','read_inventory','read_locations'].filter(s => !scopes.has(s) && !scopes.has(s.replace('read_','write_')));
const products = [];
let after = null;
let more;
do {
  const { products: page } = await query(`query($after:String){products(first:5,after:$after,sortKey:ID){
    pageInfo{endCursor hasNextPage}
    nodes{id updatedAt metafields(first:25,namespace:"shuttle"){pageInfo{hasNextPage} nodes{key value}}
      variants(first:20){pageInfo{hasNextPage} nodes{id updatedAt sku image{id} inventoryItem{measurement{weight{value unit}} inventoryLevels(first:1){nodes{location{id}}}}}}
      media(first:20){pageInfo{hasNextPage} nodes{... on MediaImage{image{id url}}}}}
  }}`, { after });
  products.push(...page.nodes);
  more = page.pageInfo.hasNextPage;
  after = page.pageInfo.endCursor;
} while (more && products.length < 40);

const ids = new Map(), skus = new Map(), imageIds = new Map();
function record(map, key, product) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(product);
}
const stats = { products: products.length, moreProducts: more, withUpdatedAt: 0, withEtsyId: 0,
  invalidEtsyId: 0, withSku: 0, withExplicitEtsyImageMetadata: 0, withEtsyFilename: 0, variants: 0,
  variantSkus: 0, variantImages: 0, variantUpdatedAt: 0, reportedWeights: 0, variantsWithLocation: 0, images: 0,
  imagesWithEtsyFilename: 0, truncatedVariants: 0, truncatedMedia: 0, truncatedMetafields: 0 };
const imagePattern = /^il_[^/]*?\.(\d+)_[^/]+$/i;
const metaKeys = new Set();
for (const p of products) {
  const meta = p.metafields.nodes;
  for (const m of meta) metaKeys.add(m.key);
  const etsyId = meta.find(m => m.key === 'etsy_id')?.value.trim();
  if (etsyId && /^\d+$/.test(etsyId)) { stats.withEtsyId++; record(ids, etsyId, p.id); }
  else if (etsyId) stats.invalidEtsyId++;
  if (meta.some(m => /image/i.test(m.key) && m.value.trim())) stats.withExplicitEtsyImageMetadata++;
  stats.withUpdatedAt += Number(Number.isFinite(Date.parse(p.updatedAt)));
  stats.truncatedVariants += Number(p.variants.pageInfo.hasNextPage);
  stats.truncatedMedia += Number(p.media.pageInfo.hasNextPage);
  stats.truncatedMetafields += Number(p.metafields.pageInfo.hasNextPage);
  const variants = p.variants.nodes;
  stats.variants += variants.length;
  stats.withSku += Number(variants.some(v => v.sku?.trim()));
  for (const v of variants) {
    const sku = v.sku?.trim();
    if (sku) { record(skus, sku, p.id); stats.variantSkus++; }
    stats.variantImages += Number(Boolean(v.image?.id));
    stats.variantUpdatedAt += Number(Number.isFinite(Date.parse(v.updatedAt)));
    stats.reportedWeights += Number(v.inventoryItem?.measurement?.weight?.value != null);
    stats.variantsWithLocation += Number(Boolean(v.inventoryItem?.inventoryLevels.nodes[0]?.location.id));
  }
  let recognizable = false;
  for (const m of p.media.nodes) {
    if (!m.image) continue;
    stats.images++;
    const filename = decodeURIComponent(new URL(m.image.url).pathname.split('/').pop());
    const id = imagePattern.exec(filename)?.[1];
    if (id) { recognizable = true; stats.imagesWithEtsyFilename++; record(imageIds,id,p.id); }
  }
  stats.withEtsyFilename += Number(recognizable);
}
const duplicates = map => [...map.values()].filter(values => values.length > 1).length;
console.log(JSON.stringify({ shopify: stats, missingScopes, locationsRead: grants.locations.nodes.length,
  shuttleMetafieldKeys: [...metaKeys].sort(), duplicateListingIdGroups: duplicates(ids), duplicateVariantSkuGroups: duplicates(skus),
  duplicateFilenameIdAcrossProducts: [...imageIds.values()].filter(v => new Set(v).size > 1).length }, null, 2));

if (ETSY_KEYSTRING && ETSY_SHARED_SECRET) {
  const headers = { 'x-api-key': ETSY_KEYSTRING + ':' + ETSY_SHARED_SECRET };
  let grant;
  if (seller) {
    const { PrismaClient } = await import('@prisma/client');
    const db = new PrismaClient();
    try {
      grant = await db.shuttleEtsyConnection.findUniqueOrThrow({ where: { id: 'development' }, select: { accessToken: true, shopId: true, expiresAt: true, connectedAt: true } });
    } finally { await db.$disconnect(); }
    if (grant.expiresAt <= new Date()) throw new Error('Run the separate development token refresh first');
  }
  const checked = new Map();
  const sellerStats = { ownerMismatch: 0, inventoryReads: 0, products: 0, offerings: 0, productsWithSku: 0, offeringsWithSku: 0, inventoryStatus: {} };
  const ownerHeaders = grant ? { ...headers, Authorization: 'Bearer ' + grant.accessToken } : headers;
  const base = 'https://openapi.etsy.com/v3/application/';
  const ping = await etsyRead(base + 'openapi-ping', headers);
  const results = { attempted: 0, readable: 0, unavailable: 0, withListingTimestamp: 0, imagesRead: 0,
    sameListingFilenameEvidence: 0, otherProductFilenameEvidence: 0, httpStatusCounts: {} };
  for (const [id, owners] of [...ids].slice(0, 10)) {
    await delay(550);
    const res = await etsyRead(base + 'listings/' + id + '?includes=Images', ownerHeaders);
    results.attempted++;
    results.httpStatusCounts[res.status] = (results.httpStatusCounts[res.status] ?? 0) + 1;
    if (!res.ok) { results.unavailable++; if ([401,403,429].includes(res.status)) break; continue; }
    const listing = await res.json();
    if (String(listing.listing_id) !== id) { results.unavailable++; continue; }
    results.readable++;
    if (grant) {
      if (String(listing.shop_id) !== grant.shopId) { sellerStats.ownerMismatch++; continue; }
      await delay(550);
      const inv = await etsyRead(base + 'listings/' + id + '/inventory', ownerHeaders);
      sellerStats.inventoryStatus[inv.status] = (sellerStats.inventoryStatus[inv.status] ?? 0) + 1;
      const listingSkus = new Set();
      if (inv.ok) {
        sellerStats.inventoryReads++;
        const data = await inv.json();
        for (const product of data.products ?? []) {
          sellerStats.products++;
          const count = product.offerings?.length ?? 0;
          sellerStats.offerings += count;
          if (!product.sku?.trim()) continue;
          sellerStats.productsWithSku++;
          sellerStats.offeringsWithSku += count;
          listingSkus.add(product.sku.trim());
        }
      }
      checked.set(id, { skus: listingSkus, images: (listing.images ?? []).map(i => String(i.listing_image_id)) });
    }
    if (listing.updated_timestamp > 0 || listing.last_modified_timestamp > 0) results.withListingTimestamp++;
    for (const image of listing.images ?? []) {
      results.imagesRead++;
      const matches = imageIds.get(String(image.listing_image_id)) ?? [];
      if (owners.some(owner => matches.includes(owner))) results.sameListingFilenameEvidence++;
      if (matches.some(owner => !owners.includes(owner))) results.otherProductFilenameEvidence++;
    }
  }
  console.log(JSON.stringify({ etsyPublicKeyPing: ping.status, [seller ? 'etsySellerListingSample' : 'etsyPublicListingSample']: results }, null, 2));
  if (seller) {
    const claims = new Map();
    const rows = products.map(product => {
      const skuValues = product.variants.nodes.map(v => v.sku?.trim()).filter(Boolean);
      const storedId = product.metafields.nodes.find(m => m.key === 'etsy_id')?.value.trim();
      const candidates = [...checked].filter(([key, listing]) => storedId === key || skuValues.some(s => listing.skus.has(s)) ||
        listing.images.some(imageId => imageIds.get(imageId)?.includes(product.id))).map(([key]) => key);
      for (const key of candidates) claims.set(key, (claims.get(key) ?? 0) + 1);
      return { candidates, storedId };
    });
    const conflicts = rows.filter(({ candidates, storedId }) => candidates.length > 1 || candidates.some(k => claims.get(k) > 1 || (storedId && storedId !== k))).length;
    const noCandidate = rows.filter(r => !r.candidates.length).length;
    const outside = rows.filter(r => r.storedId && !checked.has(r.storedId)).length;
    if (grant && results.attempted === Math.min(ids.size, 10) && results.readable === sellerStats.inventoryReads &&
        !Object.keys(results.httpStatusCounts).some(status => ['401','403','429'].includes(status) || Number(status) >= 500)) {
      const { PrismaClient } = await import('@prisma/client');
      const db = new PrismaClient();
      const date = new Date().toISOString().slice(0, 10);
      const summary = `Catalog audit (${date} UTC): ${rows.length} Shopify products; ${checked.size} owned Etsy listings with seller inventory; ${sellerStats.offeringsWithSku}/${sellerStats.offerings} offerings with SKU. Within this Etsy sample, ${rows.length - noCandidate} Shopify products had evidence, ${conflicts} had conflicts and ${noCandidate} had no candidate. ${outside} stored IDs were outside the checked set.`;
      try {
        await db.shuttleEtsyCheck.updateMany({ where: { id: 'development', connectedAt: grant.connectedAt, NOT: { report: { has: summary } } }, data: { report: { push: summary } } });
      } finally { await db.$disconnect(); }
    }
    console.log('Development seller match audit', JSON.stringify({ ...sellerStats, shopifySample: rows.length, etsyOwnedSample: checked.size,
      noCandidateInSample: rows.filter(r => !r.candidates.length).length, withCandidate: rows.filter(r => r.candidates.length).length,
      ambiguousOrContradictory: conflicts, storedIdsOutsideSample: rows.filter(r => r.storedId && !checked.has(r.storedId)).length }));
  }
}
