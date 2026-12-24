import type { Env } from './env.ts';
import { ApiError } from './errors.ts';
import { accountId } from './sealed.ts';

export async function callGuardById<T = { ok: true }>(env: Env, id: string, op: string, payload: unknown): Promise<T> {
  const stub = env.LIMITS.get(env.LIMITS.idFromName(id));
  const res = await stub.fetch(`https://limits/${op}`, { method: 'POST', body: JSON.stringify(payload) });
  const data = await res.json<any>();
  if (!res.ok) throw new ApiError(res.status, data.code, data.message);
  return data;
}

export const callGuard = async <T = { ok: true }>(env: Env, openid: string, op: string, payload: unknown): Promise<T> =>
  callGuardById<T>(env, await accountId(env.SEAL_KEY, openid), op, payload);
