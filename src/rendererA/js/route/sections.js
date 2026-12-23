// Portions of a road found on its relief (cut.js), with their figures and their
// names: after the places they lead to when the place names were downloaded with
// the relief (IGN BD TOPO, France).
import { cutRoad, stretchFacts } from './cut.js';

// Climb category, as in road racing (length × average gradient).
export function climbCategory(length, avg) {
  const sc = length * avg;
  if (sc >= 80000) return 'HC';
  if (sc >= 64000) return '1';
  if (sc >= 32000) return '2';
  if (sc >= 16000) return '3';
  if (sc >= 8000) return '4';
  return null;
}

export const KIND_LABEL = {
  climb: 'Montée',
  descent: 'Descente',
  flat: 'Plat',
  up: 'Faux-plat montant',
  down: 'Faux-plat descendant',
  rolling: 'Vallonné',
  none: 'Portion', // a road without altitude
};

/**
 * @param {(s: number) => number} elevAt  altitude (m) at the distance s (m)
 * @param {{ placeAt?: (s, kind) => ({name, kind}|null), places?: object[] }} opts
 *   places: names along the road (placesAlong); placeAt: another way to find one
 * @returns {{ i, start, end, length, kind, gain, loss, avg, max, cat, top, to, name }[]}
 */
export function computeSections(elevAt, length, { placeAt = null, places = null } = {}) {
  const list = cutRoad(elevAt, length).map((p, i) => {
    const f = stretchFacts(elevAt, p.start, p.end);
    return { i, start: p.start, end: p.end, ...f, cat: f.kind === 'climb' ? climbCategory(f.length, f.avg) : null, top: f.e1 };
  });
  const names = sectionNames(list, places || [], placeAt || placeFinder(places));
  list.forEach((s, i) => ((s.to = names[i].to), (s.name = names[i].name)));
  return list;
}

