// How many lanes the roads have, and how wide the road being ridden is all along:
// that of the map under it (where one rides on it: see rightside.js).
import { ROAD_HALF } from './terrain.js';
import { routeSpans, wide } from './bridges.js';
import { turnsBack } from './turnback.js';

// code: the kind of a road, and 10 x its lanes when the tile has them (see
// vectiles.js). Where they are not known, two: the width does not tell (of the
// roads of 10.5 m, half have two lanes and half have three). 0: a track, a ring.
export function lanesOf(code) {
  const kind = code % 10, n = Math.floor(code / 10);
  if (kind === 3 || kind > 5) return 0;
  return n ? Math.min(4, n) : 2;
}

// How much wider than usual the asphalt of the route is on each side (m), at
// its point i or between two of them.
export const wider = (route, i) => (route.extra ? route.extra[Math.max(0, Math.min(route.n - 1, i))] : 0);
export function widerAt(route, s) {
  if (!route.extra) return 0;
  const q = Math.max(0, Math.min(route.n - 1.001, s / route.ds)), i = Math.floor(q);
  return route.extra[i] + (route.extra[i + 1] - route.extra[i]) * (q - i);
}

const NEAR = 9; // the axis of the map is at most that far from the track (m)
const TAPER = 40, WIDEST = 7; // (metres to become wider; the half of the widest one)
const CELL = 24;

