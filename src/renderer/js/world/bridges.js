// Where a road goes over a wide river or a lake: a bridge. The water passes
// under it (the ground has no embankment there, see shores.js and
// waterways.js); the route keeps its own asphalt, the bridge adds what is
// around it: the slab, a narrow pavement, the railings, the walls at its ends
// and its piers.
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { ROAD_HALF } from './terrain.js';
import { wider, widerAt } from './lanes.js';
import { routeMaterial } from './roadsurface.js';
import { waterBox, crossings, lakeLevel, riverShape, riverY, riverWidth, NARROW } from './waterways.js';
import { mulberry32 } from './noise.js';
import { atOnce } from './slices.js';
import { lastingMaterials } from './lent.js';

const REACH = 700; // the bridges of the other roads, that far from the route (m)

export const wide = (w) => w.kind === 'l' || riverWidth(w) >= NARROW;
const xs = [];
function on(w, x, z) {
  const b = waterBox(w);
  if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
  let left = 0;
  for (const v of crossings(w.pts, z, xs)) if (v < x) left++;
  return (left & 1) === 1;
}

// The parts of a line that lie over the water: [[from, to]] in metres along
// it. at(s): [x, z, tx, tz]; half: half its width.
function over(waters, at, len, half) {
  const out = [];
  let a = -1, last = -1;
  const close = () => {
    if (a < 0) return;
    // (a road along the shore, which the map lays a little in the water, is no
    // bridge: there must be water on both sides)
    let both = 0, n = 0;
    for (let s = a; s <= last; s += 2) {
      const [x, z, tx, tz] = at(s), r = half + 4;
      n++;
      if (waters.some((w) => on(w, x - tz * r, z + tx * r)) && waters.some((w) => on(w, x + tz * r, z - tx * r))) both++;
    }
    if (last - a > 5 && both > n * 0.4) out.push([a, last]);
    a = -1;
  };
  for (let s = 0; s <= len; s += 1) {
    const [x, z] = at(s);
    if (waters.some((w) => on(w, x, z))) {
      if (a < 0) a = s;
      last = s;
    } else if (a >= 0 && s - last > 9) close();
  }
  close();
  return out;
}

// The bridges of the route alone: where it goes over wide waters.
export function* routeSpans(route, waters, list = []) {
  const ds = route.ds, n = route.n, spot = (s) => {
    const i = Math.max(0, Math.min(n - 2, Math.floor(s / ds))), t = Math.max(0, Math.min(1, s / ds - i));
    return [route.x[i] + (route.x[i + 1] - route.x[i]) * t, route.z[i] + (route.z[i + 1] - route.z[i]) * t, route.tx[i], route.tz[i], route.y[i] + (route.y[i + 1] - route.y[i]) * t];
  };
  for (const w of waters) {
    yield;
    const b = waterBox(w);
    let i0 = -1;
    for (let i = 0; i <= n; i++) {
      const hit = i < n && route.x[i] > b[0] - 8 && route.x[i] < b[2] + 8 && route.z[i] > b[1] - 8 && route.z[i] < b[3] + 8;
      if (hit && i0 < 0) i0 = i;
      else if (!hit && i0 >= 0) {
        const s0 = Math.max(0, i0 - 1) * ds;
        for (const [a, c] of over([w], (s) => spot(s0 + s), (i - i0 + 1) * ds, ROAD_HALF)) list.push({ a: s0 + a - 2, b: s0 + c + 2, half: ROAD_HALF, at: spot, main: true, water: w });
        i0 = -1;
      }
    }
  }
  // (as wide as the road is there, see lanes.js)
  if (route.extra) for (const q of list) for (let s = q.a; s <= q.b; s += ds) q.half = Math.max(q.half, ROAD_HALF + widerAt(route, s));
  // (a river in two pieces: one bridge)
  list.sort((p, q) => p.a - q.a);
  for (let i = 1; i < list.length; ) {
    if (list[i].a - list[i - 1].b < 14) {
      list[i - 1].b = Math.max(list[i - 1].b, list[i].b);
      list[i - 1].half = Math.max(list[i - 1].half, list[i].half);
      list.splice(i, 1);
    } else i++;
  }
  return list;
}

