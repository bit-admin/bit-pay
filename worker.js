/**
 * BIT 付款码 · Cloudflare Worker（单文件，可直接粘贴部署）
 *
 * 输入钉钉一卡通链接，代为请求学校一卡通服务器，返回付款码与余额。
 *
 * ── 部署（Cloudflare 网页控制台，无需命令行）──────────────────────────
 * 1. Workers & Pages → Create → 选 "Hello World" 模板 → 起名 → Deploy
 * 2. Edit code → 删除全部默认代码 → 粘贴本文件全部内容 → Deploy
 * 3.（强烈建议）Settings → Variables and Secrets → Add
 *      Type: Secret　Name: ACCESS_KEY　Value: 自己想一个长密码
 * 4.（中国大陆必需）Settings → Domains & Routes → Add → Custom domain
 *      绑定自己的域名；*.workers.dev 在大陆通常无法访问
 * 5. 打开 https://你的域名/health 看到 {"ok":true} 即部署成功
 * ──────────────────────────────────────────────────────────────────────
 *
 * 可选的“分享付款码”功能需要 Durable Object，只能用 Wrangler 部署（见 README）；
 * 直接粘贴部署时该功能自动隐藏，其余功能不受影响。
 *
 * 路径                 方法        返回
 * ------------------  ----------  -------------------------------------------
 * /                   GET         网页版：粘贴链接 → 显示付款码（自动刷新）
 * /api/card           POST / GET  JSON：{ ok, balance, code, qr, fetchedAt, refreshAfter }
 * /qr.html            POST / GET  可直接显示的 HTML 页面（适合 Shortcuts + Quick Look）
 * /qr.png             POST / GET  二维码 PNG 图片
 * /code               POST / GET  纯文本付款码内容（即二维码里的字符串，32 位十六进制）
 * /balance            POST / GET  纯文本余额，如 264.41
 * /health             GET         健康检查
 * /favicon.svg 等     GET         网站图标、主屏幕图标
 * /s、/m              GET         分享页（对方用）、管理页（分享者用）；数据在 # 之后，不会发给服务器
 * /api/share          POST        创建分享（另有 /open、/status、/revoke）；仅同源，需绑定 SHARES
 *
 * 传入链接的方式（推荐 POST，避免链接出现在 URL / 日志里）：
 *   POST  JSON  {"link": "https://dkykt.info.bit.edu.cn/home/openHomePage?openid=..."}
 *   POST  表单  link=...
 *   POST  纯文本  请求体就是链接本身
 *   GET   ?link=<URL 编码后的链接>        （方便，但链接会出现在地址栏和访问记录里）
 *
 * 可选访问密钥：设置 ACCESS_KEY 后，请求须带请求头 X-Access-Key 或参数 ?key=
 *   wrangler secret put ACCESS_KEY
 *
 * 隐私：本 Worker 不记录任何链接或 openid；姓名、卡号不会返回。
 * 不使用分享功能时，不存储任何数据。使用分享功能时，Durable Object 会临时保存加密后的 openid，
 * 解密密钥只在分享链接里，服务器不保存；但对方打开链接时，Worker 会在内存中短暂解密并使用它。
 * 分享结束后密文立即删除，不含凭证的状态记录 24 小时后删除。
 */

const HOST = 'dkykt.info.bit.edu.cn';
const UA = 'DingTalk';
const OPENID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_LINK_LENGTH = 2048;
const UPSTREAM_TIMEOUT_MS = 10000;
const REFRESH_SECONDS = 55;
const SHORTCUT_URL = 'https://www.icloud.com/shortcuts/103bf347daec4fa09719ea703a499b31';
// 只向能用快捷指令的设备显示入口；iPad 的 Safari 默认自称 Macintosh
const APPLE_UA_RE = /iPhone|iPad|Macintosh/;

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (Object.hasOwn(SHARE_PAGES, path) || Object.hasOwn(SHARE_API, path)) return handleShare(request, env, url, path);

    try {
      if (request.method === 'OPTIONS') return withCommon(new Response(null, { status: 204 }));
      if (path === '/') {
        if (request.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
        return htmlResponse(renderIndex({
          needsKey: Boolean(env && env.ACCESS_KEY),
          share: Boolean(env && env.SHARES),
          apple: APPLE_UA_RE.test(request.headers.get('User-Agent') || ''),
        }));
      }
      if (path === '/health') return jsonResponse({ ok: true });
      if (path === '/favicon.svg' || path === '/favicon.ico') {
        return staticResponse(FAVICON_SVG, 'image/svg+xml');
      }
      if (path === '/apple-touch-icon.png' || path === '/apple-touch-icon-precomposed.png') {
        return staticResponse(base64ToBytes(APPLE_TOUCH_ICON), 'image/png');
      }

      const route = ROUTES[path];
      if (!route) throw new ApiError(404, 'NOT_FOUND', '未知路径');
      if (request.method !== 'GET' && request.method !== 'POST') {
        throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只支持 GET 或 POST');
      }

      checkAccessKey(request, url, env);
      const link = await readLink(request, url);
      const openid = extractOpenid(link);
      const card = await fetchCard(openid);
      return route(card, { isGet: request.method === 'GET' });
    } catch (err) {
      if (err instanceof ApiError) return errorResponse(err.status, err.code, err.message);
      console.error('Unexpected error:', err && err.name); // 不输出任何可能包含 openid 的内容
      return errorResponse(500, 'INTERNAL_ERROR', '服务器内部错误');
    }
  },
};

/* ------------------------------------------------------------------ */
/* 路由：同一份数据，不同返回格式                                        */
/* ------------------------------------------------------------------ */

const ROUTES = {
  '/api/card': (card) =>
    jsonResponse({
      ok: true,
      balance: card.balance,
      code: card.code,
      qr: card.qrBase64 ? `data:image/png;base64,${card.qrBase64}` : null,
      fetchedAt: card.fetchedAt,
      refreshAfter: REFRESH_SECONDS,
    }),

  '/qr.html': (card, { isGet }) => {
    requireImage(card);
    return htmlResponse(renderQrPage(card, { autoRefresh: isGet }));
  },

  '/qr.png': (card) =>
    requireImage(card) ||
    withCommon(
      new Response(base64ToBytes(card.qrBase64), {
        headers: { 'Content-Type': 'image/png' },
      }),
    ),

  '/code': (card) => {
    if (!card.code) throw new ApiError(502, 'CODE_NOT_FOUND', '页面中没有找到付款码内容');
    return textResponse(card.code);
  },

  '/balance': (card) => {
    if (card.balance == null) throw new ApiError(502, 'BALANCE_NOT_FOUND', '页面中没有找到余额');
    return textResponse(card.balance);
  },
};

function requireImage(card) {
  if (!card.qrBase64) {
    throw new ApiError(502, 'QR_IMAGE_NOT_FOUND', '页面中没有二维码图片（可改用 /code 自行生成二维码）');
  }
}

/* ------------------------------------------------------------------ */
/* 输入处理与校验                                                       */
/* ------------------------------------------------------------------ */

function checkAccessKey(request, url, env) {
  const expected = env && env.ACCESS_KEY;
  if (!expected) return;
  const given = request.headers.get('X-Access-Key') || url.searchParams.get('key') || '';
  if (!timingSafeEqual(given, expected)) {
    throw new ApiError(401, 'UNAUTHORIZED', '访问密钥错误或缺失');
  }
}

async function readLink(request, url) {
  let link = null;

  if (request.method === 'GET') {
    link = url.searchParams.get('link');
  } else {
    const type = (request.headers.get('Content-Type') || '').toLowerCase();
    if (type.includes('application/json')) {
      const body = await request.json().catch(() => {
        throw new ApiError(400, 'BAD_JSON', '请求体不是有效的 JSON');
      });
      link = body && typeof body.link === 'string' ? body.link : null;
    } else if (type.includes('form')) {
      const form = await request.formData();
      link = form.get('link');
    } else {
      link = await request.text();
    }
  }

  if (typeof link !== 'string' || !link.trim()) {
    throw new ApiError(400, 'MISSING_LINK', '缺少链接：请提供钉钉一卡通链接');
  }
  if (link.length > MAX_LINK_LENGTH) {
    throw new ApiError(400, 'LINK_TOO_LONG', '链接过长');
  }
  return link.trim();
}

function extractOpenid(link) {
  let parsed;
  try {
    parsed = new URL(link);
  } catch {
    throw new ApiError(400, 'INVALID_LINK', '不是有效的链接');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ApiError(400, 'INVALID_LINK', '链接必须以 https:// 开头');
  }
  if (parsed.hostname !== HOST) {
    throw new ApiError(400, 'WRONG_HOST', `链接的域名必须是 ${HOST}`);
  }

  const openid = parsed.searchParams.get('openid');
  if (!openid) {
    throw new ApiError(400, 'MISSING_OPENID', '链接中没有找到 openid');
  }
  if (!OPENID_RE.test(openid)) {
    throw new ApiError(400, 'INVALID_OPENID', 'openid 格式不正确');
  }
  return openid;
}

