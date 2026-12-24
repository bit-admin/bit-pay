// 保存在浏览器里的登录信息。credential 是 Worker 加密的凭证，不含可读的 openid。
export interface Session {
  credential: string;
  expiresAt: number;
  nameHint: string | null;
  accessKey: string;
}

const KEY = 'bitpay.session';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** 读取保存的登录信息；损坏或已到期时顺便删除 */
export function loadSession(store: Store, now = Date.now()): { session: Session | null; expired: boolean } {
  let session: Session | null = null;
  try {
    const raw = store.getItem(KEY);
    if (raw === null) return { session: null, expired: false };
    const data = JSON.parse(raw);
    if (typeof data?.credential === 'string' && typeof data.expiresAt === 'number') {
      session = {
        credential: data.credential,
        expiresAt: data.expiresAt,
        nameHint: typeof data.nameHint === 'string' ? data.nameHint : null,
        accessKey: typeof data.accessKey === 'string' ? data.accessKey : '',
      };
    }
  } catch { /* 内容损坏或浏览器禁止存储 */ }
  if (session && now < session.expiresAt) return { session, expired: false };
  clearSession(store);
  return { session: null, expired: session !== null };
}

/** 返回是否真的保存成功（无痕模式等情况下可能失败） */
export function saveSession(store: Store, session: Session): boolean {
  try {
    store.setItem(KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

export function clearSession(store: Store): void {
  try {
    store.removeItem(KEY);
  } catch { /* 浏览器禁止存储时没有可删除的内容 */ }
}

/** 旧版网页的“记住链接”保存的是未加密的完整链接，直接删除 */
export function removeLegacyLink(store: Store): void {
  try {
    store.removeItem('bitpay.link');
    store.removeItem('bitpay.key');
  } catch { /* 同上 */ }
}
