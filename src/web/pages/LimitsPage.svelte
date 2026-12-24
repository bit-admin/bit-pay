<script lang="ts">
  import { onMount } from 'svelte';
  import { limitError, type Limits } from '../../shared/limits.ts';
  import Alert from '../components/Alert.svelte';
  import Icon from '../components/Icon.svelte';
  import { asFailure, call, needsNewLink } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { fetchLimitInfo, left, type LimitInfo } from '../lib/limits.ts';
  import { parseYuan, yuan, yuanInput } from '../lib/money.ts';
  import type { Session } from '../lib/session.ts';

  let { session }: { session: Session } = $props();
  let current = $state<LimitInfo | null>(null);
  const remaining = $derived(current && left(current));
  const previous = $derived(current?.previous ?? null);
  let perPayment = $state('');
  let perDay = $state('');
  let busy = $state(false);
  let error = $state('');
  let saved = $state(false);
  let alive = true;

  function fail(err: unknown) {
    const failure = asFailure(err);
    if (needsNewLink(failure.code)) app.signOut(failure.message);
    else error = failure.message;
  }

  async function load() {
    busy = true;
    error = '';
    try {
      const d = await fetchLimitInfo(session);
      if (!alive) return;
      current = d;
      perPayment = yuanInput(d.perPayment);
      perDay = yuanInput(d.perDay);
    } catch (err) {
      if (alive) fail(err);
    } finally {
      busy = false;
    }
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    update({ perPayment: parseYuan(perPayment), perDay: parseYuan(perDay) });
  }

  function restore({ perPayment: a, perDay: b }: Limits) {
    perPayment = yuanInput(a);
    perDay = yuanInput(b);
    update({ perPayment: a, perDay: b });
  }

  async function update(next: { perPayment: number | null; perDay: number | null }) {
    saved = false;
    error = limitError(next.perPayment, next.perDay);
    if (error) return;
    busy = true;
    try {
      const d = await call<Limits & { ok: true }>(
        '/api/limits/update', { credential: session.credential, ...next }, session.accessKey);
      if (!alive) return;
      current = { ...d, spentToday: current?.spentToday ?? null, previous: null };
      saved = true;
    } catch (err) {
      if (!alive) return;
      current = null; // 不确定是否已经生效，需要重新读取
      fail(err);
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    load();
    return () => { alive = false; };
  });
</script>

<div class="bar">
  <button class="icon-btn" type="button" aria-label="返回" onclick={() => app.back('/settings')}><Icon name="back" /></button>
  <span class="bar-title">付款码限额</span>
  <span class="spacer"></span>
</div>

{#if current}
  <div class="card">
    <div class="totals">
      <div><span>当前每次限额</span><strong>{yuan(current.perPayment)} <small>元</small></strong></div>
      <div><span>当前每天限额</span><strong>{yuan(current.perDay)} <small>元</small></strong></div>
    </div>
    {#if current.spentToday !== null}
      <p class="hint">今日已消费 {yuan(current.spentToday)} 元，剩余限额 {yuan(remaining ?? 0)} 元。</p>
    {/if}
  </div>

  {#if previous?.active}
    <div class="card"><p class="desc no-margin">限额分享正在进行，限额已临时调低。此时修改限额将导致该分享失效。</p></div>
  {:else if previous}
    <div class="card">
      <p class="desc">分享付款码时临时调低的限额尚未恢复。原限额为每次 {yuan(previous.perPayment)} 元，每天 {yuan(previous.perDay)} 元。</p>
      <button class="btn" type="button" disabled={busy} onclick={() => restore(previous)}>恢复原限额</button>
    </div>
  {/if}

  <form class="card" novalidate onsubmit={submit}>
    <label class="label" for="perPayment">新的每次限额</label>
    <div class="field"><input id="perPayment" type="text" inputmode="decimal" autocomplete="off" bind:value={perPayment} oninput={() => { saved = false; }}><label class="unit" for="perPayment">元</label></div>
    <label class="label" for="perDay">新的每天限额</label>
    <div class="field"><input id="perDay" type="text" inputmode="decimal" autocomplete="off" bind:value={perDay} oninput={() => { saved = false; }}><label class="unit" for="perDay">元</label></div>
    <p class="hint">每次最高 1000 元，每天最高 10000 元。</p>
    <Alert text={error} />
    {#if saved}<p class="hint success" role="status">修改成功，新限额已生效</p>{/if}
    <button class="btn gap-top" type="submit" disabled={busy}>{busy ? '正在修改…' : '修改限额'}</button>
  </form>
{:else if busy}
  <p class="meta center">正在获取…</p>
{:else}
  <Alert text={error} />
  <button class="btn btn-secondary" type="button" onclick={load}>重新获取当前限额</button>
{/if}

<p class="note"><Icon name="shield" small /><span>限额由学校系统执行，对钉钉中的付款码同样有效，不影响实体卡。分享付款码时，可以设置对方的累计消费上限，由本工具临时调低限额。请注意，限额无法保护已泄露的一卡通链接，因为持有链接的人同样可以修改限额。</span></p>
