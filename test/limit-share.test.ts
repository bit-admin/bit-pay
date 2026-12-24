// 限额分享：取码前调低限额，付款码过期后恢复。学校时间为 2026-01-01 08:00（北京时间）
import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256, b64u } from '../src/shared/encoding.ts';
import { encryptCredential } from '../src/shared/share.ts';
import { CODE, OPENID, POLICY, clock, post, setup } from './helpers.ts';

type Setup = Awaited<ReturnType<typeof setup>>;
const start = async (policy = {}) => {
  const s = await setup({ policy: { maxCodes: 1, closeOnDrop: false, capCents: 3000, restoreLimit: true, ...policy } });
  s.school.rows = [
    { txdate: '2026-01-01 07:30:00', txamt: '-40.00', txcode: '1250' },
    { txdate: '2026-01-01 07:40:00', txamt: '-9.00', txcode: '1210' }, // 实体卡
    { txdate: '2025-12-31 12:00:00', txamt: '-50.00', txcode: '1250' }, // 昨天
  ];
  return s;
};
const limits = (s: Setup) => [s.school.limits.perPayment, s.school.limits.perDay];
const guard = (s: Setup) => [...s.env.LIMITS.objects.keys()][0]!;
const alarm = (s: Setup) => s.env.LIMITS.fireAlarm(guard(s));
const state = async (s: Setup) => (await s.status()).data.limitState;

test('取码前把每天限额设为“今天已花 + 上限”，付款码过期后恢复', async () => {
  const s = await start();
  let during: string[] = [];
  s.school.hook = () => { during = limits(s); };
  const r = await s.open();
  assert.equal(r.status, 200);
  assert.equal(r.data.capCents, 3000);
  assert.deepEqual(during, ['30.00', '70.00']);
  assert.equal(await state(s), 'applied');

  clock.advance(89);
  assert.equal(await alarm(s), false);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(1);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
  assert.equal(await state(s), 'restored');
});

test('openid 只在内存里：存储中没有，返回内容中也没有', async () => {
  const s = await start();
  const r = await s.open();
  const status = JSON.stringify((await s.status()).data);
  for (const { storage } of [...s.env.LIMITS.objects.values(), ...s.env.SHARES.objects.values()]) {
    assert.ok(!storage.history.join().includes(OPENID));
    assert.ok(!storage.history.join().includes(s.credential));
  }
  for (const text of [r.text, status]) for (const x of [OPENID, CODE, guard(s)]) assert.ok(!text.includes(x));
  assert.ok(!guard(s).includes(OPENID));
});

test('不会高于用户自己的限额', async () => {
  const s = await start({ capCents: 50000 });
  await s.open();
  assert.deepEqual(limits(s), ['60.00', '200.00']);
  assert.equal(s.school.limitPosts.length, 0);
});

