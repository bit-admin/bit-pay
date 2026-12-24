<!-- 付款码页面上的限额提示；读取失败时不显示，不影响付款 -->
<script lang="ts">
  import { app } from '../lib/app.svelte.ts';
  import { left, type LimitInfo } from '../lib/limits.ts';
  import { yuan } from '../lib/money.ts';
  import Icon from './Icon.svelte';

  let { info }: { info: LimitInfo | null } = $props();
  const remaining = $derived(info && left(info));
</script>

{#if info}
  <button class="card link-card quota" type="button" onclick={() => app.go('/limits')}>
    <span>
      {remaining === null ? `每天限额 ¥${yuan(info.perDay)}` : `今天还可付 ¥${yuan(remaining)}`}
      <small>每次最多 ¥{yuan(info.perPayment)}{remaining === null ? '' : ` · 每天限额 ¥${yuan(info.perDay)}`}</small>
      {#if info.previous}<small class="text-danger">{info.previous.active ? '限额分享进行中，限额已临时调低' : '分享时调低了限额，点击恢复'}</small>{/if}
    </span>
    <Icon name="next" />
  </button>
{/if}