// All of them, once: field.bridges = [{ a, b, half, at, y, main }]; route.bridge
// says, for each side of the route, whether it lies on one.
// (a job, see slices.js)
export const bridgesOf = (field) => field.bridges || atOnce(bridgesJob(field));
function* bridgesJob(field) {
  if (field.bridges) return field.bridges;
  const geo = field.geo, route = field.route;
  const waters = ((geo && geo.water) || []).filter(wide), list = (field.bridges = []);
  if (!waters.length) return list;
  yield* routeSpans(route, waters, list);
  if (list.length) {
    route.bridge = new Uint8Array(route.n);
    for (const q of list) for (let i = Math.max(0, Math.floor(q.a / route.ds)); i <= Math.min(route.n - 1, Math.floor(q.b / route.ds)); i++) route.bridge[i] = 1;
  }
  for (const q of list) q.box = boxOf(q);
  const mains = list.slice();
  // ---- the other roads
  let seen = 0;
  for (const r of geo.roads || []) {
    if (++seen % 100 === 0) yield;
    if (r.level < 0 || r.pts.length < 4 || !(r.width > 2.4)) continue;
    const b = waterBox(r), ws = waters.filter((w) => {
      const c = waterBox(w);
      return c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1];
    });
    if (!ws.length || field.routeDistance((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) > REACH + Math.hypot(b[2] - b[0], b[3] - b[1]) / 2) continue;
    yield;
    const p = r.pts, m = p.length / 2, cum = [0];
    for (let k = 1; k < m; k++) cum.push(cum[k - 1] + Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]));
    const at = (s) => {
      let k = 0;
      while (k < m - 2 && cum[k + 1] < s) k++;
      const l = cum[k + 1] - cum[k] || 1e-6, t = (s - cum[k]) / l, dx = p[k * 2 + 2] - p[k * 2], dz = p[k * 2 + 3] - p[k * 2 + 1];
      return [p[k * 2] + dx * t, p[k * 2 + 1] + dz * t, dx / l, dz / l];
    };
    const half = r.width / 2;
    for (const [a, c] of over(ws, at, cum[m - 1], half)) {
      const mid = at((a + c) / 2);
      if (field.routeDistance(mid[0], mid[1]) > REACH) continue;
      // (it is the route itself; once that is as wide as this road of the map, it is
      // enough that one lies over the other: a track is a few metres off)
      const q = field.roadQuery(mid[0], mid[1], 12);
      if (q && q.d < ROAD_HALF + 1 && !wider(route, q.i)) continue;
      if (q && wider(route, q.i) > 0 && q.d < ROAD_HALF + (r.lanes > 2 ? Math.max(1, half - 0.5) : 1)) {
        // (the banks must know that nothing carries a road there: see shores.js)
        const o = { a: Math.max(0, a - 5), b: Math.min(cum[m - 1], c + 5), half, at }, own = mains.find((g) => mid[0] > g.box[0] - 12 && mid[0] < g.box[2] + 12 && mid[1] > g.box[1] - 12 && mid[1] < g.box[3] + 12);
        if (own) (own.under ||= []).push(Object.assign(o, { box: boxOf(o) }));
        continue;
      }
      const e0 = Math.max(0, a - 5), e1 = Math.min(cum[m - 1], c + 5), P = at(e0), Q = at(e1), y0 = field.height(P[0], P[1]), y1 = field.height(Q[0], Q[1]);
      const w = ws.find((v) => on(v, mid[0], mid[1])) || ws[0], o = { a: e0, b: e1, half, main: false, water: w };
      o.at = (s) => {
        const v = at(s), t = (s - e0) / Math.max(1, e1 - e0);
        return [v[0], v[1], v[2], v[3], y0 + (y1 - y0) * t + (o.up || 0) * Math.sin(Math.PI * Math.min(1, Math.max(0, t)))];
      };
      o.box = boxOf(o);
      const own = mains.find((g) => beside(field, g, o));
      if (own) join(own, o);
      list.push(o);
    }
  }
  return list;
}

// Is the bridge o of the map the one the route takes? (a track never follows the
// middle of its road: a few metres beside it, all along)
function beside(field, m, o) {
  let n = 0, near = 0;
  for (let s = o.a + 6; s < o.b - 6; s += 6) {
    const v = o.at(s), q = field.roadQuery(v[0], v[1], 20);
    n++;
    if (q && q.d < ROAD_HALF + o.half + 1.5 && v[0] > m.box[0] - 20 && v[0] < m.box[2] + 20 && v[1] > m.box[1] - 20 && v[1] < m.box[3] + 20) near++;
  }
  return n > 0 && near > n * 0.8;
}

