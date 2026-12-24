<script lang="ts">
  import { onMount } from 'svelte';
  import { addMonths, monthRange, rangeError, today } from '../../shared/dates.ts';
  import Alert from '../components/Alert.svelte';
  import Icon from '../components/Icon.svelte';
  import { asFailure, call, needsNewLink } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { yuan } from '../lib/money.ts';
  import type { Session } from '../lib/session.ts';

  interface Item { id: string; merchant: string; type: string; cents: number; time: string }
  type Filter = 'all' | 'out' | 'in';

  let { session }: { session: Session } = $props();
  const thisMonth = today().slice(0, 7);
  let month = $state(thisMonth);
  let custom = $state(false);
  let from = $state(monthRange(thisMonth).from);
  let to = $state(monthRange(thisMonth).to);
  let filter = $state<Filter>('all');
  let items = $state<Item[] | null>(null);
  let complete = $state(true);
  let loading = $state(false);
  let error = $state('');
  let seq = 0; // 快速切换月份时，丢弃较早请求的结果

  /** 按键分组，保持原有顺序（Object.groupBy 在较旧的手机浏览器里不可用） */
  function groupBy(list: Item[], key: (t: Item) => string): [string, Item[]][] {
    const groups = new Map<string, Item[]>();
    for (const t of list) {
      const group = groups.get(key(t));
      if (group) group.push(t);
      else groups.set(key(t), [t]);
    }
    return [...groups];
  }
  const sum = (list: Item[]) => list.reduce((n, t) => n + t.cents, 0);
  const spent = $derived((items ?? []).filter((t) => t.cents < 0));
  const received = $derived((items ?? []).filter((t) => t.cents > 0));
  const shown = $derived(filter === 'out' ? spent : filter === 'in' ? received : items ?? []);
  const days = $derived(groupBy(shown, (t) => t.time.slice(0, 10)));
  const merchants = $derived(
    groupBy(spent, (t) => t.merchant)
      .map(([name, list]) => ({ name, count: list.length, cents: sum(list) }))
      .sort((a, b) => a.cents - b.cents).slice(0, 5));

  async function load() {
    const mine = ++seq;
    items = null;
    loading = false;
    error = rangeError(from, to);
    if (error) return;
    loading = true;
    try {
      const d = await call<{ items: Item[]; complete: boolean }>(
        '/api/transactions', { credential: session.credential, from, to }, session.accessKey);
      if (mine !== seq) return;
      items = d.items;
      complete = d.complete;
    } catch (err) {
      if (mine !== seq) return;
      const failure = asFailure(err);
      if (needsNewLink(failure.code)) { app.signOut(failure.message); return; }
      error = failure.message;
    } finally {
      if (mine === seq) loading = false;
    }
  }

  function showMonth(next: string) {
    month = next;
    ({ from, to } = monthRange(next));
    load();
  }

  function toggleCustom() {
    custom = !custom;
    if (!custom) showMonth(month);
  }

  const dayLabel = (date: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString('zh-CN', { timeZone: 'UTC', month: 'long', day: 'numeric', weekday: 'short' });

  onMount(() => {
    load();
    return () => { seq++; }; // 离开页面后忽略未完成的请求
  });
</script>

<h1 class="page-title">账单</h1>

{#if custom}
  <form class="card" onsubmit={(e) => { e.preventDefault(); load(); }}>
    <div class="dates">
      <div><label class="label" for="from">起始日期</label><input id="from" type="date" max={today()} bind:value={from}></div>
      <div><label class="label" for="to">截止日期</label><input id="to" type="date" max={today()} bind:value={to}></div>
    </div>
    <button class="btn btn-secondary" type="submit" disabled={loading}>查询</button>
    <div class="center"><button class="text-btn" type="button" onclick={toggleCustom}>按月查看</button></div>
  </form>
{:else}
  <div class="month">
    <button class="icon-btn" type="button" aria-label="上个月" onclick={() => showMonth(addMonths(month, -1))}><Icon name="back" /></button>
    <strong>{month.slice(0, 4)} 年 {Number(month.slice(5))} 月</strong>
    <button class="icon-btn" type="button" aria-label="下个月" disabled={month >= thisMonth} onclick={() => showMonth(addMonths(month, 1))}><Icon name="next" /></button>
  </div>
{/if}

{#if error}
  <Alert text={error} />
  {#if !custom}<button class="btn btn-secondary" type="button" onclick={load}>重试</button>{/if}
{:else if loading}
  <p class="meta center">正在获取…</p>
{:else if items}
  <div class="card">
    <div class="totals">
      <div><span>支出 · {spent.length} 笔</span><strong>{yuan(sum(spent))} <small>元</small></strong></div>
      <div><span>收入 · {received.length} 笔</span><strong>{yuan(sum(received))} <small>元</small></strong></div>
    </div>
  </div>

  {#if merchants.length > 1}
    <div class="card">
      <p class="card-title">支出最多的商户</p>
      <dl class="rows">
        {#each merchants as m (m.name)}<dt>{m.name} · {m.count} 笔</dt><dd>{yuan(m.cents)} 元</dd>{/each}
      </dl>
    </div>
  {/if}

  {#if items.length}
    <div class="choices three" role="radiogroup" aria-label="筛选">
      {#each [['all', '全部'], ['out', '支出'], ['in', '收入']] as const as [value, label] (value)}
        <label><input type="radio" name="filter" {value} bind:group={filter}><span>{label}</span></label>
      {/each}
    </div>
  {/if}

  {#if !complete}<Alert text="单日记录过多，学校服务器未返回全部记录，以上统计可能不完整。" />{/if}
  {#each days as [date, list] (date)}
    <h2 class="day">{dayLabel(date)}</h2>
    <ul class="txs">
      {#each list as t, i (`${t.id}-${i}`)}
        <li>
          <span>{t.merchant}<small>{t.time.slice(11, 16)} · {t.type}</small></span>
          <b class={{ in: t.cents > 0 }}>{t.cents > 0 ? '+' : '-'}{yuan(t.cents)}</b>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="meta center">暂无记录</p>
  {/each}
{/if}

{#if !custom}
  <div class="center"><button class="text-btn" type="button" onclick={toggleCustom}>自定义日期</button></div>
{/if}
