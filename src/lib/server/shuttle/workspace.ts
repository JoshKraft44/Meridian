import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '@prisma/client';
import { db } from '../../db';
import { differences, fieldKeys, matchCatalog, type Direction, type Difference, type Fields, type Listing } from '../../shuttle/catalog';
import { fixtures } from '../../shuttle/fixtures';
import { allowedTarget } from './target.mjs';

type Connection = Prisma.TransactionClient;
export class FixtureError extends Error {
  constructor(message: string, public status: 400 | 404 | 409 = 400) { super(message); }
}

function requireFixtures() {
  if (!allowedTarget()) throw new Error('Fixture database target could not be verified');
}
export async function openWorkspace(workspace: string) {
  requireFixtures();
  await db.shuttleFixture.createMany({
    data: fixtures.map(f => ({ workspace, side: f.side, key: f.key, fields: f.fields, updatedAt: new Date(f.updatedAt) })),
    skipDuplicates: true
  });
}

async function catalog(tx: Connection, workspace: string) {
  const records = await tx.shuttleFixture.findMany({ where: { workspace } });
  const saved = new Map(records.map(record => [record.side + '/' + record.key, record]));
  const listings: Listing[] = fixtures.map(f => {
    const record = saved.get(f.side + '/' + f.key);
    if (!record) throw new FixtureError('Reload the catalog to initialize this workspace.', 409);
    return { ...f, fields: record.fields as unknown as Fields, updatedAt: record.updatedAt.toISOString(), version: record.version };
  });
  const etsy = listings.filter(f => f.side === 'ETSY');
  const confirmed = await tx.shuttleMatch.findMany({ where: { workspace } });
  return { etsy, rows: matchCatalog(listings.filter(f => f.side === 'SHOPIFY'), etsy, confirmed) };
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
    await tx.shuttleMatch.upsert({
      where: { workspace_shopifyKey: { workspace, shopifyKey } }, create: { workspace, shopifyKey, etsyKey }, update: { etsyKey }
    });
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

export function createPreview(workspace: string, shopifyKey: string, direction: Direction, selected: string[]) {
  return edit(async tx => {
    const { source, target, etsyKey } = await pair(tx, workspace, shopifyKey, direction);
    const keys = [...new Set(selected)];
    const changes = differences(source, target).filter(c => keys.includes(c.key));
    if (!keys.length || changes.length !== keys.length || changes.some(c => c.reason)) {
      throw new FixtureError('Select one or more supported fields that differ.');
    }
    const digest = createHash('sha256').update(JSON.stringify([
      'fixture-v1', workspace, shopifyKey, etsyKey, direction, source.version, target.version, changes.map(c => c.key)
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
