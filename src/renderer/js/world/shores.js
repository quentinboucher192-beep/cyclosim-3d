// The banks of the lakes and of the wide rivers, described once for the ground
// (its height, its stones, its bare earth) and for the water (its depth): the
// water ends where the ground comes out of it, in small bays, on a strip of
// stones, a beach of pebbles or a bank of earth. (The narrow streams have
// beds of their own, see torrents.js.)
import { Noise2D } from './noise.js';
import { ROAD_HALF } from './terrain.js';
import { bankTop } from './sideroads.js';
import { waterBox, crossings, insideOf, riverWidth, riverShape, riverY, lakeLevel, NARROW } from './waterways.js';
import { roadsNear, roadGap, split, wander, SHELF } from './torrents.js';
import { bridgesOf, roadBeside, sideGap, deckAt } from './bridges.js';

const CELL = 32; // where to look for the sides of the outlines (m)
export const SHORE_R = 22; // farther from the edge than that, it no longer matters (m)

const nz = new Noise2D(2718);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------- the edge ---
// The sides of all the outlines, found by cells of 32 m.
export class Shores {
  constructor(waters) {
    this.list = waters.filter((w) => w.kind === 'l' || riverWidth(w) >= NARROW);
    this.lakes = this.list.some((w) => w.kind === 'l');
    this.all = waters;
    this.cells = new Map();
    this.sides = []; // ax, az, bx, bz, the water it belongs to
    this.known = []; // 0: not looked at, 1: a shore, 2: between two pieces of the same water
    this.list.forEach((w, n) => {
      const p = w.pts, m = p.length;
      let turn = 0;
      for (let i = 0, j = m - 2; i < m; j = i, i += 2) {
        turn += p[j] * p[i + 1] - p[i] * p[j + 1];
        this._side(p[j], p[j + 1], p[i], p[i + 1], n);
      }
      w.turn = Math.sign(turn) || 1;
    });
    this.stamp = new Int32Array(this.known.length);
    this.turn = 0;
  }

  _side(ax, az, bx, bz, n) {
    const k = this.known.length;
    this.sides.push(ax, az, bx, bz, n);
    this.known.push(0);
    for (let i = Math.floor(Math.min(ax, bx) / CELL); i <= Math.floor(Math.max(ax, bx) / CELL); i++) {
      for (let j = Math.floor(Math.min(az, bz) / CELL); j <= Math.floor(Math.max(az, bz) / CELL); j++) {
        const c = i * 1048576 + j, l = this.cells.get(c);
        if (l) l.push(k);
        else this.cells.set(c, [k]);
      }
    }
  }

  // A side between two pieces of the same water is no shore.
  isShore(k) {
    if (!this.known[k]) {
      const S = this.sides, o = k * 5;
      this.known[k] = this.open(this.list[S[o + 4]], S[o], S[o + 1], S[o + 2], S[o + 3]) ? 1 : 2;
    }
    return this.known[k] === 1;
  }

  // Is there land beyond this side of w?
  open(w, ax, az, bx, bz) {
    const l = Math.hypot(bx - ax, bz - az) || 1, x = (ax + bx) / 2 + ((bz - az) / l) * w.turn * 0.4, z = (az + bz) / 2 - ((bx - ax) / l) * w.turn * 0.4;
    for (const q of this.all) {
      if (q === w) continue;
      const b = waterBox(q);
      if (x > b[0] && x < b[2] && z > b[1] && z < b[3] && insideOf(q.pts, x, z)) return false;
    }
    return true;
  }

  // The sides within R of a rectangle.
  near(x0, z0, x1, z1, R) {
    const out = [], t = ++this.turn;
    for (let i = Math.floor((x0 - R) / CELL); i <= Math.floor((x1 + R) / CELL); i++) {
      for (let j = Math.floor((z0 - R) / CELL); j <= Math.floor((z1 + R) / CELL); j++) {
        for (const k of this.cells.get(i * 1048576 + j) || []) {
          if (this.stamp[k] === t) continue;
          this.stamp[k] = t;
          out.push(k);
        }
      }
    }
    return out;
  }

