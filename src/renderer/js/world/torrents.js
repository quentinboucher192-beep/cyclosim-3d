// Mountain streams (narrower than NARROW). The map only gives an outline and
// the relief is too coarse to show a bed: here the axis of the stream is
// found, then a bed is dug along it, with its banks, pools, small steps and
// waterfalls; the water, the falls and the boulders are laid in it.
import * as THREE from 'three';
import { mulberry32, Noise2D } from './noise.js';
import { ROAD_HALF } from './terrain.js';
import { waterBox, crossings, riverWidth, NARROW } from './waterways.js';
import { fineBanks, digAlong } from './shores.js';
import { atOnce } from './slices.js';

const GRID = 5; // squares of the ground (m)
const FINE = 8; // those crossed by a bed are cut 8 x 8 (4 x 4 away from the route)
export const REACH = 520; // farther from the route a stream stays a simple ribbon (m)
const FALL = 1.4; // a higher step is a waterfall (m)
const DEEP = 2.5; // deepest bed (m)
const FULL = 1; // a deeper hollow is not filled: the stream stays on the ground (m)

const nz = new Noise2D(4711);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;

// Mean over a sliding window of 2 r + 1 values, three times over (nearly a
// Gaussian).
function blur(v, r, times = 3) {
  const n = v.length;
  let a = v, b = new Float32Array(n);
  for (let k = 0; k < times; k++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += a[clamp(i, 0, n - 1)];
    for (let i = 0; i < n; i++) {
      b[i] = s / (2 * r + 1);
      s += a[Math.min(n - 1, i + r + 1)] - a[Math.max(0, i - r)];
    }
    a = b;
    b = new Float32Array(n);
  }
  return a;
}

// ------------------------------------------------------------- the axis ---
const key = (i, j) => i * 1048576 + j;
const STEP8 = [1, 0, 1, 1, 0, 1, -1, 1, -1, 0, -1, -1, 0, -1, 1, -1]; // (odd ones: diagonals)

// The cells of c metres inside an outline, near the route. (These are jobs,
// see slices.js.)
function* cellsOf(field, w, c) {
  const p = w.pts, bb = waterBox(w), xs = [], X = [], Z = [], at = new Map();
  let rows = 0;
  for (let j = Math.floor(bb[1] / c); j <= Math.ceil(bb[3] / c); j++) {
    if (++rows % 8 === 0) yield;
    crossings(p, (j + 0.5) * c, xs);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      for (let i = Math.ceil(xs[q] / c - 0.5); (i + 0.5) * c < xs[q + 1]; i++) {
        if (field.routeDistance((i + 0.5) * c, (j + 0.5) * c) > REACH) continue;
        at.set(key(i, j), X.length);
        X.push(i);
        Z.push(j);
      }
    }
  }
  const n = X.length, nb = new Int32Array(n * 8).fill(-1);
  for (let k = 0; k < n; k++) {
    if (k % 1000 === 0) yield;
    for (let q = 0; q < 8; q++) {
      const o = at.get(key(X[k] + STEP8[q * 2], Z[k] + STEP8[q * 2 + 1]));
      if (o != null) nb[k * 8 + q] = o;
    }
  }
  return { c, X, Z, at, nb, n };
}

// How far each cell is from one of them, going through the water (tenths of
// a cell); returns the farthest.
function* spread(C, alive, from, D) {
  D.fill(1e9);
  const B = Array.from({ length: 16 }, () => []);
  D[from] = 0;
  B[0].push(from);
  let left = 1, last = from, seen = 0;
  for (let d = 0; left; d++) {
    const b = B[d & 15];
    while (b.length) {
      const k = b.pop();
      left--;
      if (++seen % 4000 === 0) yield;
      if (D[k] !== d) continue;
      last = k;
      for (let q = 0; q < 8; q++) {
        const o = C.nb[k * 8 + q];
        if (o < 0 || !alive[o]) continue;
        const e = d + (q & 1 ? 14 : 10);
        if (e < D[o]) {
          D[o] = e;
          B[e & 15].push(o);
          left++;
        }
      }
    }
  }
  return last;
}

// A line of points every `step` metres.
function resample(x, z, step) {
  const X = [x[0]], Z = [z[0]];
  let left = step;
  for (let i = 1; i < x.length; i++) {
    let ax = x[i - 1], az = z[i - 1], l = Math.hypot(x[i] - ax, z[i] - az);
    while (l >= left) {
      const t = left / l;
      ax += (x[i] - ax) * t;
      az += (z[i] - az) * t;
      l -= left;
      X.push(ax);
      Z.push(az);
      left = step;
    }
    left -= l;
  }
  return [Float32Array.from(X), Float32Array.from(Z)];
}

function tangents(x, z, r) {
  const n = x.length, tx = new Float32Array(n), tz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - r), b = Math.min(n - 1, i + r), l = Math.hypot(x[b] - x[a], z[b] - z[a]) || 1;
    tx[i] = (x[b] - x[a]) / l;
    tz[i] = (z[b] - z[a]) / l;
  }
  return [tx, tz];
}

// The axes of a stream: half-way between its banks, a point every metre, and
// half its width there. A stream that forks gives several.
function* axesOf(field, w) {
  const C = yield* cellsOf(field, w, w.width < 5 ? 0.75 : 1), out = [];
  if (C.n < 12) return out;
  const c = C.c, alive = new Uint8Array(C.n).fill(1), D = new Int32Array(C.n);
  const inside = (x, z) => C.at.has(key(Math.floor(x / c), Math.floor(z / c)));
  for (let seed = 0; seed < C.n; seed++) {
    if (!alive[seed]) continue;
    yield;
    const a = yield* spread(C, alive, seed, D);
    yield;
    const b = yield* spread(C, alive, a, D), comp = [];
    yield;
    for (let k = 0; k < C.n; k++) if (alive[k] && D[k] < 1e9) comp.push(k);
    const len = (D[b] / 10) * c;
    if (len < 10 || comp.length * c * c < 20) {
      for (const k of comp) alive[k] = 0;
      continue;
    }
    // the shortest way through the water from one end to the other...
    yield;
    let x = [], z = [];
    for (let k = b; ; ) {
      x.push((C.X[k] + 0.5) * c);
      z.push((C.Z[k] + 0.5) * c);
      if (D[k] === 0) break;
      let o = k;
      for (let q = 0; q < 8; q++) {
        const m = C.nb[k * 8 + q];
        if (m >= 0 && alive[m] && D[m] < D[o]) o = m;
      }
      k = o;
    }
    // ... brought to the middle
    let hw = null;
    yield;
    [x, z] = resample(x, z, 1);
    for (let pass = 0; pass < 3; pass++) {
      yield;
      const r = pass < 2 ? 3 : 2;
      x = blur(x, r);
      yield;
      z = blur(z, r);
      yield;
      [x, z] = resample(x, z, 1);
      yield;
      const n = x.length, [tx, tz] = tangents(x, z, 3);
      hw = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        if (i % 150 === 149) yield;
        const nx = -tz[i], nzz = tx[i];
        let l = 0, m = 0;
        while (l < 16 && inside(x[i] - nx * (l + 0.35), z[i] - nzz * (l + 0.35))) l += 0.35;
        while (m < 16 && inside(x[i] + nx * (m + 0.35), z[i] + nzz * (m + 0.35))) m += 0.35;
        hw[i] = (l + m) / 2;
        const s = clamp((m - l) / 2, -4, 4);
        x[i] += nx * s;
        z[i] += nzz * s;
      }
    }
    yield;
    x = blur(x, 1, 1);
    z = blur(z, 1, 1);
    const mid = Float32Array.from(hw).sort()[hw.length >> 1];
    for (let i = 0; i < hw.length; i++) hw[i] = clamp(hw[i], 0.8, Math.max(1, mid * 1.6));
    hw = blur(hw, 2);
    // what this axis accounts for
    for (let i = 0; i < x.length; i++) {
      if (i % 50 === 49) yield;
      const R = hw[i] + 1.8, q = Math.ceil(R / c), ci = Math.floor(x[i] / c), cj = Math.floor(z[i] / c);
      for (let u = -q; u <= q; u++) {
        for (let v = -q; v <= q; v++) {
          if (u * u + v * v > (R / c) ** 2) continue;
          const o = C.at.get(key(ci + u, cj + v));
          if (o != null) alive[o] = 0;
        }
      }
    }
    alive[a] = alive[b] = alive[seed] = 0;
    if (x.length > 8) out.push({ x, z, hw });
    if (out.length > 60) break;
  }
  return out;
}

