import { env } from '$env/dynamic/private';
import { shopifyAdmin } from '$lib/server/shopify/admin';
import { allowedTarget, hostedDevelopment } from './target.mjs';
import { developmentEtsySession } from './etsy';
import { etsyRead } from './etsy-read.mjs';
import type { Listing, Photo, Side, StockVariant, Weight } from '$lib/shuttle/catalog';

export function shopifyReader() {
  if (!(hostedDevelopment() && allowedTarget())) throw new Error('Shopify reads require the hosted development service.');
  const shop = env.SHOPIFY_SHOP ?? '';
  if (!/^[a-z0-9-]+\.myshopify\.com$/i.test(shop)) throw new Error('Configure the Shopify shop domain.');
  const client = shopifyAdmin({ shop, clientId: env.SHOPIFY_CLIENT_ID ?? '', clientSecret: env.SHOPIFY_CLIENT_SECRET ?? '' });
  return async (query: string, variables?: Record<string, unknown>) => {
    if (!/^\s*(query|\{)/.test(query)) throw new Error('Expected a Shopify query.');
    const result = await client(query, variables);
    if (result.errors?.length || !result.data) {
      const denied = result.errors?.some(e => /access denied|scope/i.test(e.message));
      throw new Error(denied ? 'Shopify read permission missing.' : 'Shopify returned an incomplete query result.');
    }
    return result.data;
  };
}

export async function etsyReader() {
  const grant = await developmentEtsySession();
  if (!/^\d+$/.test(grant.shopId)) throw new Error('Invalid Etsy shop identity.');
  const headers = {
    'x-api-key': env.ETSY_KEYSTRING + ':' + env.ETSY_SHARED_SECRET,
    Authorization: 'Bearer ' + grant.accessToken
  };
  return {
    shopId: grant.shopId,
    async get(path: string) {
      const response = await etsyRead('https://openapi.etsy.com/v3/application/' + path, headers);
      if (!response.ok) throw new Error('Etsy catalog request returned HTTP ' + response.status + '.');
      return response.json();
    }
  };
}

const shopifyUnits: Record<string, Weight['unit']> = { GRAMS: 'g', KILOGRAMS: 'kg', OUNCES: 'oz', POUNDS: 'lb' };
const text = (value: unknown) => typeof value === 'string' ? value : '';
const validUrl = (value: unknown) => typeof value === 'string' && /^https:\/\/[a-z\d]/i.test(value) ? value : undefined;
const quantity = (value: unknown) => typeof value === 'number' && Number.isInteger(value) ? value : null;
const id = (value: string) => value.split('/').pop()!;
const timestamp = (value: unknown) => {
  const time = typeof value === 'number' && value > 0 ? value * 1000 : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
const etsyFilename = (url?: string) => url?.match(/\/il_[^/?]*?\.(\d+)_[^/?]+/i)?.[1];
function money(amount: number, currency: string) {
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && /^[A-Z]{3}$/.test(currency) ? { cents, currency } : null;
}
function weight(value: unknown, unit: string): Weight | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && ['g', 'oz', 'kg', 'lb'].includes(unit) ? { value, unit: unit as Weight['unit'] } : null;
}

async function shopifyProfiles(read: ReturnType<typeof shopifyReader>) {
  const profiles = new Map<string, { id: string; name: string }>();
  let cursor: string | null = null;
  do {
    const { deliveryProfiles } = await read(`query($cursor:String){deliveryProfiles(first:30,after:$cursor){nodes{id name} pageInfo{hasNextPage endCursor}}}`, { cursor });
    for (const profile of deliveryProfiles.nodes) {
      let after: string | null = null;
      do {
        const { deliveryProfile } = await read(`query($id:ID!,$after:String){deliveryProfile(id:$id){profileItems(first:40,after:$after){
          pageInfo{hasNextPage endCursor} nodes{product{id} variants(first:50){nodes{id}}}
        }}}`, { id: profile.id, after });
        const items = deliveryProfile.profileItems;
        for (const item of items.nodes) for (const variant of item.variants.nodes) {
          profiles.set(id(variant.id), { id: 'shopify:' + id(profile.id), name: profile.name });
        }
        after = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : null;
      } while (after);
    }
    cursor = deliveryProfiles.pageInfo.hasNextPage ? deliveryProfiles.pageInfo.endCursor : null;
  } while (cursor);
  return profiles;
}

export async function* shopifyListings(): AsyncGenerator<Listing[]> {
  const read = shopifyReader();
  let profiles: Awaited<ReturnType<typeof shopifyProfiles>> | null = null;
  try { profiles = await shopifyProfiles(read); }
  catch { console.log('[shuttle] Shopify delivery profiles could not be read.'); }
  const currency = (await read('{shop{currencyCode}}')).shop.currencyCode;
  let after: string | null = null;
  do {
    const result = await read(`query($after:String){products(first:20,after:$after,sortKey:ID){
      pageInfo{hasNextPage endCursor}
      nodes{id handle title descriptionHtml status updatedAt createdAt onlineStoreUrl tags totalInventory
        etsy:metafield(namespace:"shuttle",key:"etsy_id"){value}
        etsyVariants:metafield(namespace:"shuttle",key:"variant_ids"){value}
        etsyProduct:metafield(namespace:"shuttle",key:"etsy_product_id"){value}
        collections(first:25){nodes{title}}
        media(first:50){pageInfo{hasNextPage} nodes{... on MediaImage{image{id url altText}}}}
        variants(first:50){pageInfo{hasNextPage} nodes{id title sku price inventoryQuantity inventoryItem{tracked measurement{weight{value unit}}}}}
      }
    }}`, { after });
    const page: { nodes: any[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } = result.products;
    yield page.nodes.map(p => {
      const links = new Map<string, string | null>();
      try {
        const saved: unknown = JSON.parse(p.etsyVariants?.value ?? '{}');
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) for (const [etsy, shopify] of Object.entries(saved)) {
          const shop = String(shopify);
          if (/^\d+$/.test(etsy) && /^\d+$/.test(shop)) links.set(shop, links.has(shop) ? null : etsy);
        }
      } catch { /* Invalid legacy metafields provide no matching evidence. */ }
      const variants: StockVariant[] = p.variants.nodes.map((v: any) => {
        const w = v.inventoryItem?.measurement?.weight;
        const mapped = links.has(id(v.id)) ? links.get(id(v.id)) : p.variants.nodes.length === 1 ? p.etsyProduct?.value : null;
        return { id: id(v.id), ...(mapped && /^\d+$/.test(mapped) ? { etsyProductId: mapped } : {}), name: v.title, sku: v.sku ?? '', quantity: v.inventoryItem?.tracked ? quantity(v.inventoryQuantity) : null,
          price: money(Number(v.price), currency), weight: w ? weight(w.value, shopifyUnits[w.unit]) : null };
      });
      const photos: Photo[] = p.media.nodes.flatMap((m: any) => {
        if (!m.image?.id || !validUrl(m.image.url)) return [];
        const original = etsyFilename(m.image.url);
        return [{ id: m.image.id, url: m.image.url, alt: m.image.altText ?? '', ...(original ? { etsyId: original } : {}) }];
      });
      const etsyId = text(p.etsy?.value).trim();
      const assigned = variants.map(v => profiles?.get(v.id));
      const profile = assigned[0] && assigned.every(p => p?.id === assigned[0]?.id) && !p.variants.pageInfo.hasNextPage ? assigned[0] : null;
      const tracked = variants.every(v => v.quantity !== null);
      return {
        key: id(p.id), side: 'SHOPIFY', version: 1, skus: variants.map(v => v.sku), etsyImageIds: photos.flatMap(p => p.etsyId ?? []),
        ...(etsyId ? { etsyId } : {}), mappedDimensions: false, variantCount: variants.length, variants,
        variantsComplete: !p.variants.pageInfo.hasNextPage, photosComplete: !p.media.pageInfo.hasNextPage,
        photos, groups: p.collections.nodes.map((c: { title: string }) => c.title), state: p.status.toLowerCase(),
        updatedAt: timestamp(p.updatedAt), createdAt: timestamp(p.createdAt), evidenceComplete: !p.variants.pageInfo.hasNextPage && !p.media.pageInfo.hasNextPage,
        url: validUrl(p.onlineStoreUrl) ?? `https://${env.SHOPIFY_SHOP}/admin/products/${id(p.id)}`,
        shippingNote: profile ? profile.name + ' · No confirmed Shopify dimensions metafield.' : 'Delivery profile assignment is mixed or unavailable. No confirmed Shopify dimensions metafield.',
        fields: {
          title: p.title, description: p.descriptionHtml, tags: p.tags, weight: variants.length === 1 ? variants[0].weight ?? null : null,
          dimensions: null, shippingProfile: profile?.id ?? null, variations: variants.map(v => v.name), images: photos.map(p => p.id),
          inventory: tracked ? quantity(p.totalInventory) : null, price: variants.length === 1 ? variants[0].price : null
        }
      };
    });
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
}

function etsyListing(row: any, sections: Map<string, string>, profiles: Map<string, string>): Listing {
  const key = String(row.listing_id);
  const source = (row.inventory ?? row.Inventory)?.products as any[] | undefined;
  const variants: StockVariant[] = (source ?? []).filter(p => !p.is_deleted).map(p => {
    const offers = (p.offerings ?? []).filter((o: any) => o.is_enabled && !o.is_deleted);
    const names = (p.property_values ?? []).map((v: any) => v.values?.join(' / ')).filter(Boolean);
    const offer = offers.length === 1 ? offers[0] : null;
    return { id: String(p.product_id), name: names.join(' · ') || 'Default Title', sku: p.sku ?? '',
      quantity: offer ? quantity(offer.quantity) : null,
      price: offer?.price?.divisor > 0 ? money(offer.price.amount / offer.price.divisor, offer.price.currency_code) : null };
  });
  const rawPhotos = row.images ?? row.Images;
  const photos: Photo[] = (rawPhotos ?? []).map((p: any) => ({
    id: String(p.listing_image_id), etsyId: String(p.listing_image_id), url: validUrl(p.url_570xN ?? p.url_fullxfull), alt: text(p.alt_text)
  }));
  const profile = row.shipping_profile_id == null ? null : String(row.shipping_profile_id);
  const unit = row.item_dimensions_unit;
  const dimensions = (unit === 'cm' || unit === 'in') && [row.item_length,row.item_width,row.item_height].every(n => typeof n === 'number' && n > 0)
    ? { length: row.item_length, width: row.item_width, height: row.item_height, unit: unit as 'cm' | 'in' } : null;
  return {
    side: 'ETSY', key, version: 1, etsyImageIds: photos.flatMap(p => p.etsyId ?? []), skus: variants.map(v => v.sku), variants,
    evidenceComplete: Array.isArray(rawPhotos) && (!row.has_variations || !!source),
    variantsComplete: !!source || row.has_variations === false, photosComplete: Array.isArray(rawPhotos),
    photos, groups: [sections.get(String(row.shop_section_id)) ?? 'Unsectioned'], state: text(row.state),
    updatedAt: timestamp(row.updated_timestamp || row.last_modified_timestamp), createdAt: timestamp(row.original_creation_timestamp || row.created_timestamp || row.creation_timestamp),
    url: validUrl(row.url) ?? 'https://www.etsy.com/listing/' + key, variantCount: variants.length || (row.has_variations ? 0 : 1),
    mappedDimensions: true, ...(profile ? { shippingNote: profiles.get(profile) ?? 'Etsy shipping profile #' + profile } : {}),
    fields: {
      title: row.title, description: row.description, tags: row.tags ?? [], weight: weight(row.item_weight, row.item_weight_unit),
      dimensions, shippingProfile: profile ? 'etsy:' + profile : null, variations: variants.map(v => v.name), images: photos.map(p => p.id),
      inventory: quantity(row.quantity), price: !row.has_variations && row.price?.divisor > 0 ? money(row.price.amount / row.price.divisor, row.price.currency_code) : null
    }
  };
}

export async function* etsyListings(): AsyncGenerator<Listing[]> {
  const { shopId, get } = await etsyReader();
  const root = 'shops/' + shopId + '/';
  const sections = new Map<string, string>((await get(root + 'sections')).results.map((s: any) => [String(s.shop_section_id), s.title]));
  const profiles = new Map<string, string>((await get(root + 'shipping-profiles')).results.map((p: any) => [String(p.shipping_profile_id), p.title]));
  for (const state of ['active', 'inactive', 'sold_out', 'draft', 'expired', 'removed']) {
    const limit = 100;
    let offset = 0;
    while (true) {
      const page = await get(root + `listings?state=${state}&includes=Images,Inventory&limit=${limit}&offset=${offset}`);
      const rows = page.results as any[];
      if (!Array.isArray(rows)) throw new Error('Etsy returned an incomplete listing page.');
      yield rows.map(row => etsyListing(row, sections, profiles));
      if (rows.length < limit) break;
      offset += rows.length;
    }
  }
}

export const readListings = (side: Side) => side === 'SHOPIFY' ? shopifyListings() : etsyListings();
