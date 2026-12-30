// « Le grand voyage »: every kilometre ridden, at home or outside, moves the rider along a
// real itinerary across France. Pure: the services come as functions.
import { dense, metres, throughHills } from '../gpxmap/drawing.js';
import { wheels } from './garage.js';

function numbers(text) {
  const out = [];
  for (let i = 0; i < text.length; ) {
    let q = 0, s = 0, b;
    do (b = text.charCodeAt(i++) - 63), (q |= (b & 31) << s), (s += 5);
    while (b >= 32);
    out.push(q & 1 ? ~(q >>> 1) : q >>> 1);
  }
  return out;
}
const read = new Map();
/** -> { id, name, text, km, up, step (km between two points), pts [[lat, lon]], alt [], towns [name], deps [code], places [{ name, i, km, alt }] } */
export function voyageOf(v) {
  if (read.has(v.id)) return read.get(v.id);
  const n = numbers(v.line), pts = [], alt = [], towns = [], deps = [];
  let a = 0, b = 0, z = 0;
  for (let i = 0; i < n.length; i += 2) pts.push([(a += n[i]) / 1e5, (b += n[i + 1]) / 1e5]);
  for (const d of numbers(v.alt)) alt.push((z += d));
  for (const t of v.towns.split('|')) {
    const [, many, name, dep] = /^(\d*)(.+)\/(\w+)$/.exec(t);
    for (let k = +many || 1; k > 0; k--) towns.push(name), deps.push(dep);
  }
  const step = v.km / (pts.length - 1), out = { ...v, step, pts, alt, towns, deps, places: v.places.map(([name, i, h]) => ({ name, i, km: i * step, alt: h || 0 })) };
  read.set(v.id, out);
  return out;
}

const DAY = 864e5, sum = (l) => l.reduce((a, x) => a + x.km, 0);
/** The kilometres ridden since `from` (ISO), and the usual week (km, on the last six) */
export const riddenSince = (rides, sent, from) => sum(wheels(rides, sent).filter((x) => x.at >= +new Date(from)));
export const weekly = (rides, sent, now) => sum(wheels(rides, sent).filter((x) => now - x.at < 42 * DAY && x.at <= +now + DAY)) / 6;

/** go: { id, from (ISO), base (km already ridden that day when it began) }, V: voyageOf(…) ; without: a ride left out */
export function whereAmI(go, V, rides, sent, now, without = null) {
  const list = wheels(rides, sent).filter((x) => x.at >= +new Date(go.from) && x.id !== without).sort((a, b) => a.at - b.at), ridden = Math.max(0, sum(list) - (go.base || 0)), km = Math.min(V.km, ridden), done = ridden >= V.km;
  const i = Math.min(V.pts.length - 1, Math.floor(km / V.step + 1e-6)), f = Math.min(1, km / V.step - i), a = V.pts[i], b = V.pts[Math.min(V.pts.length - 1, i + 1)];
  let at = null;
  if (done) for (let k = 0, s = -(go.base || 0); k < list.length && !at; k++) if ((s += list[k].km) >= V.km) at = list[k].at;
  const next = V.places.find((p) => p.km > km + 0.05) || null, pace = weekly(rides, sent, now);
  return {
    km, ridden, done, at, i, share: km / V.km, pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], town: V.towns[i], dep: V.deps[i],
    next: next && { ...next, left: next.km - km }, passed: V.places.filter((p) => p.km <= km + 0.05), towns: new Set(V.towns.slice(0, i + 1)).size, rides: list.length,
    arrival: !done && pace > 1 ? new Date(+now + ((V.km - km) / pace) * 7 * DAY) : null, pace,
  };
}

/** What one ride has brought: { km, places [names], town, next, done } or null */
export function movedBy(go, V, rides, sent, id, now) {
  const a = whereAmI(go, V, rides, sent, now, id), b = whereAmI(go, V, rides, sent, now);
  if (b.ridden <= a.ridden || a.done) return null;
  return { km: b.km - a.km, places: b.passed.slice(a.passed.length).map((p) => p.name), town: b.town, moved: b.town !== a.town, next: b.next, done: b.done };
}

const lengthOf = (pts) => pts.reduce((m, p, i) => (i ? m + metres(pts[i - 1], p) : 0), 0), LEGS = 11;
/**
 * The real road from where one is, over some km -> { name, pts [[lat, lon, alt]], from, to }.
 * by: { ask(points) -> road through them, heights(points) }
 */
export async function nextRoad(V, i, km, { ask, heights }) {
  const from = Math.min(i, V.pts.length - 2), to = Math.min(V.pts.length - 1, from + Math.max(1, Math.round(km / V.step))), road = [];
  // (the service gives the shortest road: the points are near enough for it to be ours)
  const good = (r, a, b) => r && r.length > 1 && Math.abs(lengthOf(r) - (b - a) * V.step * 1000) < 0.06 * (b - a) * V.step * 1000 + 150;
  const piece = async (a, b) => {
    const r = await ask(V.pts.slice(a, b + 1));
    if (good(r, a, b)) return r;
    if (b - a === 1) return r && r.length > 1 && lengthOf(r) < 3 * V.step * 1000 ? r : [V.pts[a], V.pts[b]];
    const m = (a + b) >> 1;
    return [...(await piece(a, m)), ...(await piece(m, b))];
  };
  for (let a = from; a < to; a += LEGS) road.push(...(await piece(a, Math.min(to, a + LEGS))));
  const line = dense(road.filter((p, k) => !k || metres(road[k - 1], p) > 0.5).map((p) => [p[0], p[1], null])), h = await heights(line);
  const pts = throughHills(line.map((p, k) => [+p[0].toFixed(6), +p[1].toFixed(6), h && h[k] != null ? Math.round(h[k] * 10) / 10 : null]));
  const say = (k) => (V.places.find((p) => Math.abs(p.i - k) <= 1) || { name: V.towns[k] }).name, a = say(from), b = say(to);
  return { name: a === b ? `Grand voyage : ${a}` : `Grand voyage : ${a} → ${b}`, pts, from, to };
}
