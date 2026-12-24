// 限额分享：Durable Object（每个一卡通账号一个实例，名称见 accountId）。
// 对方每次取码前把付款码限额调低，这个付款码过期后恢复；下次取码时再调低到同一个总额。
// openid 只放在内存里，绝不写入存储：未完成的计时器会让实例留在内存中，每次只需要约 2 分钟。
// 如果实例在此期间重启，openid 就没有了，限额保持调低，由用户在限额页面一键恢复。
import { today } from '../shared/dates.ts';
import type { Limits } from '../shared/limits.ts';
import { ApiError } from './errors.ts';
import { openSession, readLimits, spentToday, writeLimits } from './school.ts';

export const CODE_GRACE_MS = 90000; // 付款码显示后约 1 分钟内有效，再留一些余量
const PENDING_MS = 120000; // 已调低限额、但还没有显示付款码时的等待时间
const RETRY_MS = 10000;
const MAX_ATTEMPTS = 3;
const MIDNIGHT_MARGIN_MS = 120000; // 每天限额在零点重置，临近零点不再出码
const KEEP_MS = 7 * 86400000; // 不能短于分享的最长有效时间，否则同一个分享会重新计算总额
const DAY_MS = 86400000;

/** applied 已调低；restored 已恢复；failed 恢复失败；changed 用户自己改过；kept 按设置保持调低 */
export type LimitState = 'applied' | 'restored' | 'failed' | 'changed' | 'kept';

interface GuardRecord {
  shareId: string;
  state: LimitState;
  restore: boolean;
  original: Limits;
  applied: Limits;
  /** 学校是否已确认调低生效 */
  confirmed: boolean;
  /** 每个分享第一次算出的限额。两次取码之间会恢复限额，也可能用过另一个分享，因此按分享分别保存 */
  caps: Record<string, { target: Limits; day: string; at: number }>;
  activeUntil: number;
  attempts: number;
  purgeAt: number;
}

interface ApplyRequest {
  shareId: string;
  capCents: number;
  restore: boolean;
  openid: string;
  deadline: number;
}

const same = (a: Limits, b: Limits) => a.perPayment === b.perPayment && a.perDay === b.perDay;
const lower = (a: Limits, b: Limits): Limits => ({
  perPayment: Math.min(a.perPayment, b.perPayment), perDay: Math.min(a.perDay, b.perDay),
});
const changedError = () => new ApiError(410, 'SHARE_LIMIT_CHANGED', '付款码限额已被修改，请联系对方重新创建分享');
const nextDayError = () => new ApiError(410, 'SHARE_LIMIT_DAY_OVER', '累计消费上限仅在首次显示付款码的当天有效，请联系对方重新创建分享');
const midnightError = () => new ApiError(409, 'SHARE_LIMIT_MIDNIGHT', '每天限额即将在零点重置，请在零点后重试');

