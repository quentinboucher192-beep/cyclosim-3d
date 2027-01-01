// The rivers and lakes of the map (IGN BD TOPO outlines) made ready for the
// relief: the level of each lake, the height, the direction and the slope of
// each river, and the ground dug under them.
import * as THREE from 'three';
import { digBanks } from './shores.js';
import { bridgesOf } from './bridges.js';

// Box around a river or a lake: [x0, z0, x1, z1].
export function waterBox(w) {
  if (!w.bb) {
    const bb = [Infinity, Infinity, -Infinity, -Infinity], p = w.pts;
    for (let k = 0; k < p.length; k += 2) {
      bb[0] = Math.min(bb[0], p[k]);
      bb[1] = Math.min(bb[1], p[k + 1]);
      bb[2] = Math.max(bb[2], p[k]);
      bb[3] = Math.max(bb[3], p[k + 1]);
    }
    w.bb = bb;
  }
  return w.bb;
}

export function insideOf(p, x, z) {
  let inside = false;
  for (let n = p.length, k = 0, j = n - 2; k < n; j = k, k += 2) {
    const az = p[k + 1], bz = p[j + 1];
    if (az > z !== bz > z && x < ((p[j] - p[k]) * (z - az)) / (bz - az) + p[k]) inside = !inside;
  }
  return inside;
}

// The sides of an outline, by bands of 20 m from north to south: a river has
// thousands of them, a line only crosses those of its own band.
const BAND = 20, bands = new WeakMap();
function bandsOf(p) {
  let B = bands.get(p);
  if (B) return B;
  let z0 = Infinity, z1 = -Infinity;
  for (let k = 1; k < p.length; k += 2) {
    z0 = Math.min(z0, p[k]);
    z1 = Math.max(z1, p[k]);
  }
  const lists = Array.from({ length: Math.floor((z1 - z0) / BAND) + 1 }, () => []);
  for (let n = p.length, k = 0, j = n - 2; k < n; j = k, k += 2) {
    const az = p[k + 1], bz = p[j + 1];
    if (az === bz) continue;
    const b = Math.floor((Math.max(az, bz) - z0) / BAND);
    for (let i = Math.floor((Math.min(az, bz) - z0) / BAND); i <= b; i++) lists[i].push(j, k);
  }
  bands.set(p, (B = { z0, lists }));
  return B;
}

// Where a line z = constant crosses an outline (sorted x): the water is
// between each pair.
export function crossings(p, z, xs) {
  xs.length = 0;
  const { z0, lists } = bandsOf(p), l = lists[Math.floor((z - z0) / BAND)];
  if (!l) return xs;
  for (let i = 0; i < l.length; i += 2) {
    const j = l[i], k = l[i + 1], az = p[k + 1], bz = p[j + 1];
    if (az > z !== bz > z) xs.push(((p[j] - p[k]) * (z - az)) / (bz - az) + p[k]);
  }
  return xs.sort((a, b) => a - b);
}

// ---------------------------------------------------------------- lakes ---
// Level of a lake, the same all over it: the relief inside its outline, with
// the shift of the route where it passes closest, and a little under the road
// that runs along its shore.
export function lakeLevel(field, w) {
  if (w.level != null) return w.level;
  const p = w.pts, m = p.length / 2, bb = waterBox(w);
  let near = Infinity, nx = p[0], nz = p[1], road = Infinity;
  for (let k = 0; k < m; k++) {
    const x = p[k * 2], z = p[k * 2 + 1];
    const d = field.routeDistance(x, z);
    if (d < near) {
      near = d;
      nx = x;
      nz = z;
    }
    if (d < field.cs * 1.6 + 60) {
      const r = field.roadQuery(x, z, 25);
      if (r) road = Math.min(road, r.y);
    }
  }
  const step = Math.max(4, Math.sqrt(((bb[2] - bb[0]) * (bb[3] - bb[1])) / 500));
  const hs = [], xs = [];
  for (let z = bb[1] + step / 2; z < bb[3]; z += step) {
    crossings(p, z, xs);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      for (let x = xs[q] + step / 2; x < xs[q + 1]; x += step) {
        const g = field.geo ? field.geo.elevation(x, z) : null;
        if (g != null && !Number.isNaN(g)) hs.push(g);
      }
    }
  }
  if (!hs.length) for (let k = 0; k < m; k++) hs.push(field.height(p[k * 2], p[k * 2 + 1], null, true) - field.shift(p[k * 2], p[k * 2 + 1]));
  hs.sort((a, b) => a - b);
  w.raw = hs[hs.length >> 1]; // (in the relief)
  const y = w.raw + field.shift(nx, nz);
  w.level = Math.max(y - 3, Math.min(y, road - 0.9));
  return w.level;
}