  // Over nx x nz points every c metres from (x0, z0): how far the edge of the
  // water is (D: metres, positive on the water, never more than R) and which
  // water it is (W: its number + 1, 0: none that near). False: no water.
  // (a job, see slices.js)
  *raster(x0, z0, nx, nz2, c, R, D, W) {
    const x1 = x0 + (nx - 1) * c, z1 = z0 + (nz2 - 1) * c, xs = [], n = nx * nz2, big = n > 4000;
    D.fill(R * R);
    W.fill(0);
    let any = false;
    for (let q = 0; q < this.list.length; q++) {
      const w = this.list[q], b = waterBox(w);
      if (b[2] < x0 - R || b[0] > x1 + R || b[3] < z0 - R || b[1] > z1 + R) continue;
      any = true;
      if (big) yield;
      for (let r = Math.max(0, Math.ceil((b[1] - z0) / c)); r <= Math.min(nz2 - 1, Math.floor((b[3] - z0) / c)); r++) {
        crossings(w.pts, z0 + r * c, xs);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xs[k] - x0) / c)), c1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / c));
          for (let a = c0; a <= c1; a++) W[r * nx + a] = -1 - q; // (negative: on the water)
        }
      }
    }
    if (!any) return false;
    const S = this.sides;
    let work = 0;
    for (const k of this.near(x0, z0, x1, z1, R)) {
      if (!this.isShore(k)) continue;
      const o = k * 5, ax = S[o] - x0, az = S[o + 1] - z0, bx = S[o + 2] - x0, bz = S[o + 3] - z0, w = S[o + 4] + 1;
      const a0 = Math.max(0, Math.ceil((Math.min(ax, bx) - R) / c)), a1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + R) / c));
      const r0 = Math.max(0, Math.ceil((Math.min(az, bz) - R) / c)), r1 = Math.min(nz2 - 1, Math.floor((Math.max(az, bz) + R) / c));
      if (a0 > a1 || r0 > r1) continue;
      const dx = bx - ax, dz = bz - az, ll = 1 / Math.max(1e-9, dx * dx + dz * dz);
      for (let r = r0; r <= r1; r++) {
        const pz = r * c - az;
        for (let a = a0, i = r * nx + a0; a <= a1; a++, i++) {
          const px = a * c - ax;
          let t = (px * dx + pz * dz) * ll;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - t * dx, ez = pz - t * dz, d = ex * ex + ez * ez;
          if (d < D[i]) {
            D[i] = d;
            if (W[i] >= 0) W[i] = w;
          }
        }
      }
      if (big && (work += (a1 - a0 + 1) * (r1 - r0 + 1)) > 60000) {
        work = 0;
        yield;
      }
    }
    for (let i = 0; i < n; i++) {
      if (big && i % 30000 === 29999) yield;
      const wet = W[i] < 0, d = Math.sqrt(D[i]);
      if (wet) W[i] = -W[i];
      // (small bays and points: no edge is a straight line)
      D[i] = d < 8 ? (wet ? d : -d) + bays(x0 + (i % nx) * c, z0 + ((i / nx) | 0) * c) * (1 - smooth(5, 8, d)) : wet ? d : -d;
    }
    return true;
  }
}

const bays = (x, z) => 0.85 * nz.noise(x / 9.1, z / 9.1) + 0.5 * nz.noise(x / 3.7 + 7, z / 3.7);

const made = new WeakMap();
export function shoresOf(geo) {
  if (!geo || !geo.water || !geo.water.length) return null;
  let s = made.get(geo);
  if (!s) made.set(geo, (s = new Shores(geo.water)));
  return s.list.length ? s : null;
}

// ---------------------------------------------------------- the profile ---
// How deep the water w is d metres from its edge (d < 0: how high the ground
// stands over it, less than nothing).
export function depthAt(d, w, x, z) {
  if (d <= 0) return 0.12 * Math.max(d, -8);
  if (w.kind === 'l') {
    // (a shelf of stones, then of pale silt, narrow here, wide there; at its
    // end the bed plunges)
    const s = 1 + 0.55 * nz.noise(x / 41 + 5, z / 41), wide = 24 + 19 * clamp(1.4 * nz.noise(x / 130 - 9, z / 130 + 2), -1, 1);
    return Math.min(8, s * (0.1 * d + 0.0012 * d * d) + 0.32 * Math.max(0, d - wide));
  }
  // (a river: knee deep over the shoals, deeper in the pools between them; a
  // wide one, in the plain, is deep)
  const a = nz.noise(x / 23 - 3, z / 23), b = nz.noise(x / 7.9, z / 7.9 + 11), W = riverWidth(w), deep = Math.max(0.12, Math.min(3, W * 0.034) * (1 + (0.85 * a + 0.3 * b) * (1 - 0.7 * smooth(30, 80, W))));
  return Math.min(deep, Math.max(0.3, 0.95 + 0.6 * a + 0.3 * b) * (0.12 * d + 0.012 * d * d));
}