/* ------------------------------------------------------------------ */
/* 请求学校服务器                                                       */
/* ------------------------------------------------------------------ */

/** deadline：整个过程的截止时间（毫秒时间戳），默认只受单次请求超时限制 */
async function fetchCard(openid, deadline = Infinity) {
  const id = encodeURIComponent(openid);
  const jar = new Map();

  // ① 访问首页，拿会话 Cookie（JSESSIONID）
  await fetchWithJar(`https://${HOST}/home/openHomePage?openid=${id}`, jar, deadline);

  // ② 带上 Cookie 和钉钉 UA，获取付款页
  const res = await fetchWithJar(
    `https://${HOST}/virtualcard/openVirtualcard?openid=${id}&displayflag=1&id=1`,
    jar,
    deadline,
  );
  if (!res.ok) {
    throw new ApiError(502, 'UPSTREAM_ERROR', `学校服务器返回错误（HTTP ${res.status}）`);
  }

  const html = await res.text();
  const card = parseCardHtml(html);
  if (!card.qrBase64 && !card.code) {
    throw new ApiError(502, 'QR_NOT_FOUND', '没有获取到付款码，链接可能已失效，请重新从钉钉复制');
  }
  return { ...card, fetchedAt: new Date().toISOString() };
}

/** 手动处理 Cookie 和重定向（Workers 的 fetch 不会自动保存 Cookie） */
async function fetchWithJar(startUrl, jar, deadline, maxRedirects = 5) {
  let current = startUrl;

  for (let i = 0; i <= maxRedirects; i++) {
    const headers = new Headers({ 'User-Agent': UA, Accept: 'text/html,*/*' });
    if (jar.size) {
      headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    }

    let res;
    try {
      res = await fetch(current, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(0, Math.min(UPSTREAM_TIMEOUT_MS, deadline - Date.now()))),
      });
    } catch {
      throw new ApiError(504, 'UPSTREAM_UNREACHABLE', '无法连接学校服务器（超时或网络错误）');
    }

    for (const cookie of getSetCookies(res.headers)) {
      const pair = cookie.split(';', 1)[0];
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('Location');
      if (!location) return res;
      const next = new URL(location, current);
      if (next.hostname !== HOST) {
        throw new ApiError(502, 'UPSTREAM_REDIRECT', '学校服务器重定向到了其他网站，可能需要重新登录');
      }
      current = next.href;
      continue;
    }
    return res;
  }
  throw new ApiError(502, 'TOO_MANY_REDIRECTS', '重定向次数过多');
}

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers.get('Set-Cookie');
  return single ? [single] : [];
}

/**
 * 只提取二维码、付款码内容和余额；姓名、卡号故意不提取。
 * 付款码内容来自页面里的 <input id="code" value="..." type="hidden">，
 * 它就是二维码图片里编码的字符串。两者任一存在即可。
 */
