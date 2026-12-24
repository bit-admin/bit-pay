<!-- 一个分享的状态和停止按钮；用于应用内的分享页，也用于独立的管理页 /m，因此不能读取保存的凭证 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { asFailure, call } from '../lib/api.ts';
  import { yuan } from '../lib/money.ts';
  import Alert from './Alert.svelte';

  interface Status {
    state: 'waiting' | 'active' | 'ended';
    endReason: string | null;
    createdAt: string;
    endsAt: string;
    openedAt: string | null;
    endedAt: string | null;
    codesUsed: number;
    maxCodes: number;
    capCents: number | null;
    restoreLimit: boolean;
    limitState: 'applied' | 'restored' | 'failed' | 'changed' | 'kept' | null;
  }

  let { id, token, onmissing, onremove }: {
    id: string;
    token: string;
    /** 服务器上已没有这个分享 */
    onmissing?: () => void;
    /** 提供时，分享结束后显示“移除记录” */
    onremove?: () => void;
  } = $props();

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

  let status = $state<Status | null>(null);
  let error = $state('');
  let finished = $state(false);
  let revoking = $state(false);
  let loading = $state(true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0; // 用来丢弃较早发出、较晚返回的结果
  const ended = $derived(status?.state === 'ended');

  const time = (iso: string) => new Date(iso).toLocaleString('zh-CN', { hour12: false });
  const stateText = (d: Status) => d.state === 'waiting' ? '等待对方打开' : d.state === 'active' ? '对方已打开'
    : REASONS[d.endReason ?? ''] ?? (d.openedAt ? '已结束：链接已过期' : '已过期：对方未在有效时间内打开');

  async function run(op: 'status' | 'revoke') {
    const mine = ++seq;
    clearTimeout(timer);
    revoking = op === 'revoke';
    try {
      const d = await call<unknown>(`/api/share/${op}`, { id, manageToken: token }) as Status;
      if (mine !== seq) return;
      status = d;
      error = '';
      finished = d.state === 'ended' && d.limitState !== 'applied'; // 限额恢复之前继续更新
    } catch (err) {
      if (mine !== seq) return;
      const failure = asFailure(err);
      error = op === 'revoke' && failure.code === 'NETWORK' ? '网络错误，分享可能尚未停止，请重试' : failure.message;
      if (failure.code === 'SHARE_NOT_FOUND') { finished = true; status = null; onmissing?.(); }
    }
    loading = false;
    revoking = false;
    if (!finished) timer = setTimeout(poll, POLL_MS);
  }

  function poll() {
    if (!document.hidden && !finished && !revoking) run('status');
  }

  onMount(() => {
    run('status');
    document.addEventListener('visibilitychange', poll);
    return () => {
      seq++;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  });
</script>

<section class="card">
  {#if status}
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
        <dt>有效至</dt><dd>{time(status.endsAt)}</dd>
      {/if}
    </dl>
    {#if !ended}
      <button class="btn btn-danger" type="button" disabled={revoking} onclick={() => run('revoke')}>立即停止分享</button>
    {/if}
    {#if !ended || status.endReason === 'revoked'}
      <p class="hint">停止分享后，已显示的付款码可能仍有约 1 分钟有效。</p>
    {/if}
  {:else if loading}
    <p class="meta center">正在获取…</p>
  {/if}
  <Alert text={error} />
  {#if error && !finished}
    <button class="btn btn-secondary" type="button" onclick={() => run('status')}>重试</button>
  {/if}
  {#if finished && onremove}
    <button class="btn btn-secondary" type="button" onclick={onremove}>移除记录</button>
  {/if}
</section>