// "Montée du col de…", "Descente de la tête de…", "près des Praz"
export function ofPlace(name) {
  const t = String(name);
  if (/^les /i.test(t)) return 'des ' + t.slice(4);
  if (/^le /i.test(t)) return 'du ' + t.slice(3);
  if (/^la /i.test(t)) return 'de la ' + t.slice(3);
  if (/^l['’]/i.test(t)) return 'de l’' + t.slice(2);
  if (/^Alpe\b/.test(t)) return 'de l’' + t;
  const low = t[0].toLowerCase() + t.slice(1);
  if (/^(Col|Collet|Cormet|Pas|Port|Pic|Puy|Mont|Crêt|Ballon|Signal)\b/.test(t)) return 'du ' + low;
  if (/^(Tête|Pointe|Cime|Croix|Brèche|Côte)\b/.test(t)) return 'de la ' + low;
  return (/^([aeiouàâéèêëîïôûü]|y[^aeiou])/i.test(t) ? 'd’' : 'de ') + t;
}

export function sectionName(s, to) {
  const base = KIND_LABEL[s.kind];
  if (to && to.kind === 'col' && s.kind === 'climb') return `${base} ${ofPlace(to.name)}`;
  return to && to.name ? `${base} vers ${to.name}` : base;
}

/**
 * Names of a whole list, one after the other: the col at the top of a climb,
 * the place a portion leads to, the one it comes from, one on the way. Numbers
 * are for the portions near which no place is known. Never the same name twice.
 */
export function sectionNames(list, places = [], placeAt = placeFinder(places)) {
  const near = (d, max, not) => {
    let best = null, bs = Infinity;
    for (const p of places) {
      if (p.kind === 'col' || p.name === not) continue;
      const along = Math.abs(p.d - d), score = along + p.off * 0.6 + (p.imp - 1) * 180;
      if (along <= max && score < bs) (bs = score), (best = p);
    }
    return best;
  };
  const colAt = (d) => places.find((p) => p.kind === 'col' && Math.abs(p.d - d) <= 400 && p.off <= 400);
  const FAR = 6000; // m, a place farther than that says nothing of a portion
  const out = list.map((s) => {
    const base = KIND_LABEL[s.kind], named = (name, to = null) => ({ to, name });
    const to = placeAt ? placeAt(s.end, s.kind) : null;
    // (on a short portion, the place at its start may be the nearest one)
    if (to && !(to.kind !== 'col' && Math.abs(to.d - s.start) < Math.abs(to.d - s.end))) return named(sectionName(s, to), to);
    const col = s.kind === 'descent' && colAt(s.start);
    if (col) return named(`${base} ${ofPlace(col.name)}`);
    const from = near(s.start, 900);
    if (from) return named(`${base} depuis ${from.name}`);
    const by = near((s.start + s.end) / 2, (s.end - s.start) / 2);
    if (by) return named(`${base} près ${ofPlace(by.name)}`);
    // nothing on the way: the next place, or the last one passed
    const ahead = places.find((p) => p.kind !== 'col' && p.d > s.end && p.d < s.end + FAR);
    const behind = places.filter((p) => p.kind !== 'col' && p.d < s.start && p.d > s.start - FAR).pop();
    if (ahead && (!behind || ahead.d - s.end < 2 * (s.start - behind.d))) return named(`${base} vers ${ahead.name}`);
    return named(behind ? `${base} après ${behind.name}` : null);
  });
  // no place: "Plat", or "Plat n°1", "Plat n°2" when there are several
  const nameless = out.map((o) => !o.name);
  list.forEach((s, i) => {
    if (!nameless[i]) return;
    const same = list.map((q, k) => k).filter((k) => nameless[k] && list[k].kind === s.kind);
    out[i].name = KIND_LABEL[s.kind] + (same.length > 1 ? ` n°${same.indexOf(i) + 1}` : '');
  });
  // the same words twice: where each of them starts makes the difference
  const twin = out.map((o, i) => !nameless[i] && out.filter((q) => q.name === o.name).length > 1);
  const used = new Set();
  out.forEach((o, i) => {
    const from = twin[i] && near(list[i].start, 1500, o.to && o.to.name);
    if (from && !o.name.includes(from.name)) o.name += ` depuis ${from.name}`;
    o.name = uniqueName(o.name.replace(/'/g, '’'), used);
    used.add(o.name);
  });
  return out;
}

// "Montée vers Valloire", then "Montée vers Valloire (2)"
export function uniqueName(name, used) {
  if (!used.has(name)) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  let k = 2;
  while (used.has(`${base} (${k})`)) k++;
  return `${base} (${k})`;
}

// Short description: "2,4 km à 6,1 % · D+ 145 m"
export function sectionFacts(s, fmtNum) {
  const km = `${fmtNum(s.length / 1000, s.length < 10000 ? 1 : 0)} km`;
  if (s.kind === 'none') return km;
  if (s.kind === 'climb' || s.kind === 'up') return `${km} à ${fmtNum(s.avg, 1)} % · D+ ${fmtNum(Math.round(s.gain))} m${s.max > s.avg + 1.5 ? ` · max ${fmtNum(s.max, 1)} %` : ''}`;
  if (s.kind === 'descent' || s.kind === 'down') return `${km} à ${fmtNum(s.avg, 1)} % · D− ${fmtNum(Math.round(s.loss))} m`;
  if (s.kind === 'rolling') return `${km} · D+ ${fmtNum(Math.round(s.gain))} m / D− ${fmtNum(Math.round(s.loss))} m`;
  return `${km}${Math.abs(s.avg) >= 0.3 ? ` à ${fmtNum(s.avg, 1)} %` : ''}`;
}

export function catLabel(cat) {
  return cat ? (cat === 'HC' ? 'Hors catégorie' : `${cat}${cat === '1' ? 're' : 'e'} catégorie`) : '';
}

// Closest point of the route to (x, z): { d, dist } (coarse pass, then refine).
export function nearestOnRoute(route, x, z) {
  const n = route.n;
  if (!n) return null;
  const k = Math.max(1, Math.floor(n / 4000));
  let bi = 0, bd = Infinity;
  for (let i = 0; i < n; i += k) {
    const d = (route.x[i] - x) ** 2 + (route.z[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      bi = i;
    }
  }
  for (let i = Math.max(0, bi - k); i <= Math.min(n - 1, bi + k); i++) {
    const d = (route.x[i] - x) ** 2 + (route.z[i] - z) ** 2;
    if (d < bd) {
      bd = d;
      bi = i;
    }
  }
  return { d: bi * route.ds, dist: Math.sqrt(bd) };
}

// Place names along a route, from the downloaded names (route distance d).
// placesAlong(route, places) -> [{ d, off, name, kind, imp }]
export function placesAlong(route, places) {
  const out = [];
  for (const p of places || []) {
    const near = nearestOnRoute(route, p.x, p.z);
    if (!near) continue;
    if (near.dist > (p.kind === 'col' ? 500 : 1500)) continue;
    out.push({ d: Math.round(near.d), off: Math.round(near.dist), name: p.name, kind: p.kind, imp: p.imp || 5 });
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

// A placeAt(routeDistance, kind) function for the sections: the most
// important place near that point of the route.
export function placeFinder(places) {
  if (!places || !places.length) return null;
  return (d, kind) => {
    let best = null, bs = Infinity;
    for (const p of places) {
      const along = Math.abs(p.d - d);
      if (p.kind === 'col') {
        if (kind !== 'climb' || along > 400 || p.off > 400) continue;
        return p;
      }
      if (along > 900) continue;
      const score = along + p.off * 0.6 + (p.imp - 1) * 180;
      if (score < bs) {
        bs = score;
        best = p;
      }
    }
    return best;
  };
}