// The way from one end of a stream to the other can go down a valley and up the
// next one, where two streams meet: it is cut there, both run down to that place.
// So it is where a long hill of the relief stands in its way. Gives the ends of
// the pieces. (the ground across it is looked up here, for Reach.of too: nodes)
const LEG = 8; // (m)
function* piecesAlong(field, { x, z, hw }, nodes) {
  const n = x.length, [tx, tz] = tangents(x, z, 2), G = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i % 24 === 0) yield;
    G[i] = Infinity;
    for (const t of [-hw[i] - 6, -hw[i], 0, hw[i], hw[i] + 6]) {
      const h = meshHeight(field, nodes, x[i] - tz[i] * t, z[i] + tx[i] * t);
      if (Math.abs(t) <= hw[i]) G[i] = Math.min(G[i], h);
    }
  }
  const g = blur(G, 2).filter((_, i) => i % LEG === 0);
  // how much there is to dig for the water to run from a to b (m2)
  const dig = (a, b) => {
    let s = 0;
    for (let i = a, m = Infinity, d = a < b ? 1 : -1; i !== b + d; i += d) s += g[i] - (m = Math.min(m, g[i]));
    return s * LEG;
  };
  const cuts = [0], todo = [[0, g.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), whole = Math.min(dig(a, b), dig(b, a));
    let gain = 0, at = 0;
    if (whole > 120) {
      for (let v = a + 2; v < b - 1; v++) {
        if (v % 64 === 0) yield;
        const meet = whole - dig(a, v) - dig(b, v) - 120, part = Math.min(v - a, b - v) * LEG < 150 ? 0 : whole - dig(v, a) - dig(v, b) - 1500;
        if (meet > gain) (gain = meet), (at = v);
        if (part > gain) (gain = part), (at = v);
      }
    }
    // (the last of the list first: from one end to the other)
    if (at) todo.push([at, b], [a, at]);
    else cuts.push(todo.length ? b * LEG : n - 1);
  }
  return cuts;
}

// ---------------------------------------------------------- the profile ---
// One reach of a stream, from its top (s = 0) down.
class Reach {
  // Most of the time goes into the heights of the ground: they have been looked
  // up first, little by little (nodes: see piecesAlong).
  static *of(field, axis, seed, nodes) {
    const r = new Reach(field, seed, nodes);
    yield* r._shape(axis);
    return r;
  }

  constructor(field, seed, nodes) {
    this.field = field;
    this.seed = seed;
    this.ground = (px, pz) => meshHeight(field, nodes, px, pz);
  }

