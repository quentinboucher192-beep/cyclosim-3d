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
import * as EARTH from './ground.js';
import { groundUniforms, groundLite, layerOf, lookOf, layerLight, ROCK_TONE, FALLEN } from './ground.js';
import { withCloudShadow, SKY_LOST } from './weather.js';
import { SEASON_GRASS } from './season.js';
import { photoLevel } from './photomats.js';
import { SUN_DIR, whenSun } from './light.js';
import { shapeOnceSent } from './sent.js';
import { lastingMaterials } from './lent.js';
import { roadsNear, roadGap } from './torrents.js';
import { isTown } from './groundphoto.js';
import { walkLevels } from './pavement.js';
import ROCK_GLB from '../../../../assets/models/rock/cliffs.glb';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------- the strips ---
// tone: how much light the rock sends back (albedo); hue: how much of the
// colours of the scan is kept; tint: over it; grain: metres of the picture of
// its grain, along and up; how much it shows, how strong the light and dark of
// the scan are; beds: broken in beds and blocks (layer CLIFF), or grained (ROCK);
// fine: metres of that grain on the ones in beds, from near; of: the scan, if it
// is not its own; dim: how much its relief shows in the shade, by the light of the
// sky; slope: its tone on the slopes, if another.
const KINDS = {
  lime: { tone: 0.225, hue: 0.6, tint: [0.98, 1, 1.03], grain: [4.2, 3.4, 0.5, 0.68], beds: 1, fine: [1.5, 1.5] }, // (pale, beige and grey)
  gran: { tone: 0.2, hue: 0.12, tint: [0.98, 1, 1.03], grain: [1.4, 1.4, 0.75, 0.85] }, // (grey, grained)
  schi: { of: 'gran', tone: 0.195, hue: 0.3, tint: [0.96, 1, 1.05], grain: [1.4, 1.4, 0.75, 0.85], dim: 0.5, slope: [0.126661, 0.122924, 0.121232] }, // (brown-grey blocks: the scan of the granite; that of the sheets was only a blur on a long cut)
  wall: { tone: 0.19, hue: 0.8, tint: [1, 1, 1], grain: [1.25, 1.25, 0.25, 0.85] }, // (built of stones)
};
const STONES = { lime: 2, gran: 0, schi: 3 }; // (which of the rocks of boulders.js)
const tint = (c, K) => c.map((v, k) => mix(1, v, K.hue) * K.tint[k] * K.tone);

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
      // (W: how much its picture, taken from the front, is drawn out at a point)
      const P = read(p), I = read(i), V = new Float32Array(P.length), W = new Float32Array(P.length / 4), sum = new Float32Array(P.length / 4), nt = I.length / 3, mid = new Float32Array(nt), lo = new Float32Array(nt), hi = new Float32Array(nt);
      for (let k = 0; k < P.length; k++) V[k] = k % 4 === 3 ? P[k] / 1000 : P[k] / J.extras.unit;
      for (let t = 0; t < nt; t++) {
        const [a, c, d] = [I[t * 3] * 4, I[t * 3 + 1] * 4, I[t * 3 + 2] * 4];
        mid[t] = (V[a] + V[c] + V[d]) / 3;
        lo[t] = Math.min(V[a + 1], V[c + 1], V[d + 1]);
        hi[t] = Math.max(V[a + 1], V[c + 1], V[d + 1]);
        const x = V[c] - V[a], y = V[c + 1] - V[a + 1], z = V[c + 2] - V[a + 2], u = V[d] - V[a], v = V[d + 1] - V[a + 1], w = V[d + 2] - V[a + 2];
        const front = Math.abs(x * v - y * u), all = Math.sqrt(front * front + (y * w - z * v) ** 2 + (z * u - x * w) ** 2), out = all > 0 ? all * Math.min(1, Math.log2(all / Math.max(front, 0.06 * all)) / 2.5) : 0;
        for (const p of [a, c, d]) {
          W[p / 4] += out;
          sum[p / 4] += all;
        }
      }
      for (let k = 0; k < W.length; k++) W[k] /= sum[k] || 1;
      return { V, W, I, mid, lo, hi, n: P.length / 4, nt };
    });
    STRIPS[name] = { name, L: q.L, H: q.H, lods, map: read(q.map[0]), mw: q.map[1], mh: q.map[2], cold: q.cold, warm: q.warm, top: q.top };
  }
  for (const [name, K] of Object.entries(KINDS)) if (K.of && STRIPS[K.of]) STRIPS[name] = { ...STRIPS[K.of], name };
  return STRIPS;
}

// Heaps: p, how much has fallen; x, metres out from the foot of the rock.
const heapWide = (p) => 0.35 + 1.7 * p;
function heapAt(p, x, w) {
  const t = clamp((x + 0.5) / (w + 0.5), 0, 1);
  return (0.12 + 0.8 * p) * (1 - t) ** 1.5;
}
// (here it comes further, there less; s: metres along the route. Beyond it a
// few stones lie in the grass, over STRAY metres more or less)
const STRAY = 3;
const spread = (noise, p, s, e) => heapWide(p) * (1 + 0.5 * noise.noise(s / 6.3, e * 31.7 + 40) + 0.16 * noise.noise(s / 2.6, e * 31.7 + 60));

const lumps = (noise, x, z) => 1 + 0.2 * noise.noise(x / 1.8, z / 1.8) + 0.3 * noise.noise(x / 4.3 + 9, z / 4.3);

