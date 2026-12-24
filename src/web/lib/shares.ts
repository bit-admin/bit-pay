// 已创建的分享：只保存管理用的信息（可以查看状态、停止分享），不保存能取码的分享链接
export interface SavedShare {
  id: string;
  token: string;
  expiresAt: number;
}

const KEY = 'bitpay.shares';
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
const KEEP_MS = 24 * 3600 * 1000; // 服务器在分享结束 24 小时后删除记录
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const valid = (s: any): s is SavedShare =>
  TOKEN_RE.test(s?.id) && TOKEN_RE.test(s?.token) && typeof s.expiresAt === 'number';

/** 读取保存的分享，新的在前；忽略损坏的内容和服务器已经删除的记录 */
export function loadShares(store: Store, now = Date.now()): SavedShare[] {
  try {
    const data = JSON.parse(store.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((s) => valid(s) && now < s.expiresAt + KEEP_MS) : [];
  } catch {
    return [];
  }
}

export function saveShares(store: Store, shares: SavedShare[]): void {
  try {
    if (shares.length) store.setItem(KEY, JSON.stringify(shares));
    else store.removeItem(KEY);
  } catch { /* 浏览器禁止存储时，只保留在内存中 */ }
}
