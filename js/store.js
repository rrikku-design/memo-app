// メモを端末内のIndexedDBに保存する。

const STORE = 'memos';

export function openStore(name = 'memo-app') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(wrap(request.result));
  });
}

function wrap(db) {
  return {
    getAll() {
      return new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    },
    putMany(memos) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('保存を取り消しました'));
        try {
          for (const memo of memos) tx.objectStore(STORE).put(memo);
        } catch (error) {
          reject(error);
          tx.abort();
        }
      });
    },
  };
}
