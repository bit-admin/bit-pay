import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { worker, internals, ORIGIN, OPENID, LINK, CODE, POLICY, SECRET, FakeShares, mockSchool, post, deriveShare } from './helpers.mjs';

// 不含分享功能的首页内容。以后有意修改首页时，需要同步更新这两个值
const HOME_SHA256 = '9dfdf07af8fb7bbfad5a141e286837fa8bfb9d6ed1b96ef347d990b403be2a97';
const HOME_WITH_KEY_SHA256 = '2c72fdf70f17cb1cfa0a1239a5e0b05a8cf477e7d33e478be4aabd64aace1761';

const get = (path, env) => worker.fetch(new Request(ORIGIN + path), env);
const hash = (s) => createHash('sha256').update(s).digest('hex');
const scripts = (html) => [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

test('没有 SHARES：首页与预期逐字节一致', async () => {
  assert.equal(hash(await (await get('/', undefined)).text()), HOME_SHA256);
  assert.equal(hash(await (await get('/', { ACCESS_KEY: 'k' })).text()), HOME_WITH_KEY_SHA256);
});

test('没有 SHARES：原有接口格式不变，分享接口返回 SHARE_DISABLED', async () => {
  mockSchool();
  const card = await (await post({}, '/api/card', { link: LINK })).json();
  assert.deepEqual(Object.keys(card), ['ok', 'balance', 'code', 'qr', 'fetchedAt', 'refreshAfter']);
  assert.equal(card.code, CODE);
  assert.equal(await (await post({}, '/balance', { link: LINK })).text(), '100.00');
  assert.equal(await (await post({}, '/code', { link: LINK })).text(), CODE);
  assert.equal((await get('/health', {})).headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal((await worker.fetch(new Request(ORIGIN + '/api/card', { method: 'OPTIONS' }), {})).status, 204);
  for (const p of ['', '/open', '/status', '/revoke']) {
    const res = await post({}, '/api/share' + p, {});
    assert.equal(res.status, 501);
    assert.equal((await res.json()).error.code, 'SHARE_DISABLED');
  }
  for (const p of ['/s', '/m']) {
    const res = await get(p, {});
    assert.equal(res.status, 501);
    assert.match(await res.text(), /没有启用分享功能/);
  }
});

test('快捷指令入口只对 iPhone、iPad 和 Mac 显示', async () => {
  const shown = async (ua) => (await (await worker.fetch(new Request(ORIGIN + '/', { headers: ua ? { 'User-Agent': ua } : {} }), {})).text())
    .includes('https://www.icloud.com/shortcuts/');
  assert.ok(await shown('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50'));
  assert.ok(await shown('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15'));
  assert.ok(await shown('Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'));
  assert.ok(!await shown('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/137.0.0.0 Mobile Safari/537.36'));
  assert.ok(!await shown('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/137.0.0.0 Safari/537.36'));
  assert.ok(!await shown(''));
});

test('有 SHARES：首页出现分享入口和警告', async () => {
  const html = await (await get('/', { SHARES: new FakeShares() })).text();
  assert.match(html, /id="shareOpen"/);
  assert.match(html, /对方在有效期内可以用你的余额付款，本工具无法限制金额。请只分享给你信任的人。/);
  assert.match(html, /value="900" checked/);
  assert.match(html, /<option>1<\/option>/);
});

test('所有页面脚本语法正确，且不用 innerHTML 写入分享数据', async () => {
  for (const p of ['/', '/s', '/m']) {
    const [js] = scripts(await (await get(p, { SHARES: new FakeShares(), ACCESS_KEY: 'k' })).text());
    new Function(js);
    if (p !== '/') assert.ok(!js.includes('innerHTML'));
    assert.ok(!js.includes('undefined'));
  }
});

test('/s 和 /m：严格 CSP、每次不同的 nonce、无内联 style 属性、无第三方资源', async () => {
  for (const p of ['/s', '/m']) {
    const nonces = new Set();
    for (let i = 0; i < 2; i++) {
      const res = await get(p, { SHARES: new FakeShares() });
      const csp = res.headers.get('Content-Security-Policy');
      const html = await res.text();
      const nonce = /script-src 'nonce-([^']+)'/.exec(csp)[1];
      nonces.add(nonce);
      for (const d of ["default-src 'none'", "connect-src 'self'", "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) {
        assert.ok(csp.split('; ').includes(d), d);
      }
      assert.ok(!csp.includes('unsafe'));
      assert.equal(html.match(/<(script|style)\b/g).length, html.split(`nonce="${nonce}"`).length - 1);
      assert.doesNotMatch(html, /\sstyle="/);
      assert.doesNotMatch(html.replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\//);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
    }
    assert.equal(nonces.size, 2);
  }
});

test('浏览器端加密与 Worker 端解密互通（使用实际下发的页面脚本）', async () => {
  const html = await (await get('/', { SHARES: new FakeShares() })).text();
  const [js] = scripts(html);
  const start = js.indexOf('var te = new TextEncoder()');
  const src = js.slice(start, js.indexOf('function sharePolicy()', start));
  const browser = new Function(`${src}; return { b64u, encryptOpenid };`)();

  const { id, key } = await deriveShare(SECRET);
  const rec = await browser.encryptOpenid(OPENID, POLICY, SECRET);
  assert.equal(rec.id, id);
  assert.equal(await internals.decryptOpenid(rec, POLICY, id, key), OPENID);
  for (const bytes of [[251, 255, 191], [255], [62, 63, 250, 255]]) {
    assert.equal(browser.b64u(Uint8Array.from(bytes)), internals.b64u(Uint8Array.from(bytes)));
  }
});
