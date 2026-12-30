// アイコンを作る: node tools/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const GREEN = [47, 111, 94];
const WHITE = [255, 255, 255];
const LINE = [150, 186, 175];

// 0〜1の座標から色を決める。角が丸く切られても欠けないよう、余白を広めに取る。
function color(x, y) {
  const inside = (l, t, r, b) => x >= l && x < r && y >= t && y < b;
  if (!inside(0.29, 0.23, 0.71, 0.77)) return GREEN;
  if (inside(0.37, 0.35, 0.63, 0.39) || inside(0.37, 0.48, 0.63, 0.52) || inside(0.37, 0.61, 0.53, 0.65)) return LINE;
  return WHITE;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    rows.push(0);
    for (let x = 0; x < size; x += 1) rows.push(...color((x + 0.5) / size, (y + 0.5) / size));
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const dir = new URL('../icons/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  writeFileSync(new URL(`${name}.png`, dir), png(size));
}
