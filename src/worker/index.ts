/**
 * BIT 付款码 · Worker 入口。静态页面由 Workers Assets 提供，这里只处理 /api/* 和 /health。
 * 所有 /api 接口仅限本站页面同源调用。openid 是凭证：不要写进日志或错误信息。
 */
import { Hono } from 'hono';
import { rangeError } from '../shared/dates.ts';
import { limitError, type Limits } from '../shared/limits.ts';
import { parseLink } from '../shared/link.ts';
import { seal, unseal } from './credential.ts';
import type { Env } from './env.ts';
import { ApiError } from './errors.ts';
import { checkAccessKey, hasExactly, readJson } from './http.ts';
import { callGuard } from './guard-client.ts';
import { issueTicket, payStatus } from './pay-status.ts';
import { fetchAccount, fetchCard, fetchTransactions, openSession, readLimits, spentToday, writeLimits } from './school.ts';
import { REFRESH_SECONDS, shareCreate, shareManage, shareOpen } from './share.ts';

export { LimitGuard } from './limit-guard.ts';
export { ShareSession } from './share-session.ts';

const app = new Hono<{ Bindings: Env }>();

app.use(async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Robots-Tag', 'noindex');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.get('/health', (c) => c.json({ ok: true }));
app.get('/api/config', (c) => c.json({ ok: true, needsKey: Boolean(c.env.ACCESS_KEY) }));

app.use('/api/*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (c.req.method === 'OPTIONS' || (origin !== undefined && origin !== new URL(c.req.url).origin)) {
    throw new ApiError(403, 'FORBIDDEN_ORIGIN', '不允许跨域请求');
  }
  if (c.req.method !== 'POST') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '只支持 POST');
  await next();
});

/** 用一卡通链接换取有期限的凭证；同时确认链接有效 */
app.post('/api/credential', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['link', 'days']) || typeof body.link !== 'string') {
    throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  }
  const link = parseLink(body.link);
  if ('code' in link) throw new ApiError(400, link.code, link.message);
  const sealed = await seal(c.env.SEAL_KEY, link.openid, body.days as number);
  const account = await fetchAccount(link.openid);
  return c.json({ ok: true, ...sealed, ...account });
});

app.post('/api/card', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['credential'])) throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  const openid = await unseal(c.env.SEAL_KEY, body.credential);
  const card = await fetchCard(openid);
  return c.json({
    ok: true,
    balance: card.balance,
    code: card.code,
    qr: card.qrBase64 ? `data:image/png;base64,${card.qrBase64}` : null,
    fetchedAt: card.fetchedAt,
    refreshAfter: REFRESH_SECONDS,
    ticket: await issueTicket(c.env.SEAL_KEY, openid, card),
  });
});

/** 查询一个付款码的付款结果；ticket 随付款码一起返回 */
app.post('/api/pay-status', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['ticket'])) throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  return c.json({ ok: true, ...await payStatus(c.env.SEAL_KEY, body.ticket) });
});

app.post('/api/transactions', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['credential', 'from', 'to'])) throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  const openid = await unseal(c.env.SEAL_KEY, body.credential);
  const message = rangeError(body.from, body.to);
  if (message) throw new ApiError(400, 'INVALID_RANGE', message);
  return c.json({ ok: true, ...await fetchTransactions(openid, body.from as string, body.to as string) });
});

app.post('/api/limits', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['credential'])) throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  const openid = await unseal(c.env.SEAL_KEY, body.credential);
  const session = await openSession(openid);
  const limits = await readLimits(session);
  // 附加信息读取失败时不影响限额本身
  const [spent, guard] = await Promise.all([
    spentToday(session).catch(() => null),
    callGuard<{ previous: unknown }>(c.env, openid, 'previous', { current: limits }).catch(() => null),
  ]);
  return c.json({ ok: true, ...limits, spentToday: spent, previous: guard?.previous ?? null });
});

app.post('/api/limits/update', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  const body = await readJson(c.req.raw);
  if (!hasExactly(body, ['credential', 'perPayment', 'perDay'])) throw new ApiError(400, 'BAD_REQUEST', '请求参数不正确');
  const openid = await unseal(c.env.SEAL_KEY, body.credential);
  const message = limitError(body.perPayment, body.perDay);
  if (message) throw new ApiError(400, 'INVALID_LIMITS', message);
  const { perPayment, perDay } = body as unknown as Limits;
  return c.json({ ok: true, ...await writeLimits(await openSession(openid), { perPayment, perDay }) });
});

app.post('/api/share', async (c) => {
  checkAccessKey(c.req.raw, c.env.ACCESS_KEY);
  await shareCreate(c.env, await readJson(c.req.raw));
  return c.json({ ok: true }, 201);
});
app.post('/api/share/open', async (c) => {
  const { data, cookie } = await shareOpen(c.env, await readJson(c.req.raw), c.req.raw);
  if (cookie) c.header('Set-Cookie', cookie);
  return c.json(data);
});
app.post('/api/share/status', async (c) => c.json(await shareManage(c.env, await readJson(c.req.raw), 'status')));
app.post('/api/share/revoke', async (c) => c.json(await shareManage(c.env, await readJson(c.req.raw), 'revoke')));

app.notFound((c) => c.json({ ok: false, error: { code: 'NOT_FOUND', message: '未知路径' } }, 404));
app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json({ ok: false, error: { code: err.code, message: err.message } }, err.status as 400);
  }
  console.error('Unexpected error:', err.name); // 不输出任何可能包含 openid 的内容
  return c.json({ ok: false, error: { code: 'INTERNAL_ERROR', message: '服务器内部错误' } }, 500);
});

export default app;
