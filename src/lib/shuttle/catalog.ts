import { readDescription, toShopifyDescription } from './descriptions';

export type Side = 'SHOPIFY' | 'ETSY';
export type Direction = 'SHOPIFY_TO_ETSY' | 'ETSY_TO_SHOPIFY';
export type Weight = { value: number; unit: 'g' | 'oz' | 'kg' | 'lb' };
export type Size = { length: number; width: number; height: number; unit: 'cm' | 'in' };
export type Money = { cents: number; currency: string };
export type StockVariant = { id: string; name: string; sku: string; etsyProductId?: string; quantity: number | null; price?: Money | null; weight?: Weight | null };
export type Photo = { id: string; url?: string; etsyId?: string; alt?: string };
export type Fields = {
  title: string;
  description: string;
  tags: string[];
  weight: Weight | null;
  dimensions: Size | null;
  shippingProfile: string | null;
  variations: string[];
  images: string[];
  inventory: number | null;
  price?: Money | null;
};
export const labels = {
  title: 'Title', description: 'Description', tags: 'Tags', weight: 'Shipping weight',
  dimensions: 'Dimensions', shippingProfile: 'Shipping profile', variations: 'Variations',
  images: 'Images', inventory: 'Stock quantity', price: 'Price'
} as const;
export type FieldKey = keyof Fields;
export const fieldKeys = Object.keys(labels) as FieldKey[];
export type Listing = {
  key: string; side: Side; snapshotSchema?: number; skus: string[]; etsyId?: string; etsyImageIds: string[];
  mappedDimensions: boolean; variantCount: number; fields: Fields; updatedAt: string | null; version: number;
  state?: string; createdAt?: string | null; importedAt?: string | null; transferredAt?: string | null;
  url?: string; groups?: string[]; photos?: Photo[]; variants?: StockVariant[];
  evidenceComplete?: boolean; variantsComplete?: boolean; photosComplete?: boolean;
  shippingNote?: string;

};
export function adminListingUrl(listing: Pick<Listing, 'side' | 'key'>, shopifyStore: string): string | null {
  if (!/^\d+$/.test(listing.key)) return null;
  if (listing.side === 'ETSY') return `https://www.etsy.com/your/shops/me/listing-editor/edit/${listing.key}#media`;
  if (!/^[a-z0-9-]+$/i.test(shopifyStore)) return null;
  return `https://admin.shopify.com/store/${shopifyStore}/products/${listing.key}`;
}
export function isSoldOut(listing: Listing) {
  return listing.state === 'sold_out' || (listing.fields.inventory != null && listing.fields.inventory <= 0);
}

export type Match = {
  item: Listing; target: Listing | null; candidates: string[];
  status: 'matched' | 'review' | 'unmatched'; reason: string;
};
export type ManualPair = { shopifyKey: string; etsyKey: string };

export function matchCatalog(shopify: Listing[], etsy: Listing[], manual: ManualPair[] = [], unlinked: string[] = []): Match[] {
  const etsyByKey = new Map(etsy.map(item => [item.key, item]));
  const confirmed = new Map(manual.map(pair => [pair.shopifyKey, pair.etsyKey]));
  const reserved = new Set(confirmed.values());
  const claims = new Map<string, number>();
  const byImage = new Map<string, Set<string>>();
  const bySku = new Map<string, Set<string>>();
  function index(map: Map<string, Set<string>>, value: string, key: string) {
    if (!value) return;
    const candidates = map.get(value) ?? new Set();
    candidates.add(key);
    map.set(value, candidates);
  }
  for (const listing of etsy) {
    for (const image of listing.etsyImageIds) index(byImage, image, listing.key);
    for (const sku of listing.skus) index(bySku, sku.trim(), listing.key);
  }
  const evidence = shopify.map(item => {
    const signals = new Map<string, Set<string>>();
    function record(key: string, reason: string) {
      const reasons = signals.get(key) ?? new Set();
      reasons.add(reason);
      signals.set(key, reasons);
    }
    if (item.etsyId && etsyByKey.has(item.etsyId)) record(item.etsyId, 'Listing ID');
    for (const image of item.etsyImageIds) for (const key of byImage.get(image) ?? []) record(key, 'Image ID');
    for (const sku of item.skus) for (const key of bySku.get(sku.trim()) ?? []) record(key, 'SKU');
    if (!confirmed.has(item.key) && !unlinked.includes(item.key)) for (const key of signals.keys()) {
      claims.set(key, (claims.get(key) ?? 0) + 1);
    }
    return { item, signals };
  });
  return evidence.map(({ item, signals }) => {
    const candidates = [...signals.keys()].sort();
    const base = { item, candidates, target: null };
    const manualKey = confirmed.get(item.key);
    if (manualKey) {
      const target = etsyByKey.get(manualKey);
      return target ? { ...base, target, status: 'matched', reason: 'Manually confirmed' }
        : { ...base, status: 'review', reason: 'Confirmed listing is missing' };
    }
    if (unlinked.includes(item.key)) return { ...base, status: 'unmatched', reason: 'Manually unlinked' };
    if (item.etsyId && !etsyByKey.has(item.etsyId)) return { ...base, status: 'review', reason: 'Stored Etsy ID is missing' };
    if (!candidates.length) return { ...base, status: 'unmatched', reason: 'No shared listing ID, image ID or SKU' };
    const key = candidates[0];
    if (candidates.length > 1 || (claims.get(key) ?? 0) > 1 || reserved.has(key)) {
      return { ...base, status: 'review', reason: 'Conflicting or shared evidence' };
    }
    const target = etsyByKey.get(key)!;
    const reasons = signals.get(key)!;
    if (!reasons.has('Listing ID') && (item.evidenceComplete === false || target.evidenceComplete === false) &&
        !reasons.has('Image ID')) return { ...base, status: 'review', reason: 'Incomplete media or variant evidence' };
    return { ...base, target, status: 'matched', reason: [...reasons].join(' + ') };
  });
}

