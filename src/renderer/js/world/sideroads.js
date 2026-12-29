// The other roads around the route, from the IGN BD TOPO (France), exactly
// where they are. All the asphalt (theirs, the route's, the rings of the
// roundabouts) is ONE shape: for each tile of the ground a picture says how
// far its edge is, with rounded corners where roads meet, and a second one
// gives each road its own frame (along, across) for its wear and its lines.
// They are drawn on the triangles of the ground they cross (ways). And the
// roundabouts: their ring, the raised island in the middle, and the route
// itself put back on the ring (a GPS track cuts across the island).
import * as THREE from 'three';
import { onceSent } from './sent.js';
import { lent, given } from './lent.js';
import { atOnce } from './slices.js';
import { wayMaterial, WEAR_LEN, ASPHALT as TONE } from './roadsurface.js';
import { bankUnder } from './bridges.js';
import { LAYER_GROUND } from './blades.js';
import { ROAD_HALF } from './terrain.js';
import { wider } from './lanes.js';
import { atRing } from './turnback.js';

const MARGIN = 4; // metres of distance field around a road (shoulder, edge)
const REACH = MARGIN + 1.5; // (measured a little further, for the corners)
const LAT = 1.2; // across a road: 1 at its edge, known up to there
const ROUTE = -1, NONE = -2; // (groups: the others are 0, 1, 2...)

// Two roads meet: the corner between them is filled, rounded (d1, d2: metres
// to the edge of each; k: how far from the corner the curve begins). Well
// inside the asphalt it is only the nearer of the two.
const corner = (d1, d2, k) => {
  const h = k - Math.abs(d1 - d2), m = Math.min(d1, d2);
  return h > 0 && m > -2 ? m - ((h * h) / (4 * k)) * Math.min(1, 1 + m / 2) : m;
};
const FILLET = 4.6, FLARE = 7; // (wider on a roundabout)
const GRID = 5; // (m, the squares of the ground: see _make in terrain.js)
const square = (x, z) => (Math.floor(x / 12) + 2e6) * 4e6 + Math.floor(z / 12) + 2e6; // (those of the shelves)
const nodeKey = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2); // (where roads end)
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// How many lanes a road with lines has (0 to 4), in the picture of the islands: all
// of these are further from one than what is drawn of it (see sideRoadGLSL).
const LANES = [255, 235, 255, 214, 186];
const ASPHALT = new Set([1, 2, 3, 4, 5, 8]);

// How high the ground may be beside the route (road: { d, y }, see roadQuery). It
// is drawn on a grid of 5 m: under a steep bank its triangles came through the
// edge of the asphalt. It stays low for a few metres, the bank rises behind.
export function bankTop(road) {
  const q = road.d - ROAD_HALF - 0.6, top = q < 7 ? (road.own ?? road.y) - 0.3 + 1.7 / (7.1 - Math.max(0, q)) : Infinity;
  // (another leg of the road, below: as far from it, and no nearer to this one)
  const q2 = road.d2 - ROAD_HALF - 0.6;
  return q2 < 7 && road.y2 < road.own ? Math.min(top, road.y2 - 0.3 + 1.7 / (7.1 - Math.max(0, q2)) + 60 * Math.max(0, 6 - road.d)) : top;
}

// Roundabouts: the BD TOPO ring segments, joined, as circles.
// (a job, see slices.js)
export function* findRoundabouts(roads) {
  const rings = roads.filter((r) => r.kind === 3 && r.level === 0);
  if (!rings.length) return [];
  // join the segments that touch (union-find on the end points)
  const parent = rings.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const ends = rings.map((r) => [[r.pts[0], r.pts[1]], [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]]]);
  for (let a = 0; a < rings.length; a++) {
    if (a % 16 === 0) yield;
    for (let b = a + 1; b < rings.length; b++) {
      let near = false;
      for (const p of ends[a]) for (const q of ends[b]) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 3) near = true;
      if (near) parent[find(a)] = find(b);
    }
  }
  const groups = new Map();
  rings.forEach((r, i) => {
    const k = find(i);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  const out = [];
  for (const list of groups.values()) {
    const P = [];
    let w = 0;
    for (const r of list) {
      for (let k = 0; k < r.pts.length; k += 2) P.push([r.pts[k], r.pts[k + 1]]);
      w = Math.max(w, r.width);
    }
    if (P.length < 4) continue;
    let cx = 0, cz = 0;
    for (const p of P) {
      cx += p[0];
      cz += p[1];
    }
    cx /= P.length;
    cz /= P.length;
    const rs = P.map((p) => Math.hypot(p[0] - cx, p[1] - cz)).sort((a, b) => a - b);
    const R = rs[rs.length >> 1];
    if (R < 4 || R > 70 || (rs[rs.length - 1] - rs[0]) / R > 0.45) continue;
    // a closed ring: no big gap in the angles around the centre
    const ang = P.map((p) => Math.atan2(p[1] - cz, p[0] - cx)).sort((a, b) => a - b);
    let gap = ang[0] + Math.PI * 2 - ang[ang.length - 1];
    for (let k = 1; k < ang.length; k++) gap = Math.max(gap, ang[k] - ang[k - 1]);
    if (gap > 1.2) continue;
    out.push({ x: cx, z: cz, r: R, width: Math.max(5.5, Math.min(9, w || 7)) });
  }
  return out;
}

// The route goes round the ring (anticlockwise seen from above, as in
// France) instead of cutting across the island. Only the drawn path moves:
// distances, altitudes and slopes stay those of the route.
export function snapRouteToRoundabouts(route, rounds, ribbonHalf = 0) {
  const X = route.x, Z = route.z, n = route.n, ds = route.ds;
  let moved = 0;
  route.onRing = new Uint8Array(n);
  route.ringId = new Int16Array(n).fill(-1);
  route.rings = rounds;
  for (const [ri, rb] of rounds.entries()) {
    // the ring as wide as the route's ribbon at least, its inner edge on
    // the island: the route rides it without covering the island
    rb.ri = rb.r - rb.width / 2;
    rb.ringHalf = Math.max(rb.width / 2, ribbonHalf);
    rb.ringR = rb.ri + rb.ringHalf;
    const zone = rb.r + rb.width / 2 + 5;
    let i = 0;
    while (i < n) {
      if (Math.abs(X[i] - rb.x) >= zone || Math.hypot(X[i] - rb.x, Z[i] - rb.z) >= zone) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && Math.hypot(X[j + 1] - rb.x, Z[j + 1] - rb.z) < zone) j++;
      // angle measured anticlockwise on the map (x east, z south)
      const th = (k) => Math.atan2(-(Z[k] - rb.z), X[k] - rb.x);
      const a0 = th(i), a1 = th(j);
      let da = a1 - a0;
      while (da <= 0.05) da += Math.PI * 2;
      if (da > Math.PI * 2 - 0.05) da = Math.PI * 2;
      const steps = j - i;
      // nothing to do for a route that only brushes the ring
      if (steps >= 1) {
        const R = rb.ringR;
        const pts = [];
        for (let k = i; k <= j; k++) {
          const f = steps ? (k - i) / steps : 0;
          const a = a0 + da * f;
          pts.push([rb.x + Math.cos(a) * R, rb.z - Math.sin(a) * R]);
        }
        // approach and exit: drawn straight from the road to the ring
        const lead = Math.max(2, Math.round(20 / ds));
        const i0 = Math.max(0, i - lead), j1 = Math.min(n - 1, j + lead);
        const sx = X[i0], sz = Z[i0], ex = X[j1], ez = Z[j1];
        for (let k = i; k <= j; k++) {
          X[k] = pts[k - i][0];
          Z[k] = pts[k - i][1];
          route.onRing[k] = 1;
          route.ringId[k] = ri;
        }
        for (let k = i0 + 1; k < i; k++) {
          const f = (k - i0) / (i - i0);
          X[k] = sx + (X[i] - sx) * f;
          Z[k] = sz + (Z[i] - sz) * f;
        }
        for (let k = j + 1; k < j1; k++) {
          const f = (k - j) / (j1 - j);
          X[k] = X[j] + (ex - X[j]) * f;
          Z[k] = Z[j] + (ez - Z[j]) * f;
        }
        for (let k = Math.max(0, i0 - 1); k <= Math.min(n - 1, j1 + 1); k++) {
          const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
          const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1;
          route.tx[k] = dx / l;
          route.tz[k] = dz / l;
        }
        rb.onRoute = true;
        moved++;
      }
      i = j + 1;
    }
  }
  return moved;
}

