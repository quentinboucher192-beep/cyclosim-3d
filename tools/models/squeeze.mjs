// Packs a GLB for bike3d.js (unpack there): gzip, over numbers put in an order
// that suits it. In each view, one column after the other; each number as the
// step from the one before it; first all the low bytes, then the high ones.
//   node tools/models/squeeze.mjs <in.glb> <out.glb>
// The triangles go from one to its neighbours: the reader walks the same way, so
// that only the third corner of each is written, and across which of its edges
// the walk goes on. The points come in the order in which the walk meets them.
import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readGlb, writeGlb } from './glb.mjs';
const [, , IN, OUT] = process.argv;
// (finer than what one sees: 60 micrometres on a bike, a tenth of a degree)
const ROUND = { POSITION: 4, NORMAL: 64 };
const g = readGlb(IN), { accessors, bufferViews } = g.json, wide = {}, round = {}, lists = new Set(), from = Buffer.from(g.bin);
for (const a of accessors) wide[a.bufferView] = { 5120: 1, 5121: 1, 5122: 2, 5123: 2 }[a.componentType];

// -> triangles [a, b, c] in the order of the walk, where it goes on from each
// (1: across b-c, 2: across c-a, 4: across a-b), the ones it starts from
function walk(idx) {
  const T = idx.length / 3, edges = new Map(), done = new Uint8Array(T), tris = [], flags = [], seeds = new Set();
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) edges.set(idx[t * 3 + k] * 65536 + idx[t * 3 + ((k + 1) % 3)], t);
  for (let s = 0; s < T; s++) {
    if (done[s]) continue;
    done[s] = 1;
    seeds.add(tris.length);
    const open = [[s, idx[s * 3], idx[s * 3 + 1]]];
    for (let h = 0; h < open.length; h++) {
      const [t, a, b] = open[h], i = [0, 1, 2].find((k) => idx[t * 3 + k] === a && idx[t * 3 + ((k + 1) % 3)] === b), c = idx[t * 3 + ((i + 2) % 3)];
      let f = 0;
      [[c, b], [a, c], ...(h ? [] : [[b, a]])].forEach(([p, q], k) => {
        const u = edges.get(p * 65536 + q);
        if (u === undefined || done[u]) return;
        done[u] = 1;
        f |= 1 << k;
        open.push([u, p, q]);
      });
      tris.push([a, b, c]);
      flags.push(f);
    }
  }
  return { tris, flags, seeds };
}

for (const m of g.json.meshes) for (const p of m.primitives) {
  const read = (i) => Array.from({ length: accessors[i].count }, (_, k) => from.readUInt16LE((bufferViews[accessors[i].bufferView].byteOffset || 0) + k * 2));
  for (const [k, q] of Object.entries(ROUND)) round[accessors[p.attributes[k]].bufferView] = q;
  // the points in their new order
  const main = walk(read(p.indices)), place = new Map();
  for (const t of main.tris) for (const i of t) if (!place.has(i)) place.set(i, place.size);
  for (let i = 0; i < accessors[p.attributes.POSITION].count; i++) if (!place.has(i)) place.set(i, place.size);
  for (const i of Object.values(p.attributes)) {
    const { byteOffset: at = 0, byteStride: w } = bufferViews[accessors[i].bufferView], was = Buffer.from(from.subarray(at, at + place.size * w));
    for (const [a, b] of place) was.copy(from, at + b * w, a * w, (a + 1) * w);
  }
  for (const i of new Set([p.indices, ...((p.extras && p.extras.lods) || [])])) {
    const v = bufferViews[accessors[i].bufferView], T = accessors[i].count / 3, { tris, flags, seeds } = i === p.indices ? main : walk(read(i));
    const out = Buffer.alloc(v.byteLength), all = i === p.indices;
    // (in too many pieces for a walk: packed as any other numbers)
    if (T * 3 + seeds.size * 4 > v.byteLength) {
      tris.flat().forEach((x, k) => from.writeUInt16LE(place.get(x), (v.byteOffset || 0) + k * 2));
      continue;
    }
    let high = 0, last = 0, s = 0;
    // (a new point is the next one of all: 0; in the lighter lists, the step)
    const put = (x) => {
      const d = (all ? high - x : x - last) & 65535;
      high = Math.max(high, x + 1);
      last = x;
      return d;
    };
    tris.forEach(([a, b, c], t) => {
      if (seeds.has(t)) for (const x of [a, b]) {
        const d = put(place.get(x));
        out[T * 3 + s] = d & 255;
        out[T * 3 + seeds.size * 2 + s++] = d >> 8;
      }
      const d = put(place.get(c));
      out[t] = flags[t];
      out[T + t] = d & 255;
      out[T * 2 + t] = d >> 8;
    });
    out.copy(g.bin, v.byteOffset || 0);
    v.extras = { w: 2, walk: seeds.size, all };
    lists.add(accessors[i].bufferView);
  }
}

bufferViews.forEach((v, i) => {
  if (lists.has(i)) return;
  const w = wide[i], at = v.byteOffset || 0, cols = v.byteStride ? v.byteStride / w : 1, n = v.byteLength / w, rows = n / cols, q = round[i] || 1;
  if (!w || rows % 1) throw new Error('a view that cannot be packed');
  const get = (k) => (w === 2 ? Math.max(-32767, Math.min(32767, Math.round(from.readInt16LE(at + k * 2) / q) * q)) : from[at + k]);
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