// How far out the rock is at (s, v) of a strip.
function relief(S, s, v) {
  const x = (((s / S.L) % 1) + 1) * S.mw - 0.5, y = clamp(v * 4 - 0.5, 0, S.mh - 1.001), a = Math.floor(x), b = Math.floor(y), u = x - a, w = y - b, W = S.mw, o = b * W, p = Math.min(S.mh - 1, b + 1) * W, a0 = (a + W) % W, a1 = (a + 1) % W, m = S.map;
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
const SPURS = 246; // (the map of the places where the road goes through a spur)

const HILL = { y: 0, level(x, z, h, natural) { this.y = natural; return h; } };

const LANE = 3.65; // (m from the middle of the road, its verge too: no ground above it there)
const OUT = 7.4; // (as far as the sides of the road go, see shoulder() in terrain.js)
const DROP = 2.5; // (from so high up they end in a wall, even where the lower road is a little further)
export const ASIDE = 3; // (so much, m; only where the ground would lie over that road)

// A large square of the ground, s metres wide, A B and C D high at its corners: where it is a wall it
// is cut along the more level of its two diagonals. All cut the same way, a wall that runs
// across them was folded at each one: blades that face here and there, drawn each its own way.
export const turned = (A, B, C, D, s) => Math.max(A, B, C, D) - Math.min(A, B, C, D) > 1.5 * s && Math.abs(A - D) < 0.7 * Math.abs(B - C);

export class RockCuts {
  constructor(field) {
    const r = (this.route = field.route), n = r.n;
    this.field = field;
    this.noise = new Noise2D(4177 + (Math.abs(Math.round(r.stats.minEle * 7 + r.length)) % 997)); // (no two routes alike)
    this.done = new Uint8Array(Math.ceil(n / N0));
    this.seen = new Uint8Array(n);
    // on each side: the rise of the hillside 8 m from the road; whether it is
    // free; how much of a cut (0 to 1), where its foot is, where the ground
    // behind it begins to rise and up to where; what has fallen at its foot;
    // how much of a bank of earth
    this.sides = [0, 1].map(() => ({ rise: new Float32Array(n), free: new Uint8Array(n), T: new Uint8Array(n), R: new Float32Array(n), W: new Float32Array(n), F: new Float32Array(n), G: new Float32Array(n), C: new Float32Array(n), K: new Float32Array(n), P: new Float32Array(n), B: new Float32Array(n) }));
    this.runs = new Map();
    const m = n >> 1, ll = r.latLon ? r.latLon(r.x[m], r.z[m]) : null;
    this.kind = r.rock || (ll ? rockAt(ll.lat ?? ll[0], ll.lon ?? ll[1]) : 'lime');
    if (!strips()[this.kind]) this.kind = Object.keys(strips())[0];
    this.walls = !!strips().wall && r.stats.maxEle - r.stats.minEle > Math.max(60, 0.015 * r.length); // (in hilly country)
    // (the rock that the ground shows further away is the same)
    const S = strips()[this.kind], K = KINDS[this.kind], a = tint(S.cold, K), b = tint(S.warm, K), on = K.slope || a.map((v, k) => mix(v, b[k], 0.5));
    ROCK_TONE.value.set(...[0.207, 0.183, 0.17].map((v, k) => clamp((0.88 * [1.06, 1, 0.92][k] * on[k]) / v, 0.6, 1.5)));
    // (invented landscapes are flat beside the road: rocky knolls, mostly on one
    // side at a time, as on the flank of a mountain)
    this.knolls = !field.geo && r.stats.maxEle - r.stats.minEle > Math.max(60, Math.min(220, 0.035 * r.length)) ? 1 : 0;
  }

  // The noise along the road (s: metres).
  _n(i, e, len, k = 0) {
    return this.noise.noise((i * this.route.ds) / len + k * 17.3, e * 31.7 + k * 5.1);
  }

  _at(i, e, d) {
    const r = this.route, w = d + (r.extra ? r.extra[i] : 0), o = e ? w : -w;
    return [r.x[i] - r.tz[i] * o, r.z[i] + r.tx[i] * o];
  }

  // What the hillside does beside the point i of the route.
  _see(i) {
    if (this.seen[i]) return;
    this.seen[i] = 1;
    try {
      this._look(i);
    } catch (e) {
      this.field.cuts = this;
      for (const S of this.sides) S.free[i] = 0; // (a ride never fails for a rock)
      console.warn('rock', e);
    }
  }

  _look(i) {
    const r = this.route, f = this.field, geo = f.geo;
    // (how sharply the road turns, over 20 m: to the right, positive)
    const a = Math.max(0, i - 2), b = Math.min(r.n - 1, i + 2), turn = (r.tx[a] * r.tz[b] - r.tz[a] * r.tx[b]) / (Math.max(1, b - a) * r.ds);
    const walk = walkLevels(r), roads = geo && geo.roads && geo.roads.length ? roadsNear(geo.roads, r.x[i] - 24, r.z[i] - 24, r.x[i] + 24, r.z[i] + 24) : [];
    for (let e = 0; e < 2; e++) this.sides[e].rise[i] = this._rise(i, e);
    if (this.knolls) {
      const spur = this._spur(i);
      // (none in front of a side that is high by itself)
      const high = this.sides.map((S) => smoothstep(1, 3.5, S.rise[i])), climbs = f.hill ? f.hill.climbs(i) : 1;
      // (on the flank of a mountain, or where the ground falls away on the other
      // side, the road is cut into this one, more often than not)
      const lean = clamp((f.hill ? f.hill.lean(i) : 0) + clamp((this.sides[1].rise[i] - this.sides[0].rise[i]) / 9, -0.6, 0.6), -1, 1);
      let way = this._n(i, 0, 260, 3);
      way = mix(way, (0.12 + 0.85 * Math.abs(way)) * Math.sign(lean), Math.min(1, 1.6 * Math.abs(lean)));
      for (let e = 0; e < 2; e++) {
        const K = Math.max(0, (e ? 1.3 : -1.3) * way + 0.35 * this._n(i, e, 61, 4) - 0.16) * climbs * smoothstep(-2.5, 0, this.sides[e].rise[i]);
        const S = this.sides[e], was = S.rise[i];
        S.K[i] = 10.5 * Math.tanh(1.25 * K) * (1 - high[1 - e]);
        if (spur) S.K[i] = mix(S.K[i], spur.side === e ? Math.max(0, spur.h + 1.2 + 0.7 * this._n(i, e, 37, 25) - was) : Math.max(S.K[i], 8 + 3 * this._n(i, e, 47, 25) - was), spur.in);
        S.rise[i] += S.K[i];
      }
    }
    for (let e = 0; e < 2; e++) {
      const S = this.sides[e];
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

  // How high the hillside stands over the road there, as level() will get it,
  // without any cut (m).
  _rise(i, e) {
    const f = this.field, y = this.route.y[i] - 0.1, was = f.cuts;
    let rise = 0;
    f.cuts = HILL;
    for (const d of [6.5, 8, 10]) {
      const [x, z] = this._at(i, e, d);
      HILL.y = NaN;
      const h = f.height(x, z);
      rise += ((HILL.y === HILL.y ? HILL.y : h) - y) / 3;
    }
    f.cuts = was;
    return rise;
  }

  // Invented landscapes: here and there the road goes through a spur of the
  // mountain, in a bend or just before one, with rock on both sides for 60 to
  // 250 m. (Found by the bends and the place on the map alone: the same ones at
  // every ride, whatever part of the road is ridden.)
  _spurs(seed = SPURS) {
    const r = this.route, f = this.field, n = r.n, ds = r.ds, of = (this.of = new Int16Array(n)), list = (this.spurs = []);
    if (!r.latLon) return of;
    const map = new Noise2D(seed), m = n >> 1, A = new Float32Array(m), a0 = Math.round(15 / ds), a1 = Math.round(70 / ds), w = Math.round(150 / ds), end = Math.round(160 / ds);
    for (let a = 0; a < m; a++) {
      const i = 2 * a, b = Math.max(0, i - a0), c = Math.min(n - 1, i + a1), [lat, lon] = r.latLon(r.x[i], r.z[i]);
      A[a] = smoothstep(0.08, 0.5, Math.abs(r.tx[b] * r.tz[c] - r.tz[b] * r.tx[c])) + map.noise(lon * 250, lat * 350);
    }
    for (let a = 0; a < m; a++) {
      const i = 2 * a;
      let ok = A[a] > 0 && i > end && i < n - end && (!f.hill || f.hill.climbs(i) > 0.6);
      for (let b = Math.max(0, a - w); ok && b <= Math.min(m - 1, a + w); b++) if (A[b] > A[a] || (A[b] === A[a] && b < a)) ok = false;
      // (not where another leg of the road is near)
      for (let j = 0; ok && j < n; j++) if (Math.abs(j - i) > end && (r.x[j] - r.x[i]) ** 2 + (r.z[j] - r.z[i]) ** 2 < 115 ** 2) ok = false;
      if (!ok) continue;
      const [lat, lon] = r.latLon(r.x[i], r.z[i]), u = (k) => 0.5 + 0.5 * Math.tanh(2.5 * map.noise(lon * 90 + k, lat * 130)), half = (38 + 87 * u(50)) / ds;
      list.push({ i, half, top: 3 + 5 * u(90), side: -1 });
      of.fill(list.length, Math.max(0, Math.ceil(i - half)), Math.min(n, Math.floor(i + half) + 1));
    }
    return of;
  }

  // Is the point i in one of them? side: the one of the valley; h: how high the
  // rock stands there (m): it comes down in steps at both ends; in: 0 at its
  // ends, 1 inside.
  _spur(i) {
    const k = this.knolls ? (this.of || this._spurs())[i] : 0;
    if (!k) return null;
    const q = this.spurs[k - 1], hill = this.field.hill, ds = this.route.ds;
    if (q.side < 0) {
      let a = 0;
      for (const j of [-0.7, -0.35, 0, 0.35, 0.7]) {
        const o = Math.round(q.i + j * q.half);
        a += (hill ? hill.lean(o) : 0) + clamp((this._rise(o, 1) - this._rise(o, 0)) / 9, -0.6, 0.6);
      }
      q.side = a >= 0 ? 0 : 1;
    }
    const u = clamp(((q.half - Math.abs(i - q.i)) * ds) / Math.max(26, 0.5 * q.half * ds), 0, 1), s = 3 * u + 0.35 * this._n(i, 0, 21, 26), a = Math.floor(s);
    return { side: q.side, in: smoothstep(0, 0.4, u), h: q.top * clamp((a + smoothstep(0.45, 1, s - a)) / 3, 0, 1) };
  }

  // What is wanted there: 1 rock, 2 a wall of stones, 0 nothing.
  _want(i, e) {
    const S = this.sides[e], n = this.route.n;
    if (i % 260 < 3) return 0; // (no cut is longer than 1.3 km)
    let r = 0, w = 0, o = 0;
    for (let k = -4; k <= 4; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      this._see(j);
      if (Math.abs(k) <= 2 && !S.free[j]) return 0;
      const q = 5 - Math.abs(k);
      r += q * S.rise[j];
      o += q * this.sides[1 - e].rise[j];
      w += q;
    }
    // (on both sides at once, only where both are high, or through a spur)
    const spur = this._spur(i);
    r = r / w;
    r -= 0.6 * Math.max(0, o / w - 0.5) * (1 - smoothstep(3.5, 6.5, r)) * (spur ? 1 - spur.in : 1);
    S.R[i] = r;
    if (spur && spur.in > 0.15 && r > 1.1) return 1;
    // (rock on the steep ones, now and then on the others; here and there, where
    // the bank is low, a wall)
    const built = this.walls ? this._n(i, e, 230, 13) : -1;
    if (r > Math.min(5.6, 2.9 + 2.4 * this._n(i, e, 130, 1)) && !(r < 2.4 && built > 0.34)) return 1;
    return r > 1.05 + 0.3 * this._n(i, e, 40, 12) && r < 3.4 && built > 0.34 ? 2 : 0;
  }

  // The cuts of a tile, looked for in small steps before its ground is made.
  *ready(x0, z0, size) {
    const r = this.route, n = r.n, seen = new Set();
    for (let i = 0; i < n; i += 4) {
      if (r.x[i] < x0 - 45 || r.z[i] < z0 - 45 || r.x[i] > x0 + size + 45 || r.z[i] > z0 + size + 45) continue;
      const b = Math.floor(i / N0);
      if (seen.has(b)) continue;
      seen.add(b);
      yield* this._length(b);
    }
  }

  *_length(b) {
    if (this.done[b]) return;
    for (let j = Math.max(0, b * N0 - 18); j < Math.min(this.route.n, (b + 1) * N0 + 18); j++) {
      this._see(j);
      if (j % 3 === 0) yield;
    }
    this._need(b * N0);
    yield;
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
        let near = 6, bank = 0;
        for (let k = -3; k <= 3; k++) if (want[o + k] !== undefined && S.free[j + k]) bank += smoothstep(0.35, 1.3, Math.max(S.R[j + k], S.rise[j + k] - S.K[j + k])) / 7;
        S.B[j] = Math.min(1, 1.25 * bank);
        const kind = (S.T[j] = want[o]);
        if (!kind) continue;
        for (let k = -5; k <= 5; k++) if (want[o + k] !== kind) near = Math.min(near, Math.abs(k));
        const s = j * this.route.ds, sign = e ? Math.exp(-(((((s + 500) % 1000) - 500) / 7) ** 2)) : 0;
        if (kind === 2) {
          S.W[j] = smoothstep(0, 3, near);
          S.C[j] = (clamp(0.35 + 0.6 * S.R[j], 0.9, 1.8) + 0.25 * this._n(j, e, 45, 14)) * (0.55 + 0.45 * smoothstep(0, 5, near));
          S.F[j] = 5 + 0.12 * this._n(j, e, 50, 7) + 1.1 * sign;
          S.G[j] = S.F[j] + 1.1;
          S.P[j] = 0; // (nothing falls from it)
          continue;
        }
        S.W[j] = smoothstep(0, 4, near);
        S.C[j] = 2.9 + 2.6 * (this._n(j, e, 74, 5) + 0.5) + 1.7 * this._n(j, e, 23, 6) + 1.2 * smoothstep(4, 6, S.rise[j]);
        // (gullies, where the slope comes down to the road; it is lower at both ends)
        S.C[j] = Math.max(1.3, S.C[j] * (1 - 0.55 * smoothstep(0.42, 0.78, this._n(j, e, 41, 21))) * (0.5 + 0.5 * smoothstep(0, 6, near)));
        const spur = this._spur(j), low = spur && spur.side === e;
        if (spur) S.C[j] = low ? Math.max(0.8, spur.h * (1 + 0.2 * this._n(j, e, 27, 6))) : S.C[j] * (1 + 0.25 * spur.in);
        // (here and there it stands back: that is where the stones gather)
        const niche = smoothstep(0.12, 0.42, this._n(j, e, 58, 9)) * smoothstep(2, 5, near);
        S.F[j] = 5.8 + 0.6 * this._n(j, e, 47, 7) + 0.3 * this._n(j, e, 14, 8) + 1.1 * sign + 1.9 * niche + (low ? 1.6 * (1 - spur.in) ** 2 : 0);
        S.P[j] = S.W[j] * clamp(0.22 + 0.5 * this._n(j, e, 19, 10) + 0.95 * niche, 0, 1.5) * smoothstep(0.8, 3.6, S.rise[j]);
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
    const w = mix(S.W[i], S.W[i + 1], t) * smoothstep(60, 46, d), b = d < 30 ? mix(S.B[i], S.B[i + 1], t) * smoothstep(30, 20, d) : 0;
    if (b > 0 && w < 1) h = mix(h, this._bank(x, z, h, natural, road.y - 0.3, d, i + t), b);
    if (w <= 0) return h;
    const G = mix(S.G[i], S.G[i + 1], t), C = mix(S.C[i], S.C[i + 1], t), K = mix(S.K[i], S.K[i + 1], t);
    const ry = road.y - 0.3 + 0.2 * smoothstep(3.8, 6.7, d), up = natural + K * smoothstep(60, 14, d) - ry;
    const built = S.T[i] === 2 || S.T[i + 1] === 2, wide = built ? 0.8 : 2; // (straight up behind a wall)
    const cut = ry + Math.min(up, C + Math.max(0, d - G - wide) * (built ? 0.6 : 1.25)) * smoothstep(G, G + wide, d);
    return h + (cut - h) * w;
  }

  // Where the hillside only rises a little: the road is cut into the earth, a
  // bank as steep as earth stands, worn and uneven, up to the slope above it.
  _bank(x, z, h, natural, ry, d, q) {
    const N = this.noise, s = q * this.route.ds, up = natural - ry;
    if (up <= 0.15) return h;
    const foot = 5.1 + 0.55 * N.noise(s / 17, 3.1) + 0.4 * N.noise(s / 5.3, 8.7), k = 0.86 + 0.3 * N.noise(s / 23, 5.5), a = d - foot;
    if (a <= 0) return h;
    const rise = k * a * (0.55 + 0.45 * smoothstep(0, 1.4, a)) + (0.3 * N.noise(x / 3.1, z / 3.1) + 0.16 * N.noise(x / 1.35 + 7, z / 1.35)) * smoothstep(0.2, 1.3, a), c = up - rise, r = 0.5 + 0.25 * up;
    // (its edge is rounded, and goes back here and there)
    return Math.max(h, ry + 0.2 + (up + rise - Math.sqrt(c * c + r * r)) / 2 + 0.12 * r);
  }

  // The heap at the foot of the rock, d metres from the middle of the road, at
  // the point q of the route: how high it is over the ground (m).
  heap(e, q, d) {
    const i = clamp(Math.floor(q), 0, this.route.n - 2), t = q - i, S = this.sides[e], p = mix(S.P[i], S.P[i + 1], t);
    return p <= 0.02 ? 0 : heapAt(p, mix(S.F[i], S.F[i + 1], t) - d, spread(this.noise, p, q * this.route.ds, e));
  }

  // The ground at the foot of the rock, with those heaps: (x, z) => height.
  foot(sp) {
    const f = this.field, r = this.route, like = this.surface(sp);
    return (x, z) => {
      const road = f.roadQuery(x, z, 30), y = like(x, z);
      if (!road || road.d > 12) return y;
      const i = road.i, ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az, t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      return y + this.heap((z - az) * vx - (x - ax) * vz > 0 ? 1 : 0, i + t, road.d) * lumps(this.noise, x, z);
    };
  }

  // The ground at the foot of the rock: earth, stones that have rolled into the
  // grass, and its shade (all of it when nothing else draws the shadows).
  // cover: see ground.js (more than 0.6 of bare soil where the litter says FALLEN)
  *foots(t, size, shadows, sp) {
    const r = this.route, { d, C } = t.cover, k = C / t.cover.S, fell = new Set();
    let work = 0;
    for (let i = 0; i + 1 < r.n; i++) {
      if (Math.abs(r.x[i] - t.cx) > size / 2 + 14 || Math.abs(r.z[i] - t.cz) > size / 2 + 14) continue;
      for (let e = 0; e < 2; e++) {
        const S = this.sides[e];
        this._need(i);
        this._need(i + 1);
        // (a steep bank where no cut is: its foot too)
        let bank = null, next = null, w0 = 0, w1 = 0;
        if (S.W[i] + S.W[i + 1] <= 0 && t.dRoad < 40 && (this._scarp(i, e, sp) > 0 || this._scarp(i + 1, e, sp) > 0)) {
          yield* this._bankRuns(e, this._scarp(i, e, sp) > 0 ? i : i + 1, sp);
          // (less and less of it toward its ends)
          const foot = (j) => (j >= 0 && j < r.n ? this._bankFoot(j, e, sp) : null), full = (j) => (foot(j) ? (foot(j - 1) && foot(j + 1) ? 1 : 0.4) : 0);
          bank = foot(i);
          next = foot(i + 1) || bank;
          bank = bank || next;
          w0 = full(i);
          w1 = full(i + 1);
        }
        if (S.W[i] + S.W[i + 1] <= 0 && !bank) continue;
        if (++work % 6 === 0) yield;
        const o = e ? -1 : 1, so = (SUN[0] * r.tz[i] - SUN[2] * r.tx[i]) * -o; // (the sun is on the side of the road, or behind the rock)
        for (let s = 0; s < r.ds; s += 0.4) {
          const q = s / r.ds, w = bank ? mix(w0, w1, q) : mix(S.W[i], S.W[i + 1], q), F = bank ? mix(bank.F, next.F, q) : mix(S.F[i], S.F[i + 1], q), N = bank ? mix(bank.N, next.N, q) : 0, H = (bank ? mix(bank.H, next.H, q) : mix(S.C[i], S.C[i + 1], q)) * w, wall = S.T[i] === 2 || S.T[i + 1] === 2, p = (bank ? w : 1) * spread(this.noise, bank ? mix(bank.P, next.P, q) : mix(S.P[i], S.P[i + 1], q), (i + q) * r.ds, e) * (wall ? 0.4 : 0.8);
          for (let g = 3; g < F + 1.2; g += 0.4) {
            const out = F - g, b = g + (r.extra ? r.extra[i] : 0), a = e ? b : -b, x = r.x[i] - r.tz[i] * a + r.tx[i] * s, z = r.z[i] + r.tx[i] * a + r.tz[i] * s, u = Math.floor((x - t.cover.x0) * k), v = Math.floor((z - t.cover.z0) * k);
            if (u < 0 || v < 0 || u >= C || v >= C) continue;
            const c = (v * C + u) * 4, far = (wall ? 0.5 : STRAY * (0.75 + 0.7 * this.noise.noise(x / 0.9, z / 0.9))) * w, soil = g < 4.1 || out > p + far ? 0 : 255 * (0.86 - 0.24 * clamp(Math.max((out - p) / far, bank ? 0.9 - w : 0), 0, 1)), hid = so < 0 && !shadows ? smoothstep(0.7, -0.5, (Math.max(0, out) / -so) * SUN[1] - H) : 0, dark = 255 * w * Math.max(0.8 * hid, (bank ? 0.72 * smoothstep(1.9, 0.4, N - g) : 0.46 * smoothstep(1.2, 0, out)));
            if (soil > d[c + 1]) {
              d[c + 1] = soil;
              fell.add(v * C + u);
            }
            if (dark > d[c + 3]) d[c + 3] = dark;
          }
        }
      }
    }
    // (one texel further too, so that the mark is whole where the soil thins out)
    for (const o of fell) for (let v = -C; v <= C; v += C) for (let h = -1; h < 2; h++) if ((o % C) + h >= 0 && (o % C) + h < C && o + v >= 0 && o + v < C * C) d[(o + v + h) * 4] = FALLEN;
  }

  // The same where the large squares of the ground stand as a wall and no rock is laid against it: bare earth,
  // small stones and its shade at its foot, not a lawn that ends in a line. (hs: their heights, W of them in a row; fine: those cut finer)
  *sills(t, size, sp, hs, W, fine) {
    const { d, C } = t.cover, k = C / t.cover.S, N = Math.round(size / sp), geo = this.field.geo, wall = new Uint8Array(N * N), at = (t.sill = []);
    let any = false;
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
      const o = (b + 1) * W + a + 1, lo = Math.min(hs[o], hs[o + 1], hs[o + W], hs[o + W + 1]), hi = Math.max(hs[o], hs[o + 1], hs[o + W], hs[o + W + 1]);
      if (hi - lo > 1.1 * sp && this.field.routeDistance(t.x0 + (a + 0.5) * sp, t.z0 + (b + 0.5) * sp) < 34) any = wall[b * N + a] = 1;
    }
    if (!any) return;
    yield;
    const small = new Map();
    for (const q of fine) small.set(q.b * N + q.a, q);
    const H = (x, z) => {
      const u = clamp((x - t.x0) / sp, 0, N - 1e-3), v = clamp((z - t.z0) / sp, 0, N - 1e-3), a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, o = (b + 1) * W + a + 1, A = hs[o], B = hs[o + 1], D = hs[o + W], E = hs[o + W + 1], s = small.get(b * N + a);
      if (s) {
        const l = Math.floor(p * s.F), m = Math.floor(q * s.F), e = p * s.F - l, g = q * s.F - m, j = (m + 1) * (s.F + 3) + l + 1, J = s.H, R = j + s.F + 3;
        return e + g <= 1 ? J[j] + (J[j + 1] - J[j]) * e + (J[R] - J[j]) * g : J[R + 1] + (J[R] - J[R + 1]) * (1 - e) + (J[j + 1] - J[R + 1]) * (1 - g);
      }
      // (a wall is cut along the more level of its diagonals)
      if (Math.max(A, B, D, E) - Math.min(A, B, D, E) > 1.5 * sp && Math.abs(A - E) < 0.7 * Math.abs(B - D)) return p > q ? A + (B - A) * p + (E - B) * q : A + (E - D) * p + (D - A) * q;
      return p + q <= 1 ? A + (B - A) * p + (D - A) * q : E + (D - E) * (1 - p) + (B - E) * (1 - q);
    };
    const near = Math.ceil(2.6 / sp), homes = (geo && geo.buildingsIn(t.i, t.j)) || [], roads = geo && geo.roads && geo.roads.length ? roadsNear(geo.roads, t.x0 - 4, t.z0 - 4, t.x0 + size + 4, t.z0 + size + 4) : [], rnd = mulberry32((t.i * 32452843) ^ (t.j * 86028121) ^ 0x275);
    let work = 0;
    for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
      let beside = false;
      for (let q = Math.max(0, b - near); q <= Math.min(N - 1, b + near); q++) for (let p = Math.max(0, a - near); p <= Math.min(N - 1, a + near); p++) if (wall[q * N + p]) beside = true;
      if (!beside) continue;
      const mx = t.x0 + (a + 0.5) * sp, mz = t.z0 + (b + 0.5) * sp;
      if ((geo && geo.waterAt(mx, mz) > 0) || homes.some((h) => Math.hypot(h.cx - mx, h.cz - mz) < 14)) continue;
      if (++work % 3 === 0) yield;
      for (let v = Math.ceil((t.z0 + b * sp - t.cover.z0) * k - 0.5); (v + 0.5) / k + t.cover.z0 < t.z0 + (b + 1) * sp; v++) for (let u = Math.ceil((t.x0 + a * sp - t.cover.x0) * k - 0.5); (u + 0.5) / k + t.cover.x0 < t.x0 + (a + 1) * sp; u++) {
        if (u < 0 || v < 0 || u >= C || v >= C) continue;
        const c = (v * C + u) * 4;
        // (not where a rock has its own, nor on the verge)
        if (d[c] === FALLEN || d[c + 1] > 153 || d[c + 2] < 43) continue;
        const x = (u + 0.5) / k + t.cover.x0, z = (v + 0.5) / k + t.cover.z0, h = H(x, z);
        // (how far it is to the wall; on the wall, how far down to its foot)
        let far = 9, down = 9, steep = 0, low = true;
        for (let e = 0; e < 8; e++) {
          const cx = Math.cos(e * 0.7854), cz = Math.sin(e * 0.7854);
          let was = h, fell = false;
          for (let r = 0.5; r <= 2.5; r += 0.5) {
            const y = H(x + cx * r, z + cz * r);
            if (r === 0.5) steep = Math.max(steep, y - h);
            if (r < far && y - was > 0.52 && H(x + cx * (r + 1.2), z + cz * (r + 1.2)) - h > 1.9) far = r - 0.25;
            if (was - y > 0.45) {
              fell = true;
              low = false;
            } else if (fell && r < down && was - y < 0.3) down = r - 0.25;
            was = y;
          }
        }
        const on = steep > 0.45, out = on ? (low ? 0 : down) : far;
        if (out > 2.6 || (roads.length && roadGap(roads, x, z) < 0.6)) continue;
        const n = this.noise, rag = 0.9 * n.noise(x / 4.7, z / 4.7) + 0.5 * n.noise(x / 1.4 + 7, z / 1.4), wide = Math.max(0.1, (on ? 1.5 : 1.35) + rag);
        const soil = 150 * smoothstep(wide + 0.45, wide - 0.25, out), dark = 255 * 0.7 * smoothstep(on ? 1 : 2, 0, out);
        if (soil > d[c + 1]) d[c + 1] = soil;
        if (!on && rnd() < 0.2 * smoothstep(wide + 1.4, 0, out)) at.push([x, z, rnd(), rnd()]);
        if (dark > d[c + 3]) d[c + 3] = dark;
      }
    }
  }

  // The stones that have come down on a tile: [{ x, z, y, s, seed }], the
  // largest first; often: how many (0 to 1).
  *fallen(t, size, often, shadows, sp) {
    const r = this.route, out = [], rnd = mulberry32((t.i * 15485863) ^ (t.j * 32452843) ^ 0x3c6e);
    if (t.dRoad > 40) return out;
    const S0 = strips()[this.kind], K = KINDS[this.kind], cold = tint(S0.cold, K), warm = tint(S0.warm, K), like = cold.map((v, k) => (K.dim ? 0.66 : 1.12) * mix(v, warm[k], 0.45)); // (as dark as the rock they come from)
    for (let i = 0; i + 1 < r.n; i++) {
      if (Math.abs(r.x[i] - t.cx) > size / 2 + 12 || Math.abs(r.z[i] - t.cz) > size / 2 + 12) continue;
      this._need(i);
      for (let e = 0; e < 2; e++) {
        const S = this.sides[e], bank = S.W[i] <= 0 ? this._bankFoot(i, e, sp) : null, p = bank ? bank.P : S.P[i], foot = bank ? bank.F : S.F[i];
        if (S.W[i] < 0.5 && !bank) continue;
        // (without shadows, those in the shade of the rock are darker)
        const so = (SUN[0] * r.tz[i] - SUN[2] * r.tx[i]) * (e ? 1 : -1), dim = shadows || so > -0.1 ? 1 : 0.4;
        // (blocks that lie against it, by twos and threes)
        for (let k = bank || S.T[i] === 1 ? (bank ? 2.4 : 3.4) * often * smoothstep(-0.25, 0.4, this._n(i, e, 17, 27)) : 0; k > 0; k--) {
          const a = rnd(), b = rnd(), c = rnd(), g = rnd(), s = (bank ? 0.34 : 0.24) + 0.62 * b * b, at = bank ? bank.N : foot;
          if (a > k || at - 0.5 * s < (bank ? 4.45 : 4.7)) continue;
          const [x0, z0] = this._at(i, e, at + 0.15 - 0.55 * c * s), x = x0 + r.tx[i] * g * r.ds, z = z0 + r.tz[i] * g * r.ds;
          if (x < t.x0 || z < t.z0 || x >= t.x0 + size || z >= t.z0 + size) continue;
          out.push({ x, y: 0, z, s, seed: Math.floor(a * 1e9), rock: STONES[this.kind], c: like, fresh: 0.3, dim, bank: !!bank });
        }
        // (a bank: few, the ground shows the small ones)
        for (let k = (bank ? 0.2 + 1.3 * p : S.T[i] === 2 ? 0.4 : 1 + 11 * p) * often; k > 0; k--) {
          const a = rnd(), b = rnd(), c = rnd(), g = rnd();
          if (a > k) continue;
          const wide = spread(this.noise, p, (i + g) * r.ds, e), stray = c > 0.78 ? (c - 0.78) / 0.22 : 0, s = (0.1 + 0.2 * b) * (1 - 0.4 * stray) + (0.4 + 0.6 * p) * b ** 6, d = foot + 0.25 - (wide + 0.5) * Math.min(1, c / 0.78) ** 0.8 - 0.8 * STRAY * stray ** 1.4;
          if (d - 0.6 * s < 4.45) continue;
          const [x0, z0] = this._at(i, e, d), x = x0 + r.tx[i] * g * r.ds, z = z0 + r.tz[i] * g * r.ds;
          if (x < t.x0 || z < t.z0 || x >= t.x0 + size || z >= t.z0 + size) continue;
          out.push({ x, y: 0, z, s, seed: Math.floor(a * 1e9), rock: STONES[this.kind], c: like, fresh: 0.3, dim, bank: !!bank });
        }
      }
      if (i % 40 === 0) yield;
    }
    // (at the foot of the walls of the ground, see sills; dull: the shade of a gorge does not reach them)
    for (const [x, z, a, b] of t.sill || []) if (a < often) out.push({ x, y: 0, z, s: 0.14 + 0.22 * b + 0.3 * b ** 6, seed: Math.floor(a * 1e9), rock: STONES[this.kind], c: like, fresh: 0.3, dim: 0.4, bank: true });
    return out.sort((a, b) => b.s - a.s);
  }

  // Inside the rock, or so near that no tree stands there?
  inside(x, z) {
    const road = this.field.roadQuery(x, z, 30);
    if (!road || road.d > 24) return false;
    const r = this.route, i = road.i, S = this.sides[(z - r.z[i]) * (r.x[i + 1] - r.x[i]) - (x - r.x[i]) * (r.z[i + 1] - r.z[i]) > 0 ? 1 : 0];
    this._need(i);
    return S.W[i] > 0.05 && road.d > S.F[i] - 1.9 && road.d < S.G[i] + 2.6;
  }

  // A camera beside the road never enters the rock: it comes nearer to the road.
  free(v) {
    const road = this.field.roadQuery(v.x, v.z, 30);
    if (!road || road.d > 24) return;
    const r = this.route, i = road.i, ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az, S = this.sides[(v.z - az) * vx - (v.x - ax) * vz > 0 ? 1 : 0];
    this._need(i);
    this._need(i + 1);
    const most = Math.min(S.F[i] || 9, S.F[i + 1] || 9) - 1.4;
    if (S.W[i] + S.W[i + 1] <= 0 || road.d <= most || v.y > road.y + Math.max(S.C[i], S.C[i + 1]) + 1.5) return;
    const t = clamp(((v.x - ax) * vx + (v.z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1), px = ax + vx * t, pz = az + vz * t;
    v.x = px + ((v.x - px) * most) / road.d;
    v.z = pz + ((v.z - pz) * most) / road.d;
  }

  // The ground at (x, z), h high, where it must not lie over a road: hairpins one above the
  // other, a few metres apart, with a wall between them. Its triangles are so long (m): what
  // stands beside the lane is held down as far as one of them would reach over it.
  // (more: how much wider to look for what is said in the end)
  _clear(x, z, h, long, verge = 0.1, more = 0) {
    const r = this.route, C = this.field.cell, l = this.field.around(Math.floor(x / C), Math.floor(z / C), 1), R = LANE + long, S = OUT + LANE + more, W = S + ASIDE, legs = [];
    let best = Infinity, first = Infinity, low = Infinity, leg = null;
    for (let k = 0; k < l.length; k++) {
      const i = l[k], ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1), px = ax + vx * t - x, pz = az + vz * t - z;
      if (px * px + pz * pz > (W + 3) * (W + 3)) continue;
      const d = Math.max(0, Math.hypot(px, pz) - (r.extra ? r.extra[i] : 0));
      const y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
      if (d < W && !(r.bridge && r.bridge[i]) && !(r.onRing && r.onRing[i])) {
        if (!leg || i - leg.last !== 1) legs.push((leg = { d, y, i, last: i }));
        else if (d < leg.d) Object.assign(leg, { d, y, i });
        leg.last = i;
      }
      if (d >= R) continue;
      const top = y + (d > LANE ? 0.12 / (1 - (d - LANE) / long) : d > 3.25 ? verge : 0.06);
      if (d < best) {
        best = d;
        first = top;
      }
      // (another leg, not the same one a little lower down)
      if (h > y + 0.6 && top < low) low = top;
    }
    // (where the sides of the upper road stop short, see below(): under them, not through them)
    if (legs.length > 1) {
      for (const a of legs) {
        if (a.d >= OUT + 1.6 + more) continue;
        for (const b of legs) {
          const s = a.d + b.d;
          if (b.y > a.y - 0.6 || s >= W || Math.abs(a.i - b.i) * r.ds < 1.3 * s || (s >= S && !this._over(b.i, x, z))) continue;
          this.two = true;
          if (s < S && a.d < OUT + more) low = Math.min(low, b.y + 0.12);
          // (a little further apart: the edge of the drop, no higher than they are)
          else if (a.d > 4.4 && b.y < a.y - DROP) low = Math.min(low, a.y - 0.45);
        }
      }
    }
    return Math.min(h, first, low);
  }

  // Inside a tight bend, between the road that comes in and the road that goes out a few metres higher: a plain slope from
  // one to the other, not the step that the ground h has there. (Both sides of the road count, the nearer the more; on the
  // outside, on a straight, and where it would be as steep as a wall: h)
  bent(x, z, h) {
    const r = this.route, C = this.field.cell, l = this.field.around(Math.floor(x / C), Math.floor(z / C), 1), P = [], far = 14;
    let near = null;
    for (let k = 0; k < l.length; k++) {
      const i = l[k], vx = r.x[i + 1] - r.x[i], vz = r.z[i + 1] - r.z[i], t = clamp(((x - r.x[i]) * vx + (z - r.z[i]) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      const px = r.x[i] + vx * t - x, pz = r.z[i] + vz * t - z, d = Math.hypot(px, pz);
      if (d >= far || (r.bridge && r.bridge[i]) || (r.onRing && r.onRing[i])) continue;
      const q = { i, d, px, pz, y: r.y[i] + (r.y[i + 1] - r.y[i]) * t };
      P.push(q);
      if (!near || d < near.d) near = q;
    }
    if (!near || near.d < 3) return h;
    let W = 0, X = 0, Z = 0, D = 0, Y = 0, YY = 0, V = 0, S = 0;
    for (const { i, d, px, pz, y } of P) {
      if (Math.abs(i - near.i) * r.ds > 70) continue;
      const w = (1 - d / far) ** 2 / Math.max(d - 2.6, 0.2), v = w / Math.max(d - 3.4, 0.2) ** 1.5;
      W += w;
      X += (w * px) / d;
      Z += (w * pz) / d;
      D += w * d;
      Y += w * y;
      YY += w * (y - near.y) ** 2;
      V += v;
      S += v * y;
    }
    if (!W) return h;
    const m = Y / W - near.y, rise = Math.sqrt(Math.max(0, YY / W - m * m)), k = smoothstep(0.3, 0.55, 1 - Math.hypot(X, Z) / W) * smoothstep(0.25, 0.5, rise) * (1 - smoothstep(0.9, 1.3, rise / Math.max(0.3, D / W - 4.2)));
    if (k <= 0) return h;
    const by = S / V - 0.28 - h;
    return h + by * k * smoothstep(0.15, 0.4, Math.abs(by));
  }

  // Do the large squares of the ground lie over the road near its point i, on the side of (x, z)?
  _over(i, x, z) {
    const r = this.route, f = this.field, e = (z - r.z[i]) * (r.x[i + 1] - r.x[i]) - (x - r.x[i]) * (r.z[i + 1] - r.z[i]) > 0 ? 1 : -1, some = (this.over ??= new Map());
    const one = (j) => {
      const k = j * 2 + (e > 0 ? 1 : 0);
      let v = some.get(k);
      if (v === undefined) {
        v = false;
        for (const o of [1.6, 2.6, 3.4]) {
          const X = r.x[j] - r.tz[j] * o * e, Z = r.z[j] + r.tx[j] * o * e, a = Math.floor(X / 5) * 5, b = Math.floor(Z / 5) * 5, u = (X - a) / 5, w = (Z - b) / 5;
          const h = (f.height(a, b) * (1 - u) + f.height(a + 5, b) * u) * (1 - w) + (f.height(a, b + 5) * (1 - u) + f.height(a + 5, b + 5) * u) * w;
          if (h > r.y[j] + 0.25) v = true;
        }
        some.set(k, v);
      }
      return v;
    };
    // (and a little before and after: no wall of a few metres)
    const n = Math.round(8 / r.ds);
    for (let j = Math.max(0, i - n); j <= Math.min(r.n - 1, i + n); j++) if (one(j)) return true;
    return false;
  }

  // The sides of a road at the height y go d metres out, from (x, z) towards (dx, dz): how far
  // before they would hang over the road of a lower leg, and how high that one is.
  // (more: looked for so much further, for a high drop only)
  below(x, z, dx, dz, y, d, more = 0) {
    const r = this.route, C = this.field.cell, ex = x + dx * d, ez = z + dz * d, l = this.field.around(Math.floor(ex / C), Math.floor(ez / C), 1);
    let far = d + more, low = 0;
    for (let k = 0; k < l.length; k++) {
      const i = l[k];
      if (Math.min(r.y[i], r.y[i + 1]) > y - 0.6) continue;
      const ax = r.x[i], az = r.z[i], vx = r.x[i + 1] - ax, vz = r.z[i + 1] - az, w = LANE + (r.extra ? r.extra[i] : 0);
      const n = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
      if (Math.hypot(x - ax - vx * n, z - az - vz * n) >= w + far) continue;
      for (let a = 2.75; a < far + 0.1; a += 0.1) {
        const px = x + dx * a - ax, pz = z + dz * a - az, t = clamp((px * vx + pz * vz) / (vx * vx + vz * vz || 1e-9), 0, 1);
        if (Math.hypot(px - vx * t, pz - vz * t) >= w) continue;
        const Y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
        if (a - 0.1 >= d && (Y > y - DROP || !this._over(i, x, z))) break;
        far = Math.max(2.75, a - 0.1);
        low = Y;
        break;
      }
    }
    return far < d + more ? { far: Math.min(far, d), low } : null;
  }

  // Does this square of the ground, as large as it is, lie over a road?
  _covers(a, b, x0, z0, sp, hs, W, F) {
    const o = (b + 1) * W + a + 1, A = hs[o], B = hs[o + 1], C = hs[o + W], D = hs[o + W + 1], hi = Math.max(A, B, C, D), x = x0 + a * sp, z = z0 + b * sp;
    this.two = false; // (true: two legs of the road there, one above the other)
    if (this._clear(x + sp / 2, z + sp / 2, hi, 0.72 * sp, 0.1, 1.42 * sp) === hi) return false; // (no road so low, so near)
    // (or, where it is steep, so near that its edge would)
    const long = 0.01 + Math.max(this.two ? 1.1 : 0, (1.42 * sp) / F) * clamp((hi - Math.min(A, B, C, D)) / 3, 0, 1);
    const turn = turned(A, B, C, D, sp);
    for (let q = 0; q <= 8; q++) for (let p = 0; p <= 8; p++) {
      // (drawn as two triangles, or smoothly by hummocks.js)
      const u = p / 8, v = q / 8, h = Math.max((A * (1 - u) + B * u) * (1 - v) + (C * (1 - u) + D * u) * v, turn ? (u > v ? A + (B - A) * u + (D - B) * v : A + (D - C) * u + (C - A) * v) : u + v <= 1 ? A + (B - A) * u + (C - A) * v : D + (C - D) * (1 - u) + (B - D) * (1 - v));
      if (this._clear(x + u * sp, z + v * sp, h, long, 0.25) < h) return true;
    }
    return false;
  }

  // The squares of a tile that a cut crosses, F x F: the ground follows it.
  // (Like those of hummocks.js. skip: marks what is cut finer already.)
  *squares(x0, z0, N, sp, hs, ds, W, F, skip) {
    let min = Infinity;
    for (const d of ds) if (d < min) min = d;
    if (min > 16) return null;
    const f = this.field, M = N + 2, fine = new Uint8Array(M * M); // (one square around the tile too)
    // (the ground as the large squares draw it)
    const flat = (u, v) => {
      const a = clamp(Math.floor(u), -1, N), b = clamp(Math.floor(v), -1, N), o = (b + 1) * W + a + 1, p = u - a, q = v - b;
      return (hs[o] * (1 - p) + hs[o + 1] * p) * (1 - q) + (hs[o + W] * (1 - p) + hs[o + W + 1] * p) * q;
    };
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
        const cut = S.W[i] + S.W[i + 1] > 0 && road.d <= S.G[i] + 2 + 3.7 && road.d >= S.F[i] - 3.7;
        let bank = false;
        if (!cut && road.d < 14 && road.d > 2.6) {
          const e = S === this.sides[1] ? 1 : 0, k = this._scarp(i, e, sp) > 0 ? i : this._scarp(i + 1, e, sp) > 0 ? i + 1 : -1;
          if (k >= 0) {
            yield* this._bankRuns(e, k, sp);
            bank = S.sB && S.sB[k] > 0 && road.d < S.sB[k] + 4.2;
          }
        }
        if (!cut && !bank && !(S.B[i] + S.B[i + 1] > 0.1 && road.d < 13.5 && road.d > 2.6) && !this._covers(a, b, x0, z0, sp, hs, W, F)) continue;
        if (a >= 0 && b >= 0 && a < N && b < N && skip[b * N + a]) continue;
        fine[(b + 1) * M + a + 1] = bank ? 2 : 1;
        any = true;
      }
    }
    if (!any) return null;
    const is = (b, a) => fine[(b + 1) * M + a + 1];
    const L = N * F + 3, seen = new Float32Array(L * L).fill(NaN), Q = F + 3, zero = new Float32Array(Q * Q), out = [], held = new Uint8Array(N * N), lower = new Map();
    for (let b = 0; b < N; b++) {
      for (let a = 0; a < N; a++) {
        if (!is(b, a)) continue;
        const H = new Float32Array(Q * Q), up = is(b - 1, a), down = is(b + 1, a), left = is(b, a - 1), right = is(b, a + 1);
        for (let m = 0; m < Q; m++) {
          for (let l = 0; l < Q; l++) {
            const g = (b * F + m) * L + a * F + l;
            if ((m <= 1 && !up) || (m > F && !down) || (l <= 1 && !left) || (l > F && !right)) {
              H[m * Q + l] = flat(a + (l - 1) / F, b + (m - 1) / F);
              continue;
            }
            if (Number.isNaN(seen[g])) {
              const x = x0 + (a + (l - 1) / F) * sp, z = z0 + (b + (m - 1) / F) * sp;
              const h0 = f.height(x, z), h = is(b, a) > 1 ? this._low(x, z, flat(a + (l - 1) / F, b + (m - 1) / F)) : this.bent(x, z, h0);
              seen[g] = this._clear(x, z, h, (1.42 * sp) / F);
              if (seen[g] < h - 0.05 || (is(b, a) === 1 && Math.abs(h - h0) > 0.05)) held[b * N + a] = 1;
            }
            H[m * Q + l] = seen[g];
          }
        }
        out.push({ a, b, F, H, B: zero, C: zero });
        if (held[b * N + a]) lower.set(b * N + a, H);
        yield;
      }
    }
    // (is there one, that follows the ground, on the side (dx, dz) of the road at (x, z), or up to 5 m before or after?)
    out.beside = (x, z, dx, dz, more) => {
      for (const t of [0, -2.5, 2.5, -5, 5]) {
        for (const o of [4.8, 6.2]) {
          const a = Math.floor((x + dx * (o + more) + dz * t - x0) / sp), b = Math.floor((z + dz * (o + more) - dx * t - z0) / sp);
          if (a >= -1 && b >= -1 && a <= N && b <= N && is(b, a) === 1) return true;
        }
      }
      return false;
    };
    // (what stands on the ground goes down with it)
    if (lower.size) {
      out.down = (x, z) => {
        const a = Math.floor((x - x0) / sp), b = Math.floor((z - z0) / sp);
        const H = a >= 0 && b >= 0 && a < N && b < N && lower.get(b * N + a);
        if (!H) return 0;
        const p = ((x - x0) / sp - a) * F + 1, q = ((z - z0) / sp - b) * F + 1, l = Math.floor(p), m = Math.floor(q), u = p - l, v = q - m, g = m * Q + l;
        return (H[g] * (1 - u) + H[g + 1] * u) * (1 - v) + (H[g + Q] * (1 - u) + H[g + Q + 1] * u) * v - f.height(x, z);
      };
    }
    return out;
  }

  // The cut that goes past the point i of the route: all that is needed to lay
  // the rock along it, point by point.
  *_run(e, i) {
    const S = this.sides[e], n = this.route.n;
    let a = i, b = i;
    for (; a > 0; a--) {
      if (!this.done[Math.floor((a - 1) / N0)]) yield* this._length(Math.floor((a - 1) / N0));
      if (S.W[a - 1] <= 0) break;
    }
    for (; b < n - 1; b++) {
      if (!this.done[Math.floor((b + 1) / N0)]) yield* this._length(Math.floor((b + 1) / N0));
      if (S.W[b + 1] <= 0) break;
    }
    const key = a + '/' + e;
    if (this.runs.has(key)) return this.runs.get(key);
    const r = this.route, f = this.field, m = b - a + 1, wall = S.T[a] === 2 || S.T[b] === 2 || S.T[i] === 2, R = { e, a, b, m, wall, S: strips()[wall ? 'wall' : this.kind] };
    for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'F', 'P']) R[k] = new Float32Array(m);
    const h = (n) => ((Math.sin((a + 1) * 12.9898 + e * 78.233 + n * 37.719) * 43758.5453) % 1 + 1) % 1;
    R.lean = wall ? 0.1 : 0.12 + 0.12 * h(1);
    R.tilt = Math.atan(R.lean);
    const wide = wall ? 0.8 : 2, shelf = wall ? 1 : SHELF * 0.45;
    let tall = 0;
    for (let j = 0; j < m; j++) {
      if (j % 12 === 11) yield;
      const q = a + j, [x, z] = this._at(q, e, S.F[q]), o = e ? 1 : -1, s = smoothstep(0, 0.4, S.W[q]);
      R.X[j] = x;
      R.Z[j] = z;
      R.OX[j] = r.tz[q] * o; // (toward the road)
      R.OZ[j] = -r.tx[q] * o;
      R.Y[j] = r.y[q] - 0.5;
      R.F[j] = S.F[q];
      R.P[j] = S.P[q];
      const [tx, tz] = this._at(q, e, S.G[q] + wide + 0.1), top = f.height(tx, tz) - R.Y[j], end = S.G[q] + wide + shelf, [ex, ez] = this._at(q, e, end);
      R.H[j] = Math.max(0.3, top + 0.12) * s - (1 - s) * 0.9;
      R.D[j] = Math.max(1.2, end - S.F[q] - R.lean * Math.max(0, R.H[j]));
      R.E[j] = f.height(ex, ez) - R.Y[j] - 0.45 - (1 - s) * 0.8;
      if (j) R.U[j] = R.U[j - 1] + Math.hypot(x - R.X[j - 1], z - R.Z[j - 1]);
      tall = Math.max(tall, R.H[j]);
    }
    // (where it comes out of the ground and where it goes back, along it)
    const seen = (j, k) => {
      while (R.H[j] < 0.5 && j + k >= 0 && j + k < m) j += k;
      const i = j - k;
      return i < 0 || i >= m ? R.U[j] : R.U[i] + (R.U[j] - R.U[i]) * clamp((0.5 - R.H[i]) / (R.H[j] - R.H[i] || 1), 0, 1);
    };
    R.from = seen(0, 1);
    R.to = seen(m - 1, -1);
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
      yield;
      for (let a = 0; a < n; a++) {
        const x = t.x0 + (a + rnd()) * CELL, z = t.z0 + (b + rnd()) * CELL, luck = rnd(), long = 3 + rnd() * 6, tall = 1.4 + 2.6 * rnd() * rnd(), drift = (rnd() - 0.5) * 0.14, h1 = rnd(), h2 = rnd(), h3 = rnd();
        if (out.length >= 9) return out;
        const away = f.routeDistance(x, z);
        if (away > 170 || luck > 0.9 * smoothstep(170, 50, away)) continue;
        const s = slope(x, z);
        // (steep ground, or where the photo shows rock)
        const p = smoothstep(0.62, 1.1, s.t) * (f.hill ? 0.75 : 0.4) + (s.t > 0.38 && bare ? 0.4 * bare(x, z) : 0);
        if (luck > p || !free(x, z)) continue;
        // (none in the plain)
        const road = f.hill && f.roadQuery(x, z, 175);
        if (road && f.hill.climbs(road.i) < 0.5 + 0.4 * h1) continue;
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
        R.tilt = Math.atan(R.lean);
        for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'F']) R[k] = new Float32Array(m);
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

  // The ground as the squares of the terrain draw it (sp: how wide they are):
  // where a bank is higher than a square is wide, it lies well in front of the
  // real one.
  drawn(sp) {
    if (this.seenAs && this.seenAs.sp === sp) return this.seenAs;
    const f = this.field, at = new Map(), node = (a, b) => {
      const k = a * 1048576 + b;
      let h = at.get(k);
      if (h === undefined) {
        if (at.size > 60000) at.clear();
        at.set(k, (h = f.height(a * sp, b * sp)));
      }
      return h;
    }, cuts = new Map(), cut = (a, b) => {
      const k = a * 1048576 + b;
      let c = cuts.get(k);
      if (c === undefined) {
        // (as in squares(): these follow the ground)
        const x = (a + 0.5) * sp, z = (b + 0.5) * sp, q = f.roadQuery(x, z, 40);
        c = false;
        if (q && q.d <= 17) {
          const r = this.route, i = q.i, S = this.sides[(z - r.z[i]) * (r.x[i + 1] - r.x[i]) - (x - r.x[i]) * (r.z[i + 1] - r.z[i]) > 0 ? 1 : 0];
          this._need(i);
          this._need(i + 1);
          c = (S.W[i] + S.W[i + 1] > 0 && q.d <= S.G[i] + 5.7 && q.d >= S.F[i] - 3.7) || (S.B[i] + S.B[i + 1] > 0.1 && q.d < 13.5 && q.d > 2.6);
        }
        if (cuts.size > 20000) cuts.clear();
        cuts.set(k, c);
      }
      return c;
    };
    return (this.seenAs = {
      sp,
      height(x, z) {
        const u = x / sp, v = z / sp, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b;
        if (cut(a, b)) return f.height(x, z);
        return (node(a, b) * (1 - p) + node(a + 1, b) * p) * (1 - q) + (node(a, b + 1) * (1 - p) + node(a + 1, b + 1) * p) * q;
      },
      roadQuery: (x, z, r) => f.roadQuery(x, z, r),
      routeDistance: (x, z) => f.routeDistance(x, z),
    });
  }

  // The ground beside such a bank, as it is drawn: low as far as the rock, where
  // the large squares would climb to the next bend in front of it, and hide it.
  // was: the height that the large squares have there.
  _low(x, z, was) {
    const f = this.field, r = this.route, q = f.roadQuery(x, z, 30);
    if (!q || q.d > 15) return was;
    const i = q.i, vx = r.x[i + 1] - r.x[i], vz = r.z[i + 1] - r.z[i], S = this.sides[(z - r.z[i]) * vx - (x - r.x[i]) * vz > 0 ? 1 : 0], a = S.sB ? S.sB[i] : 0, b = S.sB ? S.sB[i + 1] : 0;
    if (!a && !b) return was;
    const t = clamp(((x - r.x[i]) * vx + (z - r.z[i]) * vz) / (vx * vx + vz * vz || 1e-9), 0, 1), end = smoothstep(0, 1, a && b ? 1 : a ? 1 - t : t), F = a && b ? mix(a, b, t) : a || b;
    return mix(was, Math.min(was, f.height(x, z)), end * smoothstep(F + 1.1, F + 0.6, q.d));
  }

  surface(sp) {
    const f = this.drawn(sp);
    return (x, z) => this._low(x, z, f.height(x, z));
  }

  // A steep bank where no cut can be made, another bend of the road being just
  // above it: where its foot is beside the point i (m from the middle of the
  // road), how high it is, how far back its top. (high 0: none)
  _scarp(i, e, sp) {
    const S = this.sides[e], r = this.route;
    if (!S.sF) {
      S.sF = new Float32Array(r.n);
      S.sH = new Float32Array(r.n);
      S.sD = new Float32Array(r.n);
      S.sS = new Uint8Array(r.n);
    }
    if (S.sS[i]) return S.sH[i];
    S.sS[i] = 1;
    this._need(i);
    const a = Math.max(0, i - 2), b = Math.min(r.n - 1, i + 2), turn = ((r.tx[a] * r.tz[b] - r.tz[a] * r.tx[b]) / (Math.max(1, b - a) * r.ds)) * (e ? 1 : -1), geo = this.field.geo;
    // (never where a cut is possible, nor on the inside of a hairpin)
    if (S.free[i] || S.W[i] > 0 || i < 14 || i > r.n - 15 || turn > 1 / 13 || (r.onRing && r.onRing[i])) return 0;
    const f = this.drawn(sp), step = 0.45, at = (d) => this._at(i, e, d), h = (d) => f.height(...at(d));
    let d = 5.6;
    while (d < 13 && h(d + 0.9) - h(d) < 0.75) d += step;
    if (d >= 13) return 0;
    const y = h(d);
    let back = 0, rise = 0;
    while (back < 7 && rise < 12.5) {
      const [x, z] = at(d + back + step), q = this.field.roadQuery(x, z, 30), up = f.height(x, z) - y;
      if (up < rise + 0.12 || (q && Math.abs(q.i - i) * r.ds > 30 && q.d < 4.7)) break;
      if (geo && geo.waterAt(x, z) > 0) return 0;
      back += step;
      rise = up;
    }
    if (rise < 2 || rise / Math.max(back, 0.4) < 0.9) return 0;
    if (geo) {
      const [x, z] = at(d), A = Math.floor(x / 250), B = Math.floor(z / 250), roads = geo.roads && geo.roads.length ? roadsNear(geo.roads, x - 12, z - 12, x + 12, z + 12) : [];
      if (isTown(geo, A, B) || (roads.length && roadGap(roads, x, z) < 3.2)) return 0;
      for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) for (const o of geo.buildingsIn(A + p, B + q) || []) for (let k = 0; k < o.pts.length; k += 2) if (Math.hypot(o.pts[k] - x, o.pts[k + 1] - z) < 9) return 0;
    }
    S.sF[i] = d;
    S.sD[i] = back;
    return (S.sH[i] = rise);
  }

  // What lies at the foot of such a bank. (null: no bank there)
  _bankFoot(i, e, sp) {
    const S = this.sides[e], H = this._scarp(i, e, sp);
    if (H <= 0 || (this._scarp(Math.max(0, i - 1), e, sp) <= 0 && this._scarp(Math.min(this.route.n - 1, i + 1), e, sp) <= 0)) return null;
    const N = (S.sN && S.sN[i]) || S.sF[i];
    return { w: 1, F: Math.max(5.2, 0.5 * (S.sF[i] + 0.3 + N)), N: Math.max(5, N), H, P: clamp(0.35 + 0.7 * this._n(i, e, 26, 33), 0, 1) };
  }

  // The rock of such a bank, from end to end; none when it is too short. A high
  // one is in two tiers, the upper one further back: a ledge between them.
  *_bankRuns(e, i, sp) {
    const S = this.sides[e], n = this.route.n, r = this.route, f = this.drawn(sp), ok = (j) => j >= 0 && j < n && this._scarp(j, e, sp) > 0;
    let a = i, b = i;
    while (i - a < 120 && (ok(a - 1) || ok(a - 2))) {
      a--;
      if (a % 4 === 0) yield;
    }
    while (b - i < 120 && (ok(b + 1) || ok(b + 2))) {
      b++;
      if (b % 4 === 0) yield;
    }
    const key = 'b' + a + '/' + e;
    if (this.runs.has(key)) return this.runs.get(key);
    const m = b - a + 1;
    const out = [];
    this.runs.set(key, out);
    if (m < 4) return out;
    let most = 0;
    for (let j = a; j <= b; j++) most = Math.max(most, S.sH[j]);
    const two = most > 6.4;
    for (let tier = 0; tier < (two ? 2 : 1); tier++) out.push(yield* this._scarpTier(e, a, b, tier, two, f));
    return out;
  }

  *_scarpTier(e, a, b, tier, two, f) {
    const S = this.sides[e], r = this.route, m = b - a + 1;
    const R = { e, a, b, m, wall: false, quiet: true, tier, S: strips()[this.kind] }, h = (k) => ((Math.sin((a + 1) * 12.9898 + e * 78.233 + (k + 5 * tier) * 37.719) * 43758.5453) % 1 + 1) % 1;
    for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'F', 'P']) R[k] = new Float32Array(m);
    R.lean = 0.1;
    R.tilt = Math.atan(R.lean);
    const o = e ? 1 : -1, near = (A, j, w) => {
      let s = 0, c = 0;
      for (let k = -w; k <= w; k++) if (j + k >= a && j + k <= b && S.sH[j + k] > 0) {
        s += A[j + k];
        c++;
      }
      return c ? s / c : 0;
    }, nearest = (A, j) => {
      let s = 99;
      for (let k = -1; k <= 1; k++) if (j + k >= a && j + k <= b && S.sH[j + k] > 0) s = Math.min(s, A[j + k]);
      return s < 99 ? s : near(A, j, 1);
    };
    let tall = 0;
    for (let j = 0; j < m; j++) {
      if (j % 4 === 3) yield;
      // (a little in front of the bank, whose squares go in steps)
      const q = a + j, end = smoothstep(0, 2.2, Math.min(j, m - 1 - j) + 0.35), F0 = Math.max(5.7, 0.35 * near(S.sF, q, 1) + 0.65 * nearest(S.sF, q) - 0.45 + 0.35 * this._n(q, e, 23, 31)), all = near(S.sH, q, 1), wide = near(S.sD, q, 1);
      // (how much of it the lower tier takes; where the bank is low, all of it)
      const part = two ? mix(1, 0.52 + 0.2 * this._n(q, e, 33, 35), smoothstep(4.2, 6, all)) : 1;
      let F = F0, H = all * part, back = two ? wide * part + 0.9 + 0.5 * (1 - part) : wide + 0.9, y = 0;
      if (tier) {
        // (where the bank reaches that height)
        const [x0, z0] = this._at(q, e, F0), y0 = Math.min(f.height(x0, z0), r.y[q] + 0.4);
        let d = F0 + 0.4;
        while (d < F0 + wide + 0.5 && f.height(...this._at(q, e, d)) - y0 < H) d += 0.3;
        F = d - 0.25 + 0.3 * this._n(q, e, 17, 37);
        y = y0 + H - 0.5;
        H = all * (1 - part) + 0.4;
        back = Math.max(0.8, F0 + wide + 0.9 - F);
      }
      H *= 0.2 + 0.8 * end;
      const [x, z] = this._at(q, e, F);
      R.X[j] = x;
      R.Z[j] = z;
      R.OX[j] = r.tz[q] * o;
      R.OZ[j] = -r.tx[q] * o;
      R.F[j] = F;
      // (down to the ground a step in front too, for what stands out of it)
      const y1 = f.height(x, z), low = tier ? 0 : clamp(Math.min(y1, r.y[q] + 0.4) - f.height(...this._at(q, e, F - 1.3)), 0, 1.4);
      R.Y[j] = (tier ? y : Math.min(y1, r.y[q] + 0.4)) - 0.45 - low;
      R.H[j] = H + 0.45 + low - (1 - end) * 0.7 - (tier ? 1.2 * smoothstep(0.86, 1, part) : 0);
      const [ex, ez] = this._at(q, e, F + back);
      R.D[j] = Math.max(0.9, back - R.lean * H);
      R.E[j] = Math.min(f.height(ex, ez) - R.Y[j], R.H[j] + 1) - 0.4;
      R.P[j] = tier ? 0 : clamp(0.3 + 0.75 * this._n(q, e, 26, 33), 0, 1) * smoothstep(0, 2, Math.min(j, m - 1 - j)) * smoothstep(5.9, 7, F);
      if (j) R.U[j] = R.U[j - 1] + Math.hypot(x - R.X[j - 1], z - R.Z[j - 1]);
      tall = Math.max(tall, R.H[j]);
    }
    R.from = 0;
    R.to = R.U[m - 1];
    R.size = clamp((tall + 2.2) / R.S.H, 0.8, 1.6);
    R.v0 = -0.1 - h(2) * Math.max(0, R.S.H * R.size - tall - 2) * 0.8;
    R.off = h(3) * R.S.L * R.size;
    R.dir = h(4) < 0.5 ? 1 : -1;
    R.last = 0;
    if (tier) return R;
    // (as deep as the ground lies under all that stands out at its foot)
    if (!S.sN) {
      S.sN = new Float32Array(r.n);
      S.sB = new Float32Array(r.n);
    }
    for (let j = 0; j < m; j++) {
      if (j % 4 === 3) yield;
      let a = 0, g = Infinity;
      for (let k = -2; k <= 2; k++) for (let v = 0; v < 1.3; v += 0.4) {
        const U = R.U[j] + 0.8 * k;
        a = Math.max(a, relief(R.S, (R.dir > 0 ? U + R.off : R.off - U) / R.size, (v - R.v0) / R.size) * R.size * 0.85);
      }
      a = Math.min(a, 0.8 * (R.F[j] - NEAR));
      for (let d = 0; d <= 1; d += 0.25) {
        const [x, z] = this._at(R.a + j, e, R.F[j] - a * d);
        g = Math.min(g, f.height(x, z), this.field.height(x, z));
      }
      const down = clamp(R.Y[j] + 0.3 - g, 0, 2.6);
      R.Y[j] -= down;
      R.H[j] += down;
      R.E[j] += down;
      tall = Math.max(tall, R.H[j]);
      // (where it stands, and where it meets the ground)
      if (j && j < m - 1) S.sB[R.a + j] = R.F[j];
      S.sN[R.a + j] = R.F[j] - 0.75 * a;
    }
    R.ground = this.surface(f.sp);
    R.size = Math.max(R.size, Math.min(1.7, (tall + 2.2) / R.S.H));
    R.v0 = -0.1 - h(2) * Math.max(0, R.S.H * R.size - tall - 2) * 0.8;
    return R;
  }

  // Steep slopes near the road: the rock stands out of them in tiers, one over
  // the other, each along the level; the ground shows between them.
  *crags(t, size, sp) {
    const f = this.drawn(sp), geo = this.field.geo, out = [], CELL = 5, n = Math.round(size / CELL), rnd = mulberry32((t.i * 49979687) ^ (t.j * 67867967) ^ 0x51ab), put = [];
    if (t.dRoad > 60 || (geo && isTown(geo, t.i, t.j))) return out;
    const roads = geo && geo.roads && geo.roads.length ? roadsNear(geo.roads, t.x0 - 12, t.z0 - 12, t.x0 + size + 12, t.z0 + size + 12) : [];
    const homes = (geo && geo.buildingsIn(t.i, t.j)) || [], g = { x: 0, z: 0, t: 0 }, slope = (x, z) => {
      g.x = (f.height(x + 2, z) - f.height(x - 2, z)) / 4;
      g.z = (f.height(x, z + 2) - f.height(x, z - 2)) / 4;
      g.t = Math.hypot(g.x, g.z);
      return g;
    };
    const road = (x, z) => {
      const q = f.roadQuery(x, z, 24);
      return q ? q.d : 99;
    };
    const free = (x, z, d) => d > 14.5 && !this.inside(x, z) && !(roads.length && roadGap(roads, x, z) < 3) && !(geo && geo.waterAt(x, z) > 0) && !homes.some((h) => Math.hypot(h.cx - x, h.cz - z) < 16);
    const list = [];
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const x = t.x0 + (a + rnd()) * CELL, z = t.z0 + (b + rnd()) * CELL;
      list.push([f.routeDistance(x, z), x, z, rnd(), rnd(), rnd(), rnd()]);
      if (a === 0) yield;
    }
    // (the nearest to the road first: they are the ones that are seen)
    list.sort((p, q) => p[0] - q[0]);
    let work = 0;
    for (const [away, x, z, h1, h2, h3, h4] of list) {
      if (away > 46 || out.length > 3) break;
      if (++work % 10 === 0) yield;
      const t0 = slope(x, z).t, grow = this.noise.noise(x / 19, z / 19);
      if (t0 < 0.95 + 0.5 * h1 - 0.55 * grow) continue;
      if (put.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2])) continue;
      // (none under the road: nobody sees them)
      // (nor where snow may lie)
      if (f.height(x, z) > 1650) continue;
      const near = f.roadQuery(x, z, 60);
      if (near && f.height(x, z) < this.route.y[near.i] - 0.9) continue;
      // How high it can be there: as far as the ground goes on rising behind it.
      const tall = (1.7 + 3.6 * h2) * (0.75 + 0.35 * t0);
      const at = (px, pz, want) => {
        slope(px, pz);
        const d = road(px, pz);
        if (g.t < 0.7 || !free(px, pz, d)) return null;
        const ox = -g.x / g.t, oz = -g.z / g.t;
        // (its foot is where the ground begins to rise)
        for (let k = 0; k < 5 && f.height(px - ox * 0.5, pz - oz * 0.5) - f.height(px, pz) < 0.3; k++) {
          px -= ox * 0.4;
          pz -= oz * 0.4;
        }
        const y = f.height(px, pz);
        let back = 0, rise = 0;
        while (back < 5.5 && rise < want) {
          const r1 = f.height(px - ox * (back + 0.6), pz - oz * (back + 0.6)) - y;
          if (r1 < rise + 0.2 || road(px - ox * (back + 0.6), pz - oz * (back + 0.6)) < 4.9) break;
          back += 0.6;
          rise = r1;
        }
        if (rise < 1) return null;
        return [px, pz, ox, oz, y, Math.min(rise, want), Math.max(0.7, back), d];
      };
      const first = at(x, z, tall);
      if (!first || put.some((p) => Math.hypot(p[0] - x, p[1] - z) < first[6] + 1)) continue;
      const way = [[], []], long = 5 + 13 * h3;
      for (const k of [0, 1]) {
        let q = first;
        for (let l = 0; l < long / 2; l += 1.5) {
          const o = k ? 1 : -1, px = q[0] - q[3] * o * 1.5, pz = q[1] + q[2] * o * 1.5;
          if (px < t.x0 || pz < t.z0 || px > t.x0 + size || pz > t.z0 + size) break;
          q = at(px, pz, tall);
          if (!q || put.some((p) => Math.hypot(p[0] - px, p[1] - pz) < Math.max(p[2], q[6] + 0.6))) break;
          way[k].push(q);
        }
      }
      yield;
      const line = [...way[0].reverse(), first, ...way[1]], m = line.length;
      if (m < 4) continue;
      const R = { e: 0, a: Math.floor(h4 * 1e4), b: 0, m, S: strips()[this.kind], lean: 0.1 + 0.14 * h1, free: true, quiet: true, crag: away < 20 };
      R.tilt = Math.atan(R.lean);
      for (const k of ['X', 'Z', 'OX', 'OZ', 'Y', 'H', 'D', 'E', 'U', 'F']) R[k] = new Float32Array(m);
      let high = 0;
      for (let j = 0; j < m; j++) {
        const [px, pz, ox, oz, y, h, back, d] = line[j], q = smoothstep(0, 0.3 * (m - 1), Math.min(j, m - 1 - j) + 0.6), H = h * (0.35 + 0.65 * q);
        high = Math.max(high, H);
        put.push([px, pz, back + 1 + 1.6 * h4]);
        R.X[j] = px;
        R.Z[j] = pz;
        R.OX[j] = ox;
        R.OZ[j] = oz;
        R.Y[j] = y - 0.5;
        R.H[j] = H + 0.5 - (1 - q) * 0.9;
        const deep = Math.max(R.lean * H + 0.8, back * (0.45 + 0.55 * q) + 0.5);
        R.D[j] = deep - R.lean * H;
        R.E[j] = f.height(px - ox * deep, pz - oz * deep) - R.Y[j] - 0.35;
        R.F[j] = d;
        if (j) R.U[j] = R.U[j - 1] + Math.hypot(px - R.X[j - 1], pz - R.Z[j - 1]);
      }
      R.size = Math.max(0.8 + 0.35 * h3, Math.min(2, (high + 2.4) / R.S.H));
      R.v0 = -h1 * Math.max(0, R.S.H * R.size - high - 2);
      R.off = h2 * R.S.L * R.size;
      R.dir = h3 < 0.5 ? 1 : -1;
      R.last = 0;
      out.push([R, 0, m - 1]);
    }
    return out;
  }

  // The rock of a tile: one mesh, or null. (A job, see slices.js.)
  *faces(t, { shadows = false, S: size = 250, tone = null, bare = null, at = null, grid = 5, reach = 36, mid = 160, sight = 520 } = {}) {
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
        let R = null, over = null;
        if (W[i] <= 0 && W[i + 1] <= 0) {
          const k = this._scarp(i, e, grid) > 0 ? i : this._scarp(i + 1, e, grid) > 0 ? i + 1 : -1;
          if (k % 4 === 0) yield;
          if (k >= 0) [R, over] = yield* this._bankRuns(e, k, grid);
          if (!R || i < R.a || i >= R.b) {
            i++;
            continue;
          }
        } else R = yield* this._run(e, W[i] > 0 ? i : i + 1);
        let j = i;
        while (j + 1 < r.n && j < R.b && inside(j)) j++;
        if (j === i) j = i + 1;
        for (const Q of over ? [R, over] : [R]) parts.push([Q, Math.max(0, i - R.a), Math.min(R.m - 1, j - R.a)]);
        i = j;
      }
    }
    yield;
    if (reach > 30) parts.push(...(yield* this.crags(t, size, grid))); // (not in low quality)
    parts.push(...(yield* this.steps(t, size, bare)));
    if (!parts.length) return null;
    const ground = tone && groundTone(tone), group = new THREE.Group();
    group.name = 'rock';
    for (const wall of [false, true]) {
      const some = parts.filter(([R]) => !!R.wall === wall);
      if (!some.length) continue;
      const mesh = yield* this._mesh(t, size, some, { shadows, tone: ground, kind: wall ? 'wall' : this.kind, at, reach, mid });
      if (mesh) group.add(mesh);
    }
    group.userData.near = (x, z, d) => {
      group.visible = d < sight;
      if (group.visible) for (const m of group.children) m.userData.near(x, z);
    };
    return group.children.length ? group : null;
  }

  *_mesh(t, size, parts, { shadows, tone, kind, at, reach, mid }) {
    const out = made(t), opts = { shadows, tone, noise: this.noise, ds: this.route.ds }, pieces = [];
    // (quiet ones throw no shadow of their own: the ground right behind them does;
    // the light in their hollows is reckoned here. They come last.)
    let loud = -1;
    for (const [R, j0, j1] of [...parts.filter(([q]) => !q.quiet), ...parts.filter(([q]) => q.quiet)]) {
      yield;
      if (R.quiet && loud < 0) loud = out.end[1];
      opts.shadows = shadows && !R.quiet;
      R.last = clamp(j0, 0, R.m - 2);
      const U0 = R.free ? -1 : R.U[j0], U1 = R.U[j1] + (j1 === R.m - 1 ? 1 : 0), marks = R.S.lods.map(() => []);
      // (seen from further away, the large forms are enough; they go a little
      // over the edge of the tile: no hole beside a finer one)
      for (let l = R.free && !R.crag ? 1 : 0; l < marks.length; l++) yield* lay(R, U0 - l, U1 + l, l, out, opts, marks[l]);
      cutUp(pieces, marks, out.end, R, U0, U1);
      if (j1 > j0 && !R.free) {
        const rows = [[], []];
        yield* apron(R, j0, j1, out, opts, rows);
        cutUp(pieces, rows, out.end, R, U0, U1);
      }
      const hem = [[], []];
      yield* border(R, Math.max(U0, 0), Math.min(U1, R.U[R.m - 1]), out, opts, hem);
      cutUp(pieces, hem, out.end, R, U0, U1);
    }
    if (!out.n) return null;
    yield;
    const g = new THREE.BufferGeometry(), n = out.n;
    g.setAttribute('position', new THREE.BufferAttribute(out.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(out.nor.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(out.uv.slice(0, n * 2), 2));
    yield;
    g.setAttribute('aTurn', new THREE.BufferAttribute(out.turn.slice(0, n * 4), 4, true));
    g.setAttribute('aSide', new THREE.BufferAttribute(out.side.slice(0, n * 4), 4, true));
    g.setAttribute('aTone', new THREE.BufferAttribute(out.tone.slice(0, n * 4), 4, true));
    yield;
    shapeOnceSent(g);
    // What is drawn now: all its forms near the rider, only the large ones
    // further, a few of them from far away (put together again as one goes
    // along); then the large ones of the whole tile, for its shadow.
    const Id = n > 65535 ? Uint32Array : Uint16Array, fine = new Id(out.idx[0].subarray(0, out.end[0])), few = new Id(out.idx[2].subarray(0, out.end[2])), far = out.end[1];
    let room = 0;
    for (const p of pieces) room += Math.max(p.f1 - p.f0, p.x1 - p.x0, p.y1 - p.y0);
    const idx = new Id(room + far), index = new THREE.BufferAttribute(idx, 1);
    idx.set(out.idx[1].subarray(0, far), room);
    if (SPARE.length < 2) SPARE.push(out);
    index.setUsage(THREE.DynamicDrawUsage);
    yield;
    let drawn = 0, state = '';
    const near = (x, z) => {
      let now = '';
      for (const p of pieces) {
        const d = Math.hypot(p.x - x, p.z - z) - p.r;
        // (one that turns its back: only its few large forms)
        const back = p.y1 > p.y0 && (x - p.x) * p.ox + (z - p.z) * p.oz < (p.far < 1 ? -5 : -14) && d > (p.far < 1 ? 0 : 22);
        now += p.level = back ? 2 : d < reach * (p.y1 > p.y0 ? p.far : p.far < 1 ? 0.2 : 1) && p.f1 > p.f0 ? 0 : d < (p.y1 > p.y0 ? (p.far < 1 ? 0.15 * mid : mid) : p.far < 1 ? 0.4 * mid : 1.4 * mid) ? 1 : 2;
      }
      if (now === state) return;
      state = now;
      drawn = 0;
      for (let k = 0; k < pieces.length; k++) {
        const p = pieces[k], a = pieces[k - 1], b = pieces[k + 1], l = p.level;
        if (!l) {
          idx.set(fine.subarray(p.f0, p.f1), drawn);
          drawn += p.f1 - p.f0;
          continue;
        }
        // (beside a finer piece they go on a little under it: no hole between them)
        const own0 = a && a.of === p.of && a.level >= l, own1 = b && b.of === p.of && b.level >= l;
        const c0 = l > 1 ? (own0 ? p.d0 : p.y0) : own0 ? p.c0 : p.x0, c1 = l > 1 ? (own1 ? p.d1 : p.y1) : own1 ? p.c1 : p.x1;
        if (l > 1) idx.set(few.subarray(c0, c1), drawn);
        else idx.copyWithin(drawn, room + c0, room + c1);
        drawn += c1 - c0;
      }
      index.clearUpdateRanges();
      if (index.version) index.addUpdateRange(0, drawn);
      index.needsUpdate = true;
    };
    near(at ? at.x : 1e9, at ? at.z : 1e9);
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, rockMaterial(kind));
    mesh.name = kind === 'wall' ? 'stone wall' : 'rock';
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.userData.near = near;
    mesh.onBeforeRender = () => g.setDrawRange(0, drawn);
    mesh.onBeforeShadow = () => g.setDrawRange(room, loud < 0 ? far : loud);
    return mesh;
  }
}

