<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '../components/Alert.svelte';
  import BalanceAndLimits from '../components/BalanceAndLimits.svelte';
  import Icon from '../components/Icon.svelte';
  import QrPanel from '../components/QrPanel.svelte';
  import { asFailure, call, needsNewLink } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { keepAwake, RECHARGE_URL } from '../lib/device.ts';
  import { fetchLimitInfo, type LimitInfo } from '../lib/limits.ts';
  import { yuan } from '../lib/money.ts';
  import type { Session } from '../lib/session.ts';

  let { session }: { session: Session } = $props();

  const QR_LIFETIME_MS = 60000; // 学校约每 60 秒换码，超过后不再显示旧码
  const RETRY_MS = 15000;
  // 大多数人出码后几秒内就付款，所以只在这几个时间点查询，每个码最多 3 次。
  // 更晚的付款由下一次换码时的余额变化发现，不需要额外请求
  const CHECK_AFTER_MS = [3000, 6000, 9000];
  type Result = { status: 'paid'; cents: number | null } | { status: 'failed'; message: string };

  let qr = $state('');
  let balance = $state<string | null>(null);
  let updated = $state('');
  let error = $state('');
  let busy = $state(false);
  let now = $state(Date.now());
  let nextAt = $state(0);
  let period = $state(1);
  let result = $state<Result | null>(null);
  let dropped = $state(0);
  let limits = $state<LimitInfo | null>(null);
  let ticket: string | null = null;
  let shownAt = 0;
  let checks = 0;
  let checking = false;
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
    const known = result?.status === 'paid'; // 已经提示过支付成功，不再提示余额减少
    ticket = null;
    result = null;
    try {
      const d = await call<{ qr: string | null; balance: string | null; fetchedAt: string; refreshAfter: number; ticket: string | null }>(
        '/api/card', { credential: session.credential }, session.accessKey);
      if (!alive) return;
      const before = Number(balance);
      const after = Number(d.balance);
      dropped = !known && balance !== null && d.balance !== null && after < before ? Math.round((before - after) * 100) : 0;
      if (dropped || known) loadLimits(); // 刚付过款，今天的剩余额度变了
      balance = d.balance;
      updated = new Date(d.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false });
      qr = d.qr ?? '';
      shownAt = Date.now();
      clearAt = shownAt + QR_LIFETIME_MS;
      ticket = d.ticket;
      checks = 0;
      error = d.qr ? '' : '学校页面未提供二维码图片';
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

  // 只在打开页面和付款后读取，不随付款码一起刷新
  async function loadLimits() {
    const info = await fetchLimitInfo(session).catch(() => null);
    if (alive) limits = info;
  }

  async function check() {
    const mine = ticket;
    checks++;
    checking = true;
    try {
      const d = await call<Result | { status: 'unused' | 'expired' }>('/api/pay-status', { ticket: mine }, session.accessKey);
      if (!alive || mine !== ticket) return; // 期间已经换了新码
      if (d.status === 'paid' || d.status === 'failed') {
        result = d;
        qr = '';
        ticket = null;
        nextAt = clearAt = 0; // 停止自动换码，等用户点击
      } else if (d.status === 'expired') {
        ticket = null;
      }
    } catch { /* 查询失败不影响付款 */ } finally {
      checking = false;
    }
  }

  function tick() {
    now = Date.now();
    if (ticket && !checking && !busy && !document.hidden && now >= shownAt + (CHECK_AFTER_MS[checks] ?? Infinity)) check();
    if (clearAt && now >= clearAt) { qr = ''; clearAt = 0; }
    if (nextAt && now >= nextAt && !document.hidden) refresh();
  }

  onMount(() => {
    refresh();
    loadLimits();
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

{#if result}
  <div class="pay result" role="status">
    <div class={['result-icon', result.status]}><Icon name={result.status === 'paid' ? 'check' : 'alert'} /></div>
    <h2>{result.status === 'paid' ? '支付成功' : '支付未完成'}</h2>
    {#if result.status === 'failed'}<p class="desc">{result.message}</p>
    {:else if result.cents !== null}<p class="amount">{yuan(result.cents)} <small>元</small></p>{/if}
    <button class="btn" type="button" onclick={refresh}>显示新的付款码</button>
  </div>
{:else}
<QrPanel {qr} loading={busy} progress={left / period}>
  <p class="meta">
    {#if busy && !updated}正在获取…{:else if error}{left} 秒后重试{:else}更新于 {updated} · {left} 秒后刷新{/if}
  </p>
</QrPanel>
{/if}
<Alert text={error} />
{#if dropped && !result}
  <p class="notice" role="status">余额减少了 {yuan(dropped)} 元，可能来自最近一次付款，请在账单中核对。</p>
{/if}

{#if !result}
  <BalanceAndLimits {balance} {limits} />
{/if}

<div class="actions">
  <button class="btn" type="button" onclick={() => app.go('/share/new')}><Icon name="share" />分享付款码</button>
  <a class="btn" href={RECHARGE_URL} target="_blank" rel="noopener noreferrer"><Icon name="wallet" />充值</a>
</div>

<!-- 放在按钮下方：读取完成后才出现，不能把按钮推走 -->
{#if limits?.previous}
  <button class="card link-card lowered" type="button" onclick={() => app.go('/limits')}>
    <span>{limits.previous.active ? '限额分享正在进行，限额已临时调低' : '分享时调低的限额尚未恢复，点击处理'}</span>
    <Icon name="next" />
  </button>
{/if}
