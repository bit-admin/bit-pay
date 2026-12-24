<script lang="ts">
  import { isApple, SHORTCUT_URL } from '../lib/device.ts';
  import Icon from './Icon.svelte';
</script>

{#if isApple}
  <a class="card link-card" href={SHORTCUT_URL} target="_blank" rel="noopener noreferrer">
    <span>获取 Apple 快捷指令<small>无需打开网页；iPhone 可在锁屏添加按钮，快速显示付款码</small></span>
    <Icon name="next" />
  </a>
{/if}
