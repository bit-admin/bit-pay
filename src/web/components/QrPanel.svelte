<script lang="ts">
  import type { Snippet } from 'svelte';
  let { qr, loading, progress, children }: { qr: string; loading: boolean; progress: number; children: Snippet } = $props();
</script>

<div class="pay">
  <div class={['qr-box', loading && 'loading', !qr && 'empty']}>
    {#if qr}<img src={qr} alt="付款码">{/if}
    <div class="spinner"></div>
  </div>
  <div class="progress"><i style:transform="scaleX({Math.min(1, Math.max(0, progress))})"></i></div>
  {@render children()}
</div>
