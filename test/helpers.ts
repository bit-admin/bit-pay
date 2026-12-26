// 测试工具：假的 Durable Object 存储 / 闹钟 / 时钟，以及假的学校服务器。不使用任何真实 openid。
import worker, { LimitGuard, ShareSession } from '../src/worker/index.ts';
import { b64u, sha256, unb64u } from '../src/shared/encoding.ts';
import { deriveShare, encryptCredential } from '../src/shared/share.ts';
import { seal } from '../src/worker/credential.ts';

export { worker, ShareSession };
export const ORIGIN = 'https://pay.test';
export const OPENID = 'FAKE_openid-1234567890';
export const LINK = `https://dkykt.info.bit.edu.cn/home/openHomePage?openid=${OPENID}`;
export const SEAL_KEY = 'test-seal-key-0123456789-abcdefghij';
export const HOME = '<p class="mr5">测试张三</p><p>1120000000</p><span name="showbalanceid">余额:￥141.41</span>';
export const BIND_PAGE = '<title>校园卡绑定</title>';
export const AUTH_ERROR_PAGE = '<title>页面错误</title><p>失败，页面错误</p><p>失败原因：</p><p>认证错误，请联系管理员！</p>';
export const ERROR_PAGE = '<title>页面错误</title><p>失败，页面错误</p><p>失败原因：</p><p>咦，页面出错了！</p>';
export const CODE = 'deadbeefdeadbeefdeadbeefdeadbeef';
export const QR = 'iVBORw0KGgoFAKE';
export const SECRET = Uint8Array.from({ length: 16 }, (_, i) => i);
export const POLICY = { validSeconds: 900, maxCodes: 3, closeOnDrop: true, capCents: null as number | null, restoreLimit: false };

export { b64u, unb64u, deriveShare, sha256 };

const realNow = Date.now.bind(Date);
let fixed: number | null = null;
Date.now = () => fixed ?? realNow();
export const clock = {
  set: (t: number | null) => { fixed = t; },
  advance: (seconds: number) => { fixed! += seconds * 1000; },
  now: () => fixed,
};

class FakeStorage {
  data = new Map<string, any>();
  alarmAt: number | null = null;
  writes = 0;
  history: string[] = [];
  kv = {
    get: (k: string) => structuredClone(this.data.get(k)),
    put: (k: string, v: any) => { this.writes++; this.data.set(k, structuredClone(v)); this.history.push(JSON.stringify(v)); },
  };
  async setAlarm(t: number) { this.writes++; this.alarmAt = t; }
  async deleteAlarm() { this.writes++; this.alarmAt = null; }
  async deleteAll() { this.writes++; this.data.clear(); }
}

type DurableClass = new (state: any) => { fetch(request: Request): Promise<Response>; alarm(): Promise<void> };

export class FakeShares {
  objects = new Map<string, { storage: FakeStorage; object: InstanceType<DurableClass> }>();
  private type: DurableClass;
  constructor(type: DurableClass = ShareSession) { this.type = type; }
  requests: string[] = [];
  idFromName(name: string) { return name; }
  get(name: string) {
    if (!this.objects.has(name)) {
      const storage = new FakeStorage();
      this.objects.set(name, { storage, object: new this.type({ storage }) });
    }
    const { object } = this.objects.get(name)!;
    return {
      fetch: async (url: string, init: any) => {
        this.requests.push(init.body);
        return object.fetch(new Request(url, init));
      },
    };
  }
  /** 模拟实例重启：保留存储，丢失内存 */
  restart(name: string) {
    const entry = this.objects.get(name)!;
    entry.object = new this.type({ storage: entry.storage });
  }
  storage(name: string) { return this.objects.get(name)?.storage; }
  async fireAlarm(name: string) {
    const { storage, object } = this.objects.get(name)!;
    if (storage.alarmAt === null || Date.now() < storage.alarmAt) return false;
    storage.alarmAt = null;
    await object.alarm();
    return true;
  }
}

