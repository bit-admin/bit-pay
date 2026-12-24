<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import ShareStatus from '../components/ShareStatus.svelte';
  import { app } from '../lib/app.svelte.ts';
</script>

<h1 class="page-title">分享</h1>

<div class="card">
  <p class="desc">生成临时链接后，对方可以查看你的付款码，但无法查看你的一卡通链接和余额。</p>
  <button class="btn" type="button" onclick={() => app.go('/share/new')}><Icon name="share" />创建分享</button>
</div>

{#each app.shares as share (share.id)}
  <ShareStatus id={share.id} token={share.token}
               onmissing={() => app.removeShare(share.id)} onremove={() => app.removeShare(share.id)} />
{:else}
  <p class="meta center">暂无分享记录</p>
{/each}

<p class="note"><Icon name="shield" small /><span>{app.saved
  ? '记录仅保存在此设备，分享结束 24 小时后自动删除。'
  : '你未选择“保存在此设备”，关闭或刷新页面后，分享记录将丢失。如需稍后停止分享，请在创建时保存管理链接。'}</span></p>