function parseCardHtml(html) {
  const qrMatch = html.match(/data:image\/png;base64,([A-Za-z0-9+/=\s]+)/);
  const codeMatch =
    html.match(/<input[^>]*\bid=["']code["'][^>]*\bvalue=["']([0-9A-Za-z]+)["']/i) ||
    html.match(/<input[^>]*\bvalue=["']([0-9A-Za-z]+)["'][^>]*\bid=["']code["']/i);
  const balanceMatch = html.match(/余额[：:]\s*([0-9.]+)\s*元/);
  return {
    qrBase64: qrMatch ? qrMatch[1].replace(/\s/g, '') : null,
    code: codeMatch ? codeMatch[1] : null,
    balance: balanceMatch ? balanceMatch[1] : null,
  };
}

/* ------------------------------------------------------------------ */
/* 输出                                                                 */
/* ------------------------------------------------------------------ */

function renderQrPage(card, { autoRefresh }) {
  const balance = card.balance != null ? `余额 ${card.balance} 元` : '余额未知';
  const time = new Date(card.fetchedAt).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour12: false,
  });
  const refreshMeta = autoRefresh ? `<meta http-equiv="refresh" content="${REFRESH_SECONDS}">` : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
${refreshMeta}
<title>${balance}</title>
<style>${QR_CSS}</style>
</head>
<body>
  <img src="data:image/png;base64,${card.qrBase64}" alt="付款码">
  <p class="balance">${balance}</p>
  <p class="time">更新于 ${time}</p>
</body>
</html>`;
}

const QR_CSS = `
  html, body { margin: 0; min-height: 100%; background: #fff; }
  body {
    min-height: 100vh; display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  img {
    width: 80vw; max-width: 480px;
    image-rendering: pixelated;
    padding: 8vw; background: #fff;
    border-radius: 12px;
  }
  .balance { margin: 16px 0 0; font-size: 22px; color: #333; }
  .time { margin: 6px 0 0; font-size: 13px; color: #999; }
  @media (prefers-color-scheme: dark) {
    html, body { background: #000; }
    .balance { color: #ddd; }
    .time { color: #777; }
  }
`;

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function withCommon(res) {
  const h = res.headers;
  h.set('Cache-Control', 'no-store');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Robots-Tag', 'noindex');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  h.set('Access-Control-Allow-Headers', 'Content-Type, X-Access-Key');
  return res;
}

function jsonResponse(data, status = 200) {
  return withCommon(
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }),
  );
}

function staticResponse(body, type) {
  return new Response(body, {
    headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=604800' },
  });
}

function textResponse(text, status = 200) {
  return withCommon(
    new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }),
  );
}

function htmlResponse(html, status = 200) {
  return withCommon(
    new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
  );
}

function errorResponse(status, code, message) {
  return jsonResponse({ ok: false, error: { code, message } }, status);
}

/* ------------------------------------------------------------------ */
/* 分享付款码：加解密                                                    */
/* 链接 # 后的 128 位随机数派生出记录 ID 和 AES 密钥。                      */
/* 加密只在分享者的浏览器里进行；解密只在 Worker 内存中进行。                */
/* 这不是端到端加密：对方打开链接时，Worker 会短暂接触 openid 明文。          */
/* 浏览器端的对应实现见 SHARE_CRYPTO_JS，两份必须保持一致。                   */
/* ------------------------------------------------------------------ */

const te = new TextEncoder();
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(
  atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function deriveShare(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const p = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: te.encode(info) });
  const id = b64u(await crypto.subtle.deriveBits(p('bit-pay/id'), base, 128));
  const key = await crypto.subtle.deriveKey(p('bit-pay/key'), base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key };
}

// 把分享规则一并认证：规则被改动后解密会失败
const shareAad = (id, p) => te.encode(
  ['bit-pay-share-v1', id, p.openWithin, p.sessionSeconds, p.maxCodes, p.closeOnDrop ? 1 : 0].join('|'));

async function decryptOpenid(rec, policy, id, key) {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64u(rec.iv), additionalData: shareAad(id, policy) }, key, unb64u(rec.ct));
  return new TextDecoder().decode(pt);
}

const sha256 = async (bytes) => b64u(await crypto.subtle.digest('SHA-256', bytes));

/* ------------------------------------------------------------------ */
/* 分享付款码：Durable Object（每个分享一个实例，状态的唯一依据）             */
/* 只保存密文，绝不接收或保存链接密钥、AES 密钥、openid。                    */
/* 读写用同步 KV 接口：每次“检查 + 修改”之间没有 await，因此天然是原子的。     */
/* ------------------------------------------------------------------ */

const LEASE_MS = 30000; // 一次取码的占用时长，必须大于 SHARE_UPSTREAM_DEADLINE_MS
const SHARE_UPSTREAM_DEADLINE_MS = 20000;
const TOMBSTONE_MS = 24 * 3600 * 1000;
const EXTRA_ATTEMPTS = 10;

const notFound = () => new ApiError(404, 'SHARE_NOT_FOUND', '分享不存在，或记录已被清除');

function endedError(rec) {
  if (rec.endReason === 'revoked') return new ApiError(410, 'SHARE_REVOKED', '对方已停止分享');
  if (rec.endReason === 'expired' && !rec.sessionStartedAt) {
    return new ApiError(410, 'SHARE_EXPIRED', '链接已过期：没有在有效时间内打开');
  }
  if (rec.endReason === 'max_codes') {
    return new ApiError(410, 'SHARE_ENDED', '付款码已经显示过，本次分享已结束');
  }
  if (rec.endReason === 'too_many_failures') {
    return new ApiError(410, 'SHARE_ENDED', '获取失败次数过多，本次分享已结束');
  }
  return new ApiError(410, 'SHARE_ENDED', '本次分享已结束');
}

export class ShareSession {
  constructor(state) {
    this.storage = state.storage;
    this.pending = null;
  }

  async fetch(request) {
    const op = new URL(request.url).pathname.slice(1);
    const body = await request.json();
    let res;
    try {
      const run = { create: 'create', reserve: 'reserve', commit: 'commit', release: 'release', status: 'status', revoke: 'revoke' }[op];
      if (!run) throw notFound();
      res = Response.json(this[run](body, Date.now()));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      res = Response.json({ code: err.code, message: err.message }, { status: err.status });
    }
    await this.pending;
    return res;
  }

  async alarm() {
    const now = Date.now();
    const rec = this.load(now);
    // 闹钟可能略早触发，此时重新设定
    if (rec) this.schedule(rec);
    await this.pending;
  }

  /** 读取记录，并先处理所有已到期的期限（不只依赖闹钟） */
  load(now) {
    const rec = this.storage.kv.get('rec');
    if (!rec) return null;
    if (rec.state === 'ended') {
      if (now < rec.purgeAt) return rec;
      this.pending = Promise.all([this.storage.deleteAlarm(), this.storage.deleteAll()]);
      return null;
    }
    const deadline = this.deadline(rec);
    if (now >= deadline) return this.end(rec, 'expired', deadline);
    if (rec.lease && now >= rec.lease.until) return this.dropLease(rec, now);
    return rec;
  }

  deadline(rec) {
    if (rec.state === 'ended') return rec.purgeAt;
    return rec.state === 'active' ? rec.sessionEndsAt : rec.openBy;
  }

  schedule(rec) {
    this.pending = this.storage.setAlarm(this.deadline(rec));
  }

  save(rec) {
    this.storage.kv.put('rec', rec);
    this.schedule(rec);
    return rec;
  }

  /** 结束分享：用不含密文、会话哈希、余额的最小记录整体覆盖原记录 */
  end(rec, endReason, endedAt) {
    return this.save({
      state: 'ended',
      endReason,
      endedAt,
      purgeAt: endedAt + TOMBSTONE_MS,
      manageHash: rec.manageHash,
      createdAt: rec.createdAt,
      openBy: rec.openBy,
      sessionStartedAt: rec.sessionStartedAt,
      sessionEndsAt: rec.sessionEndsAt,
      codesUsed: rec.codesUsed,
      maxCodes: rec.maxCodes,
    });
  }

  dropLease(rec, now) {
    if (rec.attempts >= rec.maxCodes + EXTRA_ATTEMPTS) return this.end(rec, 'too_many_failures', now);
    return this.save({ ...rec, lease: null });
  }

  create({ iv, ct, policy, manageHash }, now) {
    if (this.load(now)) throw new ApiError(409, 'SHARE_EXISTS', '分享已存在，请重新创建');
    this.save({
      state: 'waiting',
      iv, ct, policy, manageHash,
      createdAt: now,
      openBy: now + policy.openWithin * 1000,
      sessionStartedAt: null,
      sessionEndsAt: null,
      sessionHash: null,
      firstCents: null,
      maxCodes: policy.maxCodes,
      codesUsed: 0,
      attempts: 0,
      lease: null,
    });
    return { ok: true };
  }

  reserve({ tokenHash }, now) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec);
    if (rec.state === 'active' && !timingSafeEqual(tokenHash, rec.sessionHash)) {
      throw new ApiError(403, 'SHARE_IN_USE', '这个分享已在另一个浏览器中打开');
    }
    if (rec.lease) throw new ApiError(409, 'SHARE_BUSY', '正在获取付款码，请稍后再试');
    if (rec.attempts >= rec.maxCodes + EXTRA_ATTEMPTS) {
      throw endedError(this.end(rec, 'too_many_failures', now));
    }
    // 首次打开时，会话哈希先放在 lease 里；commit 成功才正式绑定，失败或超时随 lease 一起消失
    const lease = { rid: b64u(crypto.getRandomValues(new Uint8Array(16))), until: now + LEASE_MS, tokenHash };
    this.save({ ...rec, attempts: rec.attempts + 1, lease });
    return { rid: lease.rid, iv: rec.iv, ct: rec.ct, policy: rec.policy };
  }

  commit({ rid, cents }, now) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec); // 取码期间被停止或已到期
    this.checkLease(rec, rid);

    const dropped = rec.policy.closeOnDrop && cents != null && rec.firstCents != null && cents < rec.firstCents;
    if (dropped) throw endedError(this.end(rec, 'balance_drop', now));

    const next = { ...rec, state: 'active', codesUsed: rec.codesUsed + 1, sessionHash: rec.sessionHash || rec.lease.tokenHash, lease: null };
    if (next.firstCents == null) next.firstCents = cents;
    if (!next.sessionStartedAt) {
      next.sessionStartedAt = now;
      next.sessionEndsAt = now + rec.policy.sessionSeconds * 1000;
    }
    if (next.codesUsed >= next.maxCodes) this.end(next, 'max_codes', now);
    else this.save(next);
    return { sessionEndsAt: next.sessionEndsAt, codesLeft: next.maxCodes - next.codesUsed };
  }

  release({ rid }, now) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec);
    this.checkLease(rec, rid);
    this.dropLease(rec, now);
    return { ok: true };
  }

  checkLease(rec, rid) {
    if (!rec.lease || !timingSafeEqual(rid, rec.lease.rid)) {
      throw new ApiError(409, 'SHARE_BUSY', '获取超时，请重试');
    }
  }

  status({ manageHash }, now) {
    return this.view(this.authorize(manageHash, now));
  }

  revoke({ manageHash }, now) {
    const rec = this.authorize(manageHash, now);
    return this.view(rec.state === 'ended' ? rec : this.end(rec, 'revoked', now));
  }

  authorize(manageHash, now) {
    const rec = this.load(now);
    if (!rec || !timingSafeEqual(manageHash, rec.manageHash)) throw notFound();
    return rec;
  }

  view(rec) {
    const iso = (t) => (t ? new Date(t).toISOString() : null);
    return {
      ok: true,
      state: rec.state,
      endReason: rec.endReason || null,
      createdAt: iso(rec.createdAt),
      openBy: iso(rec.openBy),
      sessionStartedAt: iso(rec.sessionStartedAt),
      sessionEndsAt: iso(rec.sessionEndsAt),
      endedAt: iso(rec.endedAt),
      codesUsed: rec.codesUsed,
      maxCodes: rec.maxCodes,
    };
  }
}

/* ------------------------------------------------------------------ */
/* 分享付款码：路由（仅同源；没有绑定 SHARES 时停用）                       */
/* ------------------------------------------------------------------ */

const MAX_SHARE_BODY = 2048;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // 128 位
const HASH_RE = /^[A-Za-z0-9_-]{43}$/; // SHA-256
const IV_RE = /^[A-Za-z0-9_-]{16}$/; // 96 位
const CT_RE = /^[A-Za-z0-9_-]{23,192}$/; // 1–128 字节 openid + 16 字节认证标签
const POLICY_RANGES = { openWithin: [300, 86400], sessionSeconds: [60, 600], maxCodes: [1, 10] };

const SHARE_PAGES = { '/s': renderOpenPage, '/m': renderManagePage };
const SHARE_API = {
  '/api/share': shareCreate,
  '/api/share/open': shareOpen,
  '/api/share/status': (request, env, body) => shareManage(env, body, 'status'),
  '/api/share/revoke': (request, env, body) => shareManage(env, body, 'revoke'),
};

async function handleShare(request, env, url, path) {
  const enabled = Boolean(env && env.SHARES);
  try {
    if (SHARE_PAGES[path]) {
      if (request.method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只支持 GET');
      return enabled ? sharePage(SHARE_PAGES[path]) : sharePage(renderDisabledPage, 501);
    }
    if (!enabled) throw new ApiError(501, 'SHARE_DISABLED', '此部署没有启用分享功能');
    const origin = request.headers.get('Origin');
    if (request.method === 'OPTIONS' || (origin !== null && origin !== url.origin)) {
      throw new ApiError(403, 'FORBIDDEN_ORIGIN', '不允许跨域请求');
    }
    if (request.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
    // 创建分享只认请求头里的密钥，不接受 ?key=，避免密钥进入访问日志
    if (path === '/api/share') checkAccessKey(request, new URL(url.origin), env);
    return await SHARE_API[path](request, env, await readShareBody(request));
  } catch (err) {
    if (err instanceof ApiError) return withoutCors(errorResponse(err.status, err.code, err.message));
    console.error('Unexpected share error:', err && err.name);
    return withoutCors(errorResponse(500, 'INTERNAL_ERROR', '服务器内部错误'));
  }
}

function withoutCors(res) {
  for (const name of ['Origin', 'Methods', 'Headers']) res.headers.delete(`Access-Control-Allow-${name}`);
  return res;
}

function sharePage(render, status = 200) {
  const nonce = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const res = withoutCors(htmlResponse(render(nonce), status));
  res.headers.set('Content-Security-Policy', [
    "default-src 'none'", `script-src 'nonce-${nonce}'`, `style-src 'nonce-${nonce}'`,
    "connect-src 'self'", "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; '));
  return res;
}

async function readShareBody(request) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED', '请求体必须是 JSON');

  const chunks = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_SHARE_BODY) {
        await reader.cancel();
        throw new ApiError(413, 'BODY_TOO_LARGE', '请求体过大');
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ApiError(400, 'BAD_JSON', '请求体不是有效的 JSON');
  }
}

/** 字段必须恰好是这些：多余字段（例如误传的 link、openid）一律拒绝 */
function hasExactly(obj, keys) {
  return Boolean(obj) && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
}

const matches = (re, v) => typeof v === 'string' && re.test(v);
const badShare = () => new ApiError(400, 'INVALID_SHARE', '分享参数不正确');

function checkPolicy(p) {
  if (!hasExactly(p, [...Object.keys(POLICY_RANGES), 'closeOnDrop'])) throw badShare();
  for (const [k, [min, max]] of Object.entries(POLICY_RANGES)) {
    if (!Number.isInteger(p[k]) || p[k] < min || p[k] > max) throw badShare();
  }
  if (typeof p.closeOnDrop !== 'boolean') throw badShare();
  return p;
}

async function callShare(env, id, op, payload) {
  const stub = env.SHARES.get(env.SHARES.idFromName(id));
  const res = await stub.fetch(`https://share/${op}`, { method: 'POST', body: JSON.stringify(payload) });
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message);
  return data;
}

async function shareCreate(request, env, body) {
  if (!hasExactly(body, ['id', 'iv', 'ct', 'policy', 'manageHash']) || !matches(TOKEN_RE, body.id) ||
      !matches(IV_RE, body.iv) || !matches(CT_RE, body.ct) || !matches(HASH_RE, body.manageHash)) {
    throw badShare();
  }
  const { id, iv, ct, manageHash } = body;
  await callShare(env, id, 'create', { iv, ct, manageHash, policy: checkPolicy(body.policy) });
  return withoutCors(jsonResponse({ ok: true }, 201));
}

async function shareManage(env, body, op) {
  if (!hasExactly(body, ['id', 'manageToken']) || !matches(TOKEN_RE, body.id) || !matches(TOKEN_RE, body.manageToken)) {
    throw badShare();
  }
  const manageHash = await sha256(unb64u(body.manageToken));
  return withoutCors(jsonResponse(await callShare(env, body.id, op, { manageHash })));
}

async function shareOpen(request, env, body) {
  if (!hasExactly(body, ['secret']) || !matches(TOKEN_RE, body.secret)) throw badShare();
  const { id, key } = await deriveShare(unb64u(body.secret));

  const cookieName = `__Host-bp-${id.slice(0, 8)}`;
  const existing = readCookie(request, cookieName);
  const token = matches(TOKEN_RE, existing) ? existing : b64u(crypto.getRandomValues(new Uint8Array(16)));

  const lease = await callShare(env, id, 'reserve', { tokenHash: await sha256(unb64u(token)) });
  let card;
  try {
    card = await fetchSharedCard(lease, id, key);
  } catch (err) {
    // 失败不消耗次数；若归还也失败，占用会在 LEASE_MS 后自动失效
    await callShare(env, id, 'release', { rid: lease.rid }).catch(() => {});
    throw err;
  }

  // 只有 commit 通过（期间未被停止、未到期、余额未下降）才返回二维码
  const { sessionEndsAt, codesLeft } = await callShare(env, id, 'commit', { rid: lease.rid, cents: toCents(card.balance) });
  const res = withoutCors(jsonResponse({
    ok: true,
    qr: `data:image/png;base64,${card.qrBase64}`,
    fetchedAt: card.fetchedAt,
    refreshAfter: REFRESH_SECONDS,
    sessionEndsAt: new Date(sessionEndsAt).toISOString(),
    codesLeft,
  }));
  if (token !== existing) {
    const maxAge = Math.max(1, Math.ceil((sessionEndsAt - Date.now()) / 1000));
    res.headers.set('Set-Cookie', `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Strict`);
  }
  return res;
}

/** openid 明文只存在于这个函数的调用期间 */
async function fetchSharedCard(lease, id, key) {
  const openid = await decryptOpenid(lease, lease.policy, id, key).catch(() => null);
  if (openid === null || !OPENID_RE.test(openid)) {
    throw new ApiError(422, 'SHARE_INVALID', '分享内容无效，请让对方重新创建');
  }
  // 不把学校服务器返回的任何细节转告对方
  const card = await fetchCard(openid, Date.now() + SHARE_UPSTREAM_DEADLINE_MS).catch(() => null);
  if (!card || !card.qrBase64) {
    throw new ApiError(502, 'SHARE_UPSTREAM_ERROR', '暂时无法从学校服务器获取付款码，请稍后重试');
  }
  return card;
}

function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** 余额字符串 → 整数分；无法识别时返回 null（跳过余额比较） */
function toCents(balance) {
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(balance || '');
  return m ? Number(m[1]) * 100 + Number(((m[2] || '') + '00').slice(0, 2)) : null;
}

/* ------------------------------------------------------------------ */
/* Logo：三个定位方块组成的二维码 + 金色圆点（象征钱）                    */
/* ------------------------------------------------------------------ */

const LOGO_INNER = '<defs><linearGradient id="lg-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5BE38A"/><stop offset="1" stop-color="#109C4B"/></linearGradient><linearGradient id="lg-h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="48" height="48" rx="RX" fill="url(#lg-g)"/><rect width="48" height="48" rx="RX" fill="url(#lg-h)"/><g fill="none" stroke="#fff" stroke-width="2.6"><rect x="10.3" y="10.3" width="11.4" height="11.4" rx="3.4"/><rect x="26.3" y="10.3" width="11.4" height="11.4" rx="3.4"/><rect x="10.3" y="26.3" width="11.4" height="11.4" rx="3.4"/></g><g fill="#fff"><rect x="14" y="14" width="4" height="4" rx="1.2"/><rect x="30" y="14" width="4" height="4" rx="1.2"/><rect x="14" y="30" width="4" height="4" rx="1.2"/><rect x="26" y="26" width="4.6" height="4.6" rx="1.4"/><rect x="33.4" y="26" width="4.6" height="4.6" rx="1.4"/><rect x="26" y="33.4" width="4.6" height="4.6" rx="1.4"/></g><circle cx="35.7" cy="35.7" r="2.6" fill="#FFD60A"/>';
const logoSvg = (size, rx = 12) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${LOGO_INNER.replaceAll('RX', String(rx))}</svg>`;
const FAVICON_SVG = logoSvg(48, 12);
// 180×180 PNG，供 iOS“添加到主屏幕”使用（iOS 不支持 SVG 图标；系统会自动加圆角）
const APPLE_TOUCH_ICON = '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';

/* ------------------------------------------------------------------ */
/* 页面共用样式                                                         */
/* ------------------------------------------------------------------ */

const BASE_CSS = `
  :root {
    --bg: #f2f2f7; --card: #fff; --text: #1c1c1e; --sub: #6e6e73; --faint: #aeaeb2;
    --line: #e5e5ea; --field: #f2f2f7; --accent: #34c759; --accent-text: #fff;
    --danger: #ff3b30; --danger-bg: #fff1f0; --radius: 16px;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #000; --card: #1c1c1e; --text: #f2f2f7; --sub: #98989d; --faint: #636366;
      --line: #38383a; --field: #2c2c2e; --accent: #30d158;
      --danger: #ff453a; --danger-bg: #2c1515;
    }
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; background: var(--bg); color: var(--text); }
  body {
    min-height: 100vh; min-height: 100dvh;
    font: 16px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
    padding: max(20px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom));
    display: flex; justify-content: center;
  }
  main { width: 100%; max-width: 440px; }
  [hidden] { display: none !important; }

  .ic { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor;
        stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .ic-sm { width: 16px; height: 16px; }

  /* 头部 */
  .brand { display: flex; align-items: center; gap: 12px; margin: 8px 4px 24px; }
  .logo { width: 44px; height: 44px; flex: none; filter: drop-shadow(0 4px 10px rgba(16, 156, 75, .28)); }
  .logo svg { display: block; }
  .brand h1 { font-size: 22px; line-height: 1.2; margin: 0; font-weight: 700; }
  .brand p { margin: 2px 0 0; font-size: 13px; color: var(--sub); }

  .card { background: var(--card); border-radius: var(--radius); padding: 20px; margin-bottom: 16px; }
  .card-title { font-size: 13px; font-weight: 600; color: var(--sub); margin: 0 0 12px;
                letter-spacing: .02em; }

  /* 获取步骤 */
  .steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .steps li { display: flex; align-items: center; gap: 12px; font-size: 15px; }
  .num { width: 24px; height: 24px; border-radius: 50%; background: var(--field); color: var(--sub);
         font-size: 13px; font-weight: 600; display: grid; place-items: center; flex: none; }
  .chip { display: inline-flex; align-items: center; justify-content: center; vertical-align: -5px;
          width: 28px; height: 20px; border-radius: 6px; background: var(--field); margin: 0 2px; }

  /* 表单 */
  .label { display: block; font-size: 13px; font-weight: 600; color: var(--sub); margin: 0 0 8px; }
  .label:not(:first-child) { margin-top: 18px; }
  .field { display: flex; align-items: center; gap: 10px; background: var(--field);
           border-radius: 12px; padding: 0 6px 0 14px; color: var(--faint);
           border: 1.5px solid transparent; transition: border-color .15s; }
  .field:focus-within { border-color: var(--accent); }
  .field.invalid { border-color: var(--danger); }
  .field input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent;
                 color: var(--text); font: inherit; padding: 13px 0; }
  .field input::placeholder { color: var(--faint); }
  .field-btn { border: 0; background: transparent; color: var(--sub); padding: 8px;
               border-radius: 8px; display: grid; place-items: center; cursor: pointer; }
  .field-btn:active { background: var(--line); }
  .hint { font-size: 13px; color: var(--sub); margin: 8px 2px 0; min-height: 1.5em; }
  .hint.error { color: var(--danger); }

  .switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px;
                margin-top: 18px; font-size: 15px; }
  .switch-row label { flex: 1; cursor: pointer; }
  .switch-row small { display: block; font-size: 12px; color: var(--sub); }
  .switch { position: relative; width: 51px; height: 31px; flex: none; }
  /* 复选框不会被 inset 拉伸，必须写明宽高；四周多出的部分盖住与文字的间隙，方便手指点按 */
  .switch input { position: absolute; top: -8px; left: -12px; width: calc(100% + 12px); height: calc(100% + 16px);
                  opacity: 0; margin: 0; cursor: pointer; }
  .switch span { position: absolute; inset: 0; border-radius: 31px; background: var(--line);
                 transition: background .2s; pointer-events: none; }
  .switch span::after { content: ""; position: absolute; top: 2px; left: 2px; width: 27px; height: 27px;
                        border-radius: 50%; background: #fff; box-shadow: 0 2px 4px rgba(0,0,0,.2);
                        transition: transform .2s; }
  .switch input:checked + span { background: var(--accent); }
  .switch input:checked + span::after { transform: translateX(20px); }

  .btn { width: 100%; border: 0; border-radius: 14px; padding: 15px; font: inherit; font-size: 17px;
         font-weight: 600; background: var(--accent); color: var(--accent-text); cursor: pointer;
         display: flex; align-items: center; justify-content: center; gap: 8px; }
  .btn:active { filter: brightness(.92); }
  .btn:disabled { opacity: .6; }

  .note { display: flex; gap: 10px; font-size: 13px; color: var(--sub); padding: 0 4px; }
  .note .ic { color: var(--accent); margin-top: 1px; }

  .link-card { display: flex; align-items: center; justify-content: space-between; gap: 12px;
               color: var(--text); text-decoration: none; font-size: 15px; padding: 16px 20px; }
  .link-card small { display: block; font-size: 12px; color: var(--sub); }
  .link-card .ic { color: var(--faint); }
  .link-card:active { filter: brightness(.95); }

  /* 付款码视图 */
  .bar { display: flex; align-items: center; justify-content: space-between; margin: 0 0 16px; }
  .icon-btn { border: 0; background: var(--card); color: var(--text); width: 40px; height: 40px;
              border-radius: 50%; display: grid; place-items: center; cursor: pointer; }
  .icon-btn:active { filter: brightness(.9); }
  .icon-btn.spin .ic { animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .bar-title { font-size: 17px; font-weight: 600; }

  .pay { background: var(--card); border-radius: 24px; padding: 20px; text-align: center; }
  .qr-box { position: relative; background: #fff; border-radius: 16px; padding: 7%;
            aspect-ratio: 1; display: grid; place-items: center; }
  .qr-box img { width: 100%; height: 100%; image-rendering: pixelated; display: block;
                transition: opacity .2s; }
  .qr-box.loading img { opacity: .15; }
  .qr-box .spinner { position: absolute; width: 32px; height: 32px; border-radius: 50%;
                     border: 3px solid #e5e5ea; border-top-color: var(--accent);
                     animation: spin .8s linear infinite; display: none; }
  .qr-box.loading .spinner { display: block; }
  .progress { height: 3px; background: var(--line); border-radius: 3px; margin: 18px 0 0; overflow: hidden; }
  .progress i { display: block; height: 100%; width: 100%; background: var(--accent);
                transform-origin: left; transition: transform 1s linear; }
  .meta { font-size: 13px; color: var(--sub); margin: 8px 0 0; font-variant-numeric: tabular-nums; }

  .balance { background: var(--card); border-radius: var(--radius); padding: 16px 20px; margin-top: 16px;
             display: flex; align-items: baseline; justify-content: space-between; }
  .balance span { font-size: 15px; color: var(--sub); }
  .balance strong { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
  .balance strong small { font-size: 15px; font-weight: 500; color: var(--sub); margin-left: 4px; }

  .alert { display: flex; gap: 10px; align-items: flex-start; background: var(--danger-bg);
           color: var(--danger); border-radius: 12px; padding: 12px 14px; margin-top: 16px; font-size: 14px; }
  .alert .ic { margin-top: 1px; }
`;

/* ------------------------------------------------------------------ */
/* 网页版（GET /）                                                      */
/* ------------------------------------------------------------------ */

const ICONS = `
<svg xmlns="http://www.w3.org/2000/svg" style="display:none">
  <symbol id="i-link" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5"/></symbol>
  <symbol id="i-paste" viewBox="0 0 24 24"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/></symbol>
  <symbol id="i-lock" viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></symbol>
  <symbol id="i-eye" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="i-eye-off" viewBox="0 0 24 24"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></symbol>
  <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></symbol>
  <symbol id="i-next" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></symbol>
  <symbol id="i-back" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></symbol>
  <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></symbol>
  <symbol id="i-alert" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5"/><path d="M12 16.5h.01"/></symbol>
  <symbol id="i-more" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></symbol>
</svg>`;

const icon = (name, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const SHORTCUT_CARD = `    <a class="card link-card" href="${SHORTCUT_URL}" target="_blank" rel="noopener noreferrer">
      <span>获取 Apple 快捷指令<small>无需打开网页；iPhone 可在锁屏添加按钮，一键出码</small></span>
      ${icon('next')}
    </a>

`;

function renderIndex({ needsKey, share, apple }) {
  const keyField = needsKey
    ? `
      <label class="label" for="key">访问密钥</label>
      <div class="field">
        ${icon('lock')}
        <input id="key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="部署者设置的密钥">
        <button type="button" class="field-btn" id="toggleKey" aria-label="显示或隐藏密钥">${icon('eye')}</button>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="付款码">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>BIT 付款码</title>
<style>${BASE_CSS}${share ? SHARE_CSS : ''}</style>
</head>
<body>
${ICONS}${share ? SHARE_ICONS : ''}
<main>
  <!-- 设置视图 -->
  <section id="setup">
    <header class="brand">
      <div class="logo">${logoSvg(44)}</div>
      <div><h1>BIT 付款码</h1><p>北京理工大学一卡通 · 非官方工具</p></div>
    </header>

    <div class="card">
      <p class="card-title">获取链接</p>
      <ol class="steps">
        <li><span class="num">1</span>打开钉钉，进入“一卡通”</li>
        <li><span class="num">2</span>点击右上角 <span class="chip">${icon('more', 'ic ic-sm')}</span></li>
        <li><span class="num">3</span>选择“复制链接”，粘贴到下方</li>
      </ol>
    </div>

    <form class="card" id="form" novalidate>
      <label class="label" for="link">一卡通链接</label>
      <div class="field" id="linkField">
        ${icon('link')}
        <input id="link" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
               placeholder="https://dkykt.info.bit.edu.cn/…">
        <button type="button" class="field-btn" id="paste" aria-label="从剪贴板粘贴">${icon('paste')}</button>
      </div>
      <p class="hint" id="linkHint"></p>
      ${keyField}
      <div class="switch-row">
        <label for="remember">记住链接<small id="rememberHint">只保存在这台设备的浏览器里</small></label>
        <span class="switch"><input id="remember" type="checkbox"><span></span></span>
      </div>
      <p class="hint error" id="formError" hidden></p>
      <button class="btn" id="go" type="submit" style="margin-top:20px">显示付款码</button>${share ? SHARE_BUTTON : ''}
    </form>

${apple ? SHORTCUT_CARD : ''}    <p class="note">${icon('shield', 'ic ic-sm')}<span>链接相当于你的一卡通凭证，任何人拿到都能使用你的余额。请勿分享，并且只在你信任的部署上使用。</span></p>
  </section>

  <!-- 付款码视图 -->
  <section id="card" hidden>
    <div class="bar">
      <button class="icon-btn" id="back" aria-label="返回">${icon('back')}</button>
      <span class="bar-title">付款码</span>
      <button class="icon-btn" id="refresh" aria-label="刷新">${icon('refresh')}</button>
    </div>

    <div class="pay">
      <div class="qr-box loading" id="qrBox">
        <img id="qr" alt="付款码">
        <div class="spinner"></div>
      </div>
      <div class="progress"><i id="bar"></i></div>
      <p class="meta" id="meta">正在获取…</p>
    </div>

    <div class="balance"><span>余额</span><strong id="balance">--<small>元</small></strong></div>

    <div class="alert" id="cardError" hidden>${icon('alert')}<span id="cardErrorText"></span></div>
  </section>${share ? SHARE_SECTION : ''}
</main>

<script>
(function () {
  var NEEDS_KEY = ${needsKey ? 'true' : 'false'};
  var HOST = '${HOST}';
  var $ = function (id) { return document.getElementById(id); };
  var refreshTimer = null, tickTimer = null, wakeLock = null, nextAt = 0, period = ${REFRESH_SECONDS};

  function load(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function save(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }
  function keyValue() { return NEEDS_KEY ? $('key').value : ''; }

  function validate(link) {
    var u;
    try { u = new URL(link); } catch (e) { return '这不是一个有效的链接'; }
    if (u.hostname !== HOST) return '链接的域名应为 ' + HOST;
    if (!u.searchParams.get('openid')) return '链接中没有 openid，请重新复制';
    return '';
  }

  function setLinkState(msg) {
    $('linkHint').textContent = msg;
    $('linkHint').className = msg ? 'hint error' : 'hint';
    $('linkField').classList.toggle('invalid', !!msg);
  }

  function showError(text) {
    $('cardErrorText').textContent = text;
    $('cardError').hidden = !text;
  }

  function tick() {
    var left = Math.max(0, Math.ceil((nextAt - Date.now()) / 1000));
    $('bar').style.transform = 'scaleX(' + (left / period) + ')';
    if (nextAt) $('meta').textContent = $('meta').dataset.base + ' · ' + left + ' 秒后刷新';
  }

  async function refresh() {
    $('qrBox').classList.add('loading');
    $('refresh').classList.add('spin');
    try {
      var headers = { 'Content-Type': 'application/json' };
      if (NEEDS_KEY) headers['X-Access-Key'] = keyValue();
      var res = await fetch('/api/card', {
        method: 'POST', headers: headers,
        body: JSON.stringify({ link: $('link').value.trim() })
      });
      var data = await res.json();
      if (!data.ok) {
        if (res.status === 401) { backToSetup('访问密钥错误，请重新输入'); return; }
        throw new Error(data.error.message);
      }
      if (!data.qr) throw new Error('页面中没有二维码图片');
      $('qr').src = data.qr;
      $('balance').innerHTML = (data.balance != null ? data.balance : '--') + '<small>元</small>';
      $('meta').dataset.base = '更新于 ' + new Date(data.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false });
      period = data.refreshAfter || period;
      nextAt = Date.now() + period * 1000;
      showError('');
    } catch (e) {
      showError((e && e.message) || '获取失败，请检查网络');
      $('meta').dataset.base = '获取失败';
      nextAt = Date.now() + 15000;
    } finally {
      $('qrBox').classList.remove('loading');
      $('refresh').classList.remove('spin');
      tick();
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(function () { if (!document.hidden) refresh(); }, Math.max(1000, nextAt - Date.now()));
    }
  }

  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }

  function showCard() {
    $('setup').hidden = true;
    $('card').hidden = false;
    $('qr').removeAttribute('src');
    $('meta').textContent = '正在获取…';
    $('meta').dataset.base = '正在获取…';
    nextAt = 0;
    showError('');
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 1000);
    keepAwake();
    refresh();
  }

  function backToSetup(err) {
    clearTimeout(refreshTimer); clearInterval(tickTimer);
    if (wakeLock) { wakeLock.release(); wakeLock = null; }
    $('card').hidden = true;
    $('setup').hidden = false;
    $('formError').textContent = err || '';
    $('formError').hidden = !err;
  }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var link = $('link').value.trim();
    var msg = link ? validate(link) : '请先粘贴链接';
    setLinkState(msg);
    $('formError').hidden = true;
    if (msg) return;
    if (NEEDS_KEY && !keyValue()) { $('formError').textContent = '请输入访问密钥'; $('formError').hidden = false; return; }
    persist();
    showCard();
  });

  var hintTimer = null;
  function flashRememberHint(text) {
    $('rememberHint').textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(function () { $('rememberHint').textContent = '只保存在这台设备的浏览器里'; }, 2500);
  }

  // 记住链接：开关一变化就立即生效，关闭时清空本地保存的链接和密钥
  function persist() {
    var link = $('link').value.trim();
    if ($('remember').checked && link && !validate(link)) {
      save('bitpay.link', link);
      save('bitpay.key', keyValue());
      return true;
    }
    save('bitpay.link', '');
    save('bitpay.key', '');
    return false;
  }

  $('remember').addEventListener('change', function () {
    var saved = persist();
    if (!$('remember').checked) flashRememberHint('已清除保存的链接');
    else if (saved) flashRememberHint('已保存，下次打开直接显示付款码');
    else flashRememberHint('填写有效链接后会自动保存');
  });

  $('link').addEventListener('input', function () {
    var v = $('link').value.trim();
    setLinkState(v ? validate(v) : '');
    if ($('remember').checked) persist();
  });

  $('paste').addEventListener('click', async function () {
    try {
      var t = await navigator.clipboard.readText();
      if (t) { $('link').value = t.trim(); $('link').dispatchEvent(new Event('input')); }
    } catch (e) { $('link').focus(); setLinkState('无法读取剪贴板，请长按输入框手动粘贴'); }
  });

  if (NEEDS_KEY) {
    $('key').addEventListener('input', function () { if ($('remember').checked) persist(); });
    $('toggleKey').addEventListener('click', function () {
      var hidden = $('key').type === 'password';
      $('key').type = hidden ? 'text' : 'password';
      $('toggleKey').querySelector('use').setAttribute('href', hidden ? '#i-eye-off' : '#i-eye');
    });
  }

  $('back').addEventListener('click', function () { backToSetup(''); });
  $('refresh').addEventListener('click', function () { clearTimeout(refreshTimer); refresh(); });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden || $('card').hidden) return;
    wakeLock = null;
    keepAwake();
    if (Date.now() >= nextAt) { clearTimeout(refreshTimer); refresh(); }
  });

${share ? SHARE_HOME_JS : ''}  $('link').value = load('bitpay.link');
  if (NEEDS_KEY) $('key').value = load('bitpay.key');
  $('remember').checked = !!$('link').value;
  if ($('link').value && !validate($('link').value) && (!NEEDS_KEY || keyValue())) showCard();
})();
</script>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* 分享付款码：页面                                                     */
/* ------------------------------------------------------------------ */

