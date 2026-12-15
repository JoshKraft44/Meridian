import { fork, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import bcrypt from 'bcryptjs';

export async function checkRelease(db, revision) {
  const workspace = 'release-smoke-' + revision;
  const previous = await db.shuttlePreview.findFirst({ where: { workspace, appliedAt: { not: null } } });
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const password = randomBytes(32).toString('hex');
  // The private smoke process gets its own credentials and signing key.
  const child = fork('build/index.js', [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], env: {
    ...process.env, SHUTTLE_RELEASE_CHECK: 'true', HOST: '127.0.0.1', PORT: String(port), ORIGIN: base, ADMIN_USERNAME: workspace,
    ADMIN_PASSWORD_HASH: bcrypt.hashSync(password, 10), SESSION_SECRET: randomBytes(32).toString('hex')
  } });
  let cookie = '';
  async function request(path, data, timeout = 15000) {
    return fetch(base + path, { method: data ? 'POST' : 'GET', redirect: 'manual',
      headers: { origin: base, cookie, accept: 'text/html' }, body: data ? new URLSearchParams(data) : undefined, signal: AbortSignal.timeout(timeout) });
  }
  function expectRedirect(response) {
    if (![302, 303].includes(response.status)) throw new Error('Fixture form returned HTTP ' + response.status);
    return new URL(response.headers.get('location'), base);
  }
  try {
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('Private release check process exited');
      if (await request('/login').then(r => r.ok).catch(() => false)) break;
      await delay(100);
    }
    const signedIn = await request('/login', { username: workspace, password });
    expectRedirect(signedIn);
    cookie = signedIn.headers.getSetCookie().find(v => v.startsWith('session='))?.split(';')[0] ?? '';
    if (!cookie) throw new Error('Development sign-in did not create a session');
    const catalog = await request('/shuttle?item=S101');
    if (!catalog.ok || !(await catalog.text()).includes('Catalog matching')) throw new Error('Development catalog did not load');
    let id = previous?.id;
    if (!id) {
      const preview = expectRedirect(await request('/shuttle?/preview', { item: 'S101', direction: 'SHOPIFY_TO_ETSY', fields: 'title' }));
      id = preview.searchParams.get('preview');
      if (!id) throw new Error('Missing fixture preview');
    }
    expectRedirect(await request('/shuttle?/apply', { id, item: 'S101', direction: 'SHOPIFY_TO_ETSY' }));
    expectRedirect(await request('/shuttle?/read', { id }));
    const checked = await request('/shuttle?item=S101');
    if (!checked.ok || !(await checked.text()).includes('Fixture updated')) throw new Error('Fixture notification did not persist');
    const receipt = await db.shuttlePreview.findFirstOrThrow({ where: { workspace, id } });
    if (!receipt.appliedAt || !receipt.readAt) throw new Error('Fixture receipt was incomplete');
    const pair = await db.shuttleFixture.findMany({ where: { workspace, key: { in: ['S101', 'E201'] } } });
    const revisionForEdit = JSON.stringify(['SHOPIFY', 'ETSY'].map(side => {
      const listing = pair.find(item => item.side === side);
      return [side, listing.key, listing.version];
    }));
    const quick = await request('/shuttle?/quickEdit&mode=fixture', {
      item: 'S101', revision: revisionForEdit, 'SHOPIFY:quantity:total': '8', 'ETSY:status': 'inactive'
    });
    const quickLocation = expectRedirect(quick);
    if (quickLocation.searchParams.get('saved') !== 'quick-edit') throw new Error('Quick Edit did not save');
    const saved = await db.shuttleFixture.findMany({ where: { workspace, key: { in: ['S101', 'E201'] } } });
    if (saved.find(item => item.side === 'SHOPIFY')?.fields.inventory !== 8 ||
        saved.find(item => item.side === 'ETSY')?.fields._transfer?.state !== 'inactive') throw new Error('Quick Edit did not persist both storefronts');
    console.log('Quick Edit fixture saved for both storefronts');
    const grant = await db.shuttleEtsyConnection.findUnique({ where: { id: 'development' }, select: { connectedAt: true } });
    if (grant) {
      const snapshots = await db.shuttleCatalogRun.findMany({ where: { importedAt: { not: null } } });
      if (snapshots.length === 2) {
        const report = await request('/shuttle?mode=live');
        const html = await report.text();
        const statement = html.match(/(\d+) matched · (\d+) need review · (\d+) entries/);
        if (!report.ok || !statement) throw new Error('Signed-in live catalog did not load');
        const displayed = html.match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/)?.[1].match(/<tr\b/g)?.length ?? 0;
        if (displayed !== Math.min(100, Number(statement[3]))) throw new Error('Unexpected first page size in the live catalog');
        const counts = await db.shuttleCatalogItem.groupBy({ by: ['side'], _count: { key: true } });
        console.log('Live catalog workspace', JSON.stringify({ counts, matches: Number(statement[1]), review: Number(statement[2]), entries: Number(statement[3]), displayed }));
        const listing = await db.shuttleCatalogItem.findFirst({ where: { side: 'SHOPIFY' }, orderBy: { key: 'asc' } });
        if (listing) {
          const edit = await request('/shuttle?' + new URLSearchParams({ mode: 'live', pane: 'quick-edit', item: listing.key }));
          const encoded = (await edit.text()).match(/name="revision" value="([^"]+)"/)?.[1];
          if (!edit.ok || !encoded) throw new Error('Live Quick Edit did not load');
          const revision = encoded.replace(/&quot;|&#34;/g, '"').replace(/&amp;/g, '&');
          const scope = 'live/' + workspace;
          const status = listing.snapshot.state === 'draft' ? 'inactive' : 'draft';
          try {
            const submitted = await request('/shuttle?/quickEdit&mode=live', { item: listing.key, revision, 'SHOPIFY:status': status });
            expectRedirect(submitted);
            const draft = await db.shuttleQuickEdit.findUnique({ where: { workspace_item: { workspace: scope, item: listing.key } } });
            if (!draft?.changes.some(change => change.side === 'SHOPIFY' && change.status === status)) throw new Error('Live Quick Edit draft did not persist');
            console.log('Live Quick Edit draft saved in Meridian');
          } finally {
            await db.shuttleQuickEdit.deleteMany({ where: { workspace: scope, item: listing.key } });
          }
        }
      }
      try {
        let check = await db.shuttleEtsyCheck.findFirst({ where: { id: 'development', connectedAt: grant.connectedAt } });
        if (!check) {
          await request('/shuttle?/verifyEtsy', {}, 85000);
          check = await db.shuttleEtsyCheck.findFirst({ where: { id: 'development', connectedAt: grant.connectedAt } });
        }
        if (check) {
          console.log('Development Etsy seller checks', JSON.stringify({ checked: check.checkedAt, report: check.report }));
          if (!check.report.some(line => line.startsWith('Catalog audit ('))) {
            try {
              execFileSync(process.execPath, ['bin/shuttle-audit.mjs', '--seller'], { stdio: 'inherit', timeout: 90000 });
            } catch { console.log('Development seller match audit incomplete. Seller capability results are retained.'); }
          }
        } else console.log('Development Etsy seller check incomplete. See Connections.');
      } catch { console.log('Development Etsy seller check unavailable. Fixture checks passed.'); }
    }
  } finally {
    child.kill('SIGTERM');
    child.disconnect?.();
  }
}
