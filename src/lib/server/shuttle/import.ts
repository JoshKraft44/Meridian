import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { db } from '$lib/db';
import type { Listing, Side } from '$lib/shuttle/catalog';
import { hostedDevelopment, allowedTarget } from './target.mjs';
import { readListings } from './sources';

export const snapshotSchema = 2;

export async function importCatalog(side: Side) {
  if (!(hostedDevelopment() && allowedTarget())) throw new Error('Catalog imports require the hosted development service.');
  await db.shuttleCatalogRun.upsert({ where: { side }, create: { side }, update: {} });
  const now = new Date(), lease = randomUUID();
  const stale = new Date(now.getTime() - 15 * 60_000);
  const claimed = await db.shuttleCatalogRun.updateMany({
    where: { side, OR: [{ lease: null }, { startedAt: { lt: stale } }] },
    data: { startedAt: now, lease, message: 'Reading catalog…' }
  });
  if (!claimed.count) return false;
  void importPages(side, lease).catch(() => console.error('[shuttle] Catalog import could not persist its result', side));
  return true;
}

async function importPages(side: Side, lease: string) {
  try {
    const items = new Map<string, Listing>();
    for await (const page of readListings(side)) {
      for (const listing of page) items.set(listing.key, listing);
      const progress = await db.shuttleCatalogRun.updateMany({
        where: { side, lease }, data: { startedAt: new Date(), message: 'Read ' + items.size + ' listings…' }
      });
      if (!progress.count) return;
    }
    const importedAt = new Date();
    await db.$transaction(async tx => {
      const owned = await tx.shuttleCatalogRun.updateMany({ where: { side, lease },
        data: { importedAt, lease: null, message: items.size + ' listings imported.' } });
      if (!owned.count) return;
      await tx.shuttleCatalogItem.deleteMany({ where: { side } });
      const rows = [...items].map(([key, listing]) => ({ side, key,
        snapshot: { ...listing, snapshotSchema, importedAt: importedAt.toISOString(), version: Math.floor(+importedAt / 1000) } as unknown as Prisma.InputJsonValue }));
      for (let i = 0; i < rows.length; i += 500) await tx.shuttleCatalogItem.createMany({ data: rows.slice(i, i + 500) });
    }, { timeout: 30000 });
    console.log('[shuttle]', side, 'catalog imported', items.size);
  } catch (e) {
    const message = e instanceof Error && /^(Etsy catalog request returned HTTP \d+\.|Shopify read permission missing\.)$/.test(e.message)
      ? e.message : 'Catalog read failed. The last complete snapshot is preserved.';
    await db.shuttleCatalogRun.updateMany({ where: { side, lease }, data: { lease: null, message } });
    console.log('[shuttle]', side, message);
  }
}
