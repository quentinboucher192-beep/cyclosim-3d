// Loops made up from nothing: a place to start from, a distance, how hilly. Points put
// around a circle, joined by the real roads (main/roads.js); the ways into dead ends
// are taken out, the size is corrected with what the roads gave, and the loops that
// answer the best are kept.
import { dense, metres, throughHills } from '../gpxmap/drawing.js';
import { Route } from './route.js';

const RAD = Math.PI / 180, DEG = 111195; // m in one degree of latitude
const WINDING = 1.32; // a road is that much longer than the circle it follows
const CORNERS = 5; // the start and four others
const SIDE = 23; // the altitudes around the start: SIDE x SIDE points
export const HILLS = [
  { id: 'flat', name: 'Plat', gain: 4 },
  { id: 'rolling', name: 'Vallonné', gain: 11 },
  { id: 'hilly', name: 'Montagneux', gain: 22 },
];
export const SIDES = [['', 'Peu importe'], ['0', 'Vers le nord'], ['90', 'Vers l’est'], ['180', 'Vers le sud'], ['270', 'Vers l’ouest']];

const off = (p, m, deg) => [p[0] + (m * Math.cos(deg * RAD)) / DEG, p[1] + (m * Math.sin(deg * RAD)) / (DEG * Math.cos(p[0] * RAD))];

// The ground around: grid of [lat, lon], then what stands where
export function gridAround(start, reach) {
  const out = [];
  for (let i = 0; i < SIDE; i++) for (let k = 0; k < SIDE; k++) out.push(off(off(start, reach * ((2 * i) / (SIDE - 1) - 1), 0), reach * ((2 * k) / (SIDE - 1) - 1), 90));
  return out;
}

// A corner of the loop, moved to a place that is high (a hill to climb) or low
function moved(p, room, hills, ground) {
  if (!ground || hills === 'rolling') return p;
  let best = p, most = -Infinity;
  for (const g of ground) {
    const d = metres(p, g);
    if (g[2] == null || d > room) continue;
    const v = (hills === 'hilly' ? g[2] : -g[2]) - 60 * (d / room) ** 2;
    if (v > most) (most = v), (best = [g[0], g[1]]);
  }
  return best;
}

export function cornersOf(start, r, heading, hills, ground, turn = 1) {
  const c = off(start, r, heading), out = [];
  for (let k = 1; k < CORNERS; k++) out.push(moved(off(c, r, heading + 180 + turn * k * (360 / CORNERS)), r * 0.4, hills, ground));
  return out;
}

const same = (a, b) => Math.abs(a[0] - b[0]) < 2.5e-5 && Math.abs(a[1] - b[1]) < 3.5e-5;
// The way into a dead end and back is the same way twice: it goes out of the loop
export function noDeadEnds(pts) {
  const out = [];
  for (const p of pts) {
    if (out.length && same(out[out.length - 1], p)) continue;
    // (back where the last step began, or on it)
    while (out.length > 1 && same(out[out.length - 2], p)) out.pop();
    if (out.length && same(out[out.length - 1], p)) continue;
    out.push(p);
  }
  // around the start too: the first and the last way are the same one
  let a = 0, b = out.length - 1;
  while (b - a > 4 && same(out[a + 1], out[b - 1])) a++, b--;
  return { pts: out.slice(a, b + 1), stem: a ? out.slice(0, a + 1) : null };
}

export const lengthOf = (pts) => pts.reduce((m, p, i) => (i ? m + metres(pts[i - 1], p) : 0), 0);

// The share of the way (0 to 1) that is ridden twice
export function twice(pts) {
  const seen = new Map(), line = dense(pts, 30);
  let n = 0;
  line.forEach((p, i) => {
    const y = Math.round(p[0] * 2200), x = Math.round(p[1] * 2200 * Math.cos(p[0] * RAD));
    let back = false;
    for (let dy = -1; dy <= 1 && !back; dy++) for (let dx = -1; dx <= 1; dx++) if (i - (seen.get(`${y + dy},${x + dx}`) ?? i) > 12) back = true;
    if (back) n++;
    seen.set(`${y},${x}`, seen.get(`${y},${x}`) ?? i);
  });
  return line.length ? n / line.length : 0;
}

/**
 * One loop. ask(points, quick) -> [[lat, lon], …] by the roads through all of them (quick:
 * the main ones, that keep to the valleys).
 * -> { pts, length, twice } or null
 */
