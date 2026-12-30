// 画面の表示と操作。
import {
  createMemo, updateMemo, addItem, toggleItem, removeItem, clearDone,
  deleteMemo, isEmpty, displayTitle, remainingCount, listMemos,
} from './memo.js';
import { openStore } from './store.js';
import { exportBackup, parseBackup, mergeBackup } from './backup.js';
import { createSaver } from './saver.js';
import { keepUnsaved, readUnsaved, dropSaved, keepDraft, readDraft } from './rescue.js';

const $ = selector => document.querySelector(selector);
const main = $('#main');
const banner = $('#banner');
const toast = $('#toast');
const newDialog = $('#new-dialog');
const menuDialog = $('#menu-dialog');
const importFile = $('#import-file');

const memos = new Map();
const unsaved = new Set(); // まだ何も書かれていない新規メモのid
const view = { filter: 'all', query: '' };
let openId = null;
let openedFromList = false;
const channel = new BroadcastChannel('memo-app');
let store;
let saver;

// 文字は必ずテキストとして入れる。
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('aria-') || key.startsWith('data-')) node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children);
  return node;
}

// ---- データ ----

function save(memo) {
  memos.set(memo.id, memo);
  unsaved.delete(memo.id);
  saver.schedule(memo);
}

const change = (id, fn) => save(fn(memos.get(id)));

const draftOf = id => {
  const draft = readDraft(localStorage);
  return draft?.id === id ? draft.text : '';
};

// 「追加」を押し忘れた品名を、品目として残す。
function commitDraft(id) {
  const text = draftOf(id);
  if (!text) return;
  keepDraft(localStorage, id, '');
  if (memos.get(id)?.deletedAt === null) change(id, m => addItem(m, text));
}

// 別のタブなど、この画面の外で保存されたメモを取り込む。
function receive(incoming) {
  const newer = incoming.filter(m => !memos.has(m.id) || m.updatedAt > memos.get(m.id).updatedAt);
  if (newer.length === 0) return;
  for (const memo of newer) memos.set(memo.id, memo);
  if (!openId) renderRows();
  else if (newer.some(m => m.id === openId)) refreshEditor(memos.get(openId));
}

async function catchUp() {
  try {
    receive(await store.getAll());
  } catch {
    return; // 読めなければ今の内容のまま続け、次の保存で知らせる。
  }
  for (const memo of readUnsaved(localStorage, [...memos.values()])) {
    receive([memo]);
    saver.schedule(memo);
  }
}

function leave(id) {
  commitDraft(id);
  const memo = memos.get(id);
  if (memo && memo.deletedAt === null && isEmpty(memo)) {
    if (unsaved.delete(id)) memos.delete(id);
    else save(deleteMemo(memo));
  }
  saver.flush();
}

// ---- お知らせ ----

let toastTimer;

function hideToast() {
  clearTimeout(toastTimer);
  toast.hidden = true;
}

function showToast(message, { actionLabel, onAction, duration = 5000 } = {}) {
  clearTimeout(toastTimer);
  toast.replaceChildren(el('span', { textContent: message }));
  if (actionLabel) {
    toast.append(el('button', { textContent: actionLabel, onclick: () => { hideToast(); onAction(); } }));
  }
  toast.hidden = false;
  toastTimer = setTimeout(hideToast, duration);
}

function showBanner(message) {
  banner.textContent = message;
  banner.hidden = false;
}

function openDialog(dialog) {
  dialog.returnValue = '';
  dialog.showModal();
}

// ---- 一覧 ----

