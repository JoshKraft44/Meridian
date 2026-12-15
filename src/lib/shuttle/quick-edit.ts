import type { Listing, Side } from './catalog';

export const editStatuses = ['active', 'draft', 'inactive'] as const;
export type EditStatus = typeof editStatuses[number];
export type QuickEditChange = { side: Side; title?: string; status?: EditStatus; quantities: Record<string, number> };

export function editableStatus(status?: string): EditStatus | '' {
  if (status === 'archived') return 'inactive';
  return status === 'active' || status === 'draft' || status === 'inactive' ? status : '';
}

export function quickEditQuantities(listing: Listing) {
  if (listing.variantsComplete === false || (listing.variantCount !== 1 && !listing.variants?.length)) return [];
  if (listing.variantCount === 1) return [{ key: 'total', label: 'Quantity', value: listing.fields.inventory }];
  return (listing.variants ?? []).map(variant => ({ key: variant.id, label: variant.name, value: variant.quantity }));
}

export function quickEditVersion(listings: Listing[]) {
  return JSON.stringify(listings.map(({ side, key, version }) => [side, key, version]));
}
