// Rock beside the road. Where a hillside rises, the road is cut into it: a face
// of real rock (scanned cliffs, laid out in long strips that repeat without a
// seam, see assets/models/rock) follows the road, bent along it. Its ledges,
// cracks and overhangs are in its shape; the ground is cut behind it and comes
// over its top. Where the bank is lower, a wall of stones holds it.
//
//   field.cuts = new RockCuts(field);     field.height() then follows the cuts
//   yield* cuts.squares(...)              the squares of a tile that they cross
//   yield* cuts.faces(tile, opts)         the rock itself: a mesh, or null
import * as THREE from 'three';
import { Noise2D, mulberry32, smoothstep } from './noise.js';
import { groundUniforms, groundLite, layerOf, layerLight } from './ground.js';
import { withCloudShadow } from './weather.js';
import { photoLevel } from './photomats.js';
import { SUN_DIR } from './light.js';
import { roadsNear, roadGap } from './torrents.js';
import { isTown } from './groundphoto.js';
import { walkLevels } from './pavement.js';
import ROCK_GLB from '../../../../assets/models/rock/cliffs.glb';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------- the strips ---
// tone: how much light the rock sends back (albedo); hue: how much of the
// colours of the scan is kept.
const KINDS = {
  lime: { tone: 0.275, hue: 0.5 },
  gran: { tone: 0.215, hue: 0.2 },
  schi: { tone: 0.165, hue: 0.4 },
  wall: { tone: 0.2, hue: 0.6, grain: [1.25, 0.35] }, // (built of stones)
};
const STONES = { lime: 2, gran: 0, schi: 3 }; // (which of the rocks of boulders.js)

// Their shapes: points (along, up, out: metres; how much they face up) and
// triangles, at two levels of detail; and a coarse map of the relief, for the
// shade.
let STRIPS = null;
function strips() {
  if (STRIPS) return STRIPS;
  const b = ROCK_GLB, n = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(12, true);
  const J = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n))), start = 28 + n;
  const read = (k) => {
    const v = J.bufferViews[J.accessors[k].bufferView], T = { 5120: Int8Array, 5122: Int16Array, 5123: Uint16Array }[J.accessors[k].componentType];
    return new T(b.slice(start + v.byteOffset, start + v.byteOffset + v.byteLength).buffer);
  };
  STRIPS = {};
  for (const [name, q] of Object.entries(J.extras.strips)) {
    const lods = q.lods.map(([p, i]) => {
      const P = read(p), I = read(i), V = new Float32Array(P.length), nt = I.length / 3, mid = new Float32Array(nt), lo = new Float32Array(nt), hi = new Float32Array(nt);
      for (let k = 0; k < P.length; k++) V[k] = k % 4 === 3 ? P[k] / 1000 : P[k] / J.extras.unit;
      for (let t = 0; t < nt; t++) {
        const [a, c, d] = [I[t * 3] * 4, I[t * 3 + 1] * 4, I[t * 3 + 2] * 4];
        mid[t] = (V[a] + V[c] + V[d]) / 3;
        lo[t] = Math.min(V[a + 1], V[c + 1], V[d + 1]);
        hi[t] = Math.max(V[a + 1], V[c + 1], V[d + 1]);
      }
      return { V, I, mid, lo, hi, n: P.length / 4, nt };
    });
    STRIPS[name] = { name, L: q.L, H: q.H, lods, map: read(q.map[0]), mw: q.map[1], mh: q.map[2], cold: q.cold, warm: q.warm, top: q.top };
  }
  return STRIPS;
}

// Heaps: p, how much has fallen; x, metres out from the foot of the rock.
const heapWide = (p) => 0.35 + 1.7 * p;
function heapAt(p, x) {
  const w = heapWide(p), t = clamp((x + 0.5) / (w + 0.5), 0, 1);
  return (0.12 + 1.15 * p) * (1 - t) ** 1.5;
}

// How far out the rock is at (s, v) of a strip.
function relief(S, s, v) {
  const x = (((s / S.L) % 1) + 1) * S.mw - 0.5, y = clamp(v * 4 - 0.5, 0, S.mh - 1.001), a = Math.floor(x), b = Math.floor(y), u = x - a, w = y - b, W = S.mw, o = b * W, p = Math.min(S.mh - 1, b + 1) * W, a0 = a % W, a1 = (a + 1) % W, m = S.map;
  return ((m[o + a0] * (1 - u) + m[o + a1] * u) * (1 - w) + (m[p + a0] * (1 - u) + m[p + a1] * u) * w) / 50;
}

// The rock of a place (degrees): which strip.
const LANDS = [
  // granite and gneiss: Mont Blanc, Belledonne, Écrins and Grandes Rousses,
  // Mercantour, Vosges, Massif central, Corsica, Brittany
  ['gran', 45.72, 46.12, 6.72, 7.1], ['gran', 45.08, 45.5, 5.93, 6.2], ['gran', 44.75, 45.22, 5.98, 6.38], ['gran', 44.0, 44.3, 6.95, 7.65], ['gran', 47.7, 48.35, 6.6, 7.25], ['gran', 44.6, 46.3, 2.0, 4.5], ['gran', 41.3, 42.6, 8.5, 9.2], ['gran', 47.2, 48.9, -5.2, -1.2],
  // schist: Galibier, Maurienne, Vanoise, Queyras; the axis of the Pyrenees
  ['schi', 44.6, 45.72, 6.38, 7.2], ['schi', 42.55, 42.97, -0.3, 2.4],
];
function rockAt(lat, lon) {
  for (const [k, a, b, c, d] of LANDS) if (lat >= a && lat <= b && lon >= c && lon <= d) return k;
  return 'lime';
}

// --------------------------------------------------------------- the cuts ---
const N0 = 64; // (looked up by lengths of the route)
const NEAR = 4.5; // nothing nearer to the middle of the road (m)
const SHELF = 3.6; // how far the rock goes back under the ground, at its top (m)

export class RockCuts {
  constructor(field) {
    const r = (this.route = field.route), n = r.n;
    this.field = field;
    this.noise = new Noise2D(4177);
    this.done = new Uint8Array(Math.ceil(n / N0));
    this.seen = new Uint8Array(n);
    // on each side: the rise of the hillside 8 m from the road; whether it is
    // free; how much of a cut (0 to 1), where its foot is, where the ground
    // behind it begins to rise and up to where; what has fallen at its foot
    this.sides = [0, 1].map(() => ({ rise: new Float32Array(n), free: new Uint8Array(n), T: new Uint8Array(n), R: new Float32Array(n), W: new Float32Array(n), F: new Float32Array(n), G: new Float32Array(n), C: new Float32Array(n), K: new Float32Array(n), P: new Float32Array(n) }));
    this.runs = new Map();
    const m = n >> 1, ll = r.latLon ? r.latLon(r.x[m], r.z[m]) : null;
    this.kind = field.geo && ll ? rockAt(ll.lat ?? ll[0], ll.lon ?? ll[1]) : 'lime';
    if (!strips()[this.kind]) this.kind = Object.keys(strips())[0];
    this.walls = !!strips().wall;
    // (invented landscapes are flat beside the road: rocky knolls)
    this.knolls = !field.geo && r.stats.maxEle - r.stats.minEle > 220 ? 1 : 0;
  }

