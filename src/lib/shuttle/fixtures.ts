import type { Fields, Listing, Side } from './catalog';

function listing(side: Side, key: string, title: string, overrides: Partial<Listing> = {}, fields: Partial<Fields> = {}): Listing {
  const row: Listing = {
    key, side, skus: [], etsyImageIds: [], mappedDimensions: true, variantCount: 1, version: 1,
    updatedAt: side === 'SHOPIFY' ? '2026-11-20T17:20:00Z' : '2026-11-19T15:10:00Z',
    state: 'active', groups: ['Antler accessories'],
    createdAt: '2026-09-11T16:00:00Z',
    ...overrides,
    fields: {
      title, description: 'Naturally shed antler, finished by hand.', tags: ['antler', 'home'],
      weight: { value: 150, unit: 'g' }, dimensions: { length: 15, width: 4, height: 3, unit: 'cm' },
      shippingProfile: side === 'SHOPIFY' ? 'shopify-standard' : 'etsy-standard',
      images: [key + '-photo'], inventory: 4, price: { cents: 6900, currency: 'CAD' }, variations: [], ...fields
    }
  };
  row.variants = row.variantCount === 1
    ? [{ id: key + '-1', name: 'Default Title', sku: row.skus[0] ?? '', quantity: row.fields.inventory, price: row.fields.price }]
    : row.fields.variations.map((name, i) => ({ id: key + '-' + i, name, sku: '', quantity: i + 1 }));
  return row;
}

export const fixtures: Listing[] = [
  listing('SHOPIFY', 'S101', 'Antler bottle opener', { etsyId: 'E201', skus: ['OPEN-01'] },
    { description: 'Hand-finished antler bottle opener.', tags: ['antler', 'bottle opener', 'barware'], weight: { value: 180, unit: 'g' } }),
  listing('ETSY', 'E201', 'Shed antler opener', { skus: ['OPEN-01'] },
    { tags: ['barware'], weight: { value: 5, unit: 'oz' }, dimensions: { length: 5, width: 2, height: 1, unit: 'in' }, inventory: 3, price: { cents: 5400, currency: 'CAD' } }),
  listing('SHOPIFY', 'S102', 'Elk antler ring dish', { skus: ['DISH-02'], mappedDimensions: false },
    { description: '<p>Hand-carved <b>elk antler</b>.</p>', shippingProfile: 'shopify-oversize', dimensions: null }),
  listing('ETSY', 'E202', 'Carved ring dish', { skus: ['DISH-02'] }),
  listing('SHOPIFY', 'S103', 'Deer antler keychain', { etsyImageIds: ['F310'], photos: [{ id: 'F310', etsyId: 'F310' }] }, { images: ['F310'] }),
  listing('ETSY', 'E203', 'Natural antler keychain', { etsyImageIds: ['F310'], photos: [{ id: 'F310', etsyId: 'F310' }, { id: 'F311', etsyId: 'F311' }] }, { images: ['F310','F311'] }),
  listing('SHOPIFY', 'S104', 'Antler drawer pulls', { skus: ['PULL'], variantCount: 2 },
    { variations: ['Small', 'Large'], tags: ['handcrafted antler hardware'], weight: { value: 80, unit: 'g' } }),
  listing('ETSY', 'E204', 'Drawer pull pair', { skus: ['PULL'] }, { variations: ['Pair'] }),
  listing('ETSY', 'E205', 'Single cabinet pull', { skus: ['PULL'] }),
  listing('SHOPIFY', 'S105', 'Antler jewelry stand', { etsyId: 'E-retired', state: 'draft' }),
  listing('SHOPIFY', 'S106', 'Carved napkin ring'),
  listing('ETSY', 'E206', 'Antler napkin ring', { state: 'sold_out' }, { inventory: 0 })
];
