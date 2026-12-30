import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemo, updateMemo, addItem, toggleItem, removeItem, clearDone,
  deleteMemo, isEmpty, displayTitle, remainingCount, listMemos,
} from '../js/memo.js';

test('変更しても元のメモは変わらず、更新日時が進む', () => {
  const a = createMemo('note', 1);
  const b = updateMemo(a, { title: 'Wi-Fi' }, 2);
  assert.equal(a.title, '');
  assert.deepEqual([b.title, b.createdAt, b.updatedAt], ['Wi-Fi', 1, 2]);
});

test('品目の追加、消し込み、片付け', () => {
  let m = addItem(createMemo('shopping', 1), ' 牛乳 ', 2);
  m = addItem(m, '卵', 3);
  assert.equal(m.items[0].name, '牛乳');
  assert.equal(addItem(m, '  ', 4), m);
  m = toggleItem(m, m.items[0].id, 5);
  assert.equal(remainingCount(m), 1);
  assert.deepEqual(clearDone(m, 6).items.map(i => i.name), ['卵']);
});

test('もう一度タップすると消し込みが戻る', () => {
  const m = addItem(createMemo('shopping', 1), '卵', 2);
  const id = m.items[0].id;
  assert.equal(remainingCount(toggleItem(toggleItem(m, id, 3), id, 4)), 1);
});

test('品目を個別に削除できる', () => {
  const m = addItem(addItem(createMemo('shopping', 1), '牛乳', 2), '卵', 3);
  assert.deepEqual(removeItem(m, m.items[0].id, 4).items.map(i => i.name), ['卵']);
});

test('削除記録に中身を残さない', () => {
  const m = updateMemo(createMemo('note', 1), { title: 'a', body: 'b' }, 2);
  const d = deleteMemo(m, 9);
  assert.deepEqual([d.id, d.title, d.body, d.items, d.updatedAt, d.deletedAt],
    [m.id, '', '', [], 9, 9]);
});

test('タイトル、本文、品目がなければ空とみなす', () => {
  const m = createMemo('shopping', 1);
  assert.equal(isEmpty(m), true);
  assert.equal(isEmpty({ ...m, title: ' \n' }), true);
  assert.equal(isEmpty({ ...m, title: 'a' }), false);
  assert.equal(isEmpty({ ...m, body: 'a' }), false);
  assert.equal(isEmpty(addItem(m, '卵', 2)), false);
});

test('表示名はタイトル、本文の最初の空でない行、無題の順', () => {
  const m = createMemo('note', 1);
  assert.equal(displayTitle(m), '無題');
  assert.equal(displayTitle({ ...m, body: '\n 一行目\n二行目' }), '一行目');
  assert.equal(displayTitle({ ...m, title: '題', body: '本文' }), '題');
});

test('ピン留めが先、その下は更新が新しい順。削除済みは出ない', () => {
  const n = (title, at, extra) => ({ ...createMemo('note', at), title, ...extra });
  const all = [n('古', 1), n('新', 3), n('ピン', 0, { pinned: true }), n('消', 9, { deletedAt: 9 })];
  assert.deepEqual(listMemos(all, {}).map(m => m.title), ['ピン', '新', '古']);
});

test('品名も検索し、大文字小文字と全角半角を区別しない', () => {
  const s = addItem(createMemo('shopping', 1), 'ミルク', 2);
  const w = { ...createMemo('note', 1), title: 'Wi-Fi', body: '合言葉' };
  assert.deepEqual(listMemos([s, w], { query: 'ﾐﾙｸ' }), [s]);
  assert.deepEqual(listMemos([s, w], { query: 'ｗｉ-ｆｉ' }), [w]);
  assert.deepEqual(listMemos([s, w], { query: '合言葉' }), [w]);
  assert.deepEqual(listMemos([s, w], { filter: 'shopping' }), [s]);
});

test('時計が戻っても更新日時は進む', () => {
  assert.equal(updateMemo(createMemo('note', 10), {}, 5).updatedAt, 11);
});
