import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, updateMemo, addItem, toggleItem, deleteMemo } from '../js/memo.js';
import { SyncError, encodeFile } from '../js/drive.js';
import { fakeDrive, device } from './fakes.js';

const names = m => m.items.map(i => `${i.name}${i.done ? '済' : ''}`);
const once = (name, work) => {
  let done = false;
  return async n => { if (n === name && !done) { done = true; await work(); } };
};

test('初回にファイルができ、2台目に全メモが届く', async () => {
  const drive = fakeDrive();
  const a = createMemo('note', 1);
  const b = createMemo('shopping', 1);
  const [pc, phone] = [device(drive, a), device(drive, b)];
  await pc.sync.run();
  assert.deepEqual([pc.statuses[0].state, pc.last().state], ['syncing', 'synced']);
  assert.ok(pc.last().at > 0);
  await phone.sync.run();
  await pc.sync.run();
  assert.deepEqual(new Set(phone.all()), new Set([a, b]));
  assert.deepEqual(new Set(pc.all()), new Set([a, b]));
});

test('品目の追加と消し込みが両方に届き、変更がなければ書き込まない', async () => {
  const drive = fakeDrive();
  const m = addItem(createMemo('shopping', 1), '牛乳', 2);
  const [pc, phone] = [device(drive, m), device(drive)];
  await pc.sync.run();
  await phone.sync.run();
  pc.save(addItem(pc.all()[0], '卵', 10));
  phone.save(toggleItem(phone.all()[0], m.items[0].id, 20));
  await pc.sync.run();
  await phone.sync.run();
  await pc.sync.run();
  assert.deepEqual(names(pc.all()[0]), ['牛乳済', '卵']);
  assert.deepEqual(names(phone.all()[0]), ['牛乳済', '卵']);
  const { writes } = drive;
  await phone.sync.run();
  await pc.sync.run();
  assert.equal(drive.writes, writes);
});

test('通信中に書いた内容が残り、ドライブにも入る', async () => {
  const drive = fakeDrive();
  const m = createMemo('note', 1);
  const pc = device(drive, m);
  await pc.sync.run();
  drive.before = once('read', () => pc.save(updateMemo(m, { body: '通信中' }, 10)));
  await pc.sync.run();
  assert.equal(pc.all()[0].body, '通信中');
  drive.before = once('update', () => pc.save(updateMemo(pc.all()[0], { body: '書き込み中' }, 20)));
  pc.save(updateMemo(pc.all()[0], { title: '題' }, 15));
  await pc.sync.run();
  assert.equal(pc.all()[0].body, '書き込み中');
  await pc.sync.run();
  assert.equal(drive.memos()[0].body, '書き込み中');
});

test('書き込む直前に別の端末が更新したら、読み直して両方残す', async () => {
  const drive = fakeDrive();
  const m = addItem(createMemo('shopping', 1), '牛乳', 2);
  const [pc, phone] = [device(drive, m), device(drive)];
  await pc.sync.run();
  await phone.sync.run();
  pc.save(addItem(m, '卵', 10));
  phone.save(addItem(m, '酢', 20));
  let reads = 0;
  drive.before = async name => {
    if (name === 'read' && ++reads === 2) await phone.sync.run();
  };
  await pc.sync.run();
  assert.deepEqual(new Set(names(drive.memos()[0])), new Set(['牛乳', '卵', '酢']));
});

test('ファイルを消しても作り直す', async () => {
  const drive = fakeDrive();
  const pc = device(drive, createMemo('note', 1));
  await pc.sync.run();
  drive.files = [];
  await pc.sync.run();
  assert.deepEqual(drive.memos(), pc.all());
});

test('ファイルが2つあれば合わせて1つにし、余りはゴミ箱へ', async () => {
  const drive = fakeDrive();
  const [a, b] = [createMemo('note', 1), createMemo('note', 1)];
  await drive.api.create(encodeFile([a]));
  await drive.api.create(encodeFile([b]));
  const pc = device(drive);
  await pc.sync.run();
  assert.deepEqual(new Set(pc.all()), new Set([a, b]));
  assert.deepEqual([drive.files.length, drive.trashed, drive.memos().length], [1, ['f2'], 2]);
});

test('壊れたファイルや新しい形式では、何も変えずに知らせる', async () => {
  for (const [text, message] of [['{', /読み取れません。メモは変更していません/], ['{"app":"memo-app-sync","version":2}', /アプリを新しくしてから/]]) {
    const drive = fakeDrive();
    const pc = device(drive, createMemo('note', 1));
    await drive.api.create(text);
    const before = pc.all();
    await pc.sync.run();
    assert.equal(pc.last().state, 'error');
    assert.match(pc.last().message, message);
    assert.deepEqual([pc.all(), pc.base.size, drive.files[0].text], [before, 0, text]);
  }
});

