// 一卡通链接的校验；浏览器和 Worker 共用
export const HOST = 'dkykt.info.bit.edu.cn';
export const OPENID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const MAX_LINK_LENGTH = 2048;

export type LinkResult = { openid: string } | { code: string; message: string };

export function parseLink(input: string): LinkResult {
  const link = input.trim();
  if (!link) return { code: 'MISSING_LINK', message: '请先粘贴一卡通链接' };
  if (link.length > MAX_LINK_LENGTH) return { code: 'LINK_TOO_LONG', message: '链接过长' };
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return { code: 'INVALID_LINK', message: '这不是有效的链接' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { code: 'INVALID_LINK', message: '链接必须以 https:// 开头' };
  }
  if (url.hostname !== HOST) return { code: 'WRONG_HOST', message: `链接的域名必须是 ${HOST}` };
  const openid = url.searchParams.get('openid');
  if (!openid) return { code: 'MISSING_OPENID', message: '链接中没有 openid，请重新复制' };
  if (!OPENID_RE.test(openid)) return { code: 'INVALID_OPENID', message: 'openid 格式不正确，请重新复制' };
  return { openid };
}
