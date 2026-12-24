// 凭证：Worker 用 SEAL_KEY 加密的 { openid, 签发时间, 到期时间 }。
// 浏览器只保存这个不透明的字符串，看不到也不保存 openid；到期时间由 Worker 检查，无法在浏览器里改动。
import { b64u, hkdf, randomBytes, unb64u, utf8 } from '../shared/encoding.ts';
import { OPENID_RE } from '../shared/link.ts';
import { MAX_VALIDITY_DAYS } from '../shared/validity.ts';
import { ApiError } from './errors.ts';

const PREFIX = 'v1.';
const CREDENTIAL_RE = /^v1\.[A-Za-z0-9_-]{40,400}$/;
const DAY_MS = 86400000;
const AAD = utf8('bit-pay-credential-v1');

async function sealKey(secret: string | undefined): Promise<CryptoKey> {
  if (!secret || secret.length < 32) {
    throw new ApiError(500, 'SEAL_KEY_MISSING', '部署者没有设置 SEAL_KEY（至少 32 个字符）');
  }
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    hkdf('bit-pay/credential'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(secret: string | undefined, openid: string, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_VALIDITY_DAYS) {
    throw new ApiError(400, 'INVALID_VALIDITY', `有效期必须是 1–${MAX_VALIDITY_DAYS} 天`);
  }
  const key = await sealKey(secret);
  const issuedAt = Date.now();
  const expiresAt = issuedAt + days * DAY_MS;
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: AAD }, key, utf8(JSON.stringify({ openid, issuedAt, expiresAt }))));
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv);
  packed.set(ct, iv.length);
  return { credential: PREFIX + b64u(packed), issuedAt, expiresAt };
}

export async function unseal(secret: string | undefined, credential: unknown): Promise<string> {
  const key = await sealKey(secret);
  const invalid = () => new ApiError(401, 'CREDENTIAL_INVALID', '保存的凭证无效，请重新粘贴一卡通链接');
  if (typeof credential !== 'string' || !CREDENTIAL_RE.test(credential)) throw invalid();

  let data: { openid: string; expiresAt: number };
  try {
    const packed = unb64u(credential.slice(PREFIX.length));
    data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: packed.subarray(0, 12), additionalData: AAD }, key, packed.subarray(12))));
  } catch {
    throw invalid();
  }
  if (!OPENID_RE.test(data.openid)) throw invalid();
  if (Date.now() >= data.expiresAt) {
    throw new ApiError(401, 'CREDENTIAL_EXPIRED', '保存的凭证已到期，请重新粘贴一卡通链接');
  }
  return data.openid;
}
