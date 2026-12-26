// The road of a ride in a short text, for « Ma carte »: a point every 60 m or so, without
// the laps after the first one. Lines are parted by a space; differences in ten-thousandths
// of a degree, written like encoded polylines.
const STEP = 60, JUMP = 1500, MOST = 4000, CELL = [0.0006, 0.0009];
const metres = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180)) * 111320;
const cellOf = (la, lo) => Math.round(la / CELL[0]) * 1e6 + Math.round(lo / CELL[1]);

function put(v) {
  let s = '', q = v < 0 ? ~(v << 1) : v << 1;
  while (q >= 32) (s += String.fromCharCode((32 | (q & 31)) + 63)), (q >>>= 5);
  return s + String.fromCharCode(q + 63);
}
export function traceOf({ lat = [], lon = [] }) {
  const seen = new Map(), lines = [];
  let line = null, last = null, n = 0;
  for (let i = 0; i < lat.length && n < MOST; i++) {
    if (!(Math.abs(lat[i]) <= 85) || !(Math.abs(lon[i]) <= 180) || (!lat[i] && !lon[i])) continue;
    const p = [lat[i], lon[i]], d = last ? metres(p, last) : Infinity;
    if (d < STEP) continue;
    const c = cellOf(...p), was = seen.get(c);
    last = p;
    seen.set(c, i);
    // (ridden already: the line stops there)
    if (was !== undefined) {
      if (line) line.push(p), n++;
      line = null;
      continue;
    }
    if (!line || d > JUMP) lines.push((line = []));
    line.push(p);
    n++;
  }
  return lines.filter((l) => l.length > 1).map((l) => {
    let a = 0, b = 0;
    return l.map(([la, lo]) => {
      const y = Math.round(la * 1e4), x = Math.round(lo * 1e4), s = put(y - a) + put(x - b);
      a = y;
      b = x;
      return s;
    }).join('');
  }).join(' ');
}
// unit: what one degree is worth in the text -> [[[lat, lon], …], …]
export function linesOf(text, unit = 1e4) {
  return (text || '').split(' ').filter(Boolean).map((s) => {
    const v = [], out = [];
    let q = 0, shift = 0, a = 0, b = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i) - 63;
      q |= (c & 31) << shift;
      if (c & 32) shift += 5;
      else v.push(q & 1 ? ~(q >>> 1) : q >>> 1), (q = shift = 0);
    }
    for (let i = 0; i + 1 < v.length; i += 2) out.push([(a += v[i]) / unit, (b += v[i + 1]) / unit]);
    return out;
  });
}

// The road of a ride read once: its lines, and the cell of each point
const read = new Map();
function roadOf(m) {
  let r = read.get(m.id);
  if (!r || r.trace !== m.trace) {
    const lines = linesOf(m.trace);
    read.set(m.id, (r = { trace: m.trace, lines, cells: lines.map((l) => Float64Array.from(l, (p) => cellOf(...p))) }));
  }
  return r;
}

/** Everything the page shows. metas: my rides; book: { towns, rides } (main/townbook.js); year: 0 for all */
export function explored(metas, book, year = 0) {
  const rides = metas.filter((m) => m.trace && !m.sim && (!year || new Date(m.createdAt).getFullYear() === year)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const towns = new Map(), cells = new Set(), lines = [];
  let road = 0;
  for (const m of rides) {
    for (const code of book.rides[m.id] || []) {
      const t = book.towns[code];
      if (!t) continue;
      if (!towns.has(code)) towns.set(code, { code, name: t.n, people: t.p, dep: t.d, polys: t.g, first: m.createdAt, rides: [] });
      towns.get(code).rides.push(m);
    }
    const got = roadOf(m);
    got.lines.forEach((l, k) => {
      // (a road ridden in several rides counts once, and is drawn once)
      const at = got.cells[k];
      let was = false, run = null;
      for (let i = 0; i < l.length; i++) {
        const fresh = !cells.has(at[i]);
        if (fresh) cells.add(at[i]);
        if (i && fresh) road += metres(l[i], l[i - 1]);
        if (i && (fresh || was)) {
          if (!run) lines.push((run = [l[i - 1]]));
          run.push(l[i]);
        } else run = null;
        was = fresh;
      }
    });
  }
  const deps = new Map();
  for (const t of towns.values()) deps.set(t.dep, (deps.get(t.dep) || 0) + 1);
  return { rides, towns: [...towns.values()], deps, lines, road };
}
