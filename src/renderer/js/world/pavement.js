// The pavements of a village: only where houses stand by the road. A kerb of
// granite blocks and, behind it, asphalt, slabs or setts (photographed, with
// their relief), worn where people walk and dirty along its sides. Where the
// houses end or another road joins, its kerb turns the corner.
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { urbanJob } from './groundphoto.js';
import { CAPTURE } from './ground.js';
import { roadPhotoUniforms } from './photomats.js';
import { LAPS } from './roadsurface.js';
import { groundUniforms, layerOf } from './ground.js';
import { photoLevel } from './photomats.js';
import { SUN_DIR } from './light.js';
import { onceSent } from './sent.js';
import { pack } from './packed.js';
import { LAYER_GROUND } from './blades.js';
import { ROAD_HALF } from './terrain.js';
import { wider, widerAt } from './lanes.js';

const SURFACE = 0.06; // of the asphalt, above the route
export const WALK_W = 1.45; // width, kerb included (m)
const WIDEST = 5.6; // it goes as far as a wall that near
const REACH = 8.5; // a house further from the asphalt has its garden in between
// In the middle of a town (see townAt in sideroads.js) there is one all along,
// however far the houses are, and it goes up to the shops and to the flats.
const TOWN = 0.6, FAR = 26, BROAD = 10;
const cache = new WeakMap();

// Per point of the route, on the left and on the right: 0 (no pavement) to 1;
// and how wide it is there (as far as the wall, where one is near).
export function walkLevels(route) {
  return cache.get(route) || null;
}

// Is this house drawn at all? (none whose foot is on the road, see buildings.js)
function stands(h, route, i) {
  const { x: X, z: Z, n } = route, P = h.pts, a = Math.max(0, i - 16), b = Math.min(n - 1, i + 16);
  for (let q = -2; q < P.length; q += 2) {
    const x = q < 0 ? h.cx : P[q], z = q < 0 ? h.cz : P[q + 1];
    for (let k = a; k < b; k++) {
      const vx = X[k + 1] - X[k], vz = Z[k + 1] - Z[k], u = Math.max(0, Math.min(1, ((x - X[k]) * vx + (z - Z[k]) * vz) / (vx * vx + vz * vz || 1e-9)));
      if (Math.hypot(X[k] + vx * u - x, Z[k] + vz * u - z) < 4 + wider(route, k)) return false;
    }
  }
  return true;
}

