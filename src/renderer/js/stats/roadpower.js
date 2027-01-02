// The watts of a passage over a segment without a power meter, second by second:
// what it takes to go at that speed, on that gradient, with that weight, and to
// gain or lose speed. The gradient is that of the segment (the altitude of a GPS
// is not good enough). The wind and the shelter of other riders are not known:
// close on a climb, only an idea on the flat. Pure.
import { BikePhysics, G } from '../sim/physics.js';

const mean = (A, i, h, a, b) => {
  let s = 0, n = 0;
  for (let j = Math.max(a, i - h); j <= Math.min(b, i + h); j++) (s += A[j]), n++;
  return s / n;
};

/**
 * @param {object} doc  a ride: samples { t, dist, speed, alt }, profile.weightKg, bike { bikeKg, cda, crr }
 * @param {object} p    the passage { t0, t1 }
 * @param {object} seg  the segment { length, prof: { e } }
 * @returns {number[]}  as many as there are samples, null outside the passage
 */
export function powerIn(doc, { t0, t1 }, seg) {
  const S = doc.samples, T = S.t, n = T.length, out = Array(n).fill(null), b = doc.bike || {};
  const ph = new BikePhysics({ riderKg: doc.profile.weightKg || 75, bikeKg: b.bikeKg, cda: b.cda, crr: b.crr });
  let i0 = 0, i1 = n - 1;
  while (i0 < n - 1 && T[i0] <= t0) i0++;
  while (i1 > i0 && T[i1 - 1] >= t1) i1--;
  const from = Math.max(0, i0 - 8), to = Math.min(n - 1, i1 + 8), V = Array(n);
  for (let i = from; i <= to; i++) V[i] = mean(S.speed, i, 2, from, to);
  const d0 = S.dist[Math.max(0, i0 - 1)], k = seg.length / Math.max(1, S.dist[i1] - d0), E = seg.prof && seg.prof.e;
  const high = (x) => {
    const f = Math.max(0, Math.min(1, x / seg.length)) * (E.length - 1), i = Math.min(E.length - 2, Math.floor(f));
    return E[i] + (E[i + 1] - E[i]) * (f - i);
  };
  // (never closer than the points of the profile)
  const h = E ? Math.max(25, seg.length / (E.length - 1)) : 0, raw = Array(n);
  for (let i = from; i <= to; i++) {
    const x = Math.max(0, Math.min(seg.length, (S.dist[i] - d0) * k)), v = V[i];
    let slope;
    if (E) {
      const lo = Math.max(0, x - h), hi = Math.min(seg.length, x + h);
      slope = (high(hi) - high(lo)) / Math.max(1, hi - lo);
    } else {
      const lo = Math.max(from, i - 10), hi = Math.min(to, i + 10), d = S.dist[hi] - S.dist[lo];
      slope = d > 5 && S.alt ? (S.alt[hi] - S.alt[lo]) / d : 0;
    }
    const a = Math.max(from, i - 2), z = Math.min(to, i + 2), gain = z > a ? (V[z] - V[a]) / Math.max(1, T[z] - T[a]) : 0;
    const c = 1 / Math.hypot(1, slope), rho = BikePhysics.airDensity(E ? high(x) : (S.alt && S.alt[i]) || 0);
    raw[i] = v < 0.5 ? 0 : (v * (ph.mass * G * c * (slope + ph.crr) + 0.5 * rho * ph.cda * v * v + ph.inertialMass * gain)) / ph.eff;
  }
  // (nobody pedals backwards: downhill or on the brakes, 0)
  for (let i = i0; i <= i1; i++) out[i] = Math.round(Math.max(0, Math.min(1500, mean(raw, i, 2, from, to))));
  return out;
}

// The samples of a ride with these watts, for the curves of one passage
export const withPower = (doc, e, seg) => (doc.est ? { ...doc.samples, power: powerIn(doc, { t0: e.t0, t1: e.t0 + e.sec }, seg) } : doc.samples);
