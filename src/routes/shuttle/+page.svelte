<script lang="ts">
  import type { PageProps } from './$types';
  import { displayValue } from '$lib/shuttle/catalog';

  let { data, form }: PageProps = $props();
  const statusLabels = { matched: 'Matched', review: 'Needs review', unmatched: 'Unmatched' };
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', dateStyle: 'medium', timeStyle: 'short' });
  const time = (iso: string) => fmt.format(new Date(iso));
  let source = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Shopify' : 'Etsy');
  let destination = $derived(data.direction === 'SHOPIFY_TO_ETSY' ? 'Etsy' : 'Shopify');
  function link(values: Record<string, string> = {}, section = '') {
    const params = new URLSearchParams({ q: data.query, status: data.status, sort: data.sort, direction: data.direction, ...values });
    return '/shuttle?' + params + (section ? '#' + section : '');
  }
  function action(name: string) {
    const params = new URLSearchParams({ q: data.query, status: data.status, sort: data.sort, direction: data.direction, item: data.selected?.item.key ?? '' });
    return '?/' + name + '&' + params;
  }
</script>

<svelte:head><title>Shuttle · Development catalog</title></svelte:head>
<header class="top">
  <a class="brand" href="/shuttle"><span aria-hidden="true" class="mark">⇄</span> Shuttle</a>
  <nav aria-label="Workspace"><a href="#catalog">Catalog</a><a href="#notifications">Notifications{#if data.notices.some(n => !n.read)} <b>{data.notices.filter(n => !n.read).length}</b>{/if}</a><a href="#connections">Connections</a></nav>
  <form method="POST" action="/api/auth/logout"><button class="quiet">Sign out</button></form>
</header>
<main>
  <div class="page-title"><div><p class="context">Development workspace</p><h1>Catalog matching</h1></div><span class="mode">Fixture data</span></div>
  <p class="intro">Compare Shopify and Etsy listings. Updates here apply only to the fixture catalog.</p>
  {#if form?.message}<p role="alert" class="error">{form.message}</p>{/if}
  <section id="catalog" aria-label="Catalog" class="catalog">
    <div class="panel list">
      <form method="GET" class="filters">
        <label>Search listings<input class="input" name="q" placeholder="Title, ID or SKU" value={data.query} /></label>
        <div class="filter-row">
          <label>Match status<select class="input" name="status" value={data.status}><option value="all">All statuses</option><option value="matched">Matched</option><option value="review">Needs review</option><option value="unmatched">Unmatched</option></select></label>
          <label>Sort by<select class="input" name="sort" value={data.sort}><option value="title">Title A–Z</option><option value="updated">Last updated</option></select></label>
        </div>
        <input type="hidden" name="direction" value={data.direction} />
        <div class="filter-foot"><small>{data.filtered.length} of {data.total} Shopify listings</small><button class="btn-outline">Filter</button></div>
      </form>
      <ul class="entries">
        {#each data.filtered as row}
          <li><a class:active={data.selected?.item.key === row.item.key} aria-current={data.selected?.item.key === row.item.key ? 'true' : undefined}
            href={link({ item: row.item.key }, 'comparison')}><strong>{row.item.fields.title}</strong><span><small>{row.item.key}</small><em class={row.status}>{statusLabels[row.status]}</em></span></a></li>
        {/each}
      </ul>
      {#if !data.filtered.length}<p class="empty">No listings match these filters. <a href="/shuttle">Clear filters</a></p>{/if}
    </div>
    <div id="comparison" class="panel compare">
      {#if data.selected}
        {@const row = data.selected}
        <div class="section-head"><div><p class="context">Shopify · {row.item.key}</p><h2>{row.item.fields.title}</h2></div><em class={row.status}>{statusLabels[row.status]}</em></div>
        <p class="evidence">{row.reason}{#if row.item.skus.length} · SKU {row.item.skus.join(', ')}{/if}</p>
        {#if row.target}
          <div class="pair"><div><small>Shopify · {row.item.key}</small><strong>{row.item.fields.title}</strong><small>Updated {time(row.item.updatedAt)} MT</small></div>
            <span aria-hidden="true">⇄</span><div><small>Etsy · {row.target.key}</small><strong>{row.target.fields.title}</strong><small>Updated {time(row.target.updatedAt)} MT</small></div></div>
        {/if}
        <details open={!row.target} class="match-review"><summary>{row.target ? 'Review match' : 'Choose an Etsy listing'}</summary>
          {#if row.candidates.length}<p>Evidence points to {row.candidates.join(', ')}.</p>{/if}
          <form method="POST" action={action('pair')} class="manual">
            <input type="hidden" name="item" value={row.item.key} />
            <label>Etsy listing<select name="etsy" aria-label="Etsy listing" class="input" required><option value="">Select a listing</option>
              {#each data.options as opt}<option value={opt.key} disabled={!opt.available}>{opt.key} · {opt.title}{opt.available ? '' : ' (already matched)'}</option>{/each}
            </select></label><button class="btn-outline">Confirm match</button>
          </form>
        </details>
        {#if row.target}
          <h3>Compare fields</h3>
          <div class="direction" aria-label="Comparison direction">
            <a class:chosen={source === 'Shopify'} href={link({ item: row.item.key, direction: 'SHOPIFY_TO_ETSY' }, 'comparison')}>Shopify → Etsy</a>
            <a class:chosen={source === 'Etsy'} href={link({ item: row.item.key, direction: 'ETSY_TO_SHOPIFY' }, 'comparison')}>Etsy → Shopify</a>
          </div>
          <form method="POST" action={action('preview')}>
            <input type="hidden" name="item" value={row.item.key} /><input type="hidden" name="direction" value={data.direction} />
            <div class="diff"><div class="diff-head"><span>Field</span><span>{destination} now</span><span>From {source}</span></div>
              {#each data.diff as change}
                <div class="diff-row" class:unsupported={change.reason !== null}>
                  <label><input type="checkbox" name="fields" value={change.key} disabled={Boolean(change.reason)} />{change.label}</label>
                  <span>{displayValue(change.before)}</span><span>{displayValue(change.after)}</span>
                  {#if change.reason}<small>{change.reason}</small>{/if}
                </div>
              {/each}
              {#if !data.diff.length}<p class="empty">All compared fields agree.</p>{/if}
            </div>
            <button class="btn-primary" disabled={!data.diff.some(c => !c.reason)}>Preview selected fields</button>
          </form>
          {#if data.preview}
            <section class="preview" id="preview"><div class="section-head"><h3>Update preview</h3><span class="mode">{data.preview.applied ? 'Applied to fixture' : 'Dry run'}</span></div>
              <p>{source} → {destination} · {data.preview.changes.length} selected</p>
              <ul>{#each data.preview.changes as change}<li><strong>{change.label}</strong> {displayValue(change.before)} → {displayValue(change.after)}</li>{/each}</ul>
              {#if !data.preview.applied}<form method="POST" action={action('apply')}>
                <input type="hidden" name="id" value={data.preview.id} /><input type="hidden" name="item" value={row.item.key} /><input type="hidden" name="direction" value={data.direction} />
                <button class="btn-primary">Apply to fixture</button>
              </form>{/if}
            </section>
          {/if}
        {/if}
      {:else}<h2>Select a listing</h2><p class="evidence">Adjust the filters to find a catalog item.</p>{/if}
    </div>
  </section>
  <div class="lower">
    <section id="notifications" class="panel"><h2>Notifications</h2><p class="evidence">Saved in this development workspace.</p>
      {#if !data.notices.length}<p class="empty">No fixture updates yet.</p>{/if}
      {#each data.notices as n}<div class="notice"><div><strong>Fixture updated · {n.fields.join(', ')}</strong><small>{n.shopify} ⇄ {n.etsy} · {time(n.at)} MT</small></div>
        {#if !n.read}<form method="POST" action={action('read')}><input type="hidden" name="id" value={n.id} /><button class="btn-outline">Mark read</button></form>{:else}<small>Read</small>{/if}</div>{/each}
    </section>
    <section id="connections" class="panel"><h2>Connections</h2><div class="notice"><div><strong>Etsy seller account</strong><small>{data.connected ? 'Development OAuth connected' : 'Development authorization pending'}</small></div>
      {#if data.hosted}<a class="btn-outline" href="/api/etsy/install" data-sveltekit-reload>{data.connected ? 'Reconnect Etsy' : 'Connect Etsy'}</a>{/if}</div>
      {#if data.connected}<form method="POST" action={action('verifyEtsy')}><button class="btn-outline">Test refresh and seller reads</button></form>{/if}
      {#if data.lastCheck}<p class="evidence">Seller reads checked {time(data.lastCheck.checkedAt)} MT.</p><ul>{#each data.lastCheck.report as line}<li>{line}</li>{/each}</ul>{:else if form?.report}<ul>{#each form.report as line}<li>{line}</li>{/each}</ul>{/if}
      <p class="evidence">Automatic sync and inventory writes are disabled.</p>
    </section>
  </div>
</main>

<style>
  :global(html) { scroll-padding-top: 1rem; }
  .top { display:flex; align-items:center; gap:2rem; padding:1rem max(4vw,1rem); border-bottom:1px solid #353438; background:#19191b; }
  .brand { display:flex; align-items:center; gap:.55rem; font-size:1.3rem; font-weight:700; letter-spacing:-.04em; }
  .mark { color:#ffb5a5; font-size:1.5rem; }
  nav { display:flex; flex-wrap:wrap; gap:1.2rem; color:#c8c4c3; font-size:.88rem; } nav b { color:#ffc1b4; }
  .top form { margin-left:auto; } .quiet, small { color:#afa9a8; font-size:.78rem; }
  main { max-width:1480px; margin:auto; padding:2.6rem max(4vw,1rem) 4rem; }
  h1,h2,h3,strong { color:#f6f1ed; } h1 { font-size:clamp(2rem,4vw,3rem); font-weight:600; letter-spacing:-.055em; line-height:1.1; }
  h2 { font-size:1.44rem; font-weight:600; letter-spacing:-.035em; } h3 { font-size:1.05rem; font-weight:600; }
  .context { color:#c7b7ad; font-size:.77rem; margin-bottom:.45rem; } .intro,.evidence,.match-review p,.preview p { color:#b9b4b2; font-size:.88rem; }
  .intro { margin:.65rem 0 1.65rem; } .page-title,.section-head,.filter-foot,.notice,.manual { display:flex; justify-content:space-between; align-items:center; gap:.8rem; }
  .mode,em { font-size:.72rem; border:1px solid #57504c; color:#dcc8b6; padding:.2rem .5rem; border-radius:.35rem; white-space:nowrap; font-style:normal; }
  .matched { color:#a7d6bc; border-color:#395948; } .review { color:#e4c28e; border-color:#695137; } .unmatched { color:#c5c1c6; border-color:#504e54; }
  .catalog,.lower { display:grid; grid-template-columns:minmax(255px,.72fr) minmax(0,1.7fr); gap:1.1rem; align-items:start; }
  .panel { background:#1a1a1d; border:1px solid #38373a; border-radius:12px; padding:1.35rem; min-width:0; }
  .list { padding:0; overflow:hidden; } .filters { padding:1rem; } label { color:#c8c3c2; font-size:.8rem; } label .input { margin-top:.3rem; } .filter-row { display:grid; grid-template-columns:1fr 1fr; gap:.6rem; margin:.7rem 0; }
  .entries { list-style:none; margin:0; padding:0; } .entries a { display:grid; gap:.4rem; border-top:1px solid #363437; padding:.85rem 1rem; transition:background .17s; }
  .entries a:hover,.entries a.active { background:#302a2b; } .entries a.active { box-shadow:inset 3px 0 #d99380; } .entries strong,.pair strong,.notice strong { font-size:.88rem; font-weight:550; }
  .entries span { display:flex; justify-content:space-between; align-items:center; } .evidence { margin:.4rem 0 1rem; } .pair { display:grid; grid-template-columns:1fr auto 1fr; align-items:center; gap:.7rem; background:#232326; padding:.85rem; border-radius:7px; }
  .pair div,.notice div { display:grid; gap:.3rem; } .pair>span { color:#b5a196; } .match-review { margin:.9rem 0 1.3rem; } summary { cursor:pointer; color:#dbbaaa; font-size:.85rem; } .manual { align-items:end; margin-top:.6rem; } .manual label { flex:1; }
  .direction { display:inline-flex; gap:.2rem; border:1px solid #484246; border-radius:6px; padding:.18rem; margin:.65rem 0; } .direction a { padding:.35rem .65rem; font-size:.82rem; border-radius:4px; } .chosen { background:#51403c; color:#ffe0d2; }
  .diff { margin:.6rem 0 1rem; } .diff-head,.diff-row { display:grid; grid-template-columns:minmax(85px,.9fr) 1fr 1fr; gap:.55rem; padding:.65rem .1rem; border-bottom:1px solid #343338; overflow-wrap:anywhere; }
  .diff-head { color:#aaa3a0; font-size:.76rem; } .diff-row { font-size:.83rem; } .diff-row label { display:flex; align-items:baseline; gap:.4rem; } input[type=checkbox] { accent-color:var(--accent); }
  .diff-row small { grid-column:1/-1; color:#d4bb95; } .unsupported>span { color:#bab5b3; }
  .lower { grid-template-columns:1.1fr 1fr; margin-top:1.1rem; } .notice { padding:.9rem 0; border-top:1px solid #39363a; } .notice button { white-space:nowrap; }
  .preview { border:1px solid #715a4e; background:#2a2524; padding:1rem; margin-top:1rem; border-radius:7px; } .preview ul, #connections ul { list-style:disc; margin:.65rem 0 .8rem 1rem; font-size:.86rem; } .empty { color:#b5adaa; padding:1rem; font-size:.9rem; } .empty a { text-decoration:underline; } .error { margin:1rem 0; padding:.8rem; background:#452925; color:#ffd6c8; }
  @media (max-width:840px) { .catalog,.lower { grid-template-columns:1fr; } .entries { max-height:250px; overflow:auto; } main { padding-top:1.5rem; } }
  @media (max-width:540px) { .top { gap:.65rem; flex-wrap:wrap; } nav { gap:.7rem; order:3; width:100%; } .panel:not(.list) { padding:1rem; } .diff-head,.diff-row { gap:.3rem; } .manual { align-items:stretch; flex-direction:column; } }
</style>
