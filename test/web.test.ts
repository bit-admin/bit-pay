import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { loadShares, saveShares } from '../src/web/lib/shares.ts';
import { clearSession, loadSession, saveSession } from '../src/web/lib/session.ts';

const root = new URL('../', import.meta.url).pathname;
const read = (path: string) => readFileSync(root + path, 'utf8');

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
  };
}
const session = { credential: 'v1.x', expiresAt: 1000, nameHint: '*三', accessKey: '' };

test('登录信息：保存、读取、清除', () => {
  const store = memoryStore();
  assert.deepEqual(loadSession(store, 0), { session: null, expired: false });
  assert.equal(saveSession(store, session), true);
  assert.deepEqual(loadSession(store, 999), { session, expired: false });
  clearSession(store);
  assert.equal(store.data.size, 0);
});

test('登录信息：到期或损坏时删除；浏览器禁止存储时不报错', () => {
  const store = memoryStore();
  saveSession(store, session);
  assert.deepEqual(loadSession(store, 1000), { session: null, expired: true });
  assert.equal(store.data.size, 0);
  for (const bad of ['{', 'null', '{}', '{"credential":1,"expiresAt":9999}']) {
    const s = memoryStore({ 'bitpay.session': bad });
    assert.deepEqual(loadSession(s, 0), { session: null, expired: false });
    assert.equal(s.data.size, 0);
  }
  const fail = () => { throw new Error('denied'); };
  const denied = { getItem: fail, setItem: fail, removeItem: fail };
  assert.equal(loadSession(denied, 0).session, null);
  assert.equal(saveSession(denied, session), false);
});

test('分享记录：保存、读取；忽略损坏的内容，服务器删除后不再保留', () => {
  const store = memoryStore();
  const share = { id: 'a'.repeat(22), token: 'b'.repeat(22), expiresAt: 1000 };
  assert.deepEqual(loadShares(store, 0), []);
  saveShares(store, [share]);
  const day = 24 * 3600 * 1000;
  assert.deepEqual(loadShares(store, 999 + day), [share]);
  assert.deepEqual(loadShares(store, 1000 + day), []);
  saveShares(store, []);
  assert.equal(store.data.size, 0);
  for (const bad of ['{', 'null', '{}', '[null,1,{"id":"x"}]', JSON.stringify([{ ...share, id: '<b>' }])]) {
    assert.deepEqual(loadShares(memoryStore({ 'bitpay.shares': bad }), 0), []);
  }
  const fail = () => { throw new Error('denied'); };
  const denied = { getItem: fail, setItem: fail, removeItem: fail };
  assert.deepEqual(loadShares(denied, 0), []);
  saveShares(denied, [share]);
});

test('页面：严格 CSP，没有内联脚本、样式、第三方资源或原始 HTML 写入', () => {
  const csp = /Content-Security-Policy: (.*)/.exec(read('public/_headers'))![1]!;
  assert.ok(!csp.includes('unsafe'));
  for (const d of ["default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]) {
    assert.ok(csp.split('; ').includes(d), d);
  }
  for (const page of ['index.html', 's.html', 'm.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /https?:\/\/|<style|\sstyle=|\son\w+=/);
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
  }
  const files = globSync('src/web/**/*.svelte', { cwd: root });
  assert.ok(files.length > 10);
  for (const f of files) assert.doesNotMatch(read(f), /\{@html|innerHTML|\sstyle="/, f);
});

test('应用清单：满足 Chrome 的安装条件，图标尺寸与声明一致', () => {
  const m = JSON.parse(read('public/manifest.webmanifest'));
  assert.ok(m.name && m.start_url === '/' && m.display === 'standalone');
  for (const icon of m.icons) {
    const png = readFileSync(`${root}public${icon.src}`);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
  assert.ok(['192x192', '512x512'].every((s) => m.icons.some((i: any) => i.sizes === s && !i.purpose)));
});

test('分享页面不载入保存的凭证', () => {
  for (const f of ['src/web/pages/OpenShare.svelte', 'src/web/pages/ManageShare.svelte', 'src/web/components/ShareStatus.svelte']) {
    assert.doesNotMatch(read(f), /app\.svelte|session\.ts|shares\.ts|localStorage/);
  }
});
