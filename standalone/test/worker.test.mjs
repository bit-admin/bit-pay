// 单文件版的基本检查；使用假的学校服务器，不使用真实 openid
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const LINK = 'https://dkykt.info.bit.edu.cn/home/openHomePage?openid=FAKE_openid-1';
const CODE = 'deadbeefdeadbeefdeadbeefdeadbeef';
let seen = [];
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  assert.equal(u.hostname, 'dkykt.info.bit.edu.cn');
  seen.push({ path: u.pathname, cookie: new Headers(init.headers).get('Cookie'), ua: new Headers(init.headers).get('User-Agent') });
  if (u.pathname === '/home/openHomePage') return new Response('home', { headers: { 'Set-Cookie': 'JSESSIONID=x; Path=/' } });
  return new Response(`<img src="data:image/png;base64,iVBORw0KGgo="><input id="code" value="${CODE}">余额：100.00元`);
};
const post = (path, body, env = {}, headers = {}) => worker.fetch(new Request('https://pay.test' + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
}), env);

test('各接口返回付款码和余额', async () => {
  const card = await (await post('/api/card', { link: LINK })).json();
  assert.deepEqual([card.ok, card.balance, card.code], [true, '100.00', CODE]);
  assert.deepEqual(seen.map((s) => [s.path, s.cookie, s.ua]), [
    ['/home/openHomePage', null, 'DingTalk'], ['/virtualcard/openVirtualcard', 'JSESSIONID=x', 'DingTalk'],
  ]);
  assert.equal(await (await post('/balance', { link: LINK })).text(), '100.00');
  assert.equal(await (await post('/code', { link: LINK })).text(), CODE);
  assert.equal((await post('/qr.png', { link: LINK })).headers.get('Content-Type'), 'image/png');
});

test('拒绝其他域名；ACCESS_KEY 生效；首页可用且没有分享功能', async () => {
  assert.equal((await post('/api/card', { link: 'https://evil.test/?openid=a' })).status, 400);
  assert.equal((await post('/api/card', { link: LINK }, { ACCESS_KEY: 'k' })).status, 401);
  assert.equal((await post('/api/card', { link: LINK }, { ACCESS_KEY: 'k' }, { 'X-Access-Key': 'k' })).status, 200);
  const html = await (await worker.fetch(new Request('https://pay.test/'), {})).text();
  assert.match(html, /BIT 付款码/);
  assert.doesNotMatch(html, /分享付款码/);
});
