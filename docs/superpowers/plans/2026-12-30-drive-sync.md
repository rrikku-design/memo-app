# Googleドライブ同期（第2段階）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PCとAndroidで同じメモを、本人のGoogleドライブ上の1ファイルを介して同期する。

**Architecture:** 端末のメモ、ドライブのメモ、前回同期した内容（base）の3つを比べて合わせる純粋な関数を中心に置く。ログイン、ドライブとの通信、同期の進行を別ファイルに分け、`app.js` は結果の反映と表示だけを受け持つ。

**Tech Stack:** 第1段階と同じ。加えて Google Identity Services（token model、ポップアップ）、Drive API v3

**Spec:** `docs/superpowers/specs/2026-12-30-drive-sync-design.md`

## Global Constraints

- 外部から読み込むのは `https://accounts.google.com/gsi/client` だけ。同期を使うときに限り読み込む。
- 許可の範囲は `https://www.googleapis.com/auth/drive.file` のみ。
- Client ID: `371138850355-bqkbed0uvobf96q8j1mknb6esmr35cne.apps.googleusercontent.com`。シークレットは使わず、リポジトリにも置かない。
- ファイル名は `memo-app-data.json`。
- 同期が失敗しても、メモの読み書きを止めない。
- 相対パス、日本語の文言、`innerHTML` を使わない点は第1段階と同じ。

## Review Focus

1. 入力中に同期が走っても、カーソル位置、変換中の文字、書きかけの品名が失われない（Task 4）。
2. 通信中に書いた内容が、同期の結果で上書きされない（Task 3）。
3. ドライブのファイルを消した、壊した、2つに増えた場合も、メモが消えない（Task 2、3）。
4. 端末の時計がずれていても、片方だけの変更は正しく伝わる（Task 1）。
5. 同期中に許可が切れたら「再接続」になり、つなぎ直すと残りが同期される（Task 3、4）。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `js/merge.js`（新規） | 3つの内容を比べて合わせる |
| `js/drive.js`（新規） | 同期ファイルの形式と、Drive APIとの通信 |
| `js/auth.js`（新規） | ログインと許可の保管 |
| `js/sync.js`（新規） | 同期の順番、再試行、状態 |
| `js/memo.js`、`js/backup.js` | 更新日時の保証、検証関数の共用 |
| `js/app.js`、`index.html`、`css/style.css` | メニューと状態の表示、結果の反映 |
| `sw.js`、`tools/stamp.mjs`（新規） | 更新の配り忘れ防止 |
| `trial/` | 削除 |

---

### Task 1: 変更を合わせる処理

**Files:** Create `js/merge.js`、`tests/merge.test.js`。Modify `js/memo.js`、`tests/memo.test.js`

**Interfaces — Produces:**

```js
updateMemo(memo, changes, now) // updatedAt = Math.max(now, memo.updatedAt + 1) に変更
sameContent(a, b) // → boolean（type, title, body, items, pinned, 削除済みかどうかを比べる。日時は見ない）
mergeAll(base, local, remote, now = Date.now()) // 引数はすべてMemo[]
// → { memos: Memo[]（合わせた全体）, toLocal: Memo[]（端末に保存が必要）, toRemote: boolean（書き込みが必要） }
```

合わせ方:

- 片方にしかないメモは残す。
- `remote.updatedAt < base.updatedAt` なら、書き込みの重なりで古い内容に戻されたとみなし、remoteをbaseと同じ（変更なし）として扱う。
- baseと比べて片方だけが変わっていれば、変わった方を採る。
- 両方が変わったら、項目ごとに合わせる。片方だけが変えた項目はその値、両方が変えた項目は `updatedAt` が新しい方の値。
- 品目: 並びは新しい方を基準にし、もう一方だけにある追加分を末尾に足す。baseにあって片方で消えた品目は消す。
- 本文を両方が変え、新しい方が古い方を含まなければ、古い方を別メモにする。IDは `${id}-${古い方のupdatedAt}`、タイトルは `${displayTitle(古い方)}（別の端末の内容）`。
- 片方が削除、もう片方が変更なら、変更した方を残す。baseがなければ新しい方を採る。
- 結果が端末側と違うのに `updatedAt` が端末側以下なら、端末側 + 1にする。両方と違う内容なら `Math.max(now, local + 1, remote + 1)`。

