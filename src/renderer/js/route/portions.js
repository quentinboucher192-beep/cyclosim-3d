// The portions of a route, wherever they are shown: the automatic cut, or the
// rider's own list as soon as he has changed something in it.
//
// Stored in the document of the route (never in its summary):
//   doc.portions = { v: 1,
//     mine: null | [{ id, start, end, name, typed, banner }],
//     banner: { all: null | true | false, set: [{ start, end, on }] } }
// mine: null is the automatic cut; an empty list stays empty. Only limits (m),
// names and the choice of the banner are stored: figures, kind and category
// always come from the altitudes that the route has today. `banner` keeps the
// choices made on the automatic cut, by place, since that cut may change with
// the altitudes.
import { goesDown, stretchFacts } from './cut.js';
import { KIND_LABEL, climbCategory, computeSections, sectionNames, uniqueName } from './sections.js';

export const PORTION_MIN = 100; // m
export const PORTION_NAME_MAX = 90;
const TOUCH = 15; // m, two portions closer than that share their limit
const SAME = 0.5; // shared part of two stretches that are the same portion
const HALF = / · (1re|2e) partie$/; // a name given by "Couper en deux"

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const byStart = (a, b) => a.start - b.start || b.end - a.end;
let count = 0;
const newId = () => `p${Date.now().toString(36)}${(count++).toString(36)}`;

// Figures of a stretch of the route, in its own direction or ridden backwards.
// kind: the one of the portion it is a part of, when it is not the whole of it.
export function factsOf(route, start, end, back = false, kind = null) {
  const length = end - start;
  if (!route.hasElevation) return { length, kind: 'none', cat: null, gain: null, loss: null, avg: null, max: null, e0: null, e1: null };
  const { steep, ...f } = stretchFacts(back ? (d) => route.elevationAt(end - (d - start)) : (d) => route.elevationAt(d), start, end);
  const as = kind || f.kind;
  return { ...f, length, kind: as, max: goesDown(as) ? steep.down : steep.up, cat: as === 'climb' ? climbCategory(length, f.avg) : null };
}

// Names along the road: those downloaded with the relief and, for a great
// classic, the ones its own name gives, "Col du Galibier (depuis Valloire)".
export function placesOf(route, doc, cut = null) {
  const list = (doc && doc.places && doc.places.list) || [];
  const m = doc && doc.source === 'classic' && /^(.+?) \(depuis (.+)\)$/.exec(doc.name || '');
  const top = m && (cut || autoCut(route)).filter((p) => p.kind === 'climb').sort((a, b) => b.gain - a.gain)[0];
  if (!top) return list;
  return [...list, { d: top.end, off: 0, name: m[1], kind: 'col', imp: 1 }, { d: 0, off: 0, name: m[2], kind: 'lieu', imp: 3 }].sort((a, b) => a.d - b.d);
}

const cuts = new WeakMap(); // the same route is asked again at every change
function autoCut(route) {
  if (!route.hasElevation) return []; // nothing can be known of such a road
  if (!cuts.has(route)) cuts.set(route, computeSections((d) => route.elevationAt(d), route.length));
  return cuts.get(route);
}

// The stored value, without anything unusable. An id that is missing or used
// twice is made from the place in the list: the same one at every reading.
export function readPortions(route, doc) {
  const p = (doc && doc.portions) || {}, b = p.banner || {}, L = route.length, ids = new Set();
  const idOf = (q, i) => {
    let id = String(q.id || `m${i}`);
    while (ids.has(id)) id += `-${i}`;
    ids.add(id);
    return id;
  };
  const nameOf = ({ name }) => (typeof name === 'string' && name.trim().slice(0, PORTION_NAME_MAX)) || KIND_LABEL.none;
  const mine = !Array.isArray(p.mine) ? null : p.mine
    .filter((q) => q && isNum(q.start) && isNum(q.end))
    .map((q, i) => ({ id: idOf(q, i), start: Math.max(0, Math.min(q.start, q.end)), end: Math.min(L, Math.max(q.start, q.end)), name: nameOf(q), typed: !!q.typed, banner: q.banner !== false }))
    .filter((q) => q.end - q.start >= 20)
    .sort(byStart);
  return { v: 1, mine, banner: { all: typeof b.all === 'boolean' ? b.all : null, set: Array.isArray(b.set) ? b.set.filter((q) => q && isNum(q.start) && isNum(q.end)) : [] } };
}