// How many houses a building stands for: flats, a hotel, a row of shops (1 to 5;
// a hall and a barn: 1).
const bulks = new WeakMap();
function bulk(h) {
  let w = bulks.get(h);
  if (w === undefined) {
    const P = h.pts, n = P.length;
    let s = 0;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) s += P[j] * P[i + 1] - P[i] * P[j + 1];
    w = h.use === 'I' || h.use === 'A' || h.nat === 'i' ? 1 : Math.min(5, 1 + (Math.max(0, Math.abs(s) / 2 - 160) / 260) * (h.wall >= 9 ? 1.4 : 0.8));
    bulks.set(h, w);
  }
  return w;
}

export class SideRoads {
  /**
   * @param {object[]} roads  geo.roads (local x,z)
   * @param {object} field    TerrainField (distance to the route)
   * @param {number} roadHalf half width of the route's asphalt
   */
  // (slowly: the work is left to who asked for it, see `job`)
  constructor(roads, field, roadHalf, rounds = [], slowly = false) {
    this.field = field;
    this.cell = 125;
    this.grid = new Map(); // "i,j" -> segments
    this.count = 0;
    this.rounds = rounds;
    this.roadHalf = roadHalf;
    this.raised = new Map(); // (see _raised)
    this.junctions = []; // where a road joins the route: {x, z, half}
    this.job = this._build(roads);
    if (!slowly) atOnce(this.job);
  }

  // (a job, see slices.js)
  *_build(roads) {
    const { field, roadHalf, rounds } = this;
    const runs = [], nodes = new Map();
    let some = 0;
    for (const r of roads) {
      if (++some % 100 === 0) yield;
      if (r.level < 0 || r.pts.length < 4) continue;
      for (const k of [nodeKey(r.pts[0], r.pts[1]), nodeKey(r.pts[r.pts.length - 2], r.pts[r.pts.length - 1])]) nodes.set(k, (nodes.get(k) || 0) + 1);
      // only around the route (the near ground, 1.3 km): further away the
      // aerial photo shows them
      let near = false;
      for (let k = 0; k < r.pts.length && !near; k += 2) near = field._bilinear(field.dist, r.pts[k], r.pts[k + 1]) < 1600;
      if (!near) continue;
      yield;
      const half = Math.max(1, r.width / 2), asphalt = ASPHALT.has(r.kind);
      const edge = (r.kind <= 2 || r.kind === 4 || r.kind === 5) && r.width >= 5.4 ? r.lanes || 2 : 0;
      for (const run of this._clip(r.pts, half, roadHalf)) for (const part of this._passable(run)) runs.push({ pts: part, half, asphalt, gravel: r.kind === 6, edge, up: r.level > 0 });
    }
    yield* this._lead(runs, nodes);
    for (const r of runs) if (!r.up) this._shelve(r);
    yield;
    yield* this._chain(runs);
    // the route itself, for the corners it makes with them
    const R = field.route;
    for (let i = 0; i + 1 < R.n; i++) {
      if (i % 512 === 0) yield;
      this._add({ ax: R.x[i], az: R.z[i], bx: R.x[i + 1], bz: R.z[i + 1], ha: roadHalf + wider(R, i), hb: roadHalf + wider(R, i + 1), asphalt: true, gravel: false, edge: 0, s: 0, group: ROUTE });
    }
    // the rings of the roundabouts, as circles (the BD TOPO ring is coarse)
    rounds.forEach((rb, k) => {
      rb.group = 1e6 + k;
      rb.R = rb.ringR || rb.r;
      rb.hw = rb.ringHalf || rb.width / 2;
    });
    yield;
    this._pads();
  }

