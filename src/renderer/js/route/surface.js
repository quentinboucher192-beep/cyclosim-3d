// What a route is made of: main road, small road, track…, from the roads of the BD TOPO
// (IGN) found under it. The map gives the class, the width and whether there is a
// surface; never the state of the asphalt: « quality » is what these three let expect.
import { ignCovers } from '../views/france.js';

export const SURFACE = 1; // (another way of counting: counted again)
// In this order everywhere (a colour stays with its kind)
export const KINDS = [
  { id: 'main', name: 'Grande route', small: 'grande route', color: '#338ced', about: 'Relie les villes : roulante, souvent large, plus de voitures' },
  { id: 'road', name: 'Route secondaire', small: 'route secondaire', color: '#e76624', about: 'Relie les villages et les quartiers' },
  { id: 'lane', name: 'Petite route', small: 'petite route', color: '#00a888', about: 'Desserte locale, rue ou route de campagne tranquille' },
  { id: 'bike', name: 'Piste cyclable', small: 'piste cyclable', color: '#d28e05', about: 'Réservée aux vélos' },
  { id: 'gravel', name: 'Chemin empierré', small: 'chemin empierré', color: '#e24d8b', about: 'Cailloux ou terre stabilisée' },
  { id: 'path', name: 'Chemin ou sentier', small: 'chemin ou sentier', color: '#0aac23', about: 'Terre, herbe ou sentier' },
];
export const GRADES = [
  { id: 'good', name: 'Bonne', color: '#a8d0ff', about: 'Route importante, large de 5 m ou plus' },
  { id: 'fair', name: 'Correcte', color: '#5b9fe6', about: 'Route revêtue de largeur courante' },
  { id: 'poor', name: 'Moyenne', color: '#3a6aa6', about: 'Petite route revêtue de moins de 3,5 m, en général moins entretenue' },
  { id: 'none', name: 'Non revêtue', color: '#e24d8b', about: 'Chemin empierré, terre ou sentier' },
];
export const UNKNOWN = { id: '?', name: 'Hors de la carte', color: '#56617d', about: 'Aucune route de l’IGN sous le tracé' };

const PATH = /^(Chemin|Sentier|Escalier)/;
function kindOf(nature, importance) {
  if (nature === 'Piste cyclable') return 3;
  if (nature === 'Route empierrée') return 4;
  if (PATH.test(nature)) return 5;
  return importance >= 1 && importance <= 3 ? 0 : importance === 4 ? 1 : 2;
}
const gradeOf = (kind, width) => (kind >= 4 ? 3 : kind <= 1 && (!width || width >= 5) ? 0 : kind <= 1 || kind === 3 || !width || width >= 3.5 ? 1 : 2);

// The route in lines of some 8 km, [[lat, lon], …] each, for the questions to the map
export const PIECE = 8000;
export function pieces(route) {
  const out = [], step = 40, q = {};
  for (let a = 0; a < route.length - 1; a += PIECE) {
    const line = [], b = Math.min(route.length, a + PIECE);
    for (let d = a; ; d = Math.min(b, d + step)) {
      route.sample(d, q);
      line.push(route.latLon(q.x, q.z));
      if (d >= b) break;
    }
    // (abroad there is nothing to ask for)
    out.push(line.some((p, i) => i % 10 === 0 && ignCovers(p[0], p[1])) ? thin(line) : null);
  }
  return out;
}
// Fewer points where the road is straight: never more than 7 m aside
function thin(line) {
  const k = Math.cos((line[0][0] * Math.PI) / 180), keep = new Set([0, line.length - 1]), todo = [[0, line.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), A = line[a], u = (line[b][1] - A[1]) * k, v = line[b][0] - A[0], n = Math.hypot(u, v);
    let far = 0, at = 0;
    for (let i = a + 1; i < b; i++) {
      const x = (line[i][1] - A[1]) * k, y = line[i][0] - A[0], t = n ? Math.max(0, Math.min(1, (x * u + y * v) / (n * n))) : 0, d = Math.hypot(x - t * u, y - t * v) * 111320;
      if (d > far) (far = d), (at = i);
    }
    if (far > 7) keep.add(at), todo.push([a, at], [at, b]);
  }
  return line.filter((_, i) => keep.has(i));
}

const STEP = 20, FAR = 24, CELL = 60, RUN = 3;
/**
 * rows: [id, nature, importance, width (m), [lat, lon, lat, lon, …]] of the roads around.
 * -> { v, len, kinds: [m], grades: [m], none: m, width: mean width of what has a surface, or null }
 */