const shared = (a, b) => (Math.min(a.end, b.end) - Math.max(a.start, b.start)) / (Math.max(a.end, b.end) - Math.min(a.start, b.start));
const alike = (list, q) => {
  let best = null, most = SAME;
  for (const p of list) if (shared(p, q) >= most) (most = shared(p, q)), (best = p);
  return best;
};
// Without a choice of the rider: the climbs.
const byDefault = (kind) => kind === 'climb';
const choice = (banner, q) => (alike(banner.set, q) || { on: banner.all }).on;
const chosen = (banner, q) => choice(banner, q) ?? byDefault(q.kind);

/**
 * The portions of a route, in riding order.
 * @returns {{ mine: boolean, list: { id, i, start, end, name, typed, banner,
 *   length, kind, cat, gain, loss, avg, max, e0, e1 }[] }}
 */
export function portionsOf(route, doc) {
  const { mine, banner } = readPortions(route, doc);
  if (mine) return { mine: true, list: mine.map((q, i) => ({ ...q, i, ...factsOf(route, q.start, q.end) })) };
  const cut = autoCut(route), names = sectionNames(cut, placesOf(route, doc, cut));
  return {
    mine: false,
    list: cut.map((q, i) => ({ id: `a${i}`, i, start: q.start, end: q.end, name: names[i].name, typed: false, banner: chosen(banner, q), ...factsOf(route, q.start, q.end) })),
  };
}

// Name proposed for a stretch marked by hand, different from the others.
export function proposedName(route, doc, start, end, others = []) {
  const { kind } = factsOf(route, start, end), used = new Set(others.map((p) => p.name));
  const base = KIND_LABEL[kind], [{ name }] = sectionNames([{ start, end, kind }], placesOf(route, doc));
  if (name !== base) return uniqueName(name, used);
  // no place known here: the next free number
  const numbers = [...used].map((n) => (n === base ? 1 : n.startsWith(`${base} n°`) ? parseInt(n.slice(base.length + 3), 10) || 0 : 0));
  const top = Math.max(0, ...numbers);
  return top ? `${base} n°${top + 1}` : base;
}

// ---- changes: each returns the new value of doc.portions, nothing is saved ----

const tidy = ({ id, start, end, name, typed, banner }) => ({
  id,
  start: Math.round(start * 10) / 10,
  end: Math.round(end * 10) / 10,
  name: String(name).trim().slice(0, PORTION_NAME_MAX),
  ...(typed ? { typed: true } : {}),
  banner: !!banner,
});
const result = (route, doc, mine) => ({ v: 1, mine: mine.map(tidy).sort(byStart), banner: readPortions(route, doc).banner });
// From the first change, the whole list belongs to the rider as he saw it.
const own = (route, doc) => portionsOf(route, doc).list;

export function addPortion(route, doc, { start, end, name, typed = false, banner = true }) {
  const list = own(route, doc);
  return result(route, doc, [...list, { id: newId(), start, end, name: name || proposedName(route, doc, start, end, list), typed, banner }]);
}

// follow: the portions that touch the old limits keep touching the new ones.
export function editPortion(route, doc, id, { follow = false, ...patch }) {
  const list = own(route, doc), old = list.find((q) => q.id === id);
  if (!old) return result(route, doc, list);
  const now = { ...old, ...patch };
  return result(route, doc, list.map((q) => {
    if (q.id === id) return now;
    return follow ? { ...q, ...followed(q, old, now) } : q;
  }));
}
export function followed(q, old, now) {
  const start = Math.abs(q.start - old.end) < TOUCH ? now.end : q.start, end = Math.abs(q.end - old.start) < TOUCH ? now.start : q.end;
  return end - start >= PORTION_MIN ? { start, end } : { start: q.start, end: q.end };
}
export const touches = (list, q) => list.some((p) => p.id !== q.id && (Math.abs(p.start - q.end) < TOUCH || Math.abs(p.end - q.start) < TOUCH));

export function removePortions(route, doc, ids) {
  const gone = new Set(ids);
  return result(route, doc, own(route, doc).filter((q) => !gone.has(q.id)));
}

// "Montée vers Valloire" -> "Montée vers Valloire · 1re partie", "… · 2e partie"
export const halfNames = (name) => [1, 2].map((k) => `${name.replace(HALF, '').slice(0, PORTION_NAME_MAX - 12)} · ${k}${k === 1 ? 're' : 'e'} partie`);