// The triangles that were laid, cut into lengths of about 20 m; marks: where
// each length of 2 m begins, at each level: [which, index]. (Without a third
// level it is not drawn from far away.)
let OF = 0;
function cutUp(pieces, marks, end, R, U0, U1) {
  const of = ++OF, [F, C, D = []] = marks, way = C.way || 1, LONG = 10;
  if (!C.length) return;
  const at = (M, l, b) => {
    for (const [k, i] of M) if (k >= b) return i;
    return end[l];
  };
  for (let b = Math.floor(C[0][0] / LONG); b <= Math.floor(C[C.length - 1][0] / LONG); b++) {
    const b0 = b * LONG, b1 = b0 + LONG, q = { of, f0: F.length ? at(F, 0, b0) : 0, f1: F.length ? at(F, 0, b1) : 0, c0: at(C, 1, b0), c1: at(C, 1, b1), x0: at(C, 1, b0 - 1), x1: at(C, 1, b1 + 1), d0: D.length ? at(D, 2, b0) : 0, d1: D.length ? at(D, 2, b1) : 0, y0: D.length ? at(D, 2, b0 - 1) : 0, y1: D.length ? at(D, 2, b1 + 1) : 0, x: 0, z: 0, ox: 0, oz: 0, r: 14, far: R.quiet ? (R.tier ? -0.25 : 0) : 1, level: 1 };
    if (q.c1 <= q.c0 && q.f1 <= q.f0) continue;
    const m = C.find(([k]) => k >= b0) || C[C.length - 1], p = along(R, clamp(m[2] + way * 10, U0, U1));
    q.x = p.x;
    q.z = p.z;
    q.ox = p.ox;
    q.oz = p.oz;
    pieces.push(q);
  }
}

