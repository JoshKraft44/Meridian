<script lang="ts">
  import type { Snippet } from 'svelte';
  let { id, label, children }: { id: string; label: string; children: Snippet } = $props();
</script>

<button type="button" class="btn-outline" popovertarget={id}>{label} <span class="chevron" aria-hidden="true"></span></button>
<div {id} popover aria-label={label}>
  {@render children()}
</div>

<style>
  button { gap: .4rem; }
  .chevron {
    width: .4rem;
    height: .4rem;
    flex: none;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: translateY(-.1rem) rotate(45deg);
  }
  [popover] {
    position: fixed;
    position-area: bottom span-left;
    position-try-fallbacks: flip-block;
    inset: auto;
    margin: .35rem 0;
    background: #232427;
    color: #f3f3f4;
    border: 1px solid #494b52;
    border-radius: 8px;
    padding: .3rem;
    min-width: 10.5rem;
    box-shadow: 0 10px 30px #1118;
  }
  [popover] > :global(a) {
    display: block;
    font-size: .875rem;
    line-height: 1.3;
    padding: .55rem .7rem;
    border-radius: 4px;
  }
  [popover] > :global(a:hover), [popover] > :global(a:focus-visible) { background: #33353b; }
</style>
