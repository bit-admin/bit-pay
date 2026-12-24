// 请求学校一卡通服务器。openid 是凭证：不要写进日志或错误信息。
import { HOST } from '../shared/link.ts';
import { ApiError } from './errors.ts';

const UA = 'DingTalk';
const UPSTREAM_TIMEOUT_MS = 10000;

type Jar = Map<string, string>;

export interface Card {
  qrBase64: string | null;
  code: string | null;
  balance: string | null;
  fetchedAt: string;
}

/** 访问首页，建立会话（JSESSIONID）。openid 无效时，学校返回 200 和“校园卡绑定”页面 */
async function openHome(openid: string, jar: Jar, deadline: number): Promise<{ ok: boolean; html: string }> {
  const res = await fetchWithJar(`https://${HOST}/home/openHomePage?openid=${encodeURIComponent(openid)}`, jar, deadline);
  const html = await readText(res);
  if (html.includes('校园卡绑定')) {
    throw new ApiError(401, 'OPENID_INVALID', '一卡通链接已失效，请重新从钉钉复制');
  }
  return { ok: res.ok, html };
}

/** 确认 openid 有效，并返回便于用户辨认的信息 */
export async function fetchAccount(openid: string) {
  const { ok, html } = await openHome(openid, new Map(), Infinity);
  const account = parseHomeHtml(html);
  if (!ok || account.balance === null) {
    throw new ApiError(502, 'UPSTREAM_ERROR', '学校服务器返回了无法识别的内容，请稍后再试');
  }
  return account;
}

/** deadline：整个过程的截止时间（毫秒时间戳），默认只受单次请求超时限制 */
export async function fetchCard(openid: string, deadline = Infinity): Promise<Card> {
  const jar: Jar = new Map();
  await openHome(openid, jar, deadline);

  const res = await fetchWithJar(
    `https://${HOST}/virtualcard/openVirtualcard?openid=${encodeURIComponent(openid)}&displayflag=1&id=1`, jar, deadline);
  if (!res.ok) throw new ApiError(502, 'UPSTREAM_ERROR', `学校服务器返回错误（HTTP ${res.status}）`);

  const card = parseCardHtml(await readText(res));
  if (!card.qrBase64 && !card.code) {
    throw new ApiError(502, 'QR_NOT_FOUND', '没有获取到付款码，请稍后再试');
  }
  return { ...card, fetchedAt: new Date().toISOString() };
}

const unreachable = () => new ApiError(504, 'UPSTREAM_UNREACHABLE', '无法连接学校服务器（超时或网络错误）');

async function readText(res: Response): Promise<string> {
  return res.text().catch(() => { throw unreachable(); });
}

/** 手动处理 Cookie 和重定向（Workers 的 fetch 不会自动保存 Cookie），并且只访问学校域名 */
async function fetchWithJar(startUrl: string, jar: Jar, deadline: number, maxRedirects = 5): Promise<Response> {
  let current = startUrl;

  for (let i = 0; i <= maxRedirects; i++) {
    const headers = new Headers({ 'User-Agent': UA, Accept: 'text/html,*/*' });
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));

    let res: Response;
    try {
      res = await fetch(current, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(0, Math.min(UPSTREAM_TIMEOUT_MS, deadline - Date.now()))),
      });
    } catch {
      throw unreachable();
    }

    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0]!;
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }

    if (![301, 302, 303, 307, 308].includes(res.status)) return res;
    const location = res.headers.get('Location');
    if (!location) return res;
    const next = new URL(location, current);
    if (next.hostname !== HOST) {
      throw new ApiError(502, 'UPSTREAM_REDIRECT', '学校服务器重定向到了其他网站，可能需要重新登录');
    }
    current = next.href;
  }
  throw new ApiError(502, 'TOO_MANY_REDIRECTS', '重定向次数过多');
}

/** 首页：余额，以及姓名的最后一个字（如“*三”）。完整姓名和学号不会离开这个函数 */
export function parseHomeHtml(html: string): { balance: string | null; nameHint: string | null } {
  const balance = /余额[：:]\s*[￥¥]?\s*([0-9]+(?:\.[0-9]+)?)/.exec(html)?.[1] ?? null;
  const name = /<p class="mr5">([^<]*)<\/p>/.exec(html)?.[1]?.trim();
  const last = name ? Array.from(name).at(-1) : null;
  return { balance, nameHint: last ? `*${last}` : null };
}

/**
 * 付款页：只提取二维码、付款码内容和余额。
 * <input id="code"> 的值就是二维码图片里编码的字符串，两者任一存在即可。
 */
export function parseCardHtml(html: string): Omit<Card, 'fetchedAt'> {
  const qr = /data:image\/png;base64,([A-Za-z0-9+/=\s]+)/.exec(html);
  const code =
    /<input[^>]*\bid=["']code["'][^>]*\bvalue=["']([0-9A-Za-z]+)["']/i.exec(html) ??
    /<input[^>]*\bvalue=["']([0-9A-Za-z]+)["'][^>]*\bid=["']code["']/i.exec(html);
  const balance = /余额[：:]\s*([0-9.]+)\s*元/.exec(html);
  return {
    qrBase64: qr?.[1]?.replace(/\s/g, '') ?? null,
    code: code?.[1] ?? null,
    balance: balance?.[1] ?? null,
  };
}
