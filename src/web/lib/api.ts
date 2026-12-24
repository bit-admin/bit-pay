const TIMEOUT_MS = 30000;

export class ApiFailure extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** 调用本站接口；失败时抛出 ApiFailure，message 可以直接显示给用户 */
export async function call<T = Record<string, unknown>>(path: string, body: unknown, accessKey = ''): Promise<T> {
  let data: any;
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessKey && { 'X-Access-Key': accessKey }) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json();
  } catch {
    throw new ApiFailure('NETWORK', '网络错误，请检查网络后重试');
  }
  if (!data.ok) throw new ApiFailure(data.error.code, data.error.message);
  return data;
}

export const asFailure = (err: unknown): ApiFailure =>
  err instanceof ApiFailure ? err : new ApiFailure('UNKNOWN', '发生错误，请重试');

/** 出现这些错误时，保存的凭证已经不能用，需要重新粘贴链接 */
export const needsNewLink = (code: string): boolean =>
  ['CREDENTIAL_INVALID', 'CREDENTIAL_EXPIRED', 'OPENID_INVALID', 'UNAUTHORIZED'].includes(code);