const SHARE_ICONS = `
<svg xmlns="http://www.w3.org/2000/svg" hidden>
  <symbol id="i-share" viewBox="0 0 24 24"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></symbol>
  <symbol id="i-copy" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>
</svg>`;

const SHARE_CSS = `
  .field-btn.copied { color: var(--accent); }
  .btn-secondary { background: var(--field); color: var(--text); margin-top: 12px; }
  .btn-danger { background: var(--danger); color: #fff; margin-top: 20px; }
  .choices { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .choices label { position: relative; }
  .choices input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
  .choices span { display: block; text-align: center; padding: 11px 0; border-radius: 12px; font-size: 15px;
                  background: var(--field); border: 1.5px solid transparent; }
  .choices input:checked + span { border-color: var(--accent); font-weight: 600; }
  .choices input:focus-visible + span { outline: 2px solid var(--accent); outline-offset: 2px; }
  .more { margin-top: 18px; font-size: 15px; }
  .more summary { cursor: pointer; color: var(--sub); }
  .more select { font: inherit; color: var(--text); background: var(--field); border: 0; border-radius: 10px; padding: 8px 12px; }
  .desc { font-size: 15px; color: var(--sub); margin: 0 0 20px; }
  .link-block + .link-block { margin-top: 24px; }
  .link-block .hint { margin-bottom: 0; }
  .rows { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 12px 16px; font-size: 15px; }
  .rows dt { color: var(--sub); }
  .rows dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
`;

