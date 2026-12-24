import { utf8 } from '../shared/encoding.ts';
import { ApiError } from './errors.ts';

const MAX_BODY = 4096;

/** 读取小体积 JSON；边读边限制大小 */
export async function readJson(request: Request): Promise<unknown> {
  const type = (request.headers.get('Content-Type') || '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'application/json') throw new ApiError(415, 'JSON_REQUIRED', '请求体必须是 JSON');

  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw new ApiError(413, 'BODY_TOO_LARGE', '请求体过大');
      }
      text += decoder.decode(value, { stream: true });
    }
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new ApiError(400, 'BAD_JSON', '请求体不是有效的 JSON');
  }
}

/** 字段必须恰好是这些：多余字段（例如误传的 link、openid）一律拒绝 */
export function hasExactly<K extends string>(obj: unknown, keys: readonly K[]): obj is Record<K, unknown> {
  return Boolean(obj) && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj!).length === keys.length && keys.every((k) => Object.hasOwn(obj!, k));
}

export function timingSafeEqual(a: string, b: string): boolean {
  const x = utf8(a);
  const y = utf8(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** 只认请求头里的密钥，避免密钥进入访问日志 */
export function checkAccessKey(request: Request, expected: string | undefined): void {
  if (expected && !timingSafeEqual(request.headers.get('X-Access-Key') || '', expected)) {
    throw new ApiError(401, 'UNAUTHORIZED', '访问密钥错误或缺失');
  }
}
