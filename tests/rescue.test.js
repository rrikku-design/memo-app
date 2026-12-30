import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, updateMemo } from '../js/memo.js';
import { keepUnsaved, readUnsaved } from '../js/rescue.js';

function fakeStorage() {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
}

test('控えた内容のうち、保存済みより新しいものだけを返す', () => {
  const storage = fakeStorage();
  const a = createMemo('note', 1);
  const b = createMemo('note', 1);
  const c = createMemo('note', 1);
  const newer = updateMemo(a, { title: '新' }, 2);
  keepUnsaved(storage, [newer, b, c]);
  assert.deepEqual(readUnsaved(storage, [a, updateMemo(b, {}, 5)]), [newer, c]);
});

test('未保存がなければ控えを消す', () => {
  const storage = fakeStorage();
  keepUnsaved(storage, [createMemo('note', 1)]);
  keepUnsaved(storage, []);
  assert.deepEqual(readUnsaved(storage, []), []);
});

test('控えが壊れていたり、書き込めなかったりしてもアプリを止めない', () => {
  const storage = fakeStorage();
  storage.setItem('memo-app-unsaved', '{');
  assert.deepEqual(readUnsaved(storage, []), []);
  const full = { ...storage, setItem: () => { throw new Error('full'); } };
  assert.doesNotThrow(() => keepUnsaved(full, [createMemo('note', 1)]));
});
