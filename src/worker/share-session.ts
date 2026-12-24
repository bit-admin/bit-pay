// 分享付款码：Durable Object（每个分享一个实例，状态的唯一依据）。
// 只保存密文，绝不接收或保存链接密钥、AES 密钥、凭证或 openid。
// 读写用同步 KV 接口：每次“检查 + 修改”之间没有 await，因此天然是原子的。
// 清理不需要 cron：每个实例用自己的闹钟结束分享，并在 24 小时后清空全部存储。
import { b64u, randomBytes } from '../shared/encoding.ts';
import type { SharePolicy } from '../shared/share.ts';
import { ApiError } from './errors.ts';
import { timingSafeEqual } from './http.ts';

const LEASE_MS = 30000; // 一次取码的占用时长，必须大于 SHARE_UPSTREAM_DEADLINE_MS
const TOMBSTONE_MS = 24 * 3600 * 1000;
const EXTRA_ATTEMPTS = 10;

type EndReason = 'expired' | 'revoked' | 'max_codes' | 'balance_drop' | 'too_many_failures';

interface BaseRecord {
  manageHash: string;
  createdAt: number;
  openBy: number;
  sessionStartedAt: number | null;
  sessionEndsAt: number | null;
  codesUsed: number;
  maxCodes: number;
  capCents: number | null;
  restoreLimit: boolean;
  /** 调整过限额时，对应的 LimitGuard 名称；不是凭证 */
  guardId: string | null;
}

interface LiveRecord extends BaseRecord {
  state: 'waiting' | 'active';
  iv: string;
  ct: string;
  policy: SharePolicy;
  sessionHash: string | null;
  firstCents: number | null;
  attempts: number;
  lease: { rid: string; until: number; tokenHash: string } | null;
}

/** 结束后的最小记录：不含密文、会话哈希和余额 */
interface EndedRecord extends BaseRecord {
  state: 'ended';
  endReason: EndReason;
  endedAt: number;
  purgeAt: number;
}

type ShareRecord = LiveRecord | EndedRecord;

const OPS = ['create', 'reserve', 'commit', 'release', 'status', 'revoke'] as const;
type Op = (typeof OPS)[number];

const notFound = () => new ApiError(404, 'SHARE_NOT_FOUND', '分享不存在，或记录已被清除');

function endedError(rec: EndedRecord) {
  if (rec.endReason === 'revoked') return new ApiError(410, 'SHARE_REVOKED', '对方已停止分享');
  if (rec.endReason === 'expired' && !rec.sessionStartedAt) {
    return new ApiError(410, 'SHARE_EXPIRED', '链接已过期：没有在有效时间内打开');
  }
  if (rec.endReason === 'max_codes') {
    return new ApiError(410, 'SHARE_ENDED', '付款码已经显示过，本次分享已结束');
  }
  if (rec.endReason === 'too_many_failures') {
    return new ApiError(410, 'SHARE_ENDED', '获取失败次数过多，本次分享已结束');
  }
  return new ApiError(410, 'SHARE_ENDED', '本次分享已结束');
}

export class ShareSession {
  private storage: DurableObjectStorage;
  private pending: Promise<unknown> | null = null;

  constructor(state: DurableObjectState) {
    this.storage = state.storage;
  }

  async fetch(request: Request): Promise<Response> {
    const op = new URL(request.url).pathname.slice(1);
    const body = await request.json<any>();
    let res: Response;
    try {
      if (!OPS.includes(op as Op)) throw notFound();
      res = Response.json(this[op as Op](body, Date.now()));
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      res = Response.json({ code: err.code, message: err.message }, { status: err.status });
    }
    await this.pending;
    return res;
  }

  async alarm() {
    const now = Date.now();
    const rec = this.load(now);
    // 闹钟可能略早触发，此时重新设定
    if (rec) this.schedule(rec);
    await this.pending;
  }

  /** 读取记录，并先处理所有已到期的期限（不只依赖闹钟） */
  load(now: number): ShareRecord | null {
    const rec = this.storage.kv.get<ShareRecord>('rec');
    if (!rec) return null;
    if (rec.state === 'ended') {
      if (now < rec.purgeAt) return rec;
      this.pending = Promise.all([this.storage.deleteAlarm(), this.storage.deleteAll()]);
      return null;
    }
    const deadline = this.deadline(rec);
    if (now >= deadline) return this.end(rec, 'expired', deadline);
    if (rec.lease && now >= rec.lease.until) return this.dropLease(rec, now);
    return rec;
  }

  deadline(rec: ShareRecord): number {
    if (rec.state === 'ended') return rec.purgeAt;
    return rec.state === 'active' ? rec.sessionEndsAt! : rec.openBy;
  }

  schedule(rec: ShareRecord): void {
    this.pending = this.storage.setAlarm(this.deadline(rec));
  }

  save<T extends ShareRecord>(rec: T): T {
    this.storage.kv.put('rec', rec);
    this.schedule(rec);
    return rec;
  }

