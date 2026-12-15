import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { adminListingUrl, compareImages, differences, matchCatalog, variantPairs } from '../src/lib/shuttle/catalog';
import { quickEditVersion } from '../src/lib/shuttle/quick-edit';
import { fixtures } from '../src/lib/shuttle/fixtures';
import { applyPreview, applyTransfer, confirmPair, createPreview, createTransfer, ignoreListing, saveQuickEdit, openWorkspace, readNotice, restoreListing, unlinkPair, workspaceView } from '../src/lib/server/shuttle/workspace';
import { allowedTarget, hostedDevelopment, development } from '../src/lib/server/shuttle/target.mjs';
import { db } from '../src/lib/db';
import { etsyRead } from '../src/lib/server/shuttle/etsy-read.mjs';

const shopify = fixtures.filter(f => f.side === 'SHOPIFY'), etsy = fixtures.filter(f => f.side === 'ETSY');
const main = shopify[0], target = etsy[0];

test('listing management links use platform IDs', () => {
  assert.equal(adminListingUrl({ side: 'SHOPIFY', key: '15408628990274' }, 'd4ae1a'), 'https://admin.shopify.com/store/d4ae1a/products/15408628990274');
  assert.equal(adminListingUrl({ side: 'ETSY', key: '1827163221' }, 'd4ae1a'), 'https://www.etsy.com/your/shops/me/listing-editor/edit/1827163221#media');
  assert.equal(adminListingUrl({ side: 'SHOPIFY', key: 'bad/id' }, 'd4ae1a'), null);
  assert.equal(adminListingUrl({ side: 'SHOPIFY', key: '123' }, 'bad/store'), null);
});

test('matches require unique, consistent listing IDs, image IDs or SKUs', () => {
  const rows = matchCatalog(shopify, etsy);
  assert.deepEqual(rows.map(r => r.status), ['matched','matched','matched','review','review','unmatched']);
  assert.match(rows[0].reason, /Listing ID/);
  assert.equal(rows[1].reason, 'SKU');
  assert.equal(rows[2].reason, 'Image ID');
  assert.deepEqual(rows[3].candidates, ['E204','E205']);
  const contradictory = { ...main, skus: ['DISH-02'] };
  assert.equal(matchCatalog([contradictory], etsy)[0].status, 'review');
  const duplicated = { ...main, key: 'copy' };
  assert.ok(matchCatalog([main, duplicated], etsy).every(r => r.status === 'review'));
  assert.deepEqual(matchCatalog([{ ...main, etsyId: undefined, skus: ['  '] }], [{ ...target, skus: [''] }])[0].status, 'unmatched');
});

test('directions preserve target units, reject loss and stop reverse changes', () => {
  const changes = differences(main, target);
  const fields = { ...target.fields };
  for (const change of changes.filter(c => !c.reason)) Object.assign(fields, { [change.key]: change.after });
  assert.deepEqual(fields.weight, { value: 6.3493, unit: 'oz' });
  assert.equal(fields.dimensions?.unit, 'in');
  assert.ok(differences({ ...target, fields }, main).every(c => c.reason));
  assert.equal(changes.find(c => c.key === 'inventory')?.reason, null);
  assert.ok(changes.find(c => c.key === 'images')?.reason);
  const restrictions = differences(shopify[1], etsy[1]);
  for (const key of ['description','dimensions','shippingProfile']) assert.ok(restrictions.find(c => c.key === key)?.reason);
  const mismatched = differences(shopify[3], etsy[3]);
  for (const key of ['variations','tags','weight']) assert.ok(mismatched.find(c => c.key === key)?.reason);
});
test('description comparisons ignore storefront formatting and retain actual copy edits', () => {
  const shop = { ...main, fields: { ...main.fields, description:
    '<p>You will be refunded anything you may have been *over*charged. </p> <p>*** Concerns with price or postage?</p> <p>Found in western Canada in 2025!<br>Check shipping &amp; contact information.</p><p>- Jake</p>' } };
  const listing = { ...target, fields: { ...target.fields, description:
    'You will be refunded anything you may have been *over*charged.   ***  Concerns with price or postage?\n\nFound in western Canada in 2025!  Check shipping & contact information.  - Jake' } };
  assert.equal(differences(shop, listing).some(d => d.key === 'description'), false);
  assert.equal(differences(listing, shop).some(d => d.key === 'description'), false);

  const edited = { ...listing, fields: { ...listing.fields, description: listing.fields.description.replace('2025', '2026') } };
  const diff = differences(edited, shop).find(d => d.key === 'description');
  assert.equal(diff?.reason, null);
  assert.match(String(diff?.after), /2026.*&amp; contact/);
  assert.equal(differences({ ...shop, fields: { ...shop.fields, description: String(diff?.after) } }, edited).some(d => d.key === 'description'), false);

  const linked = { ...shop, fields: { ...shop.fields, description: shop.fields.description.replace('price or postage?', '<a href="/contact">price or postage?</a>') } };
  assert.match(differences(linked, listing).find(d => d.key === 'description')?.reason ?? '', /wording matches/);
});