// Then it is one bridge: the road of the map lies at the height of the route, on
// the same piers.
function join(m, o) {
  const plan = o.at, over = (s) => {
    const v = plan(s);
    let d = Infinity, g = null;
    for (let u = m.a; u <= m.b; u += 2) {
      const c = m.at(u), e = Math.hypot(c[0] - v[0], c[1] - v[1]);
      if (e < d) (d = e), (g = c);
    }
    return { v, g, across: (v[0] - g[0]) * -g[3] + (v[1] - g[1]) * g[2] };
  };
  const at = new Map();
  o.at = (s) => {
    const k = Math.round(s * 4) / 4;
    if (!at.has(k)) at.set(k, over(k).g[4]);
    const v = plan(s);
    v[4] = at.get(k) - 0.065;
    return v;
  };
  o.of = m;
  // how far the deck goes on that side, from the axis of the route
  m.side = Math.sign(over((o.a + o.b) / 2).across) || 1;
  m.wing = o;
  m.reach = Math.max(...[0.1, 0.3, 0.5, 0.7, 0.9].map((k) => Math.abs(over(o.a + (o.b - o.a) * k).across))) + o.half;
}

// What is painted on the part of such a deck that the ribbon of the route does
// not cover: dashes along its far edge, and between its lanes. Pieces of road.js
// (see marks() in sideroads.js): [x, y, z, across, along], two by two; on the
// frame of the route's own lines, on a road of the usual width.
export function* wingLines(field) {
  const out = [];
  for (const m of bridgesOf(field)) {
    const o = m.wing, half = m.half;
    if (!o) continue;
    yield;
    const line = [];
    for (let s = o.a; s <= o.b; s += 1) line.push(o.at(s));
    // from the route at s: its place, and the far edge line
    const at = (s) => {
      const [x, z, tx, tz] = m.at(s), nx = -tz * m.side, nz = tx * m.side;
      let d = 4, p = null;
      for (const q of line) {
        const a = Math.abs((q[0] - x) * tx + (q[1] - z) * tz);
        if (a < d) (d = a), (p = q);
      }
      if (d > 0.8) return null;
      return { x, z, nx, nz, y: p[4] + 0.06, far: (p[0] - x) * nx + (p[1] - z) * nz + o.half - 0.3 };
    };
    const all = [];
    for (let s = m.a; s <= m.b; s += 6) {
      const q = at(s);
      if (q) all.push(q.far);
    }
    const far = all.sort((a, b) => a - b)[all.length >> 1] || 0;
    if (far < half + 0.4) continue;
    const lanes = Math.max(1, Math.round(far / 3.6));
    const dashes = (share, edge, first, every) => {
      for (let s = Math.ceil((m.a - first) / every) * every + first; s + 3 <= m.b; s += every) {
        const P = [], r0 = edge ? ROAD_HALF - 0.27 : 0;
        for (let k = 0; k <= 4; k++) {
          const q = at(s + k * 0.75);
          if (!q || q.far < half * 0.9) break;
          for (const r of [-0.09, 0.09]) P.push([q.x + q.nx * (q.far * share + r), q.y, q.z + q.nz * (q.far * share + r), r0 + r, s + k * 0.75]);
        }
        if (P.length < 10) continue;
        P.dash = true;
        out.push(P);
      }
    };
    dashes(1, true, 0, 6.5);
    for (let k = 1; k < lanes; k++) dashes(k / lanes, false, -1.5, 13);
  }
  return out;
}

function boxOf(q) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let s = q.a; ; s = Math.min(q.b, s + 5)) {
    const [x, z] = q.at(s);
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], z);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], z);
    if (s >= q.b) return b;
  }
}