export function splitPortion(route, doc, id, at, names = null) {
  const list = own(route, doc), q = list.find((p) => p.id === id);
  if (!q || at - q.start < PORTION_MIN || q.end - at < PORTION_MIN) return result(route, doc, list);
  const [a, b] = names || halfNames(q.name);
  return result(route, doc, [...list.filter((p) => p !== q), { ...q, end: at, name: a, typed: true }, { ...q, id: newId(), start: at, name: b, typed: true }]);
}

// Where the slope changes most between two points: the farthest from the
// straight line that joins them.
export function breakPoint(route, start, end) {
  const n = 200, e0 = route.elevationAt(start), e1 = route.elevationAt(end);
  let best = (start + end) / 2, most = 0;
  for (let i = 0; i <= n; i++) {
    const d = start + ((end - start) * i) / n;
    if (d - start < PORTION_MIN || end - d < PORTION_MIN) continue;
    const off = Math.abs(route.elevationAt(d) - (e0 + ((e1 - e0) * i) / n));
    if (off > most) (most = off), (best = d);
  }
  return Math.round(best / 10) * 10;
}

// Some portions and those that lie between them: a merge takes them all.
export function withBetween(list, ids) {
  const some = new Set(ids), parts = list.filter((q) => some.has(q.id));
  const start = Math.min(...parts.map((q) => q.start)), end = Math.max(...parts.map((q) => q.end));
  const inside = (q, a, b) => q.start > a - TOUCH && q.end < b + TOUCH;
  return list.filter((q) => some.has(q.id) || (inside(q, start, end) && !parts.some((p) => inside(q, p.start, p.end))));
}

// One portion instead of several, from the first start to the last end. The name
// typed by the rider wins, otherwise the merged stretch gets one of its own.
export function mergePortions(route, doc, ids) {
  const list = own(route, doc), parts = withBetween(list, ids), some = new Set(parts.map((q) => q.id));
  if (parts.length < 2) return result(route, doc, list);
  const rest = list.filter((q) => !some.has(q.id));
  const start = Math.min(...parts.map((q) => q.start)), end = Math.max(...parts.map((q) => q.end));
  const named = parts.filter((q) => q.typed).sort((a, b) => b.length - a.length)[0];
  const halves = named && parts.length === 2 && parts.every((q) => HALF.test(q.name));
  return result(route, doc, [...rest, {
    id: parts[0].id,
    start,
    end,
    name: named ? (halves ? named.name.replace(HALF, '') : named.name) : proposedName(route, doc, start, end, rest),
    typed: !!named,
    banner: parts.some((q) => q.banner),
  }]);
}

// The banner of some portions, or of all of them (ids: null). On the automatic
// cut, only the choice is kept: the cut stays automatic.
export function setBanner(route, doc, ids, on) {
  const { mine, banner } = readPortions(route, doc);
  const some = ids && new Set(ids);
  if (mine) return result(route, doc, mine.map((q) => (!some || some.has(q.id) ? { ...q, banner: on } : q)));
  if (!some) return { v: 1, mine: null, banner: { all: on, set: [] } };
  let { set } = banner;
  for (const q of own(route, doc)) {
    if (!some.has(q.id)) continue;
    set = set.filter((c) => shared(c, q) < SAME);
    set.push({ start: Math.round(q.start), end: Math.round(q.end), on });
  }
  return { v: 1, mine: null, banner: { all: banner.all, set } };
}

// Back to the automatic cut; the choices of banner stay on the portions that
// are still the same.
export function backToAuto(route, doc) {
  const { mine, banner } = readPortions(route, doc);
  if (!mine || !mine.length) return { v: 1, mine: null, banner };
  const uniform = mine.every((q) => q.banner === mine[0].banner);
  const next = { all: uniform ? mine[0].banner : banner.all, set: uniform ? [] : banner.set.slice() };
  for (const q of uniform ? [] : autoCut(route)) {
    const p = alike(mine, q);
    if (!p || chosen(next, q) === p.banner) continue;
    next.set = next.set.filter((c) => shared(c, q) < SAME);
    next.set.push({ start: Math.round(q.start), end: Math.round(q.end), on: p.banner });
  }
  // all of them "on" is a choice only if the climbs are not the only ones
  if (uniform && mine.every((q) => q.banner === byDefault(factsOf(route, q.start, q.end).kind))) next.all = banner.all;
  return { v: 1, mine: null, banner: next };
}

// ---- the same road ridden the other way ----