function renderList() {
  const filters = [['all', 'すべて'], ['shopping', '買い物'], ['note', 'メモ']];
  main.replaceChildren(
    el('div', { className: 'bar' },
      el('input', {
        id: 'search', type: 'search', placeholder: '検索', value: view.query, 'aria-label': '検索',
        oninput: e => { view.query = e.target.value; renderRows(); },
      }),
      el('button', { id: 'new', className: 'primary', textContent: '+ 新規', onclick: () => openDialog(newDialog) }),
      el('button', { id: 'menu', textContent: '⋯', 'aria-label': 'メニュー', onclick: () => openDialog(menuDialog) })),
    el('div', { className: 'bar' }, ...filters.map(([key, label]) => el('button', {
      textContent: label, 'data-filter': key, 'aria-pressed': view.filter === key,
      onclick: () => {
        view.filter = key;
        for (const b of main.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', b.dataset.filter === key);
        renderRows();
      },
    }))),
    el('ul', { id: 'list' }));
  renderRows();
}

function renderRows() {
  const all = [...memos.values()];
  const rows = listMemos(all, view);
  if (rows.length === 0) {
    const none = listMemos(all).length === 0;
    $('#list').replaceChildren(el('li', { className: 'empty', textContent: none ? 'メモはまだありません' : '見つかりませんでした' }));
    return;
  }
  $('#list').replaceChildren(...rows.map(memo => {
    const row = el('a', { className: 'row', href: `#/memo/${memo.id}` });
    if (memo.pinned) row.append(el('span', { textContent: '📌' }));
    if (memo.type === 'shopping') row.append(el('span', { textContent: '🛒' }));
    row.append(el('span', { className: 'name', textContent: displayTitle(memo) }));
    if (memo.type === 'shopping') {
      row.append(el('span', { className: 'count', textContent: `(残り${remainingCount(memo)}件)` }));
    }
    return el('li', {}, row);
  }));
}

newDialog.addEventListener('close', () => {
  if (!newDialog.returnValue) return;
  const memo = createMemo(newDialog.returnValue);
  memos.set(memo.id, memo);
  unsaved.add(memo.id);
  location.hash = `#/memo/${memo.id}`;
});

// ---- バックアップ ----

menuDialog.querySelector('#export').addEventListener('click', exportFile);
// ファイル選択は、タップした処理の中で開かないとブラウザに止められる。
menuDialog.querySelector('#import').addEventListener('click', () => importFile.click());

async function exportFile() {
  await saver.flush();
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const url = URL.createObjectURL(new Blob([exportBackup([...memos.values()])], { type: 'application/json' }));
  el('a', { href: url, download: `memo-backup-${day}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

importFile.addEventListener('change', async () => {
  const [file] = importFile.files;
  if (!file) return;
  try {
    const incoming = parseBackup(await file.text());
    await saver.flush();
    const changed = mergeBackup([...memos.values()], incoming);
    await store.putMany(changed);
    channel.postMessage(changed);
    for (const memo of changed) memos.set(memo.id, memo);
    render();
    showToast(`${changed.length}件を取り込みました`);
  } catch {
    showToast('読み込めませんでした。メモは変更していません');
  }
  importFile.value = '';
});

// ---- 編集 ----

function goBack() {
  if (openedFromList) history.back();
  else location.replace('#/');
}

function renderEditor(memo) {
  const { id } = memo;
  const pin = el('button', {
    id: 'pin', textContent: '📌', 'aria-label': 'ピン留め', 'aria-pressed': memo.pinned,
    onclick: () => {
      change(id, m => updateMemo(m, { pinned: !m.pinned }));
      pin.setAttribute('aria-pressed', memos.get(id).pinned);
    },
  });
  main.replaceChildren(
    el('div', { className: 'bar' },
      el('button', { className: 'back quiet', textContent: '‹ 戻る', onclick: goBack }),
      el('span', { className: 'space' }),
      pin,
      el('button', { id: 'delete', className: 'danger', textContent: '削除', onclick: () => removeMemo(id) })),
    el('input', {
      id: 'title', type: 'text', placeholder: 'タイトル', value: memo.title, 'aria-label': 'タイトル',
      oninput: e => change(id, m => updateMemo(m, { title: e.target.value })),
    }));
  if (memo.type === 'note') renderBody(memo);
  else renderShopping(memo);
}

// 書きかけの入力欄を作り直さずに、内容だけを更新する。
function refreshEditor(memo) {
  if (memo.deletedAt !== null) {
    render();
    return;
  }
  $('#title').value = memo.title;
  $('#pin').setAttribute('aria-pressed', memo.pinned);
  if (memo.type === 'note') $('#body').value = memo.body;
  else renderItems(memo.id);
}

function renderBody({ id, body }) {
  main.append(el('textarea', {
    id: 'body', placeholder: '本文', value: body, 'aria-label': '本文',
    oninput: e => change(id, m => updateMemo(m, { body: e.target.value })),
  }));
}

function renderShopping({ id }) {
  const input = el('input', {
    id: 'item-name', type: 'text', placeholder: '品名を追加', enterKeyHint: 'done', autocomplete: 'off', 'aria-label': '品名を追加',
    value: draftOf(id),
    oninput: () => {
      keepDraft(localStorage, id, input.value);
      if (unsaved.has(id) && input.value.trim()) save(memos.get(id));
    },
    onkeydown: e => {
      // 変換を確定するEnterは無視する。Safariは変換中の印を付けず、keyCode 229で知らせる。
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) add();
    },
  });
  const add = () => {
    if (input.value.trim()) change(id, m => addItem(m, input.value));
    input.value = '';
    keepDraft(localStorage, id, '');
    input.focus();
    renderItems(id);
  };
  main.append(
    el('ul', { id: 'items' }),
    el('div', { className: 'bar' }, input,
      el('button', { id: 'add-item', className: 'primary', textContent: '追加', onclick: add })),
    el('button', { id: 'clear-done', textContent: '買ったものを片付ける', onclick: () => tidy(id) }));
  renderItems(id);
}

function renderItems(id) {
  const { items } = memos.get(id);
  $('#items').replaceChildren(...items.map(item => el('li', { className: 'item' },
    el('label', {},
      el('input', {
        type: 'checkbox', checked: item.done,
        onchange: () => { change(id, m => toggleItem(m, item.id)); updateClearButton(id); },
      }),
      el('span', { className: 'item-name', textContent: item.name })),
    el('button', {
      className: 'remove quiet', textContent: '×', 'aria-label': `${item.name}を削除`,
      onclick: () => { change(id, m => removeItem(m, item.id)); renderItems(id); },
    }))));
  updateClearButton(id);
}

function updateClearButton(id) {
  $('#clear-done').disabled = !memos.get(id).items.some(i => i.done);
}

function tidy(id) {
  const before = memos.get(id);
  change(id, m => clearDone(m));
  renderItems(id);
  showToast('片付けました', {
    actionLabel: '元に戻す',
    onAction: () => {
      // 片付けた後の変更は残し、片付けた品目だけを元の位置に戻す。
      const now = memos.get(id);
      const base = now.deletedAt === null ? now : before;
      const later = new Map(base.items.map(i => [i.id, i]));
      const old = before.items.filter(i => i.done || later.has(i.id)).map(i => later.get(i.id) ?? i);
      const added = base.items.filter(i => !before.items.some(b => b.id === i.id));
      save(updateMemo(base, { items: [...old, ...added] }));
      render();
    },
  });
}

function removeMemo(id) {
  commitDraft(id);
  const before = memos.get(id);
  if (unsaved.has(id)) {
    goBack();
    return;
  }
  save(deleteMemo(before));
  goBack();
  showToast('削除しました', {
    actionLabel: '元に戻す',
    onAction: () => { save(updateMemo(before, {})); render(); },
  });
}

// ---- 画面の切り替え ----

function render() {
  const id = location.hash.match(/^#\/memo\/(.+)$/)?.[1] ?? null;
  const previous = openId;
  if (previous && previous !== id) leave(previous);
  const memo = memos.get(id);
  if (id && (!memo || memo.deletedAt !== null)) {
    location.replace('#/');
    return;
  }
  openId = id;
  if (!memo) {
    renderList();
    return;
  }
  renderEditor(memo);
  if (previous !== id && unsaved.has(id)) $(memo.type === 'note' ? '#title' : '#item-name').focus();
}

window.addEventListener('hashchange', event => {
  openedFromList = !/#\/memo\//.test(event.oldURL);
  render();
  scrollTo(0, 0);
});
function saveBeforeHide() {
  if (!saver) return;
  keepUnsaved(localStorage, saver.unsaved());
  saver.flush();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveBeforeHide();
  else if (saver) catchUp();
});
window.addEventListener('pagehide', saveBeforeHide);

async function start() {
  try {
    store = await openStore();
    for (const memo of await store.getAll()) memos.set(memo.id, memo);
  } catch (error) {
    showBanner(`メモの保存場所を開けませんでした（${error?.message ?? error}）。プライベートブラウズを使っている場合は、通常の画面で開いてください`);
    return;
  }
  saver = createSaver(store.putMany, {
    onError: error => showBanner(error?.name === 'QuotaExceededError'
      ? '保存できませんでした。空き容量を確認してください'
      : '保存できませんでした。アプリを開き直してください'),
    onSaved: saved => {
      banner.hidden = true;
      dropSaved(localStorage, saved);
      channel.postMessage(saved);
    },
  });
  dropSaved(localStorage, [...memos.values()]);
  for (const memo of readUnsaved(localStorage, [...memos.values()])) save(memo);
  // 書きかけの品名は、同じメモを開いていれば入力欄に戻し、それ以外は品目にする。
  const draft = readDraft(localStorage);
  if (draft && !location.hash.endsWith(draft.id)) commitDraft(draft.id);
  channel.onmessage = event => receive(event.data);
  render();
}

start();

// どちらも使えなくても、アプリは動く。
navigator.serviceWorker?.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
