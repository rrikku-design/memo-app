// 実物のブラウザで画面を確かめる: npm run test:ui
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { serve } from '../../tools/serve.mjs';
import { launch } from './chrome.mjs';

let server, page, url;
const text = selector => page.run(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
const all = selector => page.run(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => e.innerText.trim())`);
const reload = async () => {
  await page.run('window.__old = true');
  await page.send('Page.reload');
  await page.until('!window.__old && !!document.querySelector("#main > *")');
};
const back = async () => { await page.click('.back'); await page.until('!!document.querySelector("#list")'); };
const newMemo = async type => { await page.click('#new'); await page.click(`#new-${type}`); await page.until('!!document.querySelector("#title")'); };
const addItem = async name => { await page.type('#item-name', name); await page.enter(); };

before(async () => {
  page = await launch();
});
after(() => page?.close());
beforeEach(async () => {
  await page.size(390, 844);
  // ポートを毎回変え、前のテストの保存内容が残らないようにする。
  server = await serve(0);
  url = `http://localhost:${server.address().port}/`;
  page.errors.length = 0;
  await page.send('Page.navigate', { url });
  await page.until('!!document.querySelector("#list")');
});
afterEach(() => {
  server.close();
  server.closeAllConnections();
  assert.deepEqual(page.errors, []);
});

test('最初は空の案内が出る', async () => {
  assert.match(await text('#list'), /メモはまだありません/);
});

test('文章メモを書いて戻ると一覧に出て、入力直後の再読み込みでも残る', async () => {
  await newMemo('note');
  await page.type('#title', 'Wi-Fiの設定');
  await page.type('#body', '合言葉は1234');
  await reload();
  assert.equal(await page.run('document.querySelector("#body").value'), '合言葉は1234');
  await back();
  assert.deepEqual(await all('.row'), ['Wi-Fiの設定']);
});

test('買い物メモの追加、消し込み、残り件数、片付け、元に戻す', async () => {
  await newMemo('shopping');
  await page.type('#title', 'スーパー');
  await addItem('牛乳');
  await addItem('卵');
  await page.type('#item-name', '食パン');
  await page.click('#add-item');
  assert.deepEqual(await all('.item-name'), ['牛乳', '卵', '食パン']);
  assert.equal(await page.run('document.activeElement.id'), 'item-name');
  await page.click('.item input');
  await page.click('#clear-done');
  assert.deepEqual(await all('.item-name'), ['卵', '食パン']);
  await page.click('#toast button');
  assert.deepEqual(await all('.item-name'), ['牛乳', '卵', '食パン']);
  await page.click('.item:last-child .remove');
  await back();
  assert.match((await all('.row'))[0], /スーパー\s*\(残り1件\)/);
});

test('片付けの後に足した品目は、元に戻しても消えない', async () => {
  await newMemo('shopping');
  await addItem('牛乳');
  await page.click('.item input');
  await page.click('#clear-done');
  await addItem('卵');
  await page.click('#toast button');
  assert.deepEqual(await all('.item-name'), ['牛乳', '卵']);
});

test('日本語変換を確定するEnterでは追加しない', async () => {
  await newMemo('shopping');
  await page.type('#item-name', 'ぎゅうにゅう');
  // Chromeは変換中の印、SafariはkeyCode 229で知らせる。
  await page.run(`for (const init of [{ isComposing: true }, { keyCode: 229 }])
    document.querySelector('#item-name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }))`);
  assert.deepEqual(await all('.item-name'), []);
  await page.enter();
  assert.deepEqual(await all('.item-name'), ['ぎゅうにゅう']);
});

test('タグのような文字もそのまま表示する', async () => {
  await newMemo('note');
  await page.type('#title', '<b>太字</b>');
  await back();
  assert.deepEqual(await all('.row'), ['<b>太字</b>']);
});

test('検索、切り替え、ピン留め', async () => {
  await newMemo('note');
  await page.type('#title', '引っ越し');
  await page.click('#pin');
  await back();
  await newMemo('shopping');
  await addItem('ミルク');
  await back();
  const rows = await all('.row');
  assert.match(rows[0], /📌.*引っ越し/s);
  await page.click('[data-filter=shopping]');
  assert.equal((await all('.row')).length, 1);
  await page.click('[data-filter=all]');
  await page.type('#search', 'ﾐﾙｸ');
  assert.match((await all('.row')).join(), /^🛒\s*無題/);
  await page.type('#search', 'zzz');
  assert.match(await text('#list'), /見つかりませんでした/);
});

test('削除して元に戻せる。戻さなければ再読み込み後も消えたまま', async () => {
  await newMemo('note');
  await page.type('#title', '消す');
  await page.click('#delete');
  await page.until('!!document.querySelector("#list")');
  assert.deepEqual(await all('.row'), []);
  await page.click('#toast button');
  assert.deepEqual(await all('.row'), ['消す']);
  await page.click('.row');
  await page.click('#delete');
  await page.until('!!document.querySelector("#list")');
  await reload();
  assert.deepEqual(await all('.row'), []);
});

test('空の新規メモと、空にしたメモは残らない', async () => {
  await newMemo('note');
  await back();
  assert.deepEqual(await all('.row'), []);
  await newMemo('note');
  await page.type('#title', 'a');
  await back();
  await page.click('.row');
  await page.until('!!document.querySelector("#title")');
  await page.run(`const t = document.querySelector('#title'); t.value = ''; t.dispatchEvent(new Event('input'))`);
  await back();
  assert.deepEqual(await all('.row'), []);
  await reload();
  assert.deepEqual(await all('.row'), []);
});

test('端末の「戻る」で一覧に戻る', async () => {
  await newMemo('note');
  await page.type('#title', 'a');
  await page.run('history.back()');
  await page.until('!!document.querySelector("#list")');
  assert.deepEqual(await all('.row'), ['a']);
});

test('保存に失敗したら知らせ続け、成功したら消す', async () => {
  await newMemo('note');
  await page.run(`window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }`);
  await page.type('#title', 'a');
  await page.until(`document.querySelector('#banner').innerText.includes('保存できませんでした')`);
  await page.run('IDBObjectStore.prototype.put = window.__put');
  await page.type('#title', 'b');
  await page.until(`document.querySelector('#banner').hidden`);
  await reload();
  assert.equal(await page.run('document.querySelector("#title").value'), 'ab');
});

test('長い文字でも、スマホとPCの幅で横にはみ出さない', async () => {
  const fits = () => page.run('document.documentElement.scrollWidth <= innerWidth');
  await newMemo('shopping');
  await page.type('#title', 'a'.repeat(200));
  await addItem('b'.repeat(200));
  for (const width of [320, 390, 1280]) {
    await page.size(width, 800);
    assert.ok(await fits(), `編集 ${width}`);
  }
  await back();
  for (const width of [320, 390, 1280]) {
    await page.size(width, 800);
    assert.ok(await fits(), `一覧 ${width}`);
  }
});

const chooseFile = content => page.run(`(() => {
  const input = document.querySelector('#import-file');
  const data = new DataTransfer();
  data.items.add(new File([${JSON.stringify(content)}], 'b.json'));
  input.files = data.files;
  input.dispatchEvent(new Event('change'));
})()`);

test('書き出したファイルで、削除したメモが戻る。同じファイルを続けて選べる', async () => {
  await newMemo('note');
  await page.type('#title', '大事');
  await back();
  await page.run(`URL.createObjectURL = blob => { window.__blob = blob; return '#/'; };
    HTMLAnchorElement.prototype.click = function () { window.__name = this.download; }`);
  await page.click('#menu');
  await page.click('#export');
  await page.until('!!window.__blob');
  assert.match(await page.run('window.__name'), /^memo-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const backup = await page.run('window.__blob.text()');
  await page.run('delete HTMLAnchorElement.prototype.click');
  await page.click('.row');
  await page.click('#delete');
  await page.until('!!document.querySelector("#list")');
  assert.deepEqual(await all('.row'), []);
  await chooseFile(backup);
  await page.until(`document.querySelector('#toast').innerText.includes('1件を取り込みました')`);
  assert.deepEqual(await all('.row'), ['大事']);
  assert.equal(await page.run(`document.querySelector('#import-file').value`), '');
  await reload();
  assert.deepEqual(await all('.row'), ['大事']);
});

test('壊れたファイルでは何も変わらない', async () => {
  await newMemo('note');
  await page.type('#title', 'a');
  await back();
  await chooseFile('{"memos":[{}]}');
  await page.until(`document.querySelector('#toast').innerText.includes('読み込めませんでした。メモは変更していません')`);
  assert.deepEqual(await all('.row'), ['a']);
});

test('一度開けば、サーバーが止まっていても開いて編集できる', async () => {
  await page.until(`navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated')`);
  await newMemo('note');
  await page.type('#title', 'オフ');
  await back();
  server.close();
  server.closeAllConnections();
  await reload();
  assert.deepEqual(await all('.row'), ['オフ']);
  await page.click('.row');
  await page.type('#body', '編集');
  await reload();
  assert.equal(await page.run('document.querySelector("#body").value'), '編集');
});

test('「追加」を押さずに戻っても、品名が残る', async () => {
  await newMemo('shopping');
  await page.type('#item-name', '牛乳');
  await back();
  assert.match((await all('.row')).join(), /残り1件/);
  await page.click('.row');
  await page.until('!!document.querySelector("#item-name")');
  assert.deepEqual(await all('.item-name'), ['牛乳']);
  assert.equal(await page.run('document.querySelector("#item-name").value'), '');
});

test('品名の入力途中で閉じても、続きから書ける', async () => {
  await newMemo('shopping');
  await page.type('#item-name', 'ぎゅう');
  await reload();
  assert.deepEqual(await all('.item-name'), []);
  assert.equal(await page.run('document.querySelector("#item-name").value'), 'ぎゅう');
});

test('入力途中で閉じ、一覧から開き直した場合は品目として残る', async () => {
  await newMemo('shopping');
  await page.type('#item-name', '牛乳');
  await page.run('window.__old = true');
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url });
  await page.until('!!document.querySelector(".row")');
  assert.match((await all('.row')).join(), /残り1件/);
});

