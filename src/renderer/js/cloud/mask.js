// What is taken out of a route before it leaves this computer: its beginning and
// its end, that would say where the rider lives. Pure computations.
const DEG = Math.PI / 180, R = 6371008.8;
export const metres = (a, b) => R * DEG * Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos(((a[0] + b[0]) / 2) * DEG));

export function lengths(points) {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + metres(points[i - 1], points[i]));
  return s;
}

// The part between two distances, both ends included.
export function cut(points, a, b, s = lengths(points)) {
  const at = (d) => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i++;
    const w = s[i] - s[i - 1], f = w > 0 ? Math.max(0, Math.min(1, (d - s[i - 1]) / w)) : 0, p = points[i - 1], q = points[i];
    return [0, 1, 2].map((k) => (p[k] || 0) + f * ((q[k] || 0) - (p[k] || 0)));
  };
  return [at(a), ...points.filter((_, i) => s[i] > a + 0.5 && s[i] < b - 0.5), at(b)];
}

// Without everything that is within `radius` metres of the start (up to the first
// time the road goes out of there), and the same for the end. more: 0 to 1, by
// chance: the exact distance says nothing.
// -> { points, from, to (m on the whole route), again: [m] where the road that is
// left comes back close to one of these places } or null: too short
export function maskEnds(points, radius, more = Math.random()) {
  const s = lengths(points), L = s[s.length - 1];
  if (!(radius > 0)) return { points: points.map((p) => p.slice(0, 3)), from: 0, to: L, again: [] };
  const r = radius * (1 + 0.3 * more), home = points[0], end = points[points.length - 1];
  let i = 0, j = points.length - 1;
  while (i < points.length && (metres(points[i], home) < r || s[i] < r)) i++;
  while (j >= 0 && (metres(points[j], end) < r || L - s[j] < r)) j--;
  if (i >= j) return null;
  const from = s[i], to = s[j];
  if (to - from < 500) return null;
  const again = [];
  let inside = true; // (the first points are close to it: not a return)
  for (let k = i; k <= j; k++) {
    const near = Math.min(metres(points[k], home), metres(points[k], end)) < r;
    if (near && !inside) again.push(s[k]);
    inside = near;
  }
  return { points: cut(points, from, to, s), from, to, again };
}

// Never more than `most` points: the closest ones to each other go first.
export function thin(points, most = 20000) {
  for (let gap = 2; points.length > most; gap *= 1.5) {
    let last = points[0];
    points = points.filter((p, i) => i === 0 || i === points.length - 1 || (metres(last, p) >= gap && ((last = p), true)));
  }
  return points;
}
