// 2台の端末に見立てた2つのアドレスで、同期を画面から確かめる。
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { serve } from '../../tools/serve.mjs';
import { launch } from './chrome.mjs';
import { fakeGoogle } from './google.mjs';

let page, google, servers;
const all = selector => page.run(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(e => e.innerText.trim())`);
const open = async i => {
  await page.send('Page.navigate', { url: 'about:blank' });
  await page.send('Page.navigate', { url: `http://localhost:${servers[i].address().port}/` });
  await page.until('!!document.querySelector("#list")');
};
const status = text => page.until(`document.querySelector('#sync').innerText.includes(${JSON.stringify(text)})`);
const connect = async () => { await page.click('#menu'); await page.click('#sync-connect'); await status('同期済み'); };
const driveHas = async check => {
  for (let i = 0; i < 40; i += 1) {
    if (google.files.length && check(google.memos())) return;
    await page.run('new Promise(r => setTimeout(r, 150))');
  }
  assert.fail(`ドライブに届かない: ${google.files[0]?.text}`);
};
const comeBack = () => page.run(`document.dispatchEvent(new Event('visibilitychange'))`);
const newMemo = async type => { await page.click('#new'); await page.click(`#new-${type}`); await page.until('!!document.querySelector("#title")'); };
const back = async () => { await page.click('.back'); await page.until('!!document.querySelector("#list")'); };
const PC = 0;
const PHONE = 1;

before(async () => { page = await launch(); google = await fakeGoogle(page); });
after(() => page?.close());
beforeEach(async () => {
  servers = [await serve(0), await serve(0)];
  Object.assign(google, { files: [], requests: [], mode: 'ok' });
  page.errors.length = 0;
  await page.size(390, 844);
  await open(PC);
});
afterEach(() => {
  for (const s of servers) { s.close(); s.closeAllConnections(); }
  assert.deepEqual(page.errors, []);
});

test('同期を使わなければ、Googleへの通信は一度も起きない', async () => {
  await newMemo('note');
  await page.type('#title', 'a');
  await back();
  await page.click('#menu');
  await page.run('document.querySelector("#menu-dialog").close()');
  await comeBack();
  assert.deepEqual([google.requests, await all('#sync')], [[], ['']]);
});

test('PCで書いた買い物メモがスマホに届き、消し込みがPCに戻る', async () => {
  await newMemo('shopping');
  await page.type('#title', 'スーパー');
  await page.type('#item-name', '牛乳');
  await page.enter();
  await back();
  await connect();
  await open(PHONE);
  await connect();
  assert.match((await all('.row')).join(), /スーパー\s*\(残り1件\)/);
  await page.click('.row');
  await page.click('.item input');
  await back();
  await page.run('new Promise(r => setTimeout(r, 400))');
  await comeBack();
  await driveHas(([m]) => m.items[0].done);
  await open(PC);
  await page.until(`document.querySelector('.row')?.innerText.includes('残り0件')`);
});

test('書いた後、何も押さなくても数秒でドライブに入る', async () => {
  await connect();
  await newMemo('note');
  await page.type('#title', '自動');
  await driveHas(([m]) => m?.title === '自動');
});

test('入力中に同期されても、本文、カーソル、フォーカスは変わらない', async () => {
  await connect();
  await newMemo('note');
  await page.type('#body', 'あいう');
  await comeBack();
  await page.until(`document.querySelector('#body').value === 'あいう'`);
  await driveHas(([m]) => m?.body === 'あいう');
  await page.type('#body', 'えお');
  await page.run(`document.querySelector('#body').setSelectionRange(2, 2)`);
  google.edit(m => ({ ...m, title: '別の端末', updatedAt: m.updatedAt + 1 }));
  await comeBack();
  await page.until(`document.querySelector('#title').value === '別の端末'`);
  assert.deepEqual(await page.run(`(b => [b.value, b.selectionStart, document.activeElement === b])(document.querySelector('#body'))`),
    ['あいうえお', 2, true]);
});