export type ImageComparison = { equivalent: boolean; additions: Photo[]; destinationOnly: Photo[]; uncertain: boolean; reordered: boolean };
export function compareImages(source: Listing, target: Listing): ImageComparison {
  const photos = (listing: Listing) => listing.photos ?? listing.fields.images.map(id => ({ id } as Photo));
  const left = photos(source), right = photos(target);
  const matches = (a: Photo, b: Photo) => (a.etsyId && a.etsyId === b.etsyId) || a.id === b.id;
  const additions = left.filter(a => !right.some(b => matches(a, b)));
  const destinationOnly = right.filter(b => !left.some(a => matches(a, b)));
  const uncertain = source.photosComplete === false || target.photosComplete === false ||
    (additions.length > 0 && destinationOnly.some(p => !p.etsyId)) || (destinationOnly.length > 0 && additions.some(p => !p.etsyId));
  const reordered = !additions.length && !destinationOnly.length && left.length === right.length && left.some((photo, i) => !matches(photo, right[i]));
  return { equivalent: !additions.length && !destinationOnly.length && !uncertain && !reordered, additions, destinationOnly, uncertain, reordered };
}

export function variantPairs(source: Listing, target: Listing) {
  const left = source.variants ?? [], right = target.variants ?? [];
  const option = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
  const pairs = left.map(a => {
    const sku = a.sku.trim(), name = option(a.name);
    const candidates = right.filter(b => (a.etsyProductId && a.etsyProductId === b.id) || (b.etsyProductId && b.etsyProductId === a.id) ||
      (sku && b.sku.trim() === sku) || (name && option(b.name) === name));
    return { source: a, target: candidates.length === 1 ? candidates[0] : null, ambiguous: candidates.length > 1 };
  });
  for (const pair of pairs) {
    if (pair.target && pairs.filter(p => p.target?.id === pair.target?.id).length > 1) {
      // Clear the shared targets together in the second pass.
      pair.ambiguous = true;
    }
  }
  return pairs.map(pair => pair.ambiguous ? { ...pair, target: null } : pair);
}

export type Difference = { key: FieldKey; label: string; before: Fields[FieldKey]; after: Fields[FieldKey]; reason: string | null };
const inGrams = { g: 1, kg: 1000, oz: 28.349523125, lb: 453.59237 };
const round = (value: number) => Math.round(value * 10000) / 10000;
const inCm = (d: Size) => [d.length, d.width, d.height].map(v => v * (d.unit === 'in' ? 2.54 : 1));
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const profiles: Record<string, string> = { 'shopify-standard': 'etsy-standard', 'etsy-standard': 'shopify-standard' };

