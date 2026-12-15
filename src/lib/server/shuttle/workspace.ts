import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '@prisma/client';
import { db } from '../../db';
import { differences, fieldKeys, isSoldOut, matchCatalog, transferPlan, type Direction, type Difference, type Fields, type Listing } from '../../shuttle/catalog';
import { editableStatus, editStatuses, quickEditQuantities, quickEditVersion, type EditStatus, type QuickEditChange } from '../../shuttle/quick-edit';
import { fixtures } from '../../shuttle/fixtures';
import { allowedTarget, hostedDevelopment } from './target.mjs';

type Connection = Prisma.TransactionClient;
type FixtureFields = Fields & { _transfer?: Partial<Listing>; _variantStock?: Record<string, number> };
export class FixtureError extends Error {
  constructor(message: string, public status: 400 | 404 | 409 = 400) { super(message); }
}

function requireFixtures() {
  if (!allowedTarget()) throw new Error('Fixture database target could not be verified');
}
export async function openWorkspace(workspace: string) {
  requireFixtures();
  await db.shuttleFixture.createMany({
    data: fixtures.map(f => ({ workspace, side: f.side, key: f.key, fields: f.fields, updatedAt: new Date(f.updatedAt ?? '2026-11-20T17:20:00Z') })),
    skipDuplicates: true
  });
}

export function matchWorkspace(workspace: string, live = false) {
  return live ? 'live/' + workspace : workspace;
}

async function catalog(tx: Connection, workspace: string) {
  let listings: Listing[];
  const live = workspace.startsWith('live/');
  if (live) {
    if (!allowedTarget() || !hostedDevelopment()) throw new FixtureError('The live catalog is available on hosted development.');
    listings = (await tx.shuttleCatalogItem.findMany()).map(row => row.snapshot as unknown as Listing);
  } else {
    const records = await tx.shuttleFixture.findMany({ where: { workspace } });
    const original = new Map(fixtures.map(f => [f.side + '/' + f.key, f]));
    listings = records.map(record => {
      const fields = record.fields as unknown as FixtureFields;
      const template = original.get(record.side + '/' + record.key);
      const changes = fields._transfer;
      const variants = template?.variants?.map(v => template.variantCount === 1
        ? { ...v, price: fields.price ?? null, quantity: fields.inventory, weight: fields.weight }
        : { ...v, quantity: fields._variantStock?.[v.id] ?? v.quantity });
      const photos = fields.images.map(id => template?.photos?.find(p => p.id === id) ??
        fixtures.flatMap(f => f.photos ?? []).find(p => p.id === id) ?? { id });
      return {
        skus: [], etsyImageIds: [], mappedDimensions: true, variantCount: 1, ...template, ...changes,
        key: record.key, side: record.side, photos, variants, fields: { ...template?.fields, ...fields },
        updatedAt: record.updatedAt.toISOString(), version: record.version
      };
    });
  }
  const etsy = listings.filter(f => f.side === 'ETSY');
  const shopify = listings.filter(f => f.side === 'SHOPIFY');
  const [confirmed, ignored] = await Promise.all([
    tx.shuttleMatch.findMany({ where: { workspace } }), tx.shuttleUnlink.findMany({ where: { workspace } })
  ]);
  return { etsy, shopify, rows: matchCatalog(shopify, etsy, confirmed, ignored.map(row => row.shopifyKey)) };
}

export async function liveWorkspaceView(workspace: string) {
  return catalog(db, matchWorkspace(workspace, true));
}

export async function workspaceView(workspace: string) {
  await openWorkspace(workspace);
  const [data, receipts] = await Promise.all([
    catalog(db, workspace),
    db.shuttlePreview.findMany({ where: { workspace, appliedAt: { not: null } }, orderBy: { appliedAt: 'desc' }, take: 50 })
  ]);
  return { ...data, notices: receipts.map(row => ({
    id: row.id, read: Boolean(row.readAt), at: row.appliedAt!.toISOString(), shopify: row.shopifyKey, etsy: row.etsyKey,
    fields: (row.changes as unknown as Difference[]).map(c => c.label), direction: row.direction
  })) };
}