test('image additions and stored variant links use provider identities', () => {
  const a = { ...main, photos: [{ id: 'shop-10', etsyId: '10', url: 'https://shop.example/original' }] };
  const b = { ...target, photos: [{ id: '10', etsyId: '10', url: 'https://etsy.example/renamed' }] };
  assert.equal(compareImages(a, b).equivalent, true);
  const added = { ...b, photos: [...b.photos, { id: '11', etsyId: '11', url: 'https://etsy.example/extra' }] };
  assert.deepEqual(compareImages(added, a).additions.map(photo => photo.id), ['11']);
  const link = { id: 'x', name: 'Red', sku: '', quantity: 2, etsyProductId: '10' };
  const counterpart = { id: '10', name: 'Crimson', sku: '', quantity: 0 };
  assert.equal(variantPairs({ ...main, variants: [link] }, { ...target, variants: [counterpart] })[0].target?.id, '10');
});

test('production IDs, external databases and enabled schedulers fail closed', () => {
  const config = { RAILWAY_PROJECT_ID: development.project, RAILWAY_ENVIRONMENT_ID: development.environment, RAILWAY_SERVICE_ID: development.service,
    DATABASE_URL: 'postgresql://shuttle@' + development.database + '/db', DISABLE_SCHEDULER: 'true', PUBLIC_APP_URL: 'https://' + development.host };
  assert.ok(allowedTarget(config));
  assert.ok(!allowedTarget({ ...config, RAILWAY_ENVIRONMENT_ID: 'production' }));
  assert.ok(!allowedTarget({ ...config, DISABLE_SCHEDULER: 'false' }));
  assert.ok(!allowedTarget({ ...config, DATABASE_URL: 'postgresql://another.host/db' }));
});
test('Postgres TLS, selection, concurrency, stale previews and notifications survive new connections', async () => {
  assert.ok(allowedTarget() && !hostedDevelopment() && process.env.SHUTTLE_FIXTURES === 'true', 'Use bin/shuttle-local.sh');
  const name = 'test-' + randomUUID();
  const independent = new PrismaClient();
  try {
    const [session] = await db.$queryRaw<{ ssl: boolean; version: string }[]>`select ssl, version from pg_stat_ssl where pid=pg_backend_pid()`;
    assert.equal(session.ssl, true);
    assert.match(session.version, /^TLSv1\.[23]$/);
    await openWorkspace(name);
    await assert.rejects(ignoreListing(name, 'SHOPIFY', 'S101'), /without a match/);
    await assert.rejects(ignoreListing(name, 'SHOPIFY', 'S106'), /Confirm the sale/);
    await ignoreListing(name, 'SHOPIFY', 'S106', true);
    assert.equal(await independent.shuttleIgnoredListing.count({ where: { workspace: name, side: 'SHOPIFY', key: 'S106' } }), 1);
    await restoreListing(name, 'SHOPIFY', 'S106');
    await Promise.all([ignoreListing(name, 'ETSY', 'E206'), ignoreListing(name, 'ETSY', 'E206')]);
    assert.equal(await independent.shuttleIgnoredListing.count({ where: { workspace: name, side: 'ETSY', key: 'E206' } }), 1);
    await restoreListing(name, 'SHOPIFY', 'E206');
    assert.equal(await independent.shuttleIgnoredListing.count({ where: { workspace: name } }), 1);
    await restoreListing(name, 'ETSY', 'E206');
    assert.equal(await independent.shuttleIgnoredListing.count({ where: { workspace: name } }), 0);
    await independent.shuttleIgnoredListing.createMany({ data: [
      { workspace: name, side: 'SHOPIFY', key: 'S101' }, { workspace: name, side: 'ETSY', key: 'E201' },
      { workspace: name, side: 'ETSY', key: 'E202' }
    ] });
    await assert.rejects(restoreListing(name, 'SHOPIFY', 'S101', 'E202'), /match changed/);
    assert.equal(await independent.shuttleIgnoredListing.count({ where: { workspace: name } }), 3);
    assert.equal((await restoreListing(name, 'SHOPIFY', 'S101', 'E201')).count, 2);
    assert.equal((await restoreListing(name, 'SHOPIFY', 'S101', 'E201')).count, 0);
    assert.equal((await independent.shuttleIgnoredListing.findFirstOrThrow({ where: { workspace: name } })).key, 'E202');
    assert.equal((await workspaceView(name)).rows.find(row => row.item.key === 'S101')?.target?.key, 'E201');
    await restoreListing(name, 'ETSY', 'E202');
    await assert.rejects(createPreview(name, 'S104', 'SHOPIFY_TO_ETSY', ['title']), /unique match/);
    await confirmPair(name, 'S104', 'E204');
    await assert.rejects(confirmPair(name, 'S105', 'E204'), /already matches/);
    await assert.rejects(createPreview(name, 'S104', 'SHOPIFY_TO_ETSY', ['variations']), /supported/);
    await assert.rejects(createPreview(name, 'S101', 'SHOPIFY_TO_ETSY', ['bogus']), /supported/);
    const draft = await createTransfer(name, 'SHOPIFY', 'S106', 1);
    const transfers = await Promise.all([applyTransfer(name, draft.id), applyTransfer(name, draft.id)]);
    assert.equal(transfers[0], transfers[1]);
    assert.equal(await independent.shuttleFixture.count({ where: { workspace: name, side: 'ETSY', key: transfers[0] } }), 1);
    let transferred = (await workspaceView(name)).rows.find(r => r.item.key === 'S106');
    assert.equal(transferred?.target?.key, transfers[0]);
    assert.equal(transferred?.target?.fields.inventory, 0);
    await unlinkPair(name, 'S106');
    transferred = (await workspaceView(name)).rows.find(r => r.item.key === 'S106');
    assert.equal(transferred?.reason, 'Manually unlinked');
    assert.equal(transferred?.target, null);
    const stale = await createPreview(name, 'S101', 'ETSY_TO_SHOPIFY', ['tags']);
    const [a,b] = await Promise.all([createPreview(name, 'S101', 'SHOPIFY_TO_ETSY', ['title','weight']), createPreview(name, 'S101', 'SHOPIFY_TO_ETSY', ['weight','title','weight'])]);
    assert.equal(a.id, b.id);
    assert.equal((await independent.shuttleFixture.findFirstOrThrow({ where: { workspace: name, key: 'E201' } })).version, 1);
    await assert.rejects(applyPreview('other-' + name, a.id), /not be found/);
    const applies = await Promise.all([applyPreview(name, a.id), applyPreview(name, a.id)]);
    assert.deepEqual(applies.map(r => r.replay).sort(), [false,true]);
    assert.equal((await applyPreview(name, a.id)).replay, true);
    await assert.rejects(applyPreview(name, stale.id), /fresh preview/);
    const view = await workspaceView(name), row = view.rows.find(r => r.item.key === 'S101')!;
    assert.equal(row.target!.version, 2);
    assert.deepEqual(row.target!.fields.tags, target.fields.tags);
    assert.ok(differences(row.target!, row.item).every(c => !['title','weight'].includes(c.key)));
    assert.equal(view.notices.length, 1);
    await readNotice(name, a.id);
    await independent.$disconnect();
    const persisted = await independent.shuttlePreview.findUniqueOrThrow({ where: { id: a.id } });
    assert.ok(persisted.appliedAt && persisted.readAt);
    const confirmed = await independent.shuttleMatch.findFirstOrThrow({ where: { workspace: name, shopifyKey: 'S104' } });
    assert.equal(confirmed.etsyKey, 'E204');
    const pairRevision = quickEditVersion([row.item, row.target!]);
    const edits = new FormData();
    edits.set('SHOPIFY:status', 'draft');
    edits.set('SHOPIFY:title', '  ');
    edits.set('ETSY:title', 'Updated Etsy title');
    edits.set('SHOPIFY:quantity:total', '6');
    edits.set('ETSY:status', 'inactive');
    edits.set('ETSY:quantity:total', '0');
    await assert.rejects(saveQuickEdit(name, 'S101', pairRevision, edits), /title/i);
    assert.notEqual((await workspaceView(name)).etsy.find(item => item.key === 'E201')?.fields.title, 'Updated Etsy title');
    edits.set('SHOPIFY:title', 'Updated Shopify title');
    edits.set('ETSY:title', 'x'.repeat(141));
    await assert.rejects(saveQuickEdit(name, 'S101', pairRevision, edits), /title/i);
    edits.set('ETSY:title', 'Updated Etsy title');
    edits.set('ETSY:quantity:total', '-1');
    await assert.rejects(saveQuickEdit(name, 'S101', pairRevision, edits), /whole quantity/);
    assert.equal((await workspaceView(name)).shopify.find(item => item.key === 'S101')?.fields.inventory, 4);
    edits.set('ETSY:quantity:total', '0');
    await saveQuickEdit(name, 'S101', pairRevision, edits);
    await assert.rejects(saveQuickEdit(name, 'S101', pairRevision, edits), /changed/);
    const saved = await workspaceView(name);
    assert.equal(saved.shopify.find(item => item.key === 'S101')?.state, 'draft');
    assert.equal(saved.shopify.find(item => item.key === 'S101')?.fields.title, 'Updated Shopify title');
    assert.equal(saved.shopify.find(item => item.key === 'S101')?.fields.inventory, 6);
    assert.equal(saved.etsy.find(item => item.key === 'E201')?.state, 'inactive');
    assert.equal(saved.etsy.find(item => item.key === 'E201')?.fields.title, 'Updated Etsy title');
    assert.equal(saved.etsy.find(item => item.key === 'E201')?.fields.inventory, 0);
    const multi = saved.rows.find(row => row.item.key === 'S104')!;
    const variant = new FormData();
    variant.set('SHOPIFY:quantity:S104-0', '7');
    await saveQuickEdit(name, 'S104', quickEditVersion([multi.item, multi.target!]), variant);
    const updatedVariants = (await workspaceView(name)).shopify.find(item => item.key === 'S104');
    assert.deepEqual(updatedVariants?.variants?.map(item => item.quantity), [7, 2]);
    assert.equal(updatedVariants?.fields.inventory, 9);
  } finally {
    await independent.$disconnect();
    await db.shuttleIgnoredListing.deleteMany({ where: { workspace: name } });
    await db.shuttleTransfer.deleteMany({ where: { workspace: name } });
    await db.shuttleUnlink.deleteMany({ where: { workspace: name } });
    await db.shuttlePreview.deleteMany({ where: { workspace: name } });
    await db.shuttleMatch.deleteMany({ where: { workspace: name } });
    await db.shuttleFixture.deleteMany({ where: { workspace: name } });
    await db.$disconnect();
  }
});

test('Etsy reads retry transient throttling and respect a depleted daily quota', async t => {
  let status = 429;
  const mocked = t.mock.method(globalThis, 'fetch', async () => {
    const response = new Response(null, { status, headers: { 'Retry-After': '0' } });
    status = 200;
    return response;
  });
  assert.equal((await etsyRead('https://example.invalid/fixture', {})).status, 200);
  assert.equal(mocked.mock.callCount(), 2);
  mocked.mock.mockImplementation(async () => new Response(null, { status: 429, headers: { 'x-remaining-today': '0' } }));
  assert.equal((await etsyRead('https://example.invalid/fixture', {})).status, 429);
  assert.equal(mocked.mock.callCount(), 3);
});
