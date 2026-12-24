<!-- 能直接安装时点击即安装，否则打开步骤说明。已安装时，只在 iPhone、iPad 上保留锁屏入口的说明 -->
<script lang="ts">
  import { app } from '../lib/app.svelte.ts';
  import { install, isIos } from '../lib/install.svelte.ts';
  import Icon from './Icon.svelte';

  let { hint }: { hint: string } = $props();
</script>

{#if !install.installed}
  <button class="card link-card" type="button" onclick={() => install.canPrompt ? install.prompt() : app.go('/install')}>
    <span>添加到主屏幕<small>{hint}</small></span>
    <Icon name="next" />
  </button>
{:else if isIos}
  <button class="card link-card" type="button" onclick={() => app.go('/install')}>
    <span>添加锁屏入口<small>通过快捷指令，从锁屏或控制中心打开本应用</small></span>
    <Icon name="next" />
  </button>
{/if}
