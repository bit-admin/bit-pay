import test from 'node:test';
import assert from 'node:assert/strict';
import { b64u, unb64u } from '../src/shared/encoding.ts';
import { decryptCredential, deriveShare, encryptCredential } from '../src/shared/share.ts';
import { toCents } from '../src/worker/share.ts';
import { OPENID, POLICY, SECRET } from './helpers.ts';

test('测试向量', async () => {
  assert.equal((await deriveShare(SECRET)).id, 'VfGaAWoJy6IE9L08jXc5cQ');
});

test('base64url 往返（覆盖 + / = 三种替换）', () => {
  for (const bytes of [[251, 255, 191], [255], [0, 1], [62, 63, 250, 255]]) {
    const s = b64u(Uint8Array.from(bytes));
    assert.match(s, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual([...unb64u(s)], bytes);
  }
});

test('加解密往返；错误密钥、改动密文、改动规则都会失败', async () => {
  const rec = await encryptCredential(OPENID, POLICY, SECRET);
  const { id, key } = await deriveShare(SECRET);
  assert.equal(await decryptCredential(rec, POLICY, id, key), OPENID);

  const other = await deriveShare(new Uint8Array(16));
  await assert.rejects(decryptCredential(rec, POLICY, id, other.key));

  const ct = unb64u(rec.ct);
  ct[0]! ^= 1;
  await assert.rejects(decryptCredential({ ...rec, ct: b64u(ct) }, POLICY, id, key));

  for (const change of [{ openWithin: 901 }, { sessionSeconds: 181 }, { maxCodes: 10 }, { closeOnDrop: false }, { capCents: 1 }, { restoreLimit: true }]) {
    await assert.rejects(decryptCredential(rec, { ...POLICY, ...change }, id, key));
  }
});

test('余额按整数分解析', () => {
  assert.equal(toCents('264.41'), 26441);
  assert.equal(toCents('264.4'), 26440);
  assert.equal(toCents('0.29'), 29);
  assert.equal(toCents('5'), 500);
  for (const bad of [null, '', '.', '1.2.3']) assert.equal(toCents(bad), null);
});
