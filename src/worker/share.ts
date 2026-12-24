// 分享付款码：接口处理。状态由 ShareSession 保存，明文凭证只在这里的内存中短暂出现。
import { b64u, randomBytes, sha256, unb64u } from '../shared/encoding.ts';
import { decryptCredential, deriveShare, type Encrypted, POLICY_RANGES, type SharePolicy } from '../shared/share.ts';
import { MAX_PER_DAY } from '../shared/limits.ts';
import { unseal } from './credential.ts';
import type { Env } from './env.ts';
import { ApiError } from './errors.ts';
import { callGuard, callGuardById } from './guard-client.ts';
import { hasExactly } from './http.ts';
import { CODE_GRACE_MS, type LimitState } from './limit-guard.ts';
import { type Card, fetchCard } from './school.ts';
import { accountId } from './sealed.ts';

export const REFRESH_SECONDS = 55;
export const SHARE_UPSTREAM_DEADLINE_MS = 20000; // 必须小于 share-session.ts 的 LEASE_MS

const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // 128 位
const HASH_RE = /^[A-Za-z0-9_-]{43}$/; // SHA-256
const IV_RE = /^[A-Za-z0-9_-]{16}$/; // 96 位
const CT_RE = /^[A-Za-z0-9_-]{64,560}$/; // 加密后的凭证

const matches = (re: RegExp, v: unknown): v is string => typeof v === 'string' && re.test(v);
const badShare = () => new ApiError(400, 'INVALID_SHARE', '分享参数不正确');

function checkPolicy(p: unknown): SharePolicy {
  if (!hasExactly(p, ['openWithin', 'sessionSeconds', 'maxCodes', 'closeOnDrop', 'capCents', 'restoreLimit'])) throw badShare();
  for (const [k, [min, max]] of Object.entries(POLICY_RANGES)) {
    const v = p[k as keyof typeof POLICY_RANGES];
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw badShare();
  }
  if (typeof p.closeOnDrop !== 'boolean' || typeof p.restoreLimit !== 'boolean') throw badShare();
  const cap = p.capCents;
  if (cap === null ? p.restoreLimit : !Number.isInteger(cap) || (cap as number) < 1 || (cap as number) > MAX_PER_DAY) throw badShare();
  return p as unknown as SharePolicy;
}

async function callShare<T>(env: Env, id: string, op: string, payload: unknown): Promise<T> {
  const stub = env.SHARES.get(env.SHARES.idFromName(id));
  const res = await stub.fetch(`https://share/${op}`, { method: 'POST', body: JSON.stringify(payload) });
  const data = await res.json<any>();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message);
  return data;
}

export async function shareCreate(env: Env, body: unknown): Promise<void> {
  if (!hasExactly(body, ['id', 'iv', 'ct', 'policy', 'manageHash']) || !matches(TOKEN_RE, body.id) ||
      !matches(IV_RE, body.iv) || !matches(CT_RE, body.ct) || !matches(HASH_RE, body.manageHash)) {
    throw badShare();
  }
  const { id, iv, ct, manageHash } = body;
  await callShare(env, id, 'create', { iv, ct, manageHash, policy: checkPolicy(body.policy) });
}

export async function shareManage(env: Env, body: unknown, op: 'status' | 'revoke'): Promise<Record<string, unknown>> {
  if (!hasExactly(body, ['id', 'manageToken']) || !matches(TOKEN_RE, body.id) || !matches(TOKEN_RE, body.manageToken)) {
    throw badShare();
  }
  const { guardId, ...status } = await callShare<{ guardId: string | null }>(
    env, body.id, op, { manageHash: await sha256(unb64u(body.manageToken)) });
  let limitState: LimitState | null = null;
  if (guardId) {
    const shareId = body.id;
    // 已显示的付款码仍可能有效，因此停止分享后也要等它过期再恢复限额
    if (op === 'revoke') await callGuardById(env, guardId, 'finish', { shareId, at: Date.now() + CODE_GRACE_MS });
    limitState = (await callGuardById<{ state: LimitState | null }>(env, guardId, 'status', { shareId })).state;
  }
  return { ...status, limitState };
}

type Lease = Encrypted & { rid: string; policy: SharePolicy };