function* findLevels(route, geo, junc, over, town) {
  const n = route.n, ds = route.ds, urban = yield* urbanJob(route, geo), raw = [new Uint8Array(n), new Uint8Array(n)];
  const out = [new Float32Array(n), new Float32Array(n)], wide = [new Float32Array(n), new Float32Array(n)], wall = [new Uint8Array(n), new Uint8Array(n)];
  cache.set(route, { left: out[0], right: out[1], wideLeft: wide[0], wideRight: wide[1], wall, roads: junc && junc.roads });
  if (!geo || !geo.nBuildings || !urban.some((u) => u)) return cache.get(route);
  // the walls close to the road, every 2 m along them (2: so close that the
  // ground in between can only be a pavement)
  const drawn = new Map(), field = junc && junc.roads && junc.roads.field;
  // (a square as wide as that: is the ground level enough?)
  const level = (i, lat, d) => [0.6, 1].every((k) => {
    const o = Math.sign(lat) * (ROAD_HALF + wider(route, i) + d * k), up = field.height(route.x[i] - route.tz[i] * o, route.z[i] + route.tx[i] * o) - route.y[i];
    return up > -0.7 && up < 0.45;
  });
  for (let i = 0; i < n; i++) {
    if (!urban[i]) continue;
    if (i % 32 === 0) yield;
    const city = town && town[i] > TOWN && field, reach = city ? FAR : REACH;
    const x = route.x[i], z = route.z[i], tx = route.tx[i], tz = route.tz[i], ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(ci + a, cj + b) || []) {
      if (Math.abs(h.cx - x) > 45 || Math.abs(h.cz - z) > 45) continue;
      const P = h.pts, m = P.length;
      for (let q = 0; q < m; q += 2) {
        const ax = P[q], az = P[q + 1], bx = P[(q + 2) % m], bz = P[(q + 3) % m], c = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
        for (let k = 0; k < c; k++) {
          const dx = ax + ((bx - ax) * k) / c - x, dz = az + ((bz - az) * k) / c - z;
          if (Math.abs(dx * tx + dz * tz) > ds * 0.75 + 1) continue;
          const lat = dz * tx - dx * tz, d = Math.abs(lat) - ROAD_HALF - wider(route, i);
          if (d <= 0 || d >= reach) continue;
          if (!drawn.has(h)) drawn.set(h, stands(h, route, i));
          if (!drawn.get(h)) continue;
          const s = lat > 0 ? 1 : 0, w0 = wide[s][i];
          raw[s][i] = Math.max(raw[s][i], d < WIDEST ? 2 : 1);
          // (it goes on a little under the wall)
          if (d < (city && (h.wall >= 11 || h.use === 'C') ? BROAD : WIDEST) && (!w0 || d + 0.35 < w0) && (d < WIDEST || level(i, lat, d))) wide[s][i] = Math.max(0.9, d + 0.35);
        }
      }
    }
  }
  const gap = Math.round(22 / ds), more = Math.round(3 / ds), least = Math.round(12 / ds), slope = Math.max(1, 4 / ds), street = 60 / ds, mouth = 45 / ds;
  for (const [side, R] of raw.entries()) {
    yield;
    // (from one house to the next its far side runs at a slant)
    const w = wide[side], st = 0.7 * ds, near = w.slice();
    for (let i = 0; i < n; i++) w[i] = w[i] || WALK_W;
    for (let i = 1; i < n; i++) w[i] = Math.max(w[i], w[i - 1] - st);
    for (let i = n - 2; i >= 0; i--) w[i] = Math.max(w[i], w[i + 1] - st);
    for (let i = 0; i < n; i++) wall[side][i] = near[i] && w[i] < near[i] + 0.05 ? 1 : 0;
    const j = junc && (side ? junc.right : junc.left), on = new Uint8Array(n);
    // (from one house to the next, a little beyond the last one)
    for (let i = 0, last = -1e9; i < n; i++) {
      if (!R[i]) continue;
      for (let k = i - last <= gap ? last + 1 : Math.max(0, i - more); k <= Math.min(n - 1, i + more); k++) on[k] = 1;
      last = i;
    }
    for (let i = 0; i < n; i++) {
      if (!urban[i] || (j && j[i] > 0.12) || (route.onRing && route.onRing[i])) on[i] = 0;
      // (nor where the route comes back beside itself)
      if (over && (over.same[i] || (over.near[i] >= 0 && over.side[i] === (side ? 1 : -1)))) on[i] = 0;
    }
    // (nor where the route turns round to come back)
    for (let i = 3; i + 3 < n; i++) if (route.tx[i - 2] * route.tx[i + 2] + route.tz[i - 2] * route.tz[i + 2] < -0.2) on.fill(0, i - 1, i + 2);
    const runs = [];
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      let e = i;
      while (e + 1 < n && on[e + 1]) e++;
      if (e - i >= least) {
        const last = runs[runs.length - 1], one = last && i - last.e <= mouth ? last : { long: 0, close: 0, dense: 0, of: [] };
        if (one !== last) runs.push(one);
        one.e = e;
        one.long += e - i;
        one.of.push([i, e]);
        for (let k = i; k <= e; k++) {
          const city = town && town[k] > TOWN;
          one.close += R[k] > 1 || city ? 1 : 0;
          one.dense += city ? 1 : 0;
        }
      }
      i = e;
    }
    // A pavement is that of a street: a row of houses close to the road. None
    // for a lone house, nor along gardens. (in the middle of a town, even a short one)
    for (const r of runs) if ((r.long >= street && r.close > r.long * 0.35) || (r.dense >= 4 && r.dense > r.long * 0.7)) for (const [a, b] of r.of) for (let k = a; k <= b; k++) {
      const t = Math.min(1, (k - a) / slope, (b - k) / slope);
      out[side][k] = Math.max(0.001, t * t * (3 - 2 * t));
    }
  }
  return cache.get(route);
}