test('片付けを元に戻しても、入力途中の品名は消えない', async () => {
  await newMemo('shopping');
  await addItem('牛乳');
  await page.click('.item input');
  await page.click('#clear-done');
  await page.type('#item-name', '卵');
  await page.click('#toast button');
  assert.deepEqual(await all('.item-name'), ['牛乳']);
  assert.equal(await page.run('document.querySelector("#item-name").value'), '卵');
});

test('もう1つの画面での変更が伝わり、古い内容で上書きしない', async () => {
  await newMemo('note');
  await page.type('#body', '一行目');
  await page.run('new Promise(r => setTimeout(r, 400))'); // 自動保存を待つ
  await page.run(`new Promise(r => {
    const f = document.createElement('iframe');
    f.src = location.href; f.onload = r; document.body.append(f);
  })`);
  await page.until(`frames[0].document.querySelector('#body')?.value === '一行目'`);
  await page.type('#body', '追記');
  await page.until(`frames[0].document.querySelector('#body').value.includes('追記')`);
  await page.run(`frames[0].document.querySelector('#pin').click()`);
  await page.until(`document.querySelector('#pin').getAttribute('aria-pressed') === 'true'`);
  assert.match(await page.run('document.querySelector("#body").value'), /追記/);
  await page.click('#delete');
  await page.until(`!!frames[0].document.querySelector('#list .empty')`);
});

test('隠れている間の変更は、画面に戻ったときに取り込む', async () => {
  await newMemo('note');
  await page.type('#title', '前');
  await back();
  await page.run('new Promise(r => setTimeout(r, 400))');
  await page.run(`new Promise(resolve => {
    const open = indexedDB.open('memo-app', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('memos', 'readwrite');
      const all = tx.objectStore('memos').getAll();
      all.onsuccess = () => tx.objectStore('memos').put({ ...all.result[0], title: '後', updatedAt: Date.now() + 1000 });
      tx.oncomplete = resolve;
    };
  })`);
  await page.run(`document.dispatchEvent(new Event('visibilitychange'))`);
  await page.until(`document.querySelector('.row').innerText === '後'`);
});

test('容量以外の理由で保存できないときは、開き直すよう案内する', async () => {
  await newMemo('note');
  await page.run(`IDBObjectStore.prototype.put = () => { throw new DOMException('x', 'UnknownError'); }`);
  await page.type('#title', 'a');
  await page.until(`document.querySelector('#banner').innerText.includes('開き直して')`);
  assert.doesNotMatch(await text('#banner'), /空き容量/);
});
