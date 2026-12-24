<script lang="ts">
  import CopyField from '../components/CopyField.svelte';
  import Icon from '../components/Icon.svelte';
  import ShortcutCard from '../components/ShortcutCard.svelte';
  import { app } from '../lib/app.svelte.ts';
  import { install, isIos, isMac } from '../lib/install.svelte.ts';
</script>

<div class="bar">
  <button class="icon-btn" type="button" aria-label="返回" onclick={() => app.back(app.session ? '/settings' : '/')}><Icon name="back" /></button>
  <span class="bar-title">{install.installed ? '添加锁屏入口' : '添加到主屏幕'}</span>
  <span class="spacer"></span>
</div>

{#if !install.installed}
  <div class="card">
    <p class="card-title">添加到{isMac ? '程序坞' : '主屏幕'}</p>
    {#if install.canPrompt}
      <p class="desc">添加后，可以像普通应用一样打开付款码。</p>
      <button class="btn" type="button" onclick={() => install.prompt()}>立即添加</button>
    {:else if isIos}
      <ol class="steps">
        <li><span class="num">1</span><span>在 Safari 中打开本页面，轻点“共享”按钮 <span class="chip"><Icon name="share" small /></span>。如未显示，请先轻点“页面菜单”或“更多”</span></li>
        <li><span class="num">2</span><span>轻点“添加到主屏幕”</span></li>
        <li><span class="num">3</span><span>打开“作为网页 App 打开”，然后轻点“添加”</span></li>
        <li><span class="num">4</span><span>从主屏幕打开，并粘贴一卡通链接</span></li>
      </ol>
      <p class="hint">主屏幕应用与 Safari 的数据相互独立，因此需要重新粘贴一次链接。Safari 可能会清除超过 7 天未访问的网站数据，添加到主屏幕可以避免此问题。</p>
    {:else if isMac}
      <ol class="steps">
        <li><span class="num">1</span><span>在 Safari 中打开本页面</span></li>
        <li><span class="num">2</span><span>在菜单栏中选择“文件”→“添加到程序坞”</span></li>
      </ol>
      <p class="hint">使用 Chrome 或 Edge 时，也可以通过地址栏右侧的安装按钮添加。</p>
    {:else}
      <ol class="steps">
        <li><span class="num">1</span><span>使用 Chrome、Edge 等浏览器打开本页面</span></li>
        <li><span class="num">2</span><span>在浏览器菜单中选择“添加到主屏幕”或“安装应用”</span></li>
      </ol>
      <p class="hint">微信、钉钉等应用的内置浏览器通常不支持此功能。</p>
    {/if}
  </div>
{/if}

{#if isIos}
  <div class="card">
    <p class="card-title">从锁屏打开本应用</p>
    <ol class="steps">
      {#if !install.installed}<li><span class="num">1</span><span>按照上述步骤，将本应用添加到主屏幕</span></li>{/if}
      <li><span class="num">{install.installed ? 1 : 2}</span><span>在“快捷指令”中新建快捷指令，添加“打开 URL”操作，并填写以下地址</span></li>
    </ol>
    <CopyField title="应用地址" value={`webapp://${location.host}`} copied="已复制应用地址" hint="需要 iOS 27 或更新版本；较早的系统可能无法打开。" />
    <ol class="steps gap-top">
      <li><span class="num">{install.installed ? 2 : 3}</span><span>将该快捷指令添加到锁屏、控制中心、操作按钮或轻点背面</span></li>
    </ol>
  </div>
  <p class="note"><Icon name="shield" small /><span>上述快捷指令用于打开本应用，可以使用账单、分享等全部功能。如只需显示付款码，也可以使用以下快捷指令，它直接向学校服务器请求付款码，不经过本应用。</span></p>
  <div class="gap-top"><ShortcutCard /></div>
{/if}
