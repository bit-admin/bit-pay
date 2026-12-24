// 用 SEAL_KEY 加密数据，交给浏览器保管。浏览器看不到内容，也无法改动；不同用途的数据不能混用。
import { b64u, hkdf, randomBytes, unb64u, utf8 } from '../shared/encoding.ts';
import { ApiError } from './errors.ts';

type Purpose = 'credential' | 'ticket';
const PREFIX = 'v1.';
const SEALED_RE = /^v1\.[A-Za-z0-9_-]{40,1400}$/;
const aad = (purpose: Purpose) => utf8(`bit-pay-${purpose}-v1`);

async function sealKey(secret: string | undefined, purpose: Purpose): Promise<CryptoKey> {
  if (!secret || secret.length < 32) {
    throw new ApiError(500, 'SEAL_KEY_MISSING', '部署者没有设置 SEAL_KEY（至少 32 个字符）');
  }
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    hkdf(`bit-pay/${purpose}`), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sealData(secret: string | undefined, purpose: Purpose, data: unknown): Promise<string> {
  const key = await sealKey(secret, purpose);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(purpose) }, key, utf8(JSON.stringify(data))));
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv);
  packed.set(ct, iv.length);
  return PREFIX + b64u(packed);
}

/** 内容不是由本 Worker 加密、或用途不符时返回 null */
export async function openData<T>(secret: string | undefined, purpose: Purpose, sealed: unknown): Promise<T | null> {
  const key = await sealKey(secret, purpose);
  if (typeof sealed !== 'string' || !SEALED_RE.test(sealed)) return null;
  try {
    const packed = unb64u(sealed.slice(PREFIX.length));
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: packed.subarray(0, 12), additionalData: aad(purpose) }, key, packed.subarray(12))));
  } catch {
    return null;
  }
}

/** 账号对应的 LimitGuard 名称：没有 SEAL_KEY 就无法由 openid 算出，也无法反推 openid */
export async function accountId(secret: string, openid: string): Promise<string> {
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveBits']);
  return b64u(await crypto.subtle.deriveBits(hkdf(`bit-pay/account/${openid}`), base, 128));
}