export async function shareOpen(env: Env, body: unknown, request: Request) {
  if (!hasExactly(body, ['secret']) || !matches(TOKEN_RE, body.secret)) throw badShare();
  const { id, key } = await deriveShare(unb64u(body.secret));

  const cookieName = `__Host-bp-${id.slice(0, 8)}`;
  const existing = readCookie(request, cookieName);
  const token = matches(TOKEN_RE, existing) ? existing : b64u(randomBytes(16));

  const lease = await callShare<Lease>(env, id, 'reserve', { tokenHash: await sha256(unb64u(token)) });
  const { capCents, restoreLimit } = lease.policy;
  let card: Card;
  let guardId: string | null = null;
  try {
    const openid = await openLease(env, lease, id, key);
    const deadline = Date.now() + SHARE_UPSTREAM_DEADLINE_MS;
    if (capCents !== null) {
      guardId = await accountId(env.SEAL_KEY, openid);
      await applyCap(env, openid, { shareId: id, capCents, restore: restoreLimit, openid, deadline });
    }
    card = await fetchSharedCard(openid, deadline);
  } catch (err) {
    // 失败不消耗次数；若归还也失败，占用会在 LEASE_MS 后自动失效
    await callShare(env, id, 'release', { rid: lease.rid }).catch(() => {});
    throw err;
  }

  // 只有 commit 通过（期间未被停止、未到期、余额未下降）才返回二维码
  let committed: { sessionEndsAt: number; codesLeft: number };
  try {
    committed = await callShare(env, id, 'commit', { rid: lease.rid, cents: toCents(card.balance), guardId });
  } catch (err) {
    if (guardId) await callGuardById(env, guardId, 'finish', { shareId: id, at: Date.now() + CODE_GRACE_MS }).catch(() => {});
    throw err;
  }
  const { sessionEndsAt, codesLeft } = committed;
  if (guardId) {
    // 最后一个付款码过期后再恢复限额。失败时不返回二维码，否则限额可能在付款码仍有效时就恢复
    await callGuardById(env, guardId, 'extend', { shareId: id, at: (codesLeft ? sessionEndsAt : Date.now()) + CODE_GRACE_MS });
  }
  const maxAge = Math.max(1, Math.ceil((sessionEndsAt - Date.now()) / 1000));
  return {
    data: {
      ok: true,
      qr: `data:image/png;base64,${card.qrBase64}`,
      fetchedAt: card.fetchedAt,
      refreshAfter: REFRESH_SECONDS,
      sessionEndsAt: new Date(sessionEndsAt).toISOString(),
      codesLeft,
      capCents,
    },
    cookie: token === existing ? null
      : `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Strict`,
  };
}

async function openLease(env: Env, lease: Lease, id: string, key: CryptoKey): Promise<string> {
  try {
    return await unseal(env.SEAL_KEY, await decryptCredential(lease, lease.policy, id, key));
  } catch {
    throw new ApiError(422, 'SHARE_INVALID', '分享内容无效或已过期，请联系对方重新创建');
  }
}

/** 取码前调低限额；没有确认生效就不出码 */
async function applyCap(env: Env, openid: string, payload: Record<string, unknown>): Promise<void> {
  try {
    await callGuard(env, openid, 'apply', payload);
  } catch (err) {
    if (err instanceof ApiError && err.code.startsWith('SHARE_LIMIT_')) throw err;
    throw new ApiError(502, 'SHARE_UPSTREAM_ERROR', '暂时无法设置对方指定的限额，请稍后重试');
  }
}

/** 不把学校服务器返回的任何细节转告对方 */
async function fetchSharedCard(openid: string, deadline: number): Promise<Card> {
  const card = await fetchCard(openid, deadline).catch(() => null);
  if (!card?.qrBase64) {
    throw new ApiError(502, 'SHARE_UPSTREAM_ERROR', '暂时无法从学校服务器获取付款码，请稍后重试');
  }
  return card;
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** 余额字符串 → 整数分；无法识别时返回 null（跳过余额比较） */
export function toCents(balance: string | null): number | null {
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(balance || '');
  return m ? Number(m[1]) * 100 + Number(((m[2] || '') + '00').slice(0, 2)) : null;
}
