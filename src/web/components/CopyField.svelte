<script lang="ts">
  import Icon from './Icon.svelte';
  let { title, value, hint, copied }: { title: string; value: string; hint: string; copied: string } = $props();

  const id = $props.id();
  let input: HTMLInputElement;
  let state = $state<'idle' | 'copied' | 'failed'>('idle');
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(value);
      state = 'copied';
      timer = setTimeout(() => { state = 'idle'; }, 2000);
    } catch {
      input.focus();
      input.select();
      state = 'failed';
    }
  }
</script>

<div class="link-block">
  <label class="label" for={id}>{title}</label>
  <div class="field">
    <Icon name="link" />
    <input {id} type="text" readonly {value} bind:this={input}>
    <button type="button" class={['field-btn', state === 'copied' && 'copied']} aria-label="复制{title}" onclick={copy}>
      <Icon name={state === 'copied' ? 'check' : 'copy'} />
    </button>
  </div>
  <p class="hint" role="status">{state === 'copied' ? copied : state === 'failed' ? '无法自动复制，请长按链接手动复制' : hint}</p>
</div>
