// The communes my rides have gone through, for « Ma carte »: one file,
// <userData>/data/towns/book.json. A place is asked for (towns.js, IGN) only when none of
// the communes known already holds it, so a road ridden again asks for nothing.
const { app } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { crossed, holds } = require('./towns');

const PART = 90, STEP = 0.0004, LEAST = 3; // points in one request; degrees between two points; points inside a commune for it to count
const file = () => path.join(app.getPath('userData'), 'data', 'towns', 'book.json');
let book = null, live = null, timer = 0, turn = Promise.resolve();

function open() {
  if (book) return book;
  try {
    const b = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (b.v === 1 && b.towns && b.rides) book = b;
  } catch {}
  book = book || { v: 1, towns: {}, rides: {} };
  live = Object.keys(book.towns).map(ready);
  return book;
}
function save() {
  clearTimeout(timer);
  timer = 0;
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file() + '.new', JSON.stringify(book));
  fs.renameSync(file() + '.new', file());
}
app.on('before-quit', () => timer && save());

// (g: polygons, each a list of rings, each [lon, lat, lon, lat…] in ten-thousandths of a degree)
function ready(code) {
  const t = book.towns[code], polys = t.g.map((q) => q.map((r) => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2] / 1e4, r[i * 2 + 1] / 1e4])));
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const q of polys) for (const [x, y] of q[0]) (box[0] = Math.min(box[0], x)), (box[1] = Math.min(box[1], y)), (box[2] = Math.max(box[2], x)), (box[3] = Math.max(box[3], y));
  return { code, polys, box };
}

// the points of a ring that give its shape, to about 25 m
function light(ring) {
  const n = ring.length, keep = new Uint8Array(n), stack = [[0, n - 1]], tol = 0.00025 ** 2;
  let far = 0, half = 0;
  ring.forEach(([x, y], i) => {
    const d = (x - ring[0][0]) ** 2 + (y - ring[0][1]) ** 2;
    if (d > far) (far = d), (half = i);
  });
  keep[0] = keep[n - 1] = keep[half] = 1;
  stack.splice(0, 1, [0, half], [half, n - 1]);
  while (stack.length) {
    const [a, b] = stack.pop(), [ax, ay] = ring[a], dx = (ring[b][0] - ax) * 0.7, dy = ring[b][1] - ay, l = dx * dx + dy * dy;
    let most = tol, at = 0;
    for (let i = a + 1; i < b; i++) {
      const px = (ring[i][0] - ax) * 0.7, py = ring[i][1] - ay, u = l ? Math.max(0, Math.min(1, (px * dx + py * dy) / l)) : 0, e = (px - u * dx) ** 2 + (py - u * dy) ** 2;
      if (e > most) (most = e), (at = i);
    }
    if (at) (keep[at] = 1), stack.push([a, at], [at, b]);
  }
  return ring.filter((_, i) => keep[i]).flatMap(([x, y]) => [Math.round(x * 1e4), Math.round(y * 1e4)]);
}
function learn(features) {
  let n = 0;
  for (const f of features) {
    const g = f.geometry, p = f.properties || {}, code = p.code_insee;
    if (!g || !code || !p.nom_officiel || book.towns[code]) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    book.towns[code] = { n: String(p.nom_officiel).slice(0, 80), p: Number(p.population) || 0, d: String(p.code_insee_du_departement || code.slice(0, 2)), g: polys.map((q) => q.map(light)).filter((q) => q[0].length >= 8) };
    live.push(ready(code));
    n++;
  }
  return n;
}

function dense(line) {
  const out = [];
  line.forEach(([la, lo], i) => {
    if (i) {
      const [a, b] = line[i - 1], n = Math.ceil(Math.hypot(la - a, (lo - b) * 0.7) / STEP);
      for (let k = 1; k < n; k++) out.push([a + ((la - a) * k) / n, b + ((lo - b) * k) / n]);
    }
    out.push([la, lo]);
  });
  return out;
}
// -> how many points in each commune, and the stretches that none of them holds
function look(lines) {
  const seen = new Map(), miss = [];
  for (const line of lines) {
    let last = null, open = null;
    for (const p of dense(line)) {
      const t = last && holds(last, p[1], p[0]) ? last : live.find((q) => holds(q, p[1], p[0])) || null;
      last = t;
      if (t) seen.set(t.code, (seen.get(t.code) || 0) + 1), (open = null);
      else if (open) open.push(p);
      else miss.push((open = [p]));
    }
  }
  return { seen, miss };
}