// What a mesh is made of, growing as it is laid. (Used again for the next one.)
const SPARE = [];
function made(t) {
  const m = SPARE.pop() || new Made();
  m.cx = t.cx;
  m.cz = t.cz;
  m.n = 0;
  m.end.fill(0);
  return m;
}

class Made {
  constructor() {
    this.cap = 0;
    this.idx = [new Uint32Array(48000), new Uint32Array(24000), new Uint32Array(9000)];
    this.end = [0, 0, 0];
    this.room(16000);
  }

  room(cap) {
    for (const [k, T, w] of [['pos', Float32Array, 3], ['nor', Int8Array, 4], ['uv', Float32Array, 2], ['turn', Int8Array, 4], ['side', Uint8Array, 4], ['tone', Uint8Array, 4]]) {
      const a = new T(cap * w);
      if (this[k]) a.set(this[k]);
      this[k] = a;
    }
    this.cap = cap;
  }

  tri(l, a, b, c) {
    let I = this.idx[l];
    const e = this.end[l];
    if (e + 3 > I.length) {
      I = new Uint32Array(I.length * 2);
      I.set(this.idx[l]);
      this.idx[l] = I;
    }
    I[e] = a;
    I[e + 1] = b;
    I[e + 2] = c;
    this.end[l] = e + 3;
  }

