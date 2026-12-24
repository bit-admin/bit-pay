<!-- /m：通过管理链接打开的独立页面，可在其他设备上使用 -->
<script lang="ts">
  import Alert from '../components/Alert.svelte';
  import Brand from '../components/Brand.svelte';
  import ShareStatus from '../components/ShareStatus.svelte';
  import Sprite from '../components/Sprite.svelte';

  const parts = location.hash.slice(1).split('.');
  const complete = parts.length === 2 && parts.every((p) => /^[A-Za-z0-9_-]{22}$/.test(p));
</script>

<Sprite />
<main>
  <Brand title="管理分享" />
  {#if complete}
    <ShareStatus id={parts[0]!} token={parts[1]!} />
  {:else}
    <Alert text="管理链接不完整，请使用创建分享时生成的完整链接" />
  {/if}
</main>
