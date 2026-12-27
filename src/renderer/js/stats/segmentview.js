// The list of the segments when there are many of them: what is searched for,
// which kinds are shown, in which order, and in which groups. No drawing here.
import { fold } from '../route/folders.js';
import { rankEfforts, RANKS } from './segments.js';
import { withRides } from './segmentlib.js';

export const FEW = 5; // up to so many segments, every card is simply open
const LONG = 24; // more lines than that: the groups start folded

const STEEP = 1.5; // %, below it a road goes neither up nor down
export const kindOf = (s) => (s.avg >= STEEP ? 'up' : s.avg <= -STEEP ? 'down' : 'flat');

export const KINDS = [
  { id: 'all', label: 'Tous', has: () => true },
  { id: 'up', label: 'Montées', has: (f) => f.kind === 'up' },
  { id: 'flat', label: 'Plats', has: (f) => f.kind === 'flat' },
  { id: 'down', label: 'Descentes', has: (f) => f.kind === 'down' },
  { id: 'fav', label: 'Favoris', has: (f) => !!f.s.fav },
  { id: 'never', label: 'Jamais roulés', has: (f) => !f.n },
];

const late = (a, b) => String(b || '').localeCompare(String(a || ''));
export const SORTS = [
  { id: 'last', label: 'Dernier passage', by: (a, b) => late(a.last, b.last) },
  { id: 'record', label: 'Record le plus récent', by: (a, b) => late(a.best && a.best.date, b.best && b.best.date) },
  { id: 'many', label: 'Nombre de passages', by: (a, b) => b.n - a.n },
  { id: 'long', label: 'Longueur', by: (a, b) => b.s.length - a.s.length },
  { id: 'steep', label: 'Pente moyenne', by: (a, b) => b.s.avg - a.s.avg },
  { id: 'name', label: 'Nom', by: () => 0 },
];
const byName = (a, b) => a.s.name.localeCompare(b.s.name, 'fr', { numeric: true, sensitivity: 'base' });

// What a line says of a segment: its passages, the best one, the last one.
export function factsOf(s, rides, rank = RANKS[0].id) {
  const list = withRides(s, rides), best = rankEfforts(list, rank).find((e) => e[rank] != null) || null;
  let last = null;
  for (const e of list) if (!last || String(e.date) > last) last = String(e.date);
  return { s, n: list.length, best, last, kind: kindOf(s), words: fold(`${s.name} ${s.routeName || ''}`) };
}

// Every word that was typed is in the name of the segment or of its route.
export function matches(f, text) {
  return fold(text).split(/\s+/).every((w) => f.words.includes(w));
}

// { groups: [{ key, name, list, folded }], shown, counts by kind }.
// `folds`: key -> true or false, for the groups that were opened or folded by hand.
export function arrange(facts, { text = '', kind = 'all', route = '', sort = 'last', grouped = true, folds = new Map() } = {}) {
  const near = facts.filter((f) => (!route || f.s.routeId === route) && matches(f, text));
  const counts = Object.fromEntries(KINDS.map((k) => [k.id, near.filter(k.has).length]));
  const by = (SORTS.find((x) => x.id === sort) || SORTS[0]).by, has = (KINDS.find((k) => k.id === kind) || KINDS[0]).has;
  const list = near.filter(has).sort((a, b) => by(a, b) || byName(a, b));
  const groups = [], put = (key, name, f) => {
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, name, list: [] }));
    g.list.push(f);
  };
  // the favourites come first, in a group of their own
  if (kind !== 'fav') for (const f of list) if (f.s.fav) put('fav', 'Favoris', f);
  const rest = kind === 'fav' ? list : list.filter((f) => !f.s.fav);
  const alone = !grouped || new Set(rest.map((f) => f.s.routeId)).size < 2;
  if (alone) for (const f of rest) put('all', groups[0] && groups[0].key === 'fav' ? 'Les autres segments' : '', f);
  else {
    const at = groups.length;
    for (const f of rest) put('r:' + f.s.routeId, f.s.routeName || 'Parcours sans nom', f);
    if (sort === 'name') groups.splice(at, Infinity, ...groups.slice(at).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' })));
  }
  // a long list starts folded, but for the favourites and the first route
  const first = groups.find((g) => g.key !== 'fav'), long = list.length > LONG && !text.trim();
  for (const g of groups) g.folded = g.name === '' ? false : folds.has(g.key) ? folds.get(g.key) : long && g.key.startsWith('r:') && g !== first;
  return { groups, shown: list.length, counts };
}