export function differences(source: Listing, target: Listing): Difference[] {
  const result: Difference[] = [];
  for (const key of fieldKeys) {
    const from = source.fields[key] ?? null, before = target.fields[key] ?? null;
    let after = from ?? null;
    let reason: string | null = null;
    switch (key) {
      case 'tags': {
        const tags = source.fields.tags;
        if (equal([...tags].sort(), [...target.fields.tags].sort())) continue;
        if (target.side === 'ETSY' && (tags.length > 13 || tags.some(tag => [...tag].length > 20))) {
          reason = 'Etsy allows 13 tags of up to 20 characters each.';
        }
        break;
      }
      case 'weight': {
        const a = source.fields.weight, b = target.fields.weight;
        if (a && b) {
          const grams = a.value * inGrams[a.unit];
          if (Math.abs(grams - b.value * inGrams[b.unit]) < 0.05) continue;
          after = { value: round(grams / inGrams[b.unit]), unit: b.unit };
        }
        if (!a || source.variantCount !== 1 || target.variantCount !== 1) reason = 'A single mapped variant with a known weight is required.';
        break;
      }
      case 'dimensions': {
        const a = source.fields.dimensions, b = target.fields.dimensions;
        if (a && b) {
          const cm = inCm(a), targetCm = inCm(b);
          if (cm.every((value, i) => Math.abs(value - targetCm[i]) < 0.002)) continue;
          const [length, width, height] = cm.map(value => round(value / (b.unit === 'in' ? 2.54 : 1)));
          after = { length, width, height, unit: b.unit };
        }
        if (!a || !source.mappedDimensions || !target.mappedDimensions) reason = 'Three measurements, units and explicit Shopify dimension metafields are required.';
        break;
      }
      case 'shippingProfile':
        if (typeof from === 'string' && profiles[from]) after = profiles[from];
        else if (from !== null || before !== null) reason = 'No explicit shipping profile mapping.';
        break;
      case 'title':
        if (target.side === 'ETSY' && [...source.fields.title].length > 140) reason = 'Title exceeds Etsy’s 140-character limit.';
        break;
      case 'price': {
        const a = source.fields.price, b = target.fields.price;
        if (a && b && a.cents === b.cents && a.currency === b.currency) continue;
        if (!a || !b || a.currency !== b.currency || source.variantCount !== 1 || target.variantCount !== 1) reason = 'Price requires the same currency and one mapped variant.';
        break;
      }
      case 'description': {
        if (from === before) continue;
        const a = readDescription(source.fields.description, source.side);
        const b = readDescription(target.fields.description, target.side);
        if (a.words === b.words && !a.rich && !b.rich) continue;
        if (a.rich || b.rich) reason = a.words === b.words
          ? 'The wording matches. Links or formatting need review.'
          : 'Review links and formatting before replacing this description.';
        else after = target.side === 'SHOPIFY' ? toShopifyDescription(a.text) : a.text;
        break;
      }
      case 'variations': {
        const normalize = (v: string[]) => v.map(s => s.trim().toLowerCase()).sort();
        if (equal(normalize(source.fields.variations), normalize(target.fields.variations))) continue;
        reason = 'Review variant mappings before changing options or offerings.';
        break;
      }
      case 'images': {
        const images = compareImages(source, target);
        if (images.equivalent) continue;
        after = [...target.fields.images, ...images.additions.map(p => p.id)];
        if (images.uncertain) reason = 'Some images lack a shared identity. Review them before adding.';
        else if (images.reordered) reason = 'Image order differs. Review the destination cover photo.';
        else if (!images.additions.length) reason = 'Destination-only images are retained.';
        break;
      }
      case 'inventory':
        if (from === null || before === null || source.variantCount !== 1 || target.variantCount !== 1) reason = 'Stock updates require a known quantity and one mapped variant.';
        else if (Number(from) < 0) reason = 'Negative stock requires review.';
        break;
    }
    if (key === 'dimensions' && before && after && !reason) {
      // Prisma JSON objects can come back with keys in a different order.
      const a = after as Size, b = before as Size;
      if (a.unit === b.unit && a.length === b.length && a.width === b.width && a.height === b.height) continue;
    }
    if (equal(before, after) && !(['shippingProfile', 'images'].includes(key) && reason)) continue;
    result.push({ key, label: labels[key], before, after, reason });
  }
  return result;
}

export function displayValue(value: Fields[FieldKey]): string {
  if (value == null) return 'Missing';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'None';
  if (typeof value !== 'object') return String(value);
  if ('cents' in value) return new Intl.NumberFormat('en-CA', { style: 'currency', currency: value.currency }).format(value.cents / 100);
  if ('value' in value) return `${value.value} ${value.unit}`;
  return `${value.length} × ${value.width} × ${value.height} ${value.unit}`;
}

export function transferPlan(source: Listing, destinationProfile?: string) {
  const { title, description, price, tags, weight, dimensions, shippingProfile } = source.fields;
  const copy = readDescription(description, source.side);
  const destination = source.side === 'SHOPIFY' ? 'ETSY' : 'SHOPIFY';
  const blockers: string[] = [];
  const review: string[] = [];
  if (!title.trim() || (destination === 'ETSY' && [...title].length > 140)) blockers.push('Choose a destination-compatible title.');
  if (!copy.text || copy.rich) blockers.push('Provide a plain-text destination description.');
  if (!price || price.currency !== 'CAD' || source.variantCount !== 1) blockers.push('A single variant with a CAD price is required.');
  if (destination === 'ETSY' && (tags.length > 13 || tags.some(t => [...t].length > 20))) blockers.push('Reduce tags to Etsy’s limits.');
  const profile = destinationProfile || (shippingProfile ? profiles[shippingProfile] ?? null : null);
  if (!profile) blockers.push('Select a destination shipping profile before transferring.');
  if (destination === 'ETSY' && source.importedAt) review.push('Etsy also needs a taxonomy, who made the item, when it was made, and the physical listing’s processing and return settings.');
  if (source.fields.images.length) review.push('Review image rights and media mapping before live transfer.');
  if (dimensions) review.push('Dimensions are copied as data. Carrier-calculated shipping needs separate configuration.');
  const fields: Fields = {
    title, description: destination === 'SHOPIFY' ? toShopifyDescription(copy.text) : copy.text, price: price ?? null, tags, weight, dimensions, shippingProfile: profile,
    inventory: 0, variations: [], images: [...source.fields.images]
  };
  return { fields, blockers, review, destination };
}
