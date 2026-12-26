// 请求学校一卡通服务器。openid 是凭证：不要写进日志或错误信息。
import { addDays, daysBetween, today } from '../shared/dates.ts';
import type { Limits } from '../shared/limits.ts';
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
  /** 学校会话；不要返回给浏览器 */
  jar: Jar;
}

/** 访问首页，建立会话（JSESSIONID）。openid 无效时，学校返回 200 和“校园卡绑定”或“页面错误（认证错误）”页面 */
async function openHome(openid: string, jar: Jar, deadline: number): Promise<{ ok: boolean; html: string }> {
  const res = await fetchWithJar(`https://${HOST}/home/openHomePage?openid=${encodeURIComponent(openid)}`, jar, deadline);
  const html = await readText(res);
  // 只写着“页面出错了”的错误页也可能是学校的临时故障，这里不算失效：否则网页会删除保存的凭证
  if (html.includes('校园卡绑定') || (html.includes('页面错误') && html.includes('认证错误'))) {
    throw new ApiError(401, 'OPENID_INVALID', '一卡通链接已失效，请重新从钉钉复制');
  }
  return { ok: res.ok, html };
}

export interface SchoolSession {
  openid: string;
  jar: Jar;
  deadline: number;
}

export async function openSession(openid: string, deadline = Infinity): Promise<SchoolSession> {
  const jar: Jar = new Map();
  await openHome(openid, jar, deadline);
  return { openid, jar, deadline };
}

/** 确认 openid 有效，并返回便于用户辨认的信息 */
export async function fetchAccount(openid: string) {
  const { ok, html } = await openHome(openid, new Map(), Infinity);
  // 刚粘贴的链接没有凭证可丢，任何错误页都先当作链接有问题
  if (html.includes('页面错误')) {
    throw new ApiError(401, 'OPENID_INVALID', '学校服务器不认可这个链接，请重新从钉钉复制；如果仍然失败，请稍后重试');
  }
  const account = parseHomeHtml(html);
  if (!ok || account.balance === null) {
    throw new ApiError(502, 'UPSTREAM_ERROR', '学校服务器返回了无法识别的内容，请稍后重试');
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
    throw new ApiError(502, 'QR_NOT_FOUND', '未能获取付款码，请稍后重试');
  }
  return { ...card, fetchedAt: new Date().toISOString(), jar };
}

const unreachable = () => new ApiError(504, 'UPSTREAM_UNREACHABLE', '无法连接学校服务器（超时或网络错误）');

async function readText(res: Response): Promise<string> {
  return res.text().catch(() => { throw unreachable(); });
}

/** 发送一个请求并保存 Cookie（Workers 的 fetch 不会自动保存）；不跟随重定向 */
async function send(url: string, jar: Jar, deadline: number, json?: unknown): Promise<Response> {
  const headers = new Headers({ 'User-Agent': UA, Accept: json === undefined ? 'text/html,*/*' : 'application/json' });
  if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  if (json !== undefined) headers.set('Content-Type', 'application/json');

  let res: Response;
  try {
    res = await fetch(url, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(Math.max(0, Math.min(UPSTREAM_TIMEOUT_MS, deadline - Date.now()))),
      ...(json !== undefined && { method: 'POST', body: JSON.stringify(json) }),
    });
  } catch {
    throw unreachable();
  }

  for (const cookie of res.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0]!;
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return res;
}

