// The road of a ride in a short text, for « Ma carte »: a point every 60 m or so, without
// the laps after the first one. Lines are parted by a space; differences in ten-thousandths
// of a degree, written like encoded polylines.
const STEP = 60, JUMP = 1500, MOST = 4000, CELL = [0.0006, 0.0009], UNIT = 1e4;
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
// The numbers of a line: Int32Array latitude, longitude, latitude… in units of the text
function unitsOf(s) {
  const out = new Int32Array(s.length); // (a letter at least for each)
  let q = 0, shift = 0, n = 0, a = 0, b = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i) - 63;
    q |= (c & 31) << shift;
    if (c & 32) {
      shift += 5;
      continue;
    }
    const d = q & 1 ? ~(q >>> 1) : q >>> 1;
    out[n] = n & 1 ? (b += d) : (a += d);
    n++;
    q = shift = 0;
  }
  return out.slice(0, n - (n & 1));
}
const partsOf = (text) => (text || '').split(' ').filter(Boolean).map(unitsOf);
// unit: what one degree is worth in the text -> [[[lat, lon], …], …]
export function linesOf(text, unit = UNIT) {
  return partsOf(text).map((v) => Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i] / unit, v[2 * i + 1] / unit]));
}

// The road of a ride, read once
const read = new Map();
function roadOf(m) {
  let r = read.get(m.id);
  if (!r || r.trace !== m.trace) read.set(m.id, (r = { trace: m.trace, lines: partsOf(m.trace) }));
  return r.lines;
}

// The cells already ridden: hundreds of thousands of numbers, too many for a Set (it is
// ten times slower). A place holds its number, or nothing (0 is in the ocean).
class Cells {
  constructor(most) {
    let bits = 10;
    while (1 << bits < most * 1.6) bits++;
    this.at = new Float64Array(1 << bits);
    this.last = this.at.length - 1;
    this.off = 32 - bits;
  }

  /** true if it was not there */
  add(k) {
    const { at, last } = this;
    let i = Math.imul(k | 0, 0x9e3779b1) >>> this.off;
    while (at[i] !== 0) {
      if (at[i] === k) return false;
      i = (i + 1) & last;
    }
    at[i] = k;
    return true;
  }
}

/** Everything the page shows. metas: my rides; book: { towns, rides } (main/townbook.js); year: 0 for all.
 * lines: Int32Array latitude, longitude… in ten-thousandths of a degree */
export function explored(metas, book, year = 0) {
  const rides = metas.filter((m) => m.trace && !m.sim && (!year || new Date(m.createdAt).getFullYear() === year)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const towns = new Map(), roads = rides.map(roadOf), cells = new Cells(roads.reduce((n, l) => l.reduce((k, v) => k + v.length / 2, n), 0)), lines = [];
  let road = 0;
  for (const m of rides) {
    for (const code of book.rides[m.id] || []) {
      const t = book.towns[code];
      if (!t) continue;
      if (!towns.has(code)) towns.set(code, { code, name: t.n, people: t.p, dep: t.d, polys: t.g, first: m.createdAt, rides: [] });
      towns.get(code).rides.push(m);
    }
  }
  // (a road ridden in several rides counts once, and is drawn once)
  for (const v of roads.flat()) {
    let was = false, from = -1, la0 = 0, lo0 = 0;
    for (let i = 0; i < v.length; i += 2) {
      const la = v[i] / UNIT, lo = v[i + 1] / UNIT, fresh = cells.add(cellOf(la, lo));
      if (i && fresh) {
        const y = la - la0, x = (lo - lo0) * Math.cos((la * Math.PI) / 180);
        road += Math.sqrt(y * y + x * x) * 111320;
      }
      if (i && (fresh || was)) {
        if (from < 0) from = i - 2;
      } else if (from >= 0) {
        lines.push(v.subarray(from, i));
        from = -1;
      }
      was = fresh;
      la0 = la;
      lo0 = lo;
    }
    if (from >= 0) lines.push(v.subarray(from));
  }
  const deps = new Map();
  for (const t of towns.values()) deps.set(t.dep, (deps.get(t.dep) || 0) + 1);
  return { rides, towns: [...towns.values()], deps, lines, road };
}
