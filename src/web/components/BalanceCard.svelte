<!-- 余额和付款码限额。没有读取到的数字显示为“--”，位置始终保留，避免读取完成后推动下方按钮 -->
<script lang="ts">
  import { app } from '../lib/app.svelte.ts';
  import { left, type LimitInfo } from '../lib/limits.ts';
  import { yuan } from '../lib/money.ts';
  import Icon from './Icon.svelte';

  let { balance, limits }: { balance: string | null; limits: LimitInfo | null } = $props();
  const show = (cents: number | null | undefined) => (cents == null ? '--' : yuan(cents));
</script>

<div class="balance">
  <div class="balance-main"><span>余额</span><strong>{balance ?? '--'} <small>元</small></strong></div>
  <button class="quota" type="button" onclick={() => app.go('/limits')}>
    <span class="quota-limits">
      <span>每次消费限额<b>{show(limits?.perPayment)} <small>元</small></b></span>
      <span>每天消费限额<b>{show(limits?.perDay)} <small>元</small></b></span>
    </span>
    <span class="quota-left">
      <span>今日剩余消费限额 {show(limits && left(limits))} 元</span>
      <span class="quota-edit">修改限额<Icon name="next" small /></span>
    </span>
  </button>
</div>