async function edit<T>(fn: (tx: Connection) => Promise<T>): Promise<T> {
  requireFixtures();
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable' });
    } catch (error) {
      const conflicted = error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code);
      if (!conflicted) throw error;
      if (attempt >= 4) throw new FixtureError('Another edit is in progress. Retry the same action.', 409);
      await new Promise(resolve => setTimeout(resolve, 15 * attempt));
    }
  }
}

export function confirmPair(workspace: string, shopifyKey: string, etsyKey: string) {
  return edit(async tx => {
    const { rows, etsy } = await catalog(tx, workspace);
    const row = rows.find(r => r.item.key === shopifyKey);
    if (!row || !etsy.some(e => e.key === etsyKey)) throw new FixtureError('Choose an existing fixture listing.');
    if (rows.some(r => r.item.key !== shopifyKey && r.target?.key === etsyKey)) {
      throw new FixtureError('Another Shopify listing already matches this Etsy listing.', 409);
    }
    await tx.shuttleUnlink.deleteMany({ where: { workspace, shopifyKey } });
    await tx.shuttleIgnoredListing.deleteMany({ where: { workspace, OR: [
      { side: 'SHOPIFY', key: shopifyKey }, { side: 'ETSY', key: etsyKey }
    ] } });
    await tx.shuttleMatch.upsert({
      where: { workspace_shopifyKey: { workspace, shopifyKey } }, create: { workspace, shopifyKey, etsyKey }, update: { etsyKey }
    });
  });
}

export function unlinkPair(workspace: string, shopifyKey: string) {
  return edit(async tx => {
    const { rows } = await catalog(tx, workspace);
    if (!rows.some(row => row.item.key === shopifyKey)) throw new FixtureError('Listing is unavailable.', 404);
    await tx.shuttleMatch.deleteMany({ where: { workspace, shopifyKey } });
    await tx.shuttleUnlink.upsert({
      where: { workspace_shopifyKey: { workspace, shopifyKey } }, update: {}, create: { workspace, shopifyKey }
    });
  });
}

export function ignoreListing(workspace: string, side: Listing['side'], key: string, confirmedSold = false) {
  return edit(async tx => {
    const { shopify, etsy, rows } = await catalog(tx, workspace);
    const listing = (side === 'SHOPIFY' ? shopify : etsy).find(item => item.key === key);
    if (!listing) throw new FixtureError('Listing is unavailable.', 404);
    const matched = rows.some(row => row.target && (side === 'SHOPIFY' ? row.item.key === key : row.target.key === key));
    if (matched) throw new FixtureError('Only listings without a match can be ignored.', 409);
    if (!isSoldOut(listing) && !confirmedSold) throw new FixtureError('Confirm the sale before ignoring this listing.', 409);
    const identity = { workspace, side, key };
    await tx.shuttleIgnoredListing.upsert({
      where: { workspace_side_key: identity }, create: identity, update: {}
    });
  });
}

export function restoreListing(workspace: string, side: Listing['side'], key: string, pairedEtsy = '') {
  return edit(async tx => {
    const listings = [{ side, key }];
    if (pairedEtsy) {
      const { rows } = await catalog(tx, workspace);
      if (side !== 'SHOPIFY' || !rows.some(row => row.item.key === key && row.target?.key === pairedEtsy)) {
        throw new FixtureError('This match changed. Refresh before restoring the pair.', 409);
      }
      listings.push({ side: 'ETSY', key: pairedEtsy });
    }
    return tx.shuttleIgnoredListing.deleteMany({ where: { workspace, OR: listings } });
  });
}

