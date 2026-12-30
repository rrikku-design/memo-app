import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemo, addItem, deleteMemo } from '../js/memo.js';
import { encodeFile, decodeFile, createDrive, SyncError } from '../js/drive.js';

const kind = expected => e => e instanceof SyncError && e.kind === expected;

test('同期ファイルは、削除の記録も含めて往復で変わらない', () => {
  const memos = [addItem(createMemo('shopping', 1), '卵', 2), deleteMemo(createMemo('note', 1), 5)];
  assert.deepEqual(decodeFile(encodeFile(memos)), memos);
});

test('壊れたファイルと、新しい形式のファイルを見分ける', () => {
  const file = props => JSON.stringify({ app: 'memo-app-sync', version: 1, memos: [], ...props });
  assert.deepEqual(decodeFile(file({})), []);
  const ok = createMemo('note', 1);
  for (const t of ['', '{', 'null', file({ app: 'memo-app' }), file({ memos: null }), file({ version: '1' }),
    file({ memos: [ok, { ...ok, title: 1 }] }), file({ memos: [{ ...ok, deletedAt: 'x' }] })])
    assert.throws(() => decodeFile(t), kind('damaged'), t);
  assert.throws(() => decodeFile(file({ version: 2, memos: 'x' })), kind('newer'));
});

function fakeFetch(...responses) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url: new URL(url), ...options });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });

test('自分のファイルを名前で探し、作成が古い順に返す', async () => {
  const { fetch, calls } = fakeFetch(json({ files: [{ id: 'a' }] }));
  const drive = createDrive({ getToken: () => 'T', fetch });
  assert.deepEqual(await drive.list(), [{ id: 'a' }]);
  const [{ url, headers }] = calls;
  assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/drive/v3/files');
  assert.equal(url.searchParams.get('q'), "name = 'memo-app-data.json' and trashed = false");
  assert.equal(url.searchParams.get('orderBy'), 'createdTime');
  assert.equal(headers.Authorization, 'Bearer T');
});

test('読み取り、更新、作成、ゴミ箱への移動', async () => {
  const { fetch, calls } = fakeFetch(new Response('中身'), json({}), json({}), json({}));
  const drive = createDrive({ getToken: () => 'T', fetch });
  assert.equal(await drive.read('a'), '中身');
  await drive.update('a', '新');
  await drive.create('初');
  await drive.trash('b');
  assert.deepEqual(calls.map(c => [c.method ?? 'GET', c.url.pathname, c.url.search]), [
    ['GET', '/drive/v3/files/a', '?alt=media'],
    ['PATCH', '/upload/drive/v3/files/a', '?uploadType=media'],
    ['POST', '/upload/drive/v3/files', '?uploadType=multipart'],
    ['PATCH', '/drive/v3/files/b', ''],
  ]);
  assert.equal(calls[1].body, '新');
  assert.match(calls[2].body, /"name":"memo-app-data.json"[\s\S]*初/);
  assert.deepEqual(JSON.parse(calls[3].body), { trashed: true });
});

test('ブラウザの古い控えを使わず、毎回ドライブに聞く', async () => {
  const { fetch, calls } = fakeFetch(new Response(''));
  await createDrive({ getToken: () => 'T', fetch }).read('a');
  assert.equal(calls[0].cache, 'no-store');
});

test('失敗の種類を見分ける', async () => {
  for (const [response, expected] of [
    [json({}, 401), 'auth'], [json({}, 500), 'server'], [json({}, 403), 'server'], [new TypeError('Failed to fetch'), 'offline'],
  ]) {
    const { fetch } = fakeFetch(response);
    await assert.rejects(createDrive({ getToken: () => 'T', fetch }).list(), kind(expected), expected);
  }
});

test('許可がなければ、通信せずに知らせる', async () => {
  const { fetch, calls } = fakeFetch();
  await assert.rejects(createDrive({ getToken: () => null, fetch }).list(), kind('auth'));
  assert.equal(calls.length, 0);
});

test('応答がないまま待ち続けない', async () => {
  const { fetch, calls } = fakeFetch(new Response(''));
  await createDrive({ getToken: () => 'T', fetch }).read('a');
  assert.ok(calls[0].signal instanceof AbortSignal);
});