  // The BD TOPO has the road being ridden a few metres off the GPS track: a
  // road that joins it there would end short of the route. Such an end (of a
  // crossing whose other roads are the route) is led on to the asphalt.
  *_lead(runs, nodes) {
    const seen = new Map();
    let some = 0;
    for (const r of runs) {
      if (++some % 256 === 0) yield;
      for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) seen.set(nodeKey(p[0], p[1]), (seen.get(nodeKey(p[0], p[1])) || 0) + 1);
    }
    const inner = this.roadHalf - 0.6;
    for (const r of runs) for (const e of [0, 1]) {
      if (++some % 64 === 0) yield;
      const P = r.pts, n = P.length, p = P[e ? n - 1 : 0], q = P[e ? Math.max(0, n - 4) : Math.min(3, n - 1)], k = nodeKey(p[0], p[1]);
      if (!((nodes.get(k) || 0) > 1) || seen.get(k) > 1 || p[2] < 0.5) continue;
      const at = this._nearest(p[0], p[1], 15);
      if (!at || at.d <= inner) continue;
      // straight on, unless that is a long way round
      let dx = p[0] - q[0], dz = p[1] - q[1], l = Math.hypot(dx, dz) || 1, far = Infinity;
      dx /= l;
      dz /= l;
      for (let s = 1; s < at.raw * 1.7; s++) {
        const w = this._nearest(p[0] + dx * s, p[1] + dz * s, 15);
        if (w && w.d <= inner) {
          far = s;
          break;
        }
      }
      if (far === Infinity) {
        dx = (at.x - p[0]) / at.raw;
        dz = (at.z - p[1]) / at.raw;
        far = at.d - inner;
      }
      const add = [];
      for (let s = Math.min(2, far); ; s = Math.min(far, s + 2)) {
        add.push([p[0] + dx * s, p[1] + dz * s, r.half]);
        if (s >= far) break;
      }
      if (e) P.push(...add);
      else P.unshift(...add.reverse());
      const end = P[e ? P.length - 1 : 0];
      this.junctions.push({ x: end[0], z: end[1], half: r.half, dx, dz });
    }
  }

  // The nearest point of the route, within R metres (d: as if it had its usual
  // width there, raw: as it is).
  _nearest(x, z, R) {
    const f = this.field, r = f.route, C = f.cell, m = Math.ceil(R / C);
    let best = R * R, out = null;
    for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) for (const i of f.idx.get(f.key(Math.floor(x / C) + a, Math.floor(z / C) + b)) || []) {
      const vx = r.x[i + 1] - r.x[i], vz = r.z[i + 1] - r.z[i], t = Math.max(0, Math.min(1, ((x - r.x[i]) * vx + (z - r.z[i]) * vz) / (vx * vx + vz * vz || 1e-9)));
      const px = r.x[i] + vx * t, pz = r.z[i] + vz * t, d = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (d < best) {
        best = d;
        out = { x: px, z: pz, i };
      }
    }
    if (out) out.d = Math.max(0, (out.raw = Math.sqrt(best)) - wider(r, out.i));
    return out;
  }

  // A road is cut in many pieces in the BD TOPO: those that go on straight are
  // one road (one frame all along: its wear and its dashes run on; and no
  // rounded corner in the middle of it).
  *_chain(runs) {
    const ends = new Map(), key = (p) => nodeKey(p[0], p[1]);
    for (const [i, r] of runs.entries()) {
      if (i % 128 === 0) yield;
      const P = r.pts, n = P.length;
      r.link = [null, null];
      [[P[0], P[Math.min(2, n - 1)]], [P[n - 1], P[Math.max(0, n - 3)]]].forEach(([p, q], e) => {
        const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, k = key(p);
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push({ i, e, dx: (p[0] - q[0]) / l, dz: (p[1] - q[1]) / l });
      });
    }
    let some = 0;
    for (const list of ends.values()) {
      if (some++ % 256 === 0) yield;
      const pairs = [];
      for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
        const A = list[a], B = list[b], c = -(A.dx * B.dx + A.dz * B.dz);
        if (A.i !== B.i && c > 0.6 && runs[A.i].asphalt === runs[B.i].asphalt) pairs.push([c - 0.15 * Math.abs(runs[A.i].half - runs[B.i].half), A, B]);
      }
      pairs.sort((a, b) => b[0] - a[0]);
      for (const [, A, B] of pairs) {
        if (runs[A.i].link[A.e] || runs[B.i].link[B.e]) continue;
        runs[A.i].link[A.e] = B;
        runs[B.i].link[B.e] = A;
      }
    }
    let group = 0;
    for (const start of [...runs.keys()]) {
      if (runs[start].done) continue;
      yield;
      // back to one of its ends, then all along
      let i = start, e = 0;
      for (let k = 0; k < runs.length && runs[i].link[e]; k++) {
        const L = runs[i].link[e];
        if (L.i === start) break;
        i = L.i;
        e = 1 - L.e;
      }
      let s = 0, last = null;
      while (i != null && !runs[i].done) {
        const r = runs[i];
        r.done = true;
        const P = e ? r.pts.slice().reverse() : r.pts, L = r.link[1 - e], next = L && !runs[L.i].done ? runs[L.i].half : null;
        // (its width changes over a few metres, not at once)
        const w = P.map((p, k) => {
          let h = p[2];
          if (last != null) h += ((last - r.half) / 2) * Math.max(0, 1 - k / 4);
          if (next != null) h += ((next - r.half) / 2) * Math.max(0, 1 - (P.length - 1 - k) / 4);
          return Math.max(0.05, h);
        });
        for (let k = 0, n; k + 1 < P.length; k = n) {
          n = k + 1;
          let vx = P[n][0] - P[k][0], vz = P[n][1] - P[k][1], l = Math.hypot(vx, vz);
          if (l < 1e-3) continue;
          // (one piece as long as it goes straight on, as wide: the points are 2 m
          // apart, and all that is computed from the roads goes through the pieces)
          const dx = vx / l, dz = vz / l;
          while (n + 1 < P.length && l < 28 && w[n] === w[k] && w[n + 1] === w[k]) {
            vx = P[n + 1][0] - P[k][0];
            vz = P[n + 1][1] - P[k][1];
            const on = vx * dx + vz * dz;
            if (on <= l || Math.abs(vx * dz - vz * dx) > 0.004) break;
            l = on;
            n++;
          }
          this._add({ ax: P[k][0], az: P[k][1], bx: P[n][0], bz: P[n][1], ha: w[k], hb: w[n], asphalt: r.asphalt, gravel: r.gravel, edge: r.edge, s, group });
          s += l;
        }
        last = r.half;
        i = L ? L.i : null;
        e = L ? L.e : 0;
      }
      group++;
    }
  }

  // The parts of a road that are not the route itself (BD TOPO has the road
  // being ridden too, a few metres off the GPS track): kept where the road
  // is clear of the route's asphalt, and stretched up to its edge where it
  // joins it, so that the junction is closed. A road that leaves the route
  // at a slight angle (the other lane, at a roundabout) comes out of its side;
  // one that never quite reaches it starts as a point.
  // Returns runs of [x, z, half width].
  _clip(pts, half, roadHalf) {
    const f = this.field;
    const dense = [];
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], az = pts[k + 1], bx = pts[k + 2], bz = pts[k + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let s = 0; s < n; s++) dense.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n]);
    }
    dense.push([pts[pts.length - 2], pts[pts.length - 1]]);
    const clear = roadHalf + half + 1.5, N = dense.length;
    const d = dense.map(([x, z]) => {
      const q = f.roadQuery(x, z, clear + 2);
      return q && Number.isFinite(q.d) ? q.d : Infinity;
    });
    const reach = Math.ceil((clear + 6) / 2); // at most this many 2 m steps toward the route
    // the way from the clear point next to k (outside the run) to the route
    const join = (k, dir) => {
      const way = [];
      if (k < 0 || k >= N) return way;
      let e = k;
      for (let n = 0; n < 3 && e + dir >= 0 && e + dir < N; n++) e += dir;
      const steep = e !== k && (d[k] - d[e]) / (2 * Math.abs(e - k)) > 0.45;
      const end = steep ? roadHalf - 0.6 : Math.max(0.5, roadHalf - half);
      let b = k;
      for (; b >= 0 && b < N && way.length < (steep ? reach : 14) && d[b] > end; b += dir) way.push([dense[b][0], dense[b][1], half]);
      const there = b >= 0 && b < N && d[b] <= end;
      if (steep) {
        if (there && way.length) {
          const p = way[way.length - 1], q = way[Math.max(0, way.length - 3)], l = Math.hypot(p[0] - q[0], p[1] - q[1]);
          this.junctions.push({ x: p[0], z: p[1], half, dx: l ? (p[0] - q[0]) / l : 0, dz: l ? (p[1] - q[1]) / l : 0 });
        }
      } else if (there || way.length >= 14) {
        // (where it begins its far edge is the route's own)
        const w1 = there && way.length ? Math.max(0.05, Math.min(half, roadHalf - d[b - dir])) : 0.05;
        way.forEach((p, i) => (p[2] = half + ((w1 - half) * (i + 1)) / way.length));
      }
      return way;
    };
    const runs = [];
    let cur = null, len = 0, cut = false;
    // (a short bulge of the road being ridden is not another road)
    const close = (joined) => {
      if (cur && cur.length >= 2 && !(joined && cut && len < 12)) runs.push(cur);
      cur = null;
    };
    for (let k = 0; k < N; k++) {
      if (d[k] >= clear) {
        if (!cur) {
          cur = join(k - 1, -1).reverse();
          cut = cur.length > 0;
          len = 0;
        }
        cur.push([dense[k][0], dense[k][1], half]);
        len++;
      } else if (cur) {
        for (const p of join(k, 1)) cur.push(p);
        close(true);
      }
    }
    close(false);
    return runs;
  }

  // A road that passes over or under the route, or that would go straight up
  // the wall beside it (far steeper than any road: more than 55 %), is not drawn
  // there, nor what is left of it at the edge of the route. (run: [x, z, half])
  _passable(run) {
    const f = this.field, N = run.length;
    if (!f.geo || N < 4) return [run];
    // (flat land, nearly always: nothing more to look at)
    const nat = run.map(([x, z]) => {
      const g = f._bilinear(f.dist, x, z) < 60 ? f.geo.elevation(x, z) : null;
      return g == null || Number.isNaN(g) ? null : g + f.shift(x, z);
    });
    if (!nat.some((g, k) => g != null && Math.abs(g - f._bilinear(f.base, run[k][0], run[k][1])) > 4)) return [run];
    // (30 % where the land beside the route is not at the height of the route)
    let most = 0.55;
    const h = run.map(([x, z], k) => {
      const q = nat[k] == null ? null : f.roadQuery(x, z, 45);
      if (q && q.d < 12 && Math.abs(nat[k] - q.y) > 8) most = 0.3;
      return q && q.y + (nat[k] - q.y) * smooth(this.roadHalf + 0.9, this.roadHalf + 26, q.d);
    });
    const steep = run.map((p, k) => {
      const a = Math.max(0, k - 2), b = Math.min(N - 1, k + 2);
      return h[a] != null && h[b] != null && Math.abs(h[b] - h[a]) > most * Math.max(4, Math.hypot(run[b][0] - run[a][0], run[b][1] - run[a][1]));
    });
    if (!steep.includes(true)) return [run];
    const out = [];
    let first = false, end = false; // (its two ends are still there)
    for (let a = 0, b; a < N; a = b + 1) {
      for (b = a; b < N && !steep[b]; b++);
      if (b - a > 14) {
        const part = run.slice(a, b), last = part.length - 1;
        // (it ends in a point)
        for (let k = 0; k < 4; k++) {
          if (a > 0) part[k] = [part[k][0], part[k][1], Math.min(part[k][2], 0.05 + 0.24 * k * part[k][2])];
          if (b < N) part[last - k] = [part[last - k][0], part[last - k][1], Math.min(part[last - k][2], 0.05 + 0.24 * k * part[last - k][2])];
        }
        out.push(part);
        if (a === 0) first = true;
        if (b === N) end = true;
      }
      while (b + 1 < N && steep[b + 1]) b++;
    }
    const at = (j, p) => j.x === p[0] && j.z === p[1];
    this.junctions = this.junctions.filter((j) => (first || !at(j, run[0])) && (end || !at(j, run[N - 1])));
    return out;
  }

  _add(g) {
    this._fine = null;
    const C = this.cell, m = Math.max(g.ha, g.hb) + REACH;
    const i0 = Math.floor((Math.min(g.ax, g.bx) - m) / C), i1 = Math.floor((Math.max(g.ax, g.bx) + m) / C);
    const j0 = Math.floor((Math.min(g.az, g.bz) - m) / C), j1 = Math.floor((Math.max(g.az, g.bz) + m) / C);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = i + ',' + j;
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(g);
      }
    }
    if (g.group !== ROUTE) this.count++;
  }

  // The two roads nearest to a point (their asphalt), the route left out.
  // (asked thousands of times at the loading, among hundreds of pieces in a
  // town: no root for those further than both)
  _two(x, z) {
    const O = this._o || (this._o = { d1: 0, d2: 0, g1: 0, inside: false });
    let d1 = 99, d2 = 99, g1 = NONE;
    const { list, rounds } = this._few(x, z), n = list.length;
    for (let k = 0; k < n; k++) {
      const g = list[k];
      const vx = g.bx - g.ax, vz = g.bz - g.az, wx = x - g.ax, wz = z - g.az, u = (wx * vx + wz * vz) / (vx * vx + vz * vz), t = u > 0 ? (u < 1 ? u : 1) : 0;
      const dx = wx - vx * t, dz = wz - vz * t, half = g.ha + (g.hb - g.ha) * t, q = dx * dx + dz * dz, far = d2 + half;
      if (far <= 0 || q >= far * far) continue;
      const d = Math.sqrt(q) - half;
      if (g.group === g1) d1 = Math.min(d1, d);
      else if (d < d1) {
        d2 = d1;
        d1 = d;
        g1 = g.group;
      } else d2 = d;
    }
    O.inside = false;
    for (let k = 0; k < rounds.length; k++) {
      const rb = rounds[k];
      const dx = x - rb.x, dz = z - rb.z, far = rb.R + 20;
      if (dx > far || dx < -far || dz > far || dz < -far) continue;
      const q = Math.sqrt(dx * dx + dz * dz), d = q - rb.R - rb.hw;
      if (q < rb.R) {
        // (from the middle of a ring inward there is nothing else)
        d1 = rb.R - q - rb.hw;
        d2 = 99;
        g1 = rb.group;
        O.inside = true;
      } else if (q >= far) continue;
      else if (rb.group === g1) d1 = Math.min(d1, d);
      else if (d < d1) {
        d2 = d1;
        d1 = d;
        g1 = rb.group;
      } else if (d < d2) d2 = d;
    }
    O.d1 = d1;
    O.d2 = d2;
    O.g1 = g1;
    return O;
  }

  // The lines where one gives way (half a metre wide, dotted), across the
  // lane that comes in: around the roundabouts, and where a road wide enough
  // joins the route. Strips of points [x, y, z, metres from the middle of the
  // line, metres along it], two by two.
  // (a job, see slices.js)
  *marks() {
    const R = this.field.route, out = [], W = 0.4, beside = 0.9; // (all of it off the route)
    // (on the ground; road.js lays them on the route where it is under them)
    const top = (x, z) => this.field.height(x, z) + 0.04;
    // from: the place (s metres along the line, r across) -> [x, z]; as long
    // as there is asphalt
    const strip = (at, most) => {
      let end = 0;
      while (end < most) {
        const [x, z] = at(end + 0.25, 0), n = this._nearest(x, z, 12);
        if (this.edgeAt(x, z, n ? n.d - this.roadHalf : 99) > -0.3) break;
        end += 0.25;
      }
      if (end < 1.2) return;
      // (in two halves: it is bent in its middle)
      for (const half of [[-W, 0], [0, W]]) {
        const P = [];
        for (let s = 0; s <= end + 1e-6; s += 0.25) for (const r of half) {
          const [x, z] = at(s, r);
          P.push([x, top(x, z), z, r, s]);
        }
        out.push(P);
      }
    };
    for (const rb of this.rounds) {
      if (!rb.onRoute) continue;
      yield;
      // who comes in: the crossings of its outer circle
      const Ro = rb.R + rb.hw + 0.3, come = [];
      const cross = (ax, az, bx, bz, half) => {
        const qa = Math.hypot(ax - rb.x, az - rb.z) - Ro, qb = Math.hypot(bx - rb.x, bz - rb.z) - Ro;
        if (qa * qb > 0 || qa === qb) return;
        const t = qa / (qa - qb), x = ax + (bx - ax) * t, z = az + (bz - az) * t, a = Math.atan2(z - rb.z, x - rb.x);
        if (come.some((c) => Math.abs(Math.atan2(Math.sin(c.a - a), Math.cos(c.a - a))) * Ro < c.half + half - 1)) return;
        come.push({ a, half });
      };
      for (let i = 0; i + 1 < R.n; i++) if (Math.abs(R.x[i] - rb.x) < Ro + 9 && Math.abs(R.z[i] - rb.z) < Ro + 9) cross(R.x[i], R.z[i], R.x[i + 1], R.z[i + 1], this.roadHalf);
      const seen = new Set();
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const g of this.grid.get(Math.floor(rb.x / this.cell + i * 0.5) + ',' + Math.floor(rb.z / this.cell + j * 0.5)) || []) {
        if (seen.has(g) || !g.asphalt || g.group === ROUTE || g.ha < 2) continue;
        seen.add(g);
        const n = Math.ceil(Math.hypot(g.bx - g.ax, g.bz - g.az) / 2), vx = (g.bx - g.ax) / n, vz = (g.bz - g.az) / n;
        for (let k = 0; k < n; k++) cross(g.ax + vx * k, g.az + vz * k, g.ax + vx * (k + 1), g.az + vz * (k + 1), g.ha);
      }
      // (coming in, one keeps to the right: anticlockwise from there)
      yield;
      for (const c of come) strip((s, r) => {
        const a = c.a - (s + 0.1) / Ro;
        return [rb.x + Math.cos(a) * (Ro + r), rb.z + Math.sin(a) * (Ro + r)];
      }, c.half + 2.5);
    }
    for (const j of this.junctions) {
      if (j.half < 2.3 || (!j.dx && !j.dz)) continue;
      yield;
      const i = this._station(j.x, j.z);
      if (i < 0 || (R.onRing && [-2, -1, 0, 1, 2].some((k) => R.onRing[i + k]))) continue; // (at a roundabout: the lines above)
      // (a road that really comes from there: not the other lane, alongside)
      const bx = j.x - j.dx * 9, bz = j.z - j.dz * 9;
      if (this.edgeAt(bx, bz, 99) > -0.8 || this._nearest(bx, bz, 7)) continue;
      // (which side of the route, and which way is the right of who comes in)
      const tx = R.tx[i], tz = R.tz[i], side = (j.x - R.x[i]) * -tz + (j.z - R.z[i]) * tx > 0 ? 1 : -1, across = Math.abs(j.dx * -tz + j.dz * tx);
      if (across < 0.4) continue;
      const lat = Math.abs((j.x - R.x[i]) * -tz + (j.z - R.z[i]) * tx), back = (this.roadHalf + wider(R, i) + beside - lat) / across, way = -j.dz * tx + j.dx * tz > 0 ? 1 : -1;
      const s0 = (j.x - j.dx * back - R.x[i]) * tx + (j.z - j.dz * back - R.z[i]) * tz;
      strip((s, r) => {
        const f = Math.max(0, Math.min(R.n - 1.001, i + (s0 + way * (s + 0.15)) / R.ds)), k = Math.floor(f), t = f - k, d = (this.roadHalf + wider(R, k) + (wider(R, k + 1) - wider(R, k)) * t + beside + r) * side;
        const ax = R.tx[k] + (R.tx[k + 1] - R.tx[k]) * t, az = R.tz[k] + (R.tz[k + 1] - R.tz[k]) * t;
        return [R.x[k] + (R.x[k + 1] - R.x[k]) * t - az * d, R.z[k] + (R.z[k + 1] - R.z[k]) * t + ax * d];
      }, j.half / across + 2);
    }
    return out;
  }

  // The point of the route nearest to a place (its number), or -1.
  _station(x, z) {
    const r = this.field.route, f = this.field, C = f.cell;
    let best = 400, out = -1;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const i of f.idx.get(f.key(Math.floor(x / C) + a, Math.floor(z / C) + b)) || []) {
      const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
      if (d < best) {
        best = d;
        out = i;
      }
    }
    return out;
  }

  // The pieces of road (not the route's) that can be the nearest one to a point of
  // a small square, or the nearest of the other roads: a few, out of hundreds in
  // a town. In the same order. And the rings that are not too far from it.
  _few(x, z) {
    const c = this.cell / 8, i = Math.floor(x / c), j = Math.floor(z / c), F = this._fine || (this._fine = { i: NaN, j: NaN, here: null, all: new Map() });
    if (i === F.i && j === F.j) return F.here;
    const key = (i + 2e6) * 4e6 + j + 2e6;
    let l = F.all.get(key);
    if (!l) {
      // (from the middle of the square; h: no point of it is further)
      const X = (i + 0.5) * c, Z = (j + 0.5) * c, h = c * 0.7072, some = [], most = new Map();
      for (const g of this.grid.get(Math.floor(i / 8) + ',' + Math.floor(j / 8)) || []) {
        if (!g.asphalt || g.group === ROUTE) continue;
        const vx = g.bx - g.ax, vz = g.bz - g.az, wx = X - g.ax, wz = Z - g.az, t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz || 1e-9))), d = Math.hypot(wx - vx * t, wz - vz * t), far = d + h - Math.min(g.ha, g.hb);
        some.push([g, d - h - Math.max(g.ha, g.hb)]);
        if (!(most.get(g.group) <= far)) most.set(g.group, far);
      }
      // (the second of the roads is nowhere further than this)
      let a = Infinity, b = Infinity;
      for (const m of most.values()) {
        if (m < a) {
          b = a;
          a = m;
        } else if (m < b) b = m;
      }
      const end = b < Infinity ? b : a;
      const ring = (rb) => Math.abs(X - rb.x) < rb.R + 21 + c / 2 && Math.abs(Z - rb.z) < rb.R + 21 + c / 2;
      l = { list: some.filter((s) => s[1] <= end).map((s) => s[0]), rounds: this.rounds.filter(ring) };
      if (F.all.size > 6000) F.all.clear();
      F.all.set(key, l);
    }
    F.i = i;
    F.j = j;
    return (F.here = l);
  }

  // How much of a town it is at a point, 0..1: the houses within 50 m.
  townAt(x, z) {
    const geo = this.field.geo;
    if (!geo || !geo.nBuildings) return 0;
    const ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    let n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(ci + a, cj + b) || []) {
      const d = Math.abs(h.cx - x) + Math.abs(h.cz - z);
      if (d >= 130) continue;
      // (a large one, in the middle of a town, stands for several houses)
      const w = bulk(h), c = d - (w - 1) * 12;
      if (c < 70) n += c < 45 ? w : (w * (70 - c)) / 25;
    }
    return smooth(9, 19, n);
  }

  // The same on a grid over a tile, K squares a side: house by house, each to the
  // few nodes near it. (a job)
  *_towns(x0, z0, S, K) {
    const W = K + 1, tw = new Float32Array(W * W), n = new Float64Array(W * W), geo = this.field.geo, q = S / K;
    if (!geo || !geo.nBuildings) return tw;
    let done = 0;
    for (let i = Math.floor(x0 / 250) - 1; i <= Math.floor((x0 + S) / 250) + 1; i++) for (let j = Math.floor(z0 / 250) - 1; j <= Math.floor((z0 + S) / 250) + 1; j++) {
      yield;
      for (const h of geo.buildingsIn(i, j) || []) {
        const a0 = Math.max(0, Math.ceil((h.cx - 70 - x0) / q)), a1 = Math.min(K, Math.floor((h.cx + 70 - x0) / q)), b0 = Math.max(0, Math.ceil((h.cz - 70 - z0) / q)), b1 = Math.min(K, Math.floor((h.cz + 70 - z0) / q));
        if (a0 > a1 || b0 > b1) continue;
        if (++done % 40 === 0) yield;
        for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
          const d = Math.abs(h.cx - (x0 + (a * S) / K)) + Math.abs(h.cz - (z0 + (b * S) / K));
          if (d < 70) n[b * W + a] += d < 45 ? 1 : (70 - d) / 25;
        }
      }
    }
    for (let o = 0; o < W * W; o++) tw[o] = smooth(9, 19, n[o]);
    return tw;
  }

  // Metres to the nearest asphalt that is not the route's.
  gapAt(x, z) {
    return this._two(x, z).d1;
  }

  // Metres to the edge of all the asphalt together (own: to the edge of the
  // route's): the very one of the tiles' pictures, for the route's ribbon.
  edgeAt(x, z, own) {
    const { d1, d2, g1, inside } = this._two(x, z), a = Math.min(own, d1), b = own < d1 ? d1 : Math.min(own, d2);
    if (inside) return d1;
    return corner(a, b, g1 >= 1e6 ? FLARE : FILLET);
  }

  // Where a road joins the route, and on the rings it goes round, the ground
  // comes up to the asphalt (elsewhere it stays below the ribbon).
  _pads() {
    this.pads = new Map();
    const put = (p) => {
      const C = 60;
      for (let j = Math.floor((p.z - p.r1) / C); j <= Math.floor((p.z + p.r1) / C); j++) for (let i = Math.floor((p.x - p.r1) / C); i <= Math.floor((p.x + p.r1) / C); i++) {
        const k = i + ',' + j;
        if (!this.pads.has(k)) this.pads.set(k, []);
        this.pads.get(k).push(p);
      }
    };
    for (const j of this.junctions) put({ x: j.x, z: j.z, r0: j.half + 3.5, r1: j.half + 9 });
    const R = this.field.route, on = this.rounds.map(() => []); // (the points of the route on each ring)
    if (R.ringId) for (let i = 0; i < R.n; i++) if (R.ringId[i] >= 0) on[R.ringId[i]].push(i);
    this.rounds.forEach((rb, k) => {
      // the plane of the ring: through the points of the route on it
      const n = on[k].length;
      let my = 0, xx = 1, zz = 1, xz = 0, xy = 0, zy = 0;
      for (const i of on[k]) my += R.y[i];
      if (!n) return;
      my /= n;
      let mx = 0, mz = 0;
      for (const i of on[k]) {
        mx += R.x[i] / n;
        mz += R.z[i] / n;
      }
      for (const i of on[k]) {
        const x = R.x[i] - mx, z = R.z[i] - mz, y = R.y[i] - my;
        xx += x * x;
        zz += z * z;
        xz += x * z;
        xy += x * y;
        zy += z * y;
      }
      const D = xx * zz - xz * xz || 1, a = (xy * zz - zy * xz) / D, b = (zy * xx - xy * xz) / D, cut = Math.min(1, 0.08 / (Math.hypot(a, b) || 1e-9));
      put({ x: rb.x, z: rb.z, r0: rb.R + rb.hw + 3, r1: rb.R + rb.hw + 14, plane: [my, a * cut, b * cut, mx, mz] });
    });
  }

  // A road on a hillside lies on a shelf cut for it, level from one side to the other: laid
  // on the slope as it was, it leaned with it, up to 30 degrees. Its pieces, 4 m long, by
  // squares of 12 m; how high each end is is asked for when it is needed. It is worked out
  // where the ground is drawn from, each 5 m (see _make in terrain.js), and goes straight in
  // between: what stands there stands on the ground that is seen.
  _shelve({ pts, half }) {
    const all = this.shelves || (this.shelves = new Map()), C = 12, n = pts.length;
    for (let k = 0; k + 1 < n; k += 2) {
      const a = pts[k], b = pts[Math.min(k + 2, n - 1)], g = { ax: a[0], az: a[1], bx: b[0], bz: b[1], r0: half + 1.5, r1: half + 8, ya: NaN, yb: 0 };
      if (this.field.routeDistance(a[0], a[1]) > 175) continue; // (see the end of _shelf)
      for (let j = Math.floor((Math.min(g.az, g.bz) - g.r1 - GRID) / C); j <= Math.floor((Math.max(g.az, g.bz) + g.r1 + GRID) / C); j++) for (let i = Math.floor((Math.min(g.ax, g.bx) - g.r1 - GRID) / C); i <= Math.floor((Math.max(g.ax, g.bx) + g.r1 + GRID) / C); i++) {
        const key = (i + 2e6) * 4e6 + j + 2e6, l = all.get(key);
        if (l) l.push(g);
        else all.set(key, [g]);
      }
    }
  }

  // (road: the route near there, which no shelf covers)
  hasShelves() { return globalThis.SHELF === 1 && !!this.shelves; }
  _shelf(x, z, road) {
    // (not under the route, nor where this ends, 150 m from it)
    if (globalThis.SHELF !== 1 || !this.shelves || road.d < this.roadHalf + 1 || road.d > 150 || !this.shelves.has(square(x, z))) return 0;
    const i = Math.floor(x / GRID), j = Math.floor(z / GRID), u = x / GRID - i, v = z / GRID - j, a = this._raised(i + 1, j), b = this._raised(i, j + 1);
    // (the two triangles of a square)
    return u + v < 1 ? this._raised(i, j) * (1 - u - v) + a * u + b * v : this._raised(i + 1, j + 1) * (u + v - 1) + a * (1 - v) + b * (1 - u);
  }

  // The ground a house is laid out on: as it was before the shelf of the road in front of it, so
  // that its height, its door, its windows and its roof do not depend on it.
  before(x, z, info) {
    this.bare = true;
    const h = this.field.height(x, z, info);
    this.bare = false;
    return h;
  }

  // How much higher a shelf makes the ground at a corner of the drawing (less than 0: lower).
  _raised(i, j) {
    const key = (i + 2e6) * 4e6 + j + 2e6, all = this.raised;
    let y = all.get(key);
    if (y !== undefined) return y;
    if (all.size > 20000) all.clear();
    this.ask = [0, null]; // (the hillside there, and the route: see level)
    const x = i * GRID, z = j * GRID;
    this.field.height(x, z);
    const [h, road] = this.ask;
    this.ask = null;
    const to = road ? this._cut(x, z, h, road) : h;
    y = to === h ? 0 : this._even(x, z, to, road) - this._even(x, z, h, road);
    all.set(key, y);
    return y;
  }

  _cut(x, z, h, road) {
    if (road.d < this.roadHalf + 1 || road.d > 145) return h;
    const list = this.shelves.get(square(x, z));
    if (!list) return h;
    let most = 0, sum = 0, y = 0;
    for (const g of list) {
      const vx = g.bx - g.ax, vz = g.bz - g.az, wx = x - g.ax, wz = z - g.az, t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz || 1e-9))), ox = wx - vx * t, oz = wz - vz * t, d2 = ox * ox + oz * oz;
      if (d2 >= g.r1 * g.r1) continue;
      if (g.ya !== g.ya) {
        this.bare = true; // (the hillside itself, without any shelf)
        g.ya = this.field.height(g.ax, g.az);
        g.yb = this.field.height(g.bx, g.bz);
        this.bare = false;
      }
      const w = 1 - smooth(g.r0, g.r1, Math.sqrt(d2)), k = w * w * w * w;
      most = Math.max(most, w);
      sum += k;
      y += k * (g.ya + (g.yb - g.ya) * t);
    }
    if (!sum) return h;
    most *= smooth(this.roadHalf + 0.9, this.roadHalf + 7, road.d) * (1 - smooth(105, 145, road.d));
    return Math.min(h + (y / sum - h) * most, Math.max(h, bankTop(road)));
  }

  // (called by the terrain for each height near the route)
  level(x, z, h, road) {
    if (this.ask) {
      this.ask = [h, road];
      return h;
    }
    return this._even(x, z, h, road) + (this.bare ? 0 : this._shelf(x, z, road));
  }

  // (around the junctions and the roundabouts it is level)
  _even(x, z, h, road) {
    const a = this.pads.get(Math.floor(x / 60) + ',' + Math.floor(z / 60));
    if (!a) return h;
    for (const p of a) {
      const r = Math.hypot(x - p.x, z - p.z);
      if (r >= p.r1) continue;
      let y = road.y, w = 1 - smooth(p.r0, p.r1, r);
      if (p.plane) {
        const [y0, sx, sz, x0, z0] = p.plane, q = y0 + sx * (x - x0) + sz * (z - z0);
        y = q + (y - q) * (1 - smooth(4.5, 10, road.d));
      } else w *= 1 - smooth(6, 14, road.d);
      h += (y - 0.07 - h) * w;
    }
    return h;
  }

  // The two pictures of a terrain tile (C x C pixels over S metres from x0,
  // z0), or null when no other road crosses it.
  // tex  R: metres to the edge of all the asphalt (-4..4), G: to the edge of
  //      the tracks, B: how much of a town (on a track: 1 gravel, 0 earth),
  //      A: to the edge of the islands, and the lanes (see LANES)
  // uv   R, G: along the road (two phases), B: across it, A: how much this
  //      frame counts, above 0.5 for a road with lines, below without
  // `on`: the squares of 2 m that have asphalt of their own (see ways).
  // (a job, see slices.js)
  *tileTexture(x0, z0, S, C) {
    // (six megabytes to work with, the same ones for the next tile)
    const free = (this.sheets ||= {}), n = C * C;
    const w = free[C] || { d1: new Float32Array(n), d2: new Float32Array(n), g1: new Int32Array(n), route: new Float32Array(n), track: new Float32Array(n), grav: new Uint8Array(n) };
    free[C] = null;
    try {
      return yield* this._texture(x0, z0, S, C, w);
    } finally {
      free[C] = w;
    }
  }

  *_texture(x0, z0, S, C, { d1, d2, g1, route, track, grav }) {
    const cs = this.cell;
    const segs = new Set();
    let others = false;
    for (let j = Math.floor(z0 / cs); j <= Math.floor((z0 + S) / cs); j++) {
      for (let i = Math.floor(x0 / cs); i <= Math.floor((x0 + S) / cs); i++) {
        for (const g of this.grid.get(i + ',' + j) || []) {
          segs.add(g);
          if (g.group !== ROUTE) others = true;
        }
      }
    }
    const rings = this.rounds.filter((rb) => {
      const m = rb.R + rb.hw + REACH;
      return rb.x + m > x0 && rb.x - m < x0 + S && rb.z + m > z0 && rb.z - m < z0 + S;
    });
    if (!others && !rings.length) return null;
    // texel u at x0 + u * px: the first and last texels lie on the tile's
    // edges, shared with the neighbouring tiles (no seam between tiles)
    const px = S / (C - 1), n = C * C, L = WEAR_LEN;
    // the nearest road and the nearest of the others, for each pixel
    d1.fill(REACH);
    d2.fill(REACH);
    g1.fill(NONE);
    yield;
    route.fill(REACH);
    track.fill(MARGIN);
    grav.fill(0);
    const uv = lent(n * 4);
    new Uint32Array(uv.buffer).fill(0x80000000); // (0, 0, 0, 128: far from all roads)
    yield;
    let work = 0;
    const put = (o, d, g) => {
      if (g === g1[o]) {
        if (d >= d1[o]) return false;
        d1[o] = d;
        return true;
      }
      if (d < d1[o]) {
        d2[o] = d1[o];
        d1[o] = d;
        g1[o] = g;
        return true;
      }
      if (d < d2[o]) d2[o] = d;
      return false;
    };
    const frame = (o, s, lat, edge) => {
      const a = s / L, q = o * 4;
      uv[q] = Math.round((a - Math.floor(a)) * 255);
      uv[q + 1] = Math.round((a + 0.5 - Math.floor(a + 0.5)) * 255);
      uv[q + 2] = Math.round((Math.max(-LAT, Math.min(LAT, lat)) / (2 * LAT) + 0.5) * 255);
      uv[q + 3] = edge;
    };
    for (const g of segs) {
      const m = Math.max(g.ha, g.hb) + (g.asphalt ? REACH : MARGIN);
      const u0 = Math.max(0, Math.floor((Math.min(g.ax, g.bx) - m - x0) / px)), u1 = Math.min(C - 1, Math.ceil((Math.max(g.ax, g.bx) + m - x0) / px));
      const v0 = Math.max(0, Math.floor((Math.min(g.az, g.bz) - m - z0) / px)), v1 = Math.min(C - 1, Math.ceil((Math.max(g.az, g.bz) + m - z0) / px));
      if (u0 > u1 || v0 > v1) continue;
      const vx = g.bx - g.ax, vz = g.bz - g.az, l2 = vx * vx + vz * vz || 1e-9, len = Math.sqrt(l2);
      const slope = Math.abs(vz) > 1e-3 ? vx / vz : 0, w = slope || !vx ? (m * len) / Math.abs(vz) + px : Infinity;
      for (let v = v0; v <= v1; v++) {
        const z = z0 + v * px - g.az, mid = g.ax + z * slope - x0;
        // (on this row, only what is near the line)
        const ua = Math.max(u0, Math.floor((mid - w) / px)), ub = Math.min(u1, Math.ceil((mid + w) / px));
        if ((work += Math.max(0, ub - ua) + 8) > 6000) {
          work = 0;
          yield;
        }
        for (let u = ua; u <= ub; u++) {
          const x = x0 + u * px - g.ax, a = (x * vx + z * vz) / l2, t = a < 0 ? 0 : a > 1 ? 1 : a;
          const dx = vx * t - x, dz = vz * t - z, half = g.ha + (g.hb - g.ha) * t, d = Math.sqrt(dx * dx + dz * dz) - half, o = v * C + u;
          if (!g.asphalt) {
            if (d < track[o]) {
              track[o] = d;
              grav[o] = g.gravel ? 255 : 0;
            }
          } else if (d < REACH) {
            if (g.group === ROUTE && d < route[o]) route[o] = d;
            if (put(o, d, g.group)) frame(o, g.s + a * len, (x * vz - z * vx) / len / half, g.edge);
          }
        }
      }
    }
    for (const rb of rings) {
      const m = rb.R + rb.hw + REACH;
      const u0 = Math.max(0, Math.floor((rb.x - m - x0) / px)), u1 = Math.min(C - 1, Math.ceil((rb.x + m - x0) / px));
      const v0 = Math.max(0, Math.floor((rb.z - m - z0) / px)), v1 = Math.min(C - 1, Math.ceil((rb.z + m - z0) / px));
      for (let v = v0; v <= v1; v++) {
        if (v % 24 === 0) yield;
        for (let u = u0; u <= u1; u++) {
          const x = x0 + u * px - rb.x, z = z0 + v * px - rb.z, q = Math.sqrt(x * x + z * z), d = Math.abs(q - rb.R) - rb.hw, o = v * C + u;
          if (q < rb.R) {
            // (from its middle inward there is nothing else)
            d1[o] = Math.min(d, REACH);
            d2[o] = REACH;
            g1[o] = rb.group;
            route[o] = REACH;
            frame(o, 0, 0, d < REACH ? 0 : 128);
          } else if (d < REACH && put(o, d, rb.group)) frame(o, 0, 0, 0);
        }
      }
    }
    yield;
    // (the towns, every 12.5 m, the same nodes for two tiles that meet)
    const K = 20, tw = yield* this._towns(x0, z0, S, K);
    // (the same in all of a square, most often: 0 or 255; -1: it changes)
    const flat = new Int16Array(K * K), col = new Uint8Array(C), part = new Float64Array(C), towns = tw.some((k) => k !== 0);
    for (let b = 0; b < K; b++) for (let a = 0; a < K; a++) {
      const t = b * (K + 1) + a, k = tw[t];
      flat[b * K + a] = (k === 0 || k === 1) && tw[t + 1] === k && tw[t + K + 1] === k && tw[t + K + 2] === k ? k * 255 : -1;
    }
    for (let u = 0; u < C; u++) {
      const fx = (u * K) / (C - 1);
      col[u] = Math.min(K - 1, fx | 0);
      part[u] = fx - col[u];
    }
    const data = lent(n * 4);
    new Uint32Array(data.buffer).fill(0xff00ffff); // (255, 255, 0, 255: no road, no town)
    const M = Math.ceil(S / 2), on = new Uint8Array(M * M), byte = (d) => Math.round(((Math.max(-MARGIN, Math.min(MARGIN, d)) + MARGIN) / (2 * MARGIN)) * 255);
    let any = false;
    for (let v = 0; v < C; v++) {
      if (v % 8 === 0) yield;
      const fz = (v * K) / (C - 1), b = Math.min(K - 1, fz | 0), z = fz - b;
      const town = (u) => {
        const a = col[u], f = flat[b * K + a], t = b * (K + 1) + a, x = part[u];
        return f >= 0 ? f : Math.round(((tw[t] * (1 - x) + tw[t + 1] * x) * (1 - z) + (tw[t + K + 1] * (1 - x) + tw[t + K + 2] * x) * z) * 255);
      };
      for (let u = 0; u < C; u++) {
        const o = v * C + u, q = o * 4;
        if (d1[o] >= REACH && track[o] >= MARGIN) {
          // (no road there: most of the tile)
          if (towns) data[q + 2] = town(u);
          continue;
        }
        const ring = g1[o] >= 1e6, e = d1[o] >= REACH ? MARGIN : corner(d1[o], d2[o], ring ? FLARE : FILLET);
        data[q] = byte(e);
        data[q + 1] = byte(track[o]);
        // (by a track what it is made of, elsewhere the town)
        data[q + 2] = track[o] < e ? grav[o] : town(u);
        data[q + 3] = LANES[uv[q + 3]] || 255;
        // (its frame fades where another road is as near, and along the route)
        const own = ring || g1[o] === ROUTE ? 0 : smooth(0.4, 2.6, d2[o] - d1[o]) * smooth(0.1, 1.6, route[o]);
        uv[q + 3] = Math.round(127.5 + (uv[q + 3] ? 1 : -1) * own * 127);
        if (e < 0.6 && e < route[o] - 0.04) {
          any = true;
          on[Math.min(M - 1, (v * px) >> 1) * M + Math.min(M - 1, (u * px) >> 1)] = 1;
        }
      }
    }
    // the islands of the roundabouts
    for (const rb of rings) {
      const ri = rb.R - rb.hw, m = ri + MARGIN;
      const u0 = Math.max(0, Math.floor((rb.x - m - x0) / px)), u1 = Math.min(C - 1, Math.ceil((rb.x + m - x0) / px));
      const v0 = Math.max(0, Math.floor((rb.z - m - z0) / px)), v1 = Math.min(C - 1, Math.ceil((rb.z + m - z0) / px));
      yield;
      for (let v = v0; v <= v1; v++) {
        for (let u = u0; u <= u1; u++) {
          const d = Math.hypot(x0 + u * px - rb.x, z0 + v * px - rb.z) - ri;
          if (d < MARGIN) data[(v * C + u) * 4 + 3] = Math.min(data[(v * C + u) * 4 + 3], byte(d));
        }
      }
    }
    const mk = (d) => {
      const tex = new THREE.DataTexture(d, C, C, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      return onceSent(tex, () => given(d));
    };
    return { tex: mk(data), uv: mk(uv), C, on: any ? on : null, M, x0, z0 };
  }

  // The asphalt of these roads on a tile: the very triangles of its ground
  // that they cross (nGround: how many indices are the ground's), a little
  // higher. Null when there is none. (a job)
  // (P, I: its points and its triangles, which the geometry may have let go once
  // they are in the memory of the card)
  *ways(g, { P, I }, nGround, f, S) {
    if (!f || !f.on) return null;
    const out = [], M = f.M, H = S / 2, w = S / M;
    for (let k = 0; k < nGround; k += 3) {
      if (k % 9000 === 0) yield;
      const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3;
      const ax = (P[a] + H) / w, az = (P[a + 2] + H) / w, bx = (P[b] + H) / w, bz = (P[b + 2] + H) / w, cx = (P[c] + H) / w, cz = (P[c + 2] + H) / w;
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), i1 = Math.min(M - 1, Math.floor(Math.max(ax, bx, cx) - 1e-4));
      const j0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), j1 = Math.min(M - 1, Math.floor(Math.max(az, bz, cz) - 1e-4));
      let hit = false;
      // (a square of 2 m against the triangle: outside one of its sides?)
      const side = Math.sign((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) || 1;
      const off = (px, pz, qx, qz, i, j) => {
        const nx = -(qz - pz) * side, nz = (qx - px) * side;
        return nx * (i + (nx > 0 ? 1 : 0) - px) + nz * (j + (nz > 0 ? 1 : 0) - pz) < 0;
      };
      for (let j = j0; j <= j1 && !hit; j++) for (let i = i0; i <= i1 && !hit; i++) {
        hit = f.on[j * M + i] && !off(ax, az, bx, bz, i, j) && !off(bx, bz, cx, cz, i, j) && !off(cx, cz, ax, az, i, j);
      }
      // (a side of the road that goes on past the edge of the tile, where its
      // picture says nothing: is there asphalt?)
      if (hit && (Math.min(ax, bx, cx, az, bz, cz) < -0.01 || Math.max(ax, bx, cx, az, bz, cz) > M + 0.01)) {
        const x = f.x0 + ((ax + bx + cx) / 3) * w, z = f.z0 + ((az + bz + cz) / 3) * w, q = this.field.roadQuery(x, z, 12);
        hit = this.edgeAt(x, z, (q ? q.d : 99) - this.roadHalf) < 0.3;
      }
      if (hit && !bankUnder(this.field, P, a, b, c, f.x0 + H, f.z0 + H)) out.push(I[k], I[k + 1], I[k + 2]);
    }
    if (!out.length) return null;
    const wg = new THREE.BufferGeometry();
    for (const n of ['position', 'normal']) wg.setAttribute(n, g.attributes[n]);
    wg.setIndex(new THREE.BufferAttribute(new I.constructor(out), 1));
    wg.boundingSphere = (g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere)).clone();
    const m = new THREE.Mesh(wg, wayMaterial(f));
    m.position.y = 0.02;
    m.renderOrder = -1; // (before the ground it hides)
    m.receiveShadow = true;
    m.layers.enable(LAYER_GROUND);
    return m;
  }

  // Per point of the route, 0..1 where a road joins it on the left and on
  // the right (the route's verge and edge line give way to the asphalt).
  junctionsAlong(route) {
    const n = route.n, left = new Float32Array(n), right = new Float32Array(n);
    // the route's points by 40 m cells
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(route.x[i] / 40) + ',' + Math.floor(route.z[i] / 40);
      let a = cells.get(k);
      if (!a) cells.set(k, (a = []));
      a.push(i);
    }
    for (const j of this.junctions) {
      // nearest point of the route
      let bi = -1, bd = Infinity;
      const ci = Math.floor(j.x / 40), cj = Math.floor(j.z / 40);
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const list = cells.get(ci + a + ',' + (cj + b));
          if (!list) continue;
          for (const i of list) {
            const dx = route.x[i] - j.x, dz = route.z[i] - j.z, d = dx * dx + dz * dz;
            if (d < bd) {
              bd = d;
              bi = i;
            }
          }
        }
      }
      if (bi < 0 || bd > 15 * 15) continue;
      const side = (j.x - route.x[bi]) * -route.tz[bi] + (j.z - route.z[bi]) * route.tx[bi];
      const arr = side > 0 ? right : left;
      const w = Math.ceil((j.half + 3) / route.ds);
      for (let k = -w; k <= w; k++) {
        const i = bi + k;
        if (i < 0 || i >= n) continue;
        const f = 1 - Math.max(0, Math.abs(k * route.ds) - j.half - 1) / 2;
        arr[i] = Math.max(arr[i], Math.max(0, Math.min(1, f)));
      }
    }
    // on a roundabout's ring: no verge, no line at all
    if (route.onRing) {
      for (let i = 0; i < n; i++) {
        if (!route.onRing[i]) continue;
        for (let k = -2; k <= 2; k++) {
          const q = i + k;
          if (q < 0 || q >= n) continue;
          const v = k === 0 || (route.onRing[q] && Math.abs(k) === 1) ? 2 : 1;
          left[q] = Math.max(left[q], v);
          right[q] = Math.max(right[q], v);
        }
      }
    }
    return { left, right, roads: this };
  }
}

