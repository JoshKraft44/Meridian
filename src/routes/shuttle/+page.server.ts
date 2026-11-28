import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { db } from '$lib/db';
import { differences, type Direction, type Difference } from '$lib/shuttle/catalog';
import { allowedTarget, hostedDevelopment } from '$lib/server/shuttle/target.mjs';
import { applyPreview, confirmPair, createPreview, FixtureError, readNotice, workspaceView } from '$lib/server/shuttle/workspace';
import { verifyDevelopmentEtsy } from '$lib/server/shuttle/etsy';

function workspace(event: RequestEvent) {
  if (!allowedTarget()) error(404);
  if (!event.locals.user) redirect(303, '/login');
  return event.locals.user.username;
}

export const load: PageServerLoad = async event => {
  const name = workspace(event);
  const { etsy, rows, notices } = await workspaceView(name);
  const params = event.url.searchParams;
  const query = (params.get('q') ?? '').trim().toLowerCase();
  const status = params.get('status') ?? 'all';
  const sort = params.get('sort') ?? 'title';
  const filtered = rows.filter(r => (status === 'all' || r.status === status) &&
    [r.item.key, r.item.fields.title, r.target?.fields.title ?? '', ...r.item.skus, r.item.etsyId ?? ''].some(value => value.toLowerCase().includes(query)));
  filtered.sort((a, b) => sort === 'updated' ? b.item.updatedAt.localeCompare(a.item.updatedAt) || a.item.key.localeCompare(b.item.key)
    : a.item.fields.title.localeCompare(b.item.fields.title));
  const selected = filtered.find(r => r.item.key === params.get('item')) ?? filtered[0] ?? null;
  const direction: Direction = params.get('direction') === 'ETSY_TO_SHOPIFY' ? 'ETSY_TO_SHOPIFY' : 'SHOPIFY_TO_ETSY';
  const diff = !selected?.target ? [] : direction === 'SHOPIFY_TO_ETSY' ? differences(selected.item, selected.target) : differences(selected.target, selected.item);
  const id = params.get('preview');
  const preview = id && selected?.target ? await db.shuttlePreview.findFirst({
    where: { id, workspace: name, shopifyKey: selected.item.key, etsyKey: selected.target.key, direction }
  }) : null;
  const hosted = hostedDevelopment();
  const grant = hosted ? await db.shuttleEtsyConnection.findUnique({ where: { id: 'development' }, select: { connectedAt: true } }) : null;
  const lastCheck = grant ? await db.shuttleEtsyCheck.findFirst({ where: { id: 'development', connectedAt: grant.connectedAt } }) : null;
  const connected = Boolean(grant);
  return { filtered, total: rows.length, selected, diff, direction, query, status, sort, notices, hosted, connected, lastCheck: lastCheck ? { checkedAt: lastCheck.checkedAt.toISOString(), report: lastCheck.report } : null,
    options: etsy.map(e => ({ key: e.key, title: e.fields.title, available: !rows.some(r => r.target?.key === e.key && r.item.key !== selected?.item.key) })),
    preview: preview ? { id: preview.id, changes: preview.changes as unknown as Difference[], applied: Boolean(preview.appliedAt) } : null };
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

function location(url: URL, updates: Record<string, string>, section: string) {
  const params = new URLSearchParams(url.searchParams);
  for (const key of [...params.keys()]) if (key.startsWith('/') || key === 'preview') params.delete(key);
  for (const [key, value] of Object.entries(updates)) params.set(key, value);
  redirect(303, '/shuttle?' + params + '#' + section);
}

export const actions: Actions = {
  pair: action(async (name, data, url) => {
    const item = String(data.get('item'));
    await confirmPair(name, item, String(data.get('etsy')));
    location(url, { item, status: 'all' }, 'comparison');
  }),
  preview: action(async (name, data, url) => {
    const item = String(data.get('item')), direction = String(data.get('direction')) as Direction;
    const preview = await createPreview(name, item, direction, data.getAll('fields').map(String));
    location(url, { item, direction, preview: preview.id }, 'preview');
  }),
  apply: action(async (name, data, url) => {
    const id = String(data.get('id'));
    await applyPreview(name, id);
    location(url, { preview: id, item: String(data.get('item')), direction: String(data.get('direction')) }, 'notifications');
  }),
  read: action(async (name, data, url) => {
    await readNotice(name, String(data.get('id')));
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
