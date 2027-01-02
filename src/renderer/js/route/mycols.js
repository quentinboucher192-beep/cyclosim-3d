// A climb made by the rider: the same figures as the climbs of the application.
import { COLS, encode } from './cols.js';
import { miniProfile, routeMeta } from './route.js';

export const COL_MIN = 500, COL_GRADE = 2; // m, %
const r1 = (v) => Math.round(v * 10) / 10;

/** Difficulty (km × %²), mean gradient and steepest kilometre */
export function climbFacts(r) {
  const L = r.length, z = (d) => r.elevationAt(Math.max(0, Math.min(L, d)));
  let score = 0, max = 0;
  for (let d = 0; d < L; d += 100) {
    const to = Math.min(L, d + 100), g = ((z(to + 100) - z(d - 100)) / (Math.min(L, to + 100) - Math.max(0, d - 100))) * 100;
    if (g > 0) score += (g * g * (to - d)) / 1000;
  }
  for (let d = 0; d + 1000 <= L; d += 100) max = Math.max(max, (z(d + 1000) - z(d)) / 10);
  const avg = r1(((z(L) - z(0)) / L) * 100);
  return { score: Math.round(score), max: r1(Math.max(max, avg)), avg };
}

/** Why this road cannot be kept as a climb, or '' */
export function climbFault(r) {
  const { avg } = climbFacts(r);
  if (r.length < COL_MIN) return `Trop court : ${COL_MIN} m au moins.`;
  if (avg <= -COL_GRADE) return 'Le sommet est plus bas que le pied : cliquez « Inverser ».';
  return avg < COL_GRADE ? `Trop plat : ${COL_GRADE} % de moyenne au moins.` : '';
}

// The massif of the climbs around it, when there are some
function massifAt([lat, lon]) {
  let best = '', d = 40;
  for (const c of COLS) {
    if (c.mine) continue;
    const m = c.marks[7], k = Math.hypot((m[0] - lat) * 111.2, (m[1] - lon) * 111.2 * Math.cos((lat * Math.PI) / 180));
    if (k < d) [best, d] = [c.massif, k];
  }
  return best;
}

export function climbEntry({ id, name, from, route, points }) {
  const m = routeMeta(route), L = route.length, p = {}, at = (d) => {
    route.sample(d, p);
    return route.latLon(p.x, p.z).map((v) => Math.round(v * 1e5) / 1e5);
  }, marks = Array.from({ length: 8 }, (_, i) => at((L * i) / 7));
  return {
    id, name, from, massif: massifAt(marks[7]), km: r1(L / 1000), up: m.ascent, top: m.maxEle, ...climbFacts(route), peak: r1(route.stats.maxGrade), marks,
    meta: { distance: Math.round(L), ascent: m.ascent, maxEle: m.maxEle, minEle: m.minEle, trk: m.trk, prof: miniProfile(route) }, d: encode(points),
  };
}
