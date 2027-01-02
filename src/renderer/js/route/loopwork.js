// The thread that looks for the loops (« Générer une boucle »): it reads the roads, tries
// chains of crossings, and measures the best ones as the application measures a route.
import { Net } from './loopnet.js';
import { Finder, dice, startOf } from './loopfind.js';
import { halves, windOrder } from './loopjudge.js';
import { paceRoute, piecesOf, stopsFor } from '../stats/pacing.js';
import { REST, Sky, comesFrom, departures, placesOf, rideIn } from '../stats/wind.js';

let net = null, finder = null, key = '', run = 0;
const pause = () => new Promise((ok) => setTimeout(ok));

const read = async (bytes) => JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());

// The forecast of a few places around -> the one along a route: at each place, that of the nearest
export function skyFor(route, around) {
  const places = placesOf(route), near = (p) => around.points[around.at.map((q, i) => [Math.hypot(q[0] - p.lat, (q[1] - p.lon) * 0.7), i]).sort((a, b) => a[0] - b[0])[0][1]];
  return new Sky(places, { hours: around.hours, points: places.map(near) });
}

// What the page shows of a loop
function told(got, { rider, around, at, best = null }) {
  const { route } = got, pieces = piecesOf(route), n = 160, E = [], G = [];
  for (let i = 0; i < n; i++) {
    const d = (route.length * i) / (n - 1), k = route.length / n / 2;
    E.push(route.elevationAt(d));
    G.push(route.meanGrade(Math.max(0, d - k), Math.min(route.length, d + k)));
  }
  const calm = paceRoute(route, { ...rider, pieces }), stops = stopsFor(calm.sec);
  const out = { pts: got.pts, km: got.km, up: Math.round(got.up), steep: route.stats.maxGrade, top: route.stats.maxEle, twice: got.twice, big: got.big, thin: got.thin, town: got.town, turns: got.turns, judged: got.judged, E, G, sec: calm.sec, stops, end: at + calm.sec + stops * REST * 60, wind: null };
  if (around) {
    const sky = skyFor(route, around);
    if (best) {
      // (each loop has its own hour: by day if it can be)
      const all = departures(route, sky, rider, pieces).filter((q) => q && q.at >= best[0] && q.at <= best[1]), day = all.filter((q) => q.night < 0.02), [top] = (day.length ? day : all).sort((a, b) => b.rank - a.rank);
      if (top) (at = top.at), (out.rank = top.rank), (out.start = at);
    }
    const r = rideIn(route, sky, at, rider, pieces);
    if (!r.unknown) {
      let east = 0, north = 0;
      for (const q of r.rows) (east += q.o.east * q.sec), (north += q.o.north * q.sec);
      const [go, home] = halves(r.rows, route.length);
      Object.assign(out, { sec: r.sec, stops: r.stops, end: r.end, wind: { kmh: r.blow, gust: r.gust, from: comesFrom({ east, north }), east, north, go, home, order: windOrder(got.pts, { east, north }), mark: r.windMark } });
    }
  }
  return out;
}

/**
 * m: { start, wish, sides, hold, squares: [bytes], winter, shown: [tracks], rider, around, at, seed, ms }
 * tell({ step }) or tell({ found }) on the way. -> { away, closed } or { none: 'far' | 'few' }
 */
export async function find(m, tell, stopped = () => false) {
  const k = `${m.start} ${m.winter}`;
  if (k !== key || m.squares.length) {
    const rows = [];
    for (const b of m.squares) rows.push(...(await read(b)));
    if (k !== key) kept = [];
    kept.push(rows);
    key = k;
    net = new Net(m.start, { winter: m.winter });
    for (const r of kept) net.add(r);
    const s = startOf(net);
    if (!s || s.away > 2500) return (key = ''), { none: 'far' };
    net.build([s.node]);
    finder = new Finder(net, s.node);
    finder.away = s.away;
  }
  Object.assign(finder, { random: dice(m.seed), pause, stopped, taken: new Set() });
  const n = await finder.spread(m.wish.km, m.sides);
  if (stopped()) return { stopped: true };
  if (n < 6) return { none: 'few' };
  for (const t of m.shown) finder.take(t);
  for (let i = 0; i < m.sides.length && !stopped(); i++) {
    const got = await finder.loop(m.wish, m.sides[i], m.hold, m.ms, (p) => tell({ step: (i + p) / m.sides.length }));
    if (stopped()) break;
    if (!got) continue;
    finder.take(got.pts);
    tell({ found: told(got, m) });
  }
  return { away: finder.away, closed: net.closed };
}
let kept = [];

if (typeof importScripts === 'function') self.onmessage = async ({ data }) => {
  const mine = ++run;
  if (!data.find) return;
  const tell = (o) => mine === run && self.postMessage({ id: data.id, ...o });
  try {
    tell({ done: await find(data.find, tell, () => mine !== run) });
  } catch (e) {
    tell({ wrong: e.stack || String(e) });
  }
};