export function saveQuickEdit(workspace: string, item: string, revision: string, form: FormData) {
  return edit(async tx => {
    const { etsy, rows } = await catalog(tx, workspace);
    const row = rows.find(row => row.item.key === item);
    const unpairedEtsy = etsy.find(listing => 'etsy-' + listing.key === item && !rows.some(match => match.target?.key === listing.key));
    const listings = row ? [row.item, ...(row.target ? [row.target] : [])] : unpairedEtsy ? [unpairedEtsy] : [];
    if (!listings.length || quickEditVersion(listings) !== revision) {
      throw new FixtureError('This listing or its match changed. Reopen Quick Edit and try again.', 409);
    }

    const changes = listings.flatMap(listing => {
      const enteredTitle = form.get(listing.side + ':title');
      if (enteredTitle !== null && (typeof enteredTitle !== 'string' || !enteredTitle.trim())) {
        throw new FixtureError('Enter a listing title.');
      }
      const title = enteredTitle !== null && enteredTitle !== listing.fields.title ? enteredTitle : undefined;
      if (title && listing.side === 'ETSY' && [...title].length > 140) {
        throw new FixtureError('Etsy titles cannot exceed 140 characters.');
      }
      const selected = form.get(listing.side + ':status');
      if (selected && !editStatuses.includes(selected as EditStatus)) throw new FixtureError('Choose a valid listing status.');
      const status = selected && selected !== editableStatus(listing.state) ? selected as EditStatus : undefined;
      const quantities = Object.fromEntries(quickEditQuantities(listing).flatMap(quantity => {
        if (quantity.value === null) return [];
        const value = form.get(listing.side + ':quantity:' + quantity.key);
        if (value === null) return [];
        if (value === String(quantity.value)) return [];
        const amount = Number(value);
        if (typeof value !== 'string' || !/^\d+$/.test(value) || !Number.isSafeInteger(amount) || amount > 2147483647) {
          throw new FixtureError('Enter a whole quantity of zero or more.');
        }
        return amount === quantity.value ? [] : [[quantity.key, amount]];
      }));
      if (!title && !status && !Object.keys(quantities).length) return [];
      return [{ side: listing.side, ...(title ? { title } : {}), ...(status ? { status } : {}), quantities }] satisfies QuickEditChange[];
    });
    if (workspace.startsWith('live/')) {
      if (changes.length) {
        await tx.shuttleQuickEdit.upsert({
          where: { workspace_item: { workspace, item } }, create: { workspace, item, revision, changes }, update: { revision, changes }
        });
      } else {
        await tx.shuttleQuickEdit.deleteMany({ where: { workspace, item } });
      }
      return;
    }

    const now = new Date();
    for (const change of changes) {
      const listing = listings.find(listing => listing.side === change.side)!;
      const fields = { ...listing.fields } as FixtureFields;
      if (change.title !== undefined) fields.title = change.title;
      if (change.status) fields._transfer = { ...fields._transfer,
        state: change.status === 'inactive' && listing.side === 'SHOPIFY' ? 'archived' : change.status };
      if (change.quantities.total !== undefined) {
        fields.inventory = change.quantities.total;
      } else if (Object.keys(change.quantities).length) {
        fields._variantStock = { ...fields._variantStock, ...change.quantities };
        const variants = listing.variants ?? [];
        if (variants.every(variant => variant.quantity !== null)) {
          fields.inventory = variants.reduce((sum, variant) => sum + (fields._variantStock?.[variant.id] ?? variant.quantity!), 0);
        }
      }
      const updated = await tx.shuttleFixture.updateMany({
        where: { workspace, side: listing.side, key: listing.key, version: listing.version },
        data: { fields: fields as Prisma.InputJsonValue, updatedAt: now, version: { increment: 1 } }
      });
      if (!updated.count) throw new FixtureError('This listing changed. Reopen Quick Edit and try again.', 409);
    }
  });
}

