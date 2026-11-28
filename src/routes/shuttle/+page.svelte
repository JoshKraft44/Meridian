<script lang="ts">
  import { goto } from '$app/navigation';
  import type { PageProps } from './$types';
  import { compareImages, displayValue, type Direction, type FieldKey, type Listing } from '$lib/shuttle/catalog';

  let { data, form }: PageProps = $props();
  const stores = [{ id: 'all', name: 'All listings' }, { id: 'shopify', name: 'Shopify' }, { id: 'etsy', name: 'Etsy' }];
  const names = { SHOPIFY: 'Shopify', ETSY: 'Etsy' };
  const statuses = { matched: 'Matched', review: 'Needs review', unmatched: 'Unmatched' };
  const directions: { id: Direction; label: string }[] = [{ id: 'ETSY_TO_SHOPIFY', label: 'Etsy → Shopify' }, { id: 'SHOPIFY_TO_ETSY', label: 'Shopify → Etsy' }];
  const groups: { title: string; fields: FieldKey[] }[] = [
    { title: 'Listing content', fields: ['title', 'description', 'tags', 'images'] },
    { title: 'Pricing and stock', fields: ['price', 'variations', 'inventory'] },
    { title: 'Shipping', fields: ['shippingProfile', 'weight', 'dimensions'] }
  ];
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', dateStyle: 'medium', timeStyle: 'short' });
  const time = (value: Date | string | null | undefined) => value ? format.format(new Date(value)) : 'Unavailable';
  const stock = (item: Listing) => item.fields.inventory == null ? 'Stock unknown' : item.fields.inventory + ' in stock';
  const listingState = (item: Listing) => item.state?.replaceAll('_', ' ') ?? 'Status unknown';
  const quantity = (n: number | null) => n == null ? 'Unknown' : n;
  let sourceName = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Shopify' : 'Etsy');
  let targetName = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Etsy' : 'Shopify');
  let selected = $state<FieldKey[]>([]);
  let supported = $derived(data.diff.filter(d => !d.reason).map(d => d.key));
  let images = $derived(data.source && data.target ? compareImages(data.source, data.target) : null);
  function params(extra: Record<string, string> = {}) {
    const values = { mode: data.live ? 'live' : 'fixture', store: data.view, status: data.match, state: data.state, sort: data.sort,
      q: data.query, group: data.group, stock: data.discrepancy ? '1' : '', changed: data.changed ? '1' : '',
      page: String(data.page), item: '', pane: '', profile: '', direction: data.direction, ...extra };
    return new URLSearchParams(Object.entries(values).filter(([, value]) => value));
  }
  function link(extra: Record<string, string> = {}, anchor = '') {
    return '/shuttle?' + params(extra) + (anchor ? '#' + anchor : '');
  }
  function action(name: string, extra: Record<string, string> = {}) {
    return '?/' + name + '&' + params({ item: data.selected?.id ?? '', pane: data.pane ?? '', ...extra });
  }
  function openReview(node: HTMLDialogElement) {
    selected = [];
    node.showModal();
    return { destroy: () => node.close() };
  }
  function chooseDirection(id: Direction) { return link({ item: data.selected?.id ?? '', pane: data.pane ?? 'diff', direction: id }); }
  function splitText(value: unknown) { return typeof value === 'string' ? value.trim() : ''; }
  function textDiff(before: unknown, after: unknown) {
    const a = splitText(before), b = splitText(after);
    let start = 0, end = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    return { prefix: a.slice(0, start), removed: a.slice(start, a.length - end), added: b.slice(start, b.length - end), suffix: end ? a.slice(-end) : '' };
  }
</script>