export function judge(route, rows) {
  const q = {}, o = route.latLon(0, 0), kx = Math.cos((o[0] * Math.PI) / 180) * 111320, grid = new Map(), seen = new Set(), roads = [];
  for (const [id, nature, importance, width, c] of rows) {
    if (seen.has(id)) continue;
    seen.add(id);
    const kind = kindOf(nature, importance), r = { kind, width, grade: gradeOf(kind, width), at: [] };
    for (let i = 0; i < c.length; i += 2) r.at.push((c[i + 1] - o[1]) * kx, (c[i] - o[0]) * 111320);
    const me = roads.push(r) - 1;
    for (let i = 0; i + 3 < r.at.length; i += 2) {
      const x0 = Math.min(r.at[i], r.at[i + 2]) - FAR, x1 = Math.max(r.at[i], r.at[i + 2]) + FAR, y0 = Math.min(r.at[i + 1], r.at[i + 3]) - FAR, y1 = Math.max(r.at[i + 1], r.at[i + 3]) + FAR;
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(me, i);
      }
    }
  }
  const spot = (d) => {
    route.sample(Math.max(0, Math.min(route.length, d)), q);
    const p = route.latLon(q.x, q.z);
    return [(p[1] - o[1]) * kx, (p[0] - o[0]) * 111320];
  };
  // the road under each place: the nearest, going the same way, rather the one we are on
  const under = [], n = Math.max(1, Math.round(route.length / STEP));
  let was = -1;
  for (let i = 0; i < n; i++) {
    const d = ((i + 0.5) * route.length) / n, [x, y] = spot(d), a = spot(d - 12), b = spot(d + 12), hx = b[0] - a[0], hy = b[1] - a[1], h = Math.hypot(hx, hy) || 1, near = grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) || [];
    let best = Infinity, at = -1;
    for (let k = 0; k < near.length; k += 2) {
      const r = roads[near[k]], j = near[k + 1], ax = r.at[j], ay = r.at[j + 1], ux = r.at[j + 2] - ax, uy = r.at[j + 3] - ay, L = ux * ux + uy * uy;
      if (!L) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy) / L)), away = Math.hypot(x - ax - t * ux, y - ay - t * uy);
      if (away > FAR) continue;
      const cost = away + 22 * (1 - Math.abs((ux * hx + uy * hy) / Math.sqrt(L) / h)) + (r.kind > 3 ? 4 : 0) - (near[k] === was ? 5 : 0);
      if (cost < best) (best = cost), (at = near[k]);
    }
    under.push((was = at));
  }
  // (a crossing or a bridge above is not a change of road: less than 60 m between two of the same kind)
  const kinds = under.map((r) => (r < 0 ? -1 : roads[r].kind));
  for (let i = 1; i < n; ) {
    let e = i;
    while (e < n && kinds[e] === kinds[i]) e++;
    if (e < n && e - i <= RUN && kinds[i] !== kinds[i - 1] && kinds[e] === kinds[i - 1]) for (let k = i; k < e; k++) (kinds[k] = kinds[i - 1]), (under[k] = under[i - 1]);
    i = Math.max(e, i + 1);
  }
  const out = { v: SURFACE, len: Math.round(route.length), kinds: KINDS.map(() => 0), grades: GRADES.map(() => 0), none: 0, width: null }, m = route.length / n;
  let wide = 0, w = 0;
  for (const r of under) {
    if (r < 0) {
      out.none += m;
      continue;
    }
    const { kind, grade, width } = roads[r];
    out.kinds[kind] += m;
    out.grades[grade] += m;
    if (width && grade < 3) (wide += width * m), (w += m);
  }
  // where each one is: [kind × 4 + grade or -1, how many places in a row, …]
  out.runs = [];
  for (const r of under) {
    const k = r < 0 ? -1 : roads[r].kind * 4 + roads[r].grade, l = out.runs.length;
    if (l && out.runs[l - 2] === k) out.runs[l - 1]++;
    else out.runs.push(k, 1);
  }
  out.kinds = out.kinds.map(Math.round);
  out.grades = out.grades.map(Math.round);
  out.none = Math.round(out.none);
  if (w > 0) out.width = Math.round((10 * wide) / w) / 10;
  return out;
}

/** The parts of the route of one kind ('kinds'), of one grade ('grades'), or not on the map (at: -1): [[from, to] m] */
export function whereIs(s, what, at) {
  const out = [], sum = s.runs.reduce((a, v, i) => a + (i % 2 ? v : 0), 0) || 1, m = s.len / sum;
  let d = 0;
  for (let i = 0; i < s.runs.length; i += 2) {
    const k = s.runs[i], e = d + s.runs[i + 1] * m, on = (k < 0 ? -1 : what === 'kinds' ? k >> 2 : k & 3) === at, last = out[out.length - 1];
    if (on && last && last[1] === d) last[1] = e;
    else if (on) out.push([d, e]);
    d = e;
  }
  return out;
}

// Whole % that make 100 together (the largest remainders first)
export function shares(list) {
  const sum = list.reduce((a, b) => a + b, 0) || 1, raw = list.map((v) => (100 * v) / sum), out = raw.map(Math.floor);
  const order = raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, left = 100 - out.reduce((a, b) => a + b, 0); k < left && k < order.length; k++) out[order[k][1]]++;
  return out;
}
export const known = (s, route) => !!s && s.v === SURFACE && Math.abs(s.len - (route.length ?? route.distance)) < 60;