// route.lanes: 1 to 4 per point; route.extra: see above, null where the road is
// nowhere wider. Before everything else is laid. (a job, see slices.js)
export function* routeLanes(route, geo) {
  route.extra = null;
  route.lanes = null;
  route.extraMost = 0;
  const roads = (geo && geo.roads) || [], n = route.n, ds = route.ds, { x: X, z: Z, tx, tz } = route;
  if (!roads.length || n < 3) return;
  const key = (a, b) => (a + 40000) * 80000 + b + 40000, at = (v) => Math.floor(v / CELL), G = new Map();
  for (let i = 0; i < n; i++) {
    if (i % 4096 === 0) yield;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const k = key(at(X[i]) + a, at(Z[i]) + b);
      if (!G.has(k)) G.set(k, []);
    }
  }
  let some = 0;
  for (const r of roads) {
    if (++some % 200 === 0) yield;
    if (!r.lanes || r.level < 0) continue;
    const P = r.pts;
    for (let q = 0; q + 3 < P.length; q += 2) {
      const vx = P[q + 2] - P[q], vz = P[q + 3] - P[q + 1], l = Math.hypot(vx, vz), m = Math.max(1, Math.ceil(l / 12));
      if (l < 0.01) continue;
      let last = null, S = null;
      for (let c = 0; c <= m; c++) {
        const k = key(at(P[q] + (vx * c) / m), at(P[q + 1] + (vz * c) / m));
        if (k === last || !G.has(k)) continue;
        last = k;
        G.get(k).push((S ||= { r, x: P[q], z: P[q + 1], ux: vx / l, uz: vz / l, l }));
      }
    }
  }
  // the road of the map that goes the same way, right under each point
  const L = new Uint8Array(n), W = new Float32Array(n);
  let was = null, any = false;
  for (let i = 0; i < n; i++) {
    if (i % 256 === 0) yield;
    let best = NEAR, r = null;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const g of G.get(key(at(X[i]) + a, at(Z[i]) + b)) || []) {
      const dot = Math.abs(tx[i] * g.ux + tz[i] * g.uz);
      if (dot < 0.88) continue;
      const wx = X[i] - g.x, wz = Z[i] - g.z, s = Math.max(0, Math.min(g.l, wx * g.ux + wz * g.uz)), d = Math.hypot(wx - g.ux * s, wz - g.uz * s) + 12 * (1 - dot) - (g.r === was ? 1 : 0);
      if (d < best) {
        best = d;
        r = g.r;
      }
    }
    was = r;
    L[i] = r ? r.lanes : 0;
    W[i] = r ? r.width : 0;
    if (L[i] && L[i] !== 2) any = true;
  }
  if (!any) return;
  // Stretches, the shortest ones given to what is around them (a turning lane, the
  // two branches of a road before a roundabout, a point that found no road)
  let runs = [];
  for (let i = 0; i < n; i++) {
    const last = runs[runs.length - 1];
    if (last && last.k === L[i]) last.b = i;
    else runs.push({ k: L[i], a: i, b: i });
  }
  const least = (r) => (r.k === 0 ? 60 : r.k > 2 ? 60 : 45) / ds;
  const same = () => {
    const out = [];
    for (const r of runs) {
      const last = out[out.length - 1];
      if (last && last.k === r.k) last.b = r.b;
      else out.push(r);
    }
    runs = out;
  };
  for (let size = 1; size <= Math.ceil(60 / ds) && runs.length > 1; size++) {
    yield;
    for (let q = 0; q < runs.length; q++) {
      const r = runs[q], len = r.b - r.a + 1;
      if (len !== size || len >= least(r)) continue;
      const A = runs[q - 1], B = runs[q + 1];
      r.k = !A ? B.k : !B ? A.k : A.k === B.k ? A.k : A.k && (!B.k || A.b - A.a >= B.b - B.a) ? A.k : B.k;
    }
    same();
  }
  const lanes = new Uint8Array(n), T = new Float32Array(n);
  let more = false;
  for (const r of runs) {
    const w = [];
    for (let i = r.a; i <= r.b; i++) if (L[i] === r.k) w.push(W[i]);
    const half = r.k > 2 ? Math.min(WIDEST, Math.max(w.sort((p, q) => p - q)[w.length >> 1] || 0, 2.9 * r.k) / 2) : 0;
    for (let i = r.a; i <= r.b; i++) {
      lanes[i] = r.k || 2;
      T[i] = Math.max(0, half - ROAD_HALF);
    }
    if (half) more = true;
  }
  route.lanes = lanes;
  if (!more) return;
  // (a bridge has one width, from one bank to the other)
  const over = Math.ceil((TAPER + 8) / ds);
  for (const q of geo.water ? yield* routeSpans(route, geo.water.filter(wide)) : []) {
    const a = Math.max(0, Math.floor(q.a / ds)), b = Math.min(n - 1, Math.ceil(q.b / ds));
    let c = 0, top = 0, k = 2;
    for (let i = a; i <= b; i++) if (T[i] > 0) {
      c++;
      if (T[i] > top) (top = T[i]), (k = lanes[i]);
    }
    if (!c) continue;
    const on = c > (b - a) * 0.4;
    for (let i = Math.max(0, a - over); i <= Math.min(n - 1, b + over); i++) if (on || T[i]) {
      T[i] = on ? top : 0;
      lanes[i] = on ? k : 2;
    }
  }
  // as usual under the arches of the start and of the finish, at a roundabout,
  // where the rider turns round
  const no = new Uint8Array(n), keep = (a, b) => no.fill(1, Math.max(0, Math.floor(a)), Math.min(n, Math.ceil(b)));
  keep(0, 45 / ds);
  keep(n - 45 / ds, n);
  for (let i = 0; i < n; i++) if ((route.onRing && route.onRing[i]) || turnsBack(route, i)) keep(i - 24 / ds, i + 24 / ds + 1);
  // one road, ridden twice: one width
  const near = new Map(), C = 6, cell = (v) => Math.floor(v / C);
  for (let i = 0; i < n; i++) if (T[i] > 0 || no[i]) {
    const k = key(cell(X[i]), cell(Z[i]));
    if (!near.has(k)) near.set(k, []);
    near.get(k).push(i);
  }
  const T0 = T.slice(), l0 = lanes.slice(), no0 = no.slice();
  yield;
  for (let i = 0; i < n; i++) {
    if (i % 512 === 0) yield;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of near.get(key(cell(X[i]) + a, cell(Z[i]) + b)) || []) {
      if (Math.abs(i - j) * ds < 60 || Math.abs(tx[i] * tx[j] + tz[i] * tz[j]) < 0.9 || Math.abs(route.y[i] - route.y[j]) > 3 || Math.hypot(X[i] - X[j], Z[i] - Z[j]) > C) continue;
      if (T0[j] > T[i]) {
        T[i] = T0[j];
        lanes[i] = l0[j];
      }
      if (no0[j]) no[i] = 1;
    }
  }
  // it becomes wider little by little, inside of the stretch
  const E = new Float32Array(n), step = (2.8 / TAPER) * ds;
  for (let i = 0; i < n; i++) E[i] = no[i] ? 0 : Math.min(T[i], i ? E[i - 1] + step : 0);
  for (let i = n - 2; i >= 0; i--) E[i] = Math.min(E[i], E[i + 1] + step);
  let most = 0;
  for (let i = 0; i < n; i++) {
    most = Math.max(most, E[i]);
    // (the lines between the lanes begin where there is room for them)
    if (lanes[i] > 2 && ROAD_HALF + E[i] < 1.32 * lanes[i]) lanes[i] = 2;
  }
  if (most < 0.05) return;
  route.extra = E;
  route.extraMost = most;
}
