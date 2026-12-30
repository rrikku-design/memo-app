import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { listFiles, computeStamp, readStamp } from '../tools/stamp.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const files = listFiles;

test('オフラインに必要なファイルがすべて一覧にある', () => {
  const needed = ['./', './index.html', './manifest.webmanifest', './css/style.css',
    ...readdirSync(new URL('js/', root)).map(f => `./js/${f}`),
    ...readdirSync(new URL('icons/', root)).map(f => `./icons/${f}`)];
  assert.deepEqual(files().sort(), needed.sort());
});

test('一覧のファイルが実在する', () => {
  for (const f of files()) assert.ok(existsSync(new URL(f, root)), f);
});

test('マニフェストは下位フォルダでも動き、アイコンの大きさが合っている', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual([m.start_url, m.scope, m.display], ['./', './', 'standalone']);
  assert.deepEqual(m.icons.map(i => i.sizes), ['192x192', '512x512']);
  for (const { src, sizes } of m.icons) {
    const png = readFileSync(new URL(src, root));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes);
  }
});

test('配るファイルを変えたら、キャッシュの印も変わっている（npm run stamp）', () => {
  assert.equal(readStamp(), computeStamp());
});
