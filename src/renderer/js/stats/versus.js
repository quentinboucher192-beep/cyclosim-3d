// Two rides over the same road: where one of them won time, and with how many watts.
// They are put side by side by their positions, never by their distances (two devices do not
// count alike), and only where both were really on the same road in the same direction.
import { computeSections } from '../route/sections.js';

const STEP = 20, NEAR = 30, CELL = 60; // m

// One point every 20 m ridden: place, heading, time, work, beats
function thin(S, frame) {
  const n = Math.min(S.t.length, (S.lat || []).length, (S.lon || []).length), P = { x: [], y: [], t: [], e: [], b: [], h: [], alt: [], s: [], n: 0 };
  let e = 0, b = 0, h = 0, last = null;
  for (let i = 0; i < n; i++) {
    const dt = i ? Math.max(0, S.t[i] - S.t[i - 1]) : 0, v = S.dist[i];
    e += (+(S.power || [])[i] || 0) * dt;
    if ((S.hr || [])[i] > 0) {
      b += S.hr[i] * dt;
      h += dt;
    }
    if (S.lat[i] == null || S.lon[i] == null || !Number.isFinite(v)) continue;
    const q = { x: (S.lon[i] - frame.lon) * frame.kx, y: (S.lat[i] - frame.lat) * frame.ky, t: S.t[i], e, b, h, alt: (S.alt || [])[i] ?? null, s: v };
    // (a jump of the track is not a road)
    if (!last || q.s < last.s - 1) {
      last = q;
      push(P, q);
      continue;
    }
    for (let at = P.s[P.n - 1] + STEP; at <= q.s; at += STEP) {
      const f = q.s > last.s ? (at - last.s) / (q.s - last.s) : 1, m = {};
      for (const k of ['x', 'y', 't', 'e', 'b', 'h', 's']) m[k] = last[k] + (q[k] - last[k]) * f;
      m.alt = last.alt == null || q.alt == null ? q.alt : last.alt + (q.alt - last.alt) * f;
      push(P, m);
    }
    last = q;
  }
  return P;
}
function push(P, q) {
  for (const k of ['x', 'y', 't', 'e', 'b', 'h', 's', 'alt']) P[k].push(q[k]);
  P.n++;
}
const at = (list, u) => {
  const i = Math.min(list.length - 2, Math.max(0, Math.floor(u)));
  return list[i] + (list[i + 1] - list[i]) * (u - i);
};

/** a, b: rides (documents) -> null when they share less than a kilometre, or
 *  { common (m), whole (0..1 of the first ride), pieces, pts: [{ d, s, gap }], a, b: { sec, watts, hr }, parts }
 *  gap: s won by the first ride since the common start; parts: the portions, each with both rides */
