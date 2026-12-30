// 画面が閉じる瞬間、ブラウザはIndexedDBへの書き込みを取り消すことがある。
// その場で書けるlocalStorageに書きかけの内容を控え、次に開いたときに取り込む。

const UNSAVED = 'memo-app-unsaved';
const DRAFT = 'memo-app-draft';

function read(storage, key) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

function write(storage, key, value) {
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch {
    // 控えを取れなくても、通常の保存は続ける。
  }
}

const newerThan = memos => {
  const byId = new Map(memos.map(m => [m.id, m]));
  return m => !byId.has(m.id) || m.updatedAt > byId.get(m.id).updatedAt;
};

// ---- 未保存のメモ（控えは別のタブと共有） ----

export function keepUnsaved(storage, memos) {
  if (memos.length === 0) return;
  const others = (read(storage, UNSAVED) ?? []).filter(m => !memos.some(n => n.id === m.id));
  write(storage, UNSAVED, [...others, ...memos]);
}

export function readUnsaved(storage, saved) {
  return (read(storage, UNSAVED) ?? []).filter(newerThan(saved));
}

export function dropSaved(storage, saved) {
  const kept = read(storage, UNSAVED);
  if (!kept) return;
  const rest = kept.filter(newerThan(saved));
  write(storage, UNSAVED, rest.length ? rest : null);
}

// ---- まだ「追加」を押していない品名 ----

export function keepDraft(storage, id, text) {
  write(storage, DRAFT, text.trim() ? { id, text } : null);
}

export function readDraft(storage) {
  return read(storage, DRAFT);
}
