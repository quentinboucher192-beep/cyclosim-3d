// Automatic sections of a ride: climbs, descents and flat or rolling parts,
// named after the places they lead to when the place names were downloaded
// with the relief (IGN BD TOPO, France).
//
// computeSections(elevAt, length, { placeAt }) -> [{ i, start, end, length,
//   kind, gain, loss, avg, max, cat, name, short, to }]
//   elevAt(s): elevation (m) at the distance s (m) of the ride
//   placeAt(s): optional, { name, kind: 'col'|'lieu' } near the distance s

const STEP = 25;

// Rises of a profile (indices lo..hi of e[]), like findClimbs: from a low
// point to a high point without dropping more than a small tolerance.
function rises(e, { minGain, minGrade, minLength }) {
  const n = e.length;
  const out = [];
  let i = 0;
  while (i < n - 1) {
    let lo = i, hi = i, j = i;
    while (j < n - 1) {
      j++;
      if (hi === lo && e[j] <= e[lo]) {
        lo = hi = j;
        continue;
      }
      if (e[j] > e[hi]) hi = j;
      const tol = Math.max(8, 0.08 * (e[hi] - e[lo]));
      if (e[hi] - e[j] > tol) break;
    }
    const gain = e[hi] - e[lo], length = (hi - lo) * STEP;
    if (hi > lo && gain >= minGain && length >= minLength && (gain / length) * 100 >= minGrade) out.push({ a: lo, b: hi });
    i = Math.max(i + 1, hi > lo ? hi : j);
  }
  return out;
}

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
};

export function computeSections(elevAt, length, { placeAt = null } = {}) {
  const L = length;
  if (!(L > 200)) return [];
  const n = Math.floor(L / STEP) + 1;
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) e[i] = elevAt(Math.min(L, i * STEP));
  const opts = { minGain: 18, minGrade: 2.5, minLength: 350 };
  const parts = [];
  for (const r of rises(e, opts)) parts.push({ a: r.a, b: r.b, kind: 'climb' });
  const neg = e.map((v) => -v);
  for (const r of rises(neg, opts)) parts.push({ a: r.a, b: r.b, kind: 'descent' });
  parts.sort((p, q) => p.a - q.a);
  // overlaps: the bigger change of height keeps the shared part
  const height = (p) => Math.abs(e[p.b] - e[p.a]);
  const kept = [];
  for (const p of parts) {
    const prev = kept[kept.length - 1];
    if (prev && p.a < prev.b) {
      if (height(p) > height(prev)) prev.b = p.a;
      else p.a = prev.b;
      if (prev.b - prev.a < 8) kept.pop();
      if (p.b - p.a < 8) continue;
    }
    kept.push(p);
  }
  // fill the gaps, then absorb the very short pieces into their neighbours
  let list = [];
  let pos = 0;
  for (const p of kept) {
    if (p.a > pos) list.push({ a: pos, b: p.a, kind: 'flat' });
    list.push(p);
    pos = p.b;
  }
  if (pos < n - 1) list.push({ a: pos, b: n - 1, kind: 'flat' });
  const short = (p) => (p.b - p.a) * STEP < 300;
  for (let k = 0; k < list.length && list.length > 1; ) {
    const p = list[k];
    if (p.kind === 'flat' && short(p)) {
      const into = k > 0 ? list[k - 1] : list[k + 1];
      if (k > 0) into.b = p.b;
      else into.a = p.a;
      list.splice(k, 1);
    } else k++;
  }
  // merge neighbouring flats, split the long ones (an announcement every few km)
  const merged = [];
  for (const p of list) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === 'flat' && p.kind === 'flat') prev.b = p.b;
    else merged.push({ ...p });
  }
  list = [];
  for (const p of merged) {
    const len = (p.b - p.a) * STEP;
    if (p.kind === 'flat' && len > 6500) {
      const k = Math.ceil(len / 5000);
      for (let q = 0; q < k; q++) list.push({ a: Math.round(p.a + ((p.b - p.a) * q) / k), b: Math.round(p.a + ((p.b - p.a) * (q + 1)) / k), kind: 'flat' });
    } else list.push(p);
  }
  // figures and names
  let nClimb = 0, nDesc = 0;
  return list.map((p, i) => {
    const start = p.a * STEP, end = i === list.length - 1 ? L : Math.min(L, p.b * STEP);
    const len = end - start;
    let gain = 0, loss = 0, max = -Infinity, min = Infinity;
    for (let k = p.a; k < p.b; k++) {
      const d = e[k + 1] - e[k];
      if (d > 0) gain += d;
      else loss -= d;
    }
    // steepest 100 m (signed in the direction of the section)
    const w = 4;
    for (let k = p.a; k + w <= p.b; k++) {
      const g = ((e[k + w] - e[k]) / (w * STEP)) * 100;
      max = Math.max(max, g);
      min = Math.min(min, g);
    }
    const avg = len > 0 ? ((e[p.b] - e[p.a]) / len) * 100 : 0;
    let kind = p.kind;
    if (kind === 'flat') {
      if (avg > 1.2) kind = 'up';
      else if (avg < -1.2) kind = 'down';
      else if (gain + loss > Math.max(30, len / 80)) kind = 'rolling';
    }
    const s = {
      i,
      start,
      end,
      length: len,
      kind,
      gain,
      loss,
      avg,
      max: kind === 'descent' || kind === 'down' ? (Number.isFinite(min) ? min : avg) : Number.isFinite(max) ? max : avg,
      cat: kind === 'climb' ? climbCategory(len, avg) : null,
      top: e[p.b],
    };
    if (kind === 'climb') s.no = ++nClimb;
    if (kind === 'descent') s.no = ++nDesc;
    const to = placeAt ? placeAt(end, kind) : null;
    s.to = to;
    s.name = sectionName(s, to);
    return s;
  });
}

function lowerFirst(t) {
  return /^(Col|Pas|Port|Pic|Mont|Tête|Pointe|Crêt)\b/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
}

export function sectionName(s, to) {
  const base = KIND_LABEL[s.kind];
  if (to && to.kind === 'col' && s.kind === 'climb') return `Montée du ${lowerFirst(to.name)}`.replace('du col de le ', 'du col du ').replace(/du ([lL]es) /, 'des ');
  if (to && to.name) return `${base} vers ${to.name}`;
  if (s.kind === 'climb') return `Montée n°${s.no}`;
  if (s.kind === 'descent') return `Descente n°${s.no}`;
  return base;
}

// Short description: "2,4 km à 6,1 % · D+ 145 m"
export function sectionFacts(s, fmtNum) {
  const km = `${fmtNum(s.length / 1000, s.length < 10000 ? 1 : 0)} km`;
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