  *_shape(axis) {
    const { field, seed } = this;
    let { x, z, hw } = axis;
    const n = (this.n = x.length);
    yield;
    let up = 0;
    for (let i = 0; i < n >> 2; i++) up += this.ground(x[i], z[i]) - this.ground(x[n - 1 - i], z[n - 1 - i]);
    if (up < 0) {
      x = x.slice().reverse();
      z = z.slice().reverse();
      hw = hw.slice().reverse();
    }
    this.x = x;
    this.z = z;
    this.hw = hw;
    [this.tx, this.tz] = tangents(x, z, 2);
    this.len = n - 1;
    // ---- the ground across it, and how steep its sides are
    const T = new Float32Array(n), sl = [new Float32Array(n), new Float32Array(n)], fill = new Uint8Array(n), cap = new Float32Array(n).fill(Infinity);
    for (let i = 0; i < n; i++) {
      if (i % 200 === 0) yield;
      const nx = -this.tz[i], nzz = this.tx[i], a = hw[i];
      const g = (t) => this.ground(x[i] + nx * t, z[i] + nzz * t);
      const l = g(-a), r = g(a);
      T[i] = Math.min(l, r, g(0)) - 0.35;
      sl[0][i] = Math.max(1, (g(-a - 6) - l) / 6 + 0.8);
      sl[1][i] = Math.max(1, (g(a + 6) - r) / 6 + 0.8);
      // (the stream passes under the embankment of the route)
      if (field.routeDistance(x[i], z[i]) < 60) {
        const q = field.roadQuery(x[i], z[i], 26);
        if (q && q.d < a + 9) fill[i] = 1;
        // (and never over it, wherever the GPS put it)
        if (q) cap[i] = q.y - 0.75 + Math.max(0, q.d - a - 5) * 0.35;
      }
    }
    for (let i = 0; i < n; i++) {
      if (!fill[i]) continue;
      let j = i;
      while (j < n && fill[j]) j++;
      // (a stream that runs along the route keeps to the ground it has)
      if (j - i < 60) {
        const a = i ? T[i - 1] : j < n ? T[j] : T[i], b = j < n ? T[j] : a;
        for (let k = i; k < j; k++) T[k] = Math.min(T[k], mix(a, b, (k - i + 1) / (j - i + 1)));
      }
      i = j;
    }
    yield;
    this.bank = [blur(sl[0], 4), blur(sl[1], 4)];
    yield;
    // ---- the water always goes down: the hollows of the relief are filled so
    // that no bed is dug deeper than DEEP
    const g = blur(T, 2), y = g.slice();
    for (let i = n - 1, m = -Infinity; i >= 0; i--) {
      m = Math.max(m, y[i]);
      y[i] = Math.max(y[i], m - DEEP);
    }
    for (let i = 0; i < n; i++) y[i] = Math.min(y[i], cap[i], i ? y[i - 1] - 0.002 : Infinity);
    this.y = y;
    this.rnd = mulberry32(seed);
    yield;
    yield* this._pools();
    yield;
    this._T = T.slice(); this._cap = cap.slice(); this._was = this.y.slice();
    yield* this._lower(T, g, cap);
    // ---- how much of the bed the water fills, and where
    this.wide = [new Float32Array(n), new Float32Array(n)];
    this.bar = [new Float32Array(n), new Float32Array(n)];
    this.off = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i % 300 === 0) yield;
      const a = hw[i], q = seed % 977;
      this.off[i] = a * 0.24 * nz.noise(i / 19, q + 0.5);
      for (const k of [0, 1]) {
        this.wide[k][i] = Math.max(0.55, a * clamp(0.68 + 0.36 * nz.noise(i / 9, q + 7.5 + 20 * k) + 0.16 * nz.noise(i / 2.6, q + 3.5 + 20 * k), 0.3, 1.02));
        this.bar[k][i] = clamp(0.7 + 1.4 * nz.noise(i / 11, q + 13.5 + 20 * k), 0.1, 2.2);
      }
    }
    // a fall comes down between two rocks into a wider pool
    for (const p of this.pools) {
      if (!p.fall) continue;
      for (let i = Math.max(0, Math.floor(p.s0 - 5)); i < Math.min(n, p.s0 + 7); i++) {
        const d = i - p.s0, lip = d < 0 ? smooth(-5, 0, d) : 0, pool = d >= 0 ? smooth(7, 1, d) : 0;
        for (const k of [0, 1]) {
          this.wide[k][i] *= mix(1, 0.72, lip) * mix(1, 1.12, pool);
          this.bank[k][i] = Math.max(this.bank[k][i], mix(1, 3.2, Math.max(lip, smooth(7, 3, d))));
          this.bar[k][i] *= 1 - 0.8 * Math.max(lip, pool);
        }
      }
    }
  }

  // Where the water would run on a dam, on a deep hollow filled up to the next
  // hump (FULL), it follows the ground. Then it cuts through the hump, if that
  // makes a gorge; else it goes under it (open: 0) and comes out at its top. And
  // it comes down to the lake or the wide river it ends in, whose banks are dug.
  // All the rest stays as it was. (T, g: the ground along it, raw and even)
  *_lower(T, g, cap) {
    const { n, x, z, y, hw, field } = this, low = y.slice(), a = Math.max(0, n - 30);
    const end = yield* digAlong(field, x, z, a, n, this.ground);
    if (end) console.log('END ' + [Math.round(x[n-1]), Math.round(z[n-1]), n] + ' T ' + Array.from(T.slice(a), (v) => Math.round(v * 10) / 10).join(' ') + ' | dug ' + Array.from(end, (v) => Math.round(v * 10) / 10).join(' '));
    let moved = false;
    if (end && T[n - 1] - end[n - 1 - a] > 1.5) {
      const t = T.slice();
      for (let i = a; i < n; i++) t[i] = Math.min(t[i], end[i - a] - 0.35);
      const e = blur(t, 2);
      for (let i = Math.max(0, a - 6); i < n; i++) if (e[i] < low[i]) (low[i] = e[i]), (moved = true);
    }
    for (let i = 0; i < n; i++) {
      if (!(y[i] > g[i])) continue;
      let j = i, m = 0;
      for (; j < n && y[j] > g[j]; j++) m = Math.max(m, y[j] - g[j]);
      if (m > FULL) {
        for (let k = i; k < j; k++) low[k] = Math.min(low[k], g[k]);
        moved = true;
      }
      i = j;
    }
    if (!moved) return;
    const open = (this.open = new Float32Array(n).fill(1));
    for (let i = 1, gorge = 0; i < n; i++) {
      const was = low[i - 1];
      low[i] = Math.min(low[i], was - 0.002, cap[i]);
      if (i < gorge || g[i] - low[i] < 2 || low[i] > y[i] - 0.01) continue;
      let c = i, j = i;
      for (; j < n && g[j] > was + 2; j++) if (g[j] > g[c]) c = j;
      if (g[c] - was < (j - i < 120 ? 8 : 5)) {
        gorge = j;
        continue;
      }
      if (c - i < 6) continue;
      for (let k = i; k <= c; k++) {
        const up = smooth(c - 24, c, k);
        low[k] = Math.min(mix(was, Math.min(y[c], g[c]), up), cap[k], g[k] - (k < c - 3 ? 1 : 0));
        open[k] = k === c ? 0 : Math.min(open[k], 1 - smooth(i, i + 6, k));
      }
      for (let k = c + 1; k < Math.min(n, c + 7); k++) open[k] = smooth(c, c + 7, k);
      i = c;
    }
    const old = this.pools, P = (this.pools = []), R = mulberry32(this.seed + 7), differs = (i) => Math.abs(low[i] - y[i]) > 0.01;
    this.y = low;
    for (let i = 0; i < n; i++) {
      if (i % 50 === 0) yield;
      if (g[i] - low[i] < 2 || !differs(i)) continue;
      // (no wall where the bed ends)
      for (const q of [0, 1]) {
        const t = (q ? 1 : -1) * (FAR - 1), G = this.ground(x[i] - this.tz[i] * t, z[i] + this.tx[i] * t);
        this.bank[q][i] = clamp((G - low[i] - 0.2) / Math.max(3, FAR - 2.5 - hw[i]), this.bank[q][i], Math.max(5, this.bank[q][i]));
      }
    }
    let o = 0, s = 0;
    for (let i = 0; i < n; i++) {
      if (i % 200 === 0) yield;
      if (!differs(i)) continue;
      let j = i + 1;
      for (let k = j; k < Math.min(n, j + 12); k++) if (differs(k)) j = k + 1;
      const s0 = Math.max(s, i - 10), s1 = Math.min(this.len, j + 1);
      // the steps before it, as they were; then new ones
      for (; o < old.length && old[o].s1 <= s0; o++) P.push(old[o]);
      s = P.length ? P[P.length - 1].s1 : 0;
      if (o < old.length && old[o].run && old[o].s0 < s0) P.push({ ...old[o], s1: (s = s0) });
      while (o < old.length && (old[o].run ? old[o].s1 <= s1 : old[o].s0 < s1)) o++;
      const to = o === old.length ? this.len : Math.max(s1, old[o].s0);
      yield* this._stairs(s, to, R);
      if (o < old.length && old[o].s0 < to) old[o] = { ...old[o], s0: to };
      s = to;
      i = Math.max(j, Math.ceil(to)) - 1;
    }
    for (; o < old.length; o++) P.push(old[o]);
    this._index();
  }

  // Natural height of the water at s, before the steps.
  _y(s) {
    s = clamp(s, 0, this.len);
    const i = Math.min(this.n - 2, s | 0);
    return mix(this.y[i], this.y[i + 1], s - i);
  }

  // The stream as a staircase: pools, nearly level, joined by small steps,
  // or by falls where it is steep. Where it is gentle it just runs.
  *_pools() {
    this.pools = [];
    yield* this._stairs(0, this.len, this.rnd);
    this._index();
  }

  // From s to L, at the end of this.pools.
  *_stairs(s, L, R) {
    const P = this.pools;
    let turns = 0;
    while (s < L - 0.01) {
      if (++turns % 150 === 0) yield;
      const near = (this._y(s) - this._y(s + 5)) / 5, sg = (this._y(s) - this._y(s + 9)) / Math.min(9, Math.max(1, L - s));
      const y0 = this._y(s);
      if (sg < 0.028 && near < 0.05) {
        const e = Math.min(L, s + 3), last = P[P.length - 1];
        if (last && last.run) last.s1 = e;
        else P.push({ s0: s, s1: e, h: 0, run: true, slope: sg });
        s = e;
        continue;
      }
      const steep = Math.max(near, sg);
      const u = R();
      const H = steep > 0.85 ? 3.5 + 6.5 * u : (0.16 + 0.95 * steep) * (0.45 + 0.7 * u + 1.3 * u ** 5);
      const min = steep > 0.85 ? 2.2 : 0.8 + 1.2 * R() ** 2;
      let e = s + min;
      while (e < L && this._y(e) > y0 - H && e - s < 12) e += 0.25;
      e = Math.min(L, e);
      const y1 = this._y(e), tilt = Math.min(0.05, 0.22 * steep), h = Math.max(0, y0 - (y1 + tilt * (e - s)));
      P.push({ s0: s, s1: e, h, y1, tilt, fall: h >= FALL, slope: steep, run: false, k: P.length });
      s = e;
    }
  }

  _index() {
    const P = this.pools;
    this.first = new Int32Array(this.n + 1);
    for (let i = 0, k = 0; i <= this.n; i++) {
      while (k + 1 < P.length && P[k].s1 <= i) k++;
      this.first[i] = k;
    }
  }

  poolAt(s) {
    const P = this.pools;
    let k = this.first[clamp(s | 0, 0, this.n)];
    while (k + 1 < P.length && P[k].s1 <= s) k++;
    return P[k];
  }

  _poolY(p, s) {
    return p.run ? this._y(s) : p.y1 + p.tilt * (p.s1 - s);
  }

  // Height of the water; the edge of a step is not straight across.
  level(s, t, before = 0) {
    s = clamp(s + before, 0, this.len);
    let p = this.poolAt(s);
    const wob = this._wob(p, t);
    if (s - p.s0 < 0.6 && s + wob < p.s0 && p.k !== 0) p = this.poolAt(Math.max(0, p.s0 - 0.01));
    else if (p.s1 - s < 0.6) {
      const q = this.poolAt(Math.min(this.len, p.s1 + 0.01));
      if (q !== p && s + this._wob(q, t) >= q.s0) p = q;
    }
    return this._poolY(p, s);
  }

  _wob(p, t) {
    return p.run ? 0 : 0.6 * nz.noise(t * 0.34, (p.k || 0) * 5.3 + (this.seed % 91)) + 0.14 * nz.noise(t * 1.3, (p.k || 0) * 3.1);
  }

  at(v, s) {
    s = clamp(s, 0, this.len);
    const i = Math.min(this.n - 2, s | 0);
    return mix(v[i], v[i + 1], s - i);
  }

  // The bed at (s, t) where the ground is naturally G high. out: its height,
  // how much it is a bed of stones, how much a raw bank (0..1).
  bed(s, t, over, G, x, z, out) {
    const k = t < 0 ? 0 : 1, c = this.at(this.off, s), a = this.at(this.wide[k], s);
    const e = Math.hypot(Math.max(0, Math.abs(t - c) - a), over) + (Math.abs(t - c) < a ? (Math.abs(t - c) - a) : 0);
    const y = this.level(s, t, 0.45);
    const rough = 0.11 * nz.noise(x * 0.62, z * 0.62) + 0.05 * nz.noise(x * 1.9, z * 1.9);
    if (e <= 0) {
      const p = this.poolAt(clamp(s, 0, this.len));
      const lip = p.run ? 1 : smooth(0.1, 1.6, p.s1 - s);
      const d = 0.08 + mix(0.05, Math.min(0.55, 0.1 + 0.1 * a + 0.12 * p.h), lip) * (1 - ((a + e) / a) ** 2);
      out[0] = y - d + rough * 0.7;
      out[1] = 1;
      out[2] = 0;
      return;
    }
    const bar = this.at(this.bar[k], s), m = this.at(this.bank[k], s);
    const line = y + 0.03 + Math.min(e, bar) * 0.2 + Math.max(0, e - bar) * m;
    if (G > line) {
      const cut = smooth(0, 0.5, G - line);
      out[0] = Math.min(G, line + rough * smooth(0, 0.6, e) * cut);
      const q = cut * (1 - smooth(bar, bar + 0.9, e));
      out[1] = q * 0.75;
      out[2] = cut - q;
    } else {
      // (the ground falls away on this side: a rim of stones holds the water)
      // (as steep as it takes to be down where the bed ends: no wall there)
      out[0] = Math.max(G, y + 0.16 + rough - Math.max(0, e - 0.7) * Math.max(0.75, (y + 0.4 - G) / Math.max(3, FAR - Math.abs(c) - a - 1.6)));
      out[1] = 0.75 * (1 - smooth(0.6, 2.4, e));
      out[2] = 0;
    }
    // (what is beside a fall never dries)
    for (const p of (this.falls ??= this.pools.filter((q) => q.fall))) {
      const u = s - p.s0, h = Math.min(p.h, 14);
      if (u < -0.6 || u > 3 + 0.35 * h || p.h < 0.8) continue;
      out[1] = Math.max(out[1], (1 - smooth(0.4 + 0.08 * h, 1.3 + 0.2 * h, e + rough * 5)) * (1 - smooth(1.4 + 0.2 * h, 3 + 0.35 * h, u)));
    }
  }
}

