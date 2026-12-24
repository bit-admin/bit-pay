<script lang="ts">
  import Icon from './components/Icon.svelte';
  import Sprite from './components/Sprite.svelte';
  import { app, type Route } from './lib/app.svelte.ts';
  import Bills from './pages/Bills.svelte';
  import CreateShare from './pages/CreateShare.svelte';
  import InstallPage from './pages/InstallPage.svelte';
  import LimitsPage from './pages/LimitsPage.svelte';
  import Onboarding from './pages/Onboarding.svelte';
  import Pay from './pages/Pay.svelte';
  import Shares from './pages/Shares.svelte';
  import Settings from './pages/Settings.svelte';

  const TABS: { route: Route; icon: string; label: string }[] = [
    { route: '/', icon: 'qr', label: '付款码' },
    { route: '/share', icon: 'share', label: '分享' },
    { route: '/bills', icon: 'list', label: '账单' },
    { route: '/settings', icon: 'settings', label: '设置' },
  ];
  const tabs = $derived(app.session !== null && TABS.some((t) => t.route === app.route));

  function open(e: MouseEvent, route: Route) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    app.go(route);
  }
</script>

<Sprite />
<main class={{ 'with-tabs': tabs }}>
  {#if app.route === '/install'}
    <InstallPage />
  {:else if !app.session || app.route === '/link'}
    <Onboarding />
  {:else if app.route === '/bills'}
    <Bills session={app.session} />
  {:else if app.route === '/settings'}
    <Settings session={app.session} />
  {:else if app.route === '/limits'}
    <LimitsPage session={app.session} />
  {:else if app.route === '/share'}
    <Shares />
  {:else if app.route === '/share/new'}
    <CreateShare session={app.session} />
  {:else}
    <Pay session={app.session} />
  {/if}
</main>

{#if tabs}
  <nav class="tabs" aria-label="主导航">
    {#each TABS as t (t.route)}
      <a href={t.route} aria-current={app.route === t.route ? 'page' : undefined} onclick={(e) => open(e, t.route)}>
        <Icon name={t.icon} />{t.label}
      </a>
    {/each}
  </nav>
{/if}
