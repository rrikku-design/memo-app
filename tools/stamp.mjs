// sw.jsのキャッシュ名に、配るファイルの中身から作った印を付ける。
// ファイルを変えたら npm run stamp を実行する。忘れるとテストが失敗する。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const sw = new URL('sw.js', root);

export function listFiles() {
  return JSON.parse(readFileSync(sw, 'utf8').match(/const FILES = (\[[^\]]*\]);/)[1]
    .replaceAll("'", '"').replace(/,\s*\]/, ']'));
}

export function computeStamp() {
  const hash = createHash('sha256');
  for (const file of listFiles().filter(f => f !== './')) hash.update(file).update(readFileSync(new URL(file, root)));
  return hash.digest('hex').slice(0, 8);
}

export const readStamp = () => readFileSync(sw, 'utf8').match(/const CACHE = `\$\{PREFIX\}([^`]*)`/)[1];

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const text = readFileSync(sw, 'utf8');
  writeFileSync(sw, text.replace(/(const CACHE = `\$\{PREFIX\})[^`]*/, `$1${computeStamp()}`));
  console.log(readStamp());
}