// How much of the shore is sand rather than pebbles: a beach here and there on
// a lake, or on a wide river of the plain.
export function sandAt(w, x, z) {
  if (w.kind !== 'l' && riverWidth(w) < 26) return 0;
  return smooth(0.08, 0.3, nz.noise(x / 87 - 11, z / 87 + 3) + 0.25 * nz.noise(x / 19, z / 19 + 40));
}

// (more here, less there)
const beach = (x, z) => nz.noise(x / 53 + 3.1, z / 53 - 8.7) + 0.35 * nz.noise(x / 17 - 5.3, z / 17);

// The ground d metres from the edge, where it is naturally G high and the
// water y. out: its height, how much it is a bed of stones (from 0.76 on they
// are wet), how much a raw bank of earth (0..1; less than nothing: how much of
// the stones is sand).
export function bankAt(out, d, G, y, x, z, w) {
  const rough = 0.05 * nz.noise(x * 0.8, z * 0.8) + 0.03 * nz.noise(x * 2.3, z * 2.3);
  if (d > 0) {
    out[0] = Math.min(G, y - depthAt(d, w, x, z) - 0.07 + 0.05 * smooth(0.5, 3, d) + rough * smooth(0.3, 2, d));
    out[1] = 1;
    out[2] = -sandAt(w, x, z);
    return;
  }
  const e = -d, n = beach(x, z);
  // (here a beach, there a bank that drops into the water)
  const sand = sandAt(w, x, z), wide = Math.max(sand, smooth(-0.12, 0.5, n)), bar = w.kind === 'l' ? 0.3 + (2.7 + 2 * sand) * wide : 0.45 + 4.6 * wide;
  // (a little under the water at its edge: the water thins out before the ground
  // cuts it)
  const line = y - 0.03 + 0.1 * Math.min(e, bar) + (1.15 - 0.6 * wide) * Math.max(0, e - bar);
  const stones = 1 - smooth(bar * 0.75, bar + 0.55, e);
  if (G > line) {
    const cut = smooth(0, 0.3, G - line);
    out[0] = Math.min(G, line + rough * smooth(0.1, 1, e) * cut);
    out[1] = stones * Math.max(cut, 1 - smooth(0.5, 1.2, e));
    out[2] = cut * (1 - stones) ** 3 * smooth(-0.35, 0.25, nz.noise(x / 6.1 + 31, z / 6.1) + 0.25) * (1 - smooth(4.5, 8, e));
  } else {
    // (the ground falls away on this side: a rim of stones holds the water)
    // (as steep as it takes to be down where the bank ends: no wall there)
    out[0] = Math.max(G, y + 0.02 + 0.1 * Math.min(e, 1.6) - Math.max(0, e - 2.2) * Math.max(0.5, (y + 0.2 - G) / (SHORE_R - 4)));
    out[1] = 1 - smooth(0.5, 1.6 + 1.2 * wide, e);
    out[2] = 0;
  }
  // (wet along the water, then dry)
  out[1] *= 0.72 + 0.28 * (1 - smooth(0.12, 0.75, e + rough * 3));
  out[2] = out[2] * (1 - sand) - sand * out[1];
}

// ----------------------------------------------------------- the ground ---
// The buildings that stand at the water's edge inside a rectangle, and how far
// the nearest one is (0 inside).
function housesNear(geo, S, x0, z0, x1, z1) {
  const out = [], M = 4;
  if (!geo.buildingsIn) return out;
  for (let i = Math.floor((x0 - 40) / 250); i <= Math.floor((x1 + 40) / 250); i++) {
    for (let j = Math.floor((z0 - 40) / 250); j <= Math.floor((z1 + 40) / 250); j++) {
      for (const b of geo.buildingsIn(i, j) || []) {
        const c = waterBox(b);
        if (c[0] > x1 + M || c[2] < x0 - M || c[1] > z1 + M || c[3] < z0 - M) continue;
        if (S.near(c[0], c[1], c[2], c[3], 12).length) out.push(b);
      }
    }
  }
  return out;
}

