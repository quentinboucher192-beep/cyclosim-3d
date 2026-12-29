// The clans, seen from this application: my account, my clan, the routes that are
// shared, and the records of this rider that go there. Nothing is sent that the
// rider has not asked for; without a group, or without Internet, nothing changes.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route, miniProfile } from '../route/route.js';
import { routeOutline, decodeOutline } from '../route/outline.js';
import { boxHolds, boxOf, effortsOf } from '../stats/segments.js';
import { loadRideMetas } from '../stats/records.js';
import { getRun } from '../stats/outside.js';
import { packPoints, unpackPoints } from './pack.js';
import { lengths, thin } from './mask.js';
import { readTrace, segmentOn, traceOf } from './trace.js';

const RULES = 1; // raise it when what is sent changes: every ride is read again
export const call = (method, way, body) => api.cloud.call(method, way, body);

// What the rider accepts to send: nothing at first
export const consent = () => {
  const s = state.settings;
  return s.cloud && typeof s.cloud === 'object' ? s.cloud : (s.cloud = { records: false, open: false, power: false });
};

let link = null; // { joined, url, me, clan }
export async function where(again = false) {
  if (!link || again) link = await api.cloud.state();
  return link;
}
// Who I am and my clan, as the server knows them now. -> the same link
export async function renew() {
  const r = await call('GET', 'me');
  return Object.assign(await where(true), { clan: r.clan, asks: r.asks || 0, notes: r.notes || [], saved: !!r.me.saved, off: r.me.off || null });
}
export async function join(invitation, name, agreed) {
  link = await api.cloud.join({ invitation, name, agreed, shirt: state.settings.profile.jersey });
  state.settings.cloud = { records: false, open: false, power: false }; // (asked for again in each group)
  await state.save();
  return link;
}
const gone = async () => {
  link = null;
  details.clear();
  memo = null;
  state.settings.cloud = { records: false, open: false, power: false };
  await state.save();
};
export async function leave() {
  await api.cloud.leave();
  await gone();
}
export async function removeAccount() {
  await call('DELETE', 'me');
  await gone();
}

// ------------------------------------------------------------------ routes --
let memo = null;
export const remember = async () => (memo ||= { done: {}, list: [], ...(await api.cloud.memo()) });
export const keep = () => api.cloud.setMemo(memo);

// The routes of my clan and mine, and the segments of my clan; the last ones known when
// the server does not answer. -> { list, segs, late: the reason why they are not of now }
export async function sharedRoutes() {
  const m = await remember();
  try {
    await flush(m);
    const all = (await call('GET', 'routes?scope=group&kind=any')).routes.filter((r) => !(m.drops || []).includes(r.id));
    m.list = all.filter((r) => r.kind !== 'segment');
    m.segs = all.filter((r) => r.kind === 'segment');
    await keep();
    return { list: m.list, segs: m.segs, late: null };
  } catch (e) {
    if (!(await where(true)).joined) throw e;
    const left = (l) => (l || []).filter((r) => !(m.drops || []).includes(r.id));
    return { list: left(m.list), segs: left(m.segs), late: e.message };
  }
}

// What a route or a segment of this computer has on the server, of its own rider
export const sharedOf = (meta) => [...(meta && meta.cloud && meta.cloud.mine ? [meta.cloud.id] : []), ...((meta && meta.wasShared) || [])];
// These are shared no more: now, or as soon as the server answers
export async function unshare(ids) {
  if (!ids.length || !(await where()).joined) return;
  const m = await remember();
  m.drops = [...new Set([...(m.drops || []), ...ids])];
  await keep();
  await flush(m).catch((e) => console.warn('group', e.message));
}
async function flush(m) {
  for (const id of [...(m.drops || [])]) {
    try {
      await call('DELETE', `routes/${id}`);
    } catch (e) {
      // (taken away already; anything else is tried again later)
      if (!/n’est plus partagé|pas à vous/.test(e.message)) throw e;
    }
    m.drops = m.drops.filter((x) => x !== id);
    details.delete(id);
    await keep();
  }
}

// Those that are for everybody, a page at a time. -> { routes, more }
export async function openRoutes(q = '', page = 0) {
  const r = await call('GET', `routes?scope=all&q=${encodeURIComponent(q)}&page=${page}`), m = await remember();
  // (their pictures are kept, those of the last ones only)
  m.seen = [...new Set([...r.routes.map((x) => x.id), ...(m.seen || [])])].slice(0, 300);
  await keep();
  return r;
}
// Where the routes for everybody are: only what is new is asked for, and the rides
// are compared here, so that the server never learns where one rides
async function openIndex(m) {
  const at = (m.index ||= { since: 0, routes: {} });
  for (let k = 0; k < 50; k++) {
    const { routes, more } = await call('GET', `index?since=${at.since}`);
    for (const [id, last, ...box] of routes) {
      at.routes[id] = [last, ...box];
      at.since = Math.max(at.since, last);
    }
    if (!more) break;
  }
  return at.routes;
}