  /** 结束分享：用不含密文、会话哈希、余额的最小记录整体覆盖原记录 */
  end(rec: LiveRecord, endReason: EndReason, endedAt: number): EndedRecord {
    return this.save({
      state: 'ended',
      endReason,
      endedAt,
      purgeAt: endedAt + TOMBSTONE_MS,
      manageHash: rec.manageHash,
      createdAt: rec.createdAt,
      openBy: rec.openBy,
      sessionStartedAt: rec.sessionStartedAt,
      sessionEndsAt: rec.sessionEndsAt,
      codesUsed: rec.codesUsed,
      maxCodes: rec.maxCodes,
      capCents: rec.capCents,
      restoreLimit: rec.restoreLimit,
      guardId: rec.guardId,
    });
  }

  dropLease(rec: LiveRecord, now: number): ShareRecord {
    if (rec.attempts >= rec.maxCodes + EXTRA_ATTEMPTS) return this.end(rec, 'too_many_failures', now);
    return this.save({ ...rec, lease: null });
  }

  create({ iv, ct, policy, manageHash }: Pick<LiveRecord, 'iv' | 'ct' | 'policy' | 'manageHash'>, now: number) {
    if (this.load(now)) throw new ApiError(409, 'SHARE_EXISTS', '分享已存在，请重新创建');
    this.save({
      state: 'waiting',
      iv, ct, policy, manageHash,
      createdAt: now,
      openBy: now + policy.openWithin * 1000,
      sessionStartedAt: null,
      sessionEndsAt: null,
      sessionHash: null,
      firstCents: null,
      maxCodes: policy.maxCodes,
      capCents: policy.capCents,
      restoreLimit: policy.restoreLimit,
      guardId: null,
      codesUsed: 0,
      attempts: 0,
      lease: null,
    });
    return { ok: true };
  }

  reserve({ tokenHash }: { tokenHash: string }, now: number) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec);
    if (rec.state === 'active' && !timingSafeEqual(tokenHash, rec.sessionHash!)) {
      throw new ApiError(403, 'SHARE_IN_USE', '这个分享已在另一个浏览器中打开');
    }
    if (rec.lease) throw new ApiError(409, 'SHARE_BUSY', '正在获取付款码，请稍后再试');
    if (rec.attempts >= rec.maxCodes + EXTRA_ATTEMPTS) {
      throw endedError(this.end(rec, 'too_many_failures', now));
    }
    // 首次打开时，会话哈希先放在 lease 里；commit 成功才正式绑定，失败或超时随 lease 一起消失
    const lease = { rid: b64u(randomBytes(16)), until: now + LEASE_MS, tokenHash };
    this.save({ ...rec, attempts: rec.attempts + 1, lease });
    return { rid: lease.rid, iv: rec.iv, ct: rec.ct, policy: rec.policy };
  }

  commit({ rid, cents, guardId = null }: { rid: string; cents: number | null; guardId?: string | null }, now: number) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec); // 取码期间被停止或已到期
    this.checkLease(rec, rid);

    const dropped = rec.policy.closeOnDrop && cents != null && rec.firstCents != null && cents < rec.firstCents;
    if (dropped) throw endedError(this.end(rec, 'balance_drop', now));

    const next: LiveRecord = { ...rec, state: 'active', codesUsed: rec.codesUsed + 1, sessionHash: rec.sessionHash || rec.lease!.tokenHash, lease: null, guardId };
    if (next.firstCents == null) next.firstCents = cents;
    if (!next.sessionStartedAt) {
      next.sessionStartedAt = now;
      next.sessionEndsAt = now + rec.policy.sessionSeconds * 1000;
    }
    if (next.codesUsed >= next.maxCodes) this.end(next, 'max_codes', now);
    else this.save(next);
    return { sessionEndsAt: next.sessionEndsAt, codesLeft: next.maxCodes - next.codesUsed };
  }

  release({ rid }: { rid: string }, now: number) {
    const rec = this.load(now);
    if (!rec) throw notFound();
    if (rec.state === 'ended') throw endedError(rec);
    this.checkLease(rec, rid);
    this.dropLease(rec, now);
    return { ok: true };
  }

  checkLease(rec: LiveRecord, rid: string): void {
    if (!rec.lease || !timingSafeEqual(rid, rec.lease.rid)) {
      throw new ApiError(409, 'SHARE_BUSY', '获取超时，请重试');
    }
  }

  status({ manageHash }: { manageHash: string }, now: number) {
    return this.view(this.authorize(manageHash, now));
  }

  revoke({ manageHash }: { manageHash: string }, now: number) {
    const rec = this.authorize(manageHash, now);
    return this.view(rec.state === 'ended' ? rec : this.end(rec, 'revoked', now));
  }

  authorize(manageHash: string, now: number): ShareRecord {
    const rec = this.load(now);
    if (!rec || !timingSafeEqual(manageHash, rec.manageHash)) throw notFound();
    return rec;
  }

  view(rec: ShareRecord) {
    const iso = (t: number | null) => (t ? new Date(t).toISOString() : null);
    return {
      ok: true,
      state: rec.state,
      endReason: rec.state === 'ended' ? rec.endReason : null,
      createdAt: iso(rec.createdAt),
      openBy: iso(rec.openBy),
      sessionStartedAt: iso(rec.sessionStartedAt),
      sessionEndsAt: iso(rec.sessionEndsAt),
      endedAt: rec.state === 'ended' ? iso(rec.endedAt) : null,
      codesUsed: rec.codesUsed,
      maxCodes: rec.maxCodes,
      capCents: rec.capCents,
      restoreLimit: rec.restoreLimit,
      guardId: rec.guardId,
    };
  }
}

