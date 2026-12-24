<!-- /m：分享者的管理页 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '../components/Alert.svelte';
  import Brand from '../components/Brand.svelte';
  import Sprite from '../components/Sprite.svelte';
  import { asFailure, call } from '../lib/api.ts';
  import { yuan } from '../lib/money.ts';

  interface Status {
    state: 'waiting' | 'active' | 'ended';
    endReason: string | null;
    createdAt: string;
    openBy: string;
    sessionStartedAt: string | null;
    sessionEndsAt: string | null;
    endedAt: string | null;
    codesUsed: number;
    maxCodes: number;
    capCents: number | null;
    restoreLimit: boolean;
    limitState: 'applied' | 'restored' | 'failed' | 'changed' | 'kept' | null;
  }

  const POLL_MS = 10000;
  const REASONS: Record<string, string> = {
    revoked: '已停止分享',
    max_codes: '已结束：付款码已全部显示',
    balance_drop: '已结束：检测到余额减少',
    too_many_failures: '已结束：获取失败次数过多',
  };
  const LIMIT_STATES = {
    applied: '已临时调低',
    restored: '已恢复',
    failed: '自动恢复未成功，请在“设置 → 付款码限额”中手动恢复',
    changed: '限额已被修改，未自动恢复',
    kept: '未恢复，可在“设置 → 付款码限额”中手动恢复',
  };
  const parts = location.hash.slice(1).split('.');
  const complete = parts.length === 2 && parts.every((p) => /^[A-Za-z0-9_-]{22}$/.test(p));

  let status = $state<Status | null>(null);
  let error = $state(complete ? '' : '管理链接不完整，请使用创建分享时生成的完整链接');
  let finished = $state(!complete);
  let ended = $state(false);
  let revoking = $state(false);
  let loading = $state(complete);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0; // 用来丢弃较早发出、较晚返回的结果

  const time = (iso: string) => new Date(iso).toLocaleString('zh-CN', { hour12: false });
  const stateText = (d: Status) => d.state === 'waiting' ? '等待对方打开' : d.state === 'active' ? '对方正在使用'
    : REASONS[d.endReason ?? ''] ?? (d.sessionStartedAt ? '已结束：已达到时间上限' : '已过期：对方未在有效时间内打开');

  async function run(op: 'status' | 'revoke') {
    const mine = ++seq;
    clearTimeout(timer);
    revoking = op === 'revoke';
    try {
      const d = await call<unknown>(`/api/share/${op}`, { id: parts[0], manageToken: parts[1] }) as Status;
      if (mine !== seq) return;
      status = d;
      error = '';
      ended = d.state === 'ended';
      finished = ended && d.limitState !== 'applied'; // 限额恢复之前继续更新
    } catch (err) {
      if (mine !== seq) return;
      const failure = asFailure(err);
      error = op === 'revoke' && failure.code === 'NETWORK' ? '网络错误，分享可能尚未停止，请重试' : failure.message;
      if (failure.code === 'SHARE_NOT_FOUND') { finished = true; status = null; }
    }
    loading = false;
    revoking = false;
    if (!finished) timer = setTimeout(poll, POLL_MS);
  }

  function poll() {
    if (!document.hidden && !finished && !revoking) run('status');
  }

  onMount(() => {
    if (complete) run('status');
    document.addEventListener('visibilitychange', poll);
  });
</script>

<Sprite />
<main>
  <Brand title="管理分享" />
  {#if status}
    <section class="card">
      <dl class="rows">
        <dt>状态</dt><dd>{stateText(status)}</dd>
        <dt>已显示付款码</dt><dd>{status.codesUsed} / {status.maxCodes}</dd>
        {#if status.capCents !== null}
          <dt>累计消费上限</dt><dd>{yuan(status.capCents)} 元</dd>
          {#if status.limitState}<dt>付款码限额</dt><dd>{LIMIT_STATES[status.limitState]}</dd>{/if}
        {/if}
        <dt>创建时间</dt><dd>{time(status.createdAt)}</dd>
        {#if status.endedAt}
          <dt>结束时间</dt><dd>{time(status.endedAt)}</dd>
        {:else}
          <dt>有效至</dt><dd>{time(status.sessionEndsAt ?? status.openBy)}</dd>
        {/if}
      </dl>
      {#if !ended}
        <button class="btn btn-danger" type="button" disabled={revoking} onclick={() => run('revoke')}>立即停止分享</button>
      {/if}
      <p class="hint">停止分享后，已显示的付款码可能仍有约 1 分钟有效。</p>
    </section>
  {/if}
  {#if loading}<p class="meta">正在获取…</p>{/if}
  <Alert text={error} />
  {#if !finished && !loading}
    <button class="btn btn-secondary" type="button" onclick={() => run('status')}>刷新状态</button>
  {/if}
</main>