export function versus(a, b) {
  const A0 = a.samples, B0 = b.samples;
  if (!A0 || !B0 || !(A0.lat || []).some(Number.isFinite) || !(B0.lat || []).some(Number.isFinite)) return null;
  const lat = A0.lat.find(Number.isFinite), lon = A0.lon.find(Number.isFinite), frame = { lat, lon, ky: 111195, kx: 111195 * Math.cos((lat * Math.PI) / 180) };
  const A = thin(A0, frame), B = thin(B0, frame);
  if (A.n < 10 || B.n < 10) return null;
  const grid = new Map(), cell = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  for (let j = 0; j < B.n - 1; j++) {
    const k = cell(B.x[j], B.y[j]);
    if (grid.has(k)) grid.get(k).push(j);
    else grid.set(k, [j]);
  }
  // How far the point i of A is from the step j of B, when both go the same way
  const off = (i, j) => {
    if (j < 0 || j > B.n - 2) return null;
    const dx = B.x[j + 1] - B.x[j], dy = B.y[j + 1] - B.y[j], L = Math.hypot(dx, dy), i0 = Math.min(i, A.n - 2), ax = A.x[i0 + 1] - A.x[i0], ay = A.y[i0 + 1] - A.y[i0], M = Math.hypot(ax, ay);
    if (!(L > 1) || !(M > 1) || L > 4 * STEP || (dx * ax + dy * ay) / (L * M) < 0.35) return null;
    const f = Math.max(0, Math.min(1, ((A.x[i] - B.x[j]) * dx + (A.y[i] - B.y[j]) * dy) / (L * L)));
    const far = Math.hypot(A.x[i] - B.x[j] - dx * f, A.y[i] - B.y[j] - dy * f);
    return far <= NEAR ? { u: j + f, far } : null;
  };
  let u = null, floor = -1, lost = 0;
  const met = new Array(A.n).fill(null);
  for (let i = 0; i < A.n; i++) {
    let best = null;
    if (u != null) {
      for (let j = Math.floor(u) - 1; j <= u + 7; j++) {
        const q = off(i, j), cost = q && q.far + Math.abs(q.u - u - 1 - lost) * 4;
        if (q && (!best || cost < best.cost)) best = { ...q, cost };
      }
    } else {
      // (found again: the first time B comes by after what is already behind)
      const cx = Math.floor(A.x[i] / CELL), cy = Math.floor(A.y[i] / CELL);
      for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) for (const j of grid.get(`${cx + gx},${cy + gy}`) || []) {
        if (j <= floor || (best && j > best.u + 3)) continue;
        const q = off(i, j);
        if (q && (!best || q.u < best.u - 3 || q.far < best.far)) best = q;
      }
    }
    if (best) {
      met[i] = u = best.u;
      floor = Math.max(floor, Math.floor(u));
      lost = 0;
    } else if (u != null && ++lost > 5) u = null;
  }
  // Only what both rode in one go counts: a detour of one of them wins or loses nothing
  const pts = [], sum = { ta: 0, tb: 0 }, legs = [];
  let common = 0, pieces = 0, open = false;
  for (let i = 1; i < A.n; i++) {
    const p = met[i - 1], q = met[i], ds = A.s[i] - A.s[i - 1];
    if (p == null || q == null || q < p - 1.5 || q - p > 4 || !(ds > 0) || ds > 3 * STEP) {
      open = false;
      continue;
    }
    if (!open) {
      open = true;
      pieces++;
      pts.push({ d: common, s: A.s[i - 1], gap: sum.tb - sum.ta, i: i - 1 });
    }
    const leg = { from: common, ta: A.t[i] - A.t[i - 1], tb: at(B.t, q) - at(B.t, p), ea: A.e[i] - A.e[i - 1], eb: at(B.e, q) - at(B.e, p), ba: A.b[i] - A.b[i - 1], bb: at(B.b, q) - at(B.b, p), ha: A.h[i] - A.h[i - 1], hb: at(B.h, q) - at(B.h, p) };
    legs.push(leg);
    sum.ta += leg.ta;
    sum.tb += leg.tb;
    common += ds;
    pts.push({ d: common, s: A.s[i], gap: sum.tb - sum.ta, i });
  }
  if (common < 1000) return null;
  const of = (from, to) => {
    const r = { ta: 0, tb: 0, ea: 0, eb: 0, ba: 0, bb: 0, ha: 0, hb: 0 };
    for (const l of legs) if (l.from >= from - 0.01 && l.from < to - 0.01) for (const k of Object.keys(r)) r[k] += l[k];
    const side = (t, e, b1, h) => ({ sec: t, watts: t && e ? e / t : null, hr: h > t / 2 ? b1 / h : null });
    return { a: side(r.ta, r.ea, r.ba, r.ha), b: side(r.tb, r.eb, r.bb, r.hb), won: r.tb - r.ta };
  };
  // the portions of the common road, by its relief
  let parts = [];
  if (pts.every((p) => A.alt[p.i] != null)) {
    let k = 0;
    const elev = (d) => {
      while (k > 0 && pts[k].d > d) k--;
      while (k < pts.length - 2 && pts[k + 1].d < d) k++;
      const p = pts[k], q = pts[Math.min(pts.length - 1, k + 1)], f = q.d > p.d ? Math.max(0, Math.min(1, (d - p.d) / (q.d - p.d))) : 0;
      return A.alt[p.i] + (A.alt[q.i] - A.alt[p.i]) * f;
    };
    parts = computeSections(elev, common).flatMap((q) => {
      // (a long climb says more in pieces of two kilometres or so)
      const n = q.end - q.start > 3500 ? Math.round((q.end - q.start) / 2000) : 1, len = (q.end - q.start) / n;
      return Array.from({ length: n }, (_, i) => {
        const start = q.start + i * len, end = start + len;
        return { name: q.name, kind: q.kind, start, end, avg: n > 1 ? ((elev(end) - elev(start)) / len) * 100 : q.avg, ...of(start, end) };
      });
    });
  }
  const total = A.s[A.n - 1] - A.s[0], first = pts[0], last = pts[pts.length - 1];
  return { common, whole: Math.min(1, common / Math.max(1, total)), pieces, pts, ...of(0, Infinity), parts, start: { a: A.t[first.i], b: at(B.t, met[first.i]) }, end: { a: A.t[last.i], b: at(B.t, met[last.i]) } };
}

/** The rides that may share its road, the likeliest first. all: metas; m: the one of the ride */
export function rivalsOf(all, m, most = 60) {
  if (!m || !m.box) return [];
  const size = (b) => Math.max(1e-9, (b[2] - b[0]) * (b[3] - b[1])), wide = ([a, b, c, d]) => [a - 0.002, b - 0.002, c + 0.002, d + 0.002], M = wide(m.box);
  return all.filter((q) => q.id !== m.id && q.box && q.duration > 60).map((q) => {
    const Q = wide(q.box), w = Math.min(M[2], Q[2]) - Math.max(M[0], Q[0]), h = Math.min(M[3], Q[3]) - Math.max(M[1], Q[1]);
    const share = w > 0 && h > 0 ? (w * h) / Math.max(size(M), size(Q)) : 0, same = !!m.routeId && q.routeId === m.routeId;
    return { m: q, same, share };
  }).filter((q) => q.same || q.share > 0.05).sort((x, y) => y.same - x.same || (x.same ? 0 : y.share - x.share) || (x.m.createdAt < y.m.createdAt ? 1 : -1)).slice(0, most);
}
