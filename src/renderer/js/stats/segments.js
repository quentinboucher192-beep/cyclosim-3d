// Segments: portions of road chosen by the rider on a GPX, and every time a
// ride went over them. Pure computations (no DOM, no storage).
//
// A segment keeps its own line (points), so it can be found in any ride that
// used the same road: another GPX, laps, a portion, or an outdoor ride
// imported from Strava. It has a direction: riding it backwards does not count.

import { powerIn } from './roadpower.js';

const EARTH_R = 6371008.8;
const DEG = Math.PI / 180;

export const SEGMENT_MIN = 100; // m
const TOL = 35; // m, how far from the road the track may be (GPS error)
const GATE = 40; // m, how far from its ends the ride may go by
const SHORT = 8; // m, what may be missing along the road at its ends (GPS error)

// ---------------------------------------------------------------- segment --

// Line of a segment on a route: one point every ~10 m, ends included.
export function segmentPoints(route, start, end) {
  const n = Math.max(2, Math.round((end - start) / 10) + 1);
  const out = [], p = {};
  for (let i = 0; i < n; i++) {
    route.sample(start + ((end - start) * i) / (n - 1), p);
    const [lat, lon] = route.latLon(p.x, p.z);
    out.push([Math.round(lat * 1e7) / 1e7, Math.round(lon * 1e7) / 1e7, Math.round(p.y * 10) / 10]);
  }
  return out;
}

// Length, climbing and gradients between two distances of a route.
export function segmentFacts(route, start, end) {
  const length = end - start;
  const gain = route.ascentBetween(start, end);
  const e0 = route.elevationAt(start), e1 = route.elevationAt(end);
  const max = route.steepest(start, end);
  return { length, gain, loss: Math.max(0, gain - (e1 - e0)), avg: length > 0 ? ((e1 - e0) / length) * 100 : 0, max, e0, e1 };
}

// Small profile { e[], g[] } for the cards (same form as the route cards).
export function segmentProfile(route, start, end, n = 160) {
  const e = [], g = [];
  for (let i = 0; i < n; i++) {
    const d = start + ((end - start) * i) / (n - 1);
    const h = (end - start) / (n - 1) / 2;
    e.push(Math.round(route.elevationAt(d) * 10) / 10);
    g.push(Math.round(route.meanGrade(Math.max(start, d - h), Math.min(end, d + h)) * 10) / 10);
  }
  return { e, g };
}

// The segment's line in a local metric frame, ready to be compared.
export function segmentLine(points) {
  const n = points.length;
  let la = 0, lo = 0;
  for (const p of points) {
    la += p[0];
    lo += p[1];
  }
  const lat0 = la / n, lon0 = lo / n;
  const kx = EARTH_R * Math.cos(lat0 * DEG) * DEG, ky = EARTH_R * DEG;
  const x = new Float64Array(n), y = new Float64Array(n), s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = (points[i][1] - lon0) * kx;
    y[i] = (points[i][0] - lat0) * ky;
    if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
  }
  const L = s[n - 1];
  // direction of the road at both ends, over some 25 m
  const dir = (a, b) => {
    const l = Math.hypot(x[b] - x[a], y[b] - y[a]) || 1;
    return [(x[b] - x[a]) / l, (y[b] - y[a]) / l];
  };
  let a = 1, b = n - 2;
  while (a < n - 1 && s[a] < 25) a++;
  while (b > 0 && L - s[b] < 25) b--;
  return { lat0, lon0, kx, ky, x, y, s, n, L, t0: dir(0, a), t1: dir(b, n - 1) };
}

// [minLat, minLon, maxLat, maxLon] of a list of [lat, lon] or of a ride.
export function boxOf(lats, lons) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < lats.length; i++) {
    const la = lats[i], lo = lons[i];
    if (la == null || lo == null || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
    if (la < a) a = la;
    if (la > c) c = la;
    if (lo < b) b = lo;
    if (lo > d) d = lo;
  }
  return a === Infinity ? null : [a, b, c, d].map((v) => Math.round(v * 1e5) / 1e5);
}

// Can a ride with this box contain the whole segment?
export function boxHolds(box, seg, margin = 0.0008) {
  return !!box && seg[0] >= box[0] - margin && seg[1] >= box[1] - margin * 1.6 && seg[2] <= box[2] + margin && seg[3] <= box[3] + margin * 1.6;
}

// --------------------------------------------------------------- passages --

