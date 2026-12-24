<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '../components/Alert.svelte';
  import Icon from '../components/Icon.svelte';
  import QrPanel from '../components/QrPanel.svelte';
  import { asFailure, call, needsNewLink } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { keepAwake, RECHARGE_URL } from '../lib/device.ts';
  import type { Session } from '../lib/session.ts';

  let { session }: { session: Session } = $props();

  const QR_LIFETIME_MS = 60000; // 学校约每 60 秒换码，超过后不再显示旧码
  const RETRY_MS = 15000;
  let qr = $state('');
  let balance = $state<string | null>(null);
  let updated = $state('');
  let error = $state('');
  let busy = $state(false);
  let now = $state(Date.now());
  let nextAt = $state(0);
  let period = $state(1);
  let clearAt = 0;
  let alive = true;
  const left = $derived(Math.max(0, Math.ceil((nextAt - now) / 1000)));

  function schedule(ms: number) {
    now = Date.now();
    period = ms / 1000;
    nextAt = now + ms;
  }

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const d = await call<{ qr: string | null; balance: string | null; fetchedAt: string; refreshAfter: number }>(
        '/api/card', { credential: session.credential }, session.accessKey);
      if (!alive) return;
      balance = d.balance;
      updated = new Date(d.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false });
      qr = d.qr ?? '';
      clearAt = Date.now() + QR_LIFETIME_MS;
      error = d.qr ? '' : '学校页面中没有二维码图片';
      schedule(d.refreshAfter * 1000);
    } catch (err) {
      if (!alive) return;
      const failure = asFailure(err);
      if (needsNewLink(failure.code)) { app.signOut(failure.message); return; }
      error = failure.message;
      schedule(RETRY_MS);
    } finally {
      busy = false;
    }
  }

  function tick() {
    now = Date.now();
    if (clearAt && now >= clearAt) { qr = ''; clearAt = 0; }
    if (nextAt && now >= nextAt && !document.hidden) refresh();
  }

  onMount(() => {
    refresh();
    const timer = setInterval(tick, 500);
    const release = keepAwake();
    document.addEventListener('visibilitychange', tick);
    return () => {
      alive = false;
      clearInterval(timer);
      release();
      document.removeEventListener('visibilitychange', tick);
    };
  });
</script>

<div class="bar">
  <span class="spacer"></span>
  <span class="bar-title">付款码</span>
  <button class={['icon-btn', busy && 'spin']} type="button" aria-label="刷新" onclick={refresh}><Icon name="refresh" /></button>
</div>

<QrPanel {qr} loading={busy} progress={left / period}>
  <p class="meta">
    {#if busy && !updated}正在获取…{:else if error}{left} 秒后重试{:else}更新于 {updated} · {left} 秒后刷新{/if}
  </p>
</QrPanel>
<Alert text={error} />

<div class="balance"><span>余额</span><strong>{balance ?? '--'}<small>元</small></strong></div>

<div class="actions">
  <button class="btn" type="button" onclick={() => app.go('/share')}><Icon name="share" />分享付款码</button>
  <a class="btn" href={RECHARGE_URL} target="_blank" rel="noopener noreferrer"><Icon name="wallet" />充值</a>
</div>