async function loop(start, want, heading, hills, ground, turn, quick, ask, stopped) {
  let r = want / (2 * Math.PI * WINDING), best = null;
  for (let k = 0; k < 3 && !stopped(); k++) {
    const way = await ask([start, ...cornersOf(start, r, heading, hills, ground, turn), start], quick);
    if (!way || way.length < 10) return best;
    const { pts, stem } = noDeadEnds(way), all = stem ? [...stem.slice(0, -1), ...pts, ...stem.slice(0, -1).reverse()] : pts, length = lengthOf(all);
    const miss = Math.abs(length / want - 1);
    if (!best || miss < best.miss) best = { pts: all, length, miss };
    if (miss < 0.07) break;
    r *= Math.max(0.55, Math.min(1.7, want / Math.max(1, length)));
  }
  if (best) best.twice = twice(best.pts);
  return best;
}

/**
 * @param {{ start: [lat, lon], km, hills, side: '' | '0'… }} what
 * @param {{ ask, heights, found(list), step(done, all), stopped() }} by
 * -> the loops, the best answers first: { pts, route, length, ascent, gain (m a km), twice, heading }
 */
export async function invent(what, { ask, heights, found = () => {}, step = () => {}, stopped = () => false, random = Math.random }) {
  const want = what.km * 1000, reach = want / (Math.PI * WINDING) * 1.25, H = HILLS.find((h) => h.id === what.hills) || HILLS[1];
  const grid = gridAround(what.start, reach), z = await heights(grid).catch(() => null), ground = z && z.some((v) => v != null) ? grid.map((p, i) => [p[0], p[1], z[i]]) : null;
  const first = what.side === '' ? random() * 60 : +what.side, tries = what.side === '' ? [0, 60, 120, 180, 240, 300] : [0, -32, 32, -58, 58];
  const out = [];
  let done = 0, last = null;
  const worth = (q) => Math.abs(q.length / want - 1) * 3 + q.twice * 2.5 + (H.id === 'flat' ? q.gain / 12 : H.id === 'hilly' ? Math.max(0, 26 - q.gain) / 14 : Math.abs(q.gain - H.gain) / 12);
  const one = async (a, i) => {
    const heading = (first + a + 360) % 360;
    try {
      const q = await loop(what.start, want, heading, H.id, ground, i % 2 ? -1 : 1, H.id === 'flat' && i % 3 !== 0, ask, stopped);
      if (q && !stopped() && q.miss < 0.25 && q.twice < 0.35) {
        const line = dense(q.pts.map((p) => [p[0], p[1], null])), h = await heights(line).catch(() => null);
        const pts = throughHills(line.map((p, k) => [+p[0].toFixed(6), +p[1].toFixed(6), h && h[k] != null ? Math.round(h[k] * 10) / 10 : null]));
        const route = new Route({ id: `invent-${i}`, name: '', points: pts }), ascent = Math.round(route.stats.ascent), me = { pts, route, length: route.length, ascent, gain: ascent / (route.length / 1000), twice: q.twice, heading };
        // (the same roads as another one: once is enough)
        if (!out.some((o) => alike(o.pts, pts) > 0.8)) out.push(me);
        out.sort((x, y) => worth(x) - worth(y));
        if (!stopped()) found(out);
      }
    } catch (e) {
      last = e;
    }
    step(++done, tries.length);
  };
  // three at a time: the service is shared by everybody
  const line = tries.map((a, i) => () => one(a, i));
  await Promise.all([0, 1, 2].map(async () => {
    while (line.length && !stopped()) await line.shift()();
  }));
  if (!out.length && last) throw last;
  return out;
}

// The share of a that is also in b
export function alike(a, b) {
  const key = (p) => `${Math.round(p[0] * 700)},${Math.round(p[1] * 500)}`, B = new Set(b.map(key));
  return a.reduce((n, p) => n + (B.has(key(p)) ? 1 : 0), 0) / Math.max(1, a.length);
}

const fromWord = (n) => (/^Le /.test(n) ? `du ${n.slice(3)}` : /^Les /.test(n) ? `des ${n.slice(4)}` : /^[AEIOUYÉÈÊÎÔH]/i.test(n) ? `d’${n}` : `de ${n}`);
// « Boucle de 42 km par Thônes et Serraval »: towns = [[index, name, people], …] in the order of the way
export function nameOf(length, towns) {
  const list = [], from = towns.length ? towns[0][1] : '', end = towns.length ? towns[towns.length - 1][0] : 0;
  // (known, and far from the start: the suburbs say nothing of the way)
  for (const [i, name, people] of towns) if (name !== from && !list.some((t) => t.name === name)) list.push({ name, worth: Math.log10((people || 0) + 60) * Math.min(i, Math.max(0, end - i), end * 0.35) });
  const two = [...list].sort((a, b) => b.worth - a.worth).slice(0, 2), by = list.filter((t) => two.includes(t)).map((t) => t.name);
  return `Boucle de ${Math.round(length / 1000)} km${from ? ` ${fromWord(from)}` : ''}${by.length ? ` par ${by.join(' et ')}` : ''}`;
}
