// 分享付款码：接口处理。状态由 ShareSession 保存，明文凭证只在这里的内存中短暂出现。
import { b64u, randomBytes, sha256, unb64u } from '../shared/encoding.ts';
import { decryptCredential, deriveShare, type Encrypted, POLICY_RANGES, type SharePolicy } from '../shared/share.ts';
import { unseal } from './credential.ts';
import type { Env } from './env.ts';
import { ApiError } from './errors.ts';
import { hasExactly } from './http.ts';
import { type Card, fetchCard } from './school.ts';

export const REFRESH_SECONDS = 55;
export const SHARE_UPSTREAM_DEADLINE_MS = 20000; // 必须小于 share-session.ts 的 LEASE_MS

const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // 128 位
const HASH_RE = /^[A-Za-z0-9_-]{43}$/; // SHA-256
const IV_RE = /^[A-Za-z0-9_-]{16}$/; // 96 位
const CT_RE = /^[A-Za-z0-9_-]{64,560}$/; // 加密后的凭证

const matches = (re: RegExp, v: unknown): v is string => typeof v === 'string' && re.test(v);
const badShare = () => new ApiError(400, 'INVALID_SHARE', '分享参数不正确');

function checkPolicy(p: unknown): SharePolicy {
  if (!hasExactly(p, ['openWithin', 'sessionSeconds', 'maxCodes', 'closeOnDrop'])) throw badShare();
  for (const [k, [min, max]] of Object.entries(POLICY_RANGES)) {
    const v = p[k as keyof typeof POLICY_RANGES];
    if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw badShare();
  }
  if (typeof p.closeOnDrop !== 'boolean') throw badShare();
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
  return callShare(env, body.id, op, { manageHash: await sha256(unb64u(body.manageToken)) });
}

type Lease = Encrypted & { rid: string; policy: SharePolicy };

export async function shareOpen(env: Env, body: unknown, request: Request) {
  if (!hasExactly(body, ['secret']) || !matches(TOKEN_RE, body.secret)) throw badShare();
  const { id, key } = await deriveShare(unb64u(body.secret));

  const cookieName = `__Host-bp-${id.slice(0, 8)}`;
  const existing = readCookie(request, cookieName);
  const token = matches(TOKEN_RE, existing) ? existing : b64u(randomBytes(16));

  const lease = await callShare<Lease>(env, id, 'reserve', { tokenHash: await sha256(unb64u(token)) });
  let card: Card;
  try {
    card = await fetchSharedCard(env, lease, id, key);
  } catch (err) {
    // 失败不消耗次数；若归还也失败，占用会在 LEASE_MS 后自动失效
    await callShare(env, id, 'release', { rid: lease.rid }).catch(() => {});
    throw err;
  }

  // 只有 commit 通过（期间未被停止、未到期、余额未下降）才返回二维码
  const { sessionEndsAt, codesLeft } = await callShare<{ sessionEndsAt: number; codesLeft: number }>(
    env, id, 'commit', { rid: lease.rid, cents: toCents(card.balance) });
  const maxAge = Math.max(1, Math.ceil((sessionEndsAt - Date.now()) / 1000));
  return {
    data: {
      ok: true,
      qr: `data:image/png;base64,${card.qrBase64}`,
      fetchedAt: card.fetchedAt,
      refreshAfter: REFRESH_SECONDS,
      sessionEndsAt: new Date(sessionEndsAt).toISOString(),
      codesLeft,
    },
    cookie: token === existing ? null
      : `${cookieName}=${token}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Strict`,
  };
}

/** openid 明文只存在于这个函数的调用期间 */
async function fetchSharedCard(env: Env, lease: Lease, id: string, key: CryptoKey): Promise<Card> {
  let openid: string;
  try {
    openid = await unseal(env.SEAL_KEY, await decryptCredential(lease, lease.policy, id, key));
  } catch {
    throw new ApiError(422, 'SHARE_INVALID', '分享内容无效或已过期，请让对方重新创建');
  }
  // 不把学校服务器返回的任何细节转告对方
  const card = await fetchCard(openid, Date.now() + SHARE_UPSTREAM_DEADLINE_MS).catch(() => null);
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
