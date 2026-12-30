// 端末のメモとドライブのファイルを同じ内容にする。
import { mergeAll, undoRollback } from './merge.js';
import { encodeFile, decodeFile, SyncError } from './drive.js';

const ATTEMPTS = 3;
const MESSAGES = {
  damaged: 'ドライブのファイルを読み取れません。メモは変更していません',
  newer: 'アプリを新しくしてから同期してください',
};
const oneTabAtATime = work => navigator.locks.request('memo-app-sync', work);

export function createSync({ auth, drive, getLocal, applyLocal, baseStore, onStatus, lock = oneTabAtATime }) {
  let running = null;
  let again = false;

  function run() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await lock(attempt);
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }

  async function attempt() {
    if (!auth.token()) {
      onStatus({ state: 'reconnect' });
      return;
    }
    onStatus({ state: 'syncing' });
    try {
      let done = false;
      for (let i = 0; i < ATTEMPTS && !done; i += 1) done = await exchange();
      if (!done) throw new SyncError('server');
      onStatus({ state: 'synced', at: Date.now() });
    } catch (error) {
      onStatus(failure(error));
    }
  }

  function failure({ kind }) {
    if (kind === 'auth') {
      auth.forget();
      return { state: 'reconnect' };
    }
    if (kind === 'offline') return { state: 'offline' };
    return { state: 'error', message: MESSAGES[kind] ?? '同期できませんでした。後でもう一度試します' };
  }

  // 途中で別の端末が書き込んでいたら false を返し、最初からやり直す。
  async function exchange() {
    const [file, ...extras] = await drive.list();
    const text = file && await drive.read(file.id);
    let remote = file ? decodeFile(text) : [];
    const base = await baseStore.getAll();
    if (extras.length > 0) remote = undoRollback(base, remote);
    for (const { id } of extras) {
      remote = mergeAll(base, remote, undoRollback(base, decodeFile(await drive.read(id)))).memos;
    }

    // ここは await を挟まない。間に書かれた内容を、古い結果で上書きしないため。
    const { memos, toLocal, toRemote } = mergeAll(base, getLocal(), remote);
    await applyLocal(toLocal);

    if (!file) {
      await drive.create(encodeFile(memos));
    } else if (toRemote || extras.length > 0) {
      if (await drive.read(file.id) !== text) return false;
      await drive.update(file.id, encodeFile(memos));
    }
    for (const { id } of extras) await drive.trash(id);
    await baseStore.putMany(memos);
    return true;
  }

  return { run };
}