// Across: metres from the edge of the road, height above the asphalt, normal
// (outward, up), metres of stone unrolled (the kerb is one row of the picture
// of the slabs). It ends in a clean edge, a few centimetres above the ground
// behind it, or against the wall of a garden, of a house. First of all, on the
// road, the gutter at its foot: a row of slabs, or of setts.
const GUTTER = 0.28, ACROSS = [
  [-GUTTER, 0.007, 0.03, 1, 0.342], [0, 0.003, 0.03, 1, 0.622],
  [0, -0.05, -1, 0.05, 0], [0.012, 0.115, -1, 0.15, 0.165], [0.035, 0.135, -0.35, 1, 0.19], [0.17, 0.138, 0, 1, 0.318],
  [0.171, 0.13, 0, 1, 0], [1.1, 0.14, 0, 1, 0], [WALK_W, 0.142, 0, 1, 0], [WALK_W + 0.02, 0.03, 1, 0.4, 0],
];
// The end of a pavement: its kerb turns away from the road, along the asphalt
// of another one that joins it, or by itself where there is none. Sections
// beyond the station k (dir: 1 after it, -1 before it), on the side e: metres
// from the start, width, how far the kerb is from the edge of the road, and
// where it goes there (along the road, away from it).
const TURN = [0, 0.03, 0.1, 0.22, 0.4, 0.62, 0.88, 1.15, 1.42, 1.8, 2.3, 3, 3.9, 5];
function turned(route, roads, k, dir, e, wide) {
  const ds = route.ds, p = {}, C = [], W = (m) => Math.max(WALK_W, m < ds ? wide[k] + ((wide[k + dir] - wide[k]) * m) / ds : wide[k + dir] - 0.7 * (m - ds));
  const free = (m, w) => {
    route.sample(k * ds + dir * m, p);
    const d = (ROAD_HALF + widerAt(route, k * ds + dir * m) + w) * e;
    return roads.edgeAt(p.x - p.tz * d, p.z + p.tx * d, w) > -0.003;
  };
  for (let q = 0, m = 0, last = !roads; !last; q++) {
    last = !(TURN[q] < W(m) - 0.1);
    const w = last ? W(m) - 0.02 : TURN[q];
    let a = m, b = m;
    while (b < 15 && free(b, w)) {
      a = b;
      b += 0.4;
    }
    if (b >= 15) {
      C.length = 0;
      break;
    }
    for (let n = 0; n < 6 && b > a; n++) {
      const c = (a + b) / 2;
      if (free(c, w)) a = c;
      else b = c;
    }
    C.push([(m = a), w]);
  }
  // (it narrows on its way: where the kerb is already beyond its width, it ends there; it came straight back
  // towards the road, a bar up to 3 m long across the asphalt)
  if (C.length > 1 && C[C.length - 1][1] < C[C.length - 2][1]) C.pop();
  if (!C.length) for (let q = 0; q <= 6; q++) C.push([ds - 2.4 + 1.4 * Math.sin((q * Math.PI) / 12), (W(ds - 1) - 0.02) * (1 - Math.cos((q * Math.PI) / 12))]);
  const out = [{ s: k * ds, W: wide[k], off: 0, u: 1, v: 0 }];
  let long = 0; // (metres of kerb since then)
  C.forEach(([m, w], j) => {
    long += j ? Math.hypot(m - C[j - 1][0], w - C[j - 1][1]) : Math.hypot(m, w);
    let u = 0, v = 0;
    for (const [a, b] of [j ? [C[j - 1], C[j]] : [[0, 0], [1, 0]], j + 1 < C.length ? [C[j], C[j + 1]] : [[0, 0], [0, 0]]]) {
      const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1;
      u += x / l;
      v += y / l;
    }
    const l = Math.hypot(u, v) || 1;
    if (j || m > 0.05) out.push({ s: k * ds + dir * m, kerb: k * ds + dir * long, W: Math.max(W(m), w + 0.02), off: w, u: u / l, v: (dir * v) / l });
  });
  return out;
}
// The ground as the terrain draws it, in squares of 5 m cut along a diagonal:
// it does not know the pavements, and comes up through them here and there.
const SQUARE = 5, grounds = new WeakMap();
export function drawnGround(field) {
  if (grounds.has(field)) return grounds.get(field);
  const known = new Map(), at = (i, j) => {
    const k = i * 100003 + j;
    if (!known.has(k)) known.set(k, field.height(i * SQUARE, j * SQUARE));
    return known.get(k);
  };
  const f = (x, z) => {
    const i = Math.floor(x / SQUARE), j = Math.floor(z / SQUARE), u = x / SQUARE - i, v = z / SQUARE - j, a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    return Math.max(u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v, u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v));
  };
  grounds.set(field, f);
  return f;
}
// Raises the middle and the far side of the sections of a pavement above it
// (o.lift: two heights), as much as is needed between them too.
function lifted(route, ground, row, e) {
  const p = {}, need = (s, w) => {
    route.sample(s, p);
    const d = (ROAD_HALF + widerAt(route, s) + w) * e;
    return Math.min(0.4, ground(p.x - p.tz * d, p.z + p.tx * d) - p.y - SURFACE - 0.12);
  };
  for (const o of row) o.lift = [0, 0];
  row.forEach((o, j) => {
    const q = row[j + 1] || o;
    for (const t of j + 1 < row.length ? [0, 0.5] : [0]) {
      const s = o.s + (q.s - o.s) * t, W = o.W + (q.W - o.W) * t, a = 0.76 * W, far = need(s, 0.9 * W);
      const y = [Math.max(need(s, a), far, ...[0.35, 0.55].map((k) => (need(s, k * W) * (a - 0.17)) / Math.max(0.1, k * W - 0.17))), Math.max(need(s, W), far)];
      for (const r of [o, q]) for (let c = 0; c < 2; c++) if (y[c] > r.lift[c] && (t || r === o)) r.lift[c] = Math.min(0.4, y[c]);
    }
  });
}
// The far side of a pavement that narrows to its end, from the front it leaned on: laid bare, it was a
// slab cut with a saw. Its kerb goes on along it, up to the wall. (row: its sections; dir: 1 where it ends
// after them; gives those of that side, the end first)
const BACK = [[0, -0.05, 1, 0.05, -0.02], [0.012, 0.135, 1, 0.15, 0.165], [0.035, 0.155, 0.35, 1, 0.19], [0.17, 0.158, 0, 1, 0.318]];
function backOf(row, dir) {
  const out = [];
  let widens = 1, most = 0;
  for (let j = dir > 0 ? row.length - 1 : 0; j >= 0 && j < row.length; j -= dir) {
    const o = row[j], last = out[out.length - 1];
    if (last && (last.s - o.s) * dir < 0.05) continue;
    // (as far as the second place where the front is close: it may stand a little behind the first)
    if (last && ((last.wall && (out.length < 2 || out[out.length - 2].wall)) || Math.abs(o.s - out[0].s) > 24)) break;
    // (nor where it only goes on beside the road, as wide as at its end)
    if (last && !last.wall && !o.wall && o.W < last.W + 0.05 && Math.abs(o.s - out[0].s) > 5.5) break;
    out.push(o);
    if (o.W > most + 0.05) {
      most = o.W;
      widens = out.length;
    }
  }
  // (no wall there: as far as it widens)
  if (out.length && !out[out.length - 1].wall) out.length = widens;
  return out.length > 2 && most - out[0].W > 0.6 ? out : [];
}
// What a street is laid with: asphalt, slabs, setts, or asphalt with a band of
// setts along the kerb. The same on both sides and for more than a kilometre.
// (and slabs of pale stone)
const LAID = [0, 0, 1, 0, 3, 4, 2, 0, 3, 1];
const laidAt = (m, route) => LAID[((Math.floor(m / 1300) * 7 + Math.round(route.length || 0)) % 10 + 10) % 10];
// (where its posts begin: the same choice as at the end of street.js, whose posts
// stand 0.36 m from the edge of the road, the first at 0.3 m, then each 1.5 m)
const hash = (x, z, k = 0) => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + k * 41.37) * 43758.5453;
  return v - Math.floor(v);
};
const postsAt = (route, roads, urban, up, i, e) => {
  const n = route.n, ds = route.ds, way = up[i - 1] < 0.99 ? 1 : -1, k = way > 0 ? i : i - 1, p = {};
  if (i < 2 || i > n - 3 || up[i] < 0.99 || (up[i - 1] >= 0.99 && up[i + 1] >= 0.99) || hash(i, e, 7) > 0.5) return 0;
  // (none where street.js puts none: all four of them stand, or no shade at all)
  if (!urban[k] || Math.min(up[k], up[k + 1]) <= 0.97) return 0;
  for (let q = 0; q < 4; q++) {
    const s = (i + 0.02) * ds + way * (0.3 + q * 1.5);
    if (s < 14 || s > (n - 1) * ds - 30) return 0;
    route.sample(s, p);
    const l = Math.hypot(p.tx, p.tz) || 1, d = (ROAD_HALF + widerAt(route, s) + 0.36) * e, x = p.x - (p.tz / l) * d, z = p.z + (p.tx / l) * d;
    let own = 0.36, best = 1e9;
    // (the route may come back beside itself)
    for (let c = 0; c < n - 1; c++) {
      if (Math.abs(route.x[c] - x) > 15 || Math.abs(route.z[c] - z) > 15) continue;
      const ax = route.x[c], az = route.z[c], ex = route.x[c + 1] - ax, ez = route.z[c + 1] - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
      const D = Math.hypot(ax + ex * t - x, az + ez * t - z);
      if (D < best) own = (best = D) - ROAD_HALF - (route.extra ? route.extra[c] : 0);
    }
    if (own < 0.25 || (roads && (roads.edgeAt(x, z, 99) < 0.4 || roads.edgeAt(x, z, own) < 0.305))) return 0;
  }
  return way;
};
// (one object for both sides of 500 m of street: a street has many pieces)
const PIECE = 500;
// (a job, see slices.js)
export function* pavements(route, geo, junc, over = null, town = null) {
  const levels = yield* findLevels(route, geo, junc, over, town), urban = yield* urbanJob(route, geo), Q = ACROSS.length, n = route.n, most = Math.round(PIECE / route.ds), pieces = new Map(), bare = new Set();
  for (const [side, up] of [levels.left, levels.right].entries()) {
    const e = side ? 1 : -1, wide = side ? levels.wideRight : levels.wideLeft;
    for (let i0 = 0, i1; i0 < n - 1; i0 = i1) {
      i1 = i0 + 1;
      if (!up[i0]) continue;
      yield;
      const cell = Math.floor(i0 / most);
      while (i1 < n && up[i1] && i1 <= (cell + 1) * most) i1++;
      i1--;
      if (i1 === i0) {
        i1++;
        continue;
      }
      let g = pieces.get(cell);
      if (!g) pieces.set(cell, (g = { ox: route.x[i0], oz: route.z[i0], gx: Math.floor(route.x[i0] / 250) * 250, gz: Math.floor(route.z[i0] / 250) * 250, pos: [], nor: [], walk: [], lies: [], sun: [], idx: [] }));
      // (metres along: from a multiple of 600, where all that is laid on it comes back)
      const from = Math.floor((cell * PIECE) / 600) * 600, laid = laidAt(i0 * route.ds, route), row = [], roads = (junc && junc.roads) || null, p = {};
      for (let i = i0; i <= i1; i++) row.push({ s: i * route.ds, W: wide[i], off: 0, u: 1, v: 0, wall: levels.wall[side][i] });
      const backs = [];
      if (up[i1] < 0.01) row.splice(row.length - 2, 2, ...turned(route, roads, i1 - 1, 1, e, wide));
      if (up[i0] < 0.01) row.splice(0, 2, ...turned(route, roads, i0 + 1, -1, e, wide).reverse());
      // (it may go on in the next piece, or in the one before)
      const on = (i, d) => {
        const out = [];
        for (let k = i + d; k > 0 && k < n && up[k] && out.length < 4; k += d) out.push({ s: k * route.ds, W: wide[k], wall: levels.wall[side][k], beside: d < 0 ? row[0] : row[row.length - 1] });
        return out;
      };
      if (up[i1] < 0.01) backs.push([backOf([...on(i0, -1).reverse(), ...row], 1), 1]);
      if (up[i0] < 0.01) backs.push([backOf([...row, ...on(i1, 1)], -1), -1]);
      for (const [b] of backs) b.forEach((o, j) => {
        if (!o.wall || j < b.length - 1) bare.add(side + 2 * Math.round(o.s * 100));
      });
      for (const o of row) o.back = bare.has(side + 2 * Math.round(o.s * 100));
      if (roads && roads.field) lifted(route, drawnGround(roads.field), row, e);
      const base = g.pos.length / 3, ends = [], soil = roads && roads.field ? drawnGround(roads.field) : null;
      for (let i = i0; i <= i1; i++) {
        const way = postsAt(route, roads, urban, up, i, e);
        if (way) ends.push([(i + 0.02) * route.ds, way]);
      }
      // (metres from the nearest end where posts stand, 10 at the most; from one
      // end to the next it may not pass where posts would be)
      let far = row.map((o) => {
        let d = 1e9, v = 10;
        for (const [s, way] of ends) if (Math.abs(o.s - s) < d) {
          d = Math.abs(o.s - s);
          v = Math.max(-10, Math.min(10, (o.s - s) * way));
        }
        return v;
      });
      if (far.some((v, j) => j && Math.max(v, far[j - 1]) > 0 && Math.min(v, far[j - 1]) < 5 && Math.abs(v - far[j - 1]) > Math.abs(row[j].s - row[j - 1].s) + 0.01)) far = far.fill(10);
      row.forEach((o, j) => {
        const end = far[j];
        route.sample(o.s, p);
        const tx = p.tx, tz = p.tz, rx = -tz * e, rz = tx * e, W = o.W, slant = 1 / Math.max(0.34, o.u), half = ROAD_HALF + widerAt(route, o.s);
        let w = 0;
        ACROSS.forEach(([w0, y0, no, nu, unrolled], c) => {
          w = c < 7 ? Math.min(o.off + w0 * slant, W) : Math.max(w, c === 7 ? W * 0.76 : w0 + W - WALK_W);
          if (c === Q - 1 && o.back) w = W - 0.1; // (behind the kerb of that side)
          const d = half + w, l = Math.hypot(no, nu), u = c < 7 ? o.u : 1, v = c < 7 ? o.v : 0, more = o.lift && c > 6 && c < Q - 1 ? o.lift[c - 7] : 0;
          // (behind it the ground may be lower)
          // (nor under the kerb where it turns away from the road: gutter and kerb go down to it, they hung
          // in the air like the bow of a boat)
          const x = p.x + rx * d, z = p.z + rz * d, y = p.y + SURFACE + (c === Q - 1 && !o.wall ? -0.35 : y0) + more;
          const drop = soil && c < 3 && o.kerb !== undefined ? Math.min(0, soil(x, z) + (c ? -0.12 : 0.01) - y) * Math.max(0, Math.min(1, (o.off - 0.3) / 0.4)) : 0;
          g.pos.push(x - g.ox, y + Math.max(-0.7, drop), z - g.oz);
          g.nor.push(((rx * u - tx * v) * no) / l, nu / l, ((rz * u - tz * v) * no) / l);
          g.walk.push(c < 7 ? w0 : w - o.off, (c < 6 && o.kerb !== undefined ? o.kerb : o.s) - from, w, W - o.off + (o.back ? 1 : 0));
          g.lies.push(p.x + rx * d - g.gx, p.z + rz * d - g.gz, o.wall || 0, laid);
          // (where the sun is, along it and across)
          g.sun.push(SUN_DIR.x * tx + SUN_DIR.z * tz, SUN_DIR.x * rx + SUN_DIR.z * rz, unrolled, end);
        });
        if (!j) return;
        for (let c = 0; c + 1 < Q; c++) {
          if (c === 1 || c === 5) continue; // (the gutter, the kerb, the paving behind it)
          const a = base + (j - 1) * Q + c, b = a + Q;
          if (side) g.idx.push(a, a + 1, b, a + 1, b + 1, b);
          else g.idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      });
      for (const [b, dir] of backs) {
        // (its outer edge, as the paving has it)
        const P = b.map((o) => {
          route.sample(o.s, p);
          const d = ROAD_HALF + widerAt(route, o.s) + o.W;
          return { x: p.x - p.tz * e * d, y: p.y + SURFACE + ((o.beside || o).lift ? (o.beside || o).lift[1] : 0), z: p.z + p.tx * e * d, ox: p.tx * dir - p.tz * e, oz: p.tz * dir + p.tx * e };
        });
        let long = b.length ? b[0].kerb || b[0].s : 0;
        P.forEach((o, j) => {
          const u = P[Math.max(0, j - 1)], v = P[Math.min(P.length - 1, j + 1)], l = Math.hypot(v.x - u.x, v.z - u.z) || 1, tx = ((v.x - u.x) / l) * -dir, tz = ((v.z - u.z) / l) * -dir;
          const s = -tz * o.ox + tx * o.oz > 0 ? 1 : -1, nx = -tz * s, nz = tx * s, at = g.pos.length / 3;
          if (j) long -= dir * Math.hypot(o.x - P[j - 1].x, o.z - P[j - 1].z);
          for (const [w, y, no, nu, unrolled] of BACK) {
            const x = o.x - nx * w, z = o.z - nz * w, k = Math.hypot(no, nu);
            // (its foot goes down to the ground: another row of stones under it)
            const h = y < 0 && soil ? Math.max(-0.7, Math.min(y, soil(x, z) - 0.12 - o.y)) : y;
            g.pos.push(x - g.ox, o.y + h, z - g.oz);
            g.nor.push((nx * no) / k, nu / k, (nz * no) / k);
            g.walk.push(w, long - from, w, 9);
            g.lies.push(x - g.gx, z - g.gz, 0, laid);
            g.sun.push(SUN_DIR.x * tx + SUN_DIR.z * tz, SUN_DIR.x * nx + SUN_DIR.z * nz, unrolled + (y < 0 ? h - y : 0), 10);
          }
          if (j) for (let c = 0; c < 3; c++) {
            const a = at - 4 + c, q = at + c;
            // (seen from outside and from above)
            if (s * dir > 0) g.idx.push(a, a + 1, q, a + 1, q + 1, q);
            else g.idx.push(a, q, a + 1, a + 1, q, q + 1);
          }
        });
      }
    }
  }
  const out = [], mat = pieces.size ? material() : null;
  for (const p of pieces.values()) {
    yield;
    const g = new THREE.BufferGeometry(), set = (name, a, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, k));
    set('position', p.pos, 3);
    set('normal', p.nor, 3);
    set('aWalk', p.walk, 4);
    set('aGround', p.lies, 4);
    set('aSun', p.sun, 4);
    g.setIndex(p.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(p.ox, 0, p.oz);
    m.castShadow = m.receiveShadow = true;
    m.layers.enable(LAYER_GROUND);
    out.push(m);
  }
  return out;
}

// The slabs (2 m of them) and the setts (1.5625 m), photographed: colour and
// height, in one array. Plain means until they are there.
const sets = new Map();
function paving() {
  const S = photoLevel().lite ? 512 : 1024;
  if (sets.has(S)) return sets.get(S);
  const t = new THREE.DataArrayTexture(new Uint8Array([145, 140, 131, 160, 127, 123, 116, 140]), 1, 1, 2);
  t.format = THREE.RGBAFormat;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Math.min(16, photoLevel().aniso * 2);
  t.needsUpdate = true;
  sets.set(S, t);
  const il = new THREE.ImageLoader(), f = 'assets/materials/street/walk_';
  Promise.all([il.loadAsync(f + 'c.jpg'), il.loadAsync(f + 'h.jpg')]).then(([c, h]) => {
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = 2 * S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, S, 2 * S);
    const px = new Uint8Array(g.getImageData(0, 0, S, 2 * S).data.buffer);
    g.drawImage(h, 0, 0, S, 2 * S);
    const q = g.getImageData(0, 0, S, 2 * S).data;
    for (let i = 3; i < px.length; i += 4) px[i] = q[i - 3];
    t.dispose(); // (another size: it is created again)
    t.image = { data: px, width: S, height: S, depth: 2 };
    t.needsUpdate = true;
    pack(onceSent(t), 'both');
  }).catch((e) => console.warn('paving', e && e.message));
  return t;
}