test('書きかけの品名は、同期されても残る', async () => {
  await newMemo('shopping');
  await page.type('#item-name', '牛乳');
  await page.enter();
  await back();
  await connect();
  await page.click('.row');
  await page.type('#item-name', 'たま');
  google.edit(m => ({ ...m, updatedAt: m.updatedAt + 1, items: [...m.items, { id: 'x', name: '酢', done: false }] }));
  await comeBack();
  await page.until(`document.querySelectorAll('.item').length === 2`);
  assert.equal(await page.run('document.querySelector("#item-name").value'), 'たま');
});

test('許可が切れたら「再接続」が出て、押すと続きを同期する', async () => {
  await connect();
  google.mode = 'expired';
  await comeBack();
  await status('再接続');
  await newMemo('note');
  await page.type('#title', '切れている間');
  await back();
  google.mode = 'ok';
  await page.click('#reconnect');
  await status('同期済み');
  assert.equal(google.memos()[0].title, '切れている間');
});

test('オフラインでも書けて、つながると届く', async () => {
  await connect();
  google.mode = 'offline';
  await comeBack();
  await status('オフライン');
  await newMemo('note');
  await page.type('#title', '圏外');
  await back();
  google.mode = 'ok';
  await page.run(`window.dispatchEvent(new Event('online'))`);
  await status('同期済み');
  assert.equal(google.memos()[0].title, '圏外');
});

test('同期をやめても、メモとファイルは残る', async () => {
  await newMemo('note');
  await page.type('#title', 'a');
  await back();
  await connect();
  await page.click('#menu');
  assert.equal(await page.run('document.querySelector("#sync-connect").hidden'), true);
  await page.click('#sync-stop');
  await page.until(`document.querySelector('#sync').innerText === ''`);
  const { length } = google.requests;
  await comeBack();
  await page.run('new Promise(r => setTimeout(r, 200))');
  assert.deepEqual([await all('.row'), google.files.length, google.requests.length], [['a'], 1, length]);
});

test('壊れたファイルでは、メモを変えずに知らせる', async () => {
  await newMemo('note');
  await page.type('#title', 'a');
  await back();
  await connect();
  google.files[0].text = '{';
  await comeBack();
  await status('ドライブのファイルを読み取れません');
  assert.deepEqual([await all('.row'), google.files[0].text], [['a'], '{']);
});

test('削除した直後に別の端末の変更で復活したら、「元に戻す」で上書きしない', async () => {
  await newMemo('shopping');
  await page.type('#item-name', '牛乳');
  await page.enter();
  await back();
  await connect();
  await page.click('.row');
  await page.click('#delete');
  await page.until('!!document.querySelector("#list")');
  google.edit(m => ({ ...m, updatedAt: m.updatedAt + 1, items: [...m.items, { id: 'x', name: '卵', done: false }] }));
  await comeBack();
  await page.until(`document.querySelector('.row')?.innerText.includes('残り2件')`);
  await page.click('#toast button');
  assert.match((await all('.row')).join(), /残り2件/);
});

test('開いているメモが別の端末で削除されても、書きかけの品名を残す', async () => {
  await newMemo('shopping');
  await page.type('#item-name', '牛乳');
  await page.enter();
  await back();
  await connect();
  await page.click('.row');
  await page.type('#item-name', 'たまご');
  google.edit(m => ({ ...m, updatedAt: m.updatedAt + 1000, deletedAt: Date.now(), items: [], title: '' }));
  await comeBack();
  await page.until(`document.querySelectorAll('.item').length === 2`);
  assert.deepEqual(await all('.item-name'), ['牛乳', 'たまご']);
  await driveHas(([m]) => m.deletedAt === null && m.items.length === 2);
});

test('書いてすぐ画面を離れても、待たずに同期する', async () => {
  await connect();
  await newMemo('note');
  await page.type('#title', 'すぐ閉じる');
  await page.run(`Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'))`);
  await page.run('new Promise(r => setTimeout(r, 1000))');
  assert.equal(google.memos()[0]?.title, 'すぐ閉じる');
});