// Height of the ground as its tiles draw it: a grid of 5 m, two triangles
// per square, cut from (a + 1, b) to (a, b + 1).
function meshHeight(field, nodes, x, z) {
  const a = Math.floor(x / GRID), b = Math.floor(z / GRID), u = x / GRID - a, v = z / GRID - b;
  const h = (i, j) => {
    const k = key(i, j);
    let y = nodes.get(k);
    if (y == null) nodes.set(k, (y = field.height(i * GRID, j * GRID)));
    return y;
  };
  return split(h(a, b), h(a + 1, b), h(a, b + 1), h(a + 1, b + 1), u, v);
}

export function split(h00, h10, h01, h11, u, v) {
  return u + v <= 1 ? h00 + u * (h10 - h00) + v * (h01 - h00) : h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
}

// ----------------------------------------------------------- the network ---
const CELL = 12; // where to look for the reaches around a point (m)
const FAR = 13; // no bed farther than that from its axis (m)

// The roads of each block of 100 m (a town has tens of thousands of them, and
// they are looked up for every stone).
const BLOCK = 100, blocks = new WeakMap(), blockKey = (i, j) => (i + 32768) * 65536 + j + 32768;
function roadBlocks(roads) {
  let g = blocks.get(roads);
  if (g) return g;
  blocks.set(roads, (g = new Map()));
  for (const q of roads) {
    if (q.level < 0) continue;
    const b = waterBox(q);
    for (let i = Math.floor((b[0] - 14) / BLOCK); i <= Math.floor((b[2] + 14) / BLOCK); i++) {
      for (let j = Math.floor((b[1] - 14) / BLOCK); j <= Math.floor((b[3] + 14) / BLOCK); j++) {
        const k = blockKey(i, j), l = g.get(k);
        if (l) l.push(q);
        else g.set(k, [q]);
      }
    }
  }
  return g;
}

