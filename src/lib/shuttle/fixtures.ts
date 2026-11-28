import type { Fields, Listing, Side } from './catalog';

function listing(side: Side, key: string, title: string, overrides: Partial<Listing> = {}, fields: Partial<Fields> = {}): Listing {
  return {
    key, side, skus: [], etsyImageIds: [], mappedDimensions: true, variantCount: 1, version: 1,
    updatedAt: side === 'SHOPIFY' ? '2026-11-20T17:20:00Z' : '2026-11-19T15:10:00Z',
    ...overrides,
    fields: {
      title, description: 'Naturally shed antler, finished by hand.', tags: ['antler', 'home'],
      weight: { value: 150, unit: 'g' }, dimensions: { length: 15, width: 4, height: 3, unit: 'cm' },
      shippingProfile: side === 'SHOPIFY' ? 'shopify-standard' : 'etsy-standard',
      images: [key + '-photo'], inventory: 4, variations: [], ...fields
    }
  };
}

export const fixtures: Listing[] = [
  listing('SHOPIFY', 'S101', 'Antler bottle opener', { etsyId: 'E201', skus: ['OPEN-01'] },
    { description: 'Hand-finished antler bottle opener.', tags: ['antler', 'bottle opener', 'barware'], weight: { value: 180, unit: 'g' } }),
  listing('ETSY', 'E201', 'Shed antler opener', { skus: ['OPEN-01'] },
    { tags: ['barware'], weight: { value: 5, unit: 'oz' }, dimensions: { length: 5, width: 2, height: 1, unit: 'in' }, inventory: 3 }),
  listing('SHOPIFY', 'S102', 'Elk antler ring dish', { skus: ['DISH-02'], mappedDimensions: false },
    { description: '<p>Hand-carved <b>elk antler</b>.</p>', shippingProfile: 'shopify-oversize', dimensions: null }),
  listing('ETSY', 'E202', 'Carved ring dish', { skus: ['DISH-02'] }),
  listing('SHOPIFY', 'S103', 'Deer antler keychain', { etsyImageIds: ['F310'] }),
  listing('ETSY', 'E203', 'Natural antler keychain', { etsyImageIds: ['F310'] }),
  listing('SHOPIFY', 'S104', 'Antler drawer pulls', { skus: ['PULL'], variantCount: 2 },
    { variations: ['Small', 'Large'], tags: ['handcrafted antler hardware'], weight: { value: 80, unit: 'g' } }),
  listing('ETSY', 'E204', 'Drawer pull pair', { skus: ['PULL'] }, { variations: ['Pair'] }),
  listing('ETSY', 'E205', 'Single cabinet pull', { skus: ['PULL'] }),
  listing('SHOPIFY', 'S105', 'Antler jewelry stand', { etsyId: 'E-retired' }),
  listing('SHOPIFY', 'S106', 'Carved napkin ring'),
  listing('ETSY', 'E206', 'Antler napkin ring')
];
