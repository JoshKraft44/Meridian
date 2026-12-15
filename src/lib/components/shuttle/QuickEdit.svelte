<script lang="ts">
  import { enhance } from '$app/forms';
  import { goto } from '$app/navigation';
  import StoreBadge from './StoreBadge.svelte';
  import type { Listing } from '$lib/shuttle/catalog';
  import { editableStatus, editStatuses, quickEditQuantities, type QuickEditChange } from '$lib/shuttle/quick-edit';

  let { action, item, revision, listings, draft, stale, live, saved }: {
    action: string; item: string; revision: string; listings: Listing[];
    draft: QuickEditChange[]; stale: boolean; live: boolean; saved: boolean;
  } = $props();

  let saving = $state(false);
  const names = { SHOPIFY: 'Shopify', ETSY: 'Etsy' };
  const title = (state: string) => state.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
</script>

{#if live}<p class="note">Save a draft of these changes for {listings.length === 2 ? 'both storefronts' : names[listings[0].side]}.</p>{/if}
{#if stale}<p class="notice" role="status">The catalog has refreshed since the last draft. Review the latest values before saving.</p>{/if}
{#if saved}<p class="notice" role="status">{live ? draft.length ? 'Draft saved.' : 'Draft cleared.' : 'Changes saved.'}</p>{/if}
<form method="POST" {action} use:enhance={() => {
  saving = true;
  return async ({ result, update }) => {
    try {
      if (result.type === 'redirect') await goto(result.location, { invalidateAll: true, noScroll: true });
      else await update({ reset: false });
    } finally { saving = false; }
  };
}}>
  <input type="hidden" name="item" value={item} />
  <input type="hidden" name="revision" value={revision} />
  <div class="stores" class:paired={listings.length === 2}>
    {#each listings as listing (listing.side + listing.key + listing.version)}
      {@const edits = draft.find(change => change.side === listing.side)}
      {@const quantities = quickEditQuantities(listing)}
      {@const status = editableStatus(listing.state)}
      <fieldset>
        <legend><span><StoreBadge side={listing.side} decorative /> {names[listing.side]}</span></legend>
        <label>Title
          <input class="input" type="text" name={listing.side + ':title'} value={edits?.title ?? listing.fields.title} required />
          {#if edits?.title !== undefined}<small class="current-title">Current: {listing.fields.title}</small>{/if}
        </label>
        <label>Status
          <select class="input" aria-label="Status" name={listing.side + ':status'} value={edits?.status ?? status}>
            {#if !status}<option value="">{listing.state ? title(listing.state) : 'Unknown'}</option>{/if}
            {#each editStatuses as value}<option {value}>{title(value)}</option>{/each}
          </select>
          {#if edits?.status}<small>Current: {listing.state ? title(listing.state) : 'Unknown'}</small>{/if}
        </label>
        {#each quantities as quantity (quantity.key)}
          {@const proposed = edits?.quantities[quantity.key]}
          <label>{quantity.key === 'total' ? 'Quantity' : 'Quantity · ' + quantity.label}
            <input class="input" type="number" min={quantity.value !== null && quantity.value < 0 ? undefined : 0} max="2147483647" step="1" name={listing.side + ':quantity:' + quantity.key}
              value={proposed ?? quantity.value ?? undefined} disabled={quantity.value === null} placeholder="Unavailable" required />
            {#if proposed !== undefined}<small>Current: {quantity.value}</small>{/if}
          </label>
        {:else}<p class="note">Variant quantities are unavailable.</p>{/each}
      </fieldset>
    {/each}
  </div>
  <footer><button class="btn-primary" disabled={saving}>{live ? 'Save draft' : 'Save'}</button></footer>
</form>

<style>
  .stores { display: grid; gap: .85rem; }
  .stores.paired { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  fieldset { margin: 0; border: 1px solid var(--line); padding: .55rem .85rem .85rem; border-radius: 8px; min-width: 0; }
  legend { padding-inline: .35rem; font-weight: 650; }
  legend span { display: flex; align-items: center; gap: .4rem; }
  label { display: block; margin-top: .65rem; color: var(--secondary); font-size: .875rem; }
  .input { margin-top: .22rem; min-height: 2.35rem; color: var(--text); border-color: #4b4d55; background: var(--canvas); }
  .input:disabled { color: var(--muted); }
  .input::placeholder, small, .note { color: var(--muted); }
  small { display: block; margin-top: .25rem; }
  .current-title { overflow-wrap: anywhere; }
  .note, .notice { font-size: .875rem; margin-bottom: .65rem; }
  fieldset .note { margin: .75rem 0 0; }
  .notice { color: #b1d9c2; }
  footer { display: flex; justify-content: flex-end; border-top: 1px solid var(--line); padding-top: .8rem; margin-top: .95rem; }
  @media (max-width: 570px) { .stores.paired { grid-template-columns: 1fr; } }
</style>