// 浏览器端加密代码：与上方 Worker 端实现对应，两份必须保持一致（test/pages.test.mjs 会验证互通）。
// 按字面写出，不用 Function.prototype.toString()；正则里的反斜杠在模板字符串中需写两次。
const SHARE_CRYPTO_JS = `
  var te = new TextEncoder();
  function b64u(b) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(b)))
      .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  }
  async function deriveShare(secret) {
    var base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
    var p = function (info) { return { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: te.encode(info) }; };
    var id = b64u(await crypto.subtle.deriveBits(p('bit-pay/id'), base, 128));
    var key = await crypto.subtle.deriveKey(p('bit-pay/key'), base,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { id: id, key: key };
  }
  function shareAad(id, p) {
    return te.encode(['bit-pay-share-v1', id, p.openWithin, p.sessionSeconds, p.maxCodes, p.closeOnDrop ? 1 : 0].join('|'));
  }
  async function encryptOpenid(openid, policy, secret) {
    var d = await deriveShare(secret);
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv, additionalData: shareAad(d.id, policy) }, d.key, te.encode(openid));
    return { id: d.id, iv: b64u(iv), ct: b64u(ct) };
  }
`;

const SHARE_BUTTON = `
      <button class="btn btn-secondary" id="shareOpen" type="button">${icon('share')}分享付款码</button>`;