async function pair(tx: Connection, workspace: string, shopifyKey: string, direction: string) {
  if (direction !== 'SHOPIFY_TO_ETSY' && direction !== 'ETSY_TO_SHOPIFY') throw new FixtureError('Choose an update direction.');
  const { rows } = await catalog(tx, workspace);
  const row = rows.find(row => row.item.key === shopifyKey);
  if (!row?.target) throw new FixtureError('Confirm a unique match before creating a preview.', 409);
  const [source, target] = direction === 'SHOPIFY_TO_ETSY' ? [row.item, row.target] : [row.target, row.item];
  return { source, target, etsyKey: row.target.key };
}

export function createPreview(workspace: string, shopifyKey: string, direction: Direction, selected: string[], expected?: string) {
  return edit(async tx => {
    const { source, target, etsyKey } = await pair(tx, workspace, shopifyKey, direction);
    if (expected && expected !== [source.key, source.version, target.key, target.version].join('/')) {
      throw new FixtureError('A listing or match changed. Review the comparison again.', 409);
    }
    const keys = [...new Set(selected)];
    const changes = differences(source, target).filter(c => keys.includes(c.key));
    if (!keys.length || changes.length !== keys.length || changes.some(c => c.reason)) {
      throw new FixtureError('Select one or more supported fields that differ.');
    }
    const digest = createHash('sha256').update(JSON.stringify([
      'fixture-v2', workspace, shopifyKey, etsyKey, direction, source.version, target.version, changes
    ])).digest('hex');
    return tx.shuttlePreview.upsert({
      where: { id: digest }, update: {}, create: {
        id: digest, workspace, shopifyKey, etsyKey, direction, sourceVersion: source.version, targetVersion: target.version, changes
      }
    });
  });
}

export function applyPreview(workspace: string, id: string) {
  return edit(async tx => {
    if (workspace.startsWith('live/')) throw new FixtureError('Use fixtures to apply a development preview.');
    const preview = await tx.shuttlePreview.findFirst({ where: { workspace, id } });
    if (!preview) throw new FixtureError('Preview could not be found.', 404);
    if (preview.appliedAt) return { replay: true };
    const { source, target, etsyKey } = await pair(tx, workspace, preview.shopifyKey, preview.direction);
    if (etsyKey !== preview.etsyKey || source.version !== preview.sourceVersion || target.version !== preview.targetVersion) {
      throw new FixtureError('A listing or match changed. Create a fresh preview.', 409);
    }
    const changes = preview.changes as unknown as Difference[];
    const current = differences(source, target);
    const fields = { ...target.fields };
    for (const change of changes) {
      if (!fieldKeys.includes(change.key) || !current.some(c => !c.reason && isDeepStrictEqual(c, change))) {
        throw new FixtureError('Field mapping changed. Create a fresh preview.', 409);
      }
      Object.assign(fields, { [change.key]: change.after });
    }
    const appliedAt = new Date();
    const updated = await tx.shuttleFixture.updateMany({
      where: { workspace, side: target.side, key: target.key, version: target.version },
      data: { fields, updatedAt: appliedAt, version: { increment: 1 } }
    });
    if (!updated.count) throw new FixtureError('This listing changed. Create a fresh preview.', 409);
    // Each applied preview is also its single durable notification.
    await tx.shuttlePreview.update({ where: { id }, data: { appliedAt } });
    return { replay: false };
  });
}

export async function readNotice(workspace: string, id: string) {
  requireFixtures();
  await db.shuttlePreview.updateMany({ where: { workspace, id, readAt: null, appliedAt: { not: null } }, data: { readAt: new Date() } });
}

function transferProfile(listings: Listing[], requested: string) {
  if (!requested) return undefined;
  if (!listings.some(item => item.fields.shippingProfile === requested)) throw new FixtureError('Choose a profile from the destination catalog.');
  return requested;
}

