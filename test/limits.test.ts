import test from 'node:test';
import assert from 'node:assert/strict';
import { limitError } from '../src/shared/limits.ts';
import { parseYuan, yuanInput } from '../src/web/lib/money.ts';
import { seal } from '../src/worker/credential.ts';
import { LimitGuard } from '../src/worker/limit-guard.ts';
import { parseLimitsHtml } from '../src/worker/school.ts';
import { BIND_PAGE, FakeShares, OPENID, SEAL_KEY, mockSchool, post } from './helpers.ts';

async function start() {
  const school = mockSchool();
  const env = { SHARES: new FakeShares(), LIMITS: new FakeShares(LimitGuard), SEAL_KEY };
  const { credential } = await seal(SEAL_KEY, OPENID, 30);
  const api = async (path: string, body: object) => {
    const res = await post(env, path, { credential, ...body });
    const text = await res.text();
    for (const s of [OPENID, '1120000000']) assert.ok(!text.includes(s));
    return { status: res.status, data: JSON.parse(text) };
  };
  return { school, read: () => api('/api/limits', {}), update: (perPayment: unknown, perDay: unknown) => api('/api/limits/update', { perPayment, perDay }) };
}

test('限额：读取付款码而不是实体卡的限额，不返回学号', async () => {
  const { read } = await start();
  assert.deepEqual((await read()).data, { ok: true, perPayment: 6000, perDay: 20000, spentToday: 0, previous: null });
});

test('限额：按学校的格式修改（单位为分），并重新读取确认', async () => {
  const { school, update } = await start();
  assert.deepEqual((await update(2500, 10050)).data, { ok: true, perPayment: 2500, perDay: 10050 });
  assert.deepEqual(school.limitPosts, [{ openid: OPENID, idserial: '1120000000', maxconsamt: '2500', maxconstotalamt: '10050' }]);

  school.applyLimits = false;
  assert.equal((await update(3000, 10000)).data.error.code, 'LIMITS_NOT_APPLIED');
  school.fail = true;
  assert.equal((await update(3000, 10000)).data.error.code, 'UPSTREAM_ERROR');
});

test('限额：金额不正确时不请求学校', async () => {
  const { school, update } = await start();
  for (const [a, b] of [[0, 100], [-1, 100], [1.5, 100], ['100', 200], [null, 100], [100001, 200000], [100, 1000001], [300, 200]]) {
    assert.equal((await update(a, b)).data.error.code, 'INVALID_LIMITS');
  }
  assert.equal(school.homeCalls, 0);
  assert.equal(limitError(100000, 1000000), '');
});

test('限额：页面无法识别或链接失效时不发送修改', async () => {
  const { school, read, update } = await start();
  school.limits.perPayment = '不限';
  assert.equal((await read()).data.error.code, 'LIMITS_UNAVAILABLE');
  assert.equal((await update(100, 200)).data.error.code, 'LIMITS_UNAVAILABLE');
  school.home = BIND_PAGE;
  assert.equal((await update(100, 200)).data.error.code, 'OPENID_INVALID');
  assert.equal(school.limitPosts.length, 0);
  assert.equal(parseLimitsHtml('<input id="qrcodemaxconsamt" value="1元"><input id="qrcodemaxconstolamt" value="2元">'), null);
});

test('金额输入：元和分互相转换', () => {
  for (const [text, cents] of [['25', 2500], [' 25.5 ', 2550], ['0.29', 29], ['1000.00', 100000]] as const) assert.equal(parseYuan(text), cents);
  for (const bad of ['', '-1', '1.234', '1,000', 'abc', '.5', '1e3']) assert.equal(parseYuan(bad), null);
  assert.deepEqual([yuanInput(2500), yuanInput(2550), yuanInput(29)], ['25', '25.50', '0.29']);
});
