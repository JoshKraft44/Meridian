import { randomUUID } from 'node:crypto';
import { db } from '$lib/db';
import type { Listing, Side } from '$lib/shuttle/catalog';
import { FixtureError, liveWorkspaceView, workspaceView } from './workspace';
import { allowedTarget, hostedDevelopment } from './target.mjs';
import { etsyReader, shopifyReader } from './sources';
import { importCatalog, snapshotSchema } from './import';

type Sale = {
  id: string; side: Side; key: string; variant?: string; variantId?: string;
  title: string; quantity: number; stock: number | null; variantStock: number | null;
  bundle: boolean; occurredAt: Date;
};

function otherListing(rows: Awaited<ReturnType<typeof workspaceView>>['rows'], sale: Sale): Listing | null {
  if (sale.side === 'SHOPIFY') return rows.find(r => r.item.key === sale.key)?.target ?? null;
  return rows.find(r => r.target?.key === sale.key)?.item ?? null;
}

export async function recordSales(workspace: string, sales: Sale[], live = false) {
  if (!allowedTarget() || (live && !hostedDevelopment())) throw new Error('Sale target is unavailable.');
  const { rows } = live ? await liveWorkspaceView(workspace) : await workspaceView(workspace);
  const notices = sales.flatMap(sale => {
    if (!Number.isSafeInteger(sale.quantity) || sale.quantity < 1) return [];
    const target = otherListing(rows, sale);
    if (!target) return [];
    return [{
      workspace, id: sale.side + '/' + sale.id, side: sale.side, sourceKey: sale.key, targetKey: target.key,
      title: sale.title, variant: sale.variant, quantity: sale.quantity, stock: sale.stock, variantStock: sale.variantStock,
      bundle: sale.bundle, occurredAt: sale.occurredAt, observedAt: new Date()
    }];
  });
  return (await db.shuttleSale.createMany({ data: notices, skipDuplicates: true })).count;
}

export async function sampleSale(workspace: string) {
  if (workspace.startsWith('live/')) throw new FixtureError('Use the fixture catalog to simulate a sale.');
  return recordSales(workspace, [
    { id: 'sample-opener-1', side: 'SHOPIFY', key: 'S101', title: 'Antler bottle opener', quantity: 1, stock: 0,
      variantStock: 0, bundle: false, occurredAt: new Date() },
    { id: 'sample-image-match-2', side: 'ETSY', key: 'E203', title: 'Natural antler keychain pair', variant: 'Pair',
      quantity: 2, stock: 3, variantStock: 1, bundle: true, occurredAt: new Date() }
  ]);
}

const numericTail = (gid: string) => gid.split('/').pop()!;
async function shopifySales(since: Date): Promise<Sale[]> {
  const read = shopifyReader();
  let after: string | null = null;
  const sales: Sale[] = [];
  do {
    const data = await read(`query($after:String,$search:String!){orders(first:15,after:$after,sortKey:UPDATED_AT,query:$search){
      pageInfo{hasNextPage endCursor}
      nodes{id processedAt cancelledAt displayFinancialStatus lineItems(first:30){
        pageInfo{hasNextPage}
        nodes{id name currentQuantity variantTitle product{id totalInventory} variant{id inventoryQuantity inventoryItem{tracked}}}
      }}
    }}`, { after, search: 'updated_at:>=' + since.toISOString() + ' financial_status:paid' });
    for (const order of data.orders.nodes) {
      if (order.cancelledAt || !['PAID', 'PARTIALLY_REFUNDED'].includes(order.displayFinancialStatus)) continue;
      if (order.lineItems.pageInfo.hasNextPage) {
        let lineCursor: string | null = null;
        const lines = [];
        do {
          const { order: detail } = await read(`query($id:ID!,$after:String){order(id:$id){lineItems(first:100,after:$after){
            pageInfo{hasNextPage endCursor}
            nodes{id name currentQuantity variantTitle product{id totalInventory} variant{id inventoryQuantity inventoryItem{tracked}}}
          }}}`, { id: order.id, after: lineCursor });
          lines.push(...detail.lineItems.nodes);
          lineCursor = detail.lineItems.pageInfo.hasNextPage ? detail.lineItems.pageInfo.endCursor : null;
        } while (lineCursor);
        order.lineItems.nodes = lines;
      }
      for (const line of order.lineItems.nodes) {
        if (!line.product?.id || line.currentQuantity <= 0) continue;
        const tracked = line.variant?.inventoryItem?.tracked === true;
        sales.push({ id: numericTail(order.id) + '/' + numericTail(line.id), side: 'SHOPIFY', key: numericTail(line.product.id),
          title: line.name, variant: line.variantTitle ?? undefined, quantity: line.currentQuantity, occurredAt: new Date(order.processedAt),
          stock: tracked ? line.product.totalInventory : null, variantStock: tracked ? line.variant.inventoryQuantity : null,
          bundle: /\b(pair|bundle|set|packs?)\b/i.test(line.name) });
      }
    }
    after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
  } while (after);
  return sales;
}

