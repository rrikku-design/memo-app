// テスト用の代役。
import { decodeFile } from '../js/drive.js';
import { createSync } from '../js/sync.js';

export function fakeStorage() {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
}

// 2台で共有する、メモリ上のドライブ。beforeで通信の途中に割り込む。
export function fakeDrive() {
  const drive = { files: [], trashed: [], writes: 0, before: async () => {}, next: 1 };
  const step = (name, fn) => async (...args) => { await drive.before(name); return fn(...args); };
  const get = id => drive.files.find(f => f.id === id);
  drive.api = {
    list: step('list', () => drive.files.map(({ id }) => ({ id }))),
    read: step('read', id => get(id).text),
    update: step('update', (id, text) => { get(id).text = text; drive.writes += 1; }),
    create: step('create', text => { drive.files.push({ id: `f${drive.next++}`, text }); drive.writes += 1; }),
    trash: step('trash', id => { drive.trashed.push(id); drive.files = drive.files.filter(f => f.id !== id); }),
  };
  drive.memos = () => decodeFile(drive.files[0].text);
  return drive;
}

export function device(drive, ...initial) {
  const d = { memos: new Map(initial.map(m => [m.id, m])), base: new Map(), token: 'T', statuses: [] };
  const put = (map, memos) => { for (const m of memos) map.set(m.id, m); };
  d.save = memo => d.memos.set(memo.id, memo);
  d.all = () => [...d.memos.values()];
  d.last = () => d.statuses.at(-1);
  d.sync = createSync({
    auth: { token: () => d.token, forget: () => { d.token = null; } },
    drive: drive.api,
    getLocal: d.all,
    applyLocal: async memos => { if (d.applyError) throw d.applyError; put(d.memos, memos); },
    baseStore: { getAll: async () => [...d.base.values()], putMany: async memos => put(d.base, memos) },
    onStatus: s => d.statuses.push(s),
    lock: work => work(),
  });
  return d;
}
