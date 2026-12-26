<!-- 引导页：第一次使用、没有保存凭证，或在设置里更换链接时显示 -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { parseLink, SIGN_IN_URL } from '../../shared/link.ts';
  import { DEFAULT_VALIDITY_DAYS, UNSAVED_VALIDITY_DAYS, VALIDITY_DAYS } from '../../shared/validity.ts';
  import Alert from '../components/Alert.svelte';
  import Brand from '../components/Brand.svelte';
  import Icon from '../components/Icon.svelte';
  import InstallCard from '../components/InstallCard.svelte';
  import ShortcutCard from '../components/ShortcutCard.svelte';
  import { asFailure, call } from '../lib/api.ts';
  import { app } from '../lib/app.svelte.ts';
  import { install, isIos } from '../lib/install.svelte.ts';

  const replacing = app.session !== null;
  let source = $state<'dingtalk' | 'browser'>('dingtalk');
  let link = $state('');
  let linkError = $state('');
  let save = $state(true);
  let days = $state<number>(DEFAULT_VALIDITY_DAYS);
  let needsKey = $state(false);
  let accessKey = $state(app.session?.accessKey ?? '');
  let showKey = $state(false);
  let busy = $state(false);
  let error = $state('');
  let input: HTMLInputElement;

  onMount(async () => {
    try {
      needsKey = (await (await fetch('/api/config')).json() as { needsKey: boolean }).needsKey;
    } catch { /* 提交时若返回 UNAUTHORIZED，也会显示密钥输入框 */ }
  });

  function check(): boolean {
    const result = parseLink(link);
    linkError = 'code' in result ? result.message : '';
    return !linkError;
  }

  async function paste() {
    try {
      link = (await navigator.clipboard.readText()).trim();
      if (link) check();
    } catch {
      input.focus();
      linkError = '无法读取剪贴板，请长按输入框手动粘贴';
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (!check()) return;
    if (needsKey && !accessKey) { error = '请输入访问密钥'; return; }
    busy = true;
    try {
      const d = await call<{ credential: string; expiresAt: number; nameHint: string | null }>(
        '/api/credential', { link: link.trim(), days: save ? days : UNSAVED_VALIDITY_DAYS }, accessKey);
      app.signIn({ credential: d.credential, expiresAt: d.expiresAt, nameHint: d.nameHint, accessKey }, save);
    } catch (err) {
      const failure = asFailure(err);
      if (failure.code === 'UNAUTHORIZED') needsKey = true;
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

{#if replacing}
  <div class="bar">
    <button class="icon-btn" type="button" aria-label="返回" onclick={() => app.go('/settings', true)}><Icon name="back" /></button>
    <span class="bar-title">更换链接或有效期</span>
    <span class="spacer"></span>
  </div>
{:else}
  <Brand title="BIT 付款码" />
  {#if app.notice}<div class="card"><Alert text={app.notice} /></div>{/if}
  <!-- 主屏幕应用与 Safari 的数据相互独立，先添加可以少粘贴一次链接 -->
  {#if isIos && !install.installed}<InstallCard hint="建议先添加，再从主屏幕打开并粘贴链接" />{/if}
{/if}

<div class="card">
  <p class="card-title" id="sourceLabel">获取链接</p>
  <div class="choices two" role="radiogroup" aria-labelledby="sourceLabel">
    <label><input type="radio" name="source" value="dingtalk" bind:group={source}><span>从钉钉复制</span></label>
    <label><input type="radio" name="source" value="browser" bind:group={source}><span>在浏览器登录</span></label>
  </div>
  {#if source === 'dingtalk'}
    <ol class="steps">
      <li><span class="num">1</span>打开钉钉，进入“一卡通”</li>
      <li><span class="num">2</span><span>点击右上角 <span class="chip"><Icon name="more" small /></span></span></li>
      <li><span class="num">3</span>选择“复制链接”，粘贴到下方</li>
    </ol>
  {:else}
    <ol class="steps">
      <li><span class="num">1</span>打开学校登录页，登录统一身份认证</li>
      <li><span class="num">2</span>等待跳转，直到显示一卡通首页</li>
      <li><span class="num">3</span>复制地址栏中的完整链接，粘贴到下方</li>
    </ol>
    <a class="btn btn-secondary gap-top" href={SIGN_IN_URL} target="_blank" rel="noopener noreferrer">打开学校登录页</a>
    <p class="hint">登录在学校网站上进行，本站无法获取你的密码。</p>
  {/if}
</div>

<form class="card" novalidate onsubmit={submit}>
  <label class="label" for="link">一卡通链接</label>
  <div class={['field', linkError && 'invalid']}>
    <Icon name="link" />
    <input id="link" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
           placeholder="https://dkykt.info.bit.edu.cn/…" bind:value={link} bind:this={input}
           oninput={() => { if (link.trim()) check(); else linkError = ''; }}>
    <button type="button" class="field-btn" aria-label="从剪贴板粘贴" onclick={paste}><Icon name="paste" /></button>
  </div>
  {#if linkError}<p class="hint error" role="alert">{linkError}</p>{/if}

  {#if needsKey}
    <label class="label" for="key">访问密钥</label>
    <div class="field">
      <Icon name="lock" />
      <input id="key" type={showKey ? 'text' : 'password'} autocomplete="off" autocapitalize="off" spellcheck="false"
             placeholder="部署者设置的密钥" bind:value={accessKey}>
      <button type="button" class="field-btn" aria-label="显示或隐藏密钥" onclick={() => { showKey = !showKey; }}>
        <Icon name={showKey ? 'eye-off' : 'eye'} />
      </button>
    </div>
  {/if}

  <div class="switch-row">
    <label for="save">保存在此设备<small>{save ? '下次打开时直接显示付款码，可在设置中清除' : '每次打开或刷新页面都需要重新粘贴链接'}</small></label>
    <span class="switch"><input id="save" type="checkbox" bind:checked={save}><span></span></span>
  </div>

  {#if save}
    <p class="label" id="daysLabel">保存期限</p>
    <div class="choices five" role="radiogroup" aria-labelledby="daysLabel">
      {#each VALIDITY_DAYS as d (d)}
        <label><input type="radio" name="days" value={d} bind:group={days}><span>{d === 365 ? '1 年' : `${d} 天`}</span></label>
      {/each}
    </div>
    <p class="hint">使用公用电脑或他人设备时，请关闭上方选项。</p>
  {/if}

  <Alert text={error} />
  <button class="btn gap-top" type="submit" disabled={busy}>{busy ? '正在验证…' : '显示付款码'}</button>
</form>

{#if !replacing}<ShortcutCard />{/if}
<p class="note"><Icon name="shield" small /><span>一卡通链接相当于你的付款凭证，任何持有链接的人都可以使用你的余额。本站仅在处理你的请求时使用该凭证；浏览器中保存的是加密后的凭证，而非链接本身。请仅使用你信任的部署。</span></p>