export class LimitGuard {
  private storage: DurableObjectStorage;
  private openid: string | null = null;
  private keepAlive: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(state: DurableObjectState) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    const op = new URL(request.url).pathname.slice(1);
    const body = await request.json<any>();
    try {
      return Response.json(await this.exclusive(() => this.handle(op, body)));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      return Response.json({ code: err.code, message: err.message }, { status: err.status });
    }
  }

  async alarm(): Promise<void> {
    await this.exclusive(() => this.tick());
  }

  /** 请求学校期间可能有其他调用进来，因此逐个执行 */
  private exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run);
    this.queue = result.catch(() => {});
    return result;
  }

  private async handle(op: string, body: any): Promise<unknown> {
    if (op === 'apply') return this.apply(body);
    const rec = this.load();
    switch (op) {
      case 'extend': // 显示了付款码：等到它过期
        if (rec?.shareId === body.shareId && rec?.state === 'applied') {
          rec.activeUntil = body.at;
          await this.save(rec);
        }
        return { ok: true };
      case 'status':
        return { state: rec?.shareId === body.shareId ? rec!.state : null };
      case 'previous': { // 限额仍是分享时调低的值：告诉用户原来是多少
        const lowered = rec && ['applied', 'failed', 'kept'].includes(rec.state) && same(rec.applied, body.current) &&
          !same(rec.applied, rec.original);
        return { previous: lowered ? { ...rec.original, active: rec.state === 'applied' } : null };
      }
      default: throw new ApiError(404, 'NOT_FOUND', '未知操作');
    }
  }

  private async apply({ shareId, capCents, restore, openid, deadline }: ApplyRequest) {
    const now = Date.now();
    const nearMidnight = DAY_MS - ((now + 8 * 3600000) % DAY_MS) < MIDNIGHT_MARGIN_MS;
    const old = this.load();
    const mine = old?.shareId === shareId ? old : null;
    const cap = old?.caps?.[shareId]; // 旧版本的记录没有 caps
    if (cap && (nearMidnight || cap.day !== today(now))) throw nextDayError();
    if (nearMidnight) throw midnightError();
    if (old && !mine && old.state === 'applied' && now < old.activeUntil) {
      throw new ApiError(409, 'SHARE_LIMIT_BUSY', '对方的另一个限额分享正在使用中，请稍后重试');
    }
    if (mine?.state === 'changed') throw changedError();

    const session = await openSession(openid, deadline);
    const current = await readLimits(session);
    const lowered = old !== null && old.state !== 'restored' && old.state !== 'changed' && same(current, old.applied);
    if (mine && mine.state !== 'restored' && mine.confirmed && !lowered) {
      mine.state = 'changed';
      this.openid = null;
      await this.save(mine);
      throw changedError();
    }

    // 上一次分享调低后没有恢复时，以调低之前的限额为准
    const original = lowered ? old.original : current;
    // 同一个分享沿用第一次算出的限额，这样多个付款码共用一个总额
    let target: Limits;
    if (cap) {
      target = lower(cap.target, original);
    } else {
      const perDay = Math.min(await spentToday(session) + capCents, original.perDay);
      target = { perPayment: Math.min(capCents, original.perPayment, perDay), perDay };
    }

    const caps = Object.fromEntries(Object.entries(old?.caps ?? {}).filter(([, c]) => now - c.at < KEEP_MS));
    caps[shareId] = cap ?? { target, day: today(now), at: now };

    // 先记录再修改：即使修改时超时，之后也能恢复
    const rec: GuardRecord = {
      shareId, state: 'applied', restore, original, applied: target, confirmed: false, caps,
      activeUntil: Math.max(mine?.state === 'applied' ? mine.activeUntil : 0, now + PENDING_MS), attempts: 0, purgeAt: 0,
    };
    this.openid = restore ? openid : null;
    await this.save(rec);
    if (!same(current, target)) await writeLimits(session, target);
    rec.confirmed = true;
    await this.save(rec);
    return { ok: true };
  }

  /** 由闹钟触发：付款码过期后恢复限额，最多尝试 3 次；最后清除记录 */
  private async tick(): Promise<void> {
    const rec = this.load();
    if (!rec) return;
    const now = Date.now();
    if (rec.state !== 'applied') {
      if (now >= rec.purgeAt) await this.storage.deleteAll();
      else await this.save(rec);
      return;
    }
    if (now < rec.activeUntil) return this.save(rec);
    if (!rec.restore) rec.state = 'kept';
    else if (!this.openid) rec.state = 'failed';
    else {
      try {
        rec.state = await this.restore(rec, this.openid);
      } catch {
        rec.attempts++;
        if (rec.attempts >= MAX_ATTEMPTS) rec.state = 'failed';
        else rec.activeUntil = Date.now() + RETRY_MS;
      }
    }
    if (rec.state !== 'applied') this.openid = null;
    await this.save(rec);
  }

  private async restore(rec: GuardRecord, openid: string): Promise<LimitState> {
    const session = await openSession(openid);
    const current = await readLimits(session);
    if (same(current, rec.original)) return 'restored';
    if (!same(current, rec.applied)) return 'changed'; // 用户自己改过，不要覆盖
    await writeLimits(session, rec.original);
    return 'restored';
  }

  private load(): GuardRecord | null {
    return this.storage.kv.get<GuardRecord>('rec') ?? null;
  }

  private async save(rec: GuardRecord): Promise<void> {
    if (rec.state !== 'applied' && !rec.purgeAt) rec.purgeAt = Date.now() + KEEP_MS;
    this.storage.kv.put('rec', rec);
    await this.storage.setAlarm(rec.state === 'applied' ? rec.activeUntil : rec.purgeAt);
    // 闹钟负责执行；这个计时器只用来让实例（和内存里的 openid）保持到那时
    clearTimeout(this.keepAlive);
    this.keepAlive = undefined;
    if (this.openid) {
      this.keepAlive = setTimeout(() => {}, rec.activeUntil - Date.now() + 60000);
      (this.keepAlive as { unref?: () => void }).unref?.(); // 仅 Node 测试需要
    }
  }
}