// The route around (x, z), without what lies on a bridge: { d, y } or null.
export function roadBeside(field, x, z, R) {
  const r = field.route, C = field.cell, ds = r.ds, rr = Math.ceil(R / C), cx = Math.floor(x / C), cz = Math.floor(z / C);
  let best = R * R, y = 0, at = 0;
  for (let b = -rr; b <= rr; b++) {
    for (let a = -rr; a <= rr; a++) {
      for (const i of field.idx.get(field.key(cx + a, cz + b)) || []) {
        const vx = r.x[i + 1] - r.x[i], vz = r.z[i + 1] - r.z[i];
        let t0 = 0, t1 = 1;
        if (r.bridge && r.bridge[i]) {
          for (const q of field.bridges) {
            if (!q.main || q.b <= i * ds || q.a >= (i + 1) * ds) continue;
            // (what is left of this side)
            const u = q.a / ds - i, v = q.b / ds - i;
            if (u > 0) t1 = Math.min(t1, u);
            else t0 = Math.max(t0, v);
          }
          if (t0 >= t1) continue;
        }
        const t = Math.max(t0, Math.min(t1, ((x - r.x[i]) * vx + (z - r.z[i]) * vz) / (vx * vx + vz * vz || 1e-9)));
        const ex = r.x[i] + vx * t - x, ez = r.z[i] + vz * t - z, d = ex * ex + ez * ez;
        if (d < best) {
          best = d;
          at = i;
          y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
        }
      }
    }
  }
  return best < R * R ? { d: Math.max(0, Math.sqrt(best) - wider(r, at)), y } : null;
}

// --------------------------------------------------------------- built ---
const CONCRETE = [0.275, 0.268, 0.25], GUTTER = [0.165, 0.15, 0.122], STEEL = [0.2, 0.23, 0.215], STONE = [0.27, 0.245, 0.205], WET = [0.066, 0.066, 0.043];
const KERB = 0.17; // how wide it is (m)

