// 分享付款码的加解密；浏览器（加密）和 Worker（解密）共用同一份代码。
// 链接 # 后的 128 位随机数派生出记录 ID 和 AES 密钥。加密只在分享者的浏览器里进行。
// 这不是端到端加密：对方取码时，Worker 会在内存中短暂接触明文。
import { b64u, type Bytes, hkdf, randomBytes, unb64u, utf8 } from './encoding.ts';

export interface SharePolicy {
  openWithin: number;
  sessionSeconds: number;
  maxCodes: number;
  closeOnDrop: boolean;
  /** 对方总共最多能花多少（分）；null 表示不调整限额 */
  capCents: number | null;
  /** 分享结束后恢复原来的限额 */
  restoreLimit: boolean;
}

export interface Encrypted {
  iv: string;
  ct: string;
}

export const POLICY_RANGES = { openWithin: [300, 86400], sessionSeconds: [60, 600], maxCodes: [1, 10] } as const;

export async function deriveShare(secret: Bytes): Promise<{ id: string; key: CryptoKey }> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const id = b64u(await crypto.subtle.deriveBits(hkdf('bit-pay/id'), base, 128));
  const key = await crypto.subtle.deriveKey(
    hkdf('bit-pay/key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { id, key };
}

// 把分享规则一并认证：规则被改动后解密会失败
const shareAad = (id: string, p: SharePolicy) => utf8(
  ['bit-pay-share-v2', id, p.openWithin, p.sessionSeconds, p.maxCodes, p.closeOnDrop ? 1 : 0,
    p.capCents ?? 'none', p.restoreLimit ? 1 : 0].join('|'));

/** 加密的内容是 Worker 签发的凭证（见 src/worker/credential.ts），不是 openid 本身 */
export async function encryptCredential(credential: string, policy: SharePolicy, secret: Bytes): Promise<Encrypted & { id: string }> {
  const { id, key } = await deriveShare(secret);
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: shareAad(id, policy) }, key, utf8(credential));
  return { id, iv: b64u(iv), ct: b64u(ct) };
}

export async function decryptCredential(rec: Encrypted, policy: SharePolicy, id: string, key: CryptoKey): Promise<string> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: unb64u(rec.iv), additionalData: shareAad(id, policy) }, key, unb64u(rec.ct));
  return new TextDecoder().decode(plain);
}