async function etsySales(since: Date): Promise<Sale[]> {
  const { shopId, get } = await etsyReader();
  const sales: Sale[] = [];
  let offset = 0;
  while (true) {
    const page = await get(`shops/${shopId}/receipts?was_paid=true&min_last_modified=${Math.floor(+since / 1000)}&limit=50&offset=${offset}`);
    for (const receipt of page.results) {
      if (!receipt.is_paid || ['canceled', 'cancelled', 'refunded'].includes(receipt.status)) continue;
      for (const item of receipt.transactions ?? []) {
        if (!item.listing_id || !item.transaction_id) continue;
        sales.push({ id: String(item.transaction_id), side: 'ETSY', key: String(item.listing_id), title: item.title,
          variantId: item.product_id ? String(item.product_id) : undefined,
          variant: item.variations?.map((v: { formatted_value: string }) => v.formatted_value).join(' · ') || undefined,
          quantity: item.quantity, occurredAt: new Date(receipt.create_timestamp * 1000), stock: null, variantStock: null,
          bundle: /\b(pair|bundle|set|packs?)\b/i.test(item.title) });
      }
    }
    if (page.results.length < 50) return sales;
    offset += page.results.length;
  }
}

export async function pollSales(workspace: string, side: Side) {
  if (!(hostedDevelopment() && allowedTarget())) throw new FixtureError('Live sale checks run in hosted development.');
  const id = side;
  const now = new Date(), lease = randomUUID();
  const previous = await db.shuttleSalePoll.upsert({ where: { id }, create: { id }, update: {} });
  const claimed = await db.shuttleSalePoll.updateMany({
    where: { id, OR: [{ lease: null }, { startedAt: { lt: new Date(+now - 15 * 60_000) } }] },
    data: { lease, startedAt: now, message: 'Checking paid orders…' }
  });
  if (!claimed.count) return;
  try {
    const snap = await db.shuttleCatalogRun.findMany({ where: { importedAt: { not: null } } });
    if (snap.length !== 2) throw new Error('Import both catalogs before checking for matched sales.');
    const since = previous.checkedAt ? new Date(+previous.checkedAt - 10 * 60_000) : new Date(+now - 24 * 3600_000);
    const sales = await (side === 'SHOPIFY' ? shopifySales(since) : etsySales(since));
    if (side === 'ETSY') {
      const keys = new Map<string, number | null>();
      const inventory = new Map<string, Map<string, number>>();
      const { get } = await etsyReader();
      for (const row of (await liveWorkspaceView(workspace)).rows) {
        if (!row.target || !sales.some(sale => sale.key === row.target?.key)) continue;
        try {
          const listing = await get('listings/' + row.target.key);
          keys.set(row.target.key, Number.isSafeInteger(listing.quantity) ? listing.quantity : null);
        } catch { keys.set(row.target.key, null); }
        if (!sales.some(s => s.key === row.target?.key && s.variantId)) continue;
        try {
          const variants = await get('listings/' + row.target.key + '/inventory');
          const stock = new Map<string, number>();
          for (const product of variants.products ?? []) {
            if (product.is_deleted) continue;
            const offers = (product.offerings ?? []).filter((offer: { is_enabled: boolean; is_deleted: boolean }) => offer.is_enabled && !offer.is_deleted);
            if (offers.length === 1 && Number.isSafeInteger(offers[0].quantity)) stock.set(String(product.product_id), offers[0].quantity);
          }
          inventory.set(row.target.key, stock);
        } catch { /* The sale can still be recorded with unknown variant stock. */ }
      }
      for (const sale of sales) {
        sale.stock = keys.get(sale.key) ?? null;
        sale.variantStock = sale.variantId ? inventory.get(sale.key)?.get(sale.variantId) ?? null : null;
      }
    }
    const count = await recordSales(workspace, sales.filter(s => Number.isFinite(+s.occurredAt)), true);
    await db.shuttleSalePoll.updateMany({ where: { id, lease }, data: {
      lease: null, checkedAt: now, message: count + ' new matched sale notices.'
    } });
    console.log('[shuttle]', side, 'paid orders read', { saleLines: sales.length, notices: count });
  } catch (e) {
    const reason = e instanceof Error ? e.message : '';
    const message = reason.startsWith('Import both') ? reason :
      side === 'ETSY' && /HTTP 40[13]/.test(reason) ? 'Etsy sales need development consent with transactions_r.' :
      side === 'SHOPIFY' && /permission/.test(reason) ? 'Shopify sales need the read_orders scope.' : 'Order check failed. The previous checkpoint is preserved.';
    await db.shuttleSalePoll.updateMany({ where: { id, lease }, data: { lease: null, message } });
    console.log('[shuttle]', side, message);
  }
}

let started = false;
export function startShuttleReads() {
  if (started || !(hostedDevelopment() && allowedTarget()) || process.env.SHUTTLE_RELEASE_CHECK === 'true' || !process.env.ADMIN_USERNAME) return;
  started = true;
  const owner = process.env.ADMIN_USERNAME;
  const tick = async () => {
    const last = await db.shuttleCatalogRun.findMany();
    for (const side of ['SHOPIFY', 'ETSY'] as const) {
      const snapshot = last.find(row => row.side === side);
      const item = await db.shuttleCatalogItem.findFirst({ where: { side }, select: { snapshot: true } });
      if (!snapshot?.importedAt || +snapshot.importedAt < Date.now() - 6 * 3600_000 ||
        (item && (item.snapshot as unknown as Listing).snapshotSchema !== snapshotSchema)) await importCatalog(side);
    }
    await Promise.allSettled([pollSales(owner, 'SHOPIFY'), pollSales(owner, 'ETSY')]);
  };
  const run = () => { void tick().catch(() => console.error('[shuttle] Read-only polling failed')); };
  setTimeout(run, 1000).unref();
  setTimeout(run, 120000).unref();
  setInterval(run, 15 * 60_000).unref();
}
