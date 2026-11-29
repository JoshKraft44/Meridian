<script lang="ts">
  import { diffWords } from 'diff';
  import type { Side } from '$lib/shuttle/catalog';
  import { readDescription } from '$lib/shuttle/descriptions';

  let { before, after, beforeSide, afterSide }: { before: string; after: string; beforeSide: Side; afterSide: Side } = $props();
  let current = $derived(readDescription(before, beforeSide));
  let proposed = $derived(readDescription(after, afterSide));
  let parts = $derived(current.words === proposed.words ? null : diffWords(current.text, proposed.text, { maxEditLength: 800 }));
</script>

{#if current.words !== proposed.words}
  <details>
    <summary>Expand text diff</summary>
    {#if parts}
      <div class="text">{#each parts as part}{#if part.removed}<del>{part.value}</del>{:else if part.added}<ins>{part.value}</ins>{:else}{part.value}{/if}{/each}</div>
    {:else}
      <dl><dt>Current description</dt><dd>{current.text}</dd><dt>Proposed description</dt><dd>{proposed.text}</dd></dl>
    {/if}
  </details>
{/if}

<style>
  summary { cursor: pointer; font-weight: 600; }
  .text, dl {
    color: var(--text);
    background: var(--surface-raised);
    border-radius: 6px;
    margin-top: .65rem;
    padding: .8rem 1rem;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  dt { font-weight: 650; }
  dd + dt { margin-top: 1rem; }
  ins { background: #213d31; color: #c4ebd4; text-decoration: none; }
  del { background: #482b2c; color: #ffd3d1; }
</style>
