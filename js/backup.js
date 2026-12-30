// 全メモの書き出しと、書き出したファイルの検証、統合。

const APP = 'memo-app';
const VERSION = 1;

export function exportBackup(memos, now = Date.now()) {
  const live = memos.filter(m => m.deletedAt === null);
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: now, memos: live }, null, 2);
}

export function parseBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== APP || data.version !== VERSION || !Array.isArray(data.memos)
    || !data.memos.every(m => isMemo(m))) {
    throw new Error('メモアプリのバックアップではありません');
  }
  return data.memos;
}

// 保存が必要なメモだけを返す。
export function mergeBackup(current, incoming, now = Date.now()) {
  const byId = new Map(current.map(m => [m.id, m]));
  const changed = [];
  for (const memo of incoming) {
    const mine = byId.get(memo.id);
    if (!mine || (mine.deletedAt === null && memo.updatedAt > mine.updatedAt)) {
      changed.push(memo);
    } else if (mine.deletedAt !== null) {
      // 誤って消したメモを戻せるようにする。削除より新しい変更として扱う。
      changed.push({ ...memo, updatedAt: now });
    }
  }
  return changed;
}

const isId = value => typeof value === 'string' && value !== '';

export function isMemo(m, { allowDeleted = false } = {}) {
  return m !== null && typeof m === 'object'
    && isId(m.id)
    && (m.type === 'shopping' || m.type === 'note')
    && typeof m.title === 'string'
    && typeof m.body === 'string'
    && Array.isArray(m.items) && m.items.every(isItem)
    && typeof m.pinned === 'boolean'
    && Number.isFinite(m.createdAt)
    && Number.isFinite(m.updatedAt)
    && (m.deletedAt === null || (allowDeleted && Number.isFinite(m.deletedAt)));
}

function isItem(i) {
  return i !== null && typeof i === 'object'
    && isId(i.id) && typeof i.name === 'string' && typeof i.done === 'boolean';
}