// The roads near a rectangle: segments [ax, az, bx, bz, half width].
export function roadsNear(roads, x0, z0, x1, z1) {
  const out = [], M = 6, g = roadBlocks(roads), i0 = Math.floor(x0 / BLOCK), i1 = Math.floor(x1 / BLOCK), j0 = Math.floor(z0 / BLOCK), j1 = Math.floor(z1 / BLOCK);
  const seen = i0 !== i1 || j0 !== j1 ? new Set() : null;
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      for (const q of g.get(blockKey(i, j)) || []) {
        if (seen) {
          if (seen.has(q)) continue;
          seen.add(q);
        }
        const b = waterBox(q);
        if (b[0] > x1 + 14 || b[2] < x0 - 14 || b[1] > z1 + 14 || b[3] < z0 - 14) continue;
        const hw = q.width / 2 + 0.6;
        for (let k = 0; k + 3 < q.pts.length; k += 2) {
          const ax = q.pts[k], az = q.pts[k + 1], bx = q.pts[k + 2], bz = q.pts[k + 3];
          if (Math.min(ax, bx) > x1 + hw + M || Math.max(ax, bx) < x0 - hw - M || Math.min(az, bz) > z1 + hw + M || Math.max(az, bz) < z0 - hw - M) continue;
          out.push([ax, az, bx, bz, hw]);
        }
      }
    }
  }
  return out;
}

// How far (x, z) is from the edge of the nearest of them.
export function roadGap(near, x, z) {
  // (asked for thousands of times: nothing thrown away, the root only for those
  // that can be nearer)
  let d = 99;
  for (let i = 0; i < near.length; i++) {
    const r = near[i], hw = r[4], wx = x - r[0], wz = z - r[1], dx = r[2] - r[0], dz = r[3] - r[1];
    let t = (wx * dx + wz * dz) / Math.max(1e-9, dx * dx + dz * dz);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = wx - t * dx, pz = wz - t * dz, m = d + hw + 0.01;
    if (px * px + pz * pz < m * m) d = Math.min(d, Math.hypot(px, pz) - hw);
  }
  return d;
}

export class Torrents {
  constructor(field) {
    this.field = field;
    this.done = new Set();
    this.reaches = [];
    this.near = new Map(); // cell -> [reach, sample, reach, sample...]
    this.roads = (field.geo && field.geo.roads) || [];
  }

  // Makes a stream ready (once); returns its reaches.
  *add(w) {
    if (w.reaches) return w.reaches;
    riverWidth(w);
    const made = [];
    let k = 0;
    for (const a of yield* axesOf(this.field, w)) {
      const seed = 1 + Math.abs(Math.round(a.x[0] * 7 + a.z[0] * 13)) + 131 * k++, nodes = new Map();
      const cuts = yield* piecesAlong(this.field, a, nodes);
      for (let q = 0; q + 1 < cuts.length; q++) {
        const part = (v) => v.slice(cuts[q], cuts[q + 1] + 1);
        made.push(yield* Reach.of(this.field, { x: part(a.x), z: part(a.z), hw: part(a.hw) }, seed + 50021 * q, nodes));
      }
    }
    w.reaches = made; // (all of them together)
    for (const r of made) {
      this.reaches.push(r);
      for (let i = 0; i < r.n; i++) {
        if (i % 300 === 299) yield;
        const c = key(Math.floor(r.x[i] / CELL), Math.floor(r.z[i] / CELL));
        let l = this.near.get(c);
        if (!l) this.near.set(c, (l = []));
        l.push(r, i);
      }
    }
    return w.reaches;
  }

  // The samples of the reaches around a square of the ground.
  _around(x0, z0, x1, z1) {
    const out = [];
    for (let i = Math.floor((x0 - FAR) / CELL); i <= Math.floor((x1 + FAR) / CELL); i++) {
      for (let j = Math.floor((z0 - FAR) / CELL); j <= Math.floor((z1 + FAR) / CELL); j++) {
        const l = this.near.get(key(i, j));
        if (l) for (const v of l) out.push(v);
      }
    }
    return out;
  }

  _roadsNear(x0, z0, x1, z1) {
    const out = roadsNear(this.roads, x0, z0, x1, z1);
    if (this.field.routeDistance((x0 + x1) / 2, (z0 + z1) / 2) < 60) out.route = true;
    return out;
  }

  // How far the edge of the nearest road is.
  _road(near, x, z) {
    let d = roadGap(near, x, z);
    if (near.route) {
      const r = this.field.roadQuery(x, z, 12);
      if (r) d = Math.min(d, r.d - ROAD_HALF - 1.4);
    }
    return d;
  }

