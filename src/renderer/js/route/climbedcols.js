// The great climbs of the application a ride went up, wherever it was ridden: the foot,
// three places on the way and the top, in this order, each at less than 120 m.
import { CLASSICS } from './classics.js';

let marks = null;
function read() {
  return CLASSICS.map((c) => {
    const p = c.points(), at = [0];
    const far = (a, b) => Math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
    for (let i = 1; i < p.length; i++) at.push(at[i - 1] + far(p[i - 1], p[i]));
    return { id: c.id, list: [0.01, 0.25, 0.5, 0.75, 0.985].map((k) => p[at.findIndex((d) => d >= k * at[at.length - 1])]) };
  });
}
// S: the samples; box: [minLat, minLon, maxLat, maxLon] of the ride -> [{ id, sec }]
export function climbedCols(S, box) {
  if (!box || !S.lat) return [];
  const out = [];
  for (const { id, list } of (marks = marks || read())) {
    if (list.some(([a, b]) => a < box[0] - 0.002 || a > box[2] + 0.002 || b < box[1] - 0.003 || b > box[3] + 0.003)) continue;
    const kx = 111320 * Math.cos((list[0][0] * Math.PI) / 180);
    let k = 0, from = 0, sec = Infinity;
    for (let i = 0; i < S.lat.length; i++) {
      const near = (q) => Math.hypot((S.lat[i] - q[0]) * 111320, (S.lon[i] - q[1]) * kx) < 120;
      // (at the foot again: the climb starts from there)
      if (k <= 1 && near(list[0])) (k = 1), (from = S.t[i]);
      else if (k && near(list[k]) && ++k === list.length) {
        sec = Math.min(sec, S.t[i] - from);
        k = 0;
      }
    }
    if (sec < Infinity) out.push({ id, sec: Math.round(sec) });
  }
  return out;
}