// aWalk: metres from its kerb, metres along, metres from the edge of the road
// (more where the kerb turns away from it), its width; aGround: where it lies (from a corner of
// 250 m), 1 where it ends at a wall, what it is laid with; aSun: see above.
function material() {
  // (over the road, which has an offset of its own: the gutter lies on it)
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 }), g = groundUniforms(), stones = paving();
  // (with the ride: the picture is given back once sent, the next one reads it again)
  m.addEventListener('dispose', () => {
    stones.dispose();
    for (const [k, t] of sets) if (t === stones) sets.delete(k);
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uPhPack: roadPhotoUniforms().uPhPack, uGC: g.uGC, uPaving: { value: stones }, uCapture: CAPTURE });
    sh.vertexShader = 'attribute vec4 aWalk;\nattribute vec4 aGround;\nattribute vec4 aSun;\nvarying vec4 vWalk;\nvarying vec4 vLies;\nvarying vec4 vSun;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWalk = aWalk;\nvLies = aGround;\nvSun = aSun;');
    sh.fragmentShader = `uniform sampler2D uPhPack; // asphalt, gravel, cracks, soft patches
uniform mediump sampler2DArray uGC; // the ground: its asphalt
uniform mediump sampler2DArray uPaving; // slabs, setts
uniform float uCapture;
varying vec4 vWalk;
varying vec4 vLies;
varying vec4 vSun;
float wkSun = 1.0;
float wkHash(float n) { return fract(sin(mod(n, 191.0) * 12.9898) * 43758.5453); }
${LAPS}
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vLies.xy, q = vWalk.yz, s = vSun.xy;
        // (its far side goes straight down: the picture goes down with it)
        float edge = clamp((vWalk.x - vWalk.w) * 50.0, 0.0, 1.0) * step(0.62, vWalk.x);
        p += 0.42 * edge;
        float x = vWalk.x, laid = floor(vLies.w + 0.5);
        bool kerb = x < 0.1705, gutter = x < -0.0005, band = laid > 2.5 && laid < 3.5 && x < 0.62, stone = laid > 3.5;
        vec4 soft4 = texture2D(uPhPack, vec2(0.6 * p.x - 0.8 * p.y, 0.8 * p.x + 0.6 * p.y) / 12.5);
        float old = soft4.a, foot = max(fwidth(p.x), fwidth(p.y));
        bool tar = !kerb && !band && !stone && (laid < 0.5 || laid > 2.5), setts = band || (!tar && !kerb && !stone && laid > 1.5) || (gutter && laid > 1.5 && !stone);
        // one picture, and once more a little way toward the sun: its relief
        float size = tar ? 3.125 : setts ? 1.5625 : stone && !kerb ? 3.2 : 2.0;
        vec3 u = tar ? vec3(p / size, ${layerOf('ASPHALT')}.0) : setts ? vec3(q / size, 1.0) : kerb ? vec3(q.x / size, 0.006 + vSun.z / size, 0.0) : vec3(q.x / size, (q.y - 0.17) / size, 0.0);
        s = (tar ? SUN_AT.xz : s) / size;
        // (outside of the branches: the card needs both)
        vec2 dx = dFdx(p), dy = dFdy(p), dx2 = dFdx(q), dy2 = dFdy(q);
        dx = (tar ? dx : dx2) / size;
        dy = (tar ? dy : dy2) / size;
        float dist = length(vViewPosition), near = 1.0 - smoothstep(16.0, 34.0, dist), h1 = 0.0;
        s *= 0.022 + 0.0011 * dist;
        vec4 t;
        if (tar) {
          t = textureGrad(uGC, u, dx, dy);
          if (near > 0.0) h1 = textureGrad(uGC, u + vec3(s, 0.0), dx, dy).a;
        } else {
          t = textureGrad(uPaving, u, dx, dy);
          if (near > 0.0) h1 = textureGrad(uPaving, u + vec3(s, 0.0), dx, dy).a;
        }
        wkSun = clamp(1.0 + near * (tar ? 2.4 : 1.5) * (t.a - h1), 0.3, 1.5);
        vec3 c = t.rgb;
        // where people walk it is polished and pale, along its sides the dirt
        // stays; at the foot of a wall it is damp
        float house = vWalk.w - 0.35 - x, walked = smoothstep(0.2, 0.75, x) * smoothstep(0.0, 0.5, vWalk.w - x);
        float dirt = (1.0 - walked) * smoothstep(0.25, 0.75, old * 0.7 + 0.45 * (1.0 - t.a));
        if (gutter) {
          // wet when it rains, sand and leaves the rest of the time
          dirt = clamp(dirt + 0.55 * smoothstep(-0.2, 0.0, x + (old - 0.5) * 0.2), 0.0, 1.0);
          c *= (setts ? 0.82 : 0.72) * (0.7 + 0.5 * old) * (0.86 + 0.24 * wkHash(floor(q.x * 1.5 + 0.5)));
        } else if (kerb) {
          // granite: pale and grey, each block its own; its foot dark with what
          // the rain leaves there
          c *= vec3(0.98, 1.02, 1.08) * (0.8 + 0.3 * wkHash(floor(q.x * 1.5 + 0.5))) * mix(0.5, 1.0, smoothstep(0.0, 0.07, vSun.z - 0.05 + old * 0.05));
          c *= 0.82 + 0.36 * old;
        } else if (tar) {
          // laid at another time than the road, greyer; mended here and there
          // (its stones stand out of it: pale, the tar between them dark; and it is grey, not mauve)
          float bit = dot(c, vec3(0.2126, 0.7152, 0.0722)) / 0.2255;
          c *= vec3(0.63, 0.672, 0.67) * (0.75 + 0.5 * old) * mix(1.0, clamp(bit, 0.4, 1.8), 0.6) * (0.8 + 0.4 * t.a);
          // (worn pale where one walks, and rough where the finest of it is gone)
          c *= mix(0.86, 1.1, walked) * (1.0 - 0.22 * smoothstep(0.42, 0.62, soft4.g));
          float cell = floor(q.x / 31.0), a = wkHash(cell + 3.0), b = wkHash(cell + 40.0), d = abs(q.x - (cell + 0.25 + 0.5 * b) * 31.0) - (0.35 + 1.5 * a * a), fr = max(foot, 0.01);
          float on = step(a, 0.6), seam = 1.0 - smoothstep(0.004, 0.004 + fr, abs(d));
          c *= mix(1.0, a < 0.3 ? 0.68 : 1.16, on * (1.0 - smoothstep(-0.5 * fr, 0.5 * fr, d)));
          c *= 1.0 - 0.55 * on * seam * clamp(0.014 / fr, 0.0, 1.0);
          c *= 1.0 - 0.5 * soft4.b * smoothstep(0.45, 0.7, wkHash(cell + 77.0));
        } else {
          c *= (stone ? vec3(1.16, 1.06, 0.9) : vec3(setts ? 1.0 : 0.9)) * (0.8 + 0.4 * old);
          // (moss in the joints, where nobody walks)
          c = mix(c, vec3(0.05, 0.062, 0.022), 0.75 * dirt * (1.0 - smoothstep(0.2, 0.45, t.a)));
        }
        c = mix(c, vec3(0.098, 0.088, 0.066) * (0.5 + t.a), dirt * (gutter ? 0.6 : kerb ? 0.25 : 0.42));
        float nook = smoothstep(0.5, 0.95, vLies.z) * (1.0 - smoothstep(0.0, 0.3, house + (old - 0.5) * 0.5)) * step(0.0, x);
        // (the wind leaves its sand in that corner)
        c = mix(c * (1.0 - 0.4 * nook), vec3(0.15, 0.134, 0.106) * (0.4 + t.a), 0.6 * nook * nook);
        // behind it, where no house stands: soil and grass come over it. Along a house: moss and a few
        // weeds in the joint, by places
        bool wall1 = vLies.z > 0.7;
        float open = (wall1 ? 1.0 : 1.0 - smoothstep(0.05, 0.5, vLies.z)) * step(0.3, x), lap = x - vWalk.w + (wall1 ? 0.32 : 0.08) + ((old - 0.5) * 0.9 + (soft4.g - 0.33) * 0.45) * (wall1 ? 0.45 : tar ? 1.0 : 0.6), over = 0.0;
        c = lpLeaves(c, p, max(open * smoothstep(-0.7, -0.05, lap), gutter ? 0.8 : 0.0) * smoothstep(0.42, 0.62, old), foot);
        if (open > 0.0) {
          over = open * lpOver(lap, 1.0 - t.a, foot);
          c = mix(c, lpMatter(lap, 0.66 * t.a, soft4.g * 1.5), over);
        }
        // (what was cut there: the dust and the damp of the ground on it)
        c = mix(c, c * vec3(0.92, 0.88, 0.78), smoothstep(0.0, 0.12, edge)) * (1.0 - 0.32 * edge);
        // (its posts touch it)
        vec2 post = vec2(vSun.w - 0.3 - 1.5 * clamp(floor((vSun.w - 0.3) / 1.5 + 0.5), 0.0, 3.0), x - 0.36);
        c *= 1.0 - 0.5 * smoothstep(0.3, 0.03, length(post));
        diffuseColor.rgb = c;
        // (nothing tall along a wall)
        if (uCapture > 0.5) { gl_FragColor = vec4(diffuseColor.rgb, wall1 ? 0.0 : lpPlants(lap, over, 0.08 + 0.3 * old, foot)); return; }
      }`).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= wkSun;\n{\n  // at the foot of a front: half of the sky, less and less of it hidden\n  float d = max(vWalk.w - 0.35 - vWalk.x, 0.0);\n  reflectedLight.indirectDiffuse *= 1.0 - 0.45 * smoothstep(0.4, 0.95, vLies.z) * (1.0 - d / sqrt(d * d + 1.0));\n}');
  };
  m.customProgramCacheKey = () => 'pavement11';
  return withCloudShadow(m, 'pave');
}