// Is there an island at (x, z), on the lake w? The map gives its outer edge alone
// and the relief is not level on it: an island is a hump, well above it, that
// comes down to the water on all its sides; not the foot of the slope beside the
// lake, nor a wave of the relief.
const HUMP = 3;
export function islandAt(field, w, x, z) {
  const geo = field.geo, c = 10, i = Math.floor(x / c), j = Math.floor(z / c), k = i * 1048576 + j, known = (w.isles ??= new Map());
  let is = known.get(k);
  if (is != null) return is;
  is = true;
  let top = -Infinity;
  for (let q = 0; q < 8 && is; q++) {
    const dx = Math.cos((q * Math.PI) / 4), dz = Math.sin((q * Math.PI) / 4);
    for (let d = 0; ; d += 8) {
      const X = (i + 0.5) * c + dx * d, Z = (j + 0.5) * c + dz * d, e = geo.elevation(X, Z) - w.raw;
      if (d > 800 || geo.waterAt(X, Z) < 0.5) {
        is = false;
        break;
      }
      top = Math.max(top, e);
      if (e < 0.8) break;
    }
  }
  is &&= top > HUMP;
  known.set(k, is);
  return is;
}

// The map gives as lakes some stretches of torrents: level, they would hang on
// the slope. A long thin one, whose ground falls all along by more than 3 m and
// 3 %, runs down it like a river (a glacier is left out). Far from the route
// (300 m) whatever is not level is left out, even if it is the shift of the
// route that has tilted it. Near it a lake stays one: the relief is coarse, a
// cliff beside it seems to stand in its water. (a job, once, before anything
// looks at the waters)
const TILT = 3, SLOPE = 0.03, AWAY = 300;
export function* sortWaters(field) {
  const geo = field.geo, keep = [], xs = [];
  if (geo.sorted) return;
  geo.sorted = true;
  for (const w of geo.water) {
    keep.push(w);
    if (w.kind !== 'l') continue;
    yield;
    const p = w.pts, bb = waterBox(w), long = Math.hypot(bb[2] - bb[0], bb[3] - bb[1]), step = Math.max(4, Math.sqrt(((bb[2] - bb[0]) * (bb[3] - bb[1])) / 150));
    const X = [], Z = [], raw = [];
    const see = (x, z) => {
      const g = geo.elevation(x, z);
      if (g == null || Number.isNaN(g)) return;
      X.push(x);
      Z.push(z);
      raw.push(g);
    };
    for (let z = bb[1] + step / 2; z < bb[3]; z += step) {
      crossings(p, z, xs);
      for (let q = 0; q + 1 < xs.length; q += 2) for (let x = xs[q] + step / 2; x < xs[q + 1]; x += step) see(x, z);
    }
    if (raw.length < 8) for (let k = 0; k < p.length; k += 2) see(p[k], p[k + 1]);
    if (raw.length < 3) continue;
    let far = Infinity;
    for (let k = 0; k < p.length; k += 2) far = Math.min(far, field.routeDistance(p[k], p[k + 1]));
    if (far > AWAY) {
      // (from one end to the other, without what sticks out: an island, a bank)
      const tilted = (v) => {
        const l = v.slice().sort((a, b) => a - b), fall = (l[Math.floor(l.length * 0.8)] - l[Math.floor(l.length * 0.2)]) / 0.6;
        return fall > TILT && fall > SLOPE * long;
      };
      if (tilted(raw) || (long < 1000 && tilted(raw.map((g, i) => g + field.shift(X[i], Z[i]))))) keep.pop();
      continue;
    }
    // how the ground falls along its longer way
    const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length, mx = mean(X), mz = mean(Z), mg = mean(raw), of = (A, a, B, b) => mean(A.map((v, i) => (v - a) * (B[i] - b)));
    const xx = of(X, mx, X, mx), xz = of(X, mx, Z, mz), zz = of(Z, mz, Z, mz), way = 0.5 * Math.atan2(2 * xz, xx - zz), c = Math.cos(way), s = Math.sin(way);
    const along = xx * c * c + 2 * xz * c * s + zz * s * s, across = Math.max(0.1, xx + zz - along), g = of(X, mx, raw, mg) * c + of(Z, mz, raw, mg) * s, fall = Math.abs(g / along);
    if (!(fall > SLOPE && fall * Math.sqrt(12 * along) > TILT && along > 12 * across && g * g > 0.7 * along * of(raw, mg, raw, mg))) continue;
    if (riverWidth(w) > 60) keep.pop();
    else w.kind = 'r';
  }
  geo.water = keep;
}

