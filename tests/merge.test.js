import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, updateMemo, addItem, toggleItem, removeItem, deleteMemo } from '../js/memo.js';
import { mergeAll, sameContent } from '../js/merge.js';

const list = (...names) => names.reduce((m, n, i) => addItem(m, n, i + 2), createMemo('shopping', 1));
const names = m => m.items.map(i => i.name);

test('PCで品目を足し、スマホで消し込んでも、両方が残る', () => {
  const base = list('牛乳', '食パン');
  const pc = addItem(base, '卵', 100);
  const phone = toggleItem(base, base.items[0].id, 200);
  const { memos: [m], toLocal, toRemote } = mergeAll([base], [phone], [pc], 300);
  assert.deepEqual(m.items.map(i => [i.name, i.done]), [['牛乳', true], ['食パン', false], ['卵', false]]);
  assert.deepEqual([toLocal.length, toRemote], [1, true]);
});

test('片方で消した品目は消え、もう片方の追加は残る', () => {
  const base = list('牛乳', '卵');
  const { memos: [m] } = mergeAll([base], [removeItem(base, base.items[0].id, 50)], [addItem(base, '酢', 60)], 70);
  assert.deepEqual(names(m), ['卵', '酢']);
});

test('時計が遅れた端末の変更も伝わる', () => {
  const base = updateMemo(createMemo('note', 1000), { body: 'a' }, 1000);
  const remote = updateMemo(base, { body: 'b' }, 5);
  const { memos: [m], toRemote } = mergeAll([base], [base], [remote], 2000);
  assert.deepEqual([m.body, toRemote], ['b', false]);
});

test('古い内容に戻されたファイルには、端末の内容を書き直す', () => {
  const old = list('牛乳');
  const base = addItem(old, '卵', 100);
  const { memos: [m], toLocal, toRemote } = mergeAll([base], [base], [old], 200);
  assert.deepEqual([names(m), toLocal, toRemote], [['牛乳', '卵'], [], true]);
});

test('本文を両方で変えたら新しい方を残し、古い方は別メモにする', () => {
  const base = updateMemo(createMemo('note', 1), { title: '題', body: 'a' }, 2);
  const { memos } = mergeAll([base], [updateMemo(base, { body: '端末' }, 10)], [updateMemo(base, { body: '別' }, 20)], 30);
  assert.deepEqual(memos.map(m => [m.id, m.title, m.body]),
    [[base.id, '題', '別'], [`${base.id}-10`, '題（別の端末の内容）', '端末']]);
});

test('新しい本文が古い本文を含んでいれば、別メモは作らない', () => {
  const base = updateMemo(createMemo('note', 1), { body: 'a' }, 2);
  const { memos } = mergeAll([base], [updateMemo(base, { body: 'ab' }, 10)], [updateMemo(base, { body: 'abc' }, 20)], 30);
  assert.deepEqual(memos.map(m => m.body), ['abc']);
});

test('タイトルとピン留めを別々の端末で変えると、両方残る', () => {
  const base = createMemo('note', 1);
  const { memos: [m] } = mergeAll([base], [updateMemo(base, { title: '題' }, 10)], [updateMemo(base, { pinned: true }, 20)], 30);
  assert.deepEqual([m.title, m.pinned], ['題', true]);
  assert.ok(m.updatedAt > 20);
});

test('削除と変更が重なれば変更を残し、変更がなければ削除する', () => {
  const base = list('牛乳');
  const gone = deleteMemo(base, 100);
  const changed = addItem(base, '卵', 50);
  assert.deepEqual(names(mergeAll([base], [gone], [changed], 200).memos[0]), ['牛乳', '卵']);
  assert.deepEqual(names(mergeAll([base], [changed], [gone], 200).memos[0]), ['牛乳', '卵']);
  assert.notEqual(mergeAll([base], [base], [gone], 200).memos[0].deletedAt, null);
  assert.notEqual(mergeAll([base], [gone], [base], 200).memos[0].deletedAt, null);
});

test('初めてつなぐと、両方の端末のメモがすべて残る', () => {
  const [a, b] = [list('牛乳'), createMemo('note', 1)];
  const r = mergeAll([], [a], [b], 9);
  assert.deepEqual([r.memos, r.toLocal, r.toRemote], [[a, b], [b], true]);
});

test('前回の記録がなくても、同じ買い物メモの品目は両方残る', () => {
  const m = list('牛乳');
  const { memos: [r] } = mergeAll([], [addItem(m, '卵', 50)], [addItem(m, '酢', 60)], 70);
  assert.deepEqual(names(r), ['牛乳', '酢', '卵']);
});

test('端末に保存する内容は、必ず端末側より新しい日時になる', () => {
  const base = createMemo('note', 1000);
  const remote = { ...base, body: 'b', updatedAt: 1000 };
  const { toLocal: [m] } = mergeAll([base], [base], [remote], 5);
  assert.deepEqual([m.body, m.updatedAt], ['b', 1001]);
});

test('同じ内容なら何も書かず、合わせた結果をもう一度合わせても変わらない', () => {
  const base = list('牛乳');
  const same = mergeAll([], [base], [base], 9);
  assert.deepEqual([same.toLocal, same.toRemote], [[], false]);
  const first = mergeAll([base], [addItem(base, '卵', 50)], [addItem(base, '酢', 60)], 70).memos;
  const again = mergeAll(first, first, first, 80);
  assert.deepEqual([again.memos, again.toLocal, again.toRemote], [first, [], false]);
});

test('内容の比較では日時を見ない', () => {
  const m = list('牛乳');
  assert.equal(sameContent(m, { ...m, updatedAt: 99 }), true);
  assert.equal(sameContent(m, toggleItem(m, m.items[0].id, 9)), false);
  assert.equal(sameContent(m, { ...m, deletedAt: 1 }), false);
});

test('書き込みに失敗して合わせ直しても、別メモは増えない', () => {
  const base = updateMemo(createMemo('note', 1), { body: 'a' }, 2);
  const remote = updateMemo(base, { body: '別' }, 10);
  const first = mergeAll([base], [updateMemo(base, { body: '端末' }, 20)], [remote], 30);
  assert.equal(first.memos.length, 2);
  const again = mergeAll([base], first.memos, [remote], 40);
  const text = ms => ms.map(m => [m.id, m.title, m.body]);
  assert.deepEqual([text(again.memos), again.toLocal], [text(first.memos), []]);
});