  // A point: where, which way the surface faces and runs, its place in the
  // picture, how far out; sun, sky, plants, stones; the ground there.
  add(x, y, z, nx, ny, nz, u, v, tx, tz, hand, rel, sun, sky, plants, stones, g) {
    if (this.n === this.cap) this.room(this.cap * 2);
    const n = this.n++, a = n * 3, b = n * 4;
    this.pos[a] = x - this.cx;
    this.pos[a + 1] = y;
    this.pos[a + 2] = z - this.cz;
    this.nor[b] = nx * 127;
    this.nor[b + 1] = ny * 127;
    this.nor[b + 2] = nz * 127;
    this.uv[n * 2] = u;
    this.uv[n * 2 + 1] = v;
    this.turn[b] = tx * 127;
    this.turn[b + 1] = tz * 127;
    this.turn[b + 2] = hand * 127;
    this.turn[b + 3] = clamp(rel, -1, 1) * 127;
    this.side[b] = clamp(sun, 0, 1) * 255;
    this.side[b + 1] = clamp(sky, 0, 1) * 255;
    this.side[b + 2] = clamp(plants, 0, 1) * 255;
    this.side[b + 3] = stones * 255;
    this.tone[b] = Math.sqrt(g[0]) * 255;
    this.tone[b + 1] = Math.sqrt(g[1]) * 255;
    this.tone[b + 2] = Math.sqrt(g[2]) * 255;
    this.tone[b + 3] = (g[3] || 0) * 255;
    return n;
  }
}

// ------------------------------------------------------------- laying it ---
// Where U metres along a run is: its foot, the way out, the height of the face.
const P = { x: 0, z: 0, ox: 0, oz: 0, y: 0, h: 0, d: 0, e: 0, f: 0, p: 0, q: 0 };
function along(R, U) {
  const { U: L, X, Z, m } = R;
  let j = R.last;
  while (j > 0 && L[j] > U) j--;
  while (j < m - 2 && L[j + 1] < U) j++;
  R.last = j;
  const n = j + 1, t = (U - L[j]) / (L[n] - L[j] || 1), k = clamp(t, 0, 1), q = 1 - k;
  if (t < 0 || t > 1) {
    P.x = X[j] + (X[n] - X[j]) * t;
    P.z = Z[j] + (Z[n] - Z[j]) * t;
  } else {
    // (a smooth curve through the points)
    const a = j ? j - 1 : 0, b = Math.min(m - 1, j + 2), t2 = t * t, t3 = t2 * t, wa = 0.5 * (2 * t2 - t - t3), wj = 0.5 * (2 - 5 * t2 + 3 * t3), wn = 0.5 * (t + 4 * t2 - 3 * t3), wb = 0.5 * (t3 - t2);
    P.x = X[a] * wa + X[j] * wj + X[n] * wn + X[b] * wb;
    P.z = Z[a] * wa + Z[j] * wj + Z[n] * wn + Z[b] * wb;
  }
  const ox = R.OX[j] * q + R.OX[n] * k, oz = R.OZ[j] * q + R.OZ[n] * k, l = Math.sqrt(ox * ox + oz * oz) || 1;
  P.ox = ox / l;
  P.oz = oz / l;
  P.y = R.Y[j] * q + R.Y[n] * k;
  P.h = R.H[j] * q + R.H[n] * k;
  P.d = R.D[j] * q + R.D[n] * k;
  P.e = R.E[j] * q + R.E[n] * k;
  P.f = R.F[j] * q + R.F[n] * k;
  P.p = R.P ? R.P[j] * q + R.P[n] * k : 0;
  P.q = j + k; // (so many points of the route after its first)
  return P;
}

let SUN;
whenSun(() => (SUN = SUN_DIR.toArray()));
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

// Up where snow stays all summer it stops before the ends of the rock: a small
// number for the program (see VERT_BODY), 0.04 at an end, 0 four metres before.
// (Further back from the road it goes on a little longer.)
const HIGH = 1900;
function melt(R, U, y, d) {
  if (R.free || y < HIGH) return 0;
  const m = Math.min(U - R.from, R.to - U);
  return clamp(0.04 - 0.01 * (m + 0.6 * clamp(d, 0, 3) * smoothstep(0, 1.5, m)), 0, 0.0432);
}

// The rock from U0 to U1, bent along the run; over the edge it lies back and
// goes under the ground.
function* lay(R, U0, U1, lod, out, opts, marks) {
  const { S, size, v0, off, dir } = R, q = S.lods[lod], { V, I, lo, hi, mid } = q, L = S.L * size, flip = dir * (R.e ? -1 : 1) < 0;
  if (R.least === undefined) {
    R.least = R.low = Infinity;
    for (let j = 0; j < R.m; j++) {
      R.least = Math.min(R.least, R.H[j] + R.D[j]);
      R.low = Math.min(R.low, R.H[j]);
    }
  }
  // Its upper edge is broken more finely than those triangles: the long sides of
  // the ones there are cut in two (the same from both sides: no crack).
  const LONG = R.wall || lod > 1 ? Infinity : lod ? 1.7 : 0.6, EDGE = 0.9, n0 = q.n;
  // s: metres along the strip, enlarged
  const s0 = dir > 0 ? U0 + off : off - U1, s1 = dir > 0 ? U1 + off : off - U0;
  const bins = Math.floor((S.L + 1) / 2) + 1;
  marks.way = dir * size;
  let work = 0, bin = -Infinity;
  for (let k = Math.floor(s0 / L) - 1; k <= Math.floor(s1 / L); k++) {
    const at = new Int32Array(n0).fill(-1), k0 = k * L, more = [], wide = [], made = [], halves = new Map();
    const of = (o, c) => (o < n0 ? V[o * 4 + c] : more[(o - n0) * 4 + c]), wideAt = (o) => (o < n0 ? q.W[o] : wide[o - n0]), at0 = (o) => point(R, k0 + of(o, 0) * size, of(o, 1) * size + v0, of(o, 2) * size, of(o, 3), wideAt(o), out, opts);
    const get = (o) => (o < n0 ? (at[o] >= 0 ? at[o] : (at[o] = at0(o))) : (made[o - n0] ??= at0(o)));
    // (the point in the middle of a side that is to be cut, or -1)
    const half = (a, b) => {
      const s2 = (of(a, 0) + of(b, 0)) / 2, v2 = (of(a, 1) + of(b, 1)) / 2, y = v2 * size + v0;
      if (Math.hypot(of(a, 0) - of(b, 0), of(a, 1) - of(b, 1)) * size < LONG || y < R.low - EDGE) return -1;
      const s = k0 + s2 * size, p = along(R, dir > 0 ? s - off : off - s);
      if (y < p.h - EDGE || y > p.h + p.d) return -1;
      const key = a < b ? a * 1048576 + b : b * 1048576 + a;
      let o = halves.get(key);
      if (o === undefined) {
        halves.set(key, (o = n0 + more.length / 4));
        more.push(s2, v2, (of(a, 2) + of(b, 2)) / 2, (of(a, 3) + of(b, 3)) / 2);
        wide.push((wideAt(a) + wideAt(b)) / 2);
      }
      return o;
    };
    const put = (a, b, c, deep) => {
      const x = deep ? half(a, b) : -1, y = deep ? half(b, c) : -1, z = deep ? half(c, a) : -1, d = deep - 1;
      if (x < 0 && y < 0 && z < 0) {
        const p = get(a), q = get(b), r = get(c);
        if (flip) out.tri(lod, p, r, q);
        else out.tri(lod, p, q, r);
      } else if (x >= 0 && y >= 0 && z >= 0) {
        put(a, x, z, d);
        put(x, b, y, d);
        put(z, y, c, d);
        put(x, y, z, d);
      } else if (x >= 0 && y >= 0) {
        put(x, b, y, d);
        put(a, x, y, d);
        put(a, y, c, d);
      } else if (y >= 0 && z >= 0) {
        put(y, c, z, d);
        put(b, y, z, d);
        put(b, z, a, d);
      } else if (z >= 0 && x >= 0) {
        put(z, a, x, d);
        put(c, z, x, d);
        put(c, x, b, d);
      } else if (x >= 0) {
        put(a, x, c, d);
        put(x, b, c, d);
      } else if (y >= 0) {
        put(b, y, a, d);
        put(y, c, a, d);
      } else {
        put(c, z, b, d);
        put(z, a, b, d);
      }
    };
    for (let t = 0; t < q.nt; t++) {
      const s = k0 + mid[t] * size;
      if (s < s0 || s >= s1 || hi[t] * size + v0 < -0.35) continue;
      const low = lo[t] * size + v0 - 0.2;
      if (low > R.least) {
        const p = along(R, dir > 0 ? s - off : off - s);
        if (low > p.h + p.d) continue;
      }
      if (++work % 240 === 0) yield;
      const m = k * bins + Math.floor(mid[t] / 2);
      if (m > bin) marks.push([(bin = m), out.end[lod], dir > 0 ? s - off : off - s]);
      put(I[t * 3], I[t * 3 + 1], I[t * 3 + 2], hi[t] * size + v0 < R.low - EDGE ? 0 : 2);
    }
  }
}

