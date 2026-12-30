// 画面が閉じる瞬間、ブラウザはIndexedDBへの書き込みを取り消すことがある。
// その場で書けるlocalStorageに未保存のメモを控え、次に開いたときに取り込む。

const KEY = 'memo-app-unsaved';

export function keepUnsaved(storage, memos) {
  try {
    if (memos.length === 0) storage.removeItem(KEY);
    else storage.setItem(KEY, JSON.stringify(memos));
  } catch {
    // 控えを取れなくても、通常の保存は続ける。
  }
}

export function readUnsaved(storage, saved) {
  try {
    const byId = new Map(saved.map(m => [m.id, m]));
    return (JSON.parse(storage.getItem(KEY)) ?? [])
      .filter(m => !byId.has(m.id) || m.updatedAt > byId.get(m.id).updatedAt);
  } catch {
    return [];
  }
}
