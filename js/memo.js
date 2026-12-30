// メモの操作。どの関数も引数を書き換えず、新しいメモを返す。

export function createMemo(type, now = Date.now()) {
  return {
    id: crypto.randomUUID(),
    type,
    title: '',
    body: '',
    items: [],
    pinned: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function updateMemo(memo, changes, now = Date.now()) {
  // 端末の時計が戻っても、変更は必ず元より新しくする。同期で新旧を見分けるため。
  return { ...memo, ...changes, updatedAt: Math.max(now, memo.updatedAt + 1) };
}

export function addItem(memo, name, now) {
  const trimmed = name.trim();
  if (!trimmed) return memo;
  const item = { id: crypto.randomUUID(), name: trimmed, done: false };
  return updateMemo(memo, { items: [...memo.items, item] }, now);
}

export function toggleItem(memo, itemId, now) {
  const items = memo.items.map(i => (i.id === itemId ? { ...i, done: !i.done } : i));
  return updateMemo(memo, { items }, now);
}

export function removeItem(memo, itemId, now) {
  return updateMemo(memo, { items: memo.items.filter(i => i.id !== itemId) }, now);
}

export function clearDone(memo, now) {
  return updateMemo(memo, { items: memo.items.filter(i => !i.done) }, now);
}

// 記録だけを残す。同期を足したとき、消したメモが別の端末から復活するのを防ぐため。
export function deleteMemo(memo, now = Date.now()) {
  return updateMemo(memo, { title: '', body: '', items: [], pinned: false, deletedAt: now }, now);
}

export function isEmpty(memo) {
  return !memo.title.trim() && !memo.body.trim() && memo.items.length === 0;
}

export function displayTitle(memo) {
  const firstLine = memo.body.split('\n').map(line => line.trim()).find(Boolean);
  return memo.title.trim() || firstLine || '無題';
}

export function remainingCount(memo) {
  return memo.items.filter(i => !i.done).length;
}

const normalize = text => text.normalize('NFKC').toLowerCase();

export function listMemos(memos, { filter = 'all', query = '' } = {}) {
  const needle = normalize(query.trim());
  return memos
    .filter(m => m.deletedAt === null)
    .filter(m => filter === 'all' || m.type === filter)
    .filter(m => [m.title, m.body, ...m.items.map(i => i.name)]
      .some(text => normalize(text).includes(needle)))
    .sort((a, b) => b.pinned - a.pinned || b.updatedAt - a.updatedAt);
}