// How high its upper edge is there: blocks, with a flat top, stand above the
// ground behind; gaps between them. (TOP: how much of a block)
let TOP = 0;
function crest(R, U, h, noise) {
  TOP = 0;
  if (R.wall) return h + 0.05 * noise.noise(U / 1.3, R.a);
  if (h <= 0.5) return h;
  TOP = 0.2 * noise.noise(U / 1.9, R.a) + 0.42 * Math.tanh(3.2 * noise.noise(U / 6.1, R.a + 7)) + 0.4 * noise.noise(U / 16, R.a + 13);
  return h + Math.min(1, h / 3.2) * (TOP > 0 ? 1.35 * TOP : 0.7 * TOP);
}

// Where the grass above it begins: so many metres behind that edge (less than
// 0: it hangs over it).
const turf = (R, U, noise) => (R.wall ? 0.42 : 0.5 * Math.max(0, TOP) - 0.12) + clamp(0.7 * noise.noise(U / 2.7, R.a + 31) + 0.4 * noise.noise(U / 0.8, R.a + 37), -0.42, 1);

// How far out the rock is; a: by the strip alone.
function outAt(R, U, s, v, h, a, f, noise) {
  const { S, size, v0 } = R, most = f - NEAR; // (never on the road)
  if (!R.wall && v > h - 0.8) {
    // (toward its edge the rock follows a quiet line, only rough: where it lies
    // back, the deep forms of the strip would fold)
    const w = smoothstep(h - 0.8, h + 0.05, v), v1 = (h - 0.9 - v0) / size, s1 = s / size, ds = 0.55 / size;
    a += ((relief(S, s1 - ds, v1) + relief(S, s1, v1) + relief(S, s1 + ds, v1)) * size * 0.283 - a) * w + 0.17 * w * noise.noise(U / 0.75, v / 0.75 + R.a);
  }
  return a > most * 0.5 ? most * (1 - 0.5 * Math.exp(1 - a / (most * 0.5))) : a;
}

function point(R, s, v, rel, up, wide, out, { shadows, tone, noise }) {
  const { S, size, v0, off, dir, lean, wall } = R, U = dir > 0 ? s - off : off - s, p = along(R, U);
  TOP = 0;
  const h = v > p.h - 1.6 ? crest(R, U, p.h, noise) : p.h, back = Math.max(0, v - h), q = Math.min(1.3, back / p.d);
  const a = outAt(R, U, s, v, h, wall ? rel : rel * 0.85, p.f, noise);
  // the frame of the surface there: leaning a little, then lying back
  let lie = R.tilt;
  const bend = wall ? smoothstep(-0.02, 0.05, v - h) : smoothstep(-0.25, 0.55, v - h);
  if (bend > 0) lie += bend * (1.42 - lie - Math.atan2(p.e - h, p.d) * 0.8);
  const co = Math.cos(lie), si = Math.sin(lie);
  let d, y, knob = 0; // (behind the foot, up)
  if (back <= 0) {
    d = lean * v - a;
    y = v;
  } else {
    d = lean * h + back - a * (1 - q) * (wall ? 0.6 : 1);
    y = wall ? h + (p.e - h) * smoothstep(0.3, 1, q) + 0.4 * a * (1 - q) : 0.26 * (knob = smoothstep(0.08, 0.4, noise.noise(U / 1.6, back / 1.25 + R.a)) * smoothstep(0.1, 0.5, back) * smoothstep(2.7, 1.5, back)) + h + (p.e - h) * (q < 1 ? q ** 1.7 : q) + (0.24 + 0.12 * noise.noise(U / 0.9, back / 0.9 + 9)) * Math.sin(Math.min(1, q) * Math.PI);
  }
  const x = p.x - p.ox * d, z = p.z - p.oz * d;
  let w = p.y + y, near = 1;
  // (its foot goes down into the ground, whatever stands out over it)
  if (R.ground && v < 1.7 && back <= 0) {
    const g = R.ground(x, z);
    w = Math.min(w, mix(g - 0.35, w, smoothstep(0, 1.7, v)));
    near = 0.5 + 0.5 * smoothstep(0, 0.9, w - g);
  }
  // (along the strip, in the world)
  const o = (R.e ? -1 : 1) * dir, tx = p.oz * o, tz = -p.ox * o;
  // the light: does the sun reach it, past the rock around?
  let sun = 1;
  if (!shadows && back <= 0) {
    const so = SUN[0] * p.ox + SUN[2] * p.oz;
    if (so > 0) {
      const st = SUN[0] * tx + SUN[2] * tz, su = SUN[1];
      for (let g = 0.4; g < 4.5; g *= 1.8) {
        const v2 = v + su * g;
        if (v2 > h) break;
        const over = relief(S, (s + st * g) / size, (v2 - v0) / size) * size * 0.85 - (a + (so + lean * su) * g + 0.04);
        if (over > 0) sun = Math.min(sun, 1 - smoothstep(0, 0.12 + 0.14 * g, over));
      }
    }
  }
  // (what grows there: over its edge, in tongues, and on the ledges)
  let plants = 0;
  if (v > h - 1.4) {
    const g = turf(R, U, noise);
    plants = smoothstep(g - 0.3, g + 0.3, v - h) * (1 - knob);
    if (wall && back > 0) plants = Math.max(plants, smoothstep(0.2, 0.36, q + 0.12 * noise.noise(U / 1.1, back + 50)));
  }
  if (!wall && up > 0.42) plants = Math.max(plants, 0.62 * smoothstep(0.42, 0.8, up) * (0.5 + 0.5 * noise.noise(x / 2.3, z / 2.3 + w)));
  // (quiet: what stands out over it takes the light of the sky from its hollows)
  let sky = R.ground ? near : 0.62 + 0.38 * smoothstep(0.25, 1.65, v);
  if (R.quiet && back <= 0) sky *= 1 - 0.5 * clamp((relief(S, s / size, (v + 0.7 - v0) / size) + relief(S, s / size, (v + 1.5 - v0) / size)) * size * 0.42 - a, 0, 0.8);
  return out.add(x, w, z, p.ox * co, si, p.oz * co, s / (S.L * size), (v - v0) / (S.H * size), tx, tz, o * (1 - 0.5 * wide), rel / size / 2.5, sun, sky, plants, melt(R, U, w, d), tone ? tone(x, z, w) : GROUND);
}

// What has fallen: gravel and stones heaped against its foot. (Its edge is
// ragged, and the grass comes over it.)
const HEAP = [0, 0.26, 0.5, 0.74, 1.04];
function* apron(R, j0, j1, out, { shadows, tone, noise, ds }, marks) {
  const U0 = R.U[j0], U1 = R.U[j1], n = Math.max(1, Math.round((U1 - U0) / 0.75));
  const rows = [[-1, 0], [-1, 0]]; // (the last one of each level)
  marks[0].way = marks[1].way = 1;
  let bin = -1;
  for (let k = 0; k <= n; k++) {
    if (k % 24 === 23) yield;
    const U = U0 + ((U1 - U0) * k) / n, p = along(R, U), q = p.p, here = out.n, end = p.y > HIGH ? smoothstep(0.03, 0.5, q) : 1, wide = spread(noise, q, (R.a + p.q) * ds, R.e) * (0.12 + 0.88 * end), so = SUN[0] * p.ox + SUN[2] * p.oz; // (up there no grass hides its end: it is a point)
    for (const l of HEAP) {
      const bx = p.x + p.ox * wide * l, bz = p.z + p.oz * wide * l, d = l ? Math.min(-0.5 + (wide + 0.5) * l + (0.3 + 0.2 * q) * noise.noise(bx / 0.9 + l * 3, bz / 0.9) * smoothstep(0.3, 0.9, l), p.f - 4.3) : -1.9, x = p.x + p.ox * d, z = p.z + p.oz * d;
      const at = p.f - d, si = 0.62 * (1 - 0.6 * l), up = Math.sqrt(1 - si * si);
      // (the ground there, then the heap over it; under it at its edge)
      const y = 0.2 + 0.2 * smoothstep(3.8, 6.7, at) + heapAt(q, d, wide) * lumps(noise, x, z) + (0.3 + 0.35 * Math.min(1, q)) * end * smoothstep(0.55, 0, l) * Math.max(-0.4, noise.noise(U / 1.15, R.a + 71) + 0.6 * noise.noise(U / 3.7, R.a + 73)) + 0.03 - 0.13 * smoothstep(0.8, 1.04, l);
      // (in the shade of the rock, when the sun is behind it)
      const sun = shadows || so >= 0 ? 1 : smoothstep(p.h - 0.4, p.h + 0.6, y + (Math.max(0, d) / Math.max(0.05, -so)) * SUN[1]);
      out.add(x, (R.ground ? R.ground(x, z) - 0.45 : p.y) + y, z, p.ox * si, up, p.oz * si, (x - out.cx) / 1.5625, (z - out.cz) / 1.5625, 1, 0, 1, 0, sun, 0.55 + 0.45 * smoothstep(0, 0.5, l), smoothstep(0.2, 1.4, l + 0.6 * noise.noise(x / 1.3, z / 1.3) - 0.08 * q + (p.y > HIGH ? 0.9 * smoothstep(0.3, 0.03, q) : 0)), 1, tone ? tone(x, z, p.y) : GROUND);
    }
    const m = Math.floor((k * 0.75) / 2);
    if (m > bin) {
      bin = m;
      for (let l = 0; l < 2; l++) marks[l].push([m, out.end[l], U]);
    }
    for (let l = 0; l < 2; l++) {
      if (l && k % 2 && k < n) continue; // (from afar, every second row)
      const [last, was] = rows[l];
      if (last >= 0 && q + was > 0.1) {
        for (let r = 0; r + 1 < HEAP.length; r++) {
          const a = last + r, b = a + 1, c = here + r, d = c + 1;
          if (R.e) {
            out.tri(l, a, c, b);
            out.tri(l, c, d, b);
          } else {
            out.tri(l, a, b, c);
            out.tri(l, c, b, d);
          }
        }
      }
      rows[l] = [here, q];
    }
  }
}

// The border between the rock and the grass. Above: bunches of grass that hang
// over its edge, long ones and short ones. At its foot: pebbles that have rolled
// into the grass, fewer and smaller the further they are.
const PACE = 0.21;
const any = (a, k) => ((Math.sin(a * 91.7 + k * 47.3) * 43758.5453) % 1 + 1) % 1;
function* border(R, U0, U1, out, opts, marks) {
  const n = Math.floor((U1 - U0) / PACE), rnd = mulberry32((R.a * 7919 + (R.e || 0) * 104729 + Math.round(U0 * 8)) | 0);
  marks[0].way = marks[1].way = 1;
  let bin = -1;
  for (let k = 0; k < n; k++) {
    const m = Math.floor((k * PACE) / 2), U = U0 + (k + rnd()) * PACE, a = rnd(), b = rnd(), c = rnd(), g = rnd();
    if (m > bin) {
      bin = m;
      for (let l = 0; l < 2; l++) marks[l].push([m, out.end[l], U]);
      yield;
    }
    const p = along(R, U);
    // (not from a wall of stones: too neat an edge, the tufts look cut out of paper)
    if (p.h > 0.9 && !R.wall) hang(R, U, p, out, opts, a, b, c, g, k % 4 === 0);
    if (!R.wall && !R.free && g < 0.3 + 0.4 * Math.min(1, 1.5 * p.p)) pebble(R, p, out, opts, a, b, c, g);
  }
}

// (its triangles are seen from the road)
function seen(out, l, a, b, c, p) {
  const { pos: P0 } = out, ax = P0[a * 3], ay = P0[a * 3 + 1], az = P0[a * 3 + 2], ux = P0[b * 3] - ax, uy = P0[b * 3 + 1] - ay, uz = P0[b * 3 + 2] - az, vx = P0[c * 3] - ax, vy = P0[c * 3 + 1] - ay, vz = P0[c * 3 + 2] - az;
  if ((uy * vz - uz * vy) * p.ox + (uz * vx - ux * vz) * 0.7 + (ux * vy - uy * vx) * p.oz >= 0) out.tri(l, a, b, c);
  else out.tri(l, a, c, b);
}

function hang(R, U, p, out, { shadows, tone, noise }, a, b, c, g, far) {
  const { S, size, v0, off, dir, lean, wall } = R, h = crest(R, U, p.h, noise), t = turf(R, U, noise);
  if (t > 0.12 || g > 0.55 + 0.9 * noise.noise(U / 0.9, R.a + 43)) return;
  const s = dir > 0 ? U + off : off - U, long = 0.07 + 0.17 * a * a + 0.3 * Math.max(0, -t) * b, face = (v) => outAt(R, U, s, v, h, relief(S, s / size, (v - v0) / size) * size * (wall ? 1 : 0.85), p.f, noise) - lean * v;
  // (how far out from the foot of the rock: at the edge, half way down, at the tip)
  const x0 = face(h), x2 = Math.max(x0 - 0.02, face(h - long) + 0.03, 2 * face(h - 0.5 * long) - x0);
  // (none out of the snow, nor from bare ground high up)
  const under = tone ? tone(p.x + p.ox * x0, p.z + p.oz * x0, p.y + h) : GROUND;
  if (under[3] > 0.1 || (under[1] < under[0] && p.y + h > 1900)) return;
  const so = SUN[0] * p.ox + SUN[2] * p.oz, sun = (shadows || so > 0 ? 1 : 0.45) * (0.7 + 0.3 * c), side = (c - 0.5) * 0.9;
  // (three tips, from one tuft)
  const tuft = (l, w) => {
    const put = (o, v, e, sky) => {
      const x = p.x + p.ox * o + p.oz * e, z = p.z + p.oz * o - p.ox * e, y = p.y + v;
      return out.add(x, y, z, p.ox * 0.55 + p.oz * side, 0.72, p.oz * 0.55 - p.ox * side, s / (S.L * size), 0.5, p.oz, -p.ox, 1, 0, sun, sky, 1, 0.1, tone ? tone(x, z, y) : GROUND);
    };
    const back = put(x0 - 0.2, h - 0.08, -0.7 * w, 0.8), next = put(x0 - 0.2, h - 0.08, 0.7 * w, 0.8), first = out.n;
    for (let k = 0; k < 4; k++) put(x0 + 0.05, h + 0.03, ((k * 2) / 3 - 1) * w, 0.75 + 0.25 * g);
    seen(out, l, back, next, first + 3, p);
    seen(out, l, back, first + 3, first, p);
    for (let k = 0; k < 3; k++) seen(out, l, first + k, first + k + 1, put(x0 + 0.03 + (x2 - x0) * any(a, k + 30), h - long * (0.4 + 0.8 * any(a, k + 20)), ((k + 0.5) / 1.5 - 1) * w + (any(b, k + 25) - 0.5 + 0.7 * (c - 0.5)) * long, 0.45 + 0.4 * any(c, k)), p);
  };
  if (!R.free || R.crag) tuft(0, 0.045 + 0.06 * b);
  if (far) tuft(1, 0.14 + 0.1 * b);
}

