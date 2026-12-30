// 2台をでたらめな順番で操作、同期させ、書いたものが黙って消えないことを確かめる。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, updateMemo, addItem, toggleItem, removeItem, deleteMemo } from '../js/memo.js';
import { SyncError } from '../js/drive.js';
import { fakeDrive, device } from './fakes.js';

const RUNS = Number(process.env.RUNS ?? 400);
const LIST = 'list';
const NOTE = 'note';

async function play(seed, { skew, failure }) {
  let state = seed * 7919;
  const random = n => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n); };
  let clock = 1e6;
  const drive = fakeDrive();
  const devices = [
    device(drive, { ...createMemo('shopping', clock), id: LIST }, { ...createMemo('note', clock), id: NOTE }),
    device(drive),
  ];
  const offsets = [0, skew ? random(2 * skew) - skew : 0];
  for (const d of devices) await d.sync.run();
  drive.before = async () => { if (random(100) < failure) throw new SyncError('offline'); };

  const items = new Set(); // 足して、まだ誰も消していない品目
  const words = new Set(); // 本文に書いた言葉
  const steps = [];
  for (let i = 0; i < 16; i += 1) {
    clock += random(3000) + 1;
    const who = random(2);
    const d = devices[who];
    const now = clock + offsets[who];
    const list = d.memos.get(LIST);
    const note = d.memos.get(NOTE);
    const item = list.items[random(list.items.length || 1)];
    const action = random(9);
    steps.push(`${who}:${action}`);
    if (action < 2 && list.deletedAt === null) {
      items.add(`品${i}`);
      d.save(addItem(list, `品${i}`, now));
    } else if (action === 2 && item) {
      const ticked = toggleItem(list, item.id, now);
      d.save(random(2) ? toggleItem(ticked, item.id, now + 1) : ticked);
    } else if (action === 3 && item) {
      items.delete(item.name);
      d.save(removeItem(list, item.id, now));
    } else if (action === 4) {
      words.add(`<${i}>`);
      d.save(updateMemo(note, { body: `${note.body}<${i}>` }, now));
    } else if (action === 5 && random(4) === 0) {
      for (const { name } of list.items) items.delete(name);
      d.save(deleteMemo(list, now));
    } else if (action > 5) {
      await d.sync.run();
    }
  }
  drive.before = async () => {};
  for (let i = 0; i < 4; i += 1) for (const d of devices) await d.sync.run();

  const story = `seed ${seed}: ${steps.join(' ')}`;
  const contents = d => d.all().sort((a, b) => (a.id < b.id ? -1 : 1))
    .map(m => [m.id, m.title, m.body, m.items, m.deletedAt === null]);
  assert.deepEqual(contents(devices[0]), contents(devices[1]), story);
  const text = JSON.stringify(contents(devices[0]));
  for (const written of [...items, ...words]) assert.ok(text.includes(`${written}`), `${written} が消えた。${story}`);
}

for (const skew of [0, 10000]) {
  for (const failure of [0, 12]) {
    test(`でたらめに使っても消えず、両方が同じになる（時計のずれ${skew}ms、失敗${failure}%）`, async t => {
      t.mock.timers.enable({ apis: ['Date'], now: 1e6 });
      for (let seed = 1; seed <= RUNS; seed += 1) await play(seed, { skew, failure });
    });
  }
}