const details = new Map();
// A shared route with its points and its segments
export async function detailOf(id, again = false) {
  if (again) details.delete(id);
  if (!details.has(id)) {
    const d = await call('GET', `routes/${id}`), points = unpackPoints(d.points);
    if (!points || points.length < 2) throw new Error('Ce parcours est illisible.');
    const total = lengths(points).pop(), route = new Route({ id, name: d.name, points });
    for (const q of d.segments) Object.assign(q, segmentOn(route, total, q.a, Math.min(q.b, total)));
    details.set(id, { ...d, points, route, total });
  }
  return details.get(id);
}

// points: already without what the rider hides. to: 'clan', 'all' or 'me'
export async function share(name, points, to) {
  const sent = thin(points), route = new Route({ id: 'shared', name, points: sent });
  return call('POST', 'routes', {
    name, to,
    points: packPoints(sent),
    card: { ascent: Math.round(route.stats.ascent), closed: route.closed, prof: miniProfile(route), trk: routeOutline(route) },
  });
}

// One of my segments, for my clan. points: its line, from end to end
export async function shareSegment(meta, points) {
  // (kept from a clan that was left: only shown again)
  const had = meta.cloud && meta.cloud.mine && ((await remember()).segs || []).some((r) => r.id === meta.cloud.id);
  if (had) return void (await call('PATCH', `routes/${meta.cloud.id}`, { to: 'clan' }));
  const sent = thin(points), route = new Route({ id: 'shared', name: meta.name, points: sent }), trk = routeOutline(route);
  const { id } = await call('POST', 'routes', {
    kind: 'segment', name: meta.name.slice(0, 80), to: 'clan', points: packPoints(sent),
    card: { ascent: Math.round(route.stats.ascent), closed: false, prof: miniProfile(route), trk: trk && trk.length > 5 ? trk : null },
  });
  meta.cloud = { id, mine: true };
  await api.segments.saveMeta(meta);
}
// Its limits have changed: the ranking of the old line goes, the new one starts
export async function segmentMoved(meta, points) {
  const old = sharedOf(meta);
  delete meta.cloud;
  delete meta.wasShared;
  await api.segments.saveMeta(meta);
  if (!old.length || !(await where()).joined) return;
  await unshare(old);
  await shareSegment(meta, points);
  soon(500);
}