- [ ] **Step 1: 失敗するテストを書く。** `memo.test.js` に「時計が戻っても更新日時は進む」（`updateMemo(createMemo('note', 10), {}, 5).updatedAt === 11`）を足す。`merge.test.js` に次を書く。

```js
const list = (...names) => names.reduce((m, n, i) => addItem(m, n, i + 2), createMemo('shopping', 1));
const names = m => m.items.map(i => i.name);

test('PCで品目を足し、スマホで消し込んでも、両方が残る', () => {
  const base = list('牛乳', '食パン');
  const pc = addItem(base, '卵', 100);
  const phone = toggleItem(base, base.items[0].id, 200);
  const { memos: [m], toLocal, toRemote } = mergeAll([base], [phone], [pc], 300);
  assert.deepEqual(m.items.map(i => [i.name, i.done]), [['牛乳', true], ['食パン', false], ['卵', false]]);
  assert.deepEqual([toLocal.length, toRemote], [1, true]);
});
test('片方で消した品目は消え、もう片方の追加は残る', () => {
  const base = list('牛乳', '卵');
  const { memos: [m] } = mergeAll([base], [removeItem(base, base.items[0].id, 50)], [addItem(base, '酢', 60)], 70);
  assert.deepEqual(names(m), ['卵', '酢']);
});
test('時計が遅れた端末の変更も伝わる', () => {
  const base = updateMemo(createMemo('note', 1000), { body: 'a' }, 1000);
  const remote = updateMemo(base, { body: 'b' }, 5);
  const { memos: [m], toRemote } = mergeAll([base], [base], [remote], 2000);
  assert.deepEqual([m.body, toRemote], ['b', false]);
});
test('古い内容に戻されたファイルには、端末の内容を書き直す', () => {
  const old = list('牛乳');
  const base = addItem(old, '卵', 100);
  const { memos: [m], toLocal, toRemote } = mergeAll([base], [base], [old], 200);
  assert.deepEqual([names(m), toLocal, toRemote], [['牛乳', '卵'], [], true]);
});
test('本文を両方で変えたら新しい方を残し、古い方は別メモにする', () => {
  const base = updateMemo(createMemo('note', 1), { title: '題', body: 'a' }, 2);
  const { memos } = mergeAll([base], [updateMemo(base, { body: '端末' }, 10)], [updateMemo(base, { body: '別' }, 20)], 30);
  assert.deepEqual(memos.map(m => [m.id, m.title, m.body]),
    [[base.id, '題', '別'], [`${base.id}-10`, '題（別の端末の内容）', '端末']]);
});
test('削除と変更が重なれば変更を残し、変更がなければ削除する', () => {
  const base = list('牛乳');
  const gone = deleteMemo(base, 100);
  const changed = addItem(base, '卵', 50);
  assert.deepEqual(names(mergeAll([base], [gone], [changed], 200).memos[0]), ['牛乳', '卵']);
  assert.notEqual(mergeAll([base], [base], [gone], 200).memos[0].deletedAt, null);
});
test('同じ内容なら何も書かず、合わせた結果をもう一度合わせても変わらない', () => {
  const base = list('牛乳');
  const same = mergeAll([], [base], [base], 9);
  assert.deepEqual([same.toLocal, same.toRemote], [[], false]);
  const first = mergeAll([base], [addItem(base, '卵', 50)], [addItem(base, '酢', 60)], 70).memos;
  const again = mergeAll(first, first, first, 80);
  assert.deepEqual([again.memos, again.toLocal, again.toRemote], [first, [], false]);
});
```

初回接続（baseなし）で両端末のメモがすべて残ること、タイトルとピン留めを別々の端末で変えると両方残ることも、同じ形で確かめる。

- [ ] **Step 2:** `npm test` が、`merge.js` がないため失敗することを確かめる。
- [ ] **Step 3:** 実装する。
- [ ] **Step 4:** `npm test` がすべて成功することを確かめる。
- [ ] **Step 5:** コミットする: `feat: add three-way memo merge`

