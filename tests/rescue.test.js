import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, updateMemo } from '../js/memo.js';
import { keepUnsaved, readUnsaved, dropSaved, keepDraft, readDraft } from '../js/rescue.js';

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

test('保存できた分だけ控えから消し、別のタブの控えは残す', () => {
  const storage = fakeStorage();
  const mine = createMemo('note', 1);
  const other = createMemo('note', 1);
  keepUnsaved(storage, [other]);
  keepUnsaved(storage, [mine]);
  dropSaved(storage, [mine, { ...other, updatedAt: 0 }]);
  assert.deepEqual(readUnsaved(storage, []), [other]);
  dropSaved(storage, [other]);
  assert.equal(storage.getItem('memo-app-unsaved'), null);
});

test('追加前の品名を控え、空にすると消える', () => {
  const storage = fakeStorage();
  assert.equal(readDraft(storage), null);
  keepDraft(storage, 'id1', '牛乳');
  assert.deepEqual(readDraft(storage), { id: 'id1', text: '牛乳' });
  keepDraft(storage, 'id1', ' ');
  assert.equal(readDraft(storage), null);
});

test('控えが壊れていたり、書き込めなかったりしてもアプリを止めない', () => {
  const storage = fakeStorage();
  storage.setItem('memo-app-unsaved', '{');
  assert.deepEqual(readUnsaved(storage, []), []);
  const full = { ...storage, setItem: () => { throw new Error('full'); } };
  assert.doesNotThrow(() => keepUnsaved(full, [createMemo('note', 1)]));
});
