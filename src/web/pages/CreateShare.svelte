<script lang="ts">
  import { onMount } from 'svelte';
  import { b64u, randomBytes, sha256 } from '../../shared/encoding.ts';
  import { MAX_PER_DAY } from '../../shared/limits.ts';
  import { encryptCredential, type SharePolicy } from '../../shared/share.ts';
  import Alert from '../components/Alert.svelte';
  import CopyField from '../components/CopyField.svelte';
  import Icon from '../components/Icon.svelte';
  import { asFailure, call, needsNewLink } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { fetchLimitInfo, left, type LimitInfo } from '../lib/limits.ts';
  import { parseYuan, yuan } from '../lib/money.ts';
  import type { Session } from '../lib/session.ts';

  let { session }: { session: Session } = $props();
  let openWithin = $state(900);
  let codes = $state(1);
  let closeOnDrop = $state(false);
  let capped = $state(false);
  let cap = $state('30');
  let restoreLimit = $state(true);
  let busy = $state(false);
  let error = $state('');
  let result = $state<{ share: string; manage: string } | null>(null);

  let limits = $state<LimitInfo | null>(null);
  const capCents = $derived(parseYuan(cap));
  const remaining = $derived(limits && left(limits));
  const warning = $derived(capped
    ? '你自己在分享期间用付款码付款，也会占用这个金额。请只分享给你信任的人。'
    : limits
    ? `对方在有效期内可以用你的余额付款，单次最多 ${yuan(limits.perPayment)} 元，每天合计最多 ${yuan(limits.perDay)} 元（你的付款码限额）。请只分享给你信任的人。`
    : '对方在有效期内可以用你的余额付款，金额只受你的付款码限额限制。请只分享给你信任的人。');

  onMount(async () => {
    try {
      limits = await fetchLimitInfo(session);
    } catch { /* 读不到限额不影响分享，显示通用的提醒 */ }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const policy: SharePolicy = { openWithin, sessionSeconds: codes * 60, maxCodes: codes, closeOnDrop: codes > 1 && closeOnDrop,
      capCents: capped ? capCents : null, restoreLimit: capped && restoreLimit };
    if (capped && (!capCents || capCents > MAX_PER_DAY)) { error = '请输入所有付款合计的最高金额，最多两位小数'; return; }
    if (Date.now() + (policy.openWithin + policy.sessionSeconds) * 1000 > session.expiresAt) {
      error = '你的凭证会在分享结束前到期，请先在设置中更换链接或有效期';
      return;
    }
    busy = true;
    try {
      const secret = randomBytes(16);
      const manage = randomBytes(16);
      const { id, iv, ct } = await encryptCredential(session.credential, policy, secret);
      await call('/api/share', { id, iv, ct, policy, manageHash: await sha256(manage) }, session.accessKey);
      result = { share: `${location.origin}/s#${b64u(secret)}`, manage: `${location.origin}/m#${id}.${b64u(manage)}` };
    } catch (err) {
      const failure = asFailure(err);
      if (needsNewLink(failure.code)) app.signOut(failure.message);
      else error = failure.message;
    } finally {
      busy = false;
    }
  }

  const send = () => navigator.share({ title: '付款码', url: result!.share }).catch(() => {});
</script>

<div class="bar">
  <button class="icon-btn" type="button" aria-label="返回" onclick={() => app.go('/', true)}><Icon name="back" /></button>
  <span class="bar-title">分享付款码</span>
  <span class="spacer"></span>
</div>

{#if result}
  <div class="card">
    <CopyField title="分享链接" value={result.share} copied="已复制分享链接，可以发给对方"
               hint="发给对方。请让对方到收银台前再点击显示。" />
    {#if 'share' in navigator}
      <button class="btn btn-secondary" type="button" onclick={send}><Icon name="share" />发送给对方</button>
    {/if}
    <CopyField title="管理链接" value={result.manage} copied="已复制管理链接，请自己保留"
               hint="自己保留，不要发给对方。可以查看状态或随时停止分享；离开本页后无法找回。" />
    <a class="btn btn-secondary" href={result.manage} target="_blank" rel="noopener">查看或停止分享</a>
    <button class="btn btn-secondary" type="button" onclick={() => { result = null; }}>再创建一个</button>
  </div>
{:else}
  <form class="card" onsubmit={submit}>
    <p class="desc">生成一个临时链接，对方点击按钮后可以看到你的付款码，但看不到你的一卡通链接和余额。</p>
    <p class="label" id="withinLabel">链接有效时间</p>
    <div class="choices" role="radiogroup" aria-labelledby="withinLabel">
      {#each [[300, '5 分钟'], [900, '15 分钟'], [1800, '30 分钟'], [3600, '1 小时']] as const as [value, label] (value)}
        <label><input type="radio" name="within" {value} bind:group={openWithin}><span>{label}</span></label>
      {/each}
    </div>
    <p class="hint">
      对方需在 {openWithin / 60} 分钟内点击显示，{codes === 1 ? '只能显示 1 个付款码。' : `之后约 ${codes} 分钟内最多显示 ${codes} 个付款码。`}
    </p>
    <details class="more">
      <summary>更多选项</summary>
      <div class="switch-row">
        <label for="codes">付款码个数<small>每个码约 1 分钟内有效，多个码会自动换新</small></label>
        <select id="codes" bind:value={codes}>
          {#each [1, 2, 3, 5, 10] as n (n)}<option value={n}>{n}</option>{/each}
        </select>
      </div>
      {#if codes > 1}
        <div class="switch-row">
          <label for="closeOnDrop">对方付款后不再显示新码<small>只想让对方付一次款时开启；如果要付多次，例如分别购买餐食和饮料，请保持关闭</small></label>
          <span class="switch"><input id="closeOnDrop" type="checkbox" bind:checked={closeOnDrop}><span></span></span>
        </div>
      {/if}
    </details>
    <div class="switch-row">
      <label for="capped">限制对方能花的金额<small>对方取码时临时调低你的付款码限额</small></label>
      <span class="switch"><input id="capped" type="checkbox" bind:checked={capped}><span></span></span>
    </div>
    {#if capped}
      <label class="label" for="cap">所有付款合计最多</label>
      <div class="field"><input id="cap" type="text" inputmode="decimal" autocomplete="off" bind:value={cap} oninput={() => { error = ''; }}><label class="unit" for="cap">元</label></div>
      <p class="hint">
        {#if limits && capCents && capCents > limits.perPayment}你的每次限额是 {yuan(limits.perPayment)} 元，对方单次不能超过它。{/if}
        {#if remaining !== null && capCents && capCents > remaining}你今天只剩 {yuan(remaining)} 元 可付，对方最多只能花这么多。{/if}
        这是总额，不是每个付款码的限额。例如让对方买 25 元的餐食和 10 元的饮料，请填 35。
      </p>
      <div class="switch-row">
        <label for="restoreLimit">结束后恢复原来的限额<small>{restoreLimit
          ? '最后一个付款码过期后自动恢复，最多尝试 3 次；没有成功时，可在付款码限额中手动恢复'
          : '限额会保持调低，直到你在付款码限额中恢复'}</small></label>
        <span class="switch"><input id="restoreLimit" type="checkbox" bind:checked={restoreLimit}><span></span></span>
      </div>
    {/if}
    <Alert text={warning} />
    {#if error}<p class="hint error" role="alert">{error}</p>{/if}
    <button class="btn gap-top" type="submit" disabled={busy}>{busy ? '正在创建…' : '创建分享链接'}</button>
  </form>
{/if}