const linkBlock = (id, title, hint, extra = '') => `
      <div class="link-block">
        <label class="label" for="${id}">${title}</label>
        <div class="field">
          ${icon('link')}
          <input id="${id}" type="text" readonly>
          <button type="button" class="field-btn" data-copy="${id}" aria-label="复制${title}">${icon('copy')}</button>
        </div>
        <p class="hint">${hint}</p>${extra}
      </div>`;

const SHARE_SECTION = `

  <!-- 分享视图 -->
  <section id="share" hidden>
    <div class="bar">
      <button class="icon-btn" id="shareBack" aria-label="返回">${icon('back')}</button>
      <span class="bar-title">分享付款码</span>
      <span class="icon-btn" aria-hidden="true" style="visibility:hidden"></span>
    </div>

    <form class="card" id="shareForm">
      <p class="desc">生成一个临时链接，对方点击按钮后可以看到你的付款码，但看不到你的一卡通链接和余额。</p>
      <p class="label" id="withinLabel">链接有效时间</p>
      <div class="choices" role="radiogroup" aria-labelledby="withinLabel">
        <label><input type="radio" name="within" value="300"><span>5 分钟</span></label>
        <label><input type="radio" name="within" value="900" checked><span>15 分钟</span></label>
        <label><input type="radio" name="within" value="1800"><span>30 分钟</span></label>
        <label><input type="radio" name="within" value="3600"><span>1 小时</span></label>
      </div>
      <p class="hint" id="shareSummary"></p>
      <details class="more">
        <summary>更多选项</summary>
        <div class="switch-row">
          <label for="codes">付款码个数<small>每个码约 1 分钟内有效，多个码会自动换新</small></label>
          <select id="codes"><option>1</option><option>2</option><option>3</option><option>5</option><option>10</option></select>
        </div>
        <div class="switch-row" id="dropRow" hidden>
          <label for="closeOnDrop">对方付款后不再显示新码<small>只想让对方付一次款时开启；如果要付多次，例如分别购买餐食和饮料，请保持关闭</small></label>
          <span class="switch"><input id="closeOnDrop" type="checkbox"><span></span></span>
        </div>
      </details>
      <div class="alert">${icon('alert')}<span>对方在有效期内可以用你的余额付款，本工具无法限制金额。请只分享给你信任的人。</span></div>
      <p class="hint error" id="shareError" role="alert"></p>
      <button class="btn" id="shareGo" type="submit">创建分享链接</button>
    </form>

    <div class="card" id="shareResult" hidden>${linkBlock('shareLink', '分享链接', '发给对方。请让对方到收银台前再点击显示。', `
        <button class="btn btn-secondary" id="shareSend" type="button" hidden>${icon('share')}发送给对方</button>`)}${linkBlock('manageLink', '管理链接', '自己保留，不要发给对方。可以查看状态或随时停止分享；离开本页后无法找回。', `
        <a class="btn btn-secondary" id="manageOpen" target="_blank" rel="noopener" style="text-decoration:none">查看或停止分享</a>`)}
      <p class="hint" id="copyHint" role="status"></p>
      <button class="btn btn-secondary" id="shareAgain" type="button">再创建一个</button>
    </div>
  </section>`;