// --------------------------------------------------------------- rivers ---
export const NARROW = 12; // a stream narrower than that has a bed of its own (torrents.js) (m)

// Mean width of a river: a long thin shape, twice its area over its perimeter.
export function riverWidth(w) {
  if (w.width == null) {
    let area = 0, per = 0;
    for (let p = w.pts, n = p.length, k = 0; k < n; k += 2) {
      const j = (k + 2) % n;
      area += p[k] * p[j + 1] - p[j] * p[k + 1];
      per += Math.hypot(p[j] - p[k], p[j + 1] - p[k + 1]);
    }
    w.width = Math.abs(area) / Math.max(per, 1e-6);
  }
  return w.width;
}

// The triangles of an outline (three by three in T, points in p), turned until
// each of them joins points close to one another (Delaunay): a long one, along
// a river that goes down, would stand up like a wall of water. Gives the
// triangles on both sides of each side, by its two ends. (a job)
function* closeTriangles(T, p) {
  const K = p.length / 2, edges = new Map(), key = (a, b) => (a < b ? a * K + b : b * K + a), n = T.length / 3, stack = [];
  const link = (a, b, t) => {
    const k = key(a, b), e = edges.get(k);
    if (e === undefined) edges.set(k, [t, -1]);
    else e[1] = t;
  };
  const move = (a, b, from, to) => {
    const e = edges.get(key(a, b));
    if (!e) return;
    if (e[0] === from) e[0] = to;
    else if (e[1] === from) e[1] = to;
  };
  const turn = (a, b, c) => (p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[b * 2 + 1] - p[a * 2 + 1]) * (p[c * 2] - p[a * 2]);
  for (let t = 0; t < n; t++) {
    const o = t * 3;
    // (all of them the same way round)
    if (turn(T[o], T[o + 1], T[o + 2]) < 0) [T[o + 1], T[o + 2]] = [T[o + 2], T[o + 1]];
    for (let q = 0; q < 3; q++) link(T[o + q], T[o + ((q + 1) % 3)], t);
  }
  yield;
  for (const [k, e] of edges) if (e[1] >= 0) stack.push(k);
  for (let work = 0, most = n * 60; stack.length && work < most; work++) {
    if (work % 1500 === 1499) yield;
    const k = stack.pop(), e = edges.get(k);
    if (!e || e[1] < 0) continue;
    const [s, t] = e, i = Math.floor(k / K), j = k - i * K;
    // the four points around this side: a, d, b, c
    let q = 0;
    while (q < 3 && !((T[s * 3 + q] === i && T[s * 3 + ((q + 1) % 3)] === j) || (T[s * 3 + q] === j && T[s * 3 + ((q + 1) % 3)] === i))) q++;
    if (q === 3) continue;
    const a = T[s * 3 + q], b = T[s * 3 + ((q + 1) % 3)], c = T[s * 3 + ((q + 2) % 3)];
    let d = -1;
    for (let r = 0; r < 3; r++) if (T[t * 3 + r] !== a && T[t * 3 + r] !== b) d = T[t * 3 + r];
    if (d < 0 || d === c) continue;
    const cax = p[a * 2] - p[c * 2], caz = p[a * 2 + 1] - p[c * 2 + 1], cbx = p[b * 2] - p[c * 2], cbz = p[b * 2 + 1] - p[c * 2 + 1];
    const dax = p[a * 2] - p[d * 2], daz = p[a * 2 + 1] - p[d * 2 + 1], dbx = p[b * 2] - p[d * 2], dbz = p[b * 2 + 1] - p[d * 2 + 1];
    // (the sine of the two angles that face it, added up)
    const cs = cax * cbx + caz * cbz, ds = dax * dbx + daz * dbz, sc = Math.abs(cax * cbz - caz * cbx), sd = Math.abs(dax * dbz - daz * dbx);
    if (sc * ds + cs * sd > -1e-6 * (Math.abs(cs * ds) + 1e-6)) continue;
    if (turn(c, a, d) <= 1e-7 || turn(d, b, c) <= 1e-7 || edges.has(key(c, d))) continue;
    edges.delete(k);
    T[s * 3] = c;
    T[s * 3 + 1] = a;
    T[s * 3 + 2] = d;
    T[t * 3] = d;
    T[t * 3 + 1] = b;
    T[t * 3 + 2] = c;
    edges.set(key(c, d), [s, t]);
    move(a, d, t, s);
    move(b, c, s, t);
    stack.push(key(c, a), key(a, d), key(d, b), key(b, c));
  }
  return (a, b) => edges.get(key(a, b));
}

