// 端末、ドライブ、前回同期した内容（base）の3つを比べ、両方の変更を合わせる。
import { displayTitle } from './memo.js';

const content = m => JSON.stringify([
  m.type, m.title, m.body, m.items.map(i => [i.id, i.name, i.done]), m.pinned, m.deletedAt !== null,
]);

export const sameContent = (a, b) => content(a) === content(b);

export function mergeAll(base, local, remote, now = Date.now()) {
  const index = memos => new Map(memos.map(m => [m.id, m]));
  const [bases, locals, remotes] = [base, local, remote].map(index);
  const memos = [];
  for (const id of new Set([...locals.keys(), ...remotes.keys()])) {
    const [memo, ...copies] = mergeOne(bases.get(id), locals.get(id), remotes.get(id), now);
    // 前に作った別メモ（消したものも含む）は、作り直さない。
    memos.push(memo, ...copies.filter(c => !locals.has(c.id) && !remotes.has(c.id)));
  }
  const differsFrom = side => m => !side.has(m.id) || !sameContent(m, side.get(m.id));
  return {
    memos,
    toLocal: memos.filter(differsFrom(locals)),
    toRemote: memos.some(differsFrom(remotes)),
  };
}

function mergeOne(base, local, remote, now) {
  if (!local) return [remote];
  if (!remote) return [local];
  // 書き込みの重なりで古い内容に戻されたものは、変更とみなさない。
  const theirs = base && remote.updatedAt < base.updatedAt ? base : remote;
  const [result, ...copies] = combine(base, local, theirs, now);
  if (sameContent(result, local)) return [local, ...copies];
  return [{ ...result, updatedAt: Math.max(result.updatedAt, local.updatedAt + 1) }, ...copies];
}

function combine(base, local, remote, now) {
  if (sameContent(local, remote)) return [local];
  if (base && sameContent(base, local)) return [remote];
  if (base && sameContent(base, remote)) return [local];

  const [newer, older] = local.updatedAt >= remote.updatedAt ? [local, remote] : [remote, local];
  if (local.deletedAt !== null || remote.deletedAt !== null) {
    if (!base) return [newer];
    return [local.deletedAt === null ? local : remote]; // 消えるより、変更を残す方が安全
  }

  // 片方だけが変えた項目はその値、両方が変えた項目は新しい方の値。
  const pick = key => (base && newer[key] === base[key] ? older[key] : newer[key]);
  const merged = {
    ...newer,
    title: pick('title'),
    body: pick('body'),
    pinned: pick('pinned'),
    items: mergeItems(base?.items ?? [], newer.items, older.items),
    updatedAt: Math.max(now, local.updatedAt + 1, remote.updatedAt + 1),
  };
  const lost = older.body !== base?.body && !merged.body.includes(older.body);
  if (!lost) return [merged];
  return [merged, {
    ...older,
    // 両方の端末が同時に合わせても1つに収まるよう、IDは内容から決める。
    id: `${older.id}-${older.updatedAt}`,
    title: `${displayTitle(older)}（別の端末の内容）`,
  }];
}

function mergeItems(base, newer, older) {
  const find = (items, id) => items.find(i => i.id === id);
  const merged = [];
  for (const item of newer) {
    const other = find(older, item.id);
    const before = find(base, item.id);
    if (!other && before) continue; // もう一方で消された
    const onlyOtherChanged = other && before && item.done === before.done;
    merged.push(onlyOtherChanged ? other : item);
  }
  const added = older.filter(i => !find(newer, i.id) && !find(base, i.id));
  return [...merged, ...added];
}
