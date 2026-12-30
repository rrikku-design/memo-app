// メモを端末内のIndexedDBに保存する。

const STORE = 'memos';

export async function openStore(name = 'memo-app') {
  let db = await connect(name);

  // スマホでは、裏に回っている間に接続が切れることがある。一度だけつなぎ直す。
  async function run(work) {
    db ??= await connect(name);
    try {
      return await work(db);
    } catch (error) {
      if (error?.name !== 'InvalidStateError' && error?.name !== 'UnknownError') throw error;
      db.close();
      db = null;
      db = await connect(name);
      return work(db);
    }
  }

  return {
    getAll: () => run(getAll),
    putMany: memos => run(connection => putMany(connection, memos)),
  };
}

function connect(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function getAll(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE).objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function putMany(db, memos) {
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
}