// Values that never go up, the closest ones to v (those in a row that do are
// replaced by their mean).
function goingDown(v) {
  const mean = [], size = [];
  for (let i = 0; i < v.length; i++) {
    let s = v[i], n = 1;
    while (mean.length && mean[mean.length - 1] < s / n) {
      const q = size.pop();
      s += mean.pop() * q;
      n += q;
    }
    mean.push(s / n);
    size.push(n);
  }
  let i = 0;
  mean.forEach((y, k) => {
    for (let q = 0; q < size[k]; q++) v[i++] = y;
  });
  return v;
}

// v smoothed over `s` places (its ends go on, level).
function evenOut(v, s) {
  const r = Math.ceil(s * 2.5), n = v.length, w = [], out = new Float32Array(n);
  for (let q = -r; q <= r; q++) w.push(Math.exp((-0.5 * q * q) / (s * s)));
  const all = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    let y = 0;
    for (let q = -r; q <= r; q++) y += w[q + r] * v[Math.min(n - 1, Math.max(0, i + q))];
    out[i] = y / all;
  }
  return out;
}

const STEP = 6; // the profile of a river: a height every so many metres

// A wide river ready to be drawn: its outline cut into sides of 10 m at most
// (pts), the triangles between them (tris) and, at each point, the direction of
// the current (flow), the height of the water (ys), its slope, and where it is
// in the current (run: metres to the right of its middle, seconds down it at
// 1 m/s where it is calm: it runs faster where it slopes). They come
// from its profile: from triangle to triangle, down its whole length, the
// relief half-way between the banks, that a river never climbs. (Its two banks
// have the same water; an arm has a profile of its own, from where it leaves.)
export function* riverShape(field, w) {
  // (once: the tiles and the water that want it carry it on in turn)
  w.making ??= shapeOf(field, w);
  while (!w.flow && w.making && !w.making.next().done) yield;
  w.making = null;
  return w;
}