/** 请求页面，手动跟随重定向，并且只访问学校域名 */
async function fetchWithJar(startUrl: string, jar: Jar, deadline: number, maxRedirects = 5): Promise<Response> {
  let current = startUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    const res = await send(current, jar, deadline);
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

/** 请求学校的 JSON 接口。会话失效时学校返回重定向，这里一律视为错误 */
async function fetchJson(url: string, jar: Jar, json?: unknown, deadline = Infinity): Promise<any> {
  const res = await send(url, jar, deadline, json);
  const text = await readText(res);
  let data: any = null;
  try { data = JSON.parse(text); } catch { /* 下面统一处理 */ }
  if (!res.ok || data?.success !== true) {
    throw new ApiError(502, 'UPSTREAM_ERROR', '学校服务器未返回有效结果，请稍后重试');
  }
  return data.resultData;
}

export type PayStatus =
  | { status: 'paid'; cents: number | null }
  | { status: 'unused' | 'expired' }
  | { status: 'failed'; message: string };

/** 状态码来自学校的 qrcode.js：1 成功，2 已使用，3 过期，4 非法，5 未使用，6 余额不足，7 其它异常 */
export async function fetchPayStatus(openid: string, code: string, jar: Jar): Promise<PayStatus> {
  const data = await fetchJson(
    `https://${HOST}/virtualcard/queryOrderStatus?paycode=${encodeURIComponent(code)}&openid=${encodeURIComponent(openid)}`, jar);
  switch (String(data?.status)) {
    case '1': {
      const cents = /^-?\d{1,9}$/.test(String(data.txamt)) ? Math.abs(Number(data.txamt)) : null; // 单位是分
      return { status: 'paid', cents };
    }
    case '2': return { status: 'failed', message: '付款码已使用，请在账单中核对' };
    case '3': return { status: 'expired' };
    case '4': return { status: 'failed', message: '付款码无效' };
    case '5': return { status: 'unused' };
    case '6': return { status: 'failed', message: '余额不足' };
    default: return { status: 'failed', message: '付款失败，请在账单中核对' };
  }
}

export interface Transaction {
  id: string;
  merchant: string;
  type: string;
  /** 支出为负，收入为正；单位是分 */
  cents: number;
  /** 北京时间，YYYY-MM-DD HH:mm:ss */
  time: string;
}

const MAX_ROWS = 100; // 学校一次最多返回 100 条（最新的），而且不提示

async function queryRows({ openid, jar, deadline }: SchoolSession, beginDate: string, endDate: string): Promise<any[]> {
  const rows = await fetchJson(
    `https://${HOST}/selftrade/queryCardSelfTradeList?openid=${encodeURIComponent(openid)}`, jar,
    { beginDate, endDate, tradeType: '-1', openid, idserialOther: '', chooseZH: '1' }, deadline) ?? [];
  if (!Array.isArray(rows)) throw new ApiError(502, 'UPSTREAM_ERROR', '学校服务器未返回有效结果，请稍后重试');
  return rows;
}

/** 今天用付款码花了多少（分）。1250 是“虚拟卡被扫支付”；假定实体卡消费不占用付款码的每天限额 */
export async function spentToday(session: SchoolSession): Promise<number> {
  const day = today();
  return (await queryRows(session, day, day)).reduce((sum: number, row) => {
    const cents = String(row?.txcode) === '1250' ? parseTransaction(row)?.cents ?? 0 : 0;
    return cents < 0 ? sum - cents : sum;
  }, 0);
}

/** 查询流水，按时间从新到旧。调用前须检查日期范围 */
export async function fetchTransactions(openid: string, from: string, to: string) {
  const session = await openSession(openid);
  let complete = true;

  const query = async (beginDate: string, endDate: string): Promise<any[]> => {
    const rows = await queryRows(session, beginDate, endDate);
    if (rows.length < MAX_ROWS) return rows;
    const days = daysBetween(beginDate, endDate);
    if (days === 0) { complete = false; return rows; }
    // 达到上限说明可能不完整：分成两段分别查询
    const middle = addDays(beginDate, Math.floor(days / 2));
    return [...await query(addDays(middle, 1), endDate), ...await query(beginDate, middle)];
  };

  const items = (await query(from, to)).map(parseTransaction).filter((t) => t !== null);
  return { items: items.sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0)), complete };
}

function parseTransaction(row: any): Transaction | null {
  const amount = /^([+-]?)(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(row?.txamt ?? '').trim());
  if (!amount || typeof row.txdate !== 'string') return null;
  const cents = Number(amount[2]) * 100 + Number((amount[3] ?? '').padEnd(2, '0'));
  const type = String(row.txname ?? '').trim();
  return {
    id: String(row.journo ?? ''),
    merchant: String(row.mername ?? '').trim() || type || '未知商户',
    type,
    cents: amount[1] === '-' ? -cents : cents,
    time: row.txdate,
  };
}

const badLimits = () => new ApiError(502, 'LIMITS_UNAVAILABLE', '未能获取付款码限额，请稍后重试');

async function openLimitsPage({ openid, jar, deadline }: SchoolSession) {
  const res = await fetchWithJar(
    `https://${HOST}/virtualcard/openQrcodeQuotaModify?openid=${encodeURIComponent(openid)}&displayflag=1&id=73`, jar, deadline);
  const page = parseLimitsHtml(await readText(res));
  if (!res.ok || !page) throw badLimits();
  return page;
}

export const readLimits = async (session: SchoolSession): Promise<Limits> => (await openLimitsPage(session)).limits;

/** 修改付款码限额，然后重新读取以确认生效。调用前须检查金额 */
export async function writeLimits(session: SchoolSession, next: Limits): Promise<Limits> {
  const { openid, jar, deadline } = session;
  const { idserial } = await openLimitsPage(session);
  await fetchJson(`https://${HOST}/virtualcard/qrcodeQuotaModify?openid=${encodeURIComponent(openid)}`, jar, {
    openid, idserial, maxconsamt: String(next.perPayment), maxconstotalamt: String(next.perDay),
  }, deadline);
  const limits = await readLimits(session);
  if (limits.perPayment !== next.perPayment || limits.perDay !== next.perDay) {
    throw new ApiError(502, 'LIMITS_NOT_APPLIED', '学校服务器未接受新的限额，请重新获取当前限额');
  }
  return limits;
}

/** 限额页面：只取付款码（不是实体卡）的限额。学号只用于修改请求，不要返回给浏览器 */
export function parseLimitsHtml(html: string): { limits: Limits; idserial: string } | null {
  const value = (id: string) =>
    new RegExp(`<input[^>]*\\bid=["']${id}["'][^>]*\\bvalue=["']([^"']*)["']`, 'i').exec(html)?.[1] ?? '';
  const cents = (id: string) => {
    const m = /^(\d{1,7})(?:\.(\d{1,2}))?元?$/.exec(value(id).trim());
    return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
  };
  const perPayment = cents('qrcodemaxconsamt');
  const perDay = cents('qrcodemaxconstolamt');
  const idserial = value('idserial');
  if (perPayment === null || perDay === null || !/^[A-Za-z0-9]{1,32}$/.test(idserial)) return null;
  return { limits: { perPayment, perDay }, idserial };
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
export function parseCardHtml(html: string): Omit<Card, 'fetchedAt' | 'jar'> {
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