// Every passage of a ride over the segment, in the right direction, from one
// end to the other: [{ t0, t1 }] in seconds of riding (stops excluded, as in
// the ride itself). S: the ride's samples (t, lat, lon, speed, dist), one a
// second.
//
// The moments when the ride goes by each end are found first; a passage is a
// start and an end with the right distance ridden in between, and a track
// that stays on the segment's road. Hairpins, where two parts of the road run
// side by side, need no guess about which one the rider is on: the distance
// ridden says how far along the segment they are.
export function findPasses(line, S) {
  const n = S && S.t ? Math.min(S.t.length, (S.lat || []).length, (S.lon || []).length) : 0;
  if (n < 5 || !(line.L > 20)) return [];
  const { x, y, s, L, n: m } = line, T = S.t;
  const X = new Float64Array(n), Y = new Float64Array(n), ok = new Uint8Array(n), D = new Float64Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    const la = S.lat[i], lo = S.lon[i];
    if (la == null || lo == null || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
    X[i] = (lo - line.lon0) * line.kx;
    Y[i] = (la - line.lat0) * line.ky;
    ok[i] = 1;
    any = true;
  }
  if (!any) return [];
  const V = (i) => Math.max(0, +(S.speed && S.speed[i]) || 0);
  const step = (i) => (i > 0 && i < n && ok[i] && ok[i - 1] ? Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]) : Infinity);
  // the track is cut between i-1 and i: a lap that starts again elsewhere, a
  // hole in the GPS track, the beginning or the end of the ride
  const cut = (i) => i <= 0 || i >= n || step(i) > 40 + 3 * Math.max(V(i), V(i - 1), 4) * Math.max(1, T[i] - T[i - 1]);
  // distance ridden: measured by the ride, else along the track
  const own = S.dist && S.dist.length >= n;
  for (let i = 1; i < n; i++) {
    let d = own ? S.dist[i] - S.dist[i - 1] : step(i);
    if (!(d >= 0) || d > 200) d = Math.min(200, V(i) * Math.max(0, T[i] - T[i - 1]));
    D[i] = D[i - 1] + d;
  }

  // The moments when the ride goes by one end of the segment (k), moving
  // along the direction `dir` after it (entering) or before it (leaving).
  const events = (k, dir, entering) => {
    const px = x[k], py = y[k], out = [];
    const along = (i) => (X[i] - px) * dir[0] + (Y[i] - py) * dir[1];
    const far = (i) => (ok[i] ? Math.hypot(X[i] - px, Y[i] - py) : Infinity);
    // Is a part of the road missing at this end? The ride begins after the start
    // of the segment, stops or turns back before its end: that is no passage.
    // i: a sample close to the line; the ride is followed from there (waiting
    // included), back towards the start or on towards the end.
    const missing = (i) => (entering ? along(i) : -along(i)), way = entering ? -1 : 1;
    let asked = NaN, answer = false;
    const short = (i) => {
      if (D[i] === asked) return answer; // it has not moved since
      asked = D[i];
      answer = false;
      let j = i, best = i, ends = false;
      while (!ends && Math.abs(D[j] - D[i]) < GATE + 20) {
        if (missing(j) < missing(best)) best = j;
        if (missing(best) <= SHORT) return false; // it goes by the line
        if (cut(entering ? j : j + 1)) ends = true;
        else j += way;
      }
      const miss = missing(best);
      if (ends) {
        // (the positions are lost but the ride goes on: that part was ridden)
        let k = j + way;
        while (k > 0 && k < n - 1 && !ok[k]) k += way;
        if (k >= 0 && k < n && miss <= Math.abs(D[k] - D[j]) + SHORT) return false;
        best = j;
      } else {
        let a = best, b = best;
        while (!cut(a) && D[best] - D[a] < 5) a--;
        while (!cut(b + 1) && D[b] - D[best] < 5) b++;
        const back = (X[best] - X[a]) * (X[b] - X[best]) + (Y[best] - Y[a]) * (Y[b] - Y[best]) < 0;
        if (!back) return false; // it goes on by a road beside (a bend seen by a GPS)
      }
      // (up to a second and a half is not seen between two samples)
      return (answer = miss > (entering ? 1.3 : 1.5) * V(best) + SHORT);
    };
    let before = Infinity, d = far(0), after;
    for (let i = 0; i < n; i++, before = d, d = after) {
      after = i + 1 < n ? far(i + 1) : Infinity;
      if (d > GATE + 30) continue;
      if ((d > before && !cut(i)) || (d > after && !cut(i + 1))) continue; // not the closest point
      // closest point on the steps around the sample
      let bd = d, bt = T[i], bk = i, f = 0, edge = true;
      for (const j of [i, i + 1]) {
        if (cut(j)) continue;
        const dx = X[j] - X[j - 1], dy = Y[j] - Y[j - 1], l2 = dx * dx + dy * dy;
        if (!(l2 > 0)) continue;
        const g = ((px - X[j - 1]) * dx + (py - Y[j - 1]) * dy) / l2;
        if (g <= 0 || g >= 1) continue;
        const e = Math.hypot(X[j - 1] + dx * g - px, Y[j - 1] + dy * g - py);
        if (e < bd) {
          bd = e;
          bt = T[j - 1] + g * (T[j] - T[j - 1]);
          bk = j - 1;
          f = g;
          edge = false;
        }
      }
      if (bd > GATE) continue;
      // the way the ride goes, over some 25 m
      let q = i, near = D[i];
      if (entering) {
        while (q + 1 < n && !cut(q + 1) && D[q] - near < 25) q++;
        if (D[q] - near < 5 || along(q) - along(i) < 0.4 * (D[q] - near)) continue;
      } else {
        while (q > 0 && !cut(q) && near - D[q] < 25) q--;
        if (near - D[q] < 5 || along(i) - along(q) < 0.4 * (near - D[q])) continue;
      }
      if (short(i)) continue;
      let bD = D[bk] + (bk + 1 < n ? f * (D[bk + 1] - D[bk]) : 0);
      // a lap, a way back or the ride itself that begins or stops here,
      // between two samples: up to one second is missing
      const a = along(i), v = V(i);
      if (edge && v > 0.5) {
        const back = !cut(i) && !cut(i + 1) && (X[i] - X[i - 1]) * (X[i + 1] - X[i]) + (Y[i] - Y[i - 1]) * (Y[i + 1] - Y[i]) < 0;
        if (entering && a > 0 && (cut(i) || back)) {
          const r = Math.min(a, 1.3 * v);
          bt -= r / v;
          bD -= r;
        } else if (!entering && a < 0 && (cut(i + 1) || back)) {
          const r = Math.min(-a, 1.5 * v);
          bt += r / v;
          bD += r;
        }
      }
      // the same passage by this end, seen twice (GPS noise, waiting on the
      // line): the closest one, and the last of those that are as close. At the
      // end of the segment, the first one if the rider only stands there since.
      const p = out[out.length - 1];
      if (p && bD - p.D < 40) {
        const stands = !entering && bd >= p.min - 5 && bD - p.D < bt - p.t;
        if (bd <= p.min + 5 && !stands) {
          p.t = bt;
          p.D = bD;
          p.i = i;
          p.min = Math.min(p.min, bd);
        }
      } else out.push({ t: bt, D: bD, i, min: bd });
    }
    return out;
  };

  const starts = events(0, line.t0, true);
  if (!starts.length) return [];
  const ends = events(m - 1, line.t1, false);

  // Does the ride follow the segment between these two moments?
  const gap = L / (m - 1), wide = Math.min(400, 50 + 0.03 * L);
  const follows = (a, b) => {
    const total = b.D - a.D, k = L / total, most = Math.max(40, 0.07 * total);
    let lost = 0;
    for (let i = a.i; i <= b.i; i++) {
      const d = i > a.i ? D[i] - D[i - 1] : 0;
      const at = Math.max(0, Math.min(L, (D[i] - a.D) * k));
      const lo = Math.max(0, Math.floor((at - wide) / gap)), hi = Math.min(m - 1, Math.ceil((at + wide) / gap));
      let on = false;
      if (ok[i]) {
        for (let q = lo; q < hi && !on; q++) {
          const dx = x[q + 1] - x[q], dy = y[q + 1] - y[q], l2 = dx * dx + dy * dy;
          const g = l2 > 0 ? Math.max(0, Math.min(1, ((X[i] - x[q]) * dx + (Y[i] - y[q]) * dy) / l2)) : 0;
          on = Math.hypot(x[q] + dx * g - X[i], y[q] + dy * g - Y[i]) <= TOL;
        }
      }
      if (!on) {
        lost += d;
        if (lost > most) return false;
      }
    }
    return true;
  };

  const passes = [];
  let free = -Infinity; // the end of the last passage
  const off = (a, e) => Math.abs(e.D - a.D - L), fits = (a, e) => a.t < e.t - 3 && off(a, e) <= 0.15 * L + 60;
  const better = (x, than) => x < than - 0.01 * L - 20;
  for (const e of ends) {
    if (e.t <= free) continue;
    // The last start that fits; an earlier one when the distance is clearly better
    // (hairpins one above the other: the road goes by the same place twice).
    let a = null;
    for (let k = starts.length - 1; k >= 0; k--) {
      const b = starts[k];
      if (b.t < free - 2 || !fits(b, e) || (a && !better(off(b, e), off(a, e)))) continue;
      if (follows(b, e)) a = b;
    }
    if (!a) continue;
    // The same for the end, further on
    let z = e;
    for (const f of ends) if (f.t > z.t && fits(a, f) && better(off(a, f), off(a, z)) && follows(a, f)) z = f;
    passes.push({ t0: Math.max(0, a.t), t1: z.t });
    free = z.t;
  }
  return passes;
}