  // The noise along the road (s: metres).
  _n(i, e, len, k = 0) {
    return this.noise.noise((i * this.route.ds) / len + k * 17.3, e * 31.7 + k * 5.1);
  }

  _at(i, e, d) {
    const r = this.route, o = e ? d : -d;
    return [r.x[i] - r.tz[i] * o, r.z[i] + r.tx[i] * o];
  }

  // What the hillside does beside the point i of the route.
  _see(i) {
    if (this.seen[i]) return;
    this.seen[i] = 1;
    const r = this.route, f = this.field, geo = f.geo, y = r.y[i] - 0.1;
    // (how sharply the road turns, over 20 m: to the right, positive)
    const a = Math.max(0, i - 2), b = Math.min(r.n - 1, i + 2), turn = (r.tx[a] * r.tz[b] - r.tz[a] * r.tx[b]) / (Math.max(1, b - a) * r.ds);
    const walk = walkLevels(r), roads = geo && geo.roads && geo.roads.length ? roadsNear(geo.roads, r.x[i] - 24, r.z[i] - 24, r.x[i] + 24, r.z[i] + 24) : [];
    for (let e = 0; e < 2; e++) {
      const S = this.sides[e], rise = [], K = this.knolls ? Math.max(0, this._n(i, e, 190, 3) + 0.25 * this._n(i, e, 61, 4) - 0.05) * 11 : 0;
      S.K[i] = K;
      for (const d of [6.5, 8, 10]) {
        const [x, z] = this._at(i, e, d);
        rise.push(f.height(x, z, null, true) - y);
      }
      S.rise[i] = (rise[0] + rise[1] + rise[2]) / 3 + K;
      // is there room?
      let ok = i > 12 && i < r.n - 13 && !(r.onRing && r.onRing[i]) && (e ? turn : -turn) < 1 / 19;
      if (ok && walk && (e ? walk.right : walk.left)[i] >= 0.3) ok = false;
      if (ok) {
        for (const [d, least] of [[10, 8.4], [17, 12.5]]) {
          const [x, z] = this._at(i, e, d), q = f.roadQuery(x, z, 30);
          if (q && q.d < least) ok = false;
        }
      }
      if (ok && geo) {
        for (const d of [0, 4, 8, 12, 16]) {
          const [x, z] = this._at(i, e, d);
          if (geo.waterAt(x, z) > 0 || (d && roads.length && roadGap(roads, x, z) < 4.5)) ok = false;
        }
        if (ok) {
          const [x, z] = this._at(i, e, 8), a = Math.floor(x / 250), b = Math.floor(z / 250);
          if (isTown(geo, a, b)) ok = false;
          for (let p = -1; p <= 1 && ok; p++) for (let q = -1; q <= 1 && ok; q++) {
            for (const h of geo.buildingsIn(a + p, b + q) || []) {
              for (let k = 0; k < h.pts.length && ok; k += 2) if (Math.hypot(h.pts[k] - x, h.pts[k + 1] - z) < 13) ok = false;
              if (!ok) break;
            }
          }
        }
      }
      S.free[i] = ok ? 1 : 0;
    }
  }

  // What is wanted there: 1 rock, 2 a wall of stones, 0 nothing.
  _want(i, e) {
    const S = this.sides[e], n = this.route.n;
    if (i % 260 < 3) return 0; // (no cut is longer than 1.3 km)
    let r = 0, w = 0;
    for (let k = -4; k <= 4; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      this._see(j);
      if (Math.abs(k) <= 2 && !S.free[j]) return 0;
      const q = 5 - Math.abs(k);
      r += q * S.rise[j];
      w += q;
    }
    r /= w;
    S.R[i] = r;
    if (r > 1.9 + 0.9 * this._n(i, e, 130, 1) + (r > 5 ? -2 : 0)) return 1;
    return this.walls && r > 0.75 + 0.3 * this._n(i, e, 40, 12) && this._n(i, e, 230, 13) > -0.2 ? 2 : 0;
  }

  // The cuts along a length of the route.
  _need(i) {
    const b = Math.floor(i / N0);
    if (this.done[b]) return;
    this.done[b] = 1;
    const n = this.route.n, i0 = b * N0, i1 = Math.min(n, i0 + N0), M = 14;
    for (let e = 0; e < 2; e++) {
      const S = this.sides[e], a0 = Math.max(0, i0 - M), a1 = Math.min(n, i1 + M), want = new Uint8Array(a1 - a0);
      for (let j = a0; j < a1; j++) want[j - a0] = this._want(j, e);
      // (nothing shorter than 30 m, no gap shorter than 10 m; between rock and
      // a wall, 15 m of grass)
      const long = (v, least, by) => {
        for (let j = 0; j < want.length; ) {
          let k = j;
          while (k < want.length && (want[k] === v) === (want[j] === v)) k++;
          if (want[j] === v && k - j < least && j > 0 && k < want.length) want.fill(by < 0 ? want[j - 1] : by, j, k);
          j = k;
        }
      };
      long(0, 2, -1);
      long(1, 6, 2);
      for (let j = 0; j < want.length; j++) if (want[j] === 2) for (let k = -3; k <= 3; k++) if (want[j + k] === 1) want[j] = 0;
      long(2, 6, 0);
      for (let j = i0; j < i1; j++) {
        const o = j - a0;
        let near = 6;
        const kind = (S.T[j] = want[o]);
        if (!kind) continue;
        for (let k = -5; k <= 5; k++) if (want[o + k] !== kind) near = Math.min(near, Math.abs(k));
        const s = j * this.route.ds, sign = e ? Math.exp(-(((((s + 500) % 1000) - 500) / 7) ** 2)) : 0;
        if (kind === 2) {
          S.W[j] = smoothstep(0, 3, near);
          S.C[j] = clamp(0.3 + 0.8 * S.R[j], 1, 2.3) + 0.15 * this._n(j, e, 60, 14);
          S.F[j] = 5 + 0.12 * this._n(j, e, 50, 7) + 1.1 * sign;
          S.G[j] = S.F[j] + 1.1;
          S.P[j] = S.W[j] * clamp(0.12 + 0.3 * this._n(j, e, 17, 10), 0, 0.3);
          continue;
        }
        S.W[j] = smoothstep(0, 4, near);
        S.C[j] = 3.1 + 2.4 * (this._n(j, e, 74, 5) + 0.55) + 1.1 * this._n(j, e, 21, 6) + (S.rise[j] > 5 ? 1.2 : 0);
        // (here and there it stands back: that is where the stones gather)
        const niche = smoothstep(0.12, 0.42, this._n(j, e, 58, 9)) * smoothstep(2, 5, near);
        S.F[j] = 5.8 + 0.6 * this._n(j, e, 47, 7) + 0.3 * this._n(j, e, 14, 8) + 1.1 * sign + 1.9 * niche;
        S.P[j] = S.W[j] * clamp(0.22 + 0.5 * this._n(j, e, 19, 10) + 0.95 * niche, 0, 1.5);
        S.G[j] = S.F[j] + 1.25 + 0.2 * Math.min(S.C[j], S.rise[j]);
      }
    }
  }