const SHARE_HOME_JS = `
  // ── 分享付款码：openid 在浏览器内加密，一卡通链接不会发送给服务器 ──
${SHARE_CRYPTO_JS}
  function sharePolicy() {
    var codes = Number($('codes').value);
    return {
      openWithin: Number(document.querySelector('input[name="within"]:checked').value),
      sessionSeconds: codes * 60,
      maxCodes: codes,
      closeOnDrop: $('closeOnDrop').checked
    };
  }

  function updateShareSummary() {
    var p = sharePolicy();
    $('dropRow').hidden = p.maxCodes === 1;
    $('shareSummary').textContent = '对方需在 ' + p.openWithin / 60 + ' 分钟内点击显示，' +
      (p.maxCodes === 1 ? '只能显示 1 个付款码。' : '之后约 ' + p.maxCodes + ' 分钟内最多显示 ' + p.maxCodes + ' 个付款码。');
  }

  function shareOpenid() {
    var link = $('link').value.trim();
    var msg = link ? validate(link) : '请先粘贴链接';
    var openid = msg ? '' : new URL(link).searchParams.get('openid');
    if (!msg && !/^[A-Za-z0-9_-]{1,128}$/.test(openid)) msg = 'openid 格式不正确，请重新复制';
    setLinkState(msg);
    return msg ? '' : openid;
  }

  function showShare(on) {
    $('setup').hidden = on;
    $('share').hidden = !on;
    window.scrollTo(0, 0);
  }

  $('shareOpen').addEventListener('click', function () {
    $('formError').hidden = true;
    if (!shareOpenid()) { $('link').focus(); return; }
    if (NEEDS_KEY && !keyValue()) { $('formError').textContent = '请输入访问密钥'; $('formError').hidden = false; return; }
    showShare(true);
  });
  $('shareBack').addEventListener('click', function () { showShare(false); });
  $('shareForm').addEventListener('change', updateShareSummary);

  $('shareForm').addEventListener('submit', async function (e) {
    e.preventDefault();
    var openid = shareOpenid();
    if (!openid) { showShare(false); return; }
    $('shareError').textContent = '';
    $('shareGo').disabled = true;
    try {
      var policy = sharePolicy();
      var secret = crypto.getRandomValues(new Uint8Array(16));
      var manage = crypto.getRandomValues(new Uint8Array(16));
      var enc = await encryptOpenid(openid, policy, secret);
      var headers = { 'Content-Type': 'application/json' };
      if (NEEDS_KEY) headers['X-Access-Key'] = keyValue();
      var res = await fetch('/api/share', {
        method: 'POST', headers: headers,
        body: JSON.stringify({ id: enc.id, iv: enc.iv, ct: enc.ct, policy: policy,
          manageHash: b64u(await crypto.subtle.digest('SHA-256', manage)) })
      });
      var data = await res.json();
      if (!data.ok) throw new Error(data.error.message);
      $('shareLink').value = location.origin + '/s#' + b64u(secret);
      $('manageLink').value = location.origin + '/m#' + enc.id + '.' + b64u(manage);
      $('manageOpen').href = $('manageLink').value;
      $('shareSend').hidden = !navigator.share;
      $('copyHint').textContent = '';
      $('shareForm').hidden = true;
      $('shareResult').hidden = false;
    } catch (err) {
      $('shareError').textContent = err instanceof TypeError ? '创建失败，请检查网络' : (err && err.message) || '创建失败';
    } finally {
      $('shareGo').disabled = false;
    }
  });

  // 复制成功后图标变成对勾，2 秒后恢复
  function flashCopied(btn) {
    var set = function (on) {
      btn.classList.toggle('copied', on);
      btn.querySelector('use').setAttribute('href', on ? '#i-check' : '#i-copy');
    };
    set(true);
    clearTimeout(btn.copiedTimer);
    btn.copiedTimer = setTimeout(function () { set(false); }, 2000);
  }

  $('shareResult').addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var input = $(btn.dataset.copy);
    try {
      await navigator.clipboard.writeText(input.value);
      flashCopied(btn);
      $('copyHint').textContent = input.id === 'shareLink' ? '已复制分享链接，可以发给对方' : '已复制管理链接，请自己保留';
    } catch (err) {
      input.focus(); input.select();
      $('copyHint').textContent = '无法自动复制，请长按链接手动复制';
    }
  });
  $('shareSend').addEventListener('click', function () {
    navigator.share({ title: '付款码', url: $('shareLink').value }).catch(function () {});
  });
  $('shareAgain').addEventListener('click', function () {
    $('shareResult').hidden = true;
    $('shareForm').hidden = false;
  });
  updateShareSummary();
`;