  // Height of the ground at (x, z) once the beds are dug, where it is
  // naturally G high; out: see bed(). False: nothing changes.
  _dig(list, roads, x, z, G, out) {
    let any = false, h = G, bed = 0, raw = 0;
    // the nearest point of each reach
    for (let k = 0; k < list.length; ) {
      const r = list[k];
      let best = 1e9, bi = 0;
      for (; k < list.length && list[k] === r; k += 2) {
        const i = list[k + 1], d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      if (best > FAR * FAR) continue;
      // (between two samples)
      let s = bi + (x - r.x[bi]) * r.tx[bi] + (z - r.z[bi]) * r.tz[bi], over = 0;
      if (s < 0) (over = -s), (s = 0);
      else if (s > r.len) (over = s - r.len), (s = r.len);
      s = clamp(s, bi - 1, bi + 1);
      const t = -(x - r.at(r.x, s)) * r.at(r.tz, s) + (z - r.at(r.z, s)) * r.at(r.tx, s);
      r.bed(s, t, over, G, x, z, out);
      if (r.open) {
        const k = r.at(r.open, s);
        out[0] = G + (out[0] - G) * k;
        out[1] *= k;
        out[2] *= k;
      }
      if (Math.abs(out[0] - G) < 1e-4) continue;
      // (where two streams meet, the lower bed)
      if (!any || out[0] < h) h = out[0];
      bed = Math.max(bed, out[1]);
      raw = Math.max(raw, out[2]);
      any = true;
    }
    if (!any) return false;
    if (roads.length || roads.route) {
      const k = smooth(0.6, 3.4, this._road(roads, x, z));
      if (k === 0) return false;
      h = G + (h - G) * k;
      bed *= k;
      raw *= k;
    }
    out[0] = h;
    out[1] = bed;
    out[2] = Math.min(raw, 1 - Math.min(1, bed / 0.5));
    return true;
  }

  // Height of the ground at a point, bed included.
  height(x, z) {
    const list = this._sorted(this._around(x, z, x, z)), G = this._ground(x, z), out = [0, 0, 0];
    return list.length && this._dig(list, this._roadsNear(x, z, x, z), x, z, G, out) ? out[0] : G;
  }

  // The same, for many points of a rectangle: a function of (x, z).
  heights(x0, z0, x1, z1) {
    const list = this._sorted(this._around(x0, z0, x1, z1)), roads = this._roadsNear(x0, z0, x1, z1), out = [0, 0, 0];
    roads.route = true;
    return (x, z) => {
      const G = this._ground(x, z);
      return list.length && this._dig(list, roads, x, z, G, out) ? out[0] : G;
    };
  }

  _ground(x, z) {
    if (!this.nodes) this.nodes = new Map();
    if (this.nodes.size > 4e5) this.nodes.clear();
    return meshHeight(this.field, this.nodes, x, z);
  }

  // (the samples of one reach side by side)
  _sorted(list) {
    if (list.length < 4) return list;
    const by = new Map();
    for (let k = 0; k < list.length; k += 2) {
      const r = list[k];
      if (!by.has(r)) by.set(r, []);
      by.get(r).push(r, list[k + 1]);
    }
    if (by.size === 1) return list;
    const out = [];
    for (const v of by.values()) for (const q of v) out.push(q);
    return out;
  }

  // The beds in a tile of the ground: its streams made ready, then refine().
  *tile(x0, z0, N, sp, hs, W) {
    const geo = this.field.geo, E = N * sp + FAR;
    for (const w of (geo && geo.water) || []) {
      if (w.reaches || w.kind === 'l') continue;
      const b = waterBox(w);
      if (b[0] < x0 + E && b[2] > x0 - FAR && b[1] < z0 + E && b[3] > z0 - FAR && riverWidth(w) < NARROW) {
        yield* this.add(w);
      }
    }
    // (and the banks of the lakes and of the wide rivers)
    return yield* fineBanks(this.field, x0, z0, N, sp, hs, W, yield* this.refine(x0, z0, N, sp, hs, W));
  }

  // How finely a square is cut: the same answer from both of its sides.
  _cut(x, z) {
    return this.field.routeDistance(x, z) < 170 ? FINE : FINE / 2;
  }

  // The squares of a tile (corner x0, z0; N x N squares of sp metres, their
  // heights in hs, W wide, with a border of one) that a bed crosses, cut
  // fine: { skip: Uint8Array(N * N), squares: [{ a, b, F, H, B, C }] } or null
  // (F: cuts per side; H: heights, B: stones, C: raw bank, F + 3 per row).
  *refine(x0, z0, N, sp, hs, W) {
    if (!this.near.size) return null;
    const skip = new Uint8Array(N * N), squares = [], out = [0, 0, 0];
    // (which squares can be touched at all)
    const cand = new Set();
    let n = 0;
    for (let i = Math.floor((x0 - FAR) / CELL); i <= Math.floor((x0 + N * sp + FAR) / CELL); i++) {
      for (let j = Math.floor((z0 - FAR) / CELL); j <= Math.floor((z0 + N * sp + FAR) / CELL); j++) {
        const l = this.near.get(key(i, j));
        if (!l) continue;
        if (++n % 12 === 0) yield;
        for (let k = 0; k < l.length; k += 4) {
          const r = l[k], q = l[k + 1], R = Math.min(FAR, r.hw[q] + 8);
          for (let a = Math.max(0, Math.floor((r.x[q] - R - x0) / sp)); a <= Math.min(N - 1, Math.floor((r.x[q] + R - x0) / sp)); a++) {
            for (let b = Math.max(0, Math.floor((r.z[q] - R - z0) / sp)); b <= Math.min(N - 1, Math.floor((r.z[q] + R - z0) / sp)); b++) cand.add(b * N + a);
          }
        }
      }
    }
    const natural = (x, z) => {
      const a = clamp(Math.floor(x / sp), -1, N), b = clamp(Math.floor(z / sp), -1, N), i = (b + 1) * W + a + 1;
      return split(hs[i], hs[i + 1], hs[i + W], hs[i + W + 1], x / sp - a, z / sp - b);
    };
    for (const c of cand) {
      if (++n % 3 === 0) yield;
      const a = c % N, b = (c / N) | 0, qx = a * sp, qz = b * sp, mx = x0 + qx + sp / 2, mz = z0 + qz + sp / 2;
      const list = this._sorted(this._around(x0 + qx, z0 + qz, x0 + qx + sp, z0 + qz + sp));
      if (!list.length) continue;
      const F = this._cut(mx, mz), M = F + 3, d = sp / F;
      const H = new Float32Array(M * M), B = new Float32Array(M * M), C = new Float32Array(M * M);
      const roads = this._roadsNear(x0 + qx, z0 + qz, x0 + qx + sp, z0 + qz + sp);
      let any = false;
      for (let v = 0; v < M; v++) {
        for (let u = 0; u < M; u++) {
          const lx = qx + (u - 1) * d, lz = qz + (v - 1) * d, G = natural(clamp(lx, -sp, (N + 1) * sp - 1e-3), clamp(lz, -sp, (N + 1) * sp - 1e-3));
          const o = v * M + u;
          H[o] = G;
          if (this._dig(list, roads, x0 + lx, z0 + lz, G, out)) {
            H[o] = out[0];
            B[o] = out[1];
            C[o] = out[2];
            if (u && v && u < M - 1 && v < M - 1) any = true;
          }
        }
      }
      if (!any) continue;
      // (next to a square cut in bigger pieces: its edge, no crack)
      if (F === FINE) {
        const even = (o, step) => {
          H[o] = (H[o - step] + H[o + step]) / 2;
        };
        if (this._cut(mx - sp, mz) < F) for (let v = 2; v < F + 1; v += 2) even(v * M + 1, M);
        if (this._cut(mx + sp, mz) < F) for (let v = 2; v < F + 1; v += 2) even(v * M + F + 1, M);
        if (this._cut(mx, mz - sp) < F) for (let u = 2; u < F + 1; u += 2) even(M + u, 1);
        if (this._cut(mx, mz + sp) < F) for (let u = 2; u < F + 1; u += 2) even((F + 1) * M + u, 1);
      }
      skip[c] = 1;
      squares.push({ a, b, F, H, B, C });
    }
    return squares.length ? { skip, squares } : null;
  }
}

// ----------------------------------------------------------- the water ---
const COLS = [-1, -0.82, -0.58, -0.3, 0, 0.3, 0.58, 0.82, 1];
const PIECE = 110; // a reach is built in pieces of that length (m)

// Where the surface of a reach is cut across (closer together at the steps),
// how far each cut is along the water, and the pieces to build it in.
const rowsOf = (r) => r.rows || atOnce(rowsJob(r));
function* rowsJob(r) {
  if (r.rows) return r.rows;
  const n = r.len, at = [];
  r.pools.forEach((p, i) => {
    const step = !p.run && i > 0 && p.h > 0.02, next = r.pools[i + 1];
    if (step && !p.fall) for (const d of [-0.62, -0.36, -0.16, 0, 0.14, 0.28, 0.42, 0.6, 0.85]) at.push(p.s0 + d);
    if (step && p.fall) at.push(p.s0 - 0.5, p.s0 - 0.2, p.s0 + 0.02, p.s0 + 0.07);
    const b = p.s1 - (next && next.h > 0.02 ? 0.9 : 0);
    for (let s = p.s0 + (step ? (p.fall ? 0.6 : 1.3) : 0); s < b; s += 0.9) at.push(s);
  });
  yield;
  at.push(0, n);
  at.sort((a, b) => a - b);
  yield;
  const drops = r.pools.filter((p, i) => i > 0 && p.h > 0.02), S = [], V = [], D = [], cut = [];
  let di = 0, v = 0, py = 0, seen = 0;
  for (const s of at) {
    if (++seen % 500 === 0) yield;
    if (s < 0 || s > n || (S.length && s - S[S.length - 1] < 0.045)) continue;
    while (di < drops.length && drops[di].s0 + 1 < s) di++;
    // the step this row belongs to (it goes down from one pool to the next)
    const d = drops[di] && Math.abs(s - drops[di].s0) < 1 ? drops[di] : null, last = S.length ? S[S.length - 1] : s;
    const k = !!(d && d.fall && last <= d.s0 + 0.045 && s > d.s0 + 0.045);
    const y = d && !d.fall ? stepY(r, d, s, 0)[0] : r._poolY(r.poolAt(s), s);
    if (S.length && !k) v += Math.hypot(s - last, y - py);
    py = y;
    S.push(s);
    V.push(v);
    D.push(d);
    cut.push(k);
  }
  const pieces = [];
  for (let i = 0; i < S.length - 1; ) {
    let j = i + 1;
    // (never in the middle of a step)
    while (j < S.length - 1 && (S[j] - S[i] < PIECE || D[j])) j++;
    pieces.push([i, j]);
    i = j;
  }
  return (r.rows = { S, V, D, cut, drops, pieces });
}

// Height of the water at a small step, and how steep it is there.
function stepY(r, d, s, t) {
  const q = r.poolAt(Math.max(0, d.s0 - 0.01)), w = 0.3 + 0.3 * Math.min(1, d.h), u = s - d.s0 + r._wob(d, t);
  const k = smooth(-0.24, w, u);
  return [mix(r._poolY(q, Math.min(s, d.s0)), r._poolY(d, Math.max(s, d.s0)), k), k > 0.02 && k < 0.98 ? (d.h * 1.4) / (w + 0.24) : 0];
}

// How much the water boils at s, in the pool p.
function boil(p, s) {
  if (p.run) return clamp(0.05 + p.slope * 3, 0, 0.3);
  // (glassy again where it gathers above the next step)
  const d = Math.max(0, s - p.s0), h = p.h, lip = mix(0.3, 1, smooth(0.1, 0.9, p.s1 - s));
  return clamp(((0.3 + 0.8 * Math.min(1, h / 0.6)) * Math.exp(-d / (0.35 + 1.5 * Math.min(1.8, h))) + 0.18 * Math.min(1, p.slope)) * lip + 0.04, 0, 1);
}

// The pieces of a reach: [{ r, k, box, fall }]. (a job)
export function* piecesOf(r) {
  const { S, pieces, drops } = yield* rowsJob(r);
  yield;
  return pieces.map(([i, j], k) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let s = S[i]; ; s = Math.min(S[j], s + 5)) {
      const x = r.at(r.x, s), z = r.at(r.z, s);
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], z);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], z);
      if (s >= S[j]) break;
    }
    return { r, k, box, fall: drops.some((p) => p.fall && p.s0 >= S[i] && p.s0 < S[j]) };
  });
}