function houseGap(houses, x, z) {
  let d = 9;
  for (const q of houses) {
    const b = waterBox(q), p = q.pts;
    if (x < b[0] - 3 || x > b[2] + 3 || z < b[1] - 3 || z > b[3] + 3) continue;
    if (insideOf(p, x, z)) return 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = clamp(((x - p[j]) * dx + (z - p[j + 1]) * dz) / Math.max(1e-9, dx * dx + dz * dz), 0, 1);
      d = Math.min(d, Math.hypot(x - p[j] - t * dx, z - p[j + 1] - t * dz));
    }
  }
  return d;
}

// Where the ground of the route ends beside the water, g metres lower: it keeps
// its height up to out[0] metres from its edge, then falls, and meets the water
// at out[1]. Sooner beside a bridge, to leave the water its way: calm() is 0
// there, and 1 a little further.
export function calm(bridges, x, z) {
  let k = 1;
  for (const { box } of bridges) k = Math.min(k, smooth(3, 14, Math.hypot(Math.max(box[0] - x, x - box[2], 0), Math.max(box[1] - z, z - box[3], 0))));
  return k;
}
export const mainBridges = (field, x0, z0, x1, z1, M = 34) => bridgesOf(field).filter((q) => q.main && q.box[2] > x0 - M && q.box[0] < x1 + M && q.box[3] > z0 - M && q.box[1] < z1 + M);
function footOf(out, bridges, x, z, g) {
  const k = calm(bridges, x, z);
  out[0] = 1.8 + k * (SHELF - 1.8 + wander(x, z));
  out[1] = out[0] + clamp(1.3 + 0.1 * g, 1.4, 2);
  return out;
}

// How deep the water may be there, inside a rectangle: its edge is on that
// slope, not where the map draws it.
export function routeFoot(field, x0, z0, x1, z1) {
  const bridges = mainBridges(field, x0, z0, x1, z1), foot = [0, 0];
  return (x, z, w) => {
    const r = bridges.length ? roadBeside(field, x, z, 16) : field.roadQuery(x, z, 16), y = r && (w.kind === 'l' ? lakeLevel(field, w) : w.flow ? riverY(w, x, z) : null);
    return !r || y == null ? 99 : 0.25 * (r.d - ROAD_HALF - footOf(foot, bridges, x, z, r.y - 0.3 - y)[1]);
  };
}

