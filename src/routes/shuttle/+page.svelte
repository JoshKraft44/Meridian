<script lang="ts">
  import { goto } from '$app/navigation';
  import QuickEdit from '$lib/components/shuttle/QuickEdit.svelte';
  import StoreBadge from '$lib/components/shuttle/StoreBadge.svelte';
  import RowMenu from '$lib/components/shuttle/RowMenu.svelte';
  import DescriptionDiff from '$lib/components/shuttle/DescriptionDiff.svelte';
  import type { PageProps } from './$types';
  import { adminListingUrl, compareImages, displayValue, type Direction, type FieldKey, type Listing } from '$lib/shuttle/catalog';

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
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', dateStyle: 'medium' });
  const time = (value: Date | string | null | undefined) => value ? format.format(new Date(value)) : 'Unavailable';
  type ListingRef = Pick<Listing, 'side' | 'key' | 'url'>;
  const stock = (inventory: number | null) => inventory == null ? 'Stock unknown' : inventory + ' in stock';
  const quantity = (n: number | null) => n == null ? 'Unknown' : n;
  const listingUrl = (item: ListingRef | null) => item ? (data.live ? adminListingUrl(item, data.shopifyAdminStore) : item.url) : null;
  let sourceName = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Shopify' : 'Etsy');
  let targetName = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Etsy' : 'Shopify');
  let selected = $state<FieldKey[]>([]);
  let supported = $derived(data.diff.filter(d => !d.reason).map(d => d.key));
  let images = $derived(data.source && data.target ? compareImages(data.source, data.target) : null);
  function params(extra: Record<string, string> = {}) {
    const values = { mode: data.live ? 'live' : 'fixture', store: data.view, status: data.match, state: data.state, sort: data.sort,
      q: data.query, group: data.group, stock: data.discrepancy ? '1' : '', changed: data.changed ? '1' : '',
      page: String(data.page), pageSize: String(data.pageSize), item: '', pane: '', profile: '', direction: data.direction, ...extra };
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
  function openQuickEdit(node: HTMLDialogElement) {
    const dialog = openReview(node);
    let outsidePress = false;
    function isOutside(event: MouseEvent) {
      if (event.target !== node) return false;
      const bounds = node.getBoundingClientRect();
      return event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom;
    }
    function pointerDown(event: PointerEvent) { outsidePress = isOutside(event); }
    function closeOutside(event: MouseEvent) {
      if (outsidePress && isOutside(event)) void goto(link(), { noScroll: true });
    }
    node.addEventListener('pointerdown', pointerDown);
    node.addEventListener('click', closeOutside);
    return { destroy() {
      node.removeEventListener('pointerdown', pointerDown);
      node.removeEventListener('click', closeOutside);
      dialog.destroy();
    } };
  }
  function closeMenu(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
    event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
  }
  function chooseDirection(id: Direction) { return link({ item: data.selected?.id ?? '', pane: data.pane ?? 'diff', direction: id }); }
</script>

<svelte:head><title>Shuttle · Meridian</title></svelte:head>
{#snippet listingKeys(shopify: ListingRef | null, etsy: ListingRef | null)}
  {@const item = shopify ?? etsy!}
  <input type="hidden" name="side" value={item.side} /><input type="hidden" name="key" value={item.key} />
  {#if shopify && etsy}<input type="hidden" name="pairedEtsy" value={etsy.key} />{/if}
{/snippet}

{#snippet pageLinks()}
  {#if data.pageCount > 1}
    <div class="segments">
      {#if data.page > 1}<a href={link({ page: String(data.page - 1) })}>Previous</a>{/if}
      <span>{data.page} / {data.pageCount}</span>
      {#if data.page < data.pageCount}<a href={link({ page: String(data.page + 1) })}>Next</a>{/if}
    </div>
  {/if}
{/snippet}

<div class="shuttle">
<header class="top">
  <a class="brand" href="/"><strong>Meridian</strong><small>Antler Addiction</small></a>
  <nav aria-label="Meridian"><a href="/shuttle" aria-current="page">Shuttle</a><a href="#notifications">Notifications{#if data.sales.some(s => !s.readAt)} <b>{data.sales.filter(s => !s.readAt).length}</b>{/if}</a><a href="#connections">Connections</a></nav>
  <form method="POST" action="/api/auth/logout"><button class="quiet">Sign out</button></form>
</header>
<main>
  <div class="heading">
    <h1>Catalog matching</h1>
    {#if data.hosted}
      <div class="segments" aria-label="Catalog data">
        <a class:current={data.live} href={link({ mode: 'live', page: '', q: '', group: '' })}>Live catalog</a>
        <a class:current={!data.live} href={link({ mode: 'fixture', page: '', q: '', group: '' })}>Fixtures</a>
      </div>
    {:else}<span class="mode">Fixtures</span>{/if}
  </div>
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
      <label>Match<select class="input" aria-label="Match" name="status" value={data.match}><option value="all">Any match</option><option value="matched">Matched</option><option value="unmatched">Unmatched</option><option value="review">Needs review</option><option value="ignored">Ignored</option></select></label>
      <label>State<select class="input" aria-label="State" name="state" value={data.state}><option value="all">Any state</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="sold-out">Sold out</option></select></label>
      <label>{data.view === 'shopify' ? 'Collection' : data.view === 'etsy' ? 'Section' : 'Collection / section'}<select class="input" name="group" value={data.group}>
        <option value="">All groups</option>{#each data.groups as group}<option value={group}>{group}</option>{/each}
      </select></label>
      <label>Sort by<select class="input" aria-label="Sort by" name="sort" value={data.sort}><option value="title">Title A–Z</option><option value="shopify">Shopify updated</option><option value="etsy">Etsy updated</option></select></label>
      <div class="flags"><label><input type="checkbox" name="stock" value="1" checked={data.discrepancy} /> Stock discrepancies</label>
        <label><input type="checkbox" name="changed" value="1" checked={data.changed} /> Has differences</label>
        <div class="filter-actions">
          <button class="btn-outline">Filter</button><a href={link({ q: '', state: '', status: '', stock: '', changed: '', group: '', page: '' })}>Clear filters</a>
        </div>
        <div class="page-controls">
          <small>{data.filtered} {data.filtered === 1 ? 'result' : 'results'}</small>
          <label>Rows per page
            <select class="input" name="pageSize" value={data.pageSize} onchange={event => event.currentTarget.form?.requestSubmit()}>
              {#each data.pageSizes as size}<option value={size}>{size}</option>{/each}
            </select>
          </label>
          {@render pageLinks()}
        </div>
      </div>
    </form>
    <div class="scroll">
      <table>
        <thead><tr><th>Listing</th><th class="store-heading"><span class="shopify-mark"></span>Shopify</th><th class="store-heading"><span class="etsy-mark"></span>Etsy</th><th>Match</th><th>Actions</th></tr></thead>
        <tbody>
          {#each data.entries as row (row.id)}
            {@const primary = (data.view === 'etsy' ? row.etsy : row.shopify) ?? row.etsy!}
            <tr>
              <td class="listing"><a href={link({ item: row.id, pane: 'details' })} class="identity">
                {#if primary.thumbnail}<img src={primary.thumbnail} alt="" loading="lazy" width="46" height="46" />{:else}<span class="thumbnail" aria-hidden="true">{primary.title[0]?.toUpperCase()}</span>{/if}
                <span><strong title={primary.title}>{primary.title}</strong><small>{primary.subtitle || names[primary.side]}</small></span>
              </a></td>
              {#each [row.shopify, row.etsy] as item}
                <td class="store">
                  {#if item}
                    <strong>{stock(item.inventory)} <span class="dot">·</span> <span class="state">{item.state?.replaceAll('_', ' ') ?? 'Status unknown'}</span></strong>
                    <span class="platform">{item.key}</span>
                    <small title={item.updatedAt ? 'Updated ' + time(item.updatedAt) + ' MT' : undefined}>
                      {#if item.updatedAt}<time datetime={item.updatedAt} aria-label={'Updated ' + time(item.updatedAt)}>{date.format(new Date(item.updatedAt))}</time>{:else}Update date unavailable{/if}
                    </small>
                  {:else}<small>—</small>{/if}
                </td>
              {/each}
              <td><span class="match" class:matched={row.status === 'matched' && !row.ignored} class:review={row.status === 'review' && !row.ignored}>{row.ignored ? 'Ignored' : statuses[row.status]}</span>
                <div class="badges">
                  {#if row.etsy}<StoreBadge side="ETSY" />{/if}
                  {#if row.etsy && row.shopify}<span aria-hidden="true">+</span>{/if}
                  {#if row.shopify}<StoreBadge side="SHOPIFY" />{/if}
                </div>
                {#if row.shopify && row.etsy}<small title={row.shopify.variantCount + ' Shopify / ' + row.etsy.variantCount + ' Etsy variants'}>{row.shopify.variantCount || '—'} / {row.etsy.variantCount || '—'} variants</small>{/if}
              </td>
              <td><div class="row-actions">
                <a class="btn-outline" href={link({ item: row.id, pane: 'quick-edit' })} data-sveltekit-noscroll>Quick Edit</a>
                {#if row.shopify && row.etsy && !row.ignored}
                  <a class="btn-outline" href={link({ item: row.id, pane: 'diff', direction: data.view === 'shopify' ? 'SHOPIFY_TO_ETSY' : 'ETSY_TO_SHOPIFY' })}>Diff</a>
                  <RowMenu id={'update-' + row.id} label="Update">
                    <a href={link({ item: row.id, pane: 'update', direction: 'ETSY_TO_SHOPIFY' })} onclick={closeMenu}>Update in Shopify</a>
                    <a href={link({ item: row.id, pane: 'update', direction: 'SHOPIFY_TO_ETSY' })} onclick={closeMenu}>Update in Etsy</a>
                  </RowMenu>
                {:else if !row.ignored}
                  <a class="btn-outline" href={link({ item: row.id, pane: 'create', direction: row.shopify ? 'SHOPIFY_TO_ETSY' : 'ETSY_TO_SHOPIFY' })}>Create in {row.shopify ? 'Etsy' : 'Shopify'}</a>
                {/if}
                {#if listingUrl(row.shopify) || listingUrl(row.etsy)}
                  <RowMenu id={'view-' + row.id} label="View">
                    {#if listingUrl(row.shopify)}<a href={listingUrl(row.shopify) ?? undefined} target="_blank" rel="noopener noreferrer">{data.live ? 'Edit' : 'View'} on Shopify</a>{/if}
                    {#if listingUrl(row.etsy)}<a href={listingUrl(row.etsy) ?? undefined} target="_blank" rel="noopener noreferrer">{data.live ? 'Edit' : 'View'} on Etsy</a>{/if}
                  </RowMenu>
                {/if}
                {#if row.canIgnore || row.ignored}
                  <form method="POST" action={action(row.ignored ? 'restore' : 'ignore')}>
                    {@render listingKeys(row.shopify, row.etsy)}
                    <button class="quiet" title={row.ignored ? 'Return to the catalog' : 'Hide a sold-out listing that was never copied'}>{row.status === 'matched' ? 'Restore pair' : row.ignored ? 'Restore' : 'Ignore'}</button>
                  </form>
                {:else if row.status !== 'matched'}
                  <a class="quiet" href={link({ item: row.id, pane: 'details' })}>Match</a>
                {/if}
              </div></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !data.entries.length}<p class="empty">{data.total ? 'No listings match these filters.' : 'No catalog snapshot yet. Check import progress under Connections.'}</p>{/if}
    <footer class="pagination"><small>{data.filtered} results · {data.view === 'all' ? 'Both storefronts' : data.view === 'shopify' ? 'Shopify filters' : 'Etsy filters'}</small>
      {@render pageLinks()}
    </footer>
  </section>

  {#if data.selected && data.pane === 'quick-edit' && data.quickListings.length}
    <dialog class="dialog quick-dialog" use:openQuickEdit oncancel={(event) => { event.preventDefault(); void goto(link(), { noScroll: true }); }} aria-labelledby="quick-edit-title">
      <header>
        <div><h2 id="quick-edit-title">Quick Edit</h2><p>{(data.selected.shopify ?? data.selected.etsy)?.fields.title}</p></div>
        <a class="btn-outline dismiss" href={link()} aria-label="Close quick edit" data-sveltekit-noscroll><span aria-hidden="true"></span></a>
      </header>
      {#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
      {#key data.quickRevision + data.quickSaved}
        <QuickEdit action={action('quickEdit')} item={data.selected.id} revision={data.quickRevision} listings={data.quickListings}
          draft={data.quickDraft} stale={data.quickDraftStale} live={data.live} saved={data.quickSaved} />
      {/key}
    </dialog>
  {:else if data.selected && data.pane}
    {@const row = data.selected}
    <dialog class="dialog" use:openReview oncancel={(event) => { event.preventDefault(); void goto(link()); }} aria-labelledby="dialog-title">
        <header><div><p class="context">{data.pane === 'details' ? row.ignored ? 'Ignored' : statuses[row.status] : sourceName + ' → ' + targetName}</p>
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
                {#if listingUrl(item)}<a href={listingUrl(item) ?? undefined} target="_blank" rel="noreferrer">{data.live ? 'Edit' : 'Open'} on {names[item.side]}</a>{/if}
              </div>{/if}
            {/each}
          </div>
          <p>{row.reason}{row.candidates.length ? ' · Candidates: ' + row.candidates.join(', ') : ''}</p>
          {#if row.status !== 'matched' || row.ignored}
            <form method="POST" action={action(row.ignored ? 'restore' : 'ignore')} class="ignore">
              {@render listingKeys(row.shopify, row.etsy)}
              {#if !row.canIgnore && !row.ignored}
                <label><input type="checkbox" name="confirmedSold" required /> This item sold and was never listed on the other storefront.</label>
              {/if}
              <button class="btn-outline">{row.status === 'matched' ? 'Restore pair' : row.ignored ? 'Restore listing' : 'Ignore listing'}</button>
              {#if row.canIgnore && !row.ignored}<small>Hide this sold-out listing if it was never listed on the other storefront.</small>{/if}
            </form>
          {/if}
          {#if !row.ignored && data.options.length}<form method="POST" action={action('pair')} class="manual">
            {#if row.shopify}<input type="hidden" name="item" value={row.shopify.key} />{:else}<input type="hidden" name="etsy" value={row.etsy?.key} />{/if}
            <label>{row.shopify ? 'Etsy listing' : 'Shopify listing'}<select aria-label={row.shopify ? 'Etsy listing' : 'Shopify listing'} name={row.shopify ? 'etsy' : 'item'} class="input" required>
              <option value="">Choose listing</option>{#each data.options as item}<option value={item.key}>{item.key} · {item.title}</option>{/each}
            </select></label><button class="btn-primary">Confirm match</button>
          </form>{/if}
          {#if row.shopify && row.etsy && !row.ignored}<form method="POST" action={action('unlink')}><input type="hidden" name="item" value={row.shopify.key} /><button class="btn-outline">Unlink match</button></form>{/if}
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
              {#each data.preview.changes as change}
                {#if change.key === 'description'}
                  <p><strong>{change.label}</strong></p>
                  <DescriptionDiff before={String(change.before ?? '')} after={String(change.after ?? '')} beforeSide={data.target.side} afterSide={data.target.side} />
                {:else}<p><strong>{change.label}</strong> · {displayValue(change.before)} → {displayValue(change.after)}</p>{/if}
              {/each}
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
                          <div class="description">
                            <DescriptionDiff before={String(change.before ?? '')} after={String(change.after ?? '')} beforeSide={data.target.side} afterSide={change.reason ? data.source.side : data.target.side} />
                          </div>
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
                {#if data.pane === 'update'}<footer class="review-footer">
                  <span aria-live="polite">{selected.length} selected</span>
                  <button class="btn-primary" disabled={!supported.length}>Preview selected fields</button>
                </footer>{/if}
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
</div>

<style>
  .shuttle {
    --canvas: #17181a;
    --surface: #202124;
    --surface-raised: #27282c;
    --line: #383a40;
    --text: #f0f1f3;
    --secondary: #c4c7ce;
    --muted: #a7abb5;
    --focus: #c4d4fa;
    background: var(--canvas);
    color: var(--text);
    color-scheme: dark;
    zoom: .9;
    min-height: calc(100vh / .9);
    font-size: .9375rem;
    line-height: 1.5;
  }
  .shuttle :global(:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
  .top {
    display: flex;
    align-items: center;
    gap: clamp(1rem, 3vw, 2.5rem);
    padding: .8rem clamp(1.2rem, 3.75vw, 3.5rem);
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .brand { display: grid; line-height: 1.35; white-space: nowrap; }
  .brand strong { font-size: 1.12rem; font-weight: 700; }
  .brand small { font-size: .75rem; }
  nav { display: flex; align-items: center; gap: 1.45rem; color: var(--secondary); font-size: .875rem; }
  nav a[aria-current] { color: var(--text); font-weight: 700; }
  nav b { color: #edbaab; margin-left: .2rem; }
  .top form { margin-left: auto; }
  .quiet { color: var(--secondary); font-size: .875rem; white-space: nowrap; padding: .38rem .18rem; }
  .quiet:hover, .identity:hover strong, .flags a:hover, .pair-details a:hover { text-decoration: underline; text-underline-offset: 3px; }

  main { max-width: 1720px; margin: auto; padding: 1.75rem clamp(1.2rem, 3.75vw, 3.5rem) 4rem; }
  .heading, .catalog-header, .pagination, .section-head, .notice, .preview-head, .review-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: .9rem;
  }
  .heading { margin-bottom: 1.4rem; }
  h1 { font-size: clamp(1.65rem, 3vw, 2.2rem); font-weight: 650; line-height: 1.15; letter-spacing: -.03em; }
  h2 { font-size: 1.4rem; font-weight: 650; line-height: 1.25; letter-spacing: -.02em; }
  h3, legend { font-weight: 650; }
  small, .muted, .context, .summary { color: var(--muted); }
  small { font-size: .8125rem; }
  .summary { font-size: .825rem; font-variant-numeric: tabular-nums; }

  .panel, .dialog { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; min-width: 0; }
  .catalog-header { padding: 0 1.1rem; border-bottom: 1px solid var(--line); }
  .pagination { padding: .7rem 1.1rem; border-top: 1px solid var(--line); flex-wrap: wrap; }
  .filter-actions, .page-controls { display: flex; align-items: center; gap: .5rem 1rem; }
  .page-controls { margin-left: auto; flex-wrap: wrap; }
  .page-controls select { width: auto; margin-top: 0; }
  .segments { display: inline-flex; align-items: center; gap: .18rem; font-size: .875rem; color: var(--secondary); }
  .segments a, .segments span { padding: .38rem .65rem; border-radius: 5px; white-space: nowrap; }
  .segments a:hover { background: var(--surface-raised); color: var(--text); }
  .segments .current { background: var(--surface-raised); color: var(--text); font-weight: 650; }
  .catalog-header .segments { gap: 1.1rem; }
  .catalog-header .segments a {
    padding: .75rem 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
  }
  .catalog-header .segments .current { background: none; border-bottom-color: #d5a193; }
  .catalog-header .segments a:hover { background: none; }

  .filters {
    display: grid;
    grid-template-columns: minmax(190px, 1.65fr) repeat(4, minmax(115px, 1fr));
    gap: .65rem;
    padding: .85rem 1.1rem;
  }
  label { display: block; font-size: .825rem; color: var(--secondary); }
  .input, .shuttle :global(.btn-outline) {
    min-height: 2.15rem;
    border-color: #4b4d55;
    color: var(--text);
    border-radius: 6px;
    font-size: .875rem;
    line-height: 1.35;
  }
  .input { margin-top: .25rem; background: var(--canvas); padding: .45rem .65rem; }
  .input::placeholder { color: var(--muted); }
  .shuttle :global(.btn-outline) { padding: .35rem .65rem; white-space: nowrap; }
  .shuttle :global(.btn-outline:hover:not(:disabled)) { background: #32343a; border-color: #686b75; }
  .shuttle :global(.btn-primary) { white-space: nowrap; }
  input[type=checkbox] { accent-color: #b96c59; }
  .flags { display: flex; align-items: center; flex-wrap: wrap; grid-column: 1 / -1; gap: .55rem 1rem; }
  .flags label, .change label { display: flex; align-items: center; gap: .45rem; }
  .flags a { font-size: .825rem; color: var(--secondary); }

  .scroll { overflow: auto; min-height: 100px; }
  table { min-width: 990px; width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { padding: .78rem .85rem; text-align: left; border-top: 1px solid var(--line); }
  th { padding-block: .6rem; font-size: .8rem; background: var(--surface-raised); color: var(--secondary); font-weight: 650; }
  th:first-child, td:first-child { padding-left: 1.1rem; }
  th:last-child, td:last-child { padding-right: 1.1rem; }
  tbody tr:nth-child(even) { background: #222326; }
  tbody tr:hover { background: #292a2e; }
  .listing { width: 33%; min-width: 230px; }
  .identity { display: flex; align-items: center; gap: .75rem; }
  .identity span:last-child { min-width: 0; }
  .identity strong {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    font-size: .94rem;
    line-height: 1.35;
    font-weight: 650;
  }
  .identity small { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  img, .thumbnail { flex: none; object-fit: cover; width: 46px; height: 46px; border-radius: 6px; }
  .thumbnail { display: grid; place-items: center; background: #303237; color: var(--secondary); }
  .store-heading span {
    width: 7px;
    height: 7px;
    display: inline-block;
    border-radius: 50%;
    margin: 0 .4rem .08rem 0;
  }
  .shopify-mark { background: #9bcca9; }
  .etsy-mark { background: #e0a189; }
  .store { min-width: 154px; }
  .store strong { display: block; font-size: .86rem; white-space: nowrap; font-weight: 650; }
  .state { text-transform: capitalize; font-weight: 400; color: var(--secondary); }
  .dot { color: var(--muted); }
  .platform { color: var(--secondary); font-size: .8125rem; }
  td small, .pair-details small, .notice small { display: block; line-height: 1.4; margin-top: .18rem; }
  .match { color: var(--secondary); font-size: .86rem; font-weight: 650; white-space: nowrap; }
  .match.matched { color: #a9d7b9; }
  .match.review { color: #eec58e; }
  .badges { display: flex; align-items: center; gap: .38rem; margin-top: .25rem; color: var(--muted); font-size: .8rem; }
  .row-actions, .connection-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .45rem; }
  .row-actions { min-width: 18rem; }
  .mode { display: inline-block; font-size: .825rem; border: 1px solid var(--line); color: var(--secondary); border-radius: 6px; padding: .24rem .55rem; }
  .empty { margin: 0; padding: 1rem; color: var(--muted); }

  .dialog::backdrop { background: #111215bf; }
  .dialog {
    max-height: 92dvh;
    width: min(calc(100% - 2rem), 820px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 1.35rem;
    color: var(--text);
    margin: auto;
    box-shadow: 0 10px 50px #0007;
  }
  .quick-dialog { width: min(calc(100% - 2rem), 630px); }
  .dismiss { min-width: 2.15rem; display: grid; place-items: center; flex: none; }
  .dismiss span { position: relative; width: .9rem; height: .9rem; }
  .dismiss span::before, .dismiss span::after { content: ''; position: absolute; top: .4rem; left: 0; width: .9rem; height: 1.5px; background: currentColor; transform: rotate(45deg); }
  .dismiss span::after { transform: rotate(-45deg); }
  .dialog header { display: flex; align-items: start; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
  .context { font-size: .8125rem; margin-bottom: .3rem; }
  .dialog header p:last-child { color: var(--secondary); margin-top: .45rem; }
  .dialog > p, .dialog > form, .dialog > .mode { margin-top: .75rem; }
  .dialog .segments { padding: .18rem; background: var(--canvas); border-radius: 7px; }
  .dialog .segments .current { background: #3b3d44; }
  .pair-details, .plan { display: grid; grid-template-columns: 1fr 1fr; gap: .65rem; }
  .pair-details > div, .plan > div { border: 1px solid var(--line); padding: .7rem; border-radius: 6px; overflow-wrap: anywhere; }
  .pair-details a, dt { color: var(--secondary); font-size: .825rem; }
  dd { margin: .25rem 0 0; }
  .manual, .ignore { display: flex; align-items: center; gap: .7rem; }
  .manual { align-items: end; }
  .manual label { flex: 1; }
  .ignore { flex-wrap: wrap; }
  .preview-head { padding-block: .85rem; color: var(--secondary); font-size: .875rem; }
  .field-group { min-width: 0; border-top: 1px solid var(--line); margin-bottom: 1.05rem; }
  .field-group legend { padding-right: .6rem; }
  .field-group p { margin: .42rem 0; }
  .change {
    display: grid;
    grid-template-columns: minmax(138px, .68fr) minmax(0, 1.85fr);
    align-items: start;
    column-gap: .85rem;
    row-gap: .28rem;
    padding-block: .62rem;
    overflow-wrap: anywhere;
  }
  .change + .change { border-top: 1px solid #32343a; }
  .change label { font-size: .9rem; color: var(--text); }
  .change label strong { font-weight: 600; }
  .change > span { color: var(--secondary); }
  .description { min-width: 0; }
  .arrow { color: var(--muted); }
  .warn { color: #eec58e; grid-column: 2; }
  .image-review { grid-column: 2; display: flex; flex-wrap: wrap; gap: .35rem; }
  .variant-review { border: 1px solid var(--line); padding: .65rem .85rem; border-radius: 6px; margin-bottom: 1rem; color: var(--secondary); }
  .variant-review p { margin-top: .35rem; font-size: .875rem; }
  summary { cursor: pointer; }
  .review-footer {
    position: sticky;
    bottom: -1.35rem;
    background: var(--surface);
    border-top: 1px solid var(--line);
    padding: .75rem 0;
    color: var(--secondary);
    font-size: .875rem;
  }

  .lower { display: grid; grid-template-columns: 1.15fr 1fr; align-items: start; gap: 1rem; margin-top: 1.2rem; }
  .lower > .panel { padding: 1rem; }
  .notice { border-top: 1px solid var(--line); margin-top: .75rem; padding-top: .75rem; }
  .notice p { font-size: .875rem; color: var(--secondary); margin: .35rem 0; }
  .connection-actions { justify-content: flex-end; }
  .lower details { margin-top: .75rem; color: var(--secondary); }
  .lower li { margin-block: .2rem; }
  .error { margin: .65rem 0; padding: .65rem .8rem; border: 1px solid #895552; background: #3f292b; color: #ffd8d5; border-radius: 6px; }

  @media (max-width: 930px) {
    .filters { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .search { grid-column: 1 / -1; }
    .lower { grid-template-columns: 1fr; }
  }
  @media (max-width: 600px) {
    .top { gap: .5rem; flex-wrap: wrap; }
    nav { order: 3; width: 100%; gap: 1rem; }
    .heading, .catalog-header, .notice, .preview-head { flex-wrap: wrap; align-items: start; }
    .catalog-header { gap: .05rem; padding-bottom: .55rem; }
    .page-controls { margin-left: 0; width: 100%; justify-content: space-between; }
    .filters, .pair-details, .plan { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .dialog { padding: .9rem; }
    .change { grid-template-columns: 1fr; }
    .warn, .image-review { grid-column: 1; }
    .review-footer { bottom: -.9rem; }
  }
</style>