function* shapeOf(field, w) {
  const src = w.pts, cut = [];
  const width = riverWidth(w);
  for (let n = src.length, k = 0; k < n; k += 2) {
    const j = (k + 2) % n, dx = src[j] - src[k], dz = src[j + 1] - src[k + 1], len = Math.hypot(dx, dz);
    const c = Math.max(1, Math.ceil(len / 10));
    for (let i = 0; i < c; i++) cut.push(src[k] + (dx * i) / c, src[k + 1] + (dz * i) / c);
  }
  yield;
  const p = Float32Array.from(cut), m = p.length / 2, contour = [];
  const R = Math.max(18, Math.min(60, width * 3));
  const hash = new Map();
  for (let k = 0; k < m; k++) {
    contour.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
    const key = Math.floor(p[k * 2] / R) * 1e6 + Math.floor(p[k * 2 + 1] / R);
    let c = hash.get(key);
    if (!c) hash.set(key, (c = []));
    c.push(k);
  }
  let T = [];
  try {
    T = THREE.ShapeUtils.triangulateShape(contour, []).flat();
  } catch {
    // (an outline that crosses itself: no triangles, no water)
  }
  yield;
  const facing = yield* closeTriangles(T, p), n = T.length / 3;
  yield;
  // ---- the relief: a river lies in its bed, lower than the land around (the
  // relief of the map is too coarse to show it)...
  const low = 0.55 + Math.min(0.6, width * 0.02);
  const h = (x, z) => field.height(x, z, null, true), over = bridgesOf(field).filter((q) => q.main);
  const bed = (a, b) => {
    const x = (p[a * 2] + p[b * 2]) / 2, z = (p[a * 2 + 1] + p[b * 2 + 1]) / 2, dx = (p[b * 2] - p[a * 2]) * 0.22, dz = (p[b * 2 + 1] - p[a * 2 + 1]) * 0.22;
    return Math.min(h(x, z), h(x + dx, z + dz), h(x - dx, z - dz)) - low;
  };
  // (the lower of its two banks)
  const bank = (a, b) => {
    const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], k = 4 / Math.max(4, Math.hypot(dx, dz));
    return Math.min(h(p[a * 2] - dx * k, p[a * 2 + 1] - dz * k), h(p[b * 2] + dx * k, p[b * 2 + 1] + dz * k));
  };
  // ... and lower than the route beside it or over it, wherever the GPS put it
  const roof = (x, z) => {
    if (field.routeDistance(x, z) > field.cs * 1.6 + 60) return Infinity;
    const q = field.roadQuery(x, z, 48);
    if (!q) return Infinity;
    const under = over.some((o) => x > o.box[0] - 14 && x < o.box[2] + 14 && z > o.box[1] - 14 && z < o.box[3] + 14);
    return q.y - (under ? 2.3 : 1.25) + Math.max(0, q.d - 14) * 0.05;
  };
  // ---- the ways through the triangles, the longest first
  const ys = new Float32Array(m).fill(NaN), slope = new Float32Array(m), flow = new Float32Array(m * 2), run = new Float32Array(m * 2), seen = new Uint8Array(n);
  const mx = (t) => (p[T[t * 3] * 2] + p[T[t * 3 + 1] * 2] + p[T[t * 3 + 2] * 2]) / 3, mz = (t) => (p[T[t * 3] * 2 + 1] + p[T[t * 3 + 1] * 2 + 1] + p[T[t * 3 + 2] * 2 + 1]) / 3;
  const beyond = (t, q) => {
    const e = facing(T[t * 3 + q], T[t * 3 + ((q + 1) % 3)]);
    return !e ? -1 : e[0] === t ? e[1] : e[0];
  };
  // everything that can be reached from the triangle t by those not seen yet:
  // how far each is and from which one it is reached; the last: the farthest
  const reach = function* (t) {
    const from = new Map([[t, -1]]), far = new Map([[t, 0]]), list = [t];
    let end = t;
    for (let i = 0; i < list.length; i++) {
      if (i % 600 === 599) yield;
      const a = list[i], ax = mx(a), az = mz(a);
      for (let q = 0; q < 3; q++) {
        const b = beyond(a, q);
        if (b < 0 || seen[b] || from.has(b)) continue;
        from.set(b, a);
        far.set(b, far.get(a) + Math.hypot(mx(b) - ax, mz(b) - az));
        if (far.get(b) > far.get(end)) end = b;
        list.push(b);
      }
    }
    return { from, far, list, end };
  };
  // the profile of the way that leads to the triangle `end` (y0, v0: the height
  // of the water it leaves, and its place in the current)
  const follow = function* (from, end, y0 = null, v0 = 0) {
    const way = [];
    for (let t = end; t >= 0; t = from.get(t)) way.push(t);
    way.reverse();
    // the sides it crosses, from bank to bank
    const A = [], S = [];
    let s = 0, ox = 0, oz = 0;
    for (let i = 0; i + 1 < way.length; i++) {
      const t = way[i], q = [0, 1, 2].find((k) => beyond(t, k) === way[i + 1]), a = T[t * 3 + q], b = T[t * 3 + ((q + 1) % 3)], x = (p[a * 2] + p[b * 2]) / 2, z = (p[a * 2 + 1] + p[b * 2 + 1]) / 2;
      if (i) s += Math.hypot(x - ox, z - oz);
      A.push(a, b);
      S.push(s);
      ox = x;
      oz = z;
    }
    for (const t of way) seen[t] = 1;
    if (!S.length) return;
    // a height every STEP metres
    const N = Math.max(2, Math.ceil(s / STEP) + 1), raw = new Float32Array(N).fill(NaN), edge = new Float32Array(N).fill(NaN), cap = new Float32Array(N).fill(Infinity), X = new Float32Array(N).fill(NaN), Z = new Float32Array(N);
    for (let i = 0; i < S.length; i++) {
      if (i % 48 === 47) yield;
      const k = Math.min(N - 1, Math.round(S[i] / STEP)), a = A[i * 2], b = A[i * 2 + 1], x = (p[a * 2] + p[b * 2]) / 2, z = (p[a * 2 + 1] + p[b * 2 + 1]) / 2;
      let y = bed(a, b);
      if (!(raw[k] <= y)) raw[k] = y;
      if (!(edge[k] <= (y = bank(a, b)))) edge[k] = y;
      if (Number.isNaN(X[k])) {
        X[k] = x;
        Z[k] = z;
      }
      cap[k] = Math.min(cap[k], roof(p[a * 2], p[a * 2 + 1]), roof(p[b * 2], p[b * 2 + 1]), roof(x, z));
    }
    // (the gaps between them)
    for (const [v, w] of [[raw, edge], [X, Z]]) {
      let last = v.findIndex((y) => !Number.isNaN(y));
      for (let i = 0; i < last; i++) [v, w].forEach((u) => u && (u[i] = u[last]));
      for (let i = last + 1; i < N; i++) {
        if (Number.isNaN(v[i])) continue;
        for (let k = last + 1; k < i; k++) for (const u of [v, w]) if (u) u[k] = u[last] + ((u[i] - u[last]) * (k - last)) / (i - last);
        last = i;
      }
      for (let i = last + 1; i < N; i++) [v, w].forEach((u) => u && (u[i] = u[last]));
    }
    yield;
    // (which way is down)
    let c = 0;
    for (let i = 0; i < N; i++) c += raw[i] * (i - (N - 1) / 2);
    const down = y0 == null ? c < 0 : raw.reduce((a, b) => a + b, 0) / N < y0 - 1;
    // the lower part of what is around each place: the bed rather than a bridge
    // or the trees; then always down, then without steps
    const near = [], under = (u, r) => u.map((_, i) => {
      near.length = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(N - 1, i + r); k++) near.push(u[k]);
      near.sort((a, b) => a - b);
      return near[Math.floor(near.length * 0.3)];
    });
    const v = under(raw, 8);
    if (!down) v.reverse();
    goingDown(v);
    if (!down) v.reverse();
    let Y = evenOut(v, 8);
    // (the relief has bumps and hollows of its own: not a trench through the
    // ones, nor a dam across the others. It shows a wide river well: that one
    // stays close to it, under its banks)
    const lo = evenOut(raw, 5), hi = evenOut(under(edge, 3), 4), big = Math.max(0, Math.min(1, (width - 20) / 30)), up = 0.4 - 0.9 * big, dip = 2.4 - 1.6 * big;
    for (let i = 0; i < N; i++) Y[i] = Math.min(hi[i] + up, Math.max(lo[i] - dip, Y[i]));
    Y = evenOut(Y, 4);
    for (let i = 0; i < N; i++) Y[i] = Math.min(Y[i], hi[i] + up + 0.1);
    if (y0 != null) for (let i = 0; i < N; i++) {
      const y = down ? Math.min(Y[i], y0) : Math.max(Y[i], y0), t = Math.min(1, (i * STEP) / 60);
      Y[i] = y0 + (y - y0) * t * t * (3 - 2 * t);
    }
    // under the roads; it comes back to its height little by little
    for (let i = 1; i < N; i++) cap[i] = Math.min(cap[i], cap[i - 1] + 0.006 * STEP);
    for (let i = N - 2; i >= 0; i--) cap[i] = Math.min(cap[i], cap[i + 1] + 0.006 * STEP);
    for (let i = 0; i < N; i++) Y[i] = Math.min(Y[i], cap[i]);
    Y = evenOut(Y, 2);
    for (let i = 0; i < N; i++) Y[i] = Math.min(Y[i], cap[i]);
    yield;
    // (its middle, and how long the water takes to come here)
    const mx = evenOut(X, 2), mz = evenOut(Z, 2), V = new Float32Array(N), way1 = down ? 1 : -1, tilt = (i) => Math.max(0, (Y[Math.max(0, i - 2)] - Y[Math.min(N - 1, i + 2)]) * way1) / (4 * STEP);
    V[0] = v0;
    for (let i = 1; i < N; i++) V[i] = V[i - 1] + (way1 * STEP) / (1 + 28 * Math.min(0.05, tilt(i)));
    // ---- at the points it goes by
    const sum = new Map();
    for (let i = 0; i < S.length; i++) {
      for (const k of [A[i * 2], A[i * 2 + 1]]) {
        const q = sum.get(k);
        if (q) (q[0] += S[i]), q[1]++;
        else sum.set(k, [S[i], 1]);
      }
    }
    const read = (v, f) => {
      const i = Math.min(N - 2, Math.max(0, Math.floor(f)));
      return v[i] + (v[i + 1] - v[i]) * Math.min(1, Math.max(0, f - i));
    };
    for (const [k, [a, c]] of sum) {
      if (!Number.isNaN(ys[k])) continue;
      const f = a / c / STEP;
      ys[k] = read(Y, f);
      slope[k] = Math.max(0, (read(Y, f - 2) - read(Y, f + 2)) * way1) / (4 * STEP);
      const dx = (read(X, f + 3) - read(X, f - 3)) * way1, dz = (read(Z, f + 3) - read(Z, f - 3)) * way1, l = Math.hypot(dx, dz);
      const fx = l > 1e-3 ? dx / l : 1, fz = l > 1e-3 ? dz / l : 0;
      flow[k * 2] = fx;
      flow[k * 2 + 1] = fz;
      run[k * 2] = (p[k * 2 + 1] - read(mz, f)) * fx - (p[k * 2] - read(mx, f)) * fz;
      run[k * 2 + 1] = read(V, f);
    }
  };
  // (the point k has the water of the point e, on its side)
  const like = (k, e) => {
    ys[k] = ys[e];
    slope[k] = slope[e];
    const fx = (flow[k * 2] = flow[e * 2]), fz = (flow[k * 2 + 1] = flow[e * 2 + 1]), dx = p[k * 2] - p[e * 2], dz = p[k * 2 + 1] - p[e * 2 + 1];
    run[k * 2] = run[e * 2] + dz * fx - dx * fz;
    run[k * 2 + 1] = run[e * 2 + 1] + dx * fx + dz * fz;
  };
  for (let t = 0; t < n; t++) {
    if (seen[t]) continue;
    const a = yield* reach(t), b = yield* reach(a.end);
    yield* follow(b.from, b.end);
    // what is left on its sides: an arm, or a bulge of the bank (level with it)
    for (let again = true, turn = 0; again && turn < 40; turn++) {
      again = false;
      for (const s of b.list) {
        if (!seen[s]) continue;
        for (let q = 0; q < 3; q++) {
          const c = beyond(s, q);
          if (c < 0 || seen[c]) continue;
          const i = T[s * 3 + q], j = T[s * 3 + ((q + 1) % 3)], g = yield* reach(c);
          if (g.far.get(g.end) > Math.max(70, width * 2.5) && !Number.isNaN(ys[i] + ys[j])) {
            seen[s] = 1;
            const from = g.from;
            from.set(c, s);
            from.set(s, -1);
            yield* follow(from, g.end, (ys[i] + ys[j]) / 2, (run[i * 2 + 1] + run[j * 2 + 1]) / 2);
            again = true;
          } else {
            for (const u of g.list) {
              seen[u] = 1;
              for (let r = 0; r < 3; r++) {
                const k = T[u * 3 + r], e = Number.isNaN(ys[i]) ? j : i;
                if (!Number.isNaN(ys[k]) || Number.isNaN(ys[e])) continue;
                like(k, e);
              }
            }
          }
        }
      }
    }
  }
  yield;
  // (a point no triangle has: like the one before it)
  for (let k = 0, e = ys.findIndex((y) => !Number.isNaN(y)); k < m && e >= 0; k++) {
    if (Number.isNaN(ys[k])) like(k, e);
    else e = k;
  }
  if (Number.isNaN(ys[0])) for (let k = 0; k < m; k++) ys[k] = h(p[k * 2], p[k * 2 + 1]) - low;
  // (all of it at once: nobody sees it half made)
  return Object.assign(w, { pts: p, R, hash, flow, ys, slope, run, tris: T });
}

