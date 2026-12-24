// 主应用的状态：登录信息和当前页面
import { clearSession, loadSession, removeLegacyLink, saveSession, type Session } from './session.ts';

export type Route = '/' | '/bills' | '/settings' | '/share' | '/link' | '/limits';
const ROUTES: readonly string[] = ['/', '/bills', '/settings', '/share', '/link', '/limits'];

// 浏览器禁止存储时，访问 localStorage 本身就会抛出异常
const store = (): Storage | null => {
  try { return localStorage; } catch { return null; }
};

class AppState {
  session = $state<Session | null>(null);
  saved = $state(false);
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
      if (expired) this.notice = '保存的凭证已到期，请重新粘贴一卡通链接';
    }
    this.readRoute();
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
    this.session = session;
    this.notice = '';
    this.go('/', true);
  }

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