export function createTransfer(workspace: string, side: Listing['side'], key: string, expectedVersion: number, requestedProfile = '') {
  return edit(async tx => {
    if (workspace.startsWith('live/')) throw new FixtureError('Use the fixture catalog to run a transfer.');
    const { shopify, etsy, rows } = await catalog(tx, workspace);
    const source = (side === 'SHOPIFY' ? shopify : etsy).find(f => f.key === key);
    if (!source) throw new FixtureError('Source listing is unavailable.', 404);
    if (rows.some(r => r.target && (side === 'SHOPIFY' ? r.item.key === key : r.target.key === key))) {
      throw new FixtureError('A match already exists. Use Update to change the destination.', 409);
    }
    if (source.version !== expectedVersion) throw new FixtureError('Source changed. Review the transfer again.', 409);
    const plan = transferPlan(source, transferProfile(side === 'SHOPIFY' ? etsy : shopify, requestedProfile));
    const id = createHash('sha256').update(JSON.stringify([workspace, side, key, source.version, plan])).digest('hex');
    return tx.shuttleTransfer.upsert({
      where: { id }, update: {}, create: { id, workspace, side, key, sourceVersion: source.version, changes: plan }
    });
  });
}

export function applyTransfer(workspace: string, id: string) {
  return edit(async tx => {
    if (workspace.startsWith('live/')) throw new FixtureError('Use the fixture catalog to run a transfer.');
    const transfer = await tx.shuttleTransfer.findFirst({ where: { workspace, id } });
    if (!transfer) throw new FixtureError('Transfer preview is unavailable.', 404);
    if (transfer.resultKey) return transfer.resultKey;
    const { shopify, etsy, rows } = await catalog(tx, workspace);
    const source = (transfer.side === 'SHOPIFY' ? shopify : etsy).find(f => f.key === transfer.key);
    if (!source || source.version !== transfer.sourceVersion) throw new FixtureError('Source changed. Review the transfer again.', 409);
    if (rows.some(r => r.target && (source.side === 'SHOPIFY' ? r.item.key === source.key : r.target.key === source.key))) {
      throw new FixtureError('The source is now matched. Review the listing.', 409);
    }
    const saved = transfer.changes as unknown as ReturnType<typeof transferPlan>;
    const plan = transferPlan(source, transferProfile(transfer.side === 'SHOPIFY' ? etsy : shopify, saved.fields.shippingProfile ?? ''));
    if (!isDeepStrictEqual(plan, transfer.changes)) throw new FixtureError('Transfer mapping changed. Preview it again.', 409);
    if (plan.blockers.length) throw new FixtureError(plan.blockers.join(' '));
    const destination = source.side === 'SHOPIFY' ? 'ETSY' : 'SHOPIFY';
    const key = 'D-' + id.slice(0, 16);
    const shopifyKey = source.side === 'SHOPIFY' ? source.key : key;
    const etsyKey = source.side === 'ETSY' ? source.key : key;
    const now = new Date();
    await tx.shuttleFixture.create({
      data: { key, workspace, side: destination, updatedAt: now, fields: { ...plan.fields, _transfer: {
        state: 'draft', createdAt: now.toISOString(), transferredAt: now.toISOString(), variantCount: 1,
        ...(destination === 'SHOPIFY' ? { etsyId: source.key } : {})
      } } }
    });
    await tx.shuttleUnlink.deleteMany({ where: { workspace, shopifyKey } });
    await tx.shuttleIgnoredListing.deleteMany({ where: { workspace, OR: [
      { side: 'SHOPIFY', key: shopifyKey }, { side: 'ETSY', key: etsyKey }
    ] } });
    await tx.shuttleMatch.upsert({
      where: { workspace_shopifyKey: { workspace, shopifyKey } }, create: { workspace, shopifyKey, etsyKey }, update: { etsyKey }
    });
    await tx.shuttleTransfer.update({ where: { id }, data: { resultKey: key, appliedAt: now } });
    return key;
  });
}