  // The ground with its cuts: h, what it would be without them; natural, the
  // hillside itself; road: see roadQuery.
  level(x, z, h, natural, road) {
    const d = road.d, i = road.i;
    if (d < 3.6 || d > 60 || i === undefined) return h;
    const r = this.route, ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az;
    const S = this.sides[(z - az) * vx - (x - ax) * vz > 0 ? 1 : 0], t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
    this._need(i);
    this._need(i + 1);
    const w = mix(S.W[i], S.W[i + 1], t) * smoothstep(60, 46, d);
    if (w <= 0) return h;
    const G = mix(S.G[i], S.G[i + 1], t), C = mix(S.C[i], S.C[i + 1], t), K = mix(S.K[i], S.K[i + 1], t);
    const ry = road.y - 0.3 + 0.2 * smoothstep(3.8, 6.7, d), up = Math.max(0, natural + K * smoothstep(48, 16, d) - ry);
    const built = S.T[i] === 2 || S.T[i + 1] === 2, wide = built ? 0.8 : 2; // (straight up behind a wall)
    const cut = ry + Math.min(up, C + Math.max(0, d - G - wide) * (built ? 0.6 : 1.25)) * smoothstep(G, G + wide, d);
    return h + (cut - h) * w;
  }

  // The heap at the foot of the rock, d metres from the middle of the road, at
  // the point q of the route: how high it is over the ground (m).
  heap(e, q, d) {
    const i = clamp(Math.floor(q), 0, this.route.n - 2), t = q - i, S = this.sides[e], p = mix(S.P[i], S.P[i + 1], t);
    return p <= 0.02 ? 0 : heapAt(p, mix(S.F[i], S.F[i + 1], t) - d);
  }

  // The ground at the foot of the rock, with those heaps: (x, z) => height.
  foot() {
    const f = this.field, r = this.route;
    return (x, z) => {
      const road = f.roadQuery(x, z, 30), y = f.height(x, z);
      if (!road || road.d > 12) return y;
      const i = road.i, ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az, t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      return y + this.heap((z - az) * vx - (x - ax) * vz > 0 ? 1 : 0, i + t, road.d);
    };
  }

  // The stones that have come down on a tile: [{ x, z, y, s, seed }]; often: how
  // many (0 to 1).
  *fallen(t, size, often) {
    const r = this.route, out = [], rnd = mulberry32((t.i * 15485863) ^ (t.j * 32452843) ^ 0x3c6e);
    if (t.dRoad > 40) return out;
    for (let i = 0; i + 1 < r.n; i++) {
      if (Math.abs(r.x[i] - t.cx) > size / 2 + 12 || Math.abs(r.z[i] - t.cz) > size / 2 + 12) continue;
      this._need(i);
      for (let e = 0; e < 2; e++) {
        const S = this.sides[e], p = S.P[i];
        if (S.W[i] < 0.5) continue;
        for (let k = (S.T[i] === 2 ? 0.4 : 0.7 + 4.5 * p) * often; k > 0; k--) {
          const a = rnd(), b = rnd(), c = rnd(), g = rnd();
          if (a > k) continue;
          const wide = heapWide(p), s = 0.1 + 0.2 * b + (0.25 + 0.6 * p) * b ** 6, d = S.F[i] + 0.25 - (wide + 0.5) * c ** 0.8;
          if (d - 0.6 * s < 4.45) continue;
          const [x0, z0] = this._at(i, e, d), x = x0 + r.tx[i] * g * r.ds, z = z0 + r.tz[i] * g * r.ds;
          if (x < t.x0 || z < t.z0 || x >= t.x0 + size || z >= t.z0 + size) continue;
          out.push({ x, y: 0, z, s, seed: Math.floor(a * 1e9), rock: STONES[this.kind] });
        }
      }
      if (i % 40 === 0) yield;
    }
    return out;
  }

  // Inside the rock, or so near that no tree stands there?
  inside(x, z) {
    const road = this.field.roadQuery(x, z, 30);
    if (!road || road.d > 24) return false;
    const r = this.route, i = road.i, S = this.sides[(z - r.z[i]) * (r.x[i + 1] - r.x[i]) - (x - r.x[i]) * (r.z[i + 1] - r.z[i]) > 0 ? 1 : 0];
    this._need(i);
    return S.W[i] > 0.05 && road.d > S.F[i] - 1.9 && road.d < S.G[i] + 2.6;
  }

  // The squares of a tile that a cut crosses, F x F: the ground follows it.
  // (Like those of hummocks.js. skip: marks what is cut finer already.)
  *squares(x0, z0, N, sp, hs, ds, W, F, skip) {
    let min = Infinity;
    for (const d of ds) if (d < min) min = d;
    if (min > 16) return null;
    const f = this.field, M = N + 2, fine = new Uint8Array(M * M); // (one square around the tile too)
    let any = false;
    for (let b = -1; b <= N; b++) {
      if (b % 6 === 0) yield;
      for (let a = -1; a <= N; a++) {
        const q = ds[Math.min(W - 1, Math.max(0, b + 1)) * W + Math.min(W - 1, Math.max(0, a + 1))];
        if (q > 19) continue;
        const road = f.roadQuery(x0 + (a + 0.5) * sp, z0 + (b + 0.5) * sp, 40);
        if (!road || road.d > 17) continue;
        const r = this.route, i = road.i, x = x0 + (a + 0.5) * sp, z = z0 + (b + 0.5) * sp, S = this.sides[(z - r.z[i]) * (r.x[i + 1] - r.x[i]) - (x - r.x[i]) * (r.z[i + 1] - r.z[i]) > 0 ? 1 : 0];
        this._need(i);
        this._need(i + 1);
        if (S.W[i] + S.W[i + 1] <= 0 || road.d > S.G[i] + 2 + 3.7 || road.d < S.F[i] - 3.7) continue;
        if (a >= 0 && b >= 0 && a < N && b < N && skip[b * N + a]) continue;
        fine[(b + 1) * M + a + 1] = 1;
        any = true;
      }
    }
    if (!any) return null;
    const is = (b, a) => fine[(b + 1) * M + a + 1], k = (b, a) => (b < 0 || a < 0 || b > N || a > N ? 0 : is(b, a) && is(b - 1, a) && is(b, a - 1) && is(b - 1, a - 1) ? 1 : 0);
    const L = N * F + 3, seen = new Float32Array(L * L).fill(NaN), Q = F + 3, zero = new Float32Array(Q * Q), out = [];
    for (let b = 0; b < N; b++) {
      for (let a = 0; a < N; a++) {
        if (!is(b, a)) continue;
        const o = (b + 1) * W + a + 1, H = new Float32Array(Q * Q), w00 = k(b, a), w10 = k(b, a + 1), w01 = k(b + 1, a), w11 = k(b + 1, a + 1);
        for (let m = 0; m < Q; m++) {
          for (let l = 0; l < Q; l++) {
            const u = (l - 1) / F, v = (m - 1) / F, cu = clamp(u, 0, 1), cv = clamp(v, 0, 1), g = (b * F + m) * L + a * F + l;
            const flat = (hs[o] * (1 - cu) + hs[o + 1] * cu) * (1 - cv) + (hs[o + W] * (1 - cu) + hs[o + W + 1] * cu) * cv;
            const w = (w00 * (1 - cu) + w10 * cu) * (1 - cv) + (w01 * (1 - cu) + w11 * cu) * cv;
            if (Number.isNaN(seen[g])) seen[g] = f.height(x0 + (a + u) * sp, z0 + (b + v) * sp);
            H[m * Q + l] = flat + (seen[g] - flat) * w;
          }
        }
        out.push({ a, b, F, H, B: zero, C: zero });
        yield;
      }
    }
    return out;
  }

