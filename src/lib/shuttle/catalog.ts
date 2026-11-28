export type Side = 'SHOPIFY' | 'ETSY';
export type Direction = 'SHOPIFY_TO_ETSY' | 'ETSY_TO_SHOPIFY';
export type Weight = { value: number; unit: 'g' | 'oz' | 'kg' | 'lb' };
export type Size = { length: number; width: number; height: number; unit: 'cm' | 'in' };
export type Fields = {
  title: string;
  description: string;
  tags: string[];
  weight: Weight | null;
  dimensions: Size | null;
  shippingProfile: string | null;
  variations: string[];
  images: string[];
  inventory: number;
};
export const labels = {
  title: 'Title', description: 'Description', tags: 'Tags', weight: 'Shipping weight',
  dimensions: 'Dimensions', shippingProfile: 'Shipping profile', variations: 'Variations',
  images: 'Images', inventory: 'Inventory'
} as const;
export type FieldKey = keyof Fields;
export const fieldKeys = Object.keys(labels) as FieldKey[];
export type Listing = {
  key: string; side: Side; skus: string[]; etsyId?: string; etsyImageIds: string[];
  mappedDimensions: boolean; variantCount: number; fields: Fields; updatedAt: string; version: number;
};
export type Match = {
  item: Listing; target: Listing | null; candidates: string[];
  status: 'matched' | 'review' | 'unmatched'; reason: string;
};
export type ManualPair = { shopifyKey: string; etsyKey: string };

export function matchCatalog(shopify: Listing[], etsy: Listing[], manual: ManualPair[] = []): Match[] {
  const etsyByKey = new Map(etsy.map(item => [item.key, item]));
  const confirmed = new Map(manual.map(pair => [pair.shopifyKey, pair.etsyKey]));
  const reserved = new Set(confirmed.values());
  const claims = new Map<string, number>();
  const evidence = shopify.map(item => {
    const signals = new Map<string, string[]>();
    const skus = new Set(item.skus.map(s => s.trim()).filter(Boolean));
    for (const candidate of etsy) {
      const reasons = [];
      if (item.etsyId === candidate.key) reasons.push('Listing ID');
      if (item.etsyImageIds.some(id => id && candidate.etsyImageIds.includes(id))) reasons.push('Image ID');
      if (candidate.skus.some(sku => skus.has(sku.trim()))) reasons.push('SKU');
      if (!reasons.length) continue;
      signals.set(candidate.key, reasons);
      if (!confirmed.has(item.key)) claims.set(candidate.key, (claims.get(candidate.key) ?? 0) + 1);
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
    if (item.etsyId && !etsyByKey.has(item.etsyId)) return { ...base, status: 'review', reason: 'Stored Etsy ID is missing' };
    if (!candidates.length) return { ...base, status: 'unmatched', reason: 'No shared listing ID, image ID or SKU' };
    const key = candidates[0];
    if (candidates.length > 1 || (claims.get(key) ?? 0) > 1 || reserved.has(key)) {
      return { ...base, status: 'review', reason: 'Conflicting or shared evidence' };
    }
    return { ...base, target: etsyByKey.get(key)!, status: 'matched', reason: signals.get(key)!.join(' + ') };
  });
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
    const from = source.fields[key], before = target.fields[key];
    let after = from;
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
      case 'description':
        if (/<[^>]+>|&(?:#\w+|[a-z]+);/i.test(source.fields.description + target.fields.description)) reason = 'Rich text needs manual review before replacing or converting it.';
        break;
      case 'variations': reason = 'Option and offering changes need variant-level mapping.'; break;
      case 'images': reason = 'Image IDs belong to their own platform. Media transfer requires review.'; break;
      case 'inventory': reason = 'Inventory updates are disabled.'; break;
    }
    if (key === 'dimensions' && before && after && !reason) {
      // Prisma JSON objects can come back with keys in a different order.
      const a = after as Size, b = before as Size;
      if (a.unit === b.unit && a.length === b.length && a.width === b.width && a.height === b.height) continue;
    }
    if (equal(before, after) && !(key === 'shippingProfile' && reason)) continue;
    result.push({ key, label: labels[key], before, after, reason });
  }
  return result;
}

export function displayValue(value: Fields[FieldKey]): string {
  if (value === null) return 'Missing';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'None';
  if (typeof value !== 'object') return String(value);
  if ('value' in value) return `${value.value} ${value.unit}`;
  return `${value.length} × ${value.width} × ${value.height} ${value.unit}`;
}
