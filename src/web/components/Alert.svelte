<script lang="ts">
  import Icon from './Icon.svelte';
  let { text }: { text: string } = $props();
</script>

{#if text}
  <div class="alert" role="alert"><Icon name="alert" /><span>{text}</span></div>
{/if}
