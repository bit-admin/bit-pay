<!-- /s：对方的页面。载入时不调用任何接口，点击按钮后才取码，避免链接预览消耗次数 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '../components/Alert.svelte';
  import Brand from '../components/Brand.svelte';
  import QrPanel from '../components/QrPanel.svelte';
  import Sprite from '../components/Sprite.svelte';
  import { asFailure, call } from '../lib/api.ts';
  import { yuan } from '../lib/money.ts';
  import { keepAwake } from '../lib/device.ts';

  const QR_LIFETIME_MS = 60000;
  const RETRYABLE = ['SHARE_BUSY', 'SHARE_LIMIT_BUSY', 'SHARE_UPSTREAM_ERROR', 'INTERNAL_ERROR', 'NETWORK'];
  const secret = location.hash.slice(1);
  const complete = /^[A-Za-z0-9_-]{22}$/.test(secret);

  let phase = $state<'intro' | 'open' | 'ended'>(complete ? 'intro' : 'ended');
  let error = $state(complete ? '' : '链接不完整，请联系对方重新发送完整的分享链接');
  let qr = $state('');
  let busy = $state(false);
  let now = $state(Date.now());
  let clearAt = $state(0);
  let nextAt = $state(0);
  let endAt = $state(0);
  let codesLeft = $state(0);
  let capCents = $state<number | null>(null);
  let period = $state(1);
  let ticker: ReturnType<typeof setInterval> | undefined;
  let release: (() => void) | undefined;

  const seconds = (until: number) => Math.max(0, Math.ceil((until - now) / 1000));
  const left = $derived(seconds(nextAt || clearAt));
  const remaining = $derived(seconds(endAt));

  /** 结束：清除二维码并停止一切计时 */
  function finish(text: string) {
    clearInterval(ticker);
    ticker = undefined;
    release?.();
    release = undefined;
    qr = '';
    clearAt = nextAt = 0;
    phase = 'ended';
    error = text;
  }

  async function load() {
    if (busy) return;
    busy = true;
    nextAt = 0;
    error = '';
    phase = 'open';
    release ??= keepAwake();
    try {
      const d = await call<{ qr: string; fetchedAt: string; refreshAfter: number; sessionEndsAt: string; codesLeft: number; capCents: number | null }>(
        '/api/share/open', { secret });
      // 只用服务器时间之差，不受手机时钟误差影响
      now = Date.now();
      endAt = now + (Date.parse(d.sessionEndsAt) - Date.parse(d.fetchedAt));
      clearAt = Math.min(endAt, now + QR_LIFETIME_MS);
      codesLeft = d.codesLeft;
      capCents = d.capCents;
      const next = now + d.refreshAfter * 1000;
      nextAt = codesLeft > 0 && next < endAt ? next : 0;
      period = ((nextAt || clearAt) - now) / 1000;
      qr = d.qr;
      ticker ??= setInterval(tick, 500);
    } catch (err) {
      const failure = asFailure(err);
      if (RETRYABLE.includes(failure.code)) error = failure.message;
      else finish(failure.message);
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (!ticker) return;
    now = Date.now();
    if (clearAt && now >= clearAt) { qr = ''; clearAt = 0; }
    if (busy) return;
    if (now >= endAt || (!clearAt && codesLeft === 0)) finish('本次分享已结束，付款码已清除');
    else if (nextAt && now >= nextAt && !document.hidden) load();
  }

  onMount(() => { document.addEventListener('visibilitychange', tick); });
</script>

<Sprite />
<main>
  <Brand title="对方分享的付款码" />
  {#if phase === 'intro'}
    <section class="card">
      <p class="desc">请到达收银台后再点击。付款码显示后约 1 分钟内有效，且显示次数有限。</p>
      <button class="btn" type="button" onclick={load}>显示付款码</button>
    </section>
  {:else if phase === 'open' && (qr || busy)}
    <QrPanel {qr} loading={busy} progress={left / period}>
      <p class="meta">{busy ? '正在获取…' : nextAt ? `${left} 秒后更新付款码` : `请在 ${left} 秒内付款`}</p>
      {#if qr && capCents !== null}<p class="meta">对方设置的累计消费上限为 {yuan(capCents)} 元</p>{/if}
      {#if qr}
        <p class="meta">
          {codesLeft > 0
            ? `分享剩余 ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')} · 还可显示 ${codesLeft} 个付款码`
            : '这是最后一个付款码'}
        </p>
      {/if}
    </QrPanel>
  {/if}
  <Alert text={error} />
  {#if phase === 'open' && error}
    <button class="btn btn-secondary" type="button" onclick={load}>重试</button>
  {/if}
</main>