// ----------------------------------------------------------------- records --
const listeners = new Set();
export function onSync(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const tell = (v) => [...listeners].forEach((cb) => cb(v));

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const markOf = async (salt, ride, k) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt} ${ride} ${k}`))).slice(0, 40);
const stampOf = (m, c) => [RULES, m.duration, Math.round(m.distance || 0), m.avgPower, m.weightKg, c.power ? 1 : 0].join('|');
const meets = (a, b) => a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
export const boxOfTrack = (trk) => {
  const o = decodeOutline(trk);
  return o && boxOf(o.lat, o.lon);
};
// Only what was ridden here, on a real trainer or with a real sensor
const real = (doc) => !(doc.strava && doc.strava.imported) && doc.source !== 'strava' && !['start', 'end'].some((k) => doc.devices?.[k]?.trainer?.kind === 'sim');

// The passages of one ride over the segments of these routes, ready to be sent
export async function passagesOf(doc, routes, { power, salt }) {
  const out = [], S = doc.samples, box = boxOf(S.lat || [], S.lon || []);
  for (const r of routes)
    for (const q of r.segments) {
      if (!box || !boxHolds(box, q.box)) continue;
      let k = 0;
      for (const e of effortsOf(q.line, q.length, doc, false, q.prof)) {
        const t = traceOf(S, e.t0, e.sec, q.length);
        k++;
        if (!t) continue;
        const day = new Date(doc.createdAt), two = (n) => String(n).padStart(2, '0');
        out.push({
          segment: q.id, sec: e.sec, ...t, mark: await markOf(salt, doc.id, `${q.id} ${k}`),
          day: `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`,
          ...(power && !e.est ? { watts: e.w, ...(e.wkg != null ? { wkg: e.wkg } : {}) } : {}),
        });
      }
    }
  return out;
}

// The files of a watch that the rider gave to the plan, never what comes from Strava.
// (The same ride made here counts once: the one of the History.)
async function watchFiles(rides) {
  const near = (a, b) => Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) < 180000, out = [];
  for (const f of await api.outside.list()) if (f.box && !f.activity && /^out-f/.test(f.id) && ![...rides, ...out].some((r) => near(r, f))) out.push(f);
  return out;
}

let quiet = false, running = null, again = false;
export const rest = (on) => (quiet = on); // (nothing is sent during a ride)
export const resting = () => quiet;
// (known by this computer only: the server cannot tell which ride a mark is)
export async function saltOf() {
  const m = await remember();
  if (!m.salt) {
    m.salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    await keep();
  }
  return m.salt;
}

// Sends the passages that the server does not have yet. -> { sent, doubts } or null
export function sync() {
  if (running) again = true;
  return (running ||= work().finally(async () => {
    running = null;
    if (again) {
      again = false;
      void sync().catch(() => {});
    }
  }));
}
async function work() {
  const c = consent();
  if (quiet || !c.records || !(await where()).joined) return null;
  const m = await remember(), { list: routes, segs, late } = await sharedRoutes(), list = [...segs, ...routes];
  if (late) throw new Error(late);
  await saltOf();
  const rides = (await loadRideMetas()).filter((r) => r.box && !(r.strava && r.strava.imported)), todo = new Map();
  if (c.files) rides.push(...(await watchFiles(rides)));
  // (on the routes for everybody: only when the rider accepts that too)
  const open = c.open ? await openIndex(m) : {}, all = list.filter((r) => c.open || r.clan !== null).map((r) => ({ id: r.id, last: r.last, box: boxOfTrack(r.trk) })), here = new Set(list.map((r) => r.id));
  for (const [id, [last, ...box]] of Object.entries(open)) if (!here.has(id) && box.length === 4) all.push({ id, last, box });
  const known = new Set(all.map((r) => r.id));
  for (const id of Object.keys(m.done)) if (!known.has(id)) delete m.done[id];
  for (const r of all) {
    // (nothing is written for a route where nobody of this computer rode)
    if (!rides.some((x) => meets(r.box, x.box))) continue;
    const d = (m.done[r.id] ||= { last: 0, rides: {} }), box = r.box;
    if (d.last !== r.last) m.done[r.id] = { last: r.last, rides: {} }; // (a new segment on it)
    for (const x of rides) if (m.done[r.id].rides[x.id] !== stampOf(x, c) && meets(box, x.box)) (todo.get(x) || todo.set(x, []).get(x)).push(r.id);
  }
  const out = { sent: 0, doubts: 0 };
  let n = 0;
  for (const [ride, ids] of todo) {
    if (quiet || !c.records) break;
    tell({ done: n++, total: todo.size });
    const doc = await (ride.outside ? getRun(ride.id) : api.rides.get(ride.id));
    if (doc && doc.samples && real(doc)) {
      const routes = [];
      for (const id of ids) {
        const d = await detailOf(id, details.has(id) && details.get(id).last !== m.done[id].last).catch((e) => {
          if (!/n’est plus partagé/.test(e.message)) throw e;
          delete open[id]; // (taken away since)
        });
        if (d) routes.push(Object.assign(d, { last: m.done[id].last }));
      }
      const found = await passagesOf(doc, routes, { power: c.power, salt: m.salt });
      for (let i = 0; i < found.length; i += 12) {
        const { efforts } = await call('POST', 'efforts', { efforts: found.slice(i, i + 12) });
        out.sent += efforts.filter((e) => !e.gone).length;
        out.doubts += efforts.filter((e) => e.doubt).length;
      }
    }
    for (const id of ids) m.done[id].rides[ride.id] = stampOf(ride, c);
    if (n % 5 === 0) await keep();
    await new Promise((ok) => setTimeout(ok)); // (the page stays usable)
  }
  await keep();
  tell({ ...out, total: todo.size, over: true });
  return out;
}

export async function setConsent(patch) {
  const c = consent();
  const was = c.records;
  // (what was sent goes first: when that fails, nothing has changed)
  if (was && patch.records === false) {
    await call('DELETE', 'efforts');
    (await remember()).done = {};
    await keep();
  }
  if (was && patch.open === false) {
    await call('DELETE', 'efforts?of=all');
    // (every ride is looked at again: what is there already is only written twice)
    (await remember()).done = {};
    await keep();
  }
  if (was && patch.files === false) {
    // (the server does not know which ones came from a watch: all go, the others are sent again)
    await call('DELETE', 'efforts');
    (await remember()).done = {};
    await keep();
  }
  Object.assign(c, patch);
  if (!c.records) c.power = c.open = c.files = false;
  await state.save();
  return c;
}

// After a ride, and when the application starts: quietly
export const soon = (ms = 3000) => setTimeout(() => {
  const quietly = (p) => void p.catch((e) => console.warn('group', e.message));
  quietly(sync());
  quietly(import('./shown.js').then((s) => s.syncShown()));
}, ms);

// ------------------------------------------------------------------ rivals --
export const MOST_RIVALS = 3;
// A passage as rivals.js wants it. e: { id, segment }
export async function rivalOf(e, detail) {
  const seg = detail.segments.find((q) => q.id === e.segment), x = await call('GET', `efforts/${e.id}`), track = readTrace(x.trace);
  if (!seg || !track) throw new Error('Ce passage est illisible.');
  return { name: x.name, shirt: x.shirt || '#9aa7c7', mine: x.member === (link && link.me && link.me.id), seg: { id: seg.id, name: seg.name, box: seg.box, whole: !!seg.whole }, line: seg.line, track, sec: x.ms / 1000 };
}
