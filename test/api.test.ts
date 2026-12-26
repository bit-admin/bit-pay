import test from 'node:test';
import assert from 'node:assert/strict';
import { unseal } from '../src/worker/credential.ts';
import { parseLink, SIGN_IN_URL } from '../src/shared/link.ts';
import { parseHomeHtml } from '../src/worker/school.ts';
import { AUTH_ERROR_PAGE, BIND_PAGE, CODE, ERROR_PAGE, FakeShares, LINK, OPENID, ORIGIN, QR, SEAL_KEY, clock, mockSchool, post, worker } from './helpers.ts';

const env = (extra = {}) => ({ SHARES: new FakeShares(), SEAL_KEY, ...extra });
const json = async (res: Response) => ({ status: res.status, data: await res.json() as any });
const create = async (e: any, body: any = {}, headers = {}) =>
  json(await post(e, '/api/credential', { link: LINK, days: 30, ...body }, headers));

test('凭证：返回余额和姓名最后一个字，不返回 openid、完整姓名或学号', async () => {
  mockSchool();
  const res = await post(env(), '/api/credential', { link: LINK, days: 30 });
  const text = await res.text();
  const data = JSON.parse(text);
  assert.deepEqual(Object.keys(data).sort(), ['balance', 'credential', 'expiresAt', 'issuedAt', 'nameHint', 'ok']);
  assert.equal(data.balance, '141.41');
  assert.equal(data.nameHint, '*三');
  assert.equal(data.expiresAt - data.issuedAt, 30 * 86400000);
  for (const s of [OPENID, '测试', '1120000000']) assert.ok(!text.includes(s));
  assert.equal(await unseal(SEAL_KEY, data.credential), OPENID);
});

test('凭证：有效期限制为 1–365 天的整数', async () => {
  const school = mockSchool();
  for (const days of [0, 366, 1.5, '30', null]) {
    assert.equal((await create(env(), { days })).data.error.code, 'INVALID_VALIDITY');
  }
  assert.equal(school.homeCalls, 0);
  assert.equal((await create(env(), { days: 365 })).status, 200);
});

test('凭证：链接不正确或已失效时给出明确错误', async () => {
  const school = mockSchool();
  for (const [link, code] of [
    ['', 'MISSING_LINK'], ['abc', 'INVALID_LINK'], ['ftp://dkykt.info.bit.edu.cn/', 'INVALID_LINK'],
    ['https://evil.test/?openid=a', 'WRONG_HOST'], ['https://dkykt.info.bit.edu.cn/', 'MISSING_OPENID'],
    ['https://sso.bit.edu.cn/cas/login?service=x', 'WRONG_HOST'], [SIGN_IN_URL, 'MISSING_OPENID'],
    ['https://dkykt.info.bit.edu.cn/?openid=a%26b', 'INVALID_OPENID'], [LINK + 'a'.repeat(2048), 'LINK_TOO_LONG'],
  ]) {
    const r = await create(env(), { link });
    assert.deepEqual([r.status, r.data.error.code], [400, code]);
  }
  assert.equal(school.homeCalls, 0);

  for (const page of [BIND_PAGE, AUTH_ERROR_PAGE, ERROR_PAGE]) {
    school.home = page;
    const expired = await create(env());
    assert.deepEqual([expired.status, expired.data.error.code], [401, 'OPENID_INVALID']);
  }
  school.home = '<p>维护中</p>';
  assert.equal((await create(env())).data.error.code, 'UPSTREAM_ERROR');
});

test('链接：复制了登录前的地址时，提示先完成登录', () => {
  for (const link of ['https://sso.bit.edu.cn/cas/login?service=x', SIGN_IN_URL, `${SIGN_IN_URL}?ticket=ST-1`]) {
    assert.match((parseLink(link) as { message: string }).message, /登录前的地址/);
  }
});

test('付款码：用凭证获取；openid 失效、凭证被改动或到期时拒绝', async () => {
  clock.set(Date.UTC(2026, 0, 1));
  const school = mockSchool();
  const e = env();
  const { credential } = (await create(e, { days: 7 })).data;
  const card = async (c: unknown) => json(await post(e, '/api/card', { credential: c }));

  const ok = await card(credential);
  assert.deepEqual(Object.keys(ok.data), ['ok', 'balance', 'code', 'qr', 'fetchedAt', 'refreshAfter', 'ticket']);
  assert.deepEqual([ok.data.balance, ok.data.code, ok.data.qr], ['100.00', CODE, `data:image/png;base64,${QR}`]);

  const flipped = credential.slice(0, 30) + (credential[30] === 'A' ? 'B' : 'A') + credential.slice(31);
  for (const bad of [flipped, 'v1.x', OPENID, null]) assert.equal((await card(bad)).data.error.code, 'CREDENTIAL_INVALID');

  for (const page of [BIND_PAGE, AUTH_ERROR_PAGE]) {
    school.home = page;
    assert.equal((await card(credential)).data.error.code, 'OPENID_INVALID');
  }
  school.home = ERROR_PAGE; // 可能是学校的临时故障，不能让网页删除凭证
  assert.notEqual((await card(credential)).data.error?.code, 'OPENID_INVALID');
  clock.advance(7 * 86400);
  const calls = school.homeCalls;
  assert.equal((await card(credential)).data.error.code, 'CREDENTIAL_EXPIRED');
  assert.equal(school.homeCalls, calls);
  clock.set(null);
});

test('没有 SEAL_KEY 或太短：明确报错', async () => {
  mockSchool();
  for (const SEAL_KEY of [undefined, 'short']) {
    assert.equal((await create(env({ SEAL_KEY }))).data.error.code, 'SEAL_KEY_MISSING');
  }
});

test('ACCESS_KEY：只接受请求头', async () => {
  mockSchool();
  const e = env({ ACCESS_KEY: 'k' });
  assert.equal((await create(e)).status, 401);
  assert.equal((await post(e, '/api/credential?key=k', { link: LINK, days: 30 })).status, 401);
  assert.equal((await json(await post(e, '/api/card', { credential: 'x' }))).data.error.code, 'UNAUTHORIZED');
  assert.equal((await create(e, {}, { 'X-Access-Key': 'k' })).status, 200);
  const config = await worker.fetch(new Request(ORIGIN + '/api/config'), e as any);
  assert.deepEqual(await config.json(), { ok: true, needsKey: true });
});

test('接口仅限同源 POST，响应没有 CORS 头；/health 和未知路径', async () => {
  mockSchool();
  const e = env() as any;
  for (const p of ['/api/credential', '/api/card']) {
    assert.equal((await post(e, p, {}, { Origin: 'https://evil.test' })).status, 403);
    assert.equal((await post(e, p, {}, { Origin: ORIGIN })).status, 400);
    const get = await worker.fetch(new Request(ORIGIN + p), e);
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(get.headers.get('Cache-Control'), 'no-store');
  }
  assert.deepEqual(await (await worker.fetch(new Request(ORIGIN + '/health'), e)).json(), { ok: true });
  assert.equal((await post(e, '/api/nope', {})).status, 404);
});

test('首页解析：余额格式和姓名', () => {
  assert.deepEqual(parseHomeHtml('余额:￥0.50 <p class="mr5"> 李𠮷 </p>'), { balance: '0.50', nameHint: '*𠮷' });
  assert.deepEqual(parseHomeHtml('<p class="mr5"></p>'), { balance: null, nameHint: null });
});
