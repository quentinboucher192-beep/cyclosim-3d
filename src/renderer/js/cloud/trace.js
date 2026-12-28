// A passage over a segment as it is sent to the group, and as a friend rides
// against it: the metres done every few seconds, nothing else of the ride.
import { packInts, unpackInts } from './pack.js';
import { boxOf, segmentLine, segmentPoints, segmentProfile } from '../stats/segments.js';

const at = (T, D, t) => {
  let lo = 0, hi = T.length - 1;
  if (t <= T[0]) return D[0];
  if (t >= T[hi]) return D[hi];
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (T[m] <= t) lo = m;
    else hi = m;
  }
  return D[lo] + ((D[hi] - D[lo]) * (t - T[lo])) / (T[hi] - T[lo] || 1);
};

// A segment of a shared route, from a to b of the `total` metres that its points
// make (the server measures along them; a Route rounds the corners a little).
export function segmentOn(route, total, a, b) {
  const k = route.length / total, from = a * k, to = Math.min(route.length, b * k), pts = segmentPoints(route, from, to);
  return { length: b - a, box: boxOf(pts.map((p) => p[0]), pts.map((p) => p[1])), line: segmentLine(pts), prof: segmentProfile(route, from, to) };
}

// S: the samples of the ride; from t0 during sec; length: of the segment (m).
// null: this ride does not say how far it went
export function traceOf(S, t0, sec, length) {
  if (!S.dist || S.dist.length !== S.t.length || !(sec >= 3)) return null;
  const step = sec < 60 ? 1 : sec < 600 ? 3 : Math.max(5, Math.ceil(sec / 4000)), n = Math.ceil(sec / step);
  const a = at(S.t, S.dist, t0), b = at(S.t, S.dist, t0 + sec);
  if (!(b - a > 1)) return null;
  const out = [0];
  for (let i = 1; i <= n; i++) {
    const d = ((at(S.t, S.dist, t0 + Math.min(sec, i * step)) - a) / (b - a)) * length;
    out.push(Math.round(Math.max(out[i - 1], Math.min(length, d))));
  }
  return { step, trace: packInts(out) };
}

// « step text » -> { step, d } or null
export function readTrace(text) {
  const [step, raw] = String(text || '').split(' '), d = unpackInts(raw || '');
  return +step > 0 && d && d.length > 1 ? { step: +step, d } : null;
}

// Where a passage is after t seconds: { d (m), v (m/s) }. The metres are whole
// numbers: a smooth curve goes through them, never backwards.
export function placeOn({ step, d }, sec, t) {
  const n = d.length - 1;
  if (t <= 0) return { d: 0, v: 0 };
  if (t >= sec) return { d: d[n], v: 0 };
  // (the last piece is shorter: the passage ends before its step does)
  const X = (i) => Math.min(sec, i * step), i = Math.min(n - 1, Math.floor(t / step)), h = X(i + 1) - X(i) || 1;
  const slope = (k) => (k < 0 || k >= n ? null : (d[k + 1] - d[k]) / (X(k + 1) - X(k) || 1));
  const own = slope(i), tan = (l, r) => (l == null ? r : r == null ? l : l * r <= 0 ? 0 : (2 * l * r) / (l + r));
  const m0 = tan(slope(i - 1), own), m1 = tan(own, slope(i + 1)), u = (t - X(i)) / h, u2 = u * u, u3 = u2 * u;
  return {
    d: (2 * u3 - 3 * u2 + 1) * d[i] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * d[i + 1] + (u3 - u2) * h * m1,
    v: Math.max(0, ((6 * u2 - 6 * u) * d[i]) / h + (3 * u2 - 4 * u + 1) * m0 + ((6 * u - 6 * u2) * d[i + 1]) / h + (3 * u2 - 2 * u) * m1),
  };
}

// When it was there (s)
export function timeAt({ step, d }, sec, m) {
  const n = d.length - 1;
  if (m >= d[n]) return sec;
  let i = 0, hi = n;
  while (hi - i > 1) {
    const k = (i + hi) >> 1;
    if (d[k] <= m) i = k;
    else hi = k;
  }
  const a = i * step, b = Math.min(sec, (i + 1) * step), w = d[i + 1] - d[i];
  return a + (w > 0 ? ((m - d[i]) / w) * (b - a) : 0);
}
