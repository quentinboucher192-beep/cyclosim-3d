// The traffic lights and the stop signs met along a route, in the direction it is
// ridden: those of the other roads of a junction, and those of the other way, are left
// out. From the map of OpenStreetMap that comes with the application (src/main/signs.js).
import { api } from '../api.js';

export const SIGNS = 1; // (another way of finding them: found again)
export const KINDS = {
  light: { name: 'Feu rouge', many: 'feux', color: '#ff4d4d' },
  stop: { name: 'Stop', many: 'stops', color: '#ff8f8f' },
};
const ALL = 120, BOTH = 121;
const WIDE = 14, NEAR = 8; // m beside the track, at most, for a light and for a stop (the roads of a GPX are a few metres off;
// a stop further away is nearly always the one of the road beside)
const TURN = 50; // ° between the way one rides and the way it applies to
const SAME = 38; // m: the lights of one junction make one stop
const BACK = 9; // m before the middle of a junction: where one waits when the map puts the light in it

const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** The boxes that hold the route, piece after piece */
function boxesOf(route) {
  const out = [], every = Math.max(1, Math.round(3000 / route.ds)), m = 40, kx = m / route.kx, kz = m / route.kz;
  for (let i = 0; i < route.n - 1; i += every) {
    const b = [90, 180, -90, -180];
    for (let j = i; j <= Math.min(route.n - 1, i + every); j += 1) {
      const [lat, lon] = route.latLon(route.x[j], route.z[j]);
      b[0] = Math.min(b[0], lat);
      b[1] = Math.min(b[1], lon);
      b[2] = Math.max(b[2], lat);
      b[3] = Math.max(b[3], lon);
    }
    out.push([b[0] - kz, b[1] - kx, b[2] + kz, b[3] + kx]);
  }
  return out;
}

/** near: [lat, lon, what, …] -> [{ d (m along the route), kind, lat, lon }] in the order they are met */
export function alongRoute(route, near) {
  const { n, ds, x, z, tx, tz } = route, S = 60, grid = new Map(), key = (a, b) => `${Math.floor(a / S)} ${Math.floor(b / S)}`;
  const [lat0, lon0] = route.latLon(0, 0), step = Math.max(1, Math.floor(4 / ds)), met = [];
  for (let i = 0; i < n; i += step) {
    const k = key(x[i], z[i]);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  const heading = (i) => (Math.atan2(tx[i], -tz[i]) * 180) / Math.PI; // (z goes south)
  for (let q = 0; q < near.length; q += 3) {
    const lat = near[q], lon = near[q + 1], w = near[q + 2], X = (lon - lon0) * route.kx, Z = -(lat - lat0) * route.kz, cand = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get(key(X + a * S, Z + b * S)) || []) if (Math.hypot(x[i] - X, z[i] - Z) < WIDE + step * ds) cand.push(i);
    cand.sort((a, b) => a - b);
    // each time the route goes by
    for (let i = 0; i < cand.length; ) {
      let j = i, best = cand[i], far = Infinity;
      for (; j < cand.length && (j === i || cand[j] - cand[j - 1] <= Math.max(step, 30 / ds)); j++) {
        for (let k = Math.max(0, cand[j] - step); k <= Math.min(n - 1, cand[j] + step); k++) {
          const g = Math.hypot(x[k] - X, z[k] - Z);
          if (g < far) (far = g), (best = k);
        }
      }
      i = j;
      if (far > (w & 128 ? WIDE : NEAR)) continue;
      const what = w & 127, d = best * ds;
      if (what < ALL) {
        // (just before a bend the tangent has turned already)
        const before = heading(Math.max(0, best - Math.round(8 / ds)));
        if (Math.min(apart(heading(best), what * 3), apart(before, what * 3)) > TURN) continue;
      }
      met.push({ d: Math.max(0, what === ALL ? d - BACK : d), kind: w & 128 ? 'light' : 'stop', lat, lon, far, sure: what < ALL });
    }
  }
  met.sort((a, b) => a.d - b.d);
  const out = [];
  for (const m of met) {
    const last = out.at(-1);
    if (!last || m.d - last.end > SAME || (m.kind !== last.kind && m.d - last.end > 12)) out.push({ ...m, end: m.d });
    else {
      last.end = m.d;
      if (m.kind === 'light' && last.kind === 'stop') last.kind = 'light';
    }
  }
  // (one cannot stop before having started, nor after the end)
  return out.filter((m) => m.d > 5 && m.d < route.length - 2).map((m) => ({ d: Math.round(m.d * 10) / 10, kind: m.kind, lat: m.lat, lon: m.lon }));
}

/** The map holds France and what is around it */
export const covered = (route) => [0, route.n >> 1, route.n - 1].every((i) => {
  const [lat, lon] = route.latLon(route.x[i], route.z[i]);
  return lat > 41.2 && lat < 51.2 && lon > -5.3 && lon < 9.7;
});

const known = new WeakMap();
/** The lights and stops of a route; [] where the map has none. Never throws. */
export function signsOf(route) {
  if (!known.has(route)) known.set(route, (async () => {
    try {
      return alongRoute(route, await api.signs(boxesOf(route)));
    } catch (e) {
      console.info('signs', e.message);
      return [];
    }
  })());
  return known.get(route);
}
export const countOf = (list) => ({ light: list.filter((s) => s.kind === 'light').length, stop: list.filter((s) => s.kind === 'stop').length });

/** The same along what is ridden (laps, there and back, portions): [{ s, kind, d }] of one round */
export function signsOnPath(path, list) {
  if (path.legs) return [];
  return list.filter((q) => q.d >= path.start && q.d <= path.end).map((q) => ({ ...q, s: q.d - path.start }));
}

/** Those of the next metres, s from the rider: [{ s, kind }]; on: signsOnPath, or the ones of the route for a session laid on it */
export function signsAhead(path, on, list, s, len) {
  if (path.legs) {
    const at = path.locate(s, {}), q = path.legs[at.leg ?? path.now];
    return q ? list.filter((x) => x.d > at.d && x.d < Math.min(q.end, at.d + len)).map((x) => ({ s: x.d - at.d, kind: x.kind })) : [];
  }
  const out = [], C = path.cycleLength, first = Math.floor(s / C);
  for (let k = first; k <= Math.floor((s + len) / C); k++) for (const q of on) {
    const v = k * C + q.s;
    if (v > s && v < s + len && v <= path.total) out.push({ s: v - s, kind: q.kind });
  }
  return out;
}