// One piece of a reach: the surface of the water and the falls, measured from
// `at` (see the strip and the veil in torrentmats.js), where the mist is and
// the boulders.
// (a job, see slices.js)
export function* dress(T, r, piece = 0) {
  const { S, V, D, cut, drops, pieces } = rowsOf(r), [i0, i1] = pieces[piece];
  const n = r.len, s0 = S[i0], s1 = S[i1], rnd = mulberry32(r.seed + 17 + 7919 * piece);
  const P = (s, t) => [r.at(r.x, s) - r.at(r.tz, s) * t, r.at(r.z, s) + r.at(r.tx, s) * t];
  // ---- the boulders
  const stones = [], wet = [], o3 = [0, 0, 0];
  let bx0 = Infinity, bz0 = Infinity, bx1 = -Infinity, bz1 = -Infinity;
  for (let s = s0; s <= s1; s += 4) {
    const [x, z] = P(s, 0);
    bx0 = Math.min(bx0, x);
    bx1 = Math.max(bx1, x);
    bz0 = Math.min(bz0, z);
    bz1 = Math.max(bz1, z);
  }
  const roads = T._roadsNear(bx0 - 8, bz0 - 8, bx1 + 8, bz1 + 8), byRoad = roads.length || roads.route;
  const ground = (s, t) => {
    const [x, z] = P(s, t);
    r.bed(s, t, 0, T._ground(x, z), x, z, o3);
    return o3[0];
  };
  const put = (s, t, size) => {
    s = clamp(s, 0, n);
    const [x, z] = P(s, t);
    if (size < 0.5 && T.field.routeDistance(x, z) > 140) return;
    if (byRoad && T._road(roads, x, z) < size * 0.5 + 0.8) return;
    // (not on the edge of a cliff)
    const y = ground(s, t), a = ground(clamp(s + 0.6, 0, n), t), b = ground(clamp(s - 0.6, 0, n), t);
    if (Math.max(Math.abs(a - y), Math.abs(b - y)) > 0.75 + 0.35 * size) return;
    const c = r.at(r.off, s), w = t < c ? r.at(r.wide[0], s) : r.at(r.wide[1], s), inside = Math.abs(t - c) < w + 0.4 * size;
    stones.push({ x, y: Math.min(y, (a + b) / 2), z, s: size, seed: (rnd() * 1e9) | 0, water: inside ? r.level(s, t) : null });
    if (Math.abs(t - c) < w) wet.push([s, t, size]);
  };
  let count = 0;
  for (const p of drops) {
    if (p.s0 < s0 || p.s0 >= s1) continue;
    yield;
    // the rocks that hold a step or a fall
    const wl = r.at(r.wide[0], p.s0), wr = r.at(r.wide[1], p.s0), c = r.at(r.off, p.s0);
    for (let t = -wl - 0.5; t < wr + 0.7; t += 0.5 + 0.8 * rnd()) {
      const side = t < -wl * 0.78 || t > wr * 0.78;
      if (rnd() < (side ? 0.8 : p.fall ? 0.1 : 0.36)) put(p.s0 + (p.fall ? -0.9 : 0.1) + (rnd() - 0.5) * 0.7, c + t, clamp((0.45 + 0.8 * p.h) * (0.55 + 0.9 * rnd()), 0.3, side ? 2 : 1.2));
    }
    if (p.fall) for (let k = 0, m = 4 + 5 * rnd(); k < m; k++) put(p.s0 + 1.6 + 2.6 * rnd(), c + (rnd() * 2 - 1) * (wl + wr) * 0.7, 0.5 + 1.4 * rnd());
  }
  for (let s = s0; s < s1; s += 0.5 + 0.6 * rnd()) {
    if (++count % 6 === 0) yield;
    const p = r.poolAt(s), k = rnd() < 0.5 ? 0 : 1, a = r.at(r.wide[k], s), c = r.at(r.off, s), bar = r.at(r.bar[k], s), dir = k ? 1 : -1;
    const steep = clamp(p.slope * 2.2, 0.12, 1), big = rnd() < 0.05 + 0.07 * steep;
    const e = rnd() ** 1.5 * (bar + 1.8) - 0.35;
    if (rnd() < 0.5 + 0.45 * steep) put(s, c + dir * (a + e), big ? 1.1 + 1.1 * rnd() : 0.2 + 0.8 * rnd() * rnd() * (0.6 + steep));
    if (rnd() < 0.14 + 0.36 * steep) put(s, c + (rnd() * 2 - 1) * a * 0.9, 0.25 + 0.95 * rnd() * rnd());
  }
  wet.sort((a, b) => a[0] - b[0]);
  // ---- the surface of the water (measured from the middle of the piece:
  // exact however far from the start of the route)
  const O = P((s0 + s1) / 2, 0).map(Math.round), pos = [], uv = [], flow = [], wat = [], idx = [], m = COLS.length;
  let w0 = 0, after = null; // (the last fall)
  for (let i = i0; i <= i1; i++) {
    if ((i - i0) % 12 === 0) yield;
    const s = S[i], d = D[i], p = r.poolAt(s), o = pos.length / 3, tx = r.at(r.tx, s), tz = r.at(r.tz, s);
    const wl = r.at(r.wide[0], s) + 0.3, wr = r.at(r.wide[1], s) + 0.3, c = r.at(r.off, s);
    while (w0 < wet.length && wet[w0][0] < s - 2.2) w0++;
    if (d && d.fall && s > d.s0) after = d;
    for (const f of COLS) {
      const t = c + (f < 0 ? f * wl : f * wr), [x, z] = P(s, t);
      let y, steep = 0;
      if (d && !d.fall) [y, steep] = stepY(r, d, s, t);
      else y = r._poolY(p, s);
      const pool = p.run ? 1 : smooth(0.1, 1.6, p.s1 - s);
      const a = f < 0 ? wl - 0.3 : wr - 0.3, q = Math.min(1, Math.abs(t - c) / a);
      const depth = Math.abs(f) === 1 ? 0 : 0.08 + mix(0.05, Math.min(0.55, 0.1 + 0.1 * a + 0.12 * p.h), pool) * (1 - q * q);
      // (white water around the stones and behind them)
      let foam = boil(d && !d.fall && s + r._wob(d, t) >= d.s0 ? d : p, s + (d && !d.fall ? r._wob(d, t) : 0));
      for (let k = w0; k < wet.length && wet[k][0] < s + 0.8; k++) {
        const [ws, wt, size] = wet[k], ds = s - ws, dt = (t - wt) / (0.55 * size + 0.25);
        foam += 0.55 * Math.min(1, size) * (0.4 + Math.min(1, p.slope * 4)) * Math.exp(-dt * dt - (ds > 0 ? ds / (0.4 + size) : (ds * ds) / 0.08));
      }
      // (what falls from high stays white over the next steps)
      if (after && s > after.s0 && s < after.s0 + 9) foam = Math.max(foam, Math.min(1, 0.55 + 0.09 * after.h) * Math.exp(-Math.max(0, s - after.s0 - 0.8) / (0.8 + 0.22 * after.h)) * (1.05 - 0.45 * q * q));
      pos.push(x - O[0], y, z - O[1]);
      flow.push(tx, 0, tz);
      const rush = after && s > after.s0 && s < after.s0 + 1.2 + 0.35 * after.h ? 3.4 : 0.4; // (see torrentmats.js)
      wat.push(depth, Math.min(1, foam), clamp(0.5 + 3.4 * Math.sqrt(p.slope), rush, 4), steep || p.tilt || p.slope);
      uv.push(t, V[i]);
    }
    if (i === i0) continue;
    if (cut[i]) {
      for (let k = 0; k < m; k++) flow[(o + k) * 3 + 1] = 0;
      continue;
    }
    // (the current follows the surface)
    const ds = s - S[i - 1];
    for (let k = 0; k < m; k++) {
      const dy = pos[(o + k) * 3 + 1] - pos[(o - m + k) * 3 + 1], l = Math.hypot(ds, dy);
      flow[(o + k) * 3] = (tx * ds) / l;
      flow[(o + k) * 3 + 1] = dy / l;
      flow[(o + k) * 3 + 2] = (tz * ds) / l;
      if (k + 1 < m) idx.push(o - m + k, o + k, o - m + k + 1, o - m + k + 1, o + k, o + k + 1);
    }
  }
  // ---- the falls
  const vp = [], vn = [], vf = [], vl = [], vi = [], mist = [];
  for (const p of drops) {
    if (!p.fall || p.s0 < s0 || p.s0 >= s1) continue;
    const q = r.poolAt(Math.max(0, p.s0 - 0.01)), s = p.s0, top = r._poolY(q, s) + 0.02, H = top - r._poolY(p, s), id = rnd();
    const wl = r.at(r.wide[0], s) * 0.96, wr = r.at(r.wide[1], s) * 0.96, c = r.at(r.off, s);
    const dx = r.at(r.tx, s), dz = r.at(r.tz, s), W = wl + wr, cols = clamp(Math.round(W / 0.6), 6, 20), lines = clamp(Math.round(H / 0.45), 8, 24);
    for (let layer = 0; layer < 3; layer++) {
      yield;
      const out0 = [0.05, 0.12, 0.3][layer], v0 = [0.25, 0.9, 1.35][layer], o = vp.length / 3;
      for (let j = 0; j <= lines; j++) {
        // (it goes on under the pool: its foot is a ragged edge of foam, not a line)
        const h = (j / lines) ** 1.25 * (H + (layer ? 0.45 : 0)), tau = Math.sqrt((2 * h) / 9.81);
        for (let i = 0; i <= cols; i++) {
          const e = (i / cols) * 2 - 1, t = c + (e < 0 ? e * wl : e * wr) * (1 + 0.05 * h * [0.4, 0.8, 1.3][layer]);
          const go = Math.min(out0 * Math.min(1, h * 2) + v0 * tau * (0.8 + 0.25 * nz.noise(t * 0.7, id * 50)), Math.max(0.6, (p.s1 - p.s0) * 0.75)) - 0.12;
          const [x, z] = P(s, t);
          vp.push(x + dx * go - O[0], top - h, z + dz * go - O[1]);
          vn.push(dx, 0, dz);
          vf.push(t, h, H, Math.abs(e));
          vl.push(layer, id);
        }
      }
      for (let j = 0; j < lines; j++) for (let i = 0; i < cols; i++) {
        const a = o + j * (cols + 1) + i, b = a + cols + 1;
        vi.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const [fx, fz] = P(Math.min(n, s + 0.9), c);
    mist.push({ x: fx, y: top - H, z: fz, h: H, w: W, nx: dx, nz: dz });
  }
  yield;
  const geo = (list, ix, more) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    for (const [name, v, size] of more) g.setAttribute(name, new THREE.Float32BufferAttribute(v, size));
    g.setIndex(ix);
    g.computeBoundingSphere();
    return g;
  };
  return {
    at: O,
    strip: geo(pos, idx, [['aUV', uv, 2], ['aFlow', flow, 3], ['aWater', wat, 4]]),
    veil: vi.length ? geo(vp, vi, [['normal', vn, 3], ['aFall', vf, 4], ['aLayer', vl, 2]]) : null,
    mist,
    stones,
  };
}