  // The cut that goes past the point i of the route: all that is needed to lay
  // the rock along it, point by point.
  _run(e, i) {
    const S = this.sides[e], n = this.route.n, W = (j) => (this._need(j), S.W[j]);
    let a = i, b = i;
    while (a > 0 && W(a - 1) > 0) a--;
    while (b < n - 1 && W(b + 1) > 0) b++;
    const key = a + '/' + e;
    if (this.runs.has(key)) return this.runs.get(key);
    const r = this.route, f = this.field, m = b - a + 1, wall = S.T[a] === 2 || S.T[b] === 2 || S.T[i] === 2, R = { e, a, b, m, wall, S: strips()[wall ? 'wall' : this.kind] };
    for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'W', 'F', 'P']) R[k] = new Float32Array(m);
    const h = (n) => ((Math.sin((a + 1) * 12.9898 + e * 78.233 + n * 37.719) * 43758.5453) % 1 + 1) % 1;
    R.lean = wall ? 0.1 : 0.12 + 0.12 * h(1);
    const wide = wall ? 0.8 : 2, shelf = wall ? 1 : SHELF * 0.45;
    let tall = 0;
    for (let j = 0; j < m; j++) {
      const q = a + j, [x, z] = this._at(q, e, S.F[q]), o = e ? 1 : -1, s = smoothstep(0, 0.4, S.W[q]);
      R.X[j] = x;
      R.Z[j] = z;
      R.OX[j] = r.tz[q] * o; // (toward the road)
      R.OZ[j] = -r.tx[q] * o;
      R.Y[j] = r.y[q] - 0.5;
      R.W[j] = S.W[q];
      R.F[j] = S.F[q];
      R.P[j] = S.P[q];
      const [tx, tz] = this._at(q, e, S.G[q] + wide + 0.1), top = f.height(tx, tz) - R.Y[j], end = S.G[q] + wide + shelf, [ex, ez] = this._at(q, e, end);
      R.H[j] = Math.max(0.3, top + 0.12) * s - (1 - s) * 0.9;
      R.D[j] = Math.max(1.2, end - S.F[q] - R.lean * Math.max(0, R.H[j]));
      R.E[j] = f.height(ex, ez) - R.Y[j] - 0.45 - (1 - s) * 0.8;
      if (j) R.U[j] = R.U[j - 1] + Math.hypot(x - R.X[j - 1], z - R.Z[j - 1]);
      tall = Math.max(tall, R.H[j]);
    }
    R.size = wall ? 1 : clamp((tall + 2.8) / R.S.H, 0.9, 1.35);
    R.v0 = wall ? -0.1 - 0.4 * h(2) : -0.1 - h(2) * Math.max(0, R.S.H * R.size - tall - 3) * 0.8;
    R.off = h(3) * R.S.L * R.size;
    R.dir = h(4) < 0.5 ? 1 : -1;
    R.last = 0;
    this.runs.set(key, R);
    return R;
  }

  // Further up, the rock comes through the slope in steps: faces along the
  // contour lines, with a ledge behind each. (Runs like those of the road.)
  *steps(t, size, bare) {
    const f = this.field, geo = f.geo, out = [], CELL = 25, n = size / CELL, rnd = mulberry32((t.i * 83492791) ^ (t.j * 29663) ^ 0x2f1b);
    const roads = geo && geo.roads && geo.roads.length ? roadsNear(geo.roads, t.x0 - 20, t.z0 - 20, t.x0 + size + 20, t.z0 + size + 20) : [];
    const g = { x: 0, z: 0, t: 0 }, slope = (x, z) => {
      g.x = (f.height(x + 4, z) - f.height(x - 4, z)) / 8;
      g.z = (f.height(x, z + 4) - f.height(x, z - 4)) / 8;
      g.t = Math.hypot(g.x, g.z);
      return g;
    };
    const free = (x, z) => {
      const q = f.roadQuery(x, z, 24);
      return (!q || q.d > 17) && !(roads.length && roadGap(roads, x, z) < 6) && !(geo && geo.waterAt(x, z) > 0);
    };
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const x = t.x0 + (a + rnd()) * CELL, z = t.z0 + (b + rnd()) * CELL, luck = rnd(), long = 3 + rnd() * 6, tall = 1.4 + 2.6 * rnd() * rnd(), drift = (rnd() - 0.5) * 0.14, h1 = rnd(), h2 = rnd(), h3 = rnd();
        if (out.length >= 9) return out;
        const away = f.routeDistance(x, z);
        if (away > 170 || luck > 0.9 * smoothstep(170, 50, away)) continue;
        const s = slope(x, z);
        // (steep ground, or where the photo shows rock)
        const p = smoothstep(0.62, 1.1, s.t) * 0.4 + (s.t > 0.38 && bare ? 0.4 * bare(x, z) : 0);
        if (luck > p || !free(x, z)) continue;
        yield;
        const way = [[], []];
        for (const k of [0, 1]) {
          let px = x, pz = z;
          for (let q = 0; q < long / 2; q++) {
            slope(px, pz);
            if (g.t < 0.34) break;
            const o = k ? 1 : -1, ux = (-g.z / g.t) * o + (g.x / g.t) * drift * o, uz = (g.x / g.t) * o + (g.z / g.t) * drift * o;
            px += ux * 3;
            pz += uz * 3;
            if (!free(px, pz)) break;
            way[k].push([px, pz]);
          }
        }
        const line = [...way[0].reverse(), [x, z], ...way[1]], m = line.length;
        if (m < 4) continue;
        const R = { e: 0, a: Math.floor(h1 * 1e4), b: 0, m, S: strips()[this.kind], lean: 0.14 + 0.2 * h2, free: true };
        for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'W', 'F']) R[k] = new Float32Array(m);
        for (let j = 0; j < m; j++) {
          const [px, pz] = line[j], c = slope(px, pz), tt = Math.max(0.3, c.t), q = smoothstep(0, 0.34, Math.min(j, m - 1 - j) / (m - 1) + 0.02), H = tall * q * (0.8 + 0.4 * this.noise.noise(px / 9, pz / 9)), ox = -c.x / tt, oz = -c.z / tt, l = Math.hypot(ox, oz) || 1;
          R.X[j] = px;
          R.Z[j] = pz;
          R.OX[j] = ox / l; // (down the slope)
          R.OZ[j] = oz / l;
          R.Y[j] = f.height(px, pz) - 0.5;
          R.H[j] = H + 0.5 - (1 - q) * 0.8;
          const back = R.lean * H + Math.max(0.8, (H / tt) * 0.95);
          R.D[j] = back - R.lean * H;
          R.E[j] = f.height(px - R.OX[j] * back, pz - R.OZ[j] * back) - R.Y[j] - 0.35;
          R.W[j] = q;
          R.F[j] = NEAR + 2;
          if (j) R.U[j] = R.U[j - 1] + Math.hypot(px - R.X[j - 1], pz - R.Z[j - 1]);
        }
        R.size = 0.85 + 0.3 * h3;
        R.v0 = -h1 * Math.max(0, R.S.H * R.size - tall - 2.5);
        R.off = h2 * R.S.L * R.size;
        R.dir = h3 < 0.5 ? 1 : -1;
        R.last = 0;
        out.push([R, 0, m - 1]);
      }
    }
    return out;
  }

  // The rock of a tile: one mesh, or null. (A job, see slices.js.)
  *faces(t, { shadows = false, S: size = 250, tone = null, bare = null } = {}) {
    if (t.dRoad > 170) return null;
    const r = this.route, parts = [];
    for (let e = 0; e < 2 && t.dRoad < 40; e++) {
      for (let i = 0; i + 1 < r.n; ) {
        const inside = (j) => {
          const x = (r.x[j] + r.x[j + 1]) / 2 - t.x0, z = (r.z[j] + r.z[j + 1]) / 2 - t.z0;
          return x >= 0 && z >= 0 && x < size && z < size;
        };
        if (!inside(i)) {
          i++;
          continue;
        }
        this._need(i);
        this._need(i + 1);
        const W = this.sides[e].W;
        if (W[i] <= 0 && W[i + 1] <= 0) {
          i++;
          continue;
        }
        const R = this._run(e, W[i] > 0 ? i : i + 1);
        let j = i;
        while (j + 1 < r.n && j < R.b && inside(j)) j++;
        if (j === i) j = i + 1;
        parts.push([R, Math.max(0, i - R.a), Math.min(R.m - 1, j - R.a)]);
        i = j;
      }
    }
    yield;
    parts.push(...(yield* this.steps(t, size, bare)));
    if (!parts.length) return null;
    const ground = tone && groundTone(tone), group = new THREE.Group();
    group.name = 'rock';
    for (const wall of [false, true]) {
      const some = parts.filter(([R]) => !!R.wall === wall);
      if (!some.length) continue;
      const mesh = yield* this._mesh(t, size, some, { shadows, tone: ground, kind: wall ? 'wall' : this.kind });
      if (mesh) group.add(mesh);
    }
    return group.children.length ? group : null;
  }

  *_mesh(t, size, parts, { shadows, tone, kind }) {
    const out = { pos: [], nor: [], uv: [], turn: [], side: [], tone: [], idx: [[], []], n: 0, cx: t.cx, cz: t.cz }, opts = { shadows, tone, noise: this.noise };
    for (const [R, j0, j1] of parts) {
      yield;
      if (R.free) {
        // (seen from further away: its large forms are enough)
        const k = out.idx[1].length;
        yield* lay(R, -1, R.U[j1] + 1, 1, out, opts);
        for (let q = k; q < out.idx[1].length; q++) out.idx[0].push(out.idx[1][q]);
        continue;
      }
      for (let l = 0; l < 2; l++) {
        yield* lay(R, R.U[j0], j1 === R.m - 1 ? R.U[j1] + 1 : R.U[j1], l, out, opts);
        yield;
      }
      if (j1 > j0) yield* apron(R, j0, j1, out, this.noise, tone);
    }
    if (!out.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(out.nor), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.uv), 2));
    g.setAttribute('aTurn', new THREE.BufferAttribute(new Int8Array(out.turn), 4, true));
    g.setAttribute('aSide', new THREE.BufferAttribute(new Uint8Array(out.side), 4, true));
    g.setAttribute('aTone', new THREE.BufferAttribute(new Uint8Array(out.tone), 4, true));
    const near = out.idx[0].length, idx = new (out.n > 65535 ? Uint32Array : Uint16Array)(near + out.idx[1].length);
    idx.set(out.idx[0]);
    idx.set(out.idx[1], near);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, rockMaterial(kind));
    mesh.name = kind === 'wall' ? 'stone wall' : 'rock';
    mesh.castShadow = mesh.receiveShadow = shadows;
    // (all of it from near, its large forms from afar and for its shadow)
    const box = { x: t.cx, z: t.cz }, whole = idx.length;
    mesh.onBeforeRender = (_r, _s, cam) => {
      const p = cam.matrixWorld.elements, d = Math.hypot(Math.max(0, Math.abs(p[12] - box.x) - size / 2), Math.max(0, Math.abs(p[14] - box.z) - size / 2));
      if (d < FINE_END) g.setDrawRange(0, near);
      else g.setDrawRange(near, whole - near);
    };
    mesh.onBeforeShadow = () => g.setDrawRange(near, whole - near);
    return mesh;
  }
}
const FINE_END = 60; // beyond, only the large forms (m)