// Height of a river's surface at (x, z), from the nearest points of its banks.
export function riverY(w, x, z) {
  const p = w.pts, R = w.R, ci = Math.floor(x / R), cj = Math.floor(z / R);
  let s = 0, y = 0;
  // (in the middle of a very wide one the banks are farther)
  for (let r = 1; r < 6 && !(s > 0); r++) for (let a = ci - r; a <= ci + r; a++) for (let b = cj - r; b <= cj + r; b++) {
    const c = w.hash.get(a * 1e6 + b);
    if (!c) continue;
    for (const j of c) {
      const dx = p[j * 2] - x, dz = p[j * 2 + 1] - z, d = dx * dx + dz * dz + 1, q = 1 / (d * d);
      s += q;
      y += q * w.ys[j];
    }
  }
  return s > 0 ? y / s : null;
}

// ----------------------------------------------------------- the ground ---
// The ground under the rivers and lakes: below the surface, deeper away from
// the shore, whatever the coarse relief or the embankment of a road next to
// it say (else the water is torn by patches of ground).
// `hs`: heights on a grid of W x W points, every `sp` metres from (gx, gz);
// `ds`: how far the route is from each point: the banks are shaped too, see
// shores.js (null: a coarse grid, `drop` metres lower, where only the lakes and
// the widest rivers count).
export function* digWater(field, hs, ds, gx, gz, W, sp, drop = 0) {
  const geo = field.geo;
  if (!geo || !geo.water || !geo.water.length) return;
  if (ds) return void (yield* digBanks(field, hs, gx, gz, W, sp));
  const ex = gx + sp * (W - 1), ez = gz + sp * (W - 1), xs = [];
  for (const w of geo.water) {
    const bb = waterBox(w);
    if (bb[2] < gx || bb[0] > ex || bb[3] < gz || bb[1] > ez) continue;
    const river = w.kind !== 'l';
    if (river && riverWidth(w) < 60) continue;
    yield;
    if (river) yield* riverShape(field, w);
    const level = river ? 0 : lakeLevel(field, w);
    for (let r = Math.max(0, Math.ceil((bb[1] - gz) / sp)); r <= Math.min(W - 1, Math.floor((bb[3] - gz) / sp)); r++) {
      crossings(w.pts, gz + r * sp, xs);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        for (let c = Math.max(0, Math.ceil((xs[q] - gx) / sp)); c <= Math.min(W - 1, Math.floor((xs[q + 1] - gx) / sp)); c++) {
          const i = r * W + c, x = gx + c * sp, z = gz + r * sp;
          if (river) {
            const y = riverY(w, x, z);
            if (y != null) hs[i] = Math.min(hs[i], y - 2 - drop / 2);
            continue;
          }
          // (an island, well inside the lake, stays)
          if (hs[i] + drop > level + 1.5 && x - xs[q] > 1.5 * sp && xs[q + 1] - x > 1.5 * sp && geo.elevation(x, z) > w.raw + 1.5 && islandAt(field, w, x, z)) continue;
          hs[i] = Math.min(hs[i], level - 2 - drop / 2);
        }
      }
    }
  }
}
