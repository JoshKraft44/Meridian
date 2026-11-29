<script lang="ts">
  import type { Side } from '$lib/shuttle/catalog';
  import shopify from './assets/shopify.svg';
  import etsy from './assets/etsy.png';

  let { side, decorative = false }: { side: Side; decorative?: boolean } = $props();
  const brands = { SHOPIFY: { name: 'Shopify', src: shopify }, ETSY: { name: 'Etsy', src: etsy } };
</script>

<span class:etsy={side === 'ETSY'} title={brands[side].name}>
  <img src={brands[side].src} alt={decorative ? '' : brands[side].name} width="16" height="16" />
</span>

<style>
  span {
    width: 27px;
    height: 27px;
    display: inline-grid;
    place-items: center;
    border: 1px solid #475536;
    border-radius: 6px;
    background: #293228;
  }
  span.etsy { border-color: #634638; background: #3b2c25; }
  img { width: 16px; height: 16px; object-fit: contain; }
</style>