// One question to the IGN, asked again when it does not answer; a line it refuses is
// cut in two, so that one bad place does not lose a whole ride. -> null when it gave up
const WHAT = 'nom_officiel,population,code_insee,code_insee_du_departement,geometrie', pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const offline = (e) => /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|ADDRESS_UNREACHABLE)/.test(String((e && e.message) || e));
async function told(line, tries = 2) {
  let why = null;
  for (let k = 0; k < tries; k++) {
    if (k) await pause(700);
    try {
      return { features: await crossed(line, WHAT), lost: null };
    } catch (e) {
      if (offline(e)) throw e;
      why = e;
      if (/HTTP 4(?!29)/.test(e.message)) break; // (the same question would get the same answer)
    }
  }
  if (line.length < 8 || !/HTTP|JSON|token/.test(why.message)) return { features: [], lost: why };
  const half = line.length >> 1, a = await told(line.slice(0, half + 1), 1), b = a.lost && !/HTTP 4(?!29)|JSON|token/.test(a.lost.message) ? { features: [], lost: a.lost } : await told(line.slice(half), 1);
  return { features: [...a.features, ...b.features], lost: a.lost || b.lost };
}

const usable = (lines) => (Array.isArray(lines) ? lines : []).slice(0, 5000).map((l) => (Array.isArray(l) ? l : []).slice(0, 5000).map((p) => [Number(p[0]), Number(p[1])]).filter((p) => Math.abs(p[0]) <= 85 && Math.abs(p[1]) <= 180)).filter((l) => l.length);

/** lines: [[[lat, lon], …], …] of a ride -> { codes, fresh: names never seen before, all: how many in the book } */
function ride(id, lines) {
  const go = async () => {
    open();
    lines = usable(lines);
    const h = crypto.createHash('sha1').update(JSON.stringify(lines)).digest('hex').slice(0, 16), had = book.rides[id];
    if (had && had.h === h) return { codes: had.c, fresh: [], all: visited().size };
    let { seen, miss } = look(lines);
    // (a slip of a few points between two light outlines is no unknown commune)
    miss = miss.filter((m) => m.length >= LEAST);
    const asks = [];
    let lost = null, gone = 0; // why a part of the ride is still unknown
    for (const m of miss) {
      const q = m.filter((_, i) => i % 4 === 0 || i === m.length - 1);
      for (let i = 0; i < q.length - 1; i += PART - 1) asks.push(q.slice(i, i + PART));
    }
    for (let i = 0; i < asks.length; i += 3) {
      // (what the last answers brought may hold the next ones)
      const still = asks.slice(i, i + 3).filter((a) => a.some((p) => !live.some((t) => holds(t, p[1], p[0]))));
      for (const f of await Promise.all(still.map((a) => told(a)))) (learn(f.features), (lost ||= f.lost), (gone += !!f.lost));
      if (gone > 5) break; // (nobody there: later)
    }
    if (asks.length) seen = look(lines).seen;
    const before = visited(), codes = [...seen].filter(([, n]) => n >= LEAST).map(([c]) => c);
    // (a part is missing: what is known is kept, and the ride is looked at again next time)
    book.rides[id] = lost ? { h: '', c: codes, part: 1 } : { h, c: codes };
    if (!timer) timer = setTimeout(save, 2000);
    return { codes, fresh: codes.filter((c) => !before.has(c)).map((c) => book.towns[c].n), towns: Object.fromEntries(codes.filter((c) => !before.has(c)).map((c) => [c, book.towns[c]])), all: new Set([...before, ...codes]).size, ...(lost ? { lost: String(lost.message || lost).slice(0, 120) } : {}) };
  };
  return (turn = turn.then(go, go));
}
const visited = () => new Set(Object.values(open().rides).flatMap((r) => r.c));
const all = () => ({ part: Object.entries(open().rides).filter(([, r]) => r.part).map(([k]) => k), towns: open().towns, rides: Object.fromEntries(Object.entries(book.rides).map(([k, r]) => [k, r.c])) });
const names = () => [...visited()].map((c) => book.towns[c].n);

module.exports = { ride, all, names, light };
