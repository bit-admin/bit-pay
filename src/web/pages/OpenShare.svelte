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
  const RETRYABLE = ['SHARE_BUSY', 'SHARE_LIMIT_BUSY', 'SHARE_LIMIT_MIDNIGHT', 'SHARE_UPSTREAM_ERROR', 'INTERNAL_ERROR', 'NETWORK'];
  const secret = location.hash.slice(1);
  const complete = /^[A-Za-z0-9_-]{22}$/.test(secret);

  let phase = $state<'intro' | 'open' | 'ended'>(complete ? 'intro' : 'ended');
  let error = $state(complete ? '' : '链接不完整，请联系对方重新发送完整的分享链接');
  let qr = $state('');
  let busy = $state(false);
  let now = $state(Date.now());
  let clearAt = $state(0);
  let endAt = $state(0);
  let codesLeft = $state(0);
  let capCents = $state<number | null>(null);
  let period = $state(1);
  let received = $state(false);
  let ticker: ReturnType<typeof setInterval> | undefined;
  let release: (() => void) | undefined;

  const seconds = (until: number) => Math.max(0, Math.ceil((until - now) / 1000));
  const left = $derived(seconds(clearAt));
  const remaining = $derived(seconds(endAt));
  const remainingText = $derived.by(() => {
    const [d, h, m, s] = [Math.floor(remaining / 86400), Math.floor(remaining / 3600) % 24, Math.floor(remaining / 60) % 60, remaining % 60];
    const two = (n: number) => String(n).padStart(2, '0');
    return d ? `${d} 天 ${h} 小时` : h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  });
  const more = $derived(codesLeft > 0 && remaining > 0);

  /** 清除二维码，并允许屏幕熄灭 */
  function clearCode() {
    release?.();
    release = undefined;
    qr = '';
    clearAt = 0;
  }

  /** 结束：清除二维码并停止一切计时 */
  function finish(text: string) {
    clearInterval(ticker);
    ticker = undefined;
    clearCode();
    phase = 'ended';
    error = text;
  }

  async function load() {
    if (busy) return;
    busy = true;
    error = '';
    phase = 'open';
    try {
      const d = await call<{ qr: string; fetchedAt: string; endsAt: string; codesLeft: number; capCents: number | null }>(
        '/api/share/open', { secret });
      // 只用服务器时间之差，不受手机时钟误差影响
      now = Date.now();
      endAt = now + (Date.parse(d.endsAt) - Date.parse(d.fetchedAt));
      clearAt = now + QR_LIFETIME_MS; // 有效时间结束前取到的码，仍可使用到它自己过期
      codesLeft = d.codesLeft;
      capCents = d.capCents;
      period = QR_LIFETIME_MS / 1000;
      qr = d.qr;
      received = true;
      release ??= keepAwake();
      ticker ??= setInterval(tick, 500);
    } catch (err) {
      const failure = asFailure(err);
      if (RETRYABLE.includes(failure.code)) error = failure.message;
      else if (qr) { codesLeft = 0; error = failure.message; } // 当前的付款码仍可使用到过期
      else finish(failure.message);
    } finally {
      busy = false;
    }
  }

  function tick() {
    if (!ticker) return;
    now = Date.now();
    if (clearAt && now >= clearAt) clearCode();
    if (busy || clearAt || more) return;
    finish(codesLeft > 0 ? '链接已过期，本次分享已结束' : error || '付款码已全部显示，本次分享已结束');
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
      <p class="meta">{busy ? '正在获取…' : `请在 ${left} 秒内付款`}</p>
      {#if qr && capCents !== null}<p class="meta">对方设置的累计消费上限为 {yuan(capCents)} 元</p>{/if}
      {#if qr && !more}<p class="meta">这是最后一个付款码</p>{/if}
    </QrPanel>
  {:else if phase === 'open' && received}
    <section class="card"><p class="desc no-margin">付款码已过期。如需再次付款，请到达收银台后获取新的付款码。</p></section>
  {/if}
  <Alert text={error} />
  {#if phase === 'open' && received && more}
    <button class={['btn', qr && 'btn-secondary']} type="button" disabled={busy} onclick={load}>显示新的付款码</button>
    <p class="meta center">还可显示 {codesLeft} 个 · 链接剩余有效时间 {remainingText}</p>
  {:else if phase === 'open' && !received && error}
    <button class="btn btn-secondary" type="button" onclick={load}>重试</button>
  {/if}
</main>
