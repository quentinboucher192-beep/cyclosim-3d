// The track of a route was changed: where each place of the old one is on the new one.
// What hangs on a route by a distance (portions, segments, names, pictures) follows.
const STEP = 20; // m between two places that are looked for
const NEAR = 18; // m: the same road, drawn again
const AHEAD = 60; // m further on, the two must still be side by side

/** The same line, point by point (the altitudes may differ)? a, b: [[lat, lon, …]] */
export function sameWay(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += Math.max(1, Math.floor(a.length / 400))) if (Math.abs(a[i][0] - b[i][0]) > 1e-5 || Math.abs(a[i][1] - b[i][1]) > 1e-5) return false;
  return true;
}

/** -> at(d): the distance on `now` of what is at d on `was`, or null when the road is no longer the same */
export function follow(was, now) {
  const n = Math.floor(was.length / STEP), p = {}, q = {};
  const spot = (d) => {
    was.sample(d, p);
    const [lat, lon] = was.latLon(p.x, p.z);
    return [(lon - now.lon0) * now.kx, -(lat - now.lat0) * now.kz, p.tx, p.tz];
  };
  const old = Array.from({ length: n + 1 }, (_, i) => spot(i * STEP));
  // (how far apart, or far away when they do not go the same way)
  const gap = (s, d) => {
    if (d < 0 || d > now.length) return Infinity;
    now.sample(d, q);
    return s[2] * q.tx + s[3] * q.tz < 0.3 ? Infinity : Math.hypot(q.x - s[0], q.z - s[1]);
  };
  // the nearest place around d
  const settle = (s, d, wide = 25) => {
    let best = null, least = NEAR;
    for (let e = Math.max(0, d - wide); e <= Math.min(now.length, d + wide); e += now.ds) {
      const g = gap(s, e);
      if (g < least) (least = g), (best = e);
    }
    return best;
  };
  const met = new Array(n + 1).fill(null);
  // what did not change at the start, then at the end
  let a = 0, d = 0, b = n, e = now.length - (was.length - n * STEP);
  for (let f; a <= n && (f = settle(old[a], d)) != null; a++) (met[a] = f), (d = f + STEP);
  for (let f; b >= a && (f = settle(old[b], e)) != null && f >= d - STEP; b--) (met[b] = f), (e = f - STEP);
  // between the two: the stretches that are still there, in their order
  const last = e + STEP, k = Math.round(AHEAD / STEP);
  for (let i = a, from = d; i <= b; ) {
    let f = null;
    for (let x = from; x <= last && f == null; x += STEP) if (gap(old[i], x) < NEAR * 1.6) {
      const g = settle(old[i], x);
      if (g != null && (i + k > n || settle(old[i + k], g + AHEAD, 30) != null)) f = g;
    }
    if (f == null) {
      i++;
      continue;
    }
    for (; i <= b && f != null; f = i <= b ? settle(old[i], f + STEP) : null) met[i++] = from = f;
  }
  return (x) => {
    const u = Math.max(0, Math.min(n, x / STEP)), i = Math.floor(u), j = Math.min(n, i + 1);
    if (x > n * STEP && met[n] != null) return Math.min(now.length, met[n] + x - n * STEP);
    if (met[i] == null && met[j] == null) return null;
    if (met[i] == null || met[j] == null) return Math.abs(u - (met[i] == null ? j : i)) < 0.75 ? met[i] ?? met[j] : null;
    return met[i] + (met[j] - met[i]) * (u - i);
  };
}

/** A stretch of the old track on the new one: { start, end }, or null when its road changed */
export function followStretch(at, start, end) {
  const a = at(start), b = at(end), L = end - start;
  if (a == null || b == null || Math.abs(b - a - L) > Math.max(40, L * 0.02)) return null;
  for (let d = start; d < end; d += STEP) {
    const m = at(d);
    if (m == null || Math.abs(m - a - (d - start)) > Math.max(60, L * 0.03)) return null;
  }
  return { start: a, end: b };
}

/** doc.portions on the new track. -> { portions, lost: how many of the rider's own are gone } */
export function followPortions(portions, at) {
  if (!portions) return { portions: undefined, lost: 0 };
  const move = (q) => {
    const s = followStretch(at, q.start, q.end);
    return s && { ...q, start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10 };
  };
  const mine = portions.mine && portions.mine.map(move).filter(Boolean), b = portions.banner || { all: null, set: [] };
  // (none of them left: back to the automatic cut)
  return {
    portions: { v: 1, mine: mine && mine.length ? mine : portions.mine && !portions.mine.length ? [] : null, banner: { ...b, set: (b.set || []).map(move).filter(Boolean) } },
    lost: portions.mine ? portions.mine.length - mine.length : 0,
  };
}