### Task 2: ファイルの形式とドライブとの通信

**Files:** Create `js/drive.js`、`tests/drive.test.js`。Modify `js/backup.js`（`isMemo(m, { allowDeleted = false } = {})` を公開）

**Interfaces — Produces:**

```js
encodeFile(memos) // → string: { app: 'memo-app-sync', version: 1, memos }（削除の記録を含む）
decodeFile(text) // → Memo[]。不正なら SyncError('damaged')、versionが2以上なら SyncError('newer')
class SyncError extends Error { kind } // 'auth' | 'offline' | 'damaged' | 'newer' | 'server'
createDrive({ getToken, fetch = globalThis.fetch.bind(globalThis) })
// → { list(): Promise<{id, version}[]>（作成が古い順）, read(id): Promise<string>, version(id): Promise<string>,
//     create(text): Promise<void>, update(id, text): Promise<void>, trash(id): Promise<void> }
```

- 検索条件は `name = 'memo-app-data.json' and trashed = false`、`orderBy=createdTime`。通信は `trial/trial.js` で動いた形に合わせる。
- 401は `auth`、`fetch` の失敗は `offline`、その他の失敗は `server`。
- `trash` は完全に消さず、ゴミ箱に移す（`trashed: true`）。

- [ ] **Step 1: 失敗するテストを書く。** 形式は、往復で同じ内容に戻ること、壊れたJSON、別アプリのファイル、不正なメモ1件で `damaged`、`version: 2` で `newer` になることを確かめる。通信は、偽の `fetch` に渡ったURL、メソッド、`Authorization: Bearer` と、401、500、例外それぞれの `kind` を確かめる。
- [ ] **Step 2:** `npm test` が失敗することを確かめる。
- [ ] **Step 3:** 実装する。
- [ ] **Step 4:** `npm test` がすべて成功することを確かめる。
- [ ] **Step 5:** コミットする: `feat: add Drive file access`

### Task 3: ログインと同期の進行

**Files:** Create `js/auth.js`、`js/sync.js`、`tests/auth.test.js`、`tests/sync.test.js`

**Interfaces — Consumes:** Task 1の `mergeAll`、Task 2の `createDrive`、`encodeFile`、`decodeFile`、`SyncError`
**Produces:**

```js
createAuth({ storage, loadGoogle, now = Date.now })
// → { token(): string|null（期限の60秒前から null）, connect(): Promise<void>, forget(): void, preload(): void }
// connectの失敗は Error。messageは画面に出せる日本語
createSync({ auth, drive, getLocal, applyLocal, baseStore, onStatus, lock })
// getLocal(): Memo[]（同期的）、applyLocal(memos): Promise<void>（メモリへの反映は同期的に行う）
// baseStore: openStore('memo-app-sync') の戻り値
// → { run(): Promise<void> }
// onStatus({ state: 'syncing'|'synced'|'offline'|'reconnect'|'error', at?, message? })
```

`run` の順番:

1. 許可がなければ `reconnect` を知らせて終える。実行中に呼ばれたら、終わった後にもう一度だけ走る。
2. `list` し、あれば全ファイルを `read` して `decodeFile` する。複数あれば、最も古いものを残し、中身を `mergeAll` で合わせる。
3. baseを読み終えてから、`getLocal`、`mergeAll`、`applyLocal` を間に `await` を挟まず続けて呼ぶ。
4. `toRemote` か複数ファイルなら、`version` が読んだときと同じか確かめる。違えば2からやり直す（3回まで）。同じなら `update`、ファイルがなければ `create`。余分なファイルは、書き込みが成功した後に `trash` する。
5. 成功してから、合わせた全体をbaseに保存し、`synced` を知らせる。

失敗時: `auth` は `forget` して `reconnect`、`offline` は `offline`、`damaged` は「ドライブのファイルを読み取れません。メモは変更していません」、`newer` は「アプリを新しくしてから同期してください」、`server` は「同期できませんでした。後でもう一度試します」。

