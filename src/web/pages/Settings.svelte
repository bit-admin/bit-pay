<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import ShortcutCard from '../components/ShortcutCard.svelte';
  import { app } from '../lib/app.svelte.ts';
  import { isApple } from '../lib/device.ts';
  import type { Session } from '../lib/session.ts';

  let { session }: { session: Session } = $props();
  let confirming = $state(false);
  const until = $derived(new Date(session.expiresAt).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }));
</script>

<h1 class="page-title">设置</h1>

<div class="card">
  <p class="card-title">一卡通</p>
  <dl class="rows">
    {#if session.nameHint}<dt>姓名</dt><dd>{session.nameHint}</dd>{/if}
    <dt>保存在此设备</dt><dd>{app.saved ? '是' : '否'}</dd>
    {#if app.saved}<dt>有效至</dt><dd>{until}</dd>{/if}
  </dl>
  {#if !app.saved}<p class="hint">关闭或刷新页面后，需要重新粘贴链接。</p>{/if}
  <button class="btn btn-secondary gap-top" type="button" onclick={() => app.go('/link')}>更换链接或有效期</button>
  {#if confirming}
    <p class="hint">清除后，需要重新从钉钉复制链接。此设备上的分享记录也会删除，但已创建的分享不会停止；如需停止，请先前往“分享”页面操作。</p>
    <div class="actions in-card">
      <button class="btn" type="button" onclick={() => { confirming = false; }}>取消</button>
      <button class="btn btn-danger" type="button" onclick={() => app.forget()}>确认清除</button>
    </div>
  {:else}
    <button class="btn btn-secondary text-danger" type="button" onclick={() => { confirming = true; }}>清除凭证</button>
  {/if}
</div>

<button class="card link-card" type="button" onclick={() => app.go('/limits')}>
  <span>付款码限额<small>查看或修改每次和每天的消费限额</small></span>
  <Icon name="next" />
</button>

{#if isApple && app.saved}
  <div class="card">
    <p class="card-title">添加到主屏幕</p>
    <p class="hint">Safari 可能会清除超过 7 天未访问的网站数据。在 iPhone 或 iPad 上，通过“分享 → 添加到主屏幕”可以避免此问题。首次从主屏幕打开时，需要重新粘贴链接。</p>
  </div>
{/if}

<ShortcutCard />
<p class="note"><Icon name="shield" small /><span>清除凭证仅影响当前设备。如果链接已泄露，清除凭证无法阻止他人继续使用该链接。</span></p>