class Shape {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.i = [];
  }

  // Four corners in order around the face, `to`: the way it faces.
  quad(a, b, c, d, to, col, k = [1, 1, 1, 1]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1, turn = x * to[0] + y * to[1] + z * to[2] < 0, o = this.p.length / 3;
    if (turn) (x = -x), (y = -y), (z = -z);
    [a, b, c, d].forEach((v, q) => {
      this.p.push(v[0], v[1], v[2]);
      this.n.push(x / l, y / l, z / l);
      this.c.push(col[0] * k[q], col[1] * k[q], col[2] * k[q]);
    });
    if (turn) this.i.push(o, o + 2, o + 1, o, o + 3, o + 2);
    else this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  // A bar between two points: w wide, h high (its middle on the line).
  bar(a, b, w, h, col, under = true) {
    const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1, sx = (-dz / l) * w * 0.5, sz = (dx / l) * w * 0.5, k = h * 0.5;
    const P = (q, s, y) => [q[0] + sx * s, q[1] + y * k, q[2] + sz * s];
    this.quad(P(a, -1, 1), P(b, -1, 1), P(b, 1, 1), P(a, 1, 1), [0, 1, 0], col);
    if (under) this.quad(P(a, -1, -1), P(b, -1, -1), P(b, 1, -1), P(a, 1, -1), [0, -1, 0], col, [0.7, 0.7, 0.7, 0.7]);
    this.quad(P(a, 1, -1), P(b, 1, -1), P(b, 1, 1), P(a, 1, 1), [sx, 0, sz], col);
    this.quad(P(a, -1, -1), P(b, -1, -1), P(b, -1, 1), P(a, -1, 1), [-sx, 0, -sz], col);
  }

  // An upright box: middle of its foot, along (tx, tz), half lengths, height.
  post(x, y, z, tx, tz, hl, hw, h, col, dark = 1) {
    const P = (a, b, c) => [x + tx * a * hl - tz * b * hw, y + c * h, z + tz * a * hl + tx * b * hw], k = [dark, dark, 1, 1];
    this.quad(P(-1, 1, 0), P(1, 1, 0), P(1, 1, 1), P(-1, 1, 1), [-tz, 0, tx], col, k);
    this.quad(P(-1, -1, 0), P(1, -1, 0), P(1, -1, 1), P(-1, -1, 1), [tz, 0, -tx], col, k);
    this.quad(P(1, -1, 0), P(1, 1, 0), P(1, 1, 1), P(1, -1, 1), [tx, 0, tz], col, k);
    this.quad(P(-1, -1, 0), P(-1, 1, 0), P(-1, 1, 1), P(-1, -1, 1), [-tx, 0, -tz], col, k);
    this.quad(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), [0, 1, 0], col);
  }

  // The same box as a wall of dressed stone, from a little under the water (its
  // level: wy) up: blocks, each its own tone, dark at the joint under it, the
  // lowest ones wet and green. faces: which of its two wide sides are seen.
  wall(x, y, z, tx, tz, hl, hw, h, wy, rnd, faces = [-1, 1]) {
    const P = (a, b, c) => [x + tx * a * hl - tz * b * hw, y + c, z + tz * a * hl + tx * b * hw];
    const from = Math.min(h - 0.6, Math.max(0, wy == null ? h - 4 : wy - 0.8 - y)), n = Math.max(1, Math.round((h - from) / 0.55)), m = Math.max(1, Math.round((2 * hw) / 1.25));
    for (let r = 0; r < n; r++) {
      const c0 = from + ((h - from) * r) / n, c1 = from + ((h - from) * (r + 1)) / n, wet = wy == null ? 0 : Math.max(0, Math.min(1, 1.4 - (y + c0 - wy) * 1.6));
      const col = STONE.map((c, i) => c + (WET[i] - c) * wet), odd = (r & 1) / 2;
      const block = (p, q, u, v, to) => {
        const k = (0.74 + 0.36 * rnd()) * (r === n - 1 ? 0.8 : 1);
        this.quad(p, q, u, v, to, col, [0.62 * k, 0.62 * k, k, k]);
      };
      for (const s of faces) for (let j = -odd; j < m - 1e-6; j++) {
        const b0 = Math.max(-1, (2 * j) / m - 1), b1 = Math.min(1, (2 * (j + 1)) / m - 1);
        block(P(s, b0, c0), P(s, b1, c0), P(s, b1, c1), P(s, b0, c1), [tx * s, 0, tz * s]);
      }
      for (const s of [-1, 1]) block(P(-1, s, c0), P(1, s, c0), P(1, s, c1), P(-1, s, c1), [-tz * s, 0, tx * s]);
    }
    if (faces.length < 2) this.quad(P(-1, -1, h), P(1, -1, h), P(1, 1, h), P(-1, 1, h), [0, 1, 0], STONE);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// How far (x, z) is from the axis of a bridge.
export function axisGap(q, x, z) {
  const b = q.box;
  let d = 99;
  if (x < b[0] - 9 || x > b[2] + 9 || z < b[1] - 9 || z > b[3] + 9) return d;
  for (let s = q.a; s < q.b; s += 1.5) {
    const [px, pz] = q.at(s);
    d = Math.min(d, Math.hypot(px - x, pz - z));
  }
  return d;
}

// The same, beside it only: 99 beyond its ends, where its road lies on the
// ground again.
export function sideGap(q, x, z) {
  const b = q.box;
  let d = 99, by = 0;
  if (x < b[0] - 9 || x > b[2] + 9 || z < b[1] - 9 || z > b[3] + 9) return d;
  for (let s = q.a + 1; s < q.b - 1; s += 1.5) {
    const v = q.at(s), dx = x - v[0], dz = z - v[1], e = Math.hypot(dx, dz);
    if (e < d) (d = e), (by = Math.abs(dx * v[2] + dz * v[3]));
  }
  return by > 1.1 ? 99 : d;
}

// How high the ground may come under its deck at (x, z), or null beside it:
// 40 cm lower, but near the ends, where it comes up to the road.
export function deckAt(q, x, z) {
  const b = q.box, r = q.half + 0.9;
  if (x < b[0] - r || x > b[2] + r || z < b[1] - r || z > b[3] + r) return null;
  let d = r, y = null;
  for (let s = q.a; s < q.b + 0.4; s += 0.8) {
    const v = q.at(s), dx = x - v[0], dz = z - v[1], e = Math.hypot(dx, dz);
    if (e >= d) continue;
    d = e;
    const t = Math.max(0, Math.min(1, Math.min(s - q.a, q.b - s) / 3));
    y = Math.abs(dx * v[2] + dz * v[3]) > 0.6 ? null : v[4] - 0.4 * t * t * (3 - 2 * t);
  }
  return y;
}

// Is a triangle of the ground (a, b, c in P, from (ox, oz)) a bank rather than a
// road? Under a deck or right beside it, well below it, and steep or in the
// water: the map has a road there, it is on the bridge.
export function bankUnder(field, P, a, b, c, ox, oz) {
  const x = ox + (P[a] + P[b] + P[c]) / 3, y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, z = oz + (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
  for (const q of bridgesOf(field)) {
    const o = q.box, r = q.half + 5, w = q.water;
    if (x < o[0] - r || x > o[2] + r || z < o[1] - r || z > o[3] + r) continue;
    let d = r, h = -Infinity;
    for (let s = q.a; s <= q.b; s += 1) {
      const v = q.at(s), e = Math.hypot(v[0] - x, v[1] - z);
      if (e < d) (d = e), (h = v[4]);
    }
    if (h - y < 0.7) continue;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const up = Math.abs(uz * vx - ux * vz), side = Math.hypot(uy * vz - uz * vy, ux * vy - uy * vx);
    if (side > 0.17 * up) return true;
    const level = w.kind === 'l' ? lakeLevel(field, w) : w.flow ? riverY(w, x, z) : null;
    if (level != null && y < level + 0.1) return true;
  }
  return false;
}

function build(field, q, all) {
  // (no pavement nor railing across another road, or on another bridge)
  const free = (x, z) => {
    if (q.main ? field.roads && field.roads.gapAt(x, z) < 0.3 : (field.roadQuery(x, z, 12) || { d: 99 }).d < ROAD_HALF + 0.4) return false;
    return !all.some((o) => o !== q && axisGap(o, x, z) < o.half + (o.main ? 0.4 : 0.1));
  };
  const S = new Shape(), rnd = mulberry32(1 + Math.abs(Math.round(q.box[0] * 7 + q.box[1] * 13))), L = q.b - q.a, n = Math.max(2, Math.ceil(L / 2.4));
  const walk = q.main || q.half > 2.4 ? (q.main ? 1.35 : 0.7) : 0.25, e0 = q.half + (q.main ? 0.3 : 0), e1 = e0 + walk, out = e1 + 0.32;
  const thick = Math.min(1.7, 0.55 + L * 0.022), road = q.main ? -0.05 : 0;
  const o = q.at((q.a + q.b) / 2), O = [Math.round(o[0]), Math.round(o[1])];
  // (from the axis: across, up)
  const st = [];
  for (let i = 0; i <= n; i++) {
    const [x, z, tx, tz, y] = q.at(q.a + (L * i) / n), dirt = 0.86 + 0.2 * rnd();
    st.push({ x: x - O[0], z: z - O[1], tx, tz, y, dirt, P: (a, h) => [x - O[0] - tz * a, y + h, z - O[1] + tx * a] });
  }
  const paved = walk > 0.5, bands = q.main ? [] : [{ at: ACROSS.map((c) => c * (q.half + 0.02)).map((c) => [c, 0.045, Math.abs(c) - q.half - 0.3, c]), ok: () => true }];
  const ok = (v, s) => free(v.x + O[0] - v.tz * s * (e1 - 0.2), v.z + O[1] + v.tx * s * (e1 - 0.2));
  for (const v of st) v.ok = { [-1]: ok(v, -1), 1: ok(v, 1) };
  for (let i = 0; i < n; i++) {
    const a = st[i], b = st[i + 1], k = [a.dirt, b.dirt, b.dirt, a.dirt], up = [0, 1, 0];
    S.quad(a.P(-e0, road), b.P(-e0, road), b.P(e0, road), a.P(e0, road), up, GUTTER, k);
    for (const s of [-1, 1]) {
      const side = [-a.tz * s, 0, a.tx * s];
      if (!a.ok[s] || !b.ok[s]) continue;
      // the kerb, the pavement, the beam at the edge and its face, stained by the rain
      if (!paved) {
        S.quad(a.P(s * e0, road), b.P(s * e0, road), b.P(s * e0, 0.19), a.P(s * e0, 0.19), [-side[0], 0, -side[2]], CONCRETE, [0.6, 0.6, 1, 1]);
        S.quad(a.P(s * e0, 0.19), b.P(s * e0, 0.19), b.P(s * e1, 0.17), a.P(s * e1, 0.17), up, CONCRETE, [a.dirt * 0.8, b.dirt * 0.8, b.dirt * 0.74, a.dirt * 0.74]);
      } else for (const f of [0, 0.5]) {
        // (blocks, each its own tone, dark at their joints)
        const tone = 0.78 + 0.34 * rnd(), P = (g, w, h) => {
          const u = a.P(w, h), v = b.P(w, h);
          return u.map((c, i) => c + (v[i] - c) * g);
        };
        for (const [g0, g1, k0, k1] of [[0, 0.018, 0.5, 1], [0.018, 0.482, 1, 1], [0.482, 0.5, 1, 0.5]]) {
          const c0 = tone * k0, c1 = tone * k1, x = f + g0, y = f + g1;
          S.quad(P(x, s * e0, road), P(y, s * e0, road), P(y, s * e0, 0.19), P(x, s * e0, 0.19), [-side[0], 0, -side[2]], CONCRETE, [0.55 * c0, 0.55 * c1, c1, c0]);
          S.quad(P(x, s * e0, 0.19), P(y, s * e0, 0.19), P(y, s * (e0 + KERB), 0.19), P(x, s * (e0 + KERB), 0.19), up, CONCRETE, [c0, c1, 0.8 * c1, 0.8 * c0]);
        }
      }
      S.quad(a.P(s * e1, 0.17), b.P(s * e1, 0.17), b.P(s * e1, 0.3), a.P(s * e1, 0.3), [-side[0], 0, -side[2]], CONCRETE, [0.7, 0.7, 1, 1]);
      S.quad(a.P(s * e1, 0.3), b.P(s * e1, 0.3), b.P(s * out, 0.28), a.P(s * out, 0.28), up, CONCRETE, k);
      S.quad(a.P(s * out, 0.28), b.P(s * out, 0.28), b.P(s * out, -0.3), a.P(s * out, -0.3), side, CONCRETE, [1, 1, 0.72 * b.dirt, 0.72 * a.dirt]);
      S.quad(a.P(s * out, -0.3), b.P(s * out, -0.3), b.P(s * (out - 0.35), -0.42), a.P(s * (out - 0.35), -0.42), [0, -1, 0], CONCRETE, [0.4, 0.4, 0.35, 0.35]);
      S.quad(a.P(s * (out - 0.35), -0.42), b.P(s * (out - 0.35), -0.42), b.P(s * (out - 0.45), -thick), a.P(s * (out - 0.45), -thick), side, CONCRETE, [0.6, 0.6, 0.5, 0.5]);
      // the railing
      const r = s * (e1 + 0.16);
      S.bar(a.P(r, 1.32), b.P(r, 1.32), 0.07, 0.055, STEEL);
      for (const h of [0.55, 0.8, 1.05]) S.bar(a.P(r, h), b.P(r, h), 0.03, 0.03, STEEL, false);
      const f = a.P(r, 0.27);
      S.post(f[0], f[1], f[2], a.tx, a.tz, 0.03, 0.03, 1.05, STEEL);
      if (i === n - 1 || !st[i + 2].ok[s]) {
        const g = b.P(r, 0.27);
        S.post(g[0], g[1], g[2], b.tx, b.tz, 0.03, 0.03, 1.05, STEEL);
      }
    }
    S.quad(a.P(-out + 0.45, -thick), b.P(-out + 0.45, -thick), b.P(out - 0.45, -thick), a.P(out - 0.45, -thick), [0, -1, 0], CONCRETE, [0.42, 0.42, 0.42, 0.42]);
  }
  for (const [v, d] of [[st[0], -1], [st[n], 1]]) for (const s of [-1, 1]) {
    if (v.ok[s]) S.quad(v.P(s * e0, road), v.P(s * out, road), v.P(s * out, 0.28), v.P(s * e0, 0.19), [v.tx * d, 0, v.tz * d], CONCRETE, [0.55, 0.55, 0.95, 0.95]);
  }
  // (their pavements: sand stays along the beam. Never nearer than that to an
  // edge: it would fray, and there is nothing under it)
  if (paved) for (const s of [-1, 1]) {
    const at = [[0, 0.19, -0.95], [0.5, 0.18, -0.8], [1, 0.17, -0.55]].map(([c, h, e]) => [s * (e0 + KERB + (walk - KERB) * c), h, e, s * (1 + (walk - KERB) * c)]);
    bands.push({ at: s < 0 ? at.reverse() : at, ok: (i) => st[i - 1].ok[s] && st[i].ok[s] });
    // (on the route, an older layer shows where the edge of the road is worn)
    const old = [[s * (e0 - 1), road + 0.015, -1.1, s], [s * e0, road + 0.015, -0.6, 2 * s]];
    if (q.main && s !== q.side) bands.push({ at: s < 0 ? old.reverse() : old, ok: () => true });
  }
  // the walls at both ends, and the piers (under the whole of a deck that the road
  // of the map makes wider on one side; down to the bed, however high it is)
  const far = q.wing ? q.reach + 1 : 0, half = q.wing ? (out + Math.max(out, far)) / 2 : out, mid = q.wing ? q.side * (half - out) : 0;
  const top = q.at((q.a + q.b) / 2)[4], deep = Math.max(9, q.level == null ? 9 : top - q.level + 3);
  for (const i of [0, n]) {
    const a = st[i], d = i ? 1 : -1;
    if (!q.of) S.wall(a.x + a.tx * d * 0.35 - a.tz * mid, a.y - 5, a.z + a.tz * d * 0.35 + a.tx * mid, a.tx, a.tz, 0.55, half - 0.1, 4.55, q.level, rnd, [-d]);
  }
  const piers = q.of ? 0 : L > 26 ? Math.max(1, Math.round(L / 27) - 1) : 0;
  for (let k = 1; k <= piers; k++) {
    const [x, z, tx, tz, y] = q.at(q.a + (L * k) / (piers + 1));
    S.wall(x - O[0] - tz * mid, y - thick - deep, z - O[1] + tx * mid, tx, tz, 0.55, Math.max(0.6, half - 1.1), deep + 0.05, q.level, rnd);
  }
  return { g: S.geometry(), O, top: asphalt(O, st, L, bands) };
}

// The asphalt of the pavements and, on a bridge that is not on the route, of the
// road: laid with the very same matter (see buildRoad in road.js), without lines.
// bands: [{ at: [[across, up, metres to the edge, across on a road]], ok }]
const ACROSS = [-1, -0.86, -0.5, 0, 0.5, 0.86, 1];
function asphalt(O, st, L, bands) {
  const pos = [], nor = [], rd = [], gr = [], idx = [], gx = Math.floor(O[0] / 250) * 250, gz = Math.floor(O[1] / 250) * 250;
  for (const { at, ok } of bands) {
    const Q = at.length, o = pos.length / 3;
    st.forEach((v, i) => {
      for (const [c, h, e, y] of at) {
        const P = v.P(c, h);
        pos.push(...P);
        nor.push(0, 1, 0);
        rd.push(e, y, (L * i) / (st.length - 1), 0.45);
        gr.push(P[0] + O[0] - gx, P[2] + O[1] - gz);
      }
      if (i && ok(i)) for (let c = 1, b = o + (i - 1) * Q; c < Q; c++) idx.push(b + c - 1, b + c, b + Q + c - 1, b + c, b + Q + c, b + Q + c - 1);
    });
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry(), set = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
  set('position', pos, 3);
  set('normal', nor, 3);
  set('aRoad', rd, 4);
  set('aGround', gr, 2);
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

let shared = null;
lastingMaterials(() => [shared]);
// (the very same material as the posts of the road: nothing more to compile)
export const postMaterial = () => (shared ??= withCloudShadow(new THREE.MeshLambertMaterial({ vertexColors: true }), 'post'));
const one = (g) => {
  const m = new THREE.InstancedMesh(g, postMaterial(), 1);
  m.setMatrixAt(0, new THREE.Matrix4());
  m.castShadow = m.receiveShadow = true;
  return m;
};

// All the bridges, laid in this group. (a job)
export function* layBridges(group, field) {
  const list = yield* bridgesJob(field);
  let road = null;
  for (const q of list) {
    yield;
    // (the water passes under those of the other roads too)
    if (q.water) {
      const [x, z] = q.at((q.a + q.b) / 2), w = q.water;
      if (w.kind !== 'l') yield* riverShape(field, w);
      yield;
      const y = w.kind === 'l' ? lakeLevel(field, w) : w.flow ? riverY(w, x, z) : null;
      if ((q.level = y) != null && !q.of) q.up = Math.max(0, y + 1.5 - q.at((q.a + q.b) / 2)[4]);
    }
    const { g, O, top } = build(field, q, list), m = one(g);
    m.position.set(O[0], 0, O[1]);
    group.add(m);
    // (it lies well above what is under it, it needs no offset: seen from the
    // side at its own height, it came through the beam in a row of dots)
    if (top) {
      const t = new THREE.Mesh(top, (road ??= Object.assign(routeMaterial(ROAD_HALF), { polygonOffset: false })));
      t.position.set(O[0], 0, O[1]);
      t.receiveShadow = true;
      t.renderOrder = -1.5;
      group.add(t);
    }
  }
}

export function bridgeSample() {
  const S = new Shape();
  S.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], CONCRETE);
  return one(S.geometry());
}
