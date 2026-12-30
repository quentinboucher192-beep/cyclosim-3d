// The traffic lights and the stops around the track that is being drawn: those that are
// met on it, and all the others within a kilometre, whatever road they are on.
import { api } from '../api.js';
import { alongRoute } from '../route/signs.js';
import { world } from './slippy.js';

export const REACH = 1000; // m on each side of the track
const LAT = 111195; // m in a degree of latitude
const SAME = { light: 35, stop: 12 }; // m: the posts of one crossing make one mark
const PIECE = 3000; // m of track looked at with one box

/** points: [[lat, lon], …], 5 m to 60 m apart -> boxes that hold them and what is around */
function boxesOf(points) {
  const out = [];
  let b = null, far = 0;
  points.forEach((p, i) => {
    const kx = LAT * Math.cos((p[0] * Math.PI) / 180), y = REACH / LAT, x = REACH / kx;
    if (i) far += Math.hypot((p[0] - points[i - 1][0]) * LAT, (p[1] - points[i - 1][1]) * kx);
    if (!b || far > PIECE) out.push((b = [90, 180, -90, -180])), (far = 0);
    b[0] = Math.min(b[0], p[0] - y);
    b[1] = Math.min(b[1], p[1] - x);
    b[2] = Math.max(b[2], p[0] + y);
    b[3] = Math.max(b[3], p[1] + x);
  });
  return out;
}

/** near: [lat, lon, what, …]; on: those of the track -> the others within REACH, one for each crossing */
export function besides(points, near, on = []) {
  if (!points.length) return [];
  const [lat0, lon0] = points[0], kx = LAT * Math.cos((lat0 * Math.PI) / 180), xy = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * LAT];
  const key = (x, y, s) => Math.floor(x / s) * 1e6 + Math.floor(y / s);
  const track = new Map(), marks = new Map(), out = [];
  const near9 = (map, x, y, s, test) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = map.get(key(x + a * s, y + b * s, s));
      if (cell && cell.some(([u, v]) => test(Math.hypot(u - x, v - y)))) return true;
    }
    return false;
  };
  const put = (map, x, y, s) => {
    const k = key(x, y, s);
    if (map.has(k)) map.get(k).push([x, y]);
    else map.set(k, [[x, y]]);
  };
  let last = null;
  for (const p of points) {
    const [x, y] = xy(p[0], p[1]);
    if (last && Math.hypot(x - last[0], y - last[1]) < 40) continue;
    put(track, x, y, REACH);
    last = [x, y];
  }
  const seen = { light: marks, stop: new Map() };
  for (const q of on) put(seen[q.kind], ...xy(q.lat, q.lon), SAME[q.kind]);
  for (let i = 0; i < near.length; i += 3) {
    const kind = near[i + 2] & 128 ? 'light' : 'stop', [x, y] = xy(near[i], near[i + 1]), s = SAME[kind];
    if (near9(seen[kind], x, y, s, (d) => d < s) || !near9(track, x, y, REACH, (d) => d <= REACH)) continue;
    put(seen[kind], x, y, s);
    out.push({ kind, lat: near[i], lon: near[i + 1] });
  }
  return out;
}

const placed = (q) => ({ kind: q.kind, at: world(q.lat, q.lon) });

/** route: the one of the track, null while it has one point only -> { on, near }: [{ kind, at: [u, v] }]. Never throws. */
export async function signsAround(points, route) {
  try {
    const got = await api.signs(boxesOf(points)), on = route ? alongRoute(route, got) : [];
    return { on: on.map(placed), near: besides(points, got, on).map(placed) };
  } catch (e) {
    console.info('signs', e.message);
    return { on: [], near: [] };
  }
}
