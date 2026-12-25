// Packs a GLB for bike3d.js (unpack there): gzip, over numbers put in an order
// that suits it. In each view, one column after the other; each number as the
// step from the one before it; first all the low bytes, then the high ones.
//   node tools/models/squeeze.mjs <in.glb> <out.glb>
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readGlb, writeGlb } from './glb.mjs';
const [, , IN, OUT] = process.argv;
const g = readGlb(IN), wide = {}, from = Buffer.from(g.bin);
for (const a of g.json.accessors) wide[a.bufferView] = { 5120: 1, 5121: 1, 5122: 2, 5123: 2 }[a.componentType];
g.json.bufferViews.forEach((v, i) => {
  const w = wide[i], at = v.byteOffset || 0, cols = v.byteStride ? v.byteStride / w : 1, n = v.byteLength / w, rows = n / cols;
  if (!w || rows % 1) throw new Error('a view that cannot be packed');
  const get = (k) => (w === 2 ? from.readUInt16LE(at + k * 2) : from[at + k]);
  for (let c = 0, o = 0; c < cols; c++) for (let r = 0, last = 0; r < rows; r++, o++) {
    const x = get(r * cols + c), d = x - last;
    last = x;
    g.bin[at + o] = d & 255;
    if (w === 2) g.bin[at + n + o] = (d >> 8) & 255;
  }
  v.extras = { w };
});
writeGlb(OUT, g);
fs.writeFileSync(OUT, gzipSync(fs.readFileSync(OUT), { level: 9 }));
