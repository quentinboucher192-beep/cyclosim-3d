// The climbs of the application a ride went up, wherever it was ridden (here, or
// outside: an activity imported from Strava): from the foot to the top, by eight
// places of the road in this order, each at less than 120 m.
import { COLS } from './cols.js';

const NEAR = 120;
// S: { lat, lon, t }: samples or points of a track, without t when the times are
// not known; box: [minLat, minLon, maxLat, maxLon] of it -> [{ id, sec }], sec null
// when the time from the very foot is not known; cols: the climbs looked for
export function climbedCols(S, box, cols = COLS) {
  if (!box || !S.lat) return [];
  const out = [], n = S.lat.length;
  for (const { id, marks } of cols) {
    if (marks.some(([a, b]) => a < box[0] - 0.002 || a > box[2] + 0.002 || b < box[1] - 0.003 || b > box[3] + 0.003)) continue;
    const kx = 111320 * Math.cos((marks[0][0] * Math.PI) / 180), X = (i) => S.lon[i] * kx, Y = (i) => S.lat[i] * 111320;
    // (the points of a track can be far from each other: the line between them counts)
    const near = (i, q) => {
      const px = q[1] * kx, py = q[0] * 111320, x = X(i), y = Y(i);
      if (!(Math.abs(y) > 0)) return false;
      if (Math.hypot(x - px, y - py) < NEAR) return true;
      if (!i || !(Math.abs(Y(i - 1)) > 0)) return false;
      const dx = x - X(i - 1), dy = y - Y(i - 1), l = dx * dx + dy * dy;
      if (l < 1 || l > 640000) return false; // (a hole in the track is not a road)
      const f = Math.max(0, Math.min(1, ((px - x + dx) * dx + (py - y + dy) * dy) / l));
      return Math.hypot(x - dx + f * dx - px, y - dy + f * dy - py) < NEAR;
    };
    let k = 0, from = null, sec = Infinity, done = false;
    for (let i = 0; i < n; i++) {
      // (at the foot again: the climb starts from there. One can also join it a little higher)
      if (k <= 2 && near(i, marks[0])) (k = 1), (from = S.t ? S.t[i] : null);
      else if (!k && near(i, marks[1])) (k = 2), (from = null);
      else if (k && near(i, marks[k]) && ++k === marks.length) {
        done = true;
        if (from != null) sec = Math.min(sec, S.t[i] - from);
        k = 0;
      }
    }
    if (done) out.push({ id, sec: sec < Infinity ? Math.round(sec) : null });
  }
  return out;
}
