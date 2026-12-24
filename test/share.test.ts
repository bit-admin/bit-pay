import test from 'node:test';
import assert from 'node:assert/strict';
import { seal, unseal } from '../src/worker/credential.ts';
import { fetchCard } from '../src/worker/school.ts';
import { worker, ORIGIN, OPENID, LINK, CODE, QR, POLICY, SEAL_KEY, FakeShares, setup, post, clock, b64u } from './helpers.ts';

type Result = { status: number; data: any };
type Setup = Awaited<ReturnType<typeof setup>> & { cookie?: string };

const expectError = (r: Result, status: number, code: string) => {
  assert.equal(r.status, status);
  assert.equal(r.data.error.code, code);
  assert.equal(r.data.qr, undefined);
};

test('创建：存储和内部请求中没有 openid、凭证、密钥或链接', async () => {
  const s = await setup();
  assert.equal(s.created.status, 201);
  const { cookie } = await s.open();
  const seen = JSON.stringify(s.body) + s.storage().history.join() + s.env.SHARES.requests.join();
  for (const secret of [OPENID, LINK, 'dkykt', s.credential, b64u(s.secret), b64u(s.manage), cookie!.split('=')[1]!]) {
    assert.ok(!seen.includes(secret));
  }
});

test('创建：重复 ID 返回 409；字段严格校验', async () => {
  const s = await setup();
  assert.equal((await post(s.env, '/api/share', s.body)).status, 409);
  const bad = [
    { ...s.body, link: LINK }, { ...s.body, openid: OPENID }, { ...s.body, id: 'x' }, { ...s.body, iv: 'x' },
    { ...s.body, ct: 'a'.repeat(561) }, { ...s.body, manageHash: '' }, { ...s.body, policy: null }, null, [], 'x',
    ...[{ validSeconds: 299 }, { validSeconds: 7 * 86400 + 1 }, { sessionSeconds: 60 }, { maxCodes: 0 },
      { maxCodes: 11 }, { maxCodes: 1.5 }, { maxCodes: '3' }, { closeOnDrop: 1 }, { capCents: 0 }, { capCents: 1.5 }, { capCents: '1' }, { capCents: 1000001 }, { restoreLimit: true }, { restoreLimit: 1 }, { extra: 1 }]
      .map((c) => ({ ...s.body, policy: { ...POLICY, ...c } })),
  ];
  for (const b of bad) assert.equal((await post(s.env, '/api/share', JSON.stringify(b))).status, 400);
});

