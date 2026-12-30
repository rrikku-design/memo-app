import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo } from '../js/memo.js';
import { openStore } from '../js/store.js';

test('開き直してもメモが残り、同じidは上書きされる', async () => {
  const m = createMemo('note', 1);
  await (await openStore('t1')).putMany([m]);
  const s = await openStore('t1');
  await s.putMany([{ ...m, title: '改' }]);
  assert.deepEqual((await s.getAll()).map(x => x.title), ['改']);
});

test('1件でも書けなければ全体を取り消し、失敗を知らせる', async () => {
  const s = await openStore('t2');
  await assert.rejects(s.putMany([createMemo('note', 1), { title: 'idなし' }]));
  assert.deepEqual(await s.getAll(), []);
});

test('接続が切れても、つなぎ直して保存と読み出しを続ける', async t => {
  const opened = [];
  const original = indexedDB.open;
  t.after(() => { indexedDB.open = original; });
  indexedDB.open = function (...args) {
    const request = original.apply(this, args);
    request.addEventListener('success', () => opened.push(request.result));
    return request;
  };
  const s = await openStore('t3');
  const m = createMemo('note', 1);
  opened.at(-1).close();
  await s.putMany([m]);
  opened.at(-1).close();
  assert.deepEqual(await s.getAll(), [m]);
});
