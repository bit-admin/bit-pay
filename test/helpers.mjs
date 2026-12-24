// 测试工具：假的 Durable Object 存储 / 闹钟 / 时钟，以及假的学校服务器。不使用任何真实 openid。
import { readFileSync } from 'node:fs';
import worker, { ShareSession } from '../worker.js';

export { worker, ShareSession };
export const ORIGIN = 'https://pay.test';
export const OPENID = 'FAKE_openid-1234567890';
export const LINK = `https://dkykt.info.bit.edu.cn/home/openHomePage?openid=${OPENID}`;
export const CODE = 'deadbeefdeadbeefdeadbeefdeadbeef';
export const QR = 'iVBORw0KGgoFAKE';
export const SECRET = Uint8Array.from({ length: 16 }, (_, i) => i);
export const POLICY = { openWithin: 900, sessionSeconds: 180, maxCodes: 3, closeOnDrop: true };

// 从源码读取未导出的内部函数，这样 worker.js 不必为测试增加导出
const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
export const internals = await import('data:text/javascript;base64,' + Buffer.from(
  `${source}\nexport { b64u, unb64u, deriveShare, decryptOpenid, shareAad, sha256, toCents, fetchCard };`,
).toString('base64'));
export const { b64u, unb64u, deriveShare, sha256 } = internals;

const realNow = Date.now.bind(Date);
let fixed = null;
Date.now = () => fixed ?? realNow();
export const clock = {
  set: (t) => { fixed = t; },
  advance: (seconds) => { fixed += seconds * 1000; },
  now: () => fixed,
};

class FakeStorage {
  data = new Map();
  alarmAt = null;
  writes = 0;
  history = [];
  kv = {
    get: (k) => structuredClone(this.data.get(k)),
    put: (k, v) => { this.writes++; this.data.set(k, structuredClone(v)); this.history.push(JSON.stringify(v)); },
  };
  async setAlarm(t) { this.writes++; this.alarmAt = t; }
  async deleteAlarm() { this.writes++; this.alarmAt = null; }
  async deleteAll() { this.writes++; this.data.clear(); }
}

export class FakeShares {
  objects = new Map();
  requests = [];
  onCall = null; // 可在某个内部调用之前插入动作
  idFromName(name) { return name; }
  get(name) {
    if (!this.objects.has(name)) {
      const storage = new FakeStorage();
      this.objects.set(name, { storage, object: new ShareSession({ storage }, {}) });
    }
    const { object } = this.objects.get(name);
    return {
      fetch: async (url, init) => {
        this.requests.push(init.body);
        if (this.onCall) await this.onCall(new URL(url).pathname.slice(1));
        return object.fetch(new Request(url, init));
      },
    };
  }
  storage(name) { return this.objects.get(name)?.storage; }
  async fireAlarm(name) {
    const { storage, object } = this.objects.get(name);
    if (storage.alarmAt === null || Date.now() < storage.alarmAt) return false;
    storage.alarmAt = null;
    await object.alarm();
    return true;
  }
}

/** 假的学校服务器。balance / fail / html / hook 可随时修改 */
export function mockSchool() {
  const school = { balance: '100.00', fail: false, html: null, hook: null, calls: 0 };
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.hostname !== 'dkykt.info.bit.edu.cn') throw new Error('unexpected host');
    if (u.pathname === '/home/openHomePage') {
      return new Response('home', { headers: { 'Set-Cookie': 'JSESSIONID=x; Path=/' } });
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

export async function encrypt(openid, policy, secret) {
  const { id, key } = await deriveShare(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: internals.shareAad(id, policy) }, key, new TextEncoder().encode(openid));
  return { id, iv: b64u(iv), ct: b64u(ct) };
}

export function post(env, path, body, headers = {}) {
  return worker.fetch(new Request(ORIGIN + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
}

export async function setup({ policy = {}, openid = OPENID, env: extra = {}, headers } = {}) {
  clock.set(Date.UTC(2026, 0, 1));
  const env = { SHARES: new FakeShares(), ...extra };
  const school = mockSchool();
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const manage = crypto.getRandomValues(new Uint8Array(16));
  const p = { ...POLICY, ...policy };
  const enc = await encrypt(openid, p, secret);
  const body = { ...enc, policy: p, manageHash: await sha256(manage) };
  const created = await post(env, '/api/share', body, headers);
  const id = enc.id;
  const open = async (cookie) => {
    const res = await post(env, '/api/share/open', { secret: b64u(secret) }, cookie ? { Cookie: cookie } : {});
    const text = await res.text();
    return { status: res.status, text, data: JSON.parse(text), headers: res.headers, cookie: res.headers.get('Set-Cookie')?.split(';')[0] };
  };
  const manageCall = async (op, token = b64u(manage)) => {
    const res = await post(env, `/api/share/${op}`, { id, manageToken: token });
    return { status: res.status, data: await res.json() };
  };
  return {
    env, school, secret, manage, body, created, id, open,
    storage: () => env.SHARES.storage(id),
    rec: () => env.SHARES.storage(id).data.get('rec'),
    status: (t) => manageCall('status', t),
    revoke: (t) => manageCall('revoke', t),
  };
}