test('書き込みに失敗しても、次の同期で届く', async () => {
  const drive = fakeDrive();
  const m = createMemo('note', 1);
  const pc = device(drive, m);
  await pc.sync.run();
  pc.save(updateMemo(m, { body: 'a' }, 10));
  drive.before = once('update', () => { throw new SyncError('offline'); });
  await pc.sync.run();
  assert.equal(pc.last().state, 'offline');
  assert.equal([...pc.base.values()][0].body, '');
  await pc.sync.run();
  assert.deepEqual([pc.last().state, drive.memos()[0].body], ['synced', 'a']);
});

test('途中で許可が切れたら再接続を求め、戻れば続きを同期する', async () => {
  const drive = fakeDrive();
  const pc = device(drive, createMemo('note', 1));
  drive.before = once('create', () => { throw new SyncError('auth'); });
  await pc.sync.run();
  assert.deepEqual([pc.last().state, pc.token], ['reconnect', null]);
  await pc.sync.run();
  assert.equal(pc.last().state, 'reconnect');
  pc.token = 'T2';
  await pc.sync.run();
  assert.deepEqual([pc.last().state, drive.files.length], ['synced', 1]);
});

test('予想外の失敗でも止まらず、後で試すと知らせる', async () => {
  const drive = fakeDrive();
  const pc = device(drive);
  drive.before = once('list', () => { throw new Error('x'); });
  await pc.sync.run();
  assert.match(pc.last().message, /後でもう一度/);
  await pc.sync.run();
  assert.equal(pc.last().state, 'synced');
});

test('同期中に呼ばれたら、終わった後に一度だけ走る', async () => {
  const drive = fakeDrive();
  const pc = device(drive, createMemo('note', 1));
  let lists = 0;
  drive.before = async name => { if (name === 'list') lists += 1; };
  await Promise.all([pc.sync.run(), pc.sync.run(), pc.sync.run()]);
  assert.equal(lists, 2);
});

async function pair() {
  const drive = fakeDrive();
  const m = addItem(createMemo('shopping', 1000), '牛乳', 1001);
  const [pc, phone] = [device(drive, m), device(drive)];
  await pc.sync.run();
  await phone.sync.run();
  const rounds = async () => { for (const d of [pc, phone, pc, phone]) await d.sync.run(); };
  return { drive, m, pc, phone, rounds };
}

test('PCの変更が届く前にスマホで削除しても、変更したメモが両方に残る', async () => {
  const { m, pc, phone, rounds } = await pair();
  pc.save(addItem(m, '卵', 2000));
  phone.save(deleteMemo(m, 3000));
  await phone.sync.run();
  await rounds();
  for (const d of [pc, phone]) assert.deepEqual(names(d.all()[0]), ['牛乳', '卵']);
});

test('スマホで消し込んで戻しても、PCで足した品目が消えない', async () => {
  for (const syncBetween of [false, true]) {
    const { m, pc, phone, rounds } = await pair();
    pc.save(addItem(m, '卵', 2000));
    phone.save(toggleItem(m, m.items[0].id, 3000));
    if (syncBetween) await phone.sync.run();
    phone.save(toggleItem(phone.all()[0], m.items[0].id, 3001));
    await phone.sync.run();
    await rounds();
    for (const d of [pc, phone]) assert.deepEqual(names(d.all()[0]), ['牛乳', '卵']);
  }
});

test('ゴミ箱から古いファイルを戻しても、新しい品目が消えない', async () => {
  const { drive, m, pc, phone, rounds } = await pair();
  const old = drive.files[0].text;
  pc.save(addItem(m, '卵', 2000));
  await rounds();
  phone.save(addItem(phone.all()[0], '酢', 3000));
  await phone.sync.run();
  drive.files.unshift({ id: 'old', text: old });
  await rounds();
  assert.equal(drive.files.length, 1);
  for (const d of [pc, phone]) assert.deepEqual(new Set(names(d.all()[0])), new Set(['牛乳', '卵', '酢']));
});

test('端末への保存に失敗したら、同期済みとして記録しない', async () => {
  const { drive, pc } = await pair();
  const before = new Map(pc.base);
  pc.save(addItem(pc.all()[0], '卵', 2000));
  pc.applyError = new Error('保存できない');
  await pc.sync.run();
  assert.equal(pc.last().state, 'error');
  assert.deepEqual([pc.base, drive.memos()[0].items.length], [before, 1]);
});