// ------------------------------------------------------------- laying it ---
// Where U metres along a run is: its foot, the way out, the height of the face.
const P = { x: 0, z: 0, ox: 0, oz: 0, y: 0, h: 0, d: 0, e: 0, w: 0, f: 0, p: 0 };
function along(R, U) {
  let j = clamp(R.last, 0, R.m - 2);
  while (j > 0 && R.U[j] > U) j--;
  while (j < R.m - 2 && R.U[j + 1] < U) j++;
  R.last = j;
  const t = (U - R.U[j]) / (R.U[j + 1] - R.U[j] || 1), k = clamp(t, 0, 1), a = Math.max(0, j - 1), b = Math.min(R.m - 1, j + 2), t2 = t * t, t3 = t2 * t;
  // (a smooth curve through the points)
  const c = (A) => {
    if (t < 0 || t > 1) return A[j] + (A[j + 1] - A[j]) * t;
    return 0.5 * (2 * A[j] + (A[j + 1] - A[a]) * t + (2 * A[a] - 5 * A[j] + 4 * A[j + 1] - A[b]) * t2 + (3 * A[j] - A[a] - 3 * A[j + 1] + A[b]) * t3);
  };
  const m = (A) => A[j] + (A[j + 1] - A[j]) * k;
  P.x = c(R.X);
  P.z = c(R.Z);
  const ox = m(R.OX), oz = m(R.OZ), l = Math.hypot(ox, oz) || 1;
  P.ox = ox / l;
  P.oz = oz / l;
  P.y = m(R.Y);
  P.h = m(R.H);
  P.d = m(R.D);
  P.e = m(R.E);
  P.w = m(R.W);
  P.f = m(R.F);
  if (R.P) P.p = m(R.P);
  return P;
}