// The banks inside a rectangle: at(out, d, n, G, x, z) gives the ground (see
// bankAt) d metres from the edge of the water number n, where it is G high;
// false: nothing changes; out[4]: how far the edge of the water is, the
// ground of the route counted. free(x, z): its height without the embankment of
// the route, beside a bridge (null: none there).
function banks(field, x0, z0, x1, z1) {
  const S = shoresOf(field.geo), roads = roadsNear(field.geo.roads || [], x0, z0, x1, z1), M = 34;
  const near = bridgesOf(field).filter((q) => q.box[2] > x0 - M && q.box[0] < x1 + M && q.box[3] > z0 - M && q.box[1] < z1 + M), bridges = near.filter((q) => q.main);
  const route = field.routeDistance((x0 + x1) / 2, (z0 + z1) / 2) < 60 + (x1 - x0), houses = housesNear(field.geo, S, x0, z0, x1, z1);
  const free = (x, z) => {
    if (!bridges.some((q) => x > q.box[0] - M && x < q.box[2] + M && z > q.box[1] - M && z < q.box[3] + M)) return null;
    const a = field.roadQuery(x, z, M), b = a && roadBeside(field, x, z, M);
    if (!a || (b && b.d < a.d + 0.05)) return null;
    const h = field.height(x, z, null, true);
    if (!b) return h;
    const ry = b.y - 0.3 + 0.2 * smooth(ROAD_HALF + 0.6, ROAD_HALF + 3.5, b.d);
    return Math.min(bankTop(b), ry + (h - ry) * smooth(ROAD_HALF + 0.9, ROAD_HALF + 26, b.d));
  };
  const foot = [0, 0];
  const at = (out, d, n, G, x, z) => {
    const w = S.list[n - 1], lake = w.kind === 'l', y = lake ? lakeLevel(field, w) : w.flow ? riverY(w, x, z) : null;
    if (y == null) return false;
    // (an island, well inside a lake, stays)
    if (lake && d > 14 && G > y + 1.5 && field.geo.elevation(x, z) > w.raw + 1.5) return false;
    bankAt(out, d, G, y, x, z, w);
    out[3] = y;
    // a building keeps the ground it stands on, down to a wall in the water
    if (houses.length) {
      const k = smooth(0.4, 2.2, houseGap(houses, x, z));
      out[0] = G + (out[0] - G) * k;
      out[1] *= k;
      out[2] *= k;
    }
    // the roads keep their ground, up to the end of their bridge if they have one
    let gap = roads.length ? roadGap(roads, x, z) : 99;
    if (gap < 3.4 && d > 1.2 && near.some((q) => sideGap(q, x, z) < q.half + 4)) gap = 99;
    if (gap < 3.4) {
      const k = smooth(0.6, 3.4, gap);
      out[0] = G + (out[0] - G) * k;
      out[1] *= k;
      out[2] *= k;
    }
    // that of the route bears its verge, then falls into the water
    out[4] = d;
    if (route) {
      const r = bridges.length ? roadBeside(field, x, z, 14) : field.roadQuery(x, z, 14), e = r ? r.d - ROAD_HALF : 99;
      if (e < 10.4) {
        const top = Math.max(G, y + 0.15), [e0, e1] = footOf(foot, bridges, x, z, r.y - 0.3 - y);
        out[4] = Math.min(d, e - e1);
        const face = e < e1 ? y + (top - y) * Math.min(1, (e1 - e) / (e1 - e0)) : y - 0.08 - 0.35 * (e - e1), more = face - out[0];
        if (more > 0) {
          // (stones where it meets the water, its own ground above)
          const k = smooth(0, 0.3, more), b = (1 - smooth(0.1, 0.6, face - y)) * smooth(2, 3.8, e) * (face > y + 0.12 ? 0.72 : 1);
          out[0] = face;
          out[1] += (b - out[1]) * k;
          out[2] += (-sandAt(w, x, z) * b - out[2]) * k;
        }
      }
    }
    // (no beach high above the water, on the ground of a road or a house)
    if (out[0] > y + 0.6) {
      const k = 1 - smooth(0.6, 1.4, out[0] - y);
      if (out[1] > 0.3 || out[2] < 0) out[2] *= k;
      out[1] *= k;
    }
    // (nothing comes through the deck of a bridge)
    for (const q of near) {
      const h = q.main ? null : deckAt(q, x, z);
      if (h != null && out[0] > h) out[0] = h;
    }
    return true;
  };
  return { at, free };
}

// The ground of a tile dug under the water, with its banks: hs, heights on
// W x W points every sp metres from (gx, gz). What it was before, how far the
// water is and which one: kept with them for fineBanks(). (a job)
export function* digBanks(field, hs, gx, gz, W, sp) {
  const S = shoresOf(field.geo);
  if (!S) return;
  const ex = gx + sp * (W - 1), ez = gz + sp * (W - 1), R = SHORE_R;
  for (const w of S.list) {
    const b = waterBox(w);
    if (w.kind !== 'l' && b[2] > gx - R && b[0] < ex + R && b[3] > gz - R && b[1] < ez + R) yield* riverShape(field, w);
  }
  const D = new Float32Array(W * W), who = new Int16Array(W * W);
  if (!(yield* S.raster(gx, gz, W, W, sp, R, D, who))) return;
  const { at, free } = banks(field, gx, gz, ex, ez), raw = new Float32Array(W * W), under = new Uint8Array(W * W), low = new Float32Array(W * W), out = [0, 0, 0, 0];
  for (let b = 0, i = 0; b < W; b++) {
    if (b % 6 === 0) yield;
    for (let a = 0; a < W; a++, i++) {
      const x = gx + a * sp, z = gz + b * sp, h = free(x, z), was = hs[i];
      if (h != null) hs[i] = h;
      raw[i] = hs[i];
      if (who[i] && at(out, D[i], who[i], hs[i], x, z)) {
        hs[i] = out[0];
        under[i] = D[i] > 0 && out[4] < Math.min(3.5, D[i]) ? 2 : D[i] > 1.2 && out[0] < out[3] - 0.05 ? 1 : 0; // (2: at the foot of the route)
      }
      low[i] = hs[i] - was;
    }
  }
  // (what grows there goes down with the ground: see the lift of a tile in
  // terrain.js; more: the hummocks, or nothing)
  const lift = (more) => (x, z) => {
    const u = clamp((x - gx) / sp, 0, W - 1.001), v = clamp((z - gz) / sp, 0, W - 1.001), a = Math.floor(u), i = Math.floor(v) * W + a;
    return split(low[i], low[i + 1], low[i + W], low[i + W + 1], u - a, v - Math.floor(v)) + (more ? more(x, z) : 0);
  };
  Object.assign(hs, { raw, edge: D, who, under, lift });
}