- [ ] **Step 1: 失敗するテストを書く。** 偽のドライブ（メモリ上のファイル）を2つの端末で共有し、次を確かめる。
  - 初回にファイルができ、2台目に全メモが届く。
  - 品目の追加と消し込みが両方に反映され、変更がなければ書き込みが起きない。
  - `read` の途中で端末のメモが変わっても、その変更が残り、ファイルにも入る。
  - 書き込み直前に別の端末が更新したら読み直し、両方の変更が残る。
  - ファイルを消すと作り直される。2つあれば合わせて1つになり、余りはゴミ箱に入る。
  - 壊れたファイルでは、端末のメモ、ファイル、baseのどれも変わらない。
  - 書き込みが失敗したらbaseは変わらず、次の `run` で同期される。
  - 途中の401で `reconnect` になり、許可が戻ると続きが同期される。
  - `auth.token()` は期限の60秒前から `null`。許可のチェックが外れていたら `connect` は「ドライブの許可にチェックを入れてください」で失敗する。
- [ ] **Step 2:** `npm test` が失敗することを確かめる。
- [ ] **Step 3:** 実装する。複数タブの同時実行は `navigator.locks`（名前 `memo-app-sync`）で防ぐ。
- [ ] **Step 4:** `npm test` がすべて成功することを確かめる。
- [ ] **Step 5:** コミットする: `feat: add sign-in and sync engine`

### Task 4: 画面への組み込み

**Files:** Modify `js/app.js`、`index.html`、`css/style.css`、`sw.js`、`tests/pwa.test.js`、`tests/browser/chrome.mjs`、`tests/browser/ui.mjs`、`package.json`。Create `tests/browser/google.mjs`、`tools/stamp.mjs`。Delete `trial/`

**Interfaces — Consumes:** Task 3の `createAuth`、`createSync`

- [ ] **Step 1: 失敗するテストを書く。** `google.mjs` は、CDPの `Fetch` で `accounts.google.com/gsi/client` と `www.googleapis.com` への通信を受け、偽のログインとメモリ上のドライブで応える。ポートの違う2つのサーバーを、PCとスマホに見立てる。
  - 「Googleドライブと同期」を押すと「同期済み」になり、もう1台でつなぐと同じメモが出る。
  - 書いた後、何も押さなくても数秒でドライブに入る。画面に戻ると、もう1台の変更が出る。
  - 本文の入力中に、タイトルだけが別の端末で変わって同期されても、本文、カーソル位置、フォーカスが変わらない。書きかけの品名も残る。
  - 401の後に「再接続」が出て、押すと同期が続く。オフラインでは「オフライン」と出て、メモは書ける。
  - 「同期をやめる」で状態表示が消え、メモとファイルは残る。
  - 同期を使っていなければ、Googleへの通信が一度も起きない。
- [ ] **Step 2:** `npm run test:ui` で新しいテストが失敗することを確かめる。
- [ ] **Step 3:** メニューに「Googleドライブと同期」（接続中は「今すぐ同期」と「同期をやめる」）を置き、一覧の上に状態を出す。`reconnect` では「再接続」ボタンにする。接続中かどうかは `localStorage` の `memo-app-sync-on` に持つ。
- [ ] **Step 4:** 起動時、画面に戻ったとき、`online`、保存の3秒後に `run` を呼ぶ。まだ何も書いていない新規メモは `getLocal` から除く。
- [ ] **Step 5:** 結果を反映する。`refreshEditor` は、値が変わった欄だけを書き換える。別のタブには既存の `channel` で伝える。
- [ ] **Step 6:** `trial/` とメニューの試作ボタンを消す。
- [ ] **Step 7:** `CACHE` を `memo-app-` と `FILES` の中身のSHA-256先頭8文字にする。`npm run stamp`（`tools/stamp.mjs`）で書き換え、`pwa.test.js` で一致を確かめる。
- [ ] **Step 8:** `npm test` と `npm run test:ui` がすべて成功することを確かめ、コミットする: `feat: sync memos through Google Drive`

## 完了後

1. 別のAIによる全体レビューと修正。
2. 公開し、公開先のファイルが手元と同じことを確かめる。
3. 本人がPCとAndroidで、設計書の「完成の目安」を確かめる。つなぐ前に、スマホでバックアップを書き出しておく。