test('只接受小体积 JSON 的 POST', async () => {
  const s = await setup();
  assert.equal((await post(s.env, '/api/share/open', 'x'.repeat(5000))).status, 413);
  assert.equal((await post(s.env, '/api/share/open', '{')).status, 400);
  assert.equal((await post(s.env, '/api/share/open', '{}', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/share/open'), s.env)).status, 405);
});

test('打开：只返回约定字段，不含 openid、余额、code、密文', async () => {
  const s = await setup();
  const r = await s.open();
  assert.deepEqual(Object.keys(r.data).sort(), ['capCents', 'codesLeft', 'endsAt', 'fetchedAt', 'ok', 'qr']);
  assert.equal(r.data.qr, `data:image/png;base64,${QR}`);
  assert.equal(r.data.codesLeft, 2);
  assert.match(r.headers.get('Set-Cookie')!, /^__Host-bp-.{8}=.{22}; Max-Age=900; Path=\/; Secure; HttpOnly; SameSite=Strict$/);

  s.school.fail = true;
  const failed = await s.open(r.cookie);
  expectError(failed, 502, 'SHARE_UPSTREAM_ERROR');
  s.school.fail = false;
  s.school.balance = '12.34';
  const dropped = await s.open(r.cookie);
  // fetchedAt 是真实时间，可能碰巧包含 500 或 12.34，检查前先去掉
  assert.match(r.data.fetchedAt, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  r.text = r.text.replace(r.data.fetchedAt, '');
  for (const { text } of [r, failed, dropped]) {
    for (const secret of [OPENID, '100.00', '12.34', CODE, s.body.ct, s.body.iv]) assert.ok(!text.includes(secret));
    assert.ok(!text.includes('500'));
  }
});

test('未按时打开 → 过期（不依赖闹钟）', async () => {
  const s = await setup();
  clock.advance(900);
  expectError(await s.open(), 410, 'SHARE_EXPIRED');
  assert.equal(s.school.calls, 0);
  assert.equal((await s.status()).data.endReason, 'expired');
});

test('有效时间内随时可以取下一个码；打开不会缩短或延长有效时间', async () => {
  const s = await setup();
  const { cookie, data } = await s.open();
  clock.advance(800);
  const next = await s.open(cookie);
  assert.equal(next.status, 200);
  assert.equal(next.data.endsAt, data.endsAt);
  clock.advance(100);
  expectError(await s.open(cookie), 410, 'SHARE_EXPIRED');
});

test('默认预设 1 个码：返回后立即结束，同一浏览器也不能再取', async () => {
  const s = await setup({ policy: { maxCodes: 1 } });
  const r = await s.open();
  assert.equal(r.status, 200);
  assert.equal(r.data.codesLeft, 0);
  assert.equal(s.rec().ct, undefined);
  expectError(await s.open(r.cookie), 410, 'SHARE_ENDED');
  assert.equal(s.school.calls, 1);
});

test('次数上限：最后一个码仍会返回', async () => {
  const s = await setup();
  const { cookie } = await s.open();
  assert.equal((await s.open(cookie)).data.codesLeft, 1);
  assert.equal((await s.open(cookie)).data.codesLeft, 0);
  expectError(await s.open(cookie), 410, 'SHARE_ENDED');
  const { data } = await s.status();
  assert.equal(data.endReason, 'max_codes');
  assert.equal(data.codesUsed, 3);
});

test('余额下降：不返回新码并结束', async () => {
  const s = await setup();
  const { cookie } = await s.open();
  s.school.balance = '99.99';
  expectError(await s.open(cookie), 410, 'SHARE_ENDED');
  assert.equal((await s.status()).data.endReason, 'balance_drop');
});

test('余额缺失或上升、或关闭该选项时不会因余额结束', async () => {
  let s = await setup();
  let { cookie } = await s.open();
  s.school.balance = null;
  assert.equal((await s.open(cookie)).status, 200);
  s.school.balance = '1000.00';
  assert.equal((await s.open(cookie)).status, 200);

  s = await setup({ policy: { closeOnDrop: false } });
  ({ cookie } = await s.open());
  s.school.balance = '1.00';
  assert.equal((await s.open(cookie)).status, 200);
});

test('停止分享；错误的管理令牌与不存在的分享返回相同的 404', async () => {
  const s = await setup();
  const wrong = b64u(new Uint8Array(16));
  const a = await s.revoke(wrong);
  expectError(a, 404, 'SHARE_NOT_FOUND');
  const res = await post(s.env, '/api/share/status', { id: wrong, manageToken: wrong });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), a.data);

  assert.equal((await s.revoke()).data.endReason, 'revoked');
  expectError(await s.open(), 410, 'SHARE_REVOKED');
  assert.equal((await s.revoke()).data.endReason, 'revoked');
});

test('状态响应不含密文或余额', async () => {
  const s = await setup();
  await s.open();
  const { data } = await s.status();
  assert.deepEqual(Object.keys(data).sort(), ['capCents', 'codesUsed', 'createdAt', 'endReason', 'endedAt', 'endsAt', 'limitState', 'maxCodes', 'ok', 'openedAt', 'restoreLimit', 'state']);
  assert.equal(data.state, 'active');
});

test('请求学校期间被停止或到期：不返回二维码', async () => {
  let s = await setup();
  s.school.hook = async () => { await s.revoke(); };
  expectError(await s.open(), 410, 'SHARE_REVOKED');

  s = await setup();
  clock.advance(895);
  s.school.hook = async () => clock.advance(10);
  expectError(await s.open(), 410, 'SHARE_EXPIRED');

  s = await setup();
  const { cookie } = await s.open();
  clock.advance(895);
  s.school.hook = async () => clock.advance(10);
  expectError(await s.open(cookie), 410, 'SHARE_EXPIRED');
});

test('同时首次打开：只有一个成功', async () => {
  const s = await setup();
  // 让先到的请求停在学校服务器，直到另外两个都已得到答复，保证三者确实重叠
  let refused = 0;
  let finish: () => void;
  const othersDone = new Promise<void>((resolve) => { finish = resolve; });
  s.school.hook = () => othersDone;
  const results = await Promise.all([1, 2, 3].map(async () => {
    const r = await s.open();
    if (r.status !== 200 && ++refused === 2) finish();
    return r;
  }));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(s.school.calls, 1);
  assert.equal(s.rec().codesUsed, 1);
});

test('另一个浏览器被拒绝，原浏览器可以刷新', async () => {
  const s = await setup();
  const { cookie } = await s.open();
  expectError(await s.open(), 403, 'SHARE_IN_USE');
  expectError(await s.open(cookie!.replace(/=.*/, '=' + 'A'.repeat(22))), 403, 'SHARE_IN_USE');
  assert.equal((await s.open(cookie)).status, 200);
});

test('学校出错不消耗次数，也不会锁定分享', async () => {
  const s = await setup({ policy: { maxCodes: 1 } });
  s.school.fail = true;
  const r = await s.open();
  expectError(r, 502, 'SHARE_UPSTREAM_ERROR');
  assert.equal(r.cookie, undefined);
  assert.equal(s.rec().state, 'waiting');
  assert.equal(s.rec().codesUsed, 0);
  s.school.fail = false;
  assert.equal((await s.open()).status, 200); // 换一个浏览器也可以
});

test('只有 code 没有二维码图片视为失败，且不泄露 code', async () => {
  const s = await setup();
  s.school.html = `<input id="code" value="${CODE}">余额：1.00元`;
  const r = await s.open();
  expectError(r, 502, 'SHARE_UPSTREAM_ERROR');
  assert.ok(!r.text.includes(CODE));
});

test('失败次数过多后结束', async () => {
  const s = await setup({ policy: { maxCodes: 1 } });
  s.school.fail = true;
  for (let i = 0; i < 11; i++) expectError(await s.open(), 502, 'SHARE_UPSTREAM_ERROR');
  expectError(await s.open(), 410, 'SHARE_ENDED');
  assert.equal(s.school.calls, 11);
  assert.equal((await s.status()).data.endReason, 'too_many_failures');
});

test('解密后的内容必须符合 openid 格式', async () => {
  const s = await setup({ openid: 'a&b=c#/../x' });
  expectError(await s.open(), 422, 'SHARE_INVALID');
  assert.equal(s.school.calls, 0);
});

test('占用超时：过期的 commit 被拒绝，且不影响新的占用', async () => {
  const s = await setup();
  let second: any;
  s.school.hook = async () => {
    s.school.hook = null;
    clock.advance(31);
    second = await s.open();
  };
  expectError(await s.open(), 409, 'SHARE_BUSY');
  assert.equal(second.status, 200);
  assert.equal(s.rec().codesUsed, 1);
  assert.equal((await s.open(second.cookie)).status, 200);
});

test('占用超时：过期的 release 不会释放别人的占用', async () => {
  const s = await setup();
  const stub = s.env.SHARES.get(s.id);
  const call = async (op: string, body: unknown) => {
    const r = await stub.fetch(`https://share/${op}`, { method: 'POST', body: JSON.stringify(body) });
    return { status: r.status, data: await r.json() as any };
  };
  const a = await call('reserve', { tokenHash: 'a' });
  assert.equal((await call('reserve', { tokenHash: 'b' })).status, 409);
  clock.advance(30);
  const b = await call('reserve', { tokenHash: 'b' });
  assert.equal(b.status, 200);
  assert.equal((await call('release', { rid: a.data.rid })).status, 409);
  assert.equal(s.rec().lease.rid, b.data.rid);
  assert.equal((await call('commit', { rid: b.data.rid, cents: null })).status, 200);
  assert.equal((await call('commit', { rid: b.data.rid, cents: null })).status, 409);
});

test('总时限 20 秒短于占用时长 30 秒：后续请求只能用剩余时间', async () => {
  const s = await setup();
  const real = AbortSignal.timeout;
  const seen: number[] = [];
  AbortSignal.timeout = (ms) => { seen.push(ms); return real.call(AbortSignal, 60000); };
  globalThis.fetch = async (url) => {
    clock.advance(9);
    return new Response(null, { status: 302, headers: { Location: String(url) } });
  };
  try {
    await assert.rejects(fetchCard(OPENID, Date.now() + 20000));
    assert.deepEqual(seen, [10000, 10000, 2000, 0, 0, 0]);
    seen.length = 0;
    await assert.rejects(fetchCard(OPENID)); // 原有路由不受影响
    assert.deepEqual(seen, Array(6).fill(10000));
  } finally { AbortSignal.timeout = real; }
});

test('结束时立即删除敏感数据；24 小时后由闹钟清空全部', async () => {
  for (const finish of [(s: Setup) => s.revoke(), async () => clock.advance(900), async (s: Setup) => { s.school.balance = '1.00'; await s.open(s.cookie); }]) {
    const s: Setup = await setup();
    s.cookie = (await s.open()).cookie;
    assert.equal(s.storage().alarmAt, s.rec().endsAt);
    await finish(s);
    await s.env.SHARES.fireAlarm(s.id);
    const rec = s.rec();
    assert.equal(rec.state, 'ended');
    for (const k of ['ct', 'iv', 'sessionHash', 'firstCents', 'lease', 'policy']) assert.ok(!(k in rec), k);

    clock.set(rec.endedAt + 24 * 3600 * 1000);
    assert.equal(await s.env.SHARES.fireAlarm(s.id), true);
    assert.equal(s.storage().data.size, 0);
    assert.equal(s.storage().alarmAt, null);
    assert.equal((await s.status()).status, 404);
  }
});

test('闹钟独立完成过期；提前触发会重新设定', async () => {
  const s = await setup();
  const at = s.storage().alarmAt;
  await s.env.SHARES.objects.get(s.id)!.object.alarm();
  assert.equal(s.rec().state, 'waiting');
  assert.equal(s.storage().alarmAt, at);
  clock.set(at);
  await s.env.SHARES.fireAlarm(s.id);
  assert.equal(s.rec().endReason, 'expired');
});

test('未知分享不产生任何写入', async () => {
  const env = { SHARES: new FakeShares(), SEAL_KEY };
  const t = b64u(new Uint8Array(16));
  assert.equal((await post(env, '/api/share/open', { secret: t })).status, 404);
  for (const op of ['status', 'revoke']) assert.equal((await post(env, `/api/share/${op}`, { id: t, manageToken: t })).status, 404);
  for (const { storage } of env.SHARES.objects.values()) assert.equal(storage.writes, 0);
});

test('ACCESS_KEY：创建需要（仅限请求头），打开不需要', async () => {
  const env = { ACCESS_KEY: 'k' };
  const denied = await setup({ env });
  assert.equal(denied.created.status, 401);
  assert.equal((await post(denied.env, '/api/share?key=k', denied.body)).status, 401);
  const s = await setup({ env, headers: { 'X-Access-Key': 'k' } });
  assert.equal(s.created.status, 201);
  assert.equal((await s.open()).status, 200);
});

test('跨域请求和预检被拒绝，响应没有 CORS 头', async () => {
  const s = await setup();
  for (const p of ['/api/share', '/api/share/open', '/api/share/status', '/api/share/revoke']) {
    const pre = await worker.fetch(new Request(ORIGIN + p, { method: 'OPTIONS', headers: { Origin: 'https://evil.test' } }), s.env);
    const cross = await post(s.env, p, { secret: b64u(s.secret) }, { Origin: 'https://evil.test' });
    const nul = await post(s.env, p, { secret: b64u(s.secret) }, { Origin: 'null' });
    const same = await post(s.env, p, {}, { Origin: ORIGIN });
    assert.deepEqual([pre.status, cross.status, nul.status, same.status], [403, 403, 403, 400]);
    for (const r of [pre, cross, same]) {
      assert.ok(![...r.headers.keys()].some((k) => k.startsWith('access-control')));
      assert.equal(r.headers.get('Cache-Control'), 'no-store');
      assert.equal(r.headers.get('Referrer-Policy'), 'no-referrer');
      assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(r.headers.get('X-Robots-Tag'), 'noindex');
    }
  }
  assert.equal(s.school.calls, 0);
});

test('分享中的凭证到期或 SEAL_KEY 更换后无法取码', async () => {
  await setup();
  const { credential, expiresAt } = await seal(SEAL_KEY, OPENID, 1);
  clock.set(expiresAt - 1);
  assert.equal(await unseal(SEAL_KEY, credential), OPENID);
  clock.set(expiresAt);
  await assert.rejects(unseal(SEAL_KEY, credential), { code: 'CREDENTIAL_EXPIRED' });

  const t = await setup();
  t.env.SEAL_KEY = 'x'.repeat(40);
  expectError(await t.open(), 422, 'SHARE_INVALID');
  assert.equal(t.school.homeCalls, 0);
});
