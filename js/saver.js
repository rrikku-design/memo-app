// 変更を少し待ってからまとめて保存する。失敗した内容は次の保存まで持ち続ける。

export function createSaver(putMany, { delay = 300, onError = () => {}, onSaved = () => {} } = {}) {
  let pending = new Map();
  let writing = new Map();
  let timer = null;
  let queue = Promise.resolve();

  async function write() {
    if (pending.size === 0) return true;
    writing = pending;
    pending = new Map();
    const batch = [...writing.values()];
    try {
      await putMany(batch);
      writing = new Map();
    } catch (error) {
      // 保存中に入った新しい内容を優先する。
      pending = new Map([...writing, ...pending]);
      writing = new Map();
      onError(error);
      return false;
    }
    onSaved(batch);
    return true;
  }

  function flush() {
    clearTimeout(timer);
    queue = queue.then(write);
    return queue;
  }

  function schedule(memo) {
    pending.set(memo.id, memo);
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  const unsaved = () => [...new Map([...writing, ...pending]).values()];

  return { schedule, flush, unsaved };
}
