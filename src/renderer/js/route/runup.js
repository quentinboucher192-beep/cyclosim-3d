// The road just before a segment: one goes over its start line at the speed one has given
// oneself, as in the passage one rides against. Looked for in the rides that went there,
// then in the routes of the library, then on the map of the IGN. The points are [lat, lon, ele].
import { findPasses } from '../stats/segments.js';

export const RUN_UP = 1000; // m
const LEAST = 300; // m: with less than this it is not worth it
const JOIN = 12; // m left out before the line: a track and a road are never quite at the same place

const M = 111320, rad = Math.PI / 180;
const apart = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * rad));
const way = (a, b) => {
  const x = (b[1] - a[1]) * Math.cos(a[0] * rad), y = b[0] - a[0], l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};
const turn = (u, v) => u[0] * v[0] + u[1] * v[1]; // 1: straight on, -1: back
// the first point at least `far` metres from the one at i, forwards (by 1) or backwards (by -1)
const further = (pts, i, by, far) => {
  for (let k = i + by, d = 0; k >= 0 && k < pts.length; k += by) if ((d += apart(pts[k - by], pts[k])) >= far) return pts[k];
  return null;
};
export const long = (pts) => pts.reduce((s, p, i) => s + (i ? apart(pts[i - 1], p) : 0), 0);

// Its last RUN_UP metres, one point every 8 m or more, from where the road was last ridden
// the other way; the altitudes meet those of the segment. null: too short
export function trimmed(track, segment) {
  const out = [];
  let left = RUN_UP + JOIN;
  for (let i = track.length - 1; i >= 0 && left > 0; i--) {
    const p = track[i], q = out[0];
    if (q) {
      const d = apart(p, q);
      if (d < 8 && i) continue;
      if (d > 400) break; // (a hole in the track)
      left -= d;
      if (left < 0) {
        const f = (d + left) / d;
        out.unshift([q[0] + (p[0] - q[0]) * f, q[1] + (p[1] - q[1]) * f, p[2] == null || q[2] == null ? q[2] : q[2] + (p[2] - q[2]) * f]);
        break;
      }
    }
    out.unshift(p.slice(0, 3));
  }
  let from = 0;
  for (let i = 1; i < out.length - 1; i++) {
    const a = further(out, i, -1, 25), b = further(out, i, 1, 25);
    if (a && b && turn(way(a, out[i]), way(out[i], b)) < -0.6) from = i;
  }
  const kept = out.slice(from);
  while (kept.length && apart(kept[kept.length - 1], segment[0]) < JOIN) kept.pop();
  const last = kept[kept.length - 1], ahead = further(segment, 0, 1, 25);
  if (!last || apart(last, segment[0]) > 60 || !ahead || long(kept) < LEAST) return null;
  const before = further(kept, kept.length - 1, -1, 25);
  if (!before || turn(way(before, segment[0]), way(segment[0], ahead)) < 0) return null; // (it comes from the wrong side)
  const known = kept.findLast((p) => p[2] != null), up = known && segment[0][2] != null ? segment[0][2] - known[2] : 0;
  let e = kept.find((p) => p[2] != null)?.[2] ?? segment[0][2] ?? 0;
  return kept.map((p) => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6, Math.round(((e = p[2] ?? e) + (known ? up : 0)) * 10) / 10]);
}

// S: the samples of a ride (t, lat, lon, alt) that goes over the start line at t0
export function fromRide(S, t0, segment) {
  const pts = [];
  for (let i = 0; i < S.t.length && S.t[i] <= t0; i++) if (S.lat[i] != null && S.lon[i] != null) pts.push([S.lat[i], S.lon[i], S.alt ? S.alt[i] : null]);
  return trimmed(pts, segment);
}

// points: a route of the library. line: of the segment
export function fromRoute(points, line, segment) {
  // (as a ride of 10 m a second)
  const S = { t: [], lat: [], lon: [], alt: [], speed: [], dist: [] };
  let d = 0;
  points.forEach((p, i) => {
    const q = points[i - 1], l = q ? apart(q, p) : 0, n = Math.max(1, Math.ceil(l / 10));
    for (let k = q ? 1 : n; k <= n; k++) {
      const f = k / n;
      S.t.push(S.t.length), S.speed.push(10), S.dist.push(d + l * (q ? f : 0));
      S.lat.push(q ? q[0] + (p[0] - q[0]) * f : p[0]), S.lon.push(q ? q[1] + (p[1] - q[1]) * f : p[1]);
      S.alt.push(q && q[2] != null && p[2] != null ? q[2] + (p[2] - q[2]) * f : p[2] ?? null);
    }
    d += l;
  });
  for (const p of findPasses(line, S)) {
    const got = fromRide(S, p.t0, segment);
    if (got) return got;
  }
  return null;
}

// road(a, b) -> [[lat, lon], …] by the real roads; altitudes(points): of the ground
export async function fromMap(segment, { road, altitudes }) {
  const start = segment[0], ahead = further(segment, 0, 1, 40), u = ahead && way(start, ahead), body = segment.filter((p, i) => i % 3 === 0);
  if (!u) return null;
  let best = null, most = 0;
  for (const a of [180, 145, 215, 110, 250]) { // degrees from the direction of the segment
    const c = Math.cos(a * rad), s = Math.sin(a * rad), R = RUN_UP * 1.15;
    const from = [start[0] + ((u[1] * c - u[0] * s) * R) / M, start[1] + ((u[0] * c + u[1] * s) * R) / (M * Math.cos(start[0] * rad))];
    const pts = await road(from, ahead).catch(() => null);
    if (!pts || pts.length < 2) continue;
    // up to the start line, in pieces short enough to find it
    const fine = [];
    pts.forEach((p, i) => {
      const q = pts[i - 1], n = q ? Math.max(1, Math.ceil(apart(q, p) / 10)) : 1;
      for (let k = 1; k <= n; k++) fine.push(q ? [q[0] + ((p[0] - q[0]) * k) / n, q[1] + ((p[1] - q[1]) * k) / n, null] : [p[0], p[1], null]);
    });
    let at = 0;
    fine.forEach((p, i) => apart(p, start) < apart(fine[at], start) && (at = i));
    if (apart(fine[at], start) > 25) continue;
    const got = trimmed(fine.slice(0, at + 1), segment.map((p) => [p[0], p[1], null]));
    // (not by the road of the segment itself)
    if (!got || got.slice(0, -8).some((p) => body.some((q) => apart(p, q) < 12))) continue;
    const l = long(got);
    if (l > most * 1.05) (most = l), (best = got);
    if (l > RUN_UP * 0.95) break;
  }
  if (!best) return null;
  const z = await altitudes(best.map((p) => [p[0], p[1]])).catch(() => []);
  return trimmed(best.map((p, i) => [p[0], p[1], z[i] ?? null]), segment);
}