const SUN = [SUN_DIR.x, SUN_DIR.y, SUN_DIR.z];
const i8 = (v) => Math.round(clamp(v, -1, 1) * 127), u8 = (v) => Math.round(clamp(v, 0, 1) * 255);
const GROUND = [0.095, 0.105, 0.04, 0];

// What grows on its ledges, from the colour of the ground there: a meadow, dry
// grass, the floor of a wood, snow. (color: gives a THREE.Color)
function groundTone(color) {
  const seen = new Map();
  return (x, z, y) => {
    const key = Math.floor(x / 4) * 65536 + Math.floor(z / 4);
    let g = seen.get(key);
    if (g) return g;
    const c = color(x, z, y), l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, hi = Math.max(c.r, c.g, c.b, 1e-3), sat = (hi - Math.min(c.r, c.g, c.b)) / hi;
    const green = smoothstep(0.88, 1.08, c.g / Math.max(c.r, 1e-3)), wood = 1 - smoothstep(0.045, 0.11, l), k = clamp((l / 0.2) ** 0.35, 0.78, 1.25);
    g = [mix(mix(0.14, 0.082, green), 0.062, wood) * k, mix(mix(0.124, 0.1, green), 0.048, wood) * k, mix(mix(0.058, 0.034, green), 0.022, wood) * k, smoothstep(0.48, 0.66, l) * (1 - smoothstep(0.1, 0.22, sat))];
    seen.set(key, g);
    return g;
  };
}

// The rock from U0 to U1, bent along the run; over the edge it lies back and
// goes under the ground.
function* lay(R, U0, U1, lod, out, { shadows, tone, noise }) {
  const { S, size, v0, off, dir, lean } = R, q = S.lods[lod], L = S.L * size, flip = dir * (R.e ? -1 : 1) < 0, idx = out.idx[lod];
  // s: metres along the strip, enlarged
  const s0 = dir > 0 ? U0 + off : off - U1, s1 = dir > 0 ? U1 + off : off - U0, c = [0, 0, 0];
  for (let k = Math.floor(s0 / L); k <= Math.floor(s1 / L); k++) {
    const at = new Int32Array(q.n).fill(-1);
    for (let t = 0; t < q.nt; t++) {
      if (t % 900 === 899) yield;
      const s = k * L + q.mid[t] * size;
      if (s < s0 || s >= s1) continue;
      const lo = q.lo[t] * size + v0, hi = q.hi[t] * size + v0;
      if (hi < -0.35) continue;
      const p = along(R, dir > 0 ? s - off : off - s);
      if (lo > p.h + p.d + 0.2) continue;
      for (let m = 0; m < 3; m++) {
        const o = q.I[t * 3 + m];
        c[m] = at[o] >= 0 ? at[o] : (at[o] = point(R, k * L + q.V[o * 4] * size, q.V[o * 4 + 1] * size + v0, q.V[o * 4 + 2] * size, q.V[o * 4 + 3], out, shadows, tone, noise));
      }
      if (flip) idx.push(c[0], c[2], c[1]);
      else idx.push(c[0], c[1], c[2]);
    }
  }
}

function point(R, s, v, rel, up, out, shadows, tone, noise) {
  const { S, size, v0, off, dir, lean } = R, U = dir > 0 ? s - off : off - s, p = along(R, U);
  // (its top goes up and down)
  const wall = !!R.wall, h = p.h + (wall ? 0.05 * noise.noise(U / 1.3, R.a) : p.h > 0.5 ? 0.34 * noise.noise(U / 3.3, R.a) + 0.5 * noise.noise(U / 9.1, R.a + 7) : 0), back = Math.max(0, v - h), q = Math.min(1.3, back / p.d);
  // (never on the road)
  let a = wall ? rel : rel * 0.85;
  const most = p.f - NEAR;
  if (a > most * 0.5) a = most * (1 - 0.5 * Math.exp(1 - a / (most * 0.5)));
  // the frame of the surface there: leaning a little, then lying back
  const lie = Math.atan(lean) + (wall ? smoothstep(-0.02, 0.05, v - h) : smoothstep(-0.25, 0.55, v - h)) * (1.42 - Math.atan(lean) - Math.atan2(p.e - p.h, p.d) * 0.8), co = Math.cos(lie), si = Math.sin(lie);
  let d, y; // (behind the foot, up)
  if (back <= 0) {
    d = lean * v - a;
    y = v;
  } else {
    d = lean * h + back - a * (1 - q) * 0.6;
    y = wall ? h + (p.e - h) * smoothstep(0.3, 1, q) + 0.4 * a * (1 - q) : h + (p.e - h) * q + 0.3 * Math.sin(Math.min(1, q) * Math.PI) + a * (1 - q) * 0.55;
  }
  const x = p.x - p.ox * d, z = p.z - p.oz * d, w = p.y + y;
  out.pos.push(x - out.cx, w, z - out.cz);
  out.nor.push(i8(p.ox * co), i8(si), i8(p.oz * co), 0);
  out.uv.push(s / (S.L * size), (v - v0) / (S.H * size));
  // (along the strip, in the world)
  const o = (R.e ? -1 : 1) * dir, tx = p.oz * o, tz = -p.ox * o;
  out.turn.push(i8(tx), i8(tz), i8(o), i8(rel / size / 2.5));
  // the light: does the sun reach it, past the rock around?
  let sun = 1;
  if (!shadows && back <= 0) {
    const so = SUN[0] * p.ox + SUN[2] * p.oz, st = SUN[0] * tx + SUN[2] * tz, su = SUN[1];
    if (so > 0) {
      for (const g of [0.35, 0.8, 1.5, 2.6, 4.2]) {
        const v2 = v + su * g;
        if (v2 > h) break;
        const over = relief(S, (s + st * g) / size, (v2 - v0) / size) * size * 0.85 - (a + (so + lean * su) * g + 0.07);
        if (over > 0) sun = Math.min(sun, 1 - smoothstep(0, 0.22, over));
      }
    }
  }
  const foot = smoothstep(-0.1, 1.3, v - 0.35), ledge = smoothstep(0.42, 0.8, up) * (0.5 + 0.5 * noise.noise(x / 2.3, z / 2.3 + w));
  out.side.push(u8(sun), u8(0.62 + 0.38 * foot), u8(wall ? smoothstep(0.2, 0.36, q + 0.12 * noise.noise(U / 1.1, back + 50)) : Math.max(smoothstep(0.03, 0.4, q + 0.22 * noise.noise(U / 1.7, back + 50)), 0.62 * ledge)), 0);
  const g = tone ? tone(x, z, w) : GROUND;
  out.tone.push(u8(Math.sqrt(g[0])), u8(Math.sqrt(g[1])), u8(Math.sqrt(g[2])), u8(g[3] || 0));
  return out.n++;
}