test('连续取码：上一个码的恢复时间顺延到新码过期', async () => {
  const s = await start({ maxCodes: 2 });
  const { cookie } = await s.open();
  clock.advance(60);
  assert.equal((await s.open(cookie)).status, 200);
  clock.advance(60);
  assert.equal(await alarm(s), false);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(30);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('两次取码之间恢复限额；下一个码重新调低，总额不变', async () => {
  const s = await start({ maxCodes: 2 });
  const { cookie } = await s.open();
  s.school.rows.push({ txdate: '2026-01-01 08:00:30', txamt: '-20.00', txcode: '1250' });
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
  assert.equal(await state(s), 'restored');
  clock.advance(600);
  assert.equal((await s.open(cookie)).status, 200);
  assert.deepEqual(limits(s), ['30.00', '70.00']); // 没有再加 30
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('没有确认调低就不出码，不消耗次数；之后可以重试', async () => {
  const s = await start();
  s.school.applyLimits = false;
  const r = await s.open();
  assert.deepEqual([r.status, r.data.error.code, r.data.qr], [502, 'SHARE_UPSTREAM_ERROR', undefined]);
  assert.equal(s.school.calls, 0);
  assert.equal(s.rec().codesUsed, 0);
  s.school.applyLimits = true;
  assert.equal((await s.open()).status, 200);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
});

test('调低后取码失败、对方离开：两分钟后恢复；再次打开时重新调低，总额不变', async () => {
  const s = await start();
  s.school.html = '<p>没有二维码</p>';
  assert.equal((await s.open()).status, 502);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(120);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
  s.school.html = null;
  assert.equal((await s.open()).status, 200);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
});

test('恢复最多尝试 3 次，之后提示原来的限额', async () => {
  const s = await start();
  await s.open();
  clock.advance(90);
  s.school.fail = true;
  for (let i = 0; i < 3; i++) {
    assert.equal(await state(s), 'applied');
    assert.equal(await alarm(s), true);
    clock.advance(10);
  }
  assert.equal(await state(s), 'failed');
  const posts = s.school.limitPosts.length;
  assert.equal(await alarm(s), false);
  s.school.fail = false;
  assert.equal(s.school.limitPosts.length, posts);
  const { previous } = await (await post(s.env, '/api/limits', { credential: s.credential })).json() as any;
  assert.deepEqual(previous, { perPayment: 6000, perDay: 20000, active: false });
});

test('实例重启后内存丢失：标记为失败，不影响限额；七天后清除记录', async () => {
  const s = await start();
  await s.open();
  s.env.LIMITS.restart(guard(s));
  clock.advance(90);
  await alarm(s);
  assert.equal(await state(s), 'failed');
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(7 * 86400);
  await alarm(s);
  assert.equal(s.env.LIMITS.storage(guard(s))!.data.size, 0);
});

test('不恢复：保持调低；下一次分享以原来的限额为准', async () => {
  const s = await start({ restoreLimit: false });
  await s.open();
  clock.advance(90);
  await alarm(s);
  assert.equal(await state(s), 'kept');
  assert.deepEqual(limits(s), ['30.00', '70.00']);

  const secret = crypto.getRandomValues(new Uint8Array(16));
  const policy = { ...POLICY, maxCodes: 1, closeOnDrop: false, capCents: 5000, restoreLimit: true };
  const enc = await encryptCredential(s.credential, policy, secret);
  await post(s.env, '/api/share', { ...enc, policy, manageHash: await sha256(new Uint8Array(16)) });
  assert.equal((await post(s.env, '/api/share/open', { secret: b64u(secret) })).status, 200);
  assert.deepEqual(limits(s), ['50.00', '90.00']);
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('同一账号同时只能有一个限额分享；结束后可以使用另一个', async () => {
  const s = await start();
  await s.open();
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const policy = { ...POLICY, maxCodes: 1, closeOnDrop: false, capCents: 1000, restoreLimit: true };
  const enc = await encryptCredential(s.credential, policy, secret);
  await post(s.env, '/api/share', { ...enc, policy, manageHash: await sha256(new Uint8Array(16)) });
  const other = async () => { const r = await post(s.env, '/api/share/open', { secret: b64u(secret) }); return (await r.json() as any).error?.code; };
  assert.equal(await other(), 'SHARE_LIMIT_BUSY');
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(90);
  await alarm(s);
  assert.equal(await other(), undefined);
  assert.deepEqual(limits(s), ['10.00', '50.00']);
});

test('期间用过另一个分享：原来的分享仍沿用自己的总额', async () => {
  const s = await start({ maxCodes: 2 });
  const { cookie } = await s.open();
  s.school.rows.push({ txdate: '2026-01-01 08:00:30', txamt: '-25.00', txcode: '1250' });
  clock.advance(90);
  await alarm(s);
  const secret = crypto.getRandomValues(new Uint8Array(16));
  const policy = { ...POLICY, maxCodes: 1, closeOnDrop: false, capCents: 1000, restoreLimit: true };
  const enc = await encryptCredential(s.credential, policy, secret);
  await post(s.env, '/api/share', { ...enc, policy, manageHash: await sha256(new Uint8Array(16)) });
  assert.equal((await post(s.env, '/api/share/open', { secret: b64u(secret) })).status, 200);
  assert.deepEqual(limits(s), ['10.00', '75.00']);
  clock.advance(90);
  await alarm(s);
  assert.equal((await s.open(cookie)).status, 200);
  assert.deepEqual(limits(s), ['30.00', '70.00']);
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('两次取码之间修改限额：不影响分享，也不会高于新的限额', async () => {
  const s = await start({ maxCodes: 2 });
  const { cookie } = await s.open();
  clock.advance(90);
  await alarm(s);
  s.school.limits = { perPayment: '20.00', perDay: '100.00' };
  assert.equal((await s.open(cookie)).status, 200);
  assert.deepEqual(limits(s), ['20.00', '70.00']);
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['20.00', '100.00']);
});

test('用户中途修改限额：不再出码，也不覆盖用户的修改', async () => {
  const s = await start({ maxCodes: 3 });
  const { cookie } = await s.open();
  s.school.limits = { perPayment: '45.00', perDay: '150.00' };
  assert.equal((await s.open(cookie)).data.error.code, 'SHARE_LIMIT_CHANGED');
  assert.equal((await s.open(cookie)).data.error.code, 'SHARE_LIMIT_CHANGED');
  assert.deepEqual(limits(s), ['45.00', '150.00']);

  const t = await start();
  await t.open();
  t.school.limits = { perPayment: '45.00', perDay: '150.00' };
  clock.advance(90);
  await alarm(t);
  assert.equal(await state(t), 'changed');
  assert.deepEqual(limits(t), ['45.00', '150.00']);
});

test('停止分享：等已显示的码过期后恢复', async () => {
  const s = await start({ maxCodes: 10 });
  await s.open();
  clock.advance(20);
  assert.equal((await s.revoke()).data.limitState, 'applied');
  assert.equal(await alarm(s), false);
  clock.advance(90);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('取码期间被停止：不返回二维码，限额随后恢复', async () => {
  const s = await start();
  s.school.hook = async () => { await s.revoke(); };
  assert.equal((await s.open()).data.error.code, 'SHARE_REVOKED');
  clock.advance(120);
  await alarm(s);
  assert.deepEqual(limits(s), ['60.00', '200.00']);
});

test('临近零点：还没用过的链接可以在零点后重试，按当天的消费计算', async () => {
  const s = await start({ validSeconds: 86400 });
  clock.set(Date.UTC(2026, 0, 1, 15, 58, 30));
  const r = await s.open();
  assert.deepEqual([r.status, r.data.error.code], [409, 'SHARE_LIMIT_MIDNIGHT']);
  assert.equal(s.school.homeCalls, 0);
  clock.advance(120);
  assert.equal((await s.open()).status, 200);
  assert.deepEqual(limits(s), ['30.00', '30.00']);
});

test('有效时间较长：上限只在首次取码当天有效，之后始终不再出码', async () => {
  const s = await start({ validSeconds: 7 * 86400, maxCodes: 5 });
  clock.advance(3 * 86400);
  assert.deepEqual(limits(s), ['60.00', '200.00']); // 等待期间不调低
  const { cookie } = await s.open();
  assert.deepEqual(limits(s), ['30.00', '30.00']);
  clock.advance(90);
  await alarm(s);
  for (const seconds of [86400, 2 * 86400]) { // 超过 24 小时后也不会重新计算总额
    clock.advance(seconds);
    assert.equal((await s.open(cookie)).data.error.code, 'SHARE_LIMIT_DAY_OVER');
    assert.deepEqual(limits(s), ['60.00', '200.00']);
  }

  const t = await start({ validSeconds: 86400, maxCodes: 10 });
  clock.set(Date.UTC(2026, 0, 1, 15, 57));
  const first = await t.open();
  clock.advance(90);
  assert.equal((await t.open(first.cookie)).data.error.code, 'SHARE_LIMIT_DAY_OVER');
});

test('没有设置上限的分享不读取也不修改限额', async () => {
  const s = await start({ capCents: null, restoreLimit: false });
  assert.equal((await s.open()).data.capCents, null);
  assert.equal(s.env.LIMITS.objects.size, 0);
  assert.equal(s.school.limitPosts.length, 0);
  assert.equal(await state(s), null);
});