// Average of a sample array between two times. Each sample stands for the
// time since the one before (the recorder averages the power that way).
function mean(T, A, t0, t1, skipNull = false) {
  let sum = 0, w = 0;
  if (!A) return null;
  let lo = 0, hi = T.length;
  while (lo < hi) {
    const q = (lo + hi) >> 1;
    if (T[q] <= t0) lo = q + 1;
    else hi = q;
  }
  for (let i = lo; i < T.length; i++) {
    const a = Math.max(t0, i ? T[i - 1] : 0), b = Math.min(t1, T[i]);
    if (b > a) {
      const v = A[i];
      if (!(skipNull && v == null)) {
        sum += (+v || 0) * (b - a);
        w += b - a;
      }
    }
    if (T[i] >= t1) break;
  }
  return w > 0 ? sum / w : null;
}

// The efforts of one ride on a segment: average power as it was produced (no
// normalised power), divided by the weight on that day; average speed over
// the length of the segment.
// A passage counts only when the rider was in front of their group from one end to the
// other (samples.draft; sim/draft.js). any: the others too, marked « drafted ».
// prof: the profile of the segment, for the rides whose watts are estimated.
export function effortsOf(line, length, doc, any = false, prof = null) {
  const S = doc && doc.samples;
  if (!S || !S.t || (doc.route && doc.route.synthetic)) return [];
  const kg = (doc.profile && doc.profile.weightKg) || null;
  const out = [];
  for (const p of findPasses(line, S)) {
    const sec = p.t1 - p.t0, drafted = shelteredIn(S, p.t0, p.t1);
    if (drafted && !any) continue;
    const w = mean(S.t, doc.est ? powerIn(doc, p, { length, prof }) : S.power, p.t0, p.t1);
    if (w == null) continue;
    const hr = mean(S.t, S.hr, p.t0, p.t1, true), cad = mean(S.t, S.cad, p.t0, p.t1, true);
    const speed = length / sec;
    if (!(speed > 0.4) || speed > 35) continue; // not a ride along the road
    out.push({
      ride: doc.id,
      t0: Math.round(p.t0 * 10) / 10,
      sec: Math.round(sec * 10) / 10,
      w: Math.round(w * 10) / 10,
      kg,
      wkg: kg ? Math.round((w / kg) * 1000) / 1000 : null,
      kmh: Math.round(speed * 3.6 * 100) / 100,
      hr: hr ? Math.round(hr) : null,
      cad: cad ? Math.round(cad) : null,
      ...(drafted ? { drafted } : {}),
      ...(doc.est ? { est: true } : {}),
    });
  }
  return out;
}

// Was somebody in front at any moment between t0 and t1? (a sample tells the second before it)
export function shelteredIn(S, t0, t1) {
  if (!S.draft) return false;
  for (let i = 0; i < S.t.length; i++) if (S.draft[i] != null && S.t[i] > t0 && S.t[i] - 1 < t1) return true;
  return false;
}

// ---------------------------------------------------------------- ranking --

export const RANKS = [
  { id: 'wkg', label: 'W/kg' },
  { id: 'kmh', label: 'Vitesse' },
  { id: 'w', label: 'Puissance' },
];

// Best efforts first; equal values: the faster, then the older one.
export function rankEfforts(efforts, by = 'wkg') {
  const v = (e) => (e[by] == null ? -Infinity : e[by]);
  return efforts.slice().sort((a, b) => v(b) - v(a) || a.sec - b.sec || String(a.date || '').localeCompare(String(b.date || '')));
}