<svelte:head><title>Shuttle · Meridian</title></svelte:head>
<header class="top">
  <a class="brand" href="/"><strong>Meridian</strong><small>Antler Addiction</small></a>
  <nav aria-label="Meridian"><a href="/shuttle" aria-current="page">Shuttle</a><a href="#notifications">Notifications{#if data.sales.some(s => !s.readAt)} <b>{data.sales.filter(s => !s.readAt).length}</b>{/if}</a><a href="#connections">Connections</a></nav>
  <form method="POST" action="/api/auth/logout"><button class="quiet">Sign out</button></form>
</header>
<main>
  <div class="heading">
    <div><p class="context">Meridian / Shuttle</p><h1>Catalog matching</h1></div>
    {#if data.hosted}
      <div class="segments" aria-label="Catalog data">
        <a class:current={data.live} href={link({ mode: 'live', page: '', q: '', group: '' })}>Live catalog</a>
        <a class:current={!data.live} href={link({ mode: 'fixture', page: '', q: '', group: '' })}>Fixtures</a>
      </div>
    {:else}<span class="mode">Fixtures</span>{/if}
  </div>
  <p class="intro">{data.live ? 'Browse real storefront listings and prepare changes for review.' : 'Practice transfers and updates against isolated sample listings.'}</p>
  {#if form?.message && !data.pane}<p class="error" role="alert">{form.message}</p>{/if}
  <section class="panel catalog" aria-label="Catalog">
    <div class="catalog-header">
      <div class="segments" aria-label="Storefront">
        {#each stores as store}<a class:current={data.view === store.id} aria-current={data.view === store.id ? 'page' : undefined}
          href={link({ store: store.id, sort: data.sort === 'title' || store.id === 'all' ? data.sort : store.id, page: '', group: '' })}>{store.name}</a>{/each}
      </div>
      <span class="summary">{data.matched} matched · {data.reviewCount} need review · {data.total} entries</span>
    </div>
    <form method="GET" class="filters">
      <input type="hidden" name="mode" value={data.live ? 'live' : 'fixture'} />
      <input type="hidden" name="store" value={data.view} />
      <label class="search">Search listings<input class="input" name="q" placeholder="Title, SKU, ID or URL" value={data.query} /></label>
      <label>Match<select class="input" aria-label="Match" name="status" value={data.match}><option value="all">Any match</option><option value="matched">Matched</option><option value="unmatched">Unmatched</option><option value="review">Needs review</option></select></label>
      <label>State<select class="input" aria-label="State" name="state" value={data.state}><option value="all">Any state</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="sold-out">Sold out</option></select></label>
      <label>{data.view === 'shopify' ? 'Collection' : data.view === 'etsy' ? 'Section' : 'Collection / section'}<select class="input" name="group" value={data.group}>
        <option value="">All groups</option>{#each data.groups as group}<option value={group}>{group}</option>{/each}
      </select></label>
      <label>Sort by<select class="input" aria-label="Sort by" name="sort" value={data.sort}><option value="title">Title A–Z</option><option value="shopify">Shopify updated</option><option value="etsy">Etsy updated</option></select></label>
      <div class="flags"><label><input type="checkbox" name="stock" value="1" checked={data.discrepancy} /> Stock discrepancies</label>
        <label><input type="checkbox" name="changed" value="1" checked={data.changed} /> Has differences</label>
        <button class="btn-outline">Filter</button><a href={link({ q: '', state: '', status: '', stock: '', changed: '', group: '', page: '' })}>Clear filters</a>
      </div>
    </form>
    <div class="scroll">
      <table>
        <thead><tr><th>Listing</th><th>Shopify</th><th>Etsy</th><th>Match</th><th>Actions</th></tr></thead>
        <tbody>
          {#each data.entries as row (row.id)}
            {@const primary = (data.view === 'etsy' ? row.etsy : row.shopify) ?? row.etsy!}
            {@const photo = primary.photos?.find(p => p.url)}
            <tr>
              <td class="listing"><a href={link({ item: row.id, pane: 'details' })} class="identity">
                {#if photo?.url}<img src={photo.url} alt="" loading="lazy" width="43" height="43" />{:else}<span class="thumbnail" aria-hidden="true">{primary.fields.title[0]?.toUpperCase()}</span>{/if}
                <span><strong>{primary.fields.title}</strong><small>{primary.skus.filter(Boolean).join(', ') || primary.groups?.join(', ') || names[primary.side]}</small></span>
              </a></td>
              {#each [row.shopify, row.etsy] as item}
                <td class="store">
                  {#if item}<span class:etsy={item.side === 'ETSY'} class="platform">{item.key}</span>
                    <strong>{stock(item)} <span class="dot">·</span> <span class="state">{listingState(item)}</span></strong>
                    <small>Updated {time(item.updatedAt)}</small>
                  {:else}<small>—</small>{/if}
                </td>
              {/each}
              <td><span class="match" class:matched={row.status === 'matched'} class:review={row.status === 'review'}>{statuses[row.status]}</span>
                {#if row.shopify && row.etsy}<small>{row.shopify.variantCount || '—'} Shopify / {row.etsy.variantCount || '—'} Etsy variants</small>{/if}
              </td>
              <td><div class="row-actions">
                {#if row.shopify && row.etsy}
                  <a class="btn-outline" href={link({ item: row.id, pane: 'diff', direction: data.view === 'shopify' ? 'SHOPIFY_TO_ETSY' : 'ETSY_TO_SHOPIFY' })}>Diff</a>
                  <details><summary class="btn-outline">Update</summary><div class="menu">
                    <a href={link({ item: row.id, pane: 'update', direction: 'ETSY_TO_SHOPIFY' })}>Update in Shopify</a>
                    <a href={link({ item: row.id, pane: 'update', direction: 'SHOPIFY_TO_ETSY' })}>Update in Etsy</a>
                  </div></details>
                {:else}
                  <a class="btn-outline" href={link({ item: row.id, pane: 'create', direction: row.shopify ? 'SHOPIFY_TO_ETSY' : 'ETSY_TO_SHOPIFY' })}>Create in {row.shopify ? 'Etsy' : 'Shopify'}</a>
                {/if}
                <a class="quiet" href={link({ item: row.id, pane: 'details' })}>{row.shopify && row.etsy ? 'Details' : 'Match'}</a>
              </div></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !data.entries.length}<p class="empty">{data.total ? 'No listings match these filters.' : 'No catalog snapshot yet. Check import progress under Connections.'}</p>{/if}
    <footer class="pagination"><small>{data.filtered} results · {data.view === 'all' ? 'Both storefronts' : data.view === 'shopify' ? 'Shopify filters' : 'Etsy filters'}</small>
      {#if data.pageCount > 1}<div class="segments">{#if data.page > 1}<a href={link({ page: String(data.page - 1) })}>Previous</a>{/if}<span>{data.page} / {data.pageCount}</span>{#if data.page < data.pageCount}<a href={link({ page: String(data.page + 1) })}>Next</a>{/if}</div>{/if}
    </footer>
  </section>

  {#if data.selected && data.pane}
    {@const row = data.selected}
    <dialog class="dialog" use:openReview oncancel={(event) => { event.preventDefault(); void goto(link()); }} aria-labelledby="dialog-title">
        <header><div><p class="context">{data.pane === 'details' ? statuses[row.status] : sourceName + ' → ' + targetName}</p>
          <h2 id="dialog-title">{data.pane === 'update' ? 'Update in ' + targetName : data.pane === 'create' ? 'Create in ' + targetName : data.pane === 'diff' ? 'Listing differences' : 'Listing details'}</h2>
          <p>{data.source?.fields.title ?? row.shopify?.fields.title ?? row.etsy?.fields.title}</p></div>
          <a class="btn-outline" href={link()} aria-label="Close review">Close</a>
        </header>
        {#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
        {#if data.pane === 'details'}
          <div class="pair-details">
            {#each [row.shopify,row.etsy].filter(Boolean) as item}
              {#if item}<div><h3>{names[item.side]} · {item.key}</h3><p>{item.fields.title}</p><small>Created {time(item.createdAt)}</small><small>Updated {time(item.updatedAt)}</small>
                {#if item.importedAt}<small>Last catalog read {time(item.importedAt)}</small>{/if}
                {#if item.transferredAt}<small>Transferred {time(item.transferredAt)}</small>{/if}
                {#if item.shippingNote}<small>{item.shippingNote}</small>{/if}
                {#if item.url}<a href={item.url} target="_blank" rel="noreferrer">Open on {names[item.side]}</a>{/if}
              </div>{/if}
            {/each}
          </div>
          <p>{row.reason}{row.candidates.length ? ' · Candidates: ' + row.candidates.join(', ') : ''}</p>
          {#if data.options.length}<form method="POST" action={action('pair')} class="manual">
            {#if row.shopify}<input type="hidden" name="item" value={row.shopify.key} />{:else}<input type="hidden" name="etsy" value={row.etsy?.key} />{/if}
            <label>{row.shopify ? 'Etsy listing' : 'Shopify listing'}<select aria-label={row.shopify ? 'Etsy listing' : 'Shopify listing'} name={row.shopify ? 'etsy' : 'item'} class="input" required>
              <option value="">Choose listing</option>{#each data.options as item}<option value={item.key}>{item.key} · {item.title}</option>{/each}
            </select></label><button class="btn-primary">Confirm match</button>
          </form>{/if}
          {#if row.shopify && row.etsy}<form method="POST" action={action('unlink')}><input type="hidden" name="item" value={row.shopify.key} /><button class="btn-outline">Unlink match</button></form>{/if}
        {:else if data.pane === 'create' && data.source && data.proposedTransfer}
          <h3>New draft</h3>
          {#if data.destinationProfiles.length && !data.transfer}
            <form method="GET" class="manual">
              {#each [...params({ item: row.id, pane: 'create' })] as [key,value]}<input type="hidden" name={key} {value} />{/each}
              <label>Destination shipping profile<select name="profile" aria-label="Destination shipping profile" class="input" value={data.chosenProfile ?? ''}>
                <option value="">Use mapped profile if available</option>
                {#each data.destinationProfiles as [id, name]}<option value={id}>{name}</option>{/each}
              </select></label><button class="btn-outline">Review shipping</button>
            </form>
          {/if}
          <dl class="plan">
            <div><dt>Title</dt><dd>{data.proposedTransfer.fields.title}</dd></div><div><dt>Price</dt><dd>{displayValue(data.proposedTransfer.fields.price)}</dd></div>
            <div><dt>Starting quantity</dt><dd>0</dd></div><div><dt>Images</dt><dd>{data.proposedTransfer.fields.images.length} to add</dd></div>
            <div><dt>Description</dt><dd>{data.proposedTransfer.fields.description}</dd></div><div><dt>Tags</dt><dd>{displayValue(data.proposedTransfer.fields.tags)}</dd></div>
            <div><dt>Shipping profile</dt><dd>{displayValue(data.proposedTransfer.fields.shippingProfile)}</dd></div>
            <div><dt>Dimensions and weight</dt><dd>{displayValue(data.proposedTransfer.fields.dimensions)} · {displayValue(data.proposedTransfer.fields.weight)}</dd></div>
          </dl>
          {#each data.proposedTransfer.blockers as blocker}<p class="error">{blocker}</p>{/each}
          {#each data.proposedTransfer.review as review}<p class="muted">{review}</p>{/each}
          {#if data.live}<p class="mode">Storefront creation requires approval. Use Fixtures to execute a transfer.</p>
          {:else if data.transfer}<form method="POST" action={action('create')}>
              <input type="hidden" name="id" value={data.transfer.id} /><input type="hidden" name="side" value={data.source.side} /><input type="hidden" name="key" value={data.source.key} />
              <button class="btn-primary" disabled={!!data.proposedTransfer.blockers.length}>Create fixture draft and match</button>
            </form>
          {:else}<form method="POST" action={action('transfer')}>
            <input type="hidden" name="side" value={data.source.side} /><input type="hidden" name="key" value={data.source.key} /><input type="hidden" name="version" value={data.source.version} /><input type="hidden" name="profile" value={data.chosenProfile ?? ''} />
            <button class="btn-primary" disabled={!!data.proposedTransfer.blockers.length}>Save transfer preview</button>
          </form>{/if}
        {:else if data.source && data.target}
          <div class="segments" aria-label="Comparison direction">
            {#each directions as direction}<a class:current={data.direction === direction.id} href={chooseDirection(direction.id)} onclick={() => selected = []}>{direction.label}</a>{/each}
          </div>
          {#if data.preview}
            <section id="preview" class="field-group"><h3>Saved update preview</h3><p>{data.preview.changes.length} selected · {sourceName} → {targetName}</p>
              {#each data.preview.changes as change}<p><strong>{change.label}</strong> · {displayValue(change.before)} → {displayValue(change.after)}</p>{/each}
              {#if data.live}<p class="mode">Storefront updates require approval.</p>
              {:else if !data.preview.applied}<form method="POST" action={action('apply')}><input type="hidden" name="id" value={data.preview.id} /><button class="btn-primary">Apply to fixture</button></form>{/if}
            </section>
          {:else}
            {#key data.expected + data.direction}
              <form method="POST" action={action('preview')}>
                <input type="hidden" name="item" value={row.shopify?.key} /><input type="hidden" name="direction" value={data.direction} /><input type="hidden" name="expected" value={data.expected} />
                <div class="preview-head">
                  <span>{targetName} now → proposed destination</span>
                  {#if data.pane === 'update'}<button type="button" class="btn-outline" onclick={() => selected = [...supported]} disabled={!supported.length}>Select changed fields</button>{:else}<a class="btn-outline" href={link({ item: row.id, pane: 'update' })}>Select updates</a>{/if}
                </div>
                {#each groups as group}
                  {@const rows = data.diff.filter(d => group.fields.includes(d.key))}
                  {#if rows.length}<fieldset class="field-group"><legend>{group.title}</legend>
                    {#each rows as change}
                      <div class="change"><label>
                        {#if data.pane === 'update'}<input type="checkbox" name="fields" value={change.key} disabled={!!change.reason} bind:group={selected} />{/if}
                        <strong>{change.label}</strong></label>
                        {#if change.key === 'description'}
                          {@const parts = textDiff(change.before, change.after)}
                          <details class="description"><summary>Expand text diff</summary><pre>{parts.prefix}<del>{parts.removed}</del><ins>{parts.added}</ins>{parts.suffix}</pre></details>
                        {:else if change.key === 'images' && images}
                          <span>{images.uncertain ? 'Possible additions' : 'Add'}: {images.additions.length} · Keep destination-only: {images.destinationOnly.length}</span>
                          {#if images.additions.some(p => p.url)}<div class="image-review">
                            {#each images.additions.filter(p => p.url) as photo}<img alt={photo.alt || 'Proposed addition'} src={photo.url} width="48" height="48" />{/each}
                          </div>{/if}
                        {:else}<span>{displayValue(change.before)} <span class="arrow">→</span> {displayValue(change.after)}</span>{/if}
                        {#if change.reason}<small class="warn">{change.reason}</small>{/if}
                      </div>
                    {/each}</fieldset>{/if}
                {/each}
                {#if !data.diff.length}<p class="empty">All compared fields agree.</p>{/if}
                {#if data.variantPairs.length}
                  <details class="variant-review"><summary>Variant quantities and prices</summary><p>{targetName} now → {sourceName}</p>
                    {#each data.variantPairs as pair}<p><strong>{pair.source.name}</strong> · {pair.target ? quantity(pair.target.quantity) + ' → ' + quantity(pair.source.quantity) + ' units · ' + displayValue(pair.target.price) + ' → ' + displayValue(pair.source.price) : pair.ambiguous ? 'Conflicting match' : 'Source-only variant'}</p>{/each}
                    {#each (data.target.variants ?? []).filter(v => !data.variantPairs.some(p => p.target?.id === v.id)) as variant}<p>{variant.name} · Destination-only variant (retained)</p>{/each}
                  </details>
                {/if}
                {#if data.pane === 'update'}<button class="btn-primary" disabled={!supported.length}>Preview selected fields</button>{/if}
              </form>
            {/key}
          {/if}
        {/if}
    </dialog>
  {/if}

  <div class="lower">
    <section id="notifications" class="panel">
      <div class="section-head"><h2>Notifications</h2>
        {#if !data.live}<form method="POST" action={action('sampleSale')}><button class="btn-outline">Simulate matched sales</button></form>{/if}
      </div>
      {#if !data.sales.length && !data.notices.length}<p class="empty">No notifications yet.</p>{/if}
      {#each data.sales as sale}
        <div class="notice"><div><strong>{sale.title}</strong><small>{names[sale.side]} sale · {sale.quantity} {sale.quantity === 1 ? 'unit' : 'units'}{sale.variant ? ' · ' + sale.variant : ''} · {time(sale.occurredAt)}</small>
          <p>{sale.stock === null ? 'Available stock unknown.' : sale.stock <= 0 ? 'Source listing is at zero or below. Review the counterpart before accepting another sale.' : `Source listing still has ${sale.stock} available.`}
            {#if sale.variantStock !== null}Variant availability: {sale.variantStock}.{/if} {#if sale.bundle}Check pack contents and component stock separately.{/if}</p>
          <small>{sale.side === 'SHOPIFY' ? 'Etsy' : 'Shopify'} counterpart · {sale.targetKey} · Stock checked {time(sale.observedAt)}</small></div>
          {#if sale.readAt}<small>Read</small>{:else}<form method="POST" action={action('readSale')}><input type="hidden" name="id" value={sale.id} /><button class="btn-outline">Mark sale read</button></form>{/if}
        </div>
      {/each}
      {#each data.notices as notice}
        <div class="notice"><div><strong>Fixture updated · {notice.fields.join(', ')}</strong><small>{notice.shopify} ⇄ {notice.etsy} · {time(notice.at)}</small></div>
          {#if notice.read}<small>Read</small>{:else}<form method="POST" action={action('read')}><input type="hidden" name="id" value={notice.id} /><button class="btn-outline">Mark read</button></form>{/if}
        </div>
      {/each}
    </section>
    <section id="connections" class="panel"><h2>Connections</h2>
      {#each (['SHOPIFY', 'ETSY'] as const) as side}
        {@const run = data.imports.find(i => i.side === side)}
        {@const poll = data.polls.find(p => p.id === side)}
        <div class="notice"><div><strong>{names[side]}</strong>
          <small>{data.hosted ? run?.message ?? 'Catalog pending' : 'Live connection available on hosted development'}</small>
          {#if run?.importedAt}<small>Snapshot {time(run.importedAt)}</small>{/if}
          {#if poll?.message}<small>{poll.message}</small>{/if}</div>
          {#if data.hosted}<div class="connection-actions">
            <form method="POST" action={action('importCatalog')}><input type="hidden" name="side" value={side} /><button class="btn-outline">Refresh catalog</button></form>
            <form method="POST" action={action('pollSales')}><input type="hidden" name="side" value={side} /><button class="btn-outline">Check sales</button></form>
          </div>{/if}
        </div>
      {/each}
      {#if data.hosted}<div class="connection-actions"><a class="btn-outline" href="/api/etsy/install" data-sveltekit-reload>{data.connected ? 'Reconnect Etsy' : 'Connect Etsy'}</a>
        {#if data.connected}<form method="POST" action={action('verifyEtsy')}><button class="btn-outline">Test seller reads</button></form>{/if}</div>{/if}
      {#if form?.report || data.lastCheck}<details><summary>Latest Etsy seller check</summary><ul>{#each form?.report ?? data.lastCheck?.report ?? [] as line}<li>{line}</li>{/each}</ul></details>{/if}
    </section>
  </div>
</main>

<style>
  .top {display:flex; align-items:center; gap:2rem; padding:.75rem clamp(1rem,4vw,4rem); background:#19191b; border-bottom:1px solid #343338}
  .brand {display:grid; min-width:max-content; line-height:1.25} .brand strong {letter-spacing:-.035em; font-size:1.13rem}
  nav {display:flex; gap:1.1rem; align-items:center; font-size:.87rem; color:#c8c0bd} nav a[aria-current] {color:#ffbdac; font-weight:600} nav b {color:#f8b29e}
  .top form {margin-left:auto} .quiet {font-size:.82rem;color:#cbc1bd;white-space:nowrap}
  main {max-width:1690px;margin:auto;padding:2rem clamp(1rem,4vw,4rem) 4rem}
  .heading,.catalog-header,.pagination,.section-head,.notice,.preview-head {display:flex;align-items:center;justify-content:space-between;gap:.8rem}
  .context,small,.muted {color:#b9b0aa} .context {font-size:.75rem;margin-bottom:.4rem}
  h1 {font-size:clamp(1.8rem,4vw,2.9rem);font-weight:630;letter-spacing:-.05em;line-height:1.09} h2 {font-size:1.4rem;letter-spacing:-.03em;font-weight:650}
  h3,legend {font-weight:630} .intro {margin:.6rem 0 1.35rem;color:#cbc0b9;font-size:.91rem}
  .panel,.dialog {background:#1c1c1f;border:1px solid #3b393d;border-radius:12px;min-width:0}
  .catalog-header,.pagination,.filters {padding:.85rem 1.1rem} .summary,.pagination small {color:#bcb3ad;font-size:.78rem}
  .segments {display:inline-flex;align-items:center;gap:.24rem;padding:.18rem;background:#252426;border:1px solid #413c40;border-radius:7px;font-size:.82rem}
  .segments a,.segments span {padding:.33rem .62rem;white-space:nowrap;border-radius:5px} .segments .current {background:#533a36;color:#ffdbcf;font-weight:600}
  .filters {border-top:1px solid #363438;display:grid;grid-template-columns:minmax(190px,1.6fr) repeat(4,minmax(115px,1fr));gap:.65rem}
  label {font-size:.78rem;color:#cfc5c0} label .input {margin-top:.22rem} .flags {grid-column:1/-1;display:flex;align-items:center;gap:1rem;flex-wrap:wrap}
  .flags a {font-size:.76rem;color:#e2aea0} input[type=checkbox] {accent-color:#c65743} .flags label input {margin-right:.25rem}
  .scroll {overflow:auto;min-height:100px} table {width:100%;border-collapse:collapse;min-width:875px} th,td {text-align:left;padding:.72rem .75rem;border-top:1px solid #353439}
  th {font-size:.74rem;background:#252427;color:#c7bcb6;font-weight:600} tr:hover td {background:#232225} td {font-size:.84rem} th:first-child,td:first-child {padding-left:1.1rem}
  .listing {width:38%;min-width:225px} .identity {display:flex;align-items:center;gap:.7rem;color:#f0eae6}
  .identity span:last-child {min-width:0} .identity strong {display:block;line-height:1.3;max-height:2.62em;overflow:hidden}
  img,.thumbnail {width:43px;height:43px;border-radius:7px;flex:none;object-fit:cover}
  .thumbnail {display:grid;place-items:center;background:#302a29;color:#bfa093;font-size:1.05rem}
  small {font-size:.74rem} td small,.pair-details small,.notice small {display:block;margin-top:.22rem;line-height:1.3}
  .platform {font-family:ui-monospace,monospace;color:#a4d3b6;background:#25342e;padding:.14rem .32rem;border-radius:4px;font-size:.72rem;display:inline-block}
  .platform.etsy {color:#f4b396;background:#423127} .store strong {display:block;margin-top:.22rem;font-size:.76rem;white-space:nowrap}
  .state {text-transform:capitalize;font-weight:400;color:#c8bdb9} .dot,.arrow {color:#c89385}
  .match,.mode {border:1px solid #574d4a;color:#dfc9bb;background:#2e2928;border-radius:5px;padding:.2rem .43rem;font-size:.73rem;white-space:nowrap}
  .match.matched {border-color:#3d6150;color:#add8c0;background:#29372f} .match.review {border-color:#745334;color:#f5c688;background:#382c25}
  .row-actions,.connection-actions {display:flex;align-items:center;gap:.46rem;flex-wrap:wrap}
  .row-actions details .menu {padding:.35rem .15rem;display:grid;gap:.35rem} .menu a {color:#f2c7b9;font-size:.77rem}
  .btn-outline,.btn-primary {white-space:nowrap} .row-actions .btn-outline {padding:.31rem .53rem;font-size:.78rem}
  .empty {padding:1.05rem;color:#bdb1aa;font-size:.88rem}
  .dialog::backdrop {background:#0b0a0bcf}
  .dialog {max-height:92vh;overflow:auto;width:min(calc(100% - 2rem),850px);padding:1.3rem;color:inherit;margin:auto;box-shadow:0 18px 80px #0008}
  .dialog header {display:flex;justify-content:space-between;align-items:start;gap:1rem;margin-bottom:1rem}
  .dialog header p:last-child,.dialog>p,.dialog>form,.dialog>.mode {margin-top:.6rem} .dialog>.mode {display:block;white-space:normal}
  .pair-details,.plan {display:grid;grid-template-columns:1fr 1fr;gap:.65rem} .pair-details>div,.plan>div {padding:.7rem;border:1px solid #443a3a;border-radius:6px;overflow-wrap:anywhere}
  .pair-details a {color:#e8afa0;font-size:.8rem} dt {color:#bcb1aa;font-size:.8rem} dd {margin:.25rem 0 0}
  .manual {display:flex;align-items:end;gap:.65rem} .manual label {flex:1}
  .preview-head {padding:.85rem 0;color:#bdb1aa;font-size:.84rem}
  .field-group,.variant-review {background:#242325;border:1px solid #443c3f;border-radius:8px;padding:.65rem .88rem;margin:0 0 .88rem;min-width:0}
  .field-group legend {padding:0 .3rem} .field-group p,.variant-review p {font-size:.86rem;margin:.4rem 0}
  .change {display:grid;grid-template-columns:minmax(102px,.7fr) 1.6fr;gap:.5rem;padding:.48rem 0;overflow-wrap:anywhere;font-size:.85rem}
  .change+.change {border-top:1px solid #40383b} .change label input {margin-right:.35rem} .warn {color:#e8bf8f;grid-column:1/-1}
  .description pre {white-space:pre-wrap;font-size:.78rem;margin:.4rem 0;color:#ccc0b9} ins {background:#294836;text-decoration:none;color:#cbe9d5} del {background:#542e29;color:#ffc0b3}
  .image-review {grid-column:2;display:flex;gap:.32rem;flex-wrap:wrap} summary {cursor:pointer}
  .lower {display:grid;grid-template-columns:1.2fr 1fr;gap:1rem;margin-top:1.15rem;align-items:start}.lower>.panel {padding:1rem}
  .notice {margin-top:.7rem;padding-top:.75rem;border-top:1px solid #3b3639} .notice p {font-size:.82rem;color:#d5c6bd;margin:.32rem 0}
  .connection-actions {justify-content:flex-end}.lower details {margin-top:.75rem;font-size:.82rem;color:#d2c0b7}.lower li {margin:.18rem 0}
  .error {border:1px solid #7c473c;background:#3e2927;color:#ffd0c6;border-radius:7px;padding:.65rem;margin:.65rem 0;font-size:.84rem}
  @media(max-width:930px){.filters {grid-template-columns:repeat(4,minmax(0,1fr))}.search {grid-column:1/-1}.lower {grid-template-columns:1fr}}
  @media(max-width:600px){.top {gap:.6rem;flex-wrap:wrap}.top nav {order:3;flex-basis:100%;font-size:.77rem}.filters {grid-template-columns:repeat(2,minmax(0,1fr))}.heading {align-items:start}.heading .segments {flex-wrap:wrap}.catalog-header {flex-wrap:wrap}.notice {align-items:start}.dialog {padding:.75rem}.preview-head {flex-wrap:wrap}}
</style>
