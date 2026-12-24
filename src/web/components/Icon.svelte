<script lang="ts">
  let { name, small = false }: { name: string; small?: boolean } = $props();
</script>

<svg class={['ic', small && 'ic-sm']} aria-hidden="true"><use href="#i-{name}" /></svg>