// What has fallen: gravel and stones heaped against its foot. (Its edge is
// ragged, and the grass comes over it.)
const HEAP = [0, 0.3, 0.55, 0.78, 1.04];
function* apron(R, j0, j1, out, noise, tone) {
  const U0 = R.U[j0], U1 = R.U[j1], n = Math.max(1, Math.round((U1 - U0) / 0.8));
  let last = -1, was = 0;
  for (let k = 0; k <= n; k++) {
    if (k % 50 === 49) yield;
    const U = U0 + ((U1 - U0) * k) / n, p = along(R, U), q = p.p, here = out.n, wide = heapWide(q);
    for (const l of HEAP) {
      const j = (0.16 + 0.12 * q) * noise.noise(U / 0.9, l * 3 + 5) * smoothstep(0, 0.5, l), d = Math.min(-0.5 + (wide + 0.5) * l + j, p.f - 4.3), x = p.x + p.ox * d, z = p.z + p.oz * d;
      const at = p.f - d, g = tone ? tone(x, z, p.y) : GROUND, si = 0.62 * (1 - 0.6 * l), up = Math.sqrt(1 - si * si);
      // (the ground there, then the heap over it; under it at its edge)
      const y = 0.2 + 0.2 * smoothstep(3.8, 6.7, at) + heapAt(q, d) * (1 + 0.35 * noise.noise(x / 0.9, z / 0.9)) - 0.1 * smoothstep(0.8, 1.04, l);
      out.pos.push(x - out.cx, p.y + y, z - out.cz);
      out.nor.push(i8(p.ox * si), i8(up), i8(p.oz * si), 0);
      out.uv.push((x - out.cx) / 1.5625, (z - out.cz) / 1.5625); // (it goes on across the tiles)
      out.turn.push(127, 0, 127, 0);
      out.side.push(u8(1), u8(0.6 + 0.4 * smoothstep(0, 0.5, l)), u8(smoothstep(0.45, 0.95, l + 0.3 * noise.noise(x / 1.3, z / 1.3) - 0.12 * q)), 255);
      out.tone.push(u8(Math.sqrt(g[0])), u8(Math.sqrt(g[1])), u8(Math.sqrt(g[2])), u8(g[3] || 0));
      out.n++;
    }
    if (last >= 0 && q + was > 0.1) {
      for (let r = 0; r + 1 < HEAP.length; r++) {
        const a = last + r, b = last + r + 1, c = here + r, d = here + r + 1, T = R.e ? [a, c, b, c, d, b] : [a, b, c, c, b, d];
        for (const l of out.idx) l.push(...T);
      }
    }
    last = here;
    was = q;
  }
}

// ----------------------------------------------------------- the material ---
// The picture of a strip: how the rock faces (rg), its light with the shade of
// its cracks (b), its hue, from cold to warm (a). One reading for all of it.
const PICS = new Map();
function picture(kind) {
  const lv = photoLevel(), key = kind + (lv.ground < 1024 ? 's' : '');
  if (PICS.has(key)) return PICS.get(key);
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 158, 128]), 1, 1);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.MirroredRepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Math.max(4, lv.aniso);
  t.needsUpdate = true;
  PICS.set(key, t);
  const il = new THREE.ImageLoader(), f = 'assets/materials/rock/' + kind;
  t.userData.ready = Promise.all([il.loadAsync(f + '.jpg'), il.loadAsync(f + '_h.jpg')]).then(([a, b]) => {
    const k = lv.ground < 1024 ? 0.75 : 1, w = Math.round(a.naturalWidth * k), h = Math.round(a.naturalHeight * k), c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), px = (im) => {
      g.imageSmoothingQuality = 'high';
      g.drawImage(im, 0, 0, w, h);
      return g.getImageData(0, 0, w, h).data;
    };
    const A = px(a), out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(A.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const B = px(b);
    for (let y = 0; y < h; y++) for (let x = 0, o = y * w * 4 + 3, i = (h - 1 - y) * w * 4; x < w; x++, o += 4, i += 4) out[o] = B[i];
    t.dispose(); // (another size: the texture is created again)
    t.image = { data: out, width: w, height: h };
    t.needsUpdate = true;
  }).catch((e) => console.warn('rock', kind, e && e.message));
  return t;
}

