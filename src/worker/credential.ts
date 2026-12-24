// 凭证：Worker 用 SEAL_KEY 加密的 { openid, 签发时间, 到期时间 }。
// 浏览器只保存这个不透明的字符串，看不到也不保存 openid；到期时间由 Worker 检查，无法在浏览器里改动。
import { OPENID_RE } from '../shared/link.ts';
import { MAX_VALIDITY_DAYS } from '../shared/validity.ts';
import { ApiError } from './errors.ts';
import { openData, sealData } from './sealed.ts';

const DAY_MS = 86400000;

export async function seal(secret: string | undefined, openid: string, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > MAX_VALIDITY_DAYS) {
    throw new ApiError(400, 'INVALID_VALIDITY', `有效期必须是 1–${MAX_VALIDITY_DAYS} 天`);
  }
  const issuedAt = Date.now();
  const expiresAt = issuedAt + days * DAY_MS;
  return { credential: await sealData(secret, 'credential', { openid, issuedAt, expiresAt }), issuedAt, expiresAt };
}

export async function unseal(secret: string | undefined, credential: unknown): Promise<string> {
  const data = await openData<{ openid: string; expiresAt: number }>(secret, 'credential', credential);
  if (!data || !OPENID_RE.test(data.openid)) {
    throw new ApiError(401, 'CREDENTIAL_INVALID', '保存的凭证无效，请重新粘贴一卡通链接');
  }
  if (Date.now() >= data.expiresAt) {
    throw new ApiError(401, 'CREDENTIAL_EXPIRED', '保存的凭证已到期，请重新粘贴一卡通链接');
  }
  return data.openid;
}
