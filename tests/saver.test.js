import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSaver } from '../js/saver.js';

test('flushは待ち時間を待たず、最新の内容だけを保存する', async () => {
  const calls = [];
  const s = createSaver(async ms => { calls.push(ms); }, { delay: 10000 });
  s.schedule({ id: 'a', title: '1' });
  s.schedule({ id: 'a', title: '2' });
  await s.flush();
  await s.flush();
  assert.deepEqual(calls, [[{ id: 'a', title: '2' }]]);
});

test('flushを呼ばなくても、待ち時間の後に保存する', async () => {
  const saved = await new Promise(resolve => {
    createSaver(async ms => resolve(ms), { delay: 5 }).schedule({ id: 'a' });
  });
  assert.deepEqual(saved, [{ id: 'a' }]);
});

test('失敗した内容は次のflushで再試行する', async () => {
  let fail = true;
  const saved = [];
  const errors = [];
  let savedCount = 0;
  const s = createSaver(async ms => { if (fail) throw new Error('x'); saved.push(...ms); },
    { delay: 10000, onError: e => errors.push(e), onSaved: () => { savedCount += 1; } });
  s.schedule({ id: 'a' });
  await s.flush();
  assert.equal(savedCount, 0);
  fail = false;
  await s.flush();
  assert.equal(errors.length, 1);
  assert.equal(savedCount, 1);
  assert.deepEqual(saved, [{ id: 'a' }]);
});

test('保存中に入った新しい内容を、失敗した古い内容で上書きしない', async () => {
  const calls = [];
  let rejectFirst;
  const s = createSaver(ms => {
    calls.push(ms);
    return calls.length === 1 ? new Promise((_, reject) => { rejectFirst = reject; }) : Promise.resolve();
  }, { delay: 10000 });
  s.schedule({ id: 'a', title: '古' });
  const first = s.flush();
  await Promise.resolve();
  s.schedule({ id: 'a', title: '新' });
  rejectFirst(new Error('x'));
  await first;
  await s.flush();
  assert.deepEqual(calls.at(-1), [{ id: 'a', title: '新' }]);
});

test('保存は同時に走らず、flushは後から入った内容の保存まで待つ', async () => {
  const saved = [];
  let running = 0;
  const s = createSaver(async ms => {
    running += 1;
    assert.equal(running, 1);
    await new Promise(r => setTimeout(r, 5));
    saved.push(ms[0].title);
    running -= 1;
  }, { delay: 10000 });
  s.schedule({ id: 'a', title: '1' });
  s.flush();
  await Promise.resolve(); // 1つ目の保存が始まるのを待つ
  s.schedule({ id: 'a', title: '2' });
  await s.flush();
  assert.deepEqual(saved, ['1', '2']);
});

test('まだ保存できていない内容を、保存中のものも含めて取り出せる', async () => {
  let finish;
  const s = createSaver(() => new Promise(r => { finish = r; }), { delay: 10000 });
  s.schedule({ id: 'a', title: '1' });
  s.schedule({ id: 'b', title: '1' });
  const first = s.flush();
  await Promise.resolve();
  s.schedule({ id: 'a', title: '2' });
  assert.deepEqual(s.unsaved(), [{ id: 'a', title: '2' }, { id: 'b', title: '1' }]);
  finish();
  await first;
  assert.deepEqual(s.unsaved(), [{ id: 'a', title: '2' }]);
  const second = s.flush(); // 残ったタイマーを片付ける
  await Promise.resolve();
  finish();
  await second;
});

test('flushは、保存できたかどうかを返す', async () => {
  let fail = true;
  const s = createSaver(async () => { if (fail) throw new Error('x'); }, { delay: 10000 });
  assert.equal(await s.flush(), true);
  s.schedule({ id: 'a' });
  assert.equal(await s.flush(), false);
  fail = false;
  assert.equal(await s.flush(), true);
});
