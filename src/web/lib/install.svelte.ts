// 把网页安装为应用。Chrome、Edge 等浏览器会提供安装窗口；Safari 没有这个接口，只能显示步骤
interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

export const isIos = /iPhone|iPad/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1); // iPad 默认自称 Macintosh
export const isMac = !isIos && navigator.userAgent.includes('Macintosh');

class Install {
  /** 是否已经作为应用打开 */
  installed = $state(matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
  private event = $state.raw<InstallPromptEvent | null>(null);
  readonly canPrompt = $derived(this.event !== null);

  constructor() {
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // 不自动弹出，由页面上的按钮触发
      this.event = e as InstallPromptEvent;
    });
    addEventListener('appinstalled', () => { this.event = null; this.installed = true; });
  }

  async prompt() {
    const event = this.event;
    this.event = null; // 每个事件只能使用一次；取消后浏览器会在合适的时候再次提供
    await event?.prompt();
  }
}

export const install = new Install();