function pebble(R, p, out, { noise, ds }, a, b, c, g) {
  const { S, size } = R, wide = spread(noise, p.p, (R.a + p.q) * ds, R.e), far = c ** 1.6, d = 0.55 * wide + (0.45 * wide + STRAY) * far, at = p.f - d, r = (0.035 + 0.12 * b * b * b) * (1.25 - 0.65 * far);
  if (at < 4.5) return;
  const x = p.x + p.ox * d, z = p.z + p.oz * d, y = (R.ground ? R.ground(x, z) - 0.45 : p.y) + 0.2 + 0.2 * smoothstep(3.8, 6.7, at) + (p.p > 0.02 ? heapAt(p.p, d, wide) * lumps(noise, x, z) : 0), turn = a * 40;
  const put = (dx, dy, dz) => out.add(x + dx, y + dy, z + dz, p.ox * 0.5, 0.8, p.oz * 0.5, a * 5 + dx / (S.L * size), 0.25 + 0.5 * b + dz / (S.H * size), 1, 0, 1, 0, dy > 0 ? 1 : 0.55, dy > 0 ? 0.95 : 0.3, 0, 0.3, GROUND);
  const top = put((any(a, 1) - 0.5) * 0.9 * r, r * (0.55 + 0.5 * any(a, 2)), (any(a, 3) - 0.5) * 0.9 * r), first = out.n;
  for (let k = 0; k < 5; k++) {
    const t = turn + k * 1.2566 + 0.7 * any(a, k + 4), l = r * (0.75 + 0.6 * any(a, k + 9));
    put(Math.cos(t) * l, -0.4 * r, Math.sin(t) * l);
  }
  for (let k = 0; k < 5; k++) out.tri(0, top, first + ((k + 1) % 5), first + k);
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
  const il = new THREE.ImageLoader(), f = 'assets/materials/rock/' + ((KINDS[kind] || {}).of || kind);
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
// The snow that lies on it is the one of the ground: the same picture, the same
// tones (clean; what the dirt of its border takes away; in the shade; behind a
// crest), the same folds laid in it by the wind.
const SNOW = lookOf('SNOW'), { SNOW_TONE = 'vec3(0.83, 0.85, 0.875)', SNOW_DIRT = 'vec3(0.8, 0.755, 0.69)', SNOW_BLUE = 'vec3(0.91, 0.98, 1.09)', SNOW_SHADE = 'vec3(0.8, 0.95, 1.15)', SNOW_FOLDS = '' } = EARTH;
const VERT_HEAD = `
attribute vec4 aTurn; // the way along the strip (x, z); which hand it is, and how much its picture is drawn out there (1: not, 0.5: a lot); how far out (2.5 m)
attribute vec4 aSide; // sun, light of the sky, plants, 1: fallen stones (0.3: one of them, a pebble; 0.1: grass that hangs)
attribute vec4 aTone; // the ground around (square roots), snow
varying vec2 vRkUv;
varying vec4 vRkT, vRkA, vRkC, vRkZ;
varying vec4 vRkO; // (how it faces; how much snow the end of the rock lets lie)
varying vec3 vRkP;
uniform sampler2D uNz;
`;
const VERT_BODY = `
vRkUv = uv;
vRkT = aTurn;
vRkA = aSide;
vRkC = aTone;
// (what the summer has left of the snow: as on the ground, see ground.js)
{
  // (the slope above lies the same way as the rock, some 30 degrees steep)
  vec3 here = (modelMatrix * vec4(position, 1.0)).xyz;
  float left = here.y - 3010.0 - 450.0 * min(normal.z / max(length(normal.xz), 0.05), 0.0) + 760.0 * (textureLod(uNz, here.xz / 410.0 + 0.4, 0.0).g - 0.5) + 500.0 * (textureLod(uNz, here.xz / 170.0 + 0.2, 0.7).r - 0.5);
  vRkC.a = max(vRkC.a, smoothstep(-60.0, 60.0, left));
  vRkO.w = 9.0;
  if (aSide.w > 0.002 && aSide.w < 0.045) {
    float end = 4.0 - 100.0 * aSide.w; // (m)
    vRkO.w = 0.85 * (end - 1.25 + 6.0 * smoothstep(3.0, 3.8, end)) + 1.8 * (textureLod(uNz, here.xz / 6.25, 0.0).b - 0.5);
  }
}
vRkO.xyz = normal;
vRkP = (modelMatrix * vec4(transformed, 1.0)).xyz;
// (what changes from one stretch to the next)
vRkZ = textureLod(uNz, vRkP.xz * 0.031 + vRkP.y * 0.043, 3.0);
`;
// (how much snow lies, see downpour.js: 0 in any other weather)
export const ROCK_WHITE = { value: 0 };
const FRAG_HEAD = `
uniform float uRkWhite;
float rkTurf = -1.0;
uniform vec4 uRkDead;
varying vec2 vRkUv;
varying vec4 vRkT, vRkA, vRkC, vRkZ;
varying vec4 vRkO; // (how it faces; how much snow the end of the rock lets lie)
varying vec3 vRkP;
uniform sampler2D uRkPic, uNz, uClumps;
uniform mediump sampler2DArray uGC;
uniform vec3 uRkCold, uRkWarm, uRkSize; // (size: metres of a strip; how bright its picture may be)
uniform vec4 uRkGrain; // (the grain of the stone: its picture, per metre; how much it shows; how strong the light and dark of the strip are)
uniform float uRkBeds; // (1: broken in beds)
uniform vec3 uRkFine; // (the stone of these from near, per metre; its relief in the shade)
uniform float uCapture;
const vec3 RK_SUN = ${f3(SUN)};
vec3 rkN = vec3(0.0, 1.0, 0.0);
float rkSun = 1.0, rkSky = 1.0, rkSnow = 0.0;
vec3 rkHung = vec3(1.0); // (the snow on its face, where the sun does not come)
${SNOW_FOLDS}`;
// (at: where a layer of ground.js lies in its arrays)
const FRAG_BODY = (at, lite) => `
{
  float scree = step(0.5, vRkA.w), far = length(vViewPosition);
  // (measured from the camera: precise)
  vec3 side = cross(dFdx(vViewPosition), dFdy(vViewPosition));
  side = (vec4(dot(side, vViewPosition) < 0.0 ? -side : side, 0.0) * viewMatrix).xyz;
  // how the surface faces, on the whole (a pebble has flat sides)
  vec3 O = normalize(vRkA.w > 0.15 && vRkA.w < 0.45 ? side : vRkO.xyz), T = vec3(vRkT.x, 0.0, vRkT.y);
  T = normalize(T - O * dot(T, O));
  vec3 U = cross(O, T) * sign(vRkT.z);
  // The picture was taken from the front. The grain of the stone is not: on the
  // sides of the blocks, on the ledges and under them, it goes on inward.
  vec3 b = vec3(dot(side, T), dot(side, U), dot(side, O)), c = abs(b);
  vec2 at = vRkUv * uRkSize.xy, sx = c.x > c.z && c.x > c.y ? vec2(b.x < 0.0 ? 1.0 : -1.0, 0.0) : c.y > c.z ? vec2(0.0, b.y < 0.0 ? 1.0 : -1.0) : vec2(0.0);
  // (where it is stretched, its blurred version; in beds: as much as it is, the
  // same from one triangle to the next)
  float r = vRkT.w * 2.5, blur = uRkBeds > 0.5 ? 12.5 * (1.0 - abs(vRkT.z)) : 2.4 * smoothstep(1.5, 4.0, max(c.x, c.y) / max(c.z, 1e-6));
  vec4 pic = texture(uRkPic, vRkUv, scree > 0.5 ? 0.0 : blur - 0.3), z2 = vRkZ;
  vec2 a = (pic.xy * 2.0 - 1.00392) * (1.0 - scree);
  vec4 z1 = texture2D(uNz, scree > 0.5 ? vRkP.xz * 0.27 : at * vec2(0.19, 0.031) + 0.3);
  // (how fast it goes from pixel to pixel: known before any choice, or the pixels
  // beside each other would read it blurred and sharp in turn)
  vec2 rd = vec2(dFdx(r), dFdy(r)), q = (at + sx * r) * uRkGrain.xy, gx = (dFdx(at) + sx * rd.x) * uRkGrain.xy, gy = (dFdy(at) + sx * rd.y) * uRkGrain.xy, wx = dFdx(vRkP.xz), wy = dFdy(vRkP.xz);
  if (scree > 0.5) { q = vRkUv; gx = wx / 1.5625; gy = wy / 1.5625; }
  rkN = normalize(T * a.x + U * a.y + O * sqrt(max(1.0 - dot(a, a), 0.04)));
  // grass: on the ledges, over the edge, in the cracks there; and around what
  // has fallen (the higher stones stick out of it, fewer and fewer)
  float up = rkN.y + (z1.b - 0.5) * 0.35;
  vec4 g2 = vec4(0.0);
  if (scree > 0.5) g2 = textureGrad(uGC, vec3(q * 0.8, ${at('SCREE')}), gx * 0.65, gy * 0.65);
  float turf = scree > 0.5 ? vRkA.z * 1.2 + (z1.b - 0.5) * 0.7 + (z1.a - 0.5) * 0.3 - 0.12 - 0.2 - 0.7 * g2.a : up * 0.5 + vRkA.z * 0.8 + (z1.a - 0.5) * 0.3 + (0.5 - pic.b) * 0.8 - 0.62;
  float lawn = step(0.0, turf), mossy = smoothstep(-0.42, 0.0, turf) * (1.0 - scree);
  // (up where the snow stays: gravel between the last stones, as on the ground there)
  float loam = vRkC.a > 0.3 && vRkP.y > ${HIGH}.0 ? lawn * scree : 0.0;
  if (vRkC.a > 0.3) lawn = mossy = 0.0; // (snow instead)
  float bare = (1.0 - lawn) * (1.0 - scree);
  // (high up no turf is greener than the meadow around it, nor its blades)
  vec3 dry1 = mix(vec3(1.0), vec3(1.05, 0.84, 0.76), smoothstep(1600.0, 1900.0, vRkP.y) * smoothstep(0.96, 1.12, vRkC.g / max(vRkC.r, 0.01)));
  // (unfolded too: laid from above, the turf that hangs would be a striped curtain)
  if (scree < 0.5 && lawn > 0.5) {
    vec2 to1 = uRkGrain.xy * 1.5625;
    q /= to1;
    gx /= to1;
    gy /= to1;
    rkN = normalize(mix(rkN, O, 0.45)); // (the rock under it still shows in its shape)
  }
  // (what has fallen: small stones, and larger ones that stick out of them,
  // more of them here, fewer there)
  vec2 sd = scree > 0.5 ? RK_SUN.xz : vec2(dot(RK_SUN, T), dot(RK_SUN, U));
  if (bare + lawn + loam < 0.5) {
    if (g2.a > 0.56 + (z1.r - 0.5) * 0.7 + (z2.a - 0.5) * 0.7) { q *= 0.8; gx *= 0.8; gy *= 0.8; }
    else { q = q.yx * 2.1 + 0.37; gx = gx.yx * 2.1; gy = gy.yx * 2.1; sd = sd.yx; }
  }
  // the grain of the stone, the stones that fell, or the grass
  float layer = lawn > 0.5 ? ${at('GRASS')} : loam > 0.5 ? ${at('GRAVEL')} : scree > 0.5 ? ${at('SCREE')} : uRkBeds > 0.5 ? ${at('CLIFF')} : ${at('ROCK')};
  vec4 g = textureGrad(uGC, vec3(q, layer), gx * 0.8, gy * 0.8);
  float grain = dot(g.rgb, vec3(0.2126, 0.7152, 0.0722)) / (lawn > 0.5 ? ${layerLight('GRASS').toFixed(4)} : loam > 0.5 ? ${layerLight('GRAVEL').toFixed(4)} : scree > 0.5 ? ${layerLight('SCREE').toFixed(4)} : uRkBeds > 0.5 ? ${layerLight('CLIFF').toFixed(4)} : ${layerLight('ROCK').toFixed(4)});
  float near = 1.0 - smoothstep(9.0, 26.0, far);
  // from near the rock in beds has the fine grain of the stone too: the picture
  // of its beds is soft there, and drawn with a brush
  float close = bare * uRkBeds * (1.0 - smoothstep(8.0, 16.0, far)), dark = pic.b;
  vec4 fine = vec4(1.0, 1.0, 1.0, 0.5);
  vec2 qf = (at + sx * r) * uRkFine.xy + 0.37, fx = (dFdx(at) + sx * rd.x) * uRkFine.xy * 0.8, fy = (dFdy(at) + sx * rd.y) * uRkFine.xy * 0.8;
  if (close > 0.02) {
    fine = textureGrad(uGC, vec3(qf, ${at('ROCK')}), fx, fy);
    fine.r = clamp(dot(fine.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${layerLight('ROCK').toFixed(4)}, 0.3, 1.6);
  }
  // (the scan was taken in a hard light: its white and its black are softened)
  float light = mix(pow(dark * dark * uRkSize.z + 0.02, uRkGrain.w), 0.74, scree);
  light *= mix(1.0, fine.r, 0.85 * close);
  light *= mix(1.0, clamp(grain, 0.3, 1.6), mix((uRkGrain.z + 0.12 * near) * (1.0 - 0.4 * close), 0.95, scree));
  // seen from near: the sides of its grain that face the sun
  if (near > 0.0) {
    float loose = scree * (1.0 - lawn), rough = 0.0;
    if (close < 0.98) rough = (1.0 - close) * mix(3.2, 1.7 + 1.3 * uRkBeds, bare) * (g.a - textureGrad(uGC, vec3(q + sd * (0.012 + 0.0006 * far), layer), gx * 0.8, gy * 0.8).a);
    if (close > 0.02) rough += close * 1.7 * (fine.a - textureGrad(uGC, vec3(qf + sd * (0.012 + 0.0006 * far), ${at('ROCK')}), fx, fy).a);
    rkSun *= clamp(1.0 + near * rough, 0.42, 1.5);
    // (each of the loose stones throws its shadow on the next)
    // (in the shade too: the sky is brightest around the sun, the side of a stone that
    // looks there is lighter than the other)
    if (loose > 0.5) rkSky *= clamp(1.0 + 0.8 * near * rough, 0.55, 1.4);
    if (loose > 0.5) rkSun *= 1.0 - 0.38 * near * smoothstep(0.0, 0.12, max(textureGrad(uGC, vec3(q + sd * 0.04, layer), gx * 0.8, gy * 0.8).a - 0.2, textureGrad(uGC, vec3(q + sd * 0.09, layer), gx * 0.8, gy * 0.8).a - 0.4) - g.a);
    rkSky *= mix(1.0, 0.62 + 0.65 * mix(g.a, 0.5 * (g.a + fine.a), close), near * 0.8);
  }
  // (loose stones: deep shade between them)
  light *= mix(1.0, (0.44 + 0.58 * smoothstep(0.08, 0.6, g.a)) * (0.74 + 0.52 * z1.g), scree * (1.0 - lawn));
  // water has run down it, iron has rusted; paler and darker stretches
  // (less on a wall)
  float wild = step(3.0, uRkSize.y), worn = (1.0 - scree) * (0.1 + 0.9 * wild);
  float hue = clamp(pic.a + (z2.r - 0.5) * 0.5, 0.0, 1.0), run = smoothstep(0.48, 0.7, z1.r) * worn, rust = smoothstep(0.56, 0.76, z1.g + (grain - 1.0) * 0.08) * worn;
  light *= (0.74 + 0.52 * z2.g) * (1.0 - 0.42 * run);
  vec3 col = mix(uRkCold, uRkWarm, hue) * mix(vec3(1.0), vec3(1.2, 0.9, 0.62), 0.5 * rust) * light;
  // (each fallen stone its own hue)
  if (scree * (1.0 - lawn) > 0.5) col *= mix(vec3(1.0), g.rgb * ${f3([0.2, 0.2, 0.2].map((v, k) => v / lookOf('SCREE').mean[k]))} / max(dot(g.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.01), 0.9);
  // (dusty with the earth that lies between them, as those of the ground beside it)
  col *= mix(vec3(1.0), vec3(0.98, 0.955, 0.84), scree * (1.0 - lawn) * step(vRkC.a, 0.3));
  // lichen, in pale crusts, on what stands out
  col = mix(col, vec3(0.31, 0.3, 0.245) * (0.35 + 0.65 * grain), 0.42 * bare * smoothstep(0.6, 0.74, z2.a + (mix(g.a, fine.a, 0.5 * close) - 0.5) * 0.36 + (pic.b - 0.6) * 0.12));
  // (between the fallen stones: earth, more or less)
  // (it lies between them, not over them: with only their tops out of it they were
  // flat flakes)
  float low = (z2.b - 0.5) * 0.6 - 0.06;
  col = mix(col, mix(mix(uRkCold, uRkWarm, 0.6) * 0.4, vec3(0.12, 0.1, 0.07), 0.3 + 0.5 * z2.a) * (0.45 + 0.55 * grain), scree * (1.0 - lawn) * (1.0 - smoothstep(0.16 + low, 0.4 + low, g.a)));
  // earth and small plants in its cracks
  col = mix(col, mix(vec3(0.05, 0.043, 0.03), vRkC.rgb * vRkC.rgb * 0.62, smoothstep(0.45, 0.6, z2.r)) * (0.5 + 0.5 * grain), 0.75 * wild * bare * smoothstep(0.46, 0.27, pic.b) * smoothstep(0.4, 0.58, z2.b + (z1.a - 0.5) * 0.3) * smoothstep(-0.35, 0.05, rkN.y));
  // (toward the grass: moss, and earth in its hollows)
  col = mix(col, mix(vec3(0.052, 0.044, 0.03), mix(vec3(0.07, 0.078, 0.028), vRkC.rgb * vRkC.rgb, 0.5), smoothstep(0.35, 0.6, 0.5 * z2.r + 0.5 * z1.a)) * (0.4 + 0.65 * grain), 0.85 * bare * mossy * smoothstep(0.85, 0.35, pic.b + (z1.g - 0.5) * 0.5));
  // (a stone lies in the grass: shade around it)
  rkSky *= 1.0 - 0.45 * lawn * scree * (1.0 - smoothstep(0.0, 0.14, turf));
  // moss on what looks up
  col = mix(col, vec3(0.07, 0.078, 0.028) * (0.4 + 0.6 * grain), 0.6 * smoothstep(0.52, 0.8, up) * smoothstep(0.5, 0.66, z2.b) * bare);
  // (under the turf: a strip of earth and roots, in its shade)
  float brim = bare * smoothstep(-0.2, -0.02, turf) * step(vRkC.a, 0.3);
  col = mix(col, vec3(0.05, 0.045, 0.025) * (0.55 + 0.75 * grain), 0.65 * brim);
  rkSun *= 1.0 - 0.6 * brim * smoothstep(0.8, 0.4, rkN.y);
  if (lawn > 0.5) {
    // (the clumps of the meadow around it, as in ground.js)
    ${lite ? 'vec4 k1 = textureGrad(uClumps, vRkP.xz * 0.08, wx * 0.06, wy * 0.06), k2 = textureGrad(uClumps, vec2(vRkP.z, -vRkP.x) * 0.0077 + 0.31, vec2(wx.y, -wx.x) * 0.0058, vec2(wy.y, -wy.x) * 0.0058);' : `vec4 k1 = textureGrad(uGC, vec3(vRkP.xz * 0.08, ${at('SPROUT')}), wx * 0.08, wy * 0.08), k2 = textureGrad(uGC, vec3(vec2(vRkP.z, -vRkP.x) * 0.02 + 0.17, ${at('GRASS')}), vec2(wx.y, -wx.x) * 0.02, vec2(wy.y, -wy.x) * 0.02);
    k1 = vec4(0.502, 0.502, 0.5 * clamp(dot(k1.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${layerLight('SPROUT').toFixed(4)}, 0.4, 1.8), k1.a);
    k2 = vec4(0.502, 0.502, 0.5 * clamp(dot(k2.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${layerLight('GRASS').toFixed(4)}, 0.45, 1.7), k2.a);`}
    float flat1 = smoothstep(0.3, 0.75, O.y);
    col = vRkC.rgb * vRkC.rgb * vec3(1.02, 1.14, 0.83) * mix(0.8, 1.0, flat1) * mix(0.8, 1.2, smoothstep(0.94, 1.1, vRkC.g / max(vRkC.r, 0.01))) * (0.45 + 0.55 * grain) * (0.86 + 0.28 * z1.g);
    col *= dry1;
    col *= mix(vec3(0.86, 1.03, 0.86), vec3(1.14, 1.0, 0.9), smoothstep(0.3, 0.75, k1.a)) * mix(vec3(0.86, 0.98, 0.88), vec3(1.12, 1.03, 0.96), smoothstep(0.28, 0.75, k2.a));
    col *= max(0.3, mix(1.0, 2.0 * k1.b, 0.4 + 0.4 * flat1) * mix(1.0, 2.0 * k2.b, 0.4));
    rkN = normalize(rkN + vec3(k1.r * 2.0 - 1.004, 0.0, k1.g * 2.0 - 1.004) * 0.5);
    if (scree < 0.5) {
      // (no carpet cut out with scissors: the turf lies in cushions, hollow over the cracks
      // of the rock, dry on what stands out; toward its border it thins, and moss and
      // earth show between its tufts)
      float hump = clamp(0.5 + 1.5 * (k1.b - 0.5) + 0.6 * (pic.b - 0.5) + 1.1 * (z1.r - 0.5) + 0.5 * (g.a - 0.5), 0.0, 1.0), thin = 1.0 - smoothstep(0.02, 0.2, turf + 0.12 * (grain - 1.0) + 0.2 * (z1.b - 0.5));
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, lum * vec3(1.18, 1.0, 0.62), 0.45 * smoothstep(0.5, 0.7, z2.b + 0.3 * (hump - 0.5)));
      col *= mix(0.42, 1.28, hump);
      col = mix(col, mix(vec3(0.052, 0.044, 0.028), vec3(0.075, 0.08, 0.03), z1.a) * (0.35 + 0.8 * grain), 0.8 * thin);
    }
  }
  // (the turf has the tone of the grass of the season around it, the moss beside it half of that; in summer w = 0.
  // What the blades on it read of it, uCapture, has it too, but not while snow lies)
  bool tone1 = uRkDead.w > 0.0 && (uCapture < 0.5 || uRkWhite <= 0.0);
  if (tone1) col = mix(col, dot(col, vec3(0.2126, 0.7152, 0.0722)) * uRkDead.rgb, uRkDead.w * (lawn > 0.5 ? 1.0 : 0.5 * bare * mossy));
  // (snow lies: the turf says how much of the white stays between its tufts, where it is level enough: wetland.js lays it
  // with that of the ground)
  if (uRkWhite > 0.0 && uCapture < 0.5) {
    if (lawn > 0.5) rkTurf = smoothstep(0.0, 0.34, O.y + 0.6 * (z1.b - 0.5) + 0.5 * (z2.g - 0.5) + 0.2 * (0.5 - g.a) * near - 0.8);
  }
  if (loam > 0.5) col = g.rgb * vec3(1.32, 1.2, 1.02) * (0.8 + 0.4 * z1.g);
  // Snow: what the summer has left of it, on the flat tops, on the ledges and in
  // the hollows, on nothing steeper than 50 degrees; none on a pebble. All that is
  // read for it is read only where there is some.
  float snow = 0.0;
  vec2 tall = vec2(dFdx(vRkP.y), dFdy(vRkP.y));
  if (vRkC.a > 0.05 && vRkP.y > ${HIGH}.0 && (scree > 0.5 || vRkA.w < 0.05)) {
    // First where it lies, by the large forms alone: d, how deep, here and a hand
    // further toward the sun (0: its border; from 0.4 on it hides everything)
    float y3 = O.y, px = length(wx) + length(wy), d = 0.95 * (vRkC.a - 0.5) + 1.3 * (z2.g - 0.5) + 0.35 * (z1.b - 0.5) + 0.25 * (0.6 - dot(O, RK_SUN)), e = d, stick = g.a - 0.5, hung = 0.0, dent = 0.0;
    if (scree > 0.5) {
      d += 1.6 * (O.y - 0.78) + 0.9 * (z1.r - 0.5) - 1.5 * smoothstep(0.25, 0.8, vRkA.z);
      e = d;
      stick *= 1.2;
    } else {
      // (its picture, 20 cm of it at once)
      vec2 wide = vec2(max(0.2, px), 0.0), to = vec2(dot(RK_SUN, T), dot(RK_SUN, U)) * (0.22 + px) / uRkSize.xy;
      vec3 p1 = textureGrad(uRkPic, vRkUv, wide.xy / uRkSize.xy, wide.yx / uRkSize.xy).xyz, p2 = p1;
      if (far < 90.0) p2 = textureGrad(uRkPic, vRkUv + to, wide.xy / uRkSize.xy, wide.yx / uRkSize.xy).xyz;
      vec2 a1 = p1.xy * 2.0 - 1.00392, a2 = p2.xy * 2.0 - 1.00392;
      float y1 = T.y * a1.x + U.y * a1.y + O.y * sqrt(max(1.0 - dot(a1, a1), 0.04)), y2 = T.y * a2.x + U.y * a2.y + O.y * sqrt(max(1.0 - dot(a2, a2), 0.04));
      // (over the edge of the rock it is one with the snow of the slope; on its
      // face, only what the ledges hold)
      float edge = smoothstep(0.5, 0.95, vRkA.z), top = 1.1 * O.y - 1.8 - 6.0 * max(0.66 - 0.22 * edge - O.y, 0.0) + edge * (0.5 + 0.4 * smoothstep(0.6, 0.8, O.y));
      // (seen from below, a ledge hides most of what lies on it)
      vec3 V = (vec4(normalize(vViewPosition), 0.0) * viewMatrix).xyz;
      float held = -2.1 - 0.75 * (1.0 - smoothstep(0.05, 0.5, dot(V, T * a1.x + U * a1.y + O * sqrt(max(1.0 - dot(a1, a1), 0.04)))));
      y3 = y1;
      hung = 1.0 - edge;
      dent = min(2.0 * (0.55 - p1.b), 0.0);
      e = d + 1.35 * y2 + 1.2 * (0.6 - p2.b) + max(top, 1.3 * y2 + held - 6.0 * max(0.8 - y2, 0.0));
      d += 1.35 * y1 + 1.2 * (0.6 - p1.b) + max(top, 1.3 * y1 + held - 6.0 * max(0.8 - y1, 0.0));
      // (and thin lines of it stay in the cracks)
      stick = 0.6 * (mix(g.a, fine.a, 0.5 * close) - 0.5) * smoothstep(0.5, 0.95, abs(vRkT.z)) - 0.5 * smoothstep(0.42, 0.24, pic.b);
    }
    // (thinner and thinner toward the ends of the rock)
    float last = vRkO.w + 1.1 * (z2.g - 0.5) + 0.5 * (z1.b - 0.5);
    d = min(d, last);
    e = min(e, last);
    if (d > -0.8) {
      const float per = ${(1 / SNOW.size).toFixed(4)};
      // (its picture is laid from above; on a steep side, from there, or it would
      // run down in streaks)
      vec2 su = vRkP.xz, ux = wx, uy = wy, sn = RK_SUN.xz;
      if (max(abs(side.x), abs(side.z)) > 1.4 * abs(side.y)) {
        if (abs(side.x) > abs(side.z)) { su.x = vRkP.y; ux.x = tall.x; uy.x = tall.y; sn.x = RK_SUN.y; }
        else { su.y = vRkP.y; ux.y = tall.x; uy.y = tall.y; sn.y = RK_SUN.y; }
      }
      sn = normalize(sn);
      vec4 s = textureGrad(uGC, vec3(su * per, ${at('SNOW')}), ux * per, uy * per), z3 = textureGrad(uNz, (vRkP.xz + vRkP.y * vec2(0.8, 0.6)) * 0.9, (wx + tall.x * vec2(0.8, 0.6)) * 0.9, (wy + tall.y * vec2(0.8, 0.6)) * 0.9);
      float s2 = far < 30.0 ? textureGrad(uGC, vec3((su + sn * (0.03 + 0.0011 * far)) * per, ${at('SNOW')}), ux * per, uy * per).a : s.a, grit = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722)) / ${layerLight('SNOW').toFixed(4)} - 1.0;
      // Then its border, ragged: the grain of the rock sticks out of it, it
      // crumbles. In a narrow band: further in only the highest stones come out.
      float under = smoothstep(-0.07, 0.07, e - d), crumb = (1.25 - 0.25 * under) * (0.8 * (z3.r - 0.5) + 0.22 * (z3.a - 0.5) + 0.5 * grit - stick) * smoothstep(0.55 + 0.3 * scree, 0.05, d) * (0.65 + 0.35 * scree);
      float eaten = d + dent + (1.6 * (z3.r - 0.5) + 0.7 * (z3.a - 0.5) + 0.6 * grit - 1.2 * stick) * smoothstep(0.95, 0.1, d), crust = s.a;
      vec3 bare = col * (0.92 * rkSky);
      d += crumb;
      e += crumb;
      // (a hard cut, as wide as a pixel or two)
      float cut = clamp(3.5 * px, 0.03, 0.3), thick = smoothstep(0.0, 0.5, d + 0.4 * (z3.g - 0.5)), h1 = 1.0 - clamp(d / 0.6, 0.0, 1.0), h2 = 1.0 - clamp(e / 0.6, 0.0, 1.0);
      snow = smoothstep(-cut, cut, d);
      // its rim is round: bright toward the sun, a line of shade on the other side
      // (in the shade too: there it turns away from the sky, and is blue)
      float lip = 1.7 * (1.0 - smoothstep(50.0, 90.0, far)) * (h2 * h2 - h1 * h1), turned = clamp(-lip, 0.0, 1.0), deep = turned;
      // the rock is damp around it, dark and wet right under it, in the shade of the lip
      col *= (1.0 - (0.18 + 0.14 * under) * smoothstep(-0.8, -0.1, d)) * (1.0 - (0.04 + 0.6 * under) * smoothstep(-0.35, -0.04, d));
      rkSun *= clamp(1.0 + lip, 0.35, 1.0);
      rkSky *= 1.0 - 0.35 * under * smoothstep(-0.3, -0.03, d);
      // the crust of the ground's snow, dirty as there where it is the last of it;
      // its rim is grey ice, a few centimetres of it
      // (from further away its long waves, as on the ground)
      float big = smoothstep(9.0, 17.0, far) * (1.0 - smoothstep(60.0, 120.0, far)), wave = 0.0;
      if (big > 0.0) {
        const float per9 = ${(0.26 / SNOW.size).toFixed(4)};
        vec4 q9 = textureGrad(uGC, vec3(su * per9 + 0.21, ${at('SNOW')}), ux * per9, uy * per9);
        wave = 2.3 * big * (q9.a - textureGrad(uGC, vec3((su + sn * (0.09 + 0.002 * far)) * per9 + 0.21, ${at('SNOW')}), ux * per9, uy * per9).a);
        s.rgb *= mix(vec3(1.0), q9.rgb / ${f3(SNOW.mean)}, 0.65 * big) * (1.0 + 0.23 * big * (q9.a - 0.5));
      }
      // the large folds of the ground's snow run on over the edge of the rock (the
      // small ones are for a field: 3.2 m a pixel leaves them out)
      vec4 folds = vec4(0.0, 0.0, 0.0, 1.0);
      ${SNOW_FOLDS && `if (scree < 0.5 && O.y > 0.52) {
        folds = snowFolds(vRkP.xz, max(3.2, min(max(length(wx), length(wy)), 0.2 + 0.03 * far)), 0.5);
        folds = mix(vec4(0.0, 0.0, 0.0, 1.0), folds, smoothstep(0.52, 0.78, O.y) * smoothstep(0.7, 1.0, vRkC.a) * thick * vec4(1.0, 1.0, 1.0, smoothstep(5.0, 16.0, far)));
      }`}
      // (round at its border: it bends outward there; blue where it turns away
      // from the sun)
      float rim = 1.0 - clamp(d / 0.9, 0.0, 1.0);
      rim *= rim;
      // (smooth there, and where the snow is calm)
      float rough = smoothstep(0.22, 0.85, folds.w) * (1.0 - rim);
      s = mix(s, vec4(${f3(SNOW.mean)}, 0.5), 1.0 - (0.2 + 0.8 * folds.w) * (1.0 - 0.8 * rim));
      wave *= rough;
      vec3 bent = O + vec3(O.x, -0.35, O.z) * (0.9 * rim) - vec3(folds.x, 0.0, folds.y);
      turned = max(turned, 1.0 - smoothstep(0.25, 0.85, dot(normalize(bent + vec3(0.0, 0.6 - 0.6 * rim, 0.0)), RK_SUN)));
      vec3 white = s.rgb * (${SNOW_TONE} / ${f3(SNOW.mean)}) * mix(vec3(1.0), ${SNOW_DIRT}, clamp(0.65 - 0.6 * smoothstep(0.6, 1.0, vRkC.a) + 0.9 * (z2.b - 0.5), 0.0, 1.0));
      white = mix(vec3(0.46, 0.49, 0.51) * clamp(0.5 + 0.5 * grain, 0.6, 1.05), white, 0.45 + 0.55 * thick);
      deep = max(0.7 * deep, folds.z);
      col = mix(col, white * mix(vec3(1.0), ${SNOW_BLUE}, turned) * mix(vec3(1.0), ${SNOW_SHADE}, deep), snow);
      rkSun = mix(rkSun, clamp(1.0 + lip + 2.3 * (1.0 - smoothstep(13.0, 30.0, far)) * rough * (s.a - s2) + wave, 0.5, 1.5) * (1.0 - 0.6 * folds.z), snow);
      rkSky = mix(rkSky, 0.69 * mix(1.0, max(0.88, 0.62 + 0.62 * s.a), near) * (1.0 + clamp(0.8 * lip, -0.5, 0.16)) * mix(1.0, 0.56 + 0.56 * smoothstep(-0.1, 1.2, d + 0.5 * (y3 - 0.6)), 1.0 - smoothstep(0.7, 1.0, vRkA.z)), snow); // (light goes through it)
      rkN = normalize(mix(rkN, normalize(bent + vec3(-0.8 * folds.x, (0.8 - 0.9 * clamp(-lip, 0.0, 1.0)) * (1.0 - rim), -0.8 * folds.y)), snow * (0.55 + 0.35 * thick)));
      rkSnow = snow;
      // (in the shade all of it would be one flat blue: its grain, its lower lip,
      // the stone between its crumbs)
      if (hung > 0.0) {
        rkHung = vec3((0.5 + 0.95 * crust) * (0.72 + 0.56 * z3.a) * (1.0 + clamp(1.1 * lip, -0.55, 0.3)));
        rkHung = mix(bare * vec3(1.06, 1.0, 0.9) / max(col * rkSky * ${SNOW_BLUE}, vec3(1e-3)), rkHung, smoothstep(-cut, cut, eaten - 0.04));
        rkHung = mix(vec3(1.0), clamp(rkHung, 0.0, 1.6), hung * snow);
      }
    }
  }
  rkSun *= vRkA.x;
  rkSky *= clamp(1.0 + uRkFine.z * bare * (1.0 - snow) * (rkN.y - O.y), 0.45, 1.6);
  // (in a cut the light goes from one side to the other: the shade is warm)
  rkSky *= vRkA.y * 1.45;
  diffuseColor.rgb = col;
  if (uCapture > 0.5) {
    // (a blade here and there on the bare rock: it is no asphalt, the grass comes up to it)
    float gb = step(snow, 0.05) * max(lawn * smoothstep(0.45, 0.8, vRkA.w > 0.05 && vRkA.w < 0.15 ? 0.0 : O.y), 0.034 + 0.12 * mossy * O.y + 0.6 * scree * smoothstep(0.38, 0.85, vRkA.z * 0.8 + (z2.b - 0.5) * 1.3 + (z1.r - 0.5) * 0.9));
    vec3 under1 = vRkC.rgb * vRkC.rgb * dry1;
    if (tone1) under1 = mix(under1, dot(under1, vec3(0.2126, 0.7152, 0.0722)) * uRkDead.rgb, uRkDead.w);
    gl_FragColor = vec4(mix(col, under1, step(0.03, gb)), floor(gb * 31.0 + 0.5) + mix(0.75, 0.45, scree) * 0.98);
    return;
  }
}
`;

const MADE = new Map();
lastingMaterials(() => MADE.values());
export function rockMaterial(kind) {
  const lite = groundLite(), key = kind + (photoLevel().ground < 1024 ? 's' : '') + (lite ? 'L' : '');
  if (MADE.has(key)) return MADE.get(key);
  const K = KINDS[kind] || KINDS.lime, S = strips()[kind];
  const m = new THREE.MeshLambertMaterial();
  m.name = 'rock';
  m.shadowSide = THREE.DoubleSide;
  const own = { uRkPic: { value: picture(kind) }, uRkCold: { value: new THREE.Vector3(...tint(S.cold, K)) }, uRkWarm: { value: new THREE.Vector3(...tint(S.warm, K)) }, uRkSize: { value: new THREE.Vector3(S.L, S.H, S.top) }, uRkGrain: { value: new THREE.Vector4(1 / K.grain[0], 1 / K.grain[1], K.grain[2], K.grain[3]) }, uRkBeds: { value: K.beds || 0 }, uRkFine: { value: new THREE.Vector3(...(K.fine || [1, 1]).map((v) => 1 / v), K.dim || 0) } };
  m.onBeforeCompile = (sh) => {
    const g = groundUniforms(), moved = g.uGL; // (when only the layers that a route needs are kept)
    Object.assign(sh.uniforms, own, { uGC: g.uGC, uNz: g.uNz, uClumps: g.uClumps, uCapture: g.uCapture, uRkWhite: ROCK_WHITE, uRkDead: SEASON_GRASS }, moved && { uGL: moved });
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    sh.fragmentShader = FRAG_HEAD + (moved ? `uniform float uGL[${moved.value.length}];\n` : '') + sh.fragmentShader
      .replace('#include <color_fragment>', FRAG_BODY((n) => (moved ? `uGL[${layerOf(n)}]` : layerOf(n) + '.0'), lite))
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(rkN, 0.0)).xyz), nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (rkTurf >= 0.0) gl_FragColor.a = 0.906 + 0.008 * rkTurf; // (see wetland.js)' +
        // (in the rain it says what it is, as a steep face of the ground does, see steepTell in terrain.js: each of its facets mirrored the sky as a wet roof)
        `\nif (abs(fract(uFine.w) - 0.05) < 0.04) gl_FragColor.a = fineTell(${1 + layerOf('CLIFF')}, ${SKY_LOST}, gl_FragColor.a);`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= mix(rkHung, vec3(1.0), smoothstep(0.0, 0.06, reflectedLight.directDiffuse.g / max(diffuseColor.g, 1e-3)));\nreflectedLight.directDiffuse *= rkSun;\nreflectedLight.indirectDiffuse *= rkSky * mix(vec3(1.06, 1.0, 0.9), ' + SNOW_BLUE + ', rkSnow);');
  };
  m.customProgramCacheKey = () => 'rock21' + (lite ? 'L' : '');
  MADE.set(key, withCloudShadow(m, 'rk'));
  return MADE.get(key);
}

// How far all its forms are drawn (m), how far its large ones, and how far the
// rock itself (further, the ground behind it looks the same); fine: as the
// ground, 4 parts, 5 or 8.
export const rockSight = (fine) => (fine > 5 ? { reach: 72, mid: 260, sight: 620 } : fine > 4 ? { reach: 34, mid: 150, sight: 480 } : { reach: 24, mid: 105, sight: 380 });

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