/** 假的学校服务器。balance / fail / html / hook 可随时修改 */
export function mockSchool() {
  const school = {
    balance: '100.00' as string | null, fail: false, html: null as string | null, home: HOME,
    hook: null as null | (() => unknown), calls: 0, homeCalls: 0,
    order: { status: '5' } as Record<string, unknown>, orderCalls: [] as { paycode: string | null; cookie: string | null }[],
    limits: { perPayment: '60.00', perDay: '200.00' }, limitPosts: [] as any[], applyLimits: true,
    rows: [] as Record<string, unknown>[], queries: [] as { beginDate: string; endDate: string }[],
  };
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname !== 'dkykt.info.bit.edu.cn') throw new Error('unexpected host');
    if (u.pathname === '/home/openHomePage') {
      school.homeCalls++;
      return new Response(school.home, { headers: { 'Set-Cookie': 'JSESSIONID=x; Path=/' } });
    }
    if (u.pathname === '/virtualcard/queryOrderStatus') {
      school.orderCalls.push({ paycode: u.searchParams.get('paycode'), cookie: new Headers(init?.headers).get('Cookie') });
      if (school.fail) return new Response(null, { status: 302, headers: { Location: '/errorPage' } });
      return Response.json({ success: true, resultData: school.order });
    }
    if (u.pathname === '/virtualcard/openQrcodeQuotaModify') {
      return new Response(`<input id="idserial" value="1120000000" readonly>` +
        `<input id="cardmaxconsamt" value="50.00元"><input id="cardmaxconstolamt" value="300.00元">` +
        `<input id="qrcodemaxconsamt" value="${school.limits.perPayment}元"><input id="qrcodemaxconstolamt" value="${school.limits.perDay}元">` +
        `<input id="qrcodemaxconsamtnew" placeholder="输入消费限额">`);
    }
    if (u.pathname === '/virtualcard/qrcodeQuotaModify') {
      const b = JSON.parse(String(init?.body));
      school.limitPosts.push(b);
      if (school.fail) return Response.json({ success: false, message: OPENID });
      if (school.applyLimits) {
        school.limits = { perPayment: (b.maxconsamt / 100).toFixed(2), perDay: (b.maxconstotalamt / 100).toFixed(2) };
      }
      return Response.json({ message: '成功', resultData: null, success: true });
    }
    if (u.pathname === '/selftrade/queryCardSelfTradeList') {
      const q = JSON.parse(String(init?.body));
      school.queries.push({ beginDate: q.beginDate, endDate: q.endDate });
      if (school.fail) return Response.json({ success: false, message: OPENID });
      const rows = school.rows.filter((r) => String(r.txdate).slice(0, 10) >= q.beginDate && String(r.txdate).slice(0, 10) <= q.endDate);
      return Response.json({ success: true, resultData: rows.slice(0, 100) }); // 与学校一样，超过 100 条时不提示
    }
    school.calls++;
    if (school.hook) await school.hook();
    if (school.fail) return new Response(`error for ${OPENID}`, { status: 500 });
    return new Response(school.html ??
      `<img src="data:image/png;base64,${QR}"><input id="code" value="${CODE}">` +
      (school.balance === null ? '' : `余额：${school.balance}元`));
  };
  return school;
}

export async function post(env: any, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return worker.fetch(new Request(ORIGIN + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
}

interface SetupOptions {
  policy?: Partial<typeof POLICY>;
  openid?: string;
  days?: number;
  env?: Record<string, unknown>;
  headers?: Record<string, string>;
}

export async function setup({ policy = {}, openid = OPENID, days = 30, env: extra = {}, headers }: SetupOptions = {}) {
  clock.set(Date.UTC(2026, 0, 1));
  const env = { SHARES: new FakeShares(), LIMITS: new FakeShares(LimitGuard), SEAL_KEY, ...extra };
  const school = mockSchool();
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const manage = crypto.getRandomValues(new Uint8Array(16));
  const p = { ...POLICY, ...policy };
  const { credential } = await seal(SEAL_KEY, openid, days);
  const enc = await encryptCredential(credential, p, secret);
  const body = { ...enc, policy: p, manageHash: await sha256(manage) };
  const created = await post(env, '/api/share', body, headers);
  const id = enc.id;
  const open = async (cookie?: string) => {
    const res = await post(env, '/api/share/open', { secret: b64u(secret) }, cookie ? { Cookie: cookie } : {});
    const text = await res.text();
    return { status: res.status, text, data: JSON.parse(text) as any, headers: res.headers, cookie: res.headers.get('Set-Cookie')?.split(';')[0] };
  };
  const manageCall = async (op: string, token = b64u(manage)) => {
    const res = await post(env, `/api/share/${op}`, { id, manageToken: token });
    return { status: res.status, data: await res.json() as any };
  };
  return {
    env, school, secret, manage, credential, body, created, id, open,
    storage: () => env.SHARES.storage(id)!,
    rec: () => env.SHARES.storage(id)!.data.get('rec'),
    status: (t?: string) => manageCall('status', t),
    revoke: (t?: string) => manageCall('revoke', t),
  };
}
