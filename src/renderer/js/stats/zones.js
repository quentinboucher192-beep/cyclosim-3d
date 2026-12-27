// The time spent in each power zone, read from the watts of every second of a ride.
import { ZONES } from '../workout/workout.js';

/** Seconds in Z1…Z7, for the FTP of that day; null without a power meter */
export function zonesOf(samples, ftp) {
  const { power = [], t = [] } = samples || {}, out = ZONES.map(() => 0);
  if (!(ftp > 0) || !power.some((w) => w > 0)) return null;
  for (let i = 0; i < power.length; i++) {
    // (a stop between two seconds recorded is nobody's effort)
    const dt = i ? Math.min(5, Math.max(0, t[i] - t[i - 1])) || 0 : 1, pct = (100 * (power[i] || 0)) / ftp;
    out[ZONES.findIndex((z) => pct < z.max)] += dt;
  }
  return out.map(Math.round);
}

/** Whole percentages that make 100 */
export function sharesOf(zones) {
  const all = zones.reduce((a, b) => a + b, 0);
  if (!all) return zones.map(() => 0);
  const exact = zones.map((s) => (100 * s) / all), out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, left = 100 - out.reduce((a, b) => a + b, 0); k < left; k++) out[order[k][1]]++;
  return out;
}

export const addZones = (a, b) => (a && b ? a.map((s, i) => s + b[i]) : a || b || null);
