// A route as a FIT course: the file that a Garmin watch or bike computer follows
// outside. Its line with the altitudes, a pace for the « virtual partner », and
// the foot and the top of each climb as course points.
import { fitWriter, FIT_EPOCH, semi } from './fit.js';

const APART = 8, MOST = 6000; // metres between two points; points in a file
const CLIMB = { 4: 10, 3: 11, 2: 12, 1: 13, HC: 14 }, SUMMIT = 1, GENERIC = 0; // kinds of course points

function metres(a, b) {
  const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r), y = (b[0] - a[0]) * r;
  return Math.hypot(x, y) * 6371008.8;
}

// The line of the route: [{ lat, lon, ele, s }], s in metres from the start.
export function courseLine(points) {
  let total = 0;
  const all = points.map((p, i) => ({ lat: p[0], lon: p[1], ele: p[2], s: (total += i ? metres(points[i - 1], p) : 0) }));
  const step = Math.max(APART, total / MOST), out = [];
  for (const p of all) if (!out.length || p.s - out[out.length - 1].s >= step) out.push(p);
  const last = all[all.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

// climbs: [{ start, end, name, cat, avg, length }], in metres along `length`, the
// length of the route in the app (its line is a little smoother than the file).
// timeAt(s): seconds from the start, at the pace that is expected.
export function encodeCourse({ name, points, length, climbs = [], timeAt = (s) => s / 7, now = Date.now() }) {
  const line = courseLine(points), end = line[line.length - 1], k = length > 0 ? length / (end.s || 1) : 1;
  const f = fitWriter(), start = Math.floor(now / 1000) - FIT_EPOCH, sec = (p) => Math.round(timeAt(p.s * k));
  const place = (p) => ({ lat: semi(p.lat), lon: semi(p.lon) });
  let up = 0, down = 0;
  for (let i = 1; i < line.length; i++) {
    const d = (line[i].ele || 0) - (line[i - 1].ele || 0);
    if (d > 0) up += d;
    else down -= d;
  }
  f.write('file_id', { type: 6, manufacturer: 255, product: 1, serial: 1 + (start % 4e9), time_created: start });
  f.write('course', { sport: 2, name });
  f.write('course_lap', {
    timestamp: start, start_time: start, start_lat: semi(line[0].lat), start_lon: semi(line[0].lon), end_lat: semi(end.lat), end_lon: semi(end.lon),
    total_elapsed_time: sec(end) * 1000, total_timer_time: sec(end) * 1000, total_distance: end.s * 100, total_ascent: up, total_descent: down,
  });
  f.write('event', { timestamp: start, event: 0, event_type: 0, event_group: 0 });
  for (const p of line) f.write('course_record', { timestamp: start + sec(p), ...place(p), altitude: p.ele == null ? null : (p.ele + 500) * 5, distance: p.s * 100 });
  const marks = [], near = (s) => line.reduce((a, p) => (Math.abs(p.s * k - s) < Math.abs(a.s * k - s) ? p : a), line[0]);
  for (const c of climbs) {
    const km = (c.length / 1000).toFixed(1).replace('.', ',');
    marks.push({ p: near(c.start), type: CLIMB[c.cat] ?? GENERIC, name: `${km} km à ${Math.round(c.avg)}%` });
    marks.push({ p: near(c.end), type: SUMMIT, name: c.name });
  }
  marks.sort((a, b) => a.p.s - b.p.s).forEach((m, i) => f.write('course_point', { message_index: i, timestamp: start + sec(m.p), ...place(m.p), distance: m.p.s * 100, type: m.type, name: m.name }));
  f.write('event', { timestamp: start + sec(end), event: 0, event_type: 4, event_group: 0 });
  return f.finish();
}
