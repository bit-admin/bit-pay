import type { Limits } from '../../shared/limits.ts';
import { call } from './api.ts';
import type { Session } from './session.ts';

export interface LimitInfo extends Limits {
  /** 今天用付款码花的金额（分）；null 表示没有读取到 */
  spentToday: number | null;
  /** 限额仍是分享时调低的值时，原来的限额；active 表示分享还在进行 */
  previous: (Limits & { active: boolean }) | null;
}

export const fetchLimitInfo = (session: Session) =>
  call<LimitInfo & { ok: true }>('/api/limits', { credential: session.credential }, session.accessKey);

/** 今天还能用付款码付多少 */
export const left = (info: LimitInfo): number | null =>
  info.spentToday === null ? null : Math.max(0, info.perDay - info.spentToday);
