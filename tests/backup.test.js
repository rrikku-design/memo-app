import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, addItem, deleteMemo } from '../js/memo.js';
import { exportBackup, parseBackup, mergeBackup } from '../js/backup.js';

test('書き出して読み込むと元どおり。削除済みは含まない', () => {
  const a = createMemo('note', 1);
  const b = addItem(createMemo('shopping', 1), '卵', 2);
  assert.deepEqual(parseBackup(exportBackup([a, b, deleteMemo(createMemo('note', 1), 2)])), [a, b]);
});

test('壊れたファイルは拒否する', () => {
  const bad = memo => JSON.stringify({ app: 'memo-app', version: 1, memos: [memo] });
  const ok = createMemo('shopping', 1);
  assert.equal(parseBackup(bad(ok)).length, 1);
  for (const t of ['{', '{}', 'null', bad(null), bad({ ...ok, type: 'x' }),
    bad({ ...ok, items: [{}] }), bad({ ...ok, items: [null] }), bad({ ...ok, updatedAt: '1' }),
    bad({ ...ok, id: '' }), bad({ ...ok, title: 1 }), bad({ ...ok, body: null }),
    bad({ ...ok, pinned: 'yes' }), bad({ ...ok, deletedAt: 5 }),
    JSON.stringify({ app: 'memo-app', version: 2, memos: [ok] })])
    assert.throws(() => parseBackup(t), undefined, t);
});

test('新規は追加、同じメモは新しい方を残す', () => {
  const m = createMemo('note', 5);
  const newer = { ...m, title: '新', updatedAt: 6 };
  assert.deepEqual(mergeBackup([], [m]), [m]);
  assert.deepEqual(mergeBackup([m], [newer]), [newer]);
  assert.deepEqual(mergeBackup([newer], [m]), []);
});

test('端末で削除したメモは復活し、更新日時が進む', () => {
  const m = createMemo('note', 1);
  assert.deepEqual(mergeBackup([deleteMemo(m, 5)], [m], 9), [{ ...m, updatedAt: 9 }]);
});