// The default texture: no road anywhere (everything far); its uv twin.
let empty = null;
export function noRoadTexture() {
  if (empty) return empty;
  empty = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
  empty.needsUpdate = true;
  return empty;
}
// (one of each material of these roads, see warmup.js)
export const waySample = () => wayMaterial({ tex: noRoadTexture(), uv: noRoadTexture(), C: 1 });

// Shader code for the ground around these roads. `pre` measures them (ground.js
// needs to know how far the asphalt is: gravel, soil, then grass); `draw` lays
// the kerb of the islands, and far away the asphalt itself (near the rider it
// is drawn by its own triangles: ways). Tracks are the ground's own gravel or
// earth.
export function sideRoadGLSL() {
  return {
    pre: `
  vec2 rtc = (vMapUv * (uRoadsC - 1.0) + 0.5) / uRoadsC;
  vec4 rd = texture2D(uRoads, rtc);
  float de = rd.r * 8.0 - 4.0, dt = rd.g * 8.0 - 4.0, raa = clamp(fwidth(de) * 0.75, 0.015, 0.6), rat = clamp(fwidth(dt) * 0.75, 0.015, 0.6);
  bool rdAsphalt = rd.r < 0.996;
  // (their borders: no straight cut; read near a track only)
  float rag0 = 0.0;
  #ifdef GROUND_NEAR
  #ifndef GROUND_LITE
  vec4 nf = texture2D(uNz, vTileXZ / 0.78125); // (ground.js wants it everywhere)
  #endif
  vec2 rgx = dFdx(vTileXZ), rgy = dFdy(vTileXZ);
  if (dt < 1.4) {
    #ifdef GROUND_LITE
    vec4 nf = textureGrad(uNz, vTileXZ / 0.78125, rgx / 0.78125, rgy / 0.78125);
    #endif
    rag0 = (textureGrad(uNz, vTileXZ / 3.125 + 0.2, rgx / 3.125, rgy / 3.125).g - 0.5) * 0.5 + (nf.r - 0.5) * 0.3;
  }
  #endif
  float rdE = rdAsphalt ? de : 99.0;
  float rdTrack = (1.0 - smoothstep(-rat - 0.15, rat + 0.15, dt + rag0 * 1.4)) * smoothstep(-0.1, 0.5, de + rag0);
  float rdGravel = rd.b > 0.5 ? 1.0 : 0.0, rdMid = (1.0 - smoothstep(-1.4, -0.9, dt + rag0)) * (1.0 - 0.45 * rdGravel);
  float di = rd.a * 8.0 - 4.0, rdIsl = 1.0 - smoothstep(-raa, raa, di);
`,
    draw: `
  float onA = 1.0 - smoothstep(-raa, raa, de);
  #ifndef GROUND_NEAR
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TONE.map((x) => x.toFixed(4)).join(', ')}), onA);
  #endif
  // roundabout islands: the grass inside a light kerb
  if (rdIsl > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.292, 0.268) * (0.8 + 0.4 * n0.g), rdIsl * smoothstep(-0.32 - raa, -0.32, di));
  float flat0 = max(rdIsl * smoothstep(-0.45 - raa, -0.32, di), onA);
  reliefN *= 1.0 - flat0; // (a road is flat, and a kerb)
  gdSun = mix(gdSun, 1.0, flat0);
  gdSky = mix(gdSky, 1.0, flat0);
  gdBlades *= 1.0 - onA;
`,
  };
}
