// 主应用的状态：登录信息和当前页面
import { clearSession, loadSession, removeLegacyLink, saveSession, type Session } from './session.ts';
import { loadShares, saveShares, type SavedShare } from './shares.ts';

export type Route = '/' | '/bills' | '/settings' | '/share' | '/share/new' | '/link' | '/limits' | '/install';
const ROUTES: readonly string[] = ['/', '/bills', '/settings', '/share', '/share/new', '/link', '/limits', '/install'];

// 浏览器禁止存储时，访问 localStorage 本身就会抛出异常
const store = (): Storage | null => {
  try { return localStorage; } catch { return null; }
};

class AppState {
  session = $state<Session | null>(null);
  saved = $state(false);
  /** 已创建的分享，新的在前；只有选择了“保存在此设备”才写入存储 */
  shares = $state.raw<SavedShare[]>([]);
  /** 显示在引导页顶部的说明，例如凭证已到期 */
  notice = $state('');
  route = $state<Route>('/');
  private depth = 0; // 本次打开后，应用内前进的次数

  constructor() {
    const s = store();
    if (s) {
      removeLegacyLink(s);
      const { session, expired } = loadSession(s);
      this.session = session;
      this.saved = session !== null;
      this.shares = loadShares(s);
      if (expired) this.notice = '保存的凭证已到期，请重新粘贴一卡通链接';
    }
    this.readRoute();
    // 主屏幕应用可能几天都不重新载入；回到付款码页面时更新到最新版本。未保存凭证时不能重新载入
    const loadedAt = Date.now();
    document.addEventListener('visibilitychange', () => {
      const stale = Date.now() - loadedAt > 12 * 3600 * 1000;
      if (stale && !document.hidden && navigator.onLine && this.saved && this.route === '/') location.reload();
    });
    addEventListener('popstate', () => { this.depth = Math.max(0, this.depth - 1); this.readRoute(); });
  }

  private readRoute() {
    this.route = ROUTES.includes(location.pathname) ? location.pathname as Route : '/';
  }

  go(route: Route, replace = false) {
    if (route !== location.pathname) {
      history[replace ? 'replaceState' : 'pushState'](null, '', route);
      if (!replace) this.depth++;
    }
    this.route = route;
    scrollTo(0, 0);
  }

  /** 返回上一页；直接打开此页面时去往 fallback */
  back(fallback: Route) {
    if (this.depth > 0) history.back();
    else this.go(fallback, true);
  }

  signIn(session: Session, save: boolean) {
    const s = store();
    if (s) clearSession(s);
    this.saved = Boolean(save && s && saveSession(s, session));
    if (this.saved) navigator.storage?.persist?.().catch(() => {}); // 请浏览器不要自动清除；拒绝也不影响使用
    if (s) saveShares(s, this.saved ? this.shares : []);
    this.session = session;
    this.notice = '';
    this.go('/', true);
  }

  /** 其他标签页也可能修改过，因此每次以存储中的内容为准 */
  private updateShares(change: (shares: SavedShare[]) => SavedShare[]) {
    const s = this.saved ? store() : null;
    this.shares = change(s ? loadShares(s) : this.shares);
    if (s) saveShares(s, this.shares);
  }

  addShare(share: SavedShare) {
    this.updateShares((all) => [share, ...all]);
  }

  removeShare(id: string) {
    this.updateShares((all) => all.filter((x) => x.id !== id));
  }

  /** 用户主动清除：同时删除分享记录 */
  forget() {
    this.shares = [];
    const s = store();
    if (s) saveShares(s, []);
    this.signOut();
  }

  /** 凭证失效时也会调用，此时保留分享记录，重新粘贴链接后仍可停止分享 */
  signOut(notice = '') {
    const s = store();
    if (s) clearSession(s);
    this.session = null;
    this.saved = false;
    this.notice = notice;
    this.go('/', true);
  }
}

export const app = new AppState();
