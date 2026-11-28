import { etsyRead } from './etsy-read.mjs';
import { db } from '$lib/db';
import { env } from '$env/dynamic/private';
import { refreshAccessToken } from '$lib/server/etsy/api';
import { allowedTarget, hostedDevelopment } from './target.mjs';
import { FixtureError } from './workspace';

type EtsyListing = { listing_id: number; last_modified_timestamp?: number; updated_timestamp?: number; item_length?: number | null;
  item_width?: number | null; item_height?: number | null; item_dimensions_unit?: string; item_weight?: number | null; item_weight_unit?: string };
export async function developmentEtsySession(force = false) {
  if (!hostedDevelopment() || !allowedTarget()) throw new FixtureError('Etsy consent belongs to the hosted development service.');
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(177342001)`;
    const row = await tx.shuttleEtsyConnection.findUnique({ where: { id: 'development' } });
    if (!row) throw new FixtureError('Connect Etsy in development before testing seller reads.');
    if (!force && row.expiresAt.getTime() > Date.now() + 60000) return row;
    const next = await refreshAccessToken(row.refreshToken);
    if (!next.access_token || !next.refresh_token || !(next.expires_in > 0)) throw new FixtureError('Etsy returned an incomplete token response.');
    return tx.shuttleEtsyConnection.update({ where: { id: 'development' }, data: {
      accessToken: next.access_token, refreshToken: next.refresh_token, expiresAt: new Date(Date.now() + next.expires_in * 1000)
    } });
  }, { timeout: 25000 });
}
export async function verifyDevelopmentEtsy() {
  const session = await developmentEtsySession(true);
  const result: string[] = ['Development token refreshed and saved.'];
  async function read(path: string, label: string) {
    const response = await etsyRead('https://openapi.etsy.com/v3/application/' + path, {
      'x-api-key': env.ETSY_KEYSTRING + ':' + env.ETSY_SHARED_SECRET, Authorization: 'Bearer ' + session.accessToken
    });
    if (!response.ok) { result.push(`${label} returned HTTP ${response.status}.`); return null; }
    return response.json();
  }
  const listings = await read('shops/' + session.shopId + '/listings/active?limit=1', 'Listings');
  const listing: EtsyListing | undefined = listings?.results?.[0];
  if (listing) {
    result.push('Authenticated listing read succeeded.');
    result.push((listing.last_modified_timestamp || listing.updated_timestamp) ? 'Listing update timestamp present.' : 'Listing update timestamp missing.');
    result.push([listing.item_length, listing.item_width, listing.item_height].every(n => typeof n === 'number' && n > 0) && listing.item_dimensions_unit
      ? 'Three listing dimensions and units present.' : 'Listing sample has missing or zero dimensions, or missing units.');
    result.push(typeof listing.item_weight === 'number' && listing.item_weight > 0 && listing.item_weight_unit ? 'Weight and unit present.' : 'Listing sample has a missing or zero weight, or missing unit.');
    const inventory = await read('listings/' + listing.listing_id + '/inventory', 'Inventory');
    if (inventory) result.push(`Inventory returned ${inventory.products?.length ?? 0} products and ${inventory.products?.flatMap((p: { offerings?: unknown[] }) => p.offerings ?? []).length ?? 0} offerings.`);
    const images = await read('listings/' + listing.listing_id + '/images', 'Images');
    if (images) result.push(`Images returned ${images.results?.length ?? 0} entries.`);
  } else if (listings) result.push('No active listing available for inventory, images or dimension checks.');
  const shipping = await read('shops/' + session.shopId + '/shipping-profiles', 'Shipping profiles');
  if (shipping) result.push(`Shipping profiles returned ${shipping.results?.length ?? 0} entries.`);
  const prior = await db.shuttleEtsyCheck.findFirst({ where: { id: 'development', connectedAt: session.connectedAt }, select: { report: true } });
  result.push(...(prior?.report.filter(line => line.startsWith('Catalog audit (')) ?? []));
  const checkedAt = new Date();
  const values = { connectedAt: session.connectedAt, checkedAt, report: result };
  await db.shuttleEtsyCheck.upsert({ where: { id: 'development' }, create: { id: 'development', ...values }, update: values });
  return result;
}