const f3 = (a) => `vec3(${a.map((v) => (+v).toFixed(5)).join(', ')})`;
const VERT_HEAD = `
attribute vec4 aTurn; // the way along the strip (x, z); which hand it is; how far out (2.5 m)
attribute vec4 aSide; // sun, light of the sky, plants, 1: fallen stones
attribute vec4 aTone; // the ground around (square roots), snow
varying vec2 vRkUv;
varying vec4 vRkT, vRkA, vRkC;
varying vec3 vRkO, vRkP;
`;
const VERT_BODY = `
vRkUv = uv;
vRkT = aTurn;
vRkA = aSide;
vRkC = aTone;
vRkO = normal;
vRkP = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;
const FRAG_HEAD = `
varying vec2 vRkUv;
varying vec4 vRkT, vRkA, vRkC;
varying vec3 vRkO, vRkP;
uniform sampler2D uRkPic, uNz;
uniform mediump sampler2DArray uGC;
uniform vec3 uRkCold, uRkWarm, uRkSize; // (size: metres of a strip; how bright its picture may be)
uniform vec2 uRkGrain; // (the grain of the stone: metres of its picture, how much it shows)
uniform float uCapture;
const vec3 RK_SUN = ${f3(SUN)};
vec3 rkN = vec3(0.0, 1.0, 0.0);
float rkSun = 1.0, rkSky = 1.0;
`;
const FRAG_BODY = () => `
{
  float scree = step(0.5, vRkA.w), far = length(cameraPosition - vRkP);
  // how the surface faces
  vec3 O = normalize(vRkO), T = vec3(vRkT.x, 0.0, vRkT.y);
  T = normalize(T - O * dot(T, O));
  vec3 U = cross(O, T) * sign(vRkT.z);
  // the picture was taken from the front: on the sides of the blocks, on the
  // ledges and under them it is read further on, as they go in: not stretched
  vec3 e1 = dFdx(vRkP), e2 = dFdy(vRkP), side = cross(e1, e2);
  side *= dot(side, cameraPosition - vRkP) < 0.0 ? -1.0 : 1.0;
  vec3 b = vec3(dot(side, T), dot(side, U), dot(side, O)), c = abs(b);
  vec2 at = vRkUv * uRkSize.xy, ax = dFdx(at), ay = dFdy(at);
  if (scree < 0.5 && max(c.x, c.y) > c.z * 1.15) {
    float r = vRkT.w * 2.5, rx = dFdx(r), ry = dFdy(r);
    if (c.x > c.y) {
      float s = b.x < 0.0 ? 1.0 : -1.0;
      at.x += s * r; ax.x += s * rx; ay.x += s * ry;
      vec3 t = O * s;
      O = -T * s;
      T = t;
    } else {
      float s = b.y < 0.0 ? 1.0 : -1.0;
      at.y += s * r; ax.y += s * rx; ay.y += s * ry;
      vec3 t = O * s;
      O = -U * s;
      U = t;
    }
  }
  vec2 k = 1.0 / uRkSize.xy;
  vec4 pic = textureGrad(uRkPic, at * k, ax * k, ay * k), z1 = texture2D(uNz, at * vec2(0.19, 0.031) + 0.3), z2 = texture2D(uNz, vRkP.xz * 0.031 + vRkP.y * 0.043);
  vec2 a = (pic.xy * 2.0 - 1.00392) * (1.0 - scree);
  rkN = normalize(T * a.x + U * a.y + O * sqrt(max(1.0 - dot(a, a), 0.04)));
  // the grain of the stone, or the stones that fell
  vec2 q = scree > 0.5 ? vRkUv : at / uRkGrain.x, dx = scree > 0.5 ? dFdx(vRkUv) : ax / uRkGrain.x, dy = scree > 0.5 ? dFdy(vRkUv) : ay / uRkGrain.x;
  float layer = scree > 0.5 ? ${layerOf('SCREE')}.0 : ${layerOf('ROCK')}.0;
  vec4 g = textureGrad(uGC, vec3(q, layer), dx * 0.75, dy * 0.75);
  float grain = dot(g.rgb, vec3(0.2126, 0.7152, 0.0722)) / (scree > 0.5 ? ${layerLight('SCREE').toFixed(4)} : ${layerLight('ROCK').toFixed(4)});
  float light = mix(pic.b * pic.b * uRkSize.z, 0.72, scree);
  light *= mix(1.0, clamp(grain, 0.25, 2.0), mix(uRkGrain.y, 1.0, scree));
  // seen from near: the sides of its grain that face the sun
  float near = 1.0 - smoothstep(9.0, 26.0, far);
  if (near > 0.0) {
    vec2 sd = scree > 0.5 ? RK_SUN.xz : vec2(dot(RK_SUN, T), dot(RK_SUN, U));
    float h = textureGrad(uGC, vec3(q + sd * (0.012 + 0.0006 * far), layer), dx * 0.75, dy * 0.75).a;
    rkSun *= clamp(1.0 + near * 3.0 * (g.a - h), 0.3, 1.7);
    rkSky *= mix(1.0, 0.55 + 0.75 * g.a, near * 0.8);
  }
  // water has run down it, iron has rusted; paler and darker stretches
  float hue = clamp(pic.a + (z2.r - 0.5) * 0.5, 0.0, 1.0), run = smoothstep(0.5, 0.72, z1.r) * (1.0 - scree);
  light *= (0.78 + 0.44 * z2.g) * (1.0 - 0.36 * run);
  hue = mix(hue, 1.0, 0.45 * smoothstep(0.58, 0.75, z1.g));
  vec3 col = mix(uRkCold, uRkWarm, hue) * light;
  // plants and soil where it lies flat, moss on what looks up
  float up = rkN.y + (z1.b - 0.5) * 0.35, green = smoothstep(0.5, 0.78, up * 0.55 + vRkA.z * 0.85 + (grain - 1.0) * 0.12);
  // (between the fallen stones: earth, then grass, first where it is low)
  col = mix(col, vec3(0.085, 0.068, 0.046) * (0.6 + 0.4 * grain), scree * (1.0 - smoothstep(0.22, 0.42, g.a)));
  green = mix(green, smoothstep(-0.1, 0.1, vRkA.z * 1.35 - 0.2 - g.a + (z1.b - 0.5) * 0.3), scree);
  col = mix(col, vRkC.rgb * vRkC.rgb * (0.55 + 0.45 * grain), green);
  col = mix(col, vec3(0.07, 0.078, 0.028) * (0.4 + 0.6 * grain), 0.6 * smoothstep(0.52, 0.8, up) * smoothstep(0.5, 0.66, z2.b) * (1.0 - green) * (1.0 - scree));
  // snow stays on what is flat enough
  float snow = vRkC.a * smoothstep(0.28, 0.5, rkN.y + (g.a - 0.5) * 0.3 + (z1.b - 0.5) * 0.25);
  col = mix(col, vec3(0.8, 0.85, 0.92), snow);
  rkSun = mix(rkSun, 1.0, snow) * vRkA.x;
  rkSky *= vRkA.y;
  diffuseColor.rgb = col;
  if (uCapture > 0.5) {
    float gb = green * (1.0 - snow);
    gl_FragColor = vec4(col, floor(gb * 31.0 + 0.5) + mix(0.75, 0.45, scree) * 0.98);
    return;
  }
}
`;

const MADE = new Map();
export function rockMaterial(kind) {
  const lite = groundLite(), key = kind + (photoLevel().ground < 1024 ? 's' : '') + (lite ? 'L' : '');
  if (MADE.has(key)) return MADE.get(key);
  const K = KINDS[kind] || KINDS.lime, S = strips()[kind], tint = (c) => new THREE.Vector3(...c.map((v) => mix(1, v, K.hue) * K.tone));
  const m = new THREE.MeshLambertMaterial();
  m.name = 'rock';
  m.shadowSide = THREE.DoubleSide;
  const own = { uRkPic: { value: picture(kind) }, uRkCold: { value: tint(S.cold) }, uRkWarm: { value: tint(S.warm) }, uRkSize: { value: new THREE.Vector3(S.L, S.H, S.top) }, uRkGrain: { value: new THREE.Vector2(...(K.grain || [2.5, 0.6])) } };
  m.onBeforeCompile = (sh) => {
    const g = groundUniforms();
    Object.assign(sh.uniforms, own, { uGC: g.uGC, uNz: g.uNz, uCapture: g.uCapture });
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', FRAG_BODY())
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(rkN, 0.0)).xyz), nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= rkSun;\nreflectedLight.indirectDiffuse *= rkSky;');
  };
  m.customProgramCacheKey = () => 'rock1';
  MADE.set(key, withCloudShadow(m, 'rk'));
  return MADE.get(key);
}

// A piece of it for the warm-up.
export function rockSample(kind = 'lime') {
  const g = new THREE.BufferGeometry(), four = (a) => [a, a, a].flat();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0], 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(four([0, 0, 127, 0])), 4, true));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0.1, 0, 0.05, 0.4], 2));
  g.setAttribute('aTurn', new THREE.BufferAttribute(new Int8Array(four([127, 0, 127, 0])), 4, true));
  g.setAttribute('aSide', new THREE.BufferAttribute(new Uint8Array(four([255, 255, 0, 0])), 4, true));
  g.setAttribute('aTone', new THREE.BufferAttribute(new Uint8Array(four([80, 80, 50, 0])), 4, true));
  g.setIndex([0, 1, 2]);
  return new THREE.Mesh(g, rockMaterial(strips()[kind] ? kind : Object.keys(strips())[0]));
}
