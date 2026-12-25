// « Vous entrez dans… »: the name of each commune at its boundary, during the ride,
// on a sign that comes in at the right of the road.
import { api } from '../api.js';
import { esc } from '../ui/dom.js';

const STEP = 40, SECONDS = 6, AGAIN = 180, VILLE = 2000; // m, s, s, inhabitants

export function townLine(route) {
  const n = Math.max(2, Math.round(route.length / STEP) + 1), out = [], p = {};
  for (let i = 0; i < n; i++) {
    route.sample((route.length * i) / (n - 1), p);
    const [la, lo] = route.latLon(p.x, p.z);
    out.push([+la.toFixed(5), +lo.toFixed(5)]);
  }
  return out;
}

/**
 * Pure: says when a commune begins.
 * list: [[index, name, people], ...], n points at even distances over `length` m
 */
export class TownWatch {
  constructor(list, n, length) {
    this.list = list.map(([i, name, people]) => ({ d: (length * i) / (n - 1), name, people }));
    this.now = undefined;
    this.told = new Map();
  }

  at(d) {
    let a = 0, b = this.list.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (this.list[m].d <= d) a = m;
      else b = m - 1;
    }
    return this.list[a];
  }

  // d: place on the route (m), t: time of the ride (s) -> the commune to announce, or null
  step(d, t) {
    const q = this.at(d), before = this.now;
    if (!q || q.name === before) return null;
    this.now = q.name;
    // (not the one the ride starts in; not twice the same in a few minutes)
    const told = this.told.get(q.name);
    if (before === undefined || !q.name || (told !== undefined && t - told < AGAIN)) return null;
    this.told.set(q.name, t);
    return q;
  }
}

export function townHud({ root, route, path, session, onTown = () => {}, count = false }) {
  const el = root.querySelector('#townSign'), line = townLine(route);
  let watch = null, timer = 0, over = false, known = null; // (known: the communes of « Ma carte »)
  if (count) api.towns.names().then((l) => l.length && (known = new Set(l))).catch(() => {});
  api.towns.along(line).then((list) => {
    if (!over && list && list.length) watch = new TownWatch(list, line.length, route.length);
  }).catch((e) => console.warn('communes', e.message || e));
  const show = (q) => {
    el.innerHTML = `<small>Vous entrez dans une ${q.people >= VILLE ? 'ville' : 'commune'}</small><b${q.name.length > 18 ? ' class="long"' : ''}>${esc(q.name)}</b>${known && !known.has(q.name) ? '<em>Nouvelle sur votre carte !</em>' : ''}`;
    if (known) known.add(q.name);
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), SECONDS * 1000);
  };
  const loc = {};
  const onTick = () => {
    if (!watch) return;
    const q = watch.step(path.locate(session.s, loc).d, session.elapsed);
    if (q) show(q), onTown(q.name);
  };
  session.addEventListener('tick', onTick);
  return {
    destroy() {
      over = true;
      clearTimeout(timer);
      session.removeEventListener('tick', onTick);
    },
  };
}
