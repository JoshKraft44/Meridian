import { error, fail, redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { db } from '$lib/db';
import { differences, isSoldOut, transferPlan, variantPairs, type Direction, type Difference, type Listing, type Side } from '$lib/shuttle/catalog';
import { allowedTarget, hostedDevelopment } from '$lib/server/shuttle/target.mjs';
import { applyPreview, applyTransfer, confirmPair, createPreview, createTransfer, FixtureError, liveWorkspaceView,
  ignoreListing, matchWorkspace, readNotice, restoreListing, saveQuickEdit, unlinkPair, workspaceView } from '$lib/server/shuttle/workspace';
import { quickEditVersion, type QuickEditChange } from '$lib/shuttle/quick-edit';
import { verifyDevelopmentEtsy } from '$lib/server/shuttle/etsy';
import { importCatalog } from '$lib/server/shuttle/import';
import { pollSales, sampleSale } from '$lib/server/shuttle/sales';

function workspace(event: RequestEvent) {
  if (!allowedTarget()) error(404);
  if (!event.locals.user) redirect(303, '/login');
  return event.locals.user.username;
}

function isLive(url: URL, name: string) {
  const mode = url.searchParams.get('mode');
  return hostedDevelopment() && (mode === 'live' || (mode !== 'fixture' && !name.startsWith('release-smoke-')));
}
function listingSide(form: FormData): Side {
  const side = form.get('side');
  if (side !== 'SHOPIFY' && side !== 'ETSY') throw new FixtureError('Choose a storefront.');
  return side;
}
const pageSizes = [25, 50, 100, 200];

function tableListing(item: Listing | null) {
  if (!item) return null;
  const { side, key, state, updatedAt, variantCount, url, fields } = item;
  return {
    side, key, state, updatedAt, variantCount, url, title: fields.title, inventory: fields.inventory,
    thumbnail: item.photos?.find(photo => photo.url)?.url,
    subtitle: item.skus.filter(Boolean).join(', ') || item.groups?.join(', ')
  };
}

function stockState(item: Listing) {
  if (item.state === 'sold_out' || (item.state === 'active' && item.fields.inventory !== null && item.fields.inventory <= 0)) return 'sold-out';
  return item.state === 'active' ? 'active' : item.state ? 'inactive' : 'unknown';
}
const dateValue = (item?: Listing | null) => item?.updatedAt ? Date.parse(item.updatedAt) : -Infinity;
function hasStockDiff(a: Listing, b: Listing) {
  if (a.fields.inventory !== null && b.fields.inventory !== null && a.fields.inventory !== b.fields.inventory) return true;
  return variantPairs(a, b).some(p => p.target && p.source.quantity !== null && p.target.quantity !== null && p.source.quantity !== p.target.quantity);
}

function hasDifferences(shopify: Listing, etsy: Listing) {
  return Boolean(differences(shopify, etsy).length || differences(etsy, shopify).length ||
    hasStockDiff(shopify, etsy) || variantPairs(shopify, etsy).some(({ source, target }) =>
      target && source.price && target.price && (source.price.currency !== target.price.currency || source.price.cents !== target.price.cents)));
}

export const load: PageServerLoad = async event => {
  const name = workspace(event), live = isLive(event.url, name), scope = matchWorkspace(name, live);
  const params = event.url.searchParams;
  const fixtures = live ? null : await workspaceView(name);
  const { etsy, shopify, rows } = fixtures ?? await liveWorkspaceView(name);
  const paired = new Set(rows.flatMap(row => row.target ? [row.target.key] : []));
  const ignored = new Set((await db.shuttleIgnoredListing.findMany({ where: { workspace: scope }, select: { side: true, key: true } })).map(item => item.side + '/' + item.key));
  const entries = [
    ...rows.map(row => ({ id: row.item.key, shopify: row.item, etsy: row.target, status: row.status, reason: row.reason, candidates: row.candidates })),
    ...etsy.filter(item => !paired.has(item.key)).map(item => ({ id: 'etsy-' + item.key, shopify: null, etsy: item, status: 'unmatched' as const,
      reason: 'No confirmed Shopify match', candidates: rows.filter(r => r.candidates.includes(item.key)).map(r => r.item.key) }))
  ].map(row => {
    const item = row.shopify ?? row.etsy!;
    const canIgnore = row.status !== 'matched' && isSoldOut(item);
    const isIgnored = [row.shopify, row.etsy].every(listing => !listing || ignored.has(listing.side + '/' + listing.key));
    return { ...row, canIgnore, ignored: isIgnored };
  });
  const activeEntries = entries.filter(row => !row.ignored);
  const query = (params.get('q') ?? '').trim().slice(0, 160);
  const view = params.get('store') ?? 'all', match = params.get('status') ?? 'all', state = params.get('state') ?? 'all';
  const sort = params.get('sort') ?? 'title', group = params.get('group') ?? '';
  const discrepancy = params.get('stock') === '1', changed = params.get('changed') === '1';
  const applicable = (row: typeof entries[number]) => (view === 'etsy' ? [row.etsy] : view === 'shopify' ? [row.shopify] : [row.shopify, row.etsy])
    .filter((f): f is Listing => f !== null);
  const title = (row: typeof entries[number]) => applicable(row)[0]?.fields.title ?? '';
  const groups = [...new Set(entries.flatMap(r => applicable(r).flatMap(f => f.groups ?? [])))].sort();
  const filtered = entries.filter(row => {
    const items = applicable(row);
    return items.length && (match === 'ignored' ? row.ignored : !row.ignored && (match === 'all' || row.status === match)) &&
      (state === 'all' || items.some(item => stockState(item) === state)) &&
      (!group || items.some(f => f.groups?.includes(group))) &&
      (!query || items.some(item => [item.key, item.fields.title, item.url ?? '', ...item.skus].some(v => v.toLowerCase().includes(query.toLowerCase())))) &&
      (!discrepancy || (row.shopify && row.etsy && hasStockDiff(row.shopify, row.etsy))) &&
      (!changed || (row.shopify && row.etsy && hasDifferences(row.shopify, row.etsy)));
  });
  filtered.sort((a, b) => {
    const side = sort === 'etsy' ? 'etsy' : sort === 'shopify' || sort === 'updated' ? 'shopify' : null;
    if (side && dateValue(a[side]) !== dateValue(b[side])) return dateValue(a[side]) > dateValue(b[side]) ? -1 : 1;
    return title(a).localeCompare(title(b)) || a.id.localeCompare(b.id);
  });
  const pageSize = pageSizes.find(size => String(size) === params.get('pageSize')) ?? 100;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  const pageEntries = filtered.slice((page - 1) * pageSize, page * pageSize).map(row => ({
    id: row.id, status: row.status, canIgnore: row.canIgnore, ignored: row.ignored,
    shopify: tableListing(row.shopify), etsy: tableListing(row.etsy)
  }));
  const selected = entries.find(row => row.id === params.get('item')) ?? null;
  const quickListings = params.get('pane') === 'quick-edit' && selected ? [selected.shopify, selected.etsy].filter((item): item is Listing => item !== null) : [];
  const quickRevision = quickEditVersion(quickListings);
  const draft = live && quickListings.length && selected ? await db.shuttleQuickEdit.findUnique({
    where: { workspace_item: { workspace: scope, item: selected.id } }
  }) : null;
  const direction: Direction = params.get('direction') === 'ETSY_TO_SHOPIFY' ? 'ETSY_TO_SHOPIFY' : 'SHOPIFY_TO_ETSY';
  const source = direction === 'SHOPIFY_TO_ETSY' ? selected?.shopify : selected?.etsy;
  const target = direction === 'SHOPIFY_TO_ETSY' ? selected?.etsy : selected?.shopify;
  const diff = source && target ? differences(source, target) : [];
  const expected = source && target ? [source.key, source.version, target.key, target.version].join('/') : '';
  const id = params.get('preview');
  const preview = id && selected?.shopify && selected.etsy ? await db.shuttlePreview.findFirst({
    where: { id, workspace: scope, shopifyKey: selected.shopify.key, etsyKey: selected.etsy.key, direction }
  }) : null;
  const transferId = params.get('transfer');
  const transfer = !live && source && transferId ? await db.shuttleTransfer.findFirst({ where: { id: transferId, workspace: scope, key: source.key, side: source.side } }) : null;
  const hosted = hostedDevelopment();
  const [grant, sales, imports, polls] = await Promise.all([
    hosted ? db.shuttleEtsyConnection.findUnique({ where: { id: 'development' }, select: { connectedAt: true } }) : null,
    db.shuttleSale.findMany({ where: { workspace: name, ...(live ? { NOT: { id: { contains: '/sample-' } } } : { id: { contains: '/sample-' } }) }, orderBy: { occurredAt: 'desc' }, take: 75 }),
    hosted ? db.shuttleCatalogRun.findMany() : [],
    hosted ? db.shuttleSalePoll.findMany() : []
  ]);
  const lastCheck = grant ? await db.shuttleEtsyCheck.findFirst({ where: { id: 'development', connectedAt: grant.connectedAt } }) : null;
  const options = !selected || selected.ignored || params.get('pane') !== 'details' ? [] :
    selected.shopify ? etsy.filter(item => !paired.has(item.key) || item.key === selected.etsy?.key) : rows.filter(row => !row.target).map(row => row.item);
  const destinationProfiles = [...new Map((direction === 'SHOPIFY_TO_ETSY' ? etsy : shopify).flatMap(listing => {
    const id = listing.fields.shippingProfile;
    return id ? [[id, listing.shippingNote?.split(' · ')[0] ?? id] as const] : [];
  })).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const requestedProfile = params.get('profile') ?? '';
  const chosenProfile = destinationProfiles.some(([id]) => id === requestedProfile) ? requestedProfile : undefined;
  return {
    quickListings, quickRevision, quickDraft: draft?.revision === quickRevision ? draft.changes as unknown as QuickEditChange[] : [],
    quickDraftStale: !!draft && draft.revision !== quickRevision, quickSaved: params.get('saved') === 'quick-edit',
    destinationProfiles, chosenProfile, entries: pageEntries, pageSize, pageSizes,
    matched: activeEntries.filter(r => r.status === 'matched').length, reviewCount: activeEntries.filter(r => r.status === 'review').length,
    total: activeEntries.length, filtered: filtered.length,
    selected, query, view, match, state, group, groups, sort, discrepancy, changed, page, pageCount, live, hosted, connected: !!grant,
    shopifyAdminStore: env.SHOPIFY_ADMIN_STORE ?? 'd4ae1a',
    direction, source, target, diff, expected, pane: params.get('pane'), options: options.map(i => ({ key: i.key, title: i.fields.title })),
    lastCheck: lastCheck ? { checkedAt: lastCheck.checkedAt.toISOString(), report: lastCheck.report } : null,
    notices: fixtures?.notices ?? [], sales, imports, polls,
    variantPairs: source && target ? variantPairs(source, target) : [],
    proposedTransfer: source && !target ? transferPlan(source, chosenProfile) : null,
    transfer: transfer ? { id: transfer.id, applied: !!transfer.appliedAt, key: transfer.resultKey } : null,
    preview: preview ? { id: preview.id, changes: preview.changes as unknown as Difference[], applied: Boolean(preview.appliedAt) } : null
  };
};

function action(fn: (name: string, data: FormData, url: URL) => Promise<void | { report: string[] }>) {
  return async (event: RequestEvent) => {
    const name = workspace(event);
    const data = await event.request.formData();
    try { return await fn(name, data, event.url); }
    catch (e) {
      if (e instanceof FixtureError) return fail(e.status, { message: e.message });
      throw e;
    }
  };
}
function location(url: URL, updates: Record<string, string>, section = '') {
  const params = new URLSearchParams(url.searchParams);
  for (const key of [...params.keys()]) if (key.startsWith('/') || ['preview', 'transfer', 'saved'].includes(key)) params.delete(key);
  for (const [key, value] of Object.entries(updates)) value ? params.set(key, value) : params.delete(key);
  redirect(303, '/shuttle?' + params + (section ? '#' + section : ''));
}

export const actions: Actions = {
  pair: action(async (name, data, url) => {
    const item = String(data.get('item'));
    await confirmPair(matchWorkspace(name, isLive(url, name)), item, String(data.get('etsy')));
    location(url, { item, status: 'all', pane: '' });
  }),
  unlink: action(async (name, data, url) => {
    await unlinkPair(matchWorkspace(name, isLive(url, name)), String(data.get('item')));
    location(url, { status: 'all', pane: '', item: '' });
  }),
  ignore: action(async (name, data, url) => {
    await ignoreListing(matchWorkspace(name, isLive(url, name)), listingSide(data), String(data.get('key')), data.get('confirmedSold') === 'on');
    location(url, { pane: '', item: '' });
  }),
  restore: action(async (name, data, url) => {
    await restoreListing(matchWorkspace(name, isLive(url, name)), listingSide(data), String(data.get('key')), String(data.get('pairedEtsy') ?? ''));
    location(url, { pane: '', item: '' });
  }),
  quickEdit: action(async (name, data, url) => {
    const item = String(data.get('item') ?? '');
    await saveQuickEdit(matchWorkspace(name, isLive(url, name)), item, String(data.get('revision') ?? ''), data);
    location(url, { item, pane: 'quick-edit', saved: 'quick-edit' });
  }),
  preview: action(async (name, data, url) => {
    const item = String(data.get('item')), direction = String(data.get('direction')) as Direction;
    const preview = await createPreview(matchWorkspace(name, isLive(url, name)), item, direction, data.getAll('fields').map(String), String(data.get('expected') ?? ''));
    location(url, { item, direction, preview: preview.id, pane: 'update' });
  }),
  apply: action(async (name, data, url) => {
    const id = String(data.get('id'));
    await applyPreview(matchWorkspace(name, isLive(url, name)), id);
    location(url, { preview: id, pane: '', item: '', direction: '' }, 'notifications');
  }),
  transfer: action(async (name, data, url) => {
    const side = listingSide(data), key = String(data.get('key'));
    const preview = await createTransfer(matchWorkspace(name, isLive(url, name)), side, key, Number(data.get('version')), String(data.get('profile') ?? ''));
    location(url, { transfer: preview.id, pane: 'create', profile: String(data.get('profile') ?? '') });
  }),
  create: action(async (name, data, url) => {
    const result = await applyTransfer(matchWorkspace(name, isLive(url, name)), String(data.get('id')));
    const item = listingSide(data) === 'ETSY' ? result : String(data.get('key'));
    location(url, { item, pane: 'details', status: '', state: '', q: '' });
  }),
  read: action(async (name, data, url) => {
    await readNotice(name, String(data.get('id')));
    location(url, {}, 'notifications');
  }),
  readSale: action(async (name, data, url) => {
    await db.shuttleSale.updateMany({ where: { workspace: name, id: String(data.get('id')), readAt: null }, data: { readAt: new Date() } });
    location(url, {}, 'notifications');
  }),
  sampleSale: action(async (name, _, url) => {
    await sampleSale(matchWorkspace(name, isLive(url, name)));
    location(url, {}, 'notifications');
  }),
  importCatalog: action(async (_, data, url) => {
    if (!hostedDevelopment()) throw new FixtureError('Live catalog reads run in hosted development.');
    await importCatalog(listingSide(data));
    location(url, {}, 'connections');
  }),
  pollSales: action(async (name, data, url) => {
    await pollSales(name, listingSide(data));
    location(url, {}, 'notifications');
  }),
  verifyEtsy: action(async () => {
    try { return { report: await verifyDevelopmentEtsy() }; }
    catch (e) {
      if (e instanceof FixtureError) throw e;
      throw new FixtureError(e instanceof Error && /^Etsy token refresh failed \(HTTP \d+\)$/.test(e.message) ? e.message : 'The development Etsy verification could not finish. Retry or reconnect Etsy.');
    }
  })
};
