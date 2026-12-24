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

  const PERIODS = [[300, '5 分钟'], [900, '15 分钟'], [1800, '30 分钟'], [3600, '1 小时']] as const;
  const LONG_PERIODS = [[6 * 3600, '6 小时'], [86400, '1 天'], [3 * 86400, '3 天'], [7 * 86400, '7 天']] as const;

  let { session }: { session: Session } = $props();
  let validSeconds = $state(900);
  let codes = $state(1);
  let closeOnDrop = $state(false);
  let capped = $state(false);
  let cap = $state('30');
  let restoreLimit = $state(true);
  let busy = $state(false);
  let error = $state('');
  let result = $state<{ share: string; manage: string } | null>(null);

  let limits = $state<LimitInfo | null>(null);
  let extended = false;
  const long = $derived(LONG_PERIODS.some(([value]) => value === validSeconds));
  const periodText = $derived([...PERIODS, ...LONG_PERIODS].find(([value]) => value === validSeconds)![1]);
  // 链接的有效时间不能超过凭证
  const openedAt = Date.now();
  const tooLong = (value: number) => openedAt + value * 1000 > session.expiresAt;
  const credentialEnd = $derived(new Date(session.expiresAt).toLocaleString('zh-CN', { dateStyle: 'long', timeStyle: 'short' }));

  /** 从较短的时间改为较长时，采用建议的设置；之后仍可自行修改 */
  function pickLong() {
    if (extended) return;
    extended = true;
    codes = 1;
    capped = true;
  }

  const capCents = $derived(parseYuan(cap));
  const remaining = $derived(limits && left(limits));
  const warning = $derived(capped
    ? '分享期间，你本人使用付款码付款也会计入此上限。请仅分享给信任的人。'
    : limits
    ? `对方在有效期内可以使用你的余额付款，单次最多 ${yuan(limits.perPayment)} 元，每天累计最多 ${yuan(limits.perDay)} 元（即你的付款码限额）。请仅分享给信任的人。`
    : '对方在有效期内可以使用你的余额付款，金额仅受你的付款码限额限制。请仅分享给信任的人。');

  onMount(async () => {
    try {
      limits = await fetchLimitInfo(session);
    } catch { /* 读不到限额不影响分享，显示通用的提醒 */ }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const policy: SharePolicy = { validSeconds, maxCodes: codes, closeOnDrop: codes > 1 && closeOnDrop,
      capCents: capped ? capCents : null, restoreLimit: capped && restoreLimit };
    if (capped && (!capCents || capCents > MAX_PER_DAY)) { error = '请输入有效的累计消费上限，最多保留两位小数'; return; }
    if (Date.now() + policy.validSeconds * 1000 > session.expiresAt) {
      error = '你的凭证将在分享结束前到期，请先在设置中更换链接或有效期';
      return;
    }
    busy = true;
    try {
      const secret = randomBytes(16);
      const manage = randomBytes(16);
      const { id, iv, ct } = await encryptCredential(session.credential, policy, secret);
      await call('/api/share', { id, iv, ct, policy, manageHash: await sha256(manage) }, session.accessKey);
      const manageToken = b64u(manage);
      app.addShare({ id, token: manageToken, expiresAt: Date.now() + policy.validSeconds * 1000 });
      result = { share: `${location.origin}/s#${b64u(secret)}`, manage: `${location.origin}/m#${id}.${manageToken}` };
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
  <button class="icon-btn" type="button" aria-label="返回" onclick={() => app.back('/share')}><Icon name="back" /></button>
  <span class="bar-title">分享付款码</span>
  <span class="spacer"></span>
</div>

{#if result}
  <div class="card">
    <CopyField title="分享链接" value={result.share} copied="已复制分享链接，可以发送给对方"
               hint="请将此链接发送给对方，并提醒对方到达收银台后再点击显示。此链接只会显示一次。" />
    {#if 'share' in navigator}
      <button class="btn btn-secondary" type="button" onclick={send}><Icon name="share" />发送给对方</button>
    {/if}
    <CopyField title="管理链接" value={result.manage} copied="已复制管理链接，请勿发送给对方"
               hint={app.saved
                 ? '已保存在此设备，可在“分享”页面查看状态或停止分享。如需在其他设备上操作，请复制此链接；请勿发送给对方。'
                 : '用于查看状态或停止分享。关闭或刷新页面后无法找回，请自行保存；请勿发送给对方。'} />
    <button class="btn btn-secondary" type="button" onclick={() => app.go('/share', true)}>查看或停止分享</button>
    <button class="btn btn-secondary" type="button" onclick={() => { result = null; }}>创建新的分享</button>
  </div>
{:else}
  <form class="card" onsubmit={submit}>
    <p class="label" id="withinLabel">链接有效时间</p>
    <div class="choices" role="radiogroup" aria-labelledby="withinLabel">
      {#each PERIODS as [value, label] (value)}
        <label><input type="radio" name="within" {value} bind:group={validSeconds} onchange={() => { extended = false; }}><span>{label}</span></label>
      {/each}
    </div>
    <p class="hint">
      链接有效时间为 {periodText}，对方可在此期间随时获取付款码，{codes === 1 ? '仅限 1 个' : `最多 ${codes} 个`}。每个付款码显示后约 1 分钟内有效。
    </p>
    <details class="more">
      <summary>更多选项</summary>
      <p class="label" id="longLabel">延长有效时间</p>
      <div class="choices" role="radiogroup" aria-labelledby="longLabel">
        {#each LONG_PERIODS as [value, label] (value)}
          <label><input type="radio" name="within" {value} disabled={tooLong(value)} bind:group={validSeconds} onchange={pickLong}><span>{label}</span></label>
        {/each}
      </div>
      {#if tooLong(LONG_PERIODS.at(-1)![0])}
        <p class="hint">你的凭证将于 {credentialEnd} 到期，链接有效时间不能超过该时间。如需更长时间，请在设置中更换链接或有效期。</p>
      {/if}
      {#if long}
        <Alert text="有效时间较长，链接在到期前始终可用于付款。建议仅提供 1 个付款码，并限制对方的消费金额。如不再需要，请及时在“分享”页面停止分享。" />
      {/if}
      <div class="switch-row">
        <label for="codes">付款码数量<small>对方每次付款需要一个付款码，点击按钮后才会显示新的付款码</small></label>
        <select id="codes" bind:value={codes}>
          {#each [1, 2, 3, 5, 10] as n (n)}<option value={n}>{n}</option>{/each}
        </select>
      </div>
      {#if codes > 1}
        <div class="switch-row">
          <label for="closeOnDrop">对方付款后不再提供新的付款码<small>适用于仅需付款一次的情况。如需多次付款，例如分别购买餐食和饮料，请保持关闭</small></label>
          <span class="switch"><input id="closeOnDrop" type="checkbox" bind:checked={closeOnDrop}><span></span></span>
        </div>
      {/if}
    </details>
    <div class="switch-row">
      <label for="capped">限制对方的消费金额<small>对方获取付款码时，将临时调低你的付款码限额</small></label>
      <span class="switch"><input id="capped" type="checkbox" bind:checked={capped}><span></span></span>
    </div>
    {#if capped}
      <label class="label" for="cap">累计消费上限</label>
      <div class="field"><input id="cap" type="text" inputmode="decimal" autocomplete="off" bind:value={cap} oninput={() => { error = ''; }}><label class="unit" for="cap">元</label></div>
      <p class="hint">
        {#if limits && capCents && capCents > limits.perPayment}你的每次限额是 {yuan(limits.perPayment)} 元，对方单次付款不能超过该限额。{/if}
        {#if !long && remaining !== null && capCents && capCents > remaining}你今日的剩余消费限额为 {yuan(remaining)} 元，对方的实际消费不能超过该金额。{/if}
        此上限适用于全部付款的总和，而非单个付款码。例如，对方需要购买 25 元的餐食和 10 元的饮料，请填写 35。
        {#if long && codes > 1}该上限仅在首次显示付款码的当天有效，剩余的付款码次日起无法使用。{/if}
      </p>
      <div class="switch-row">
        <label for="restoreLimit">付款码过期后恢复原限额<small>{restoreLimit
          ? '每个付款码过期后自动恢复，最多尝试 3 次。如未成功，可在“付款码限额”中手动恢复'
          : '付款码过期后限额不会自动恢复，需在“付款码限额”中手动恢复'}</small></label>
        <span class="switch"><input id="restoreLimit" type="checkbox" bind:checked={restoreLimit}><span></span></span>
      </div>
    {/if}
    <Alert text={warning} />
    {#if error}<p class="hint error" role="alert">{error}</p>{/if}
    <button class="btn gap-top" type="submit" disabled={busy}>{busy ? '正在创建…' : '创建分享链接'}</button>
  </form>
{/if}