const OPPOSITE = { 'Faux-plat montant': 'Faux-plat descendant', 'Faux-plat descendant': 'Faux-plat montant', Montée: 'Descente', Descente: 'Montée', Vallonné: 'Vallonné', Plat: 'Plat' };

// "Montée vers Valloire" -> "Descente depuis Valloire"; "Mur de Huy" -> "Mur de
// Huy (descente)"; the second half of a portion is the first one on the way back
export function reverseName(name, kind) {
  const word = Object.keys(OPPOSITE).find((w) => name.startsWith(w) && !/^[\p{L}\d]/u.test(name.slice(w.length)));
  if (!word) return `${name} (${kind === 'climb' ? 'montée' : kind === 'descent' ? 'descente' : 'retour'})`;
  const half = HALF.exec(name), rest = name.slice(word.length, half ? half.index : undefined);
  const both = /^ vers (.+) depuis (.+)$/.exec(rest), one = /^ (vers|depuis|après) (.+)$/.exec(rest);
  const back = both ? ` vers ${both[2]} depuis ${both[1]}` : one ? ` ${one[1] === 'vers' ? 'depuis' : 'vers'} ${one[2]}` : rest;
  return OPPOSITE[word] + back + (half ? ` · ${half[1] === '2e' ? '1re' : '2e'} partie` : '');
}

function reverseNames(route, doc, { mine, list }) {
  const L = route.length;
  if (mine) return new Map(list.map((q) => [q.id, reverseName(q.name, factsOf(route, q.start, q.end, true).kind)]));
  // automatic names are made again for that direction
  const back = list.slice().reverse().map((q) => ({ id: q.id, start: L - q.end, end: L - q.start, kind: factsOf(route, q.start, q.end, true).kind }));
  const names = sectionNames(back, mirrored(placesOf(route, doc), L));
  return new Map(back.map((q, i) => [q.id, names[i].name]));
}
const mirrored = (places, L) => places.map((p) => ({ ...p, d: L - p.d })).reverse();

// What a copy of the route in the other direction inherits: the rider's
// portions, his choices and the names of the places.
export function reversedExtras(route, doc) {
  const L = route.length, { mine, banner } = readPortions(route, doc), out = {};
  if (doc.places && doc.places.list) out.places = { ...doc.places, list: mirrored(doc.places.list, L) };
  if (!doc.portions) return out;
  const flip = (q) => ({ ...q, start: L - q.end, end: L - q.start });
  const names = mine && reverseNames(route, doc, portionsOf(route, doc));
  out.portions = { v: 1, mine: mine && mine.map((q) => tidy({ ...flip(q), name: names.get(q.id) })).sort(byStart), banner: { all: banner.all, set: banner.set.map(flip) } };
  return out;
}

/**
 * The portions met on the road of a ride during one cycle (once, one lap, or
 * out and back): distances of the ride, figures of the part that is ridden, in
 * the direction it is ridden.
 * @returns {{ id, i, name, banner, dir, entry, start, end, kind, … }[]}
 *   entry: the ride passes over the real start of the portion
 */
export function portionsOnPath(path, doc) {
  if (path.legs) return []; // (a session has its own stretches)
  const { route } = path, L = path.legLength, all = portionsOf(route, doc);
  const names = path.mode === 'outback' ? reverseNames(route, doc, all) : null;
  const { banner } = readPortions(route, doc);
  const out = [], there = new Set(all.list.map((q) => q.name));
  for (const back of names ? [false, true] : [false]) {
    for (const q of back ? all.list.slice().reverse() : all.list) {
      const a = Math.max(q.start, path.start), b = Math.min(q.end, path.end);
      if (b - a < Math.min(PORTION_MIN, 0.9 * (q.end - q.start))) continue;
      const start = back ? 2 * L - (b - path.start) : a - path.start;
      const kind = back ? factsOf(route, q.start, q.end, true).kind : q.kind;
      out.push({
        id: q.id,
        // ("Montée n°1" on the way back is not the one of the way out)
        name: back ? names.get(q.id) + (there.has(names.get(q.id)) ? ' (retour)' : '') : q.name,
        typed: q.typed,
        // a descent that nobody has decided about is a climb on the way back
        banner: q.banner || (back && !all.mine && byDefault(kind) && choice(banner, q) == null),
        dir: back ? -1 : 1,
        entry: back ? q.end - path.end < 50 : path.start - q.start < 50,
        start,
        end: start + b - a,
        ...factsOf(route, a, b, back, kind),
      });
    }
  }
  return out.sort(byStart).map((q, i) => ({ ...q, i }));
}