function renderShareShell(nonce, title, body, script = '') {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#f2f2f7" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
<meta name="robots" content="noindex">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<title>${title}</title>
<style nonce="${nonce}">${BASE_CSS}${SHARE_CSS}</style>
</head>
<body>
${ICONS.replace('style="display:none"', 'hidden')}${SHARE_ICONS}
<main>
  <header class="brand">
    <div class="logo">${logoSvg(44)}</div>
    <div><h1>${title}</h1><p>北京理工大学一卡通 · 非官方工具</p></div>
  </header>
${body}
</main>${script && `
<script nonce="${nonce}">
(function () {
  var $ = function (id) { return document.getElementById(id); };
  async function call(path, body) {
    var res = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return res.json();
  }
${script}
})();
</script>`}
</body>
</html>`;
}

const renderDisabledPage = (nonce) => renderShareShell(nonce, '分享付款码', `
  <div class="card"><p class="desc">此部署没有启用分享功能。</p></div>`);

/** /s：对方的页面。载入时不调用任何接口，点击按钮后才取码 */
function renderOpenPage(nonce) {
  return renderShareShell(nonce, '对方分享的付款码', `
  <section class="card" id="intro">
    <p class="desc" id="introText">请到收银台前再点击。付款码显示后约 1 分钟内有效，可显示的次数有限。</p>
    <button class="btn" id="open" type="button">显示付款码</button>
  </section>

  <section id="view" hidden>
    <div class="pay">
      <div class="qr-box loading" id="qrBox">
        <img id="qr" alt="付款码">
        <div class="spinner"></div>
      </div>
      <div class="progress"><i id="bar"></i></div>
      <p class="meta" id="meta"></p>
      <p class="meta" id="session"></p>
    </div>
  </section>

  <div class="alert" id="error" role="alert" hidden>${icon('alert')}<span id="errorText"></span></div>
  <button class="btn btn-secondary" id="retry" type="button" hidden>重试</button>`, `
  var QR_SECONDS = 60;
  var RETRYABLE = ['SHARE_BUSY', 'SHARE_UPSTREAM_ERROR', 'INTERNAL_ERROR'];
  var secret = location.hash.slice(1);
  var busy = false, wakeLock = null, ticker = null;
  var clearAt = 0, nextAt = 0, endAt = 0, codesLeft = 0, period = 1;

  function showError(text, canRetry) {
    $('errorText').textContent = text;
    $('error').hidden = !text;
    $('retry').hidden = !canRetry;
  }

  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }

  function clearQr() {
    $('qr').removeAttribute('src');
    clearAt = 0;
  }

  // 结束：清除二维码并停止一切计时
  function finish(text) {
    clearInterval(ticker);
    ticker = null;
    clearQr();
    nextAt = 0;
    $('view').hidden = true;
    $('intro').hidden = true;
    if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
    showError(text, false);
  }

  async function load() {
    if (busy) return;
    busy = true;
    nextAt = 0;
    $('intro').hidden = true;
    $('view').hidden = false;
    $('qrBox').classList.add('loading');
    if (!clearAt) $('meta').textContent = '正在获取…';
    showError('', false);
    keepAwake();
    var data;
    try { data = await call('/api/share/open', { secret: secret }); }
    catch (e) { data = { ok: false, error: { code: 'INTERNAL_ERROR', message: '网络错误，请检查网络后重试' } }; }
    busy = false;
    $('qrBox').classList.remove('loading');
    if (!data.ok) {
      if (RETRYABLE.indexOf(data.error.code) < 0) { finish(data.error.message); return; }
      if (!clearAt) $('view').hidden = true;
      showError(data.error.message, true);
      return;
    }
    // 只用服务器时间之差，不受手机时钟误差影响
    var now = Date.now();
    endAt = now + (Date.parse(data.sessionEndsAt) - Date.parse(data.fetchedAt));
    clearAt = Math.min(endAt, now + QR_SECONDS * 1000);
    codesLeft = data.codesLeft;
    nextAt = codesLeft > 0 ? now + data.refreshAfter * 1000 : 0;
    if (nextAt >= endAt) nextAt = 0;
    period = ((nextAt || clearAt) - now) / 1000;
    $('qr').src = data.qr;
    if (!ticker) ticker = setInterval(tick, 500);
    tick();
  }

  function tick() {
    var now = Date.now();
    if (clearAt && now >= clearAt) clearQr();
    if (now >= endAt || (!clearAt && codesLeft === 0)) { finish('本次分享已结束，付款码已清除'); return; }
    if (nextAt && now >= nextAt && !document.hidden) { load(); return; }
    var left = Math.max(0, Math.ceil(((nextAt || clearAt) - now) / 1000));
    $('bar').style.transform = 'scaleX(' + Math.min(1, left / period) + ')';
    if (busy) return;
    $('meta').textContent = nextAt ? left + ' 秒后换新码' : clearAt ? '请在 ' + left + ' 秒内付款' : '付款码已清除';
    var s = Math.max(0, Math.ceil((endAt - now) / 1000));
    $('session').textContent = codesLeft > 0
      ? '分享剩余 ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' · 还可显示 ' + codesLeft + ' 个码'
      : '这是最后一个付款码';
  }

  $('open').addEventListener('click', load);
  $('retry').addEventListener('click', load);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !ticker) return;
    wakeLock = null;
    keepAwake();
    tick();
  });

  if (!/^[A-Za-z0-9_-]{22}$/.test(secret)) finish('链接不完整，请让对方重新发送完整的分享链接');
`);
}

/** /m：分享者的管理页 */
function renderManagePage(nonce) {
  return renderShareShell(nonce, '管理分享', `
  <section class="card" id="panel" hidden>
    <dl class="rows">
      <dt>状态</dt><dd id="state"></dd>
      <dt>已显示付款码</dt><dd id="used"></dd>
      <dt>创建时间</dt><dd id="created"></dd>
      <dt id="untilLabel"></dt><dd id="until"></dd>
    </dl>
    <button class="btn btn-danger" id="revoke" type="button" hidden>立即停止分享</button>
    <p class="hint">停止后，已经显示的付款码在约一分钟内可能仍然有效。</p>
  </section>
  <p class="meta" id="loading">正在获取…</p>
  <div class="alert" id="error" role="alert" hidden>${icon('alert')}<span id="errorText"></span></div>
  <button class="btn btn-secondary" id="reload" type="button" hidden>刷新状态</button>`, `
  var parts = location.hash.slice(1).split('.');
  var timer = null, seq = 0;
  var REASONS = {
    revoked: '已停止分享',
    max_codes: '已结束：付款码已全部显示',
    balance_drop: '已结束：检测到余额减少',
    too_many_failures: '已结束：获取失败次数过多'
  };

  function showError(text) {
    $('errorText').textContent = text;
    $('error').hidden = !text;
  }
  function time(iso) { return new Date(iso).toLocaleString('zh-CN', { hour12: false }); }

  function render(d) {
    var ended = d.state === 'ended';
    $('state').textContent = d.state === 'waiting' ? '等待对方打开' : d.state === 'active' ? '对方正在使用'
      : REASONS[d.endReason] || (d.sessionStartedAt ? '已结束：到达时间上限' : '已过期：对方没有按时打开');
    $('used').textContent = d.codesUsed + ' / ' + d.maxCodes;
    $('created').textContent = time(d.createdAt);
    $('untilLabel').textContent = ended ? '结束时间' : '有效至';
    $('until').textContent = time(ended ? d.endedAt : d.sessionEndsAt || d.openBy);
    $('revoke').hidden = ended;
    $('panel').hidden = false;
    $('reload').hidden = ended;
    return ended;
  }

  // 每 10 秒更新一次；seq 用来丢弃较早发出、较晚返回的结果
  async function run(op) {
    var mine = ++seq, ended = false;
    clearTimeout(timer);
    try {
      var data = await call('/api/share/' + op, { id: parts[0], manageToken: parts[1] });
      if (mine !== seq) return;
      showError(data.ok ? '' : data.error.message);
      if (data.ok) ended = render(data);
      else if (data.error.code === 'SHARE_NOT_FOUND') { ended = true; $('panel').hidden = true; $('reload').hidden = true; }
      else $('reload').hidden = false;
    } catch (e) {
      if (mine !== seq) return;
      showError(op === 'revoke' ? '网络错误，分享可能尚未停止，请重试' : '网络错误，请检查网络后重试');
      $('reload').hidden = false;
    }
    $('loading').hidden = true;
    $('revoke').disabled = false;
    if (!ended) timer = setTimeout(function () { if (!document.hidden) run('status'); }, 10000);
  }

  $('reload').addEventListener('click', function () { run('status'); });
  $('revoke').addEventListener('click', function () { $('revoke').disabled = true; run('revoke'); });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !$('reload').hidden && !$('revoke').disabled) run('status');
  });

  var ok = parts.length === 2 && parts.every(function (p) { return /^[A-Za-z0-9_-]{22}$/.test(p); });
  if (ok) run('status');
  else { $('loading').hidden = true; showError('管理链接不完整，请使用创建分享时得到的完整链接'); }
`);
}
