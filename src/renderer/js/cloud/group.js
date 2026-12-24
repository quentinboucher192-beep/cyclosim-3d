// The group of friends, seen from this application: who is in it, the routes that
// are shared, and the records of this rider that go there. Nothing is sent that the
// rider has not asked for; without a group, or without Internet, nothing changes.
import { api } from '../api.js';
import { state } from '../state.js';
import { Route, miniProfile } from '../route/route.js';
import { routeOutline, decodeOutline } from '../route/outline.js';
import { boxHolds, boxOf, effortsOf } from '../stats/segments.js';
import { loadRideMetas } from '../stats/records.js';
import { packPoints, unpackPoints } from './pack.js';
import { lengths, thin } from './mask.js';
import { readTrace, segmentOn, traceOf } from './trace.js';

const RULES = 1; // raise it when what is sent changes: every ride is read again
export const call = (method, way, body) => api.cloud.call(method, way, body);

// What the rider accepts to send: nothing at first
export const consent = () => {
  const s = state.settings;
  return s.cloud && typeof s.cloud === 'object' ? s.cloud : (s.cloud = { records: false, power: false });
};

let link = null; // { joined, url, me }
export async function where(again = false) {
  if (!link || again) link = await api.cloud.state();
  return link;
}
export async function join(invitation, name) {
  link = await api.cloud.join({ invitation, name, shirt: state.settings.profile.jersey });
  state.settings.cloud = { records: false, power: false }; // (asked for again in each group)
  await state.save();
  return link;
}
const gone = async () => {
  link = null;
  details.clear();
  memo = null;
  state.settings.cloud = { records: false, power: false };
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
const remember = async () => (memo ||= { done: {}, list: [], ...(await api.cloud.memo()) });
const keep = () => api.cloud.setMemo(memo);

// The shared routes, the last ones known when the server does not answer
// -> { list, late: the reason why they are not of now }
export async function sharedRoutes() {
  const m = await remember();
  try {
    m.list = (await call('GET', 'routes')).routes;
    await keep();
    return { list: m.list, late: null };
  } catch (e) {
    if (!(await where(true)).joined) throw e;
    return { list: m.list, late: e.message };
  }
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

// points: already without what the rider hides
export async function share(name, points) {
  const sent = thin(points), route = new Route({ id: 'shared', name, points: sent });
  return call('POST', 'routes', {
    name,
    points: packPoints(sent),
    card: { ascent: Math.round(route.stats.ascent), closed: route.closed, prof: miniProfile(route), trk: routeOutline(route) },
  });
}

// ----------------------------------------------------------------- records --
const listeners = new Set();
export function onSync(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const tell = (v) => [...listeners].forEach((cb) => cb(v));

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const markOf = async (salt, ride, k) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt} ${ride} ${k}`))).slice(0, 40);
const stampOf = (m, c) => [RULES, m.duration, Math.round(m.distance || 0), m.avgPower, m.weightKg, c.power ? 1 : 0].join('|');
const meets = (a, b) => a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const boxOfTrack = (trk) => {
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
      for (const e of effortsOf(q.line, q.length, doc)) {
        const t = traceOf(S, e.t0, e.sec, q.length);
        k++;
        if (!t) continue;
        const day = new Date(doc.createdAt), two = (n) => String(n).padStart(2, '0');
        out.push({
          segment: q.id, sec: e.sec, ...t, mark: await markOf(salt, doc.id, `${q.id} ${k}`),
          day: `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`,
          ...(power ? { watts: e.w, ...(e.wkg != null ? { wkg: e.wkg } : {}) } : {}),
        });
      }
    }
  return out;
}

let resting = false, running = null, again = false;
export const rest = (on) => (resting = on); // (nothing is sent during a ride)

// Sends the passages that the group does not have yet. -> { sent, doubts } or null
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
  if (resting || !c.records || !(await where()).joined) return null;
  const m = await remember(), { list, late } = await sharedRoutes();
  if (late) throw new Error(late);
  m.salt ||= hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  const rides = (await loadRideMetas()).filter((r) => r.box && !(r.strava && r.strava.imported)), todo = new Map();
  const known = new Set(list.map((r) => r.id));
  for (const id of Object.keys(m.done)) if (!known.has(id)) delete m.done[id];
  for (const r of list) {
    const d = (m.done[r.id] ||= { last: 0, rides: {} }), box = boxOfTrack(r.trk);
    if (d.last !== r.last) m.done[r.id] = { last: r.last, rides: {} }; // (a new segment on it)
    for (const x of rides) if (m.done[r.id].rides[x.id] !== stampOf(x, c) && meets(box, x.box)) (todo.get(x) || todo.set(x, []).get(x)).push(r.id);
  }
  const out = { sent: 0, doubts: 0 };
  let n = 0;
  for (const [ride, ids] of todo) {
    if (resting || !c.records) break;
    tell({ done: n++, total: todo.size });
    const doc = await api.rides.get(ride.id);
    if (doc && doc.samples && real(doc)) {
      const routes = [];
      for (const id of ids) routes.push(await detailOf(id, details.has(id) && details.get(id).last !== m.done[id].last).then((d) => ((d.last = m.done[id].last), d)));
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
  Object.assign(c, patch);
  if (!c.records) c.power = false;
  await state.save();
  return c;
}

// After a ride, and when the application starts: quietly
export const soon = (ms = 3000) => setTimeout(() => void sync().catch((e) => console.warn('group', e.message)), ms);

// ------------------------------------------------------------------ rivals --
export const MOST_RIVALS = 3;
// A passage as rivals.js wants it. e: { id, segment }
export async function rivalOf(e, detail) {
  const seg = detail.segments.find((q) => q.id === e.segment), x = await call('GET', `efforts/${e.id}`), track = readTrace(x.trace);
  if (!seg || !track) throw new Error('Ce passage est illisible.');
  return { name: x.name, shirt: x.shirt || '#9aa7c7', mine: x.member === (link && link.me && link.me.id), seg: { id: seg.id, name: seg.name, box: seg.box, whole: !!seg.whole }, line: seg.line, track, sec: x.ms / 1000 };
}
