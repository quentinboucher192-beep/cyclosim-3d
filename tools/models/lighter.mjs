// Fewer triangles for the bike and the rider when they are small on the screen:
// for each level, a list of indices over the same vertices, added to the GLB
// (extras.lods of each primitive: see body3d.js and bike3d.js).
//   node tools/models/lighter.mjs <in.glb> <out.glb> [--studs=<material>] [--far=<a>,<b>] [--near=<a>] [--round=<name>] [--full=<name>] [--print=<material>]
// --studs: the flat faces of this material, on wheels, are the studs of a tyre.
//   They are too small to be simplified: the first level loses their side walls,
//   the second keeps only the tops of the middle rows, the third has none.
// --far: the last two levels may move this many times more; --near: the first one.
// --round: but not the nodes whose name begins so, several with commas (a rim must stay round).
// --full: a full wheel; the thin ring on it would seem to wobble: hardly any error.
// --print: the letters of this material stay whole.
import { MeshoptSimplifier as S } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { readGlb, accessor, addIndex, writeGlb } from './glb.mjs';
await S.ready;
// how far the surface may move (m), and how much a normal may turn
// (from the second on, across the seams of the pictures too)
const LEVELS = [{ e: 0.0007, n: 0.09, f: [] }, { e: 0.0024, n: 0.17, f: ['Permissive'] }, { e: 0.006, n: 0.3, f: ['Permissive'] }];
const [, , IN, OUT, ...more] = process.argv;
const option = (name) => more.find((x) => x.startsWith(`--${name}=`))?.split('=')[1];
const STUDS = option('studs');
const FIRM = LEVELS.map((l) => ({ ...l })), ROUND = option('round'), FULL = option('full');
const RING = LEVELS.map((l, i) => ({ ...l, e: [0.0009, 0.0012, 0.0022][i] }));
LEVELS[0].e *= +(option('near') || 1);
(option('far') || '1,1').split(',').forEach((x, i) => (LEVELS[i + 1].e *= +x));
const g = readGlb(IN), { json } = g;
const scaleOf = {};
json.nodes.forEach((n) => n.mesh != null && (scaleOf[n.mesh] = n.scale ? n.scale[0] : 1));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const SIGN = Array.from({ length: 256 }, () => Array.from({ length: 6 }, () => (rnd() < 0.5 ? -1 : 1)));
// the vertices where the picture is not the plain spot most of them share
function letters(list, U, n) {
  const spot = {}, lock = new Uint8Array(n), key = (i) => `${U[i * 2].toFixed(3)},${U[i * 2 + 1].toFixed(3)}`;
  for (const i of list) spot[key(i)] = (spot[key(i)] || 0) + 1;
  const plain = Object.entries(spot).sort((a, b) => b[1] - a[1])[0][0];
  for (let i = 0; i < list.length; i += 3) if ([0, 1, 2].some((j) => key(list[i + j]) !== plain)) for (let j = 0; j < 3; j++) lock[list[i + j]] = 1;
  return lock;
}
const all = [0, 0, 0, 0];
json.meshes.forEach((m, mi) => m.primitives.forEach((p) => {
  const A = p.attributes;
  if (A.POSITION == null || p.indices == null) return;
  const k = scaleOf[mi] || 1, P = accessor(g, A.POSITION), n = P.n, pos = P.data.map((x) => x * k);
  const idx = Uint32Array.from(accessor(g, p.indices, true).data);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const E = Math.max(...hi.map((h, i) => h - lo[i]));
  // what the pictures cover: uv for one metre
  const uvr = (p.extras && p.extras.uvRange) || (m.extras && m.extras.uvRange) || 1, U = A.TEXCOORD_0 != null && accessor(g, A.TEXCOORD_0).data.map((x) => x * uvr);
  let area = 0, uvArea = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], u = [0, 1, 2].map((j) => pos[b + j] - pos[a + j]), v = [0, 1, 2].map((j) => pos[c + j] - pos[a + j]);
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    if (U) { const [x, y, z] = [idx[i] * 2, idx[i + 1] * 2, idx[i + 2] * 2]; uvArea += Math.abs((U[y] - U[x]) * (U[z + 1] - U[x + 1]) - (U[z] - U[x]) * (U[y + 1] - U[x + 1])) / 2; }
  }
  const perM = U && area ? Math.sqrt(uvArea / area) : 0;
  // columns of attributes: [values, per vertex, how much each may change (function of the level)]
  const cols = [];
  const col = (name, data, step, off, allow) => cols.push({ name, at: (i) => data[i * step + off], allow });
  const N = accessor(g, A.NORMAL).data;
  for (let c = 0; c < 3; c++) col('n', N, 3, c, (l) => l.n);
  if (U && perM) for (let c = 0; c < 2; c++) col('uv', U, 2, c, (l) => 2.5 * l.e * perM);
  if (A.COLOR_0 != null) { const C = accessor(g, A.COLOR_0); col('ao', C.data, C.k, 0, () => 0.1); if (C.k > 3) col('fade', C.data, C.k, 3, () => 0.02); }
  if (A._KIND != null) { const K = accessor(g, A._KIND); col('kind', K.data, K.k, 0, () => 0.1); }
  if (A.JOINTS_0 != null) {
    const J = accessor(g, A.JOINTS_0, true).data, W = accessor(g, A.WEIGHTS_0).data, T = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) for (let c = 0; c < 6; c++) T[i * 6 + c] += W[i * 4 + j] * SIGN[J[i * 4 + j]][c];
    for (let c = 0; c < 6; c++) col('bone', T, 6, c, (l) => 0.1 + 20 * l.e);
  }
  const at = new Float32Array(n * cols.length);
  for (let i = 0; i < n; i++) cols.forEach((c, j) => (at[i * cols.length + j] = c.at(i)));
  // the triangles of the studs: [all, without their side walls, tops of the middle rows]
  const studs = [[], [], []], plain = [];
  const own = STUDS && p.material != null && json.materials[p.material].name === STUDS;
  if (own) {
    const cy = (lo[1] + hi[1]) / 2, cz = (lo[2] + hi[2]) / 2, tube = (hi[1] - lo[1]) / 2 - (hi[0] - lo[0]) / 2;
    for (let i = 0; i < idx.length; i += 3) {
      const t = [idx[i], idx[i + 1], idx[i + 2]], [a, b, c] = t.map((j) => j * 3);
      const flat = [b, c].every((j) => N[a] * N[j] + N[a + 1] * N[j + 1] + N[a + 2] * N[j + 2] > 0.99995);
      if (!flat) { plain.push(...t); continue; }
      const [x, y, z] = [0, 1, 2].map((j) => (pos[a + j] + pos[b + j] + pos[c + j]) / 3), q = Math.hypot(y - cy, z - cz), ey = (y - cy) / q, ez = (z - cz) / q;
      const along = Math.abs(N[a + 2] * ey - N[a + 1] * ez), d = Math.hypot(x, q - tube);
      const top = (N[a] * x + (N[a + 1] * ey + N[a + 2] * ez) * (q - tube)) / d;
      studs[0].push(...t);
      if (top > 0.8 || along > 0.7) studs[1].push(...t);
      if (top > 0.8 && Math.abs(x) < 0.4 * (hi[0] - lo[0]) / 2) studs[2].push(...t);
    }
  }
  const lods = [], tell = [];
  let last = idx;
  for (const [level, l] of (FULL && m.name.startsWith(FULL) ? RING : ROUND && ROUND.split(',').some((x) => m.name.startsWith(x)) ? FIRM : LEVELS).entries()) {
    const w = cols.map((c) => l.e / (E * c.allow(l)));
    // (letters: at the last two levels they keep the triangles they had, or some would go)
    const print = option('print') && level > 0 && p.material != null && json.materials[p.material].name === option('print') && letters(last, U, n);
    const [light, err] = S.simplifyWithAttributes(own ? Uint32Array.from(plain) : print ? last : idx, pos, 3, at, cols.length, w, print || null, 0, l.e, ['ErrorAbsolute', 'Prune', ...l.f]);
    const list = own ? Uint32Array.from([...light, ...(studs[level + 1] || [])]) : light;
    // (no level with more than the one before it)
    const use = list.length && list.length < last.length ? list : last;
    lods.push(use === idx ? p.indices : addIndex(g, Array.from(use), n));
    tell.push(`${use.length / 3} (${(err * 1000).toFixed(2)} mm)`);
    all[lods.length] += use.length / 3;
    last = use;
  }
  all[0] += idx.length / 3;
  p.extras = { ...(p.extras || {}), lods };
  console.log(m.name.padEnd(12), (p.material != null ? json.materials[p.material].name || '' : '').padEnd(10), String(idx.length / 3).padStart(6), '->', tell.join('  '));
}));
console.log('total', all.join(' -> '));
writeGlb(OUT, g);