// The squares of the ground along the water cut finer (see Torrents.refine),
// added to those of the streams (beds, or null); those well under the water,
// which hides them (its bed is painted on it, see water.js), are left out: no
// ground is drawn there, and no grass grows. (a job)
export function* fineBanks(field, x0, z0, N, sp, hs, W, beds) {
  const { raw, edge, who, under } = hs;
  if (!raw) return beds;
  const S = shoresOf(field.geo), skip = beds ? beds.skip : new Uint8Array(N * N), squares = beds ? beds.squares : [], stream = beds ? beds.skip.slice() : null;
  // into how many a square is cut (0: it is not): the same answer from the
  // tile next to this one
  // (near the route its exact distance: the quick one is that of a grid of 60 m
  // or more, and says 35 m for 15 on a long route)
  const away = (x, z) => {
    const r = field.routeDistance(x, z), q = r < 45 + 1.6 * field.cs ? field.roadQuery(x, z, 45) : null;
    return q ? q.d : Math.max(r, 45);
  };
  const known = new Int8Array((N + 2) * (N + 2)).fill(-1);
  const cutOf = (a, b) => {
    const o = (b + 1) * W + a + 1;
    if (!who[o] && !who[o + 1] && !who[o + W] && !who[o + W + 1]) return 0;
    const m = (edge[o] + edge[o + 1] + edge[o + W] + edge[o + W + 1]) / 4;
    if (m < -9 || (m > 4.6 && under[o] !== 2 && under[o + 1] !== 2 && under[o + W] !== 2 && under[o + W + 1] !== 2)) return 0;
    const r = away(x0 + (a + 0.5) * sp, z0 + (b + 0.5) * sp);
    return r < 42 ? 4 : r < 240 ? 2 : 0;
  };
  const cut = (a, b) => {
    const i = (b + 1) * (N + 2) + a + 1;
    return known[i] < 0 ? (known[i] = cutOf(a, b)) : known[i];
  };
  const sunk = (a, b) => {
    const o = (b + 1) * W + a + 1;
    return under[o] === 1 && under[o + 1] === 1 && under[o + W] === 1 && under[o + W + 1] === 1 && edge[o] + edge[o + 1] + edge[o + W] + edge[o + W + 1] > 18.4;
  };
  let tools = null, left = 0;
  const out = [0, 0, 0], D = new Float32Array(49), who1 = new Int16Array(49), deep = new Uint8Array(49), E = new Float32Array(49), Y = new Float32Array(49);
  for (let b = 0; b < N; b++) {
    for (let a = 0; a < N; a++) {
      if (skip[b * N + a]) continue;
      if (sunk(a, b)) {
        skip[b * N + a] = 1;
        left++;
        continue;
      }
      const F = cut(a, b);
      if (!F) continue;
      const M = F + 3, d = sp / F, qx = a * sp, qz = b * sp, o = (b + 1) * W + a + 1;
      if (!S.raster(x0 + qx - d, z0 + qz - d, M, M, d, edge[o] > 12 ? SHORE_R : 14, D, who1).next().value) continue;
      tools ??= banks(field, x0, z0, x0 + N * sp, z0 + N * sp);
      const H = new Float32Array(M * M), B = new Float32Array(M * M), C = new Float32Array(M * M);
      let level = Infinity; // of the water
      for (let v = 0, k = 0; v < M; v++) {
        for (let u = 0; u < M; u++, k++) {
          const lx = qx + (u - 1) * d, lz = qz + (v - 1) * d, p = clamp(Math.floor(lx / sp), -1, N), q = clamp(Math.floor(lz / sp), -1, N), i = (q + 1) * W + p + 1;
          const G = split(raw[i], raw[i + 1], raw[i + W], raw[i + W + 1], lx / sp - p, lz / sp - q);
          H[k] = G;
          deep[k] = E[k] = 0;
          if (who1[k] && tools.at(out, D[k], who1[k], G, x0 + lx, z0 + lz)) {
            H[k] = out[0];
            // (the water hides what is there: it is opaque, and one does not
            // see that far under it through its thin edge)
            E[k] = out[4];
            Y[k] = out[3];
            deep[k] = E[k] > 3 && out[0] < out[3] - 0.25 && depthAt(D[k], S.list[who1[k] - 1], x0 + lx, z0 + lz) > 0.3 ? 1 : 0;
            B[k] = out[1];
            C[k] = out[2];
            level = out[3];
          }
        }
      }
      // its corners and, beside a square cut in bigger pieces, its edges: no crack
      const c = [M + 1, M + F + 1, (F + 1) * M + 1, (F + 1) * M + F + 1], h = [hs[o], hs[o + 1], hs[o + W], hs[o + W + 1]];
      c.forEach((k, q) => (H[k] = h[q]));
      // (the edge of the water is where it should be, not at the corners of the
      // pieces: a point under it, beside one above it, goes down as steeply as
      // that one goes up. Not beside a square cut in other pieces: no crack)
      const same = (i, j) => cut(a + i, b + j) === F && !(stream && stream[(b + j) * N + a + i] && a + i >= 0 && b + j >= 0 && a + i < N && b + j < N);
      const sides = [same(-1, 0), same(1, 0), same(0, -1), same(0, 1)];
      for (let v = 1; v <= F + 1; v++) for (let u = 1; u <= F + 1; u++) {
        const k = v * M + u, i = u === 1 ? -1 : u > F ? 1 : 0, j = v === 1 ? -1 : v > F ? 1 : 0;
        if (!(E[k] > 0) || H[k] > Y[k] || (i && !sides[i < 0 ? 0 : 1]) || (j && !sides[j < 0 ? 2 : 3]) || (i && j && !same(i, j))) continue;
        let s = 0;
        for (const q of [k - 1, k + 1, k - M, k + M, k + 1 - M, k - 1 + M]) if (E[q] < 0 && H[q] > Y[k]) s = Math.max(s, (H[q] - Y[k]) / Math.max(0.12, -E[q]));
        if (s > 0) H[k] = Math.min(H[k], Y[k] - Math.min(3, s * E[k]));
      }
      // (too steep for grass or earth: rock comes through)
      for (let v = 1, k = M + 1; v < M - 1; v++, k += 2) for (let u = 1; u < M - 1; u++, k++) {
        const s = Math.hypot(H[k + 1] - H[k - 1], H[k + M] - H[k - M]) / (2 * d);
        // (not at its top edge: the ground beside it keeps its grass)
        if (s > 0.8 && H[k] > level - 0.4) {
          const steep = smooth(0.8, 1.25, s) * smooth(0.1, 0.5, (Math.max(H[k + 1], H[k - 1], H[k + M], H[k - M]) - H[k]) / (s * d));
          if (H[k] > level + 0.15) B[k] *= 1 - steep;
          C[k] = Math.max(C[k], steep * (1 - Math.min(1, B[k] * 1.5)));
        }
      }
      const side = (na, nb, from, step) => {
        const other = (na >= 0 && nb >= 0 && na < N && nb < N && stream && stream[nb * N + na]) || sunk(na, nb) ? F : cut(na, nb), s = other ? F / other : F;
        if (s <= 1) return;
        for (let t = 0; t < F; t += s) for (let j = 1; j < s; j++) H[from + (t + j) * step] = H[from + t * step] + ((H[from + (t + s) * step] - H[from + t * step]) * j) / s;
      };
      side(a, b - 1, c[0], 1);
      side(a, b + 1, c[2], 1);
      side(a - 1, b, c[0], M);
      side(a + 1, b, c[1], M);
      skip[b * N + a] = 1;
      // its pieces well under the water: not drawn either
      const gone = new Uint8Array(F * F);
      let all = 0;
      for (let v = 0, q = 0; v < F; v++) for (let u = 0; u < F; u++, q++) {
        const k = (v + 1) * M + u + 1;
        all += gone[q] = deep[k] & deep[k + 1] & deep[k + M] & deep[k + M + 1];
      }
      if (all === F * F) {
        left++;
        continue;
      }
      squares.push({ a, b, F, H, B, C, gone });
      if (squares.length % 6 === 0) yield;
    }
  }
  return squares.length || left ? { skip, squares } : null;
}

export { clamp, smooth };
