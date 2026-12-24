import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, monthRange, rangeError, today } from '../src/shared/dates.ts';
import { seal } from '../src/worker/credential.ts';
import { BIND_PAGE, CODE, FakeShares, OPENID, SEAL_KEY, clock, mockSchool, post } from './helpers.ts';

async function start() {
  clock.set(Date.UTC(2026, 11, 25, 4));
  const school = mockSchool();
  const env = { SHARES: new FakeShares(), SEAL_KEY };
  const { credential } = await seal(SEAL_KEY, OPENID, 30);
  const api = async (path: string, body: unknown) => {
    const res = await post(env, path, body);
    const text = await res.text();
    assert.ok(!text.includes(OPENID));
    return { status: res.status, data: JSON.parse(text) };
  };
  return { school, credential, api, bills: (from: unknown, to: unknown) => api('/api/transactions', { credential, from, to }) };
}
const row = (txdate: string, txamt = '-1.00', more = {}) => ({ journo: txdate, mername: '食堂', txamt, txdate, txname: '消费', ...more });

test('付款结果：每次只向学校发一个请求，沿用取码时的会话', async () => {
  const { school, credential, api } = await start();
  const { ticket } = (await api('/api/card', { credential })).data;
  const homeCalls = school.homeCalls;
  const check = async () => (await api('/api/pay-status', { ticket })).data;

  assert.deepEqual(await check(), { ok: true, status: 'unused' });
  assert.equal(school.homeCalls, homeCalls);
  assert.deepEqual(school.orderCalls, [{ paycode: CODE, cookie: 'JSESSIONID=x' }]);
  school.order = { status: '1', txamt: '1500' };
  assert.deepEqual(await check(), { ok: true, status: 'paid', cents: 1500 });
  school.order = { status: 1 };
  assert.deepEqual(await check(), { ok: true, status: 'paid', cents: null });
  school.order = { status: '3' };
  assert.equal((await check()).status, 'expired');
  for (const [status, message] of [['2', /已使用/], ['4', /无效/], ['6', /余额不足/], ['7', /付款失败/]] as const) {
    school.order = { status, message: OPENID };
    const d = await check();
    assert.equal(d.status, 'failed');
    assert.match(d.message, message);
  }
  school.fail = true;
  assert.equal((await check()).error.code, 'UPSTREAM_ERROR');
});

test('付款结果：凭据不能伪造、不能与凭证混用，两分钟后失效', async () => {
  const { school, credential, api } = await start();
  const { ticket } = (await api('/api/card', { credential })).data;
  for (const bad of [credential, 'v1.x', CODE, null]) {
    assert.equal((await api('/api/pay-status', { ticket: bad })).data.error.code, 'TICKET_INVALID');
  }
  assert.equal((await api('/api/card', { credential: ticket })).data.error.code, 'CREDENTIAL_INVALID');
  clock.advance(120);
  assert.equal((await api('/api/pay-status', { ticket })).data.error.code, 'TICKET_INVALID');
  assert.equal(school.orderCalls.length, 0);
});

test('账单：金额换算为分，只返回需要的字段', async () => {
  const { school, bills } = await start();
  school.rows = [
    row('2026-12-21 18:12:28', '-15.05', { posjourno: 'x', txcode: '1250' }),
    row('2026-12-20 12:00:00', '0.5', { mername: null, txname: '批量发放补助' }),
    row('2026-12-19 12:00:00', '错误'),
  ];
  const { data } = await bills('2026-12-01', '2026-12-25');
  assert.deepEqual(data, { ok: true, complete: true, items: [
    { id: '2026-12-21 18:12:28', merchant: '食堂', type: '消费', cents: -1505, time: '2026-12-21 18:12:28' },
    { id: '2026-12-20 12:00:00', merchant: '批量发放补助', type: '批量发放补助', cents: 50, time: '2026-12-20 12:00:00' },
  ] });
});

test('账单：达到 100 条上限时分段查询，不遗漏、不重复', async () => {
  const { school, bills } = await start();
  school.rows = Array.from({ length: 240 }, (_, i) =>
    row(`2026-12-${String(24 - Math.floor(i / 10)).padStart(2, '0')} 12:00:${String(59 - (i % 10)).padStart(2, '0')}`));
  const { data } = await bills('2026-12-01', '2026-12-25');
  assert.equal(data.items.length, 240);
  assert.equal(new Set(data.items.map((t: any) => t.time)).size, 240);
  assert.equal(data.complete, true);
  assert.equal(school.homeCalls, 1);

  school.rows = Array.from({ length: 150 }, () => row('2026-12-05 12:00:00'));
  assert.equal((await bills('2026-12-05', '2026-12-05')).data.complete, false);
});

test('账单：日期范围最多一个月；错误时不请求学校', async () => {
  const { school, bills } = await start();
  for (const [from, to, message] of [
    ['2026-11-01', '2026-12-25', '日期区间最大为一个月'], ['2026-12-10', '2026-12-01', '起始日期不能晚于截止日期'],
    ['2026-12-01', '2026-12-26', '截止日期不能晚于今天'], ['2026-02-30', '2026-03-01', '请选择正确的日期'], [null, 1, '请选择正确的日期'],
  ]) {
    const r = await bills(from, to);
    assert.deepEqual([r.status, r.data.error.code, r.data.error.message], [400, 'INVALID_RANGE', message]);
  }
  assert.equal(school.homeCalls, 0);
  assert.equal((await bills('2026-11-24', '2026-12-25')).status, 200); // 31 天，与学校相同

  school.fail = true;
  assert.equal((await bills('2026-12-01', '2026-12-25')).data.error.code, 'UPSTREAM_ERROR');
  school.home = BIND_PAGE;
  assert.equal((await bills('2026-12-01', '2026-12-25')).data.error.code, 'OPENID_INVALID');
});

test('日期：北京时间、跨年、当月截止到今天', () => {
  assert.equal(today(Date.UTC(2026, 11, 31, 16)), '2027-01-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.deepEqual(monthRange('2028-02', '2028-03-01'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(monthRange('2026-12', '2026-12-25'), { from: '2026-12-01', to: '2026-12-25' });
  for (const m of ['2026-01', '2026-02', '2026-12']) {
    const r = monthRange(m, '2027-06-01');
    assert.equal(rangeError(r.from, r.to, '2027-06-01'), '');
  }
});
