// The plants of world/blooms.js as triangles, for make-flowers.py: it draws them
// as they are seen from afar.
//   node scripts/make-flowers.mjs plants.json
import { writeFileSync } from 'node:fs';
import { plantShapes, AFAR, HUES, SORTS, CELL_U, afarCell } from '../src/renderer/js/world/blooms.js';

// (near the eye the leaves shade one another, more in a cushion than in a bush;
// the flowers stand out of them: so much of the light is left)
const LEAVES = [0.86, 0.64, 0.74], FLOWERS = 0.88;
const out = [];
plantShapes().forEach((sorts, k) => {
  for (let s = 0; s < (k === 1 ? 2 : SORTS); s++) for (let hue = 0; hue < HUES[k]; hue++) for (let part = 0; part < 2; part++) {
    const M = sorts[s], i = [];
    for (let q = 0; q < M.fine.length; q += 3) if (M.part[M.fine[q]] === part) i.push(M.fine[q], M.fine[q + 1], M.fine[q + 2]);
    const p = [], uv = [], dark = [];
    for (let v = 0; v < M.size; v++) {
      p.push([M.p[v * 3], M.p[v * 3 + 1], M.p[v * 3 + 2]]);
      uv.push([M.uv[v * 2] + M.hue[v] * hue * CELL_U, M.uv[v * 2 + 1]]);
      dark.push(M.hue[v] > 0 ? FLOWERS : LEAVES[k] * (1 - 0.45 * M.deep[v]));
    }
    out.push({ k, cell: afarCell(k, s, hue, part), box: AFAR[k][part], p, uv, i, dark, layer: p.map(() => k) });
  }
});
writeFileSync(process.argv[2], JSON.stringify(out));
const all = plantShapes();
console.log(out.length, 'pictures;', all.map((l) => l.map((m) => `${m.size} corners, ${m.fine.length / 3} / ${m.plain.length / 3} triangles`).join(' | ')).join('\n'));
