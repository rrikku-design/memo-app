// 変更を少し待ってからまとめて保存する。失敗した内容は次の保存まで持ち続ける。

export function createSaver(putMany, { delay = 300, onError = () => {}, onSaved = () => {} } = {}) {
  let pending = new Map();
  let timer = null;
  let queue = Promise.resolve();

  async function write() {
    if (pending.size === 0) return;
    const batch = pending;
    pending = new Map();
    try {
      await putMany([...batch.values()]);
    } catch (error) {
      // 保存中に入った新しい内容を優先する。
      pending = new Map([...batch, ...pending]);
      onError(error);
      return;
    }
    onSaved();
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

  return { schedule, flush };
}
