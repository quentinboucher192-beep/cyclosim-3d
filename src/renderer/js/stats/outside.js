// Rides made outside, second by second, for the segments: those of the Strava
// account that went over one of them, and the files of a watch. They are not in
// the History; without a power meter their watts are estimated (roadpower.js).
import { api } from '../api.js';
import { state } from '../state.js';
import { stravaToRide } from '../io/stravaimport.js';
import { CDA_PRESETS } from '../ride/session.js';
import { boxOf, boxHolds } from './segments.js';
import { pack, unpack } from './packed.js';

export const isOutside = (id) => /^out-/.test(id);

// a: { id: '123' of Strava or 'f<seconds>', name, start, powerMeter }; st: its streams. -> its summary, or null
export async function keepRun(a, st) {
  const n = (st.time || []).length, blind = !a.powerMeter || !(st.watts || []).some((w) => w > 0);
  if (n < 30 || !(st.latlng || []).some(Boolean)) return null;
  const P = state.settings.profile, S = state.settings.sim, { doc } = stravaToRide(a, blind ? { ...st, watts: Array(n).fill(0) } : st, P), box = boxOf(doc.samples.lat, doc.samples.lon);
  if (!box) return null;
  const id = 'out-' + (/^\d+$/.test(a.id) ? 's' + a.id : a.id), s = doc.summary;
  // (the wheels, the bottles and the clothes of the road: a little more than indoors)
  const bike = { bikeKg: (P.bikeKg || 8.5) + 2, cda: (CDA_PRESETS[S.position] || CDA_PRESETS.hoods).cda * 1.06, crr: Math.max(S.crr || 0.004, 0.005) };
  const meta = { id, outside: true, name: a.name, createdAt: a.start, duration: s.duration, distance: s.distance, ascent: s.ascent, avgPower: blind ? null : s.avgPower, weightKg: doc.profile.weightKg, box, ...(blind ? { est: true } : {}), ...(/^\d+$/.test(a.id) ? { activity: a.id } : {}) };
  await api.outside.save({ id, name: a.name, createdAt: a.start, est: blind || undefined, bike, profile: { weightKg: doc.profile.weightKg }, packed: pack(doc.samples, blind) }, meta);
  return meta;
}
export const dropRun = (id) => api.outside.remove('out-' + id).catch((e) => console.warn('ride outside not removed', e));

export async function getRun(id) {
  const doc = await api.outside.get(id);
  return doc && { ...doc, samples: unpack(doc.packed) };
}

const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) < 180000;
const twin = (rides, a) => rides.some((r) => (a.activity && (r.id === 'rs' + a.activity || (r.strava && String(r.strava.activityId) === a.activity))) || near(r.createdAt, a.createdAt));

// Those that the History does not have, as summaries beside its own. rides: the summaries of the History
export async function outsideRuns(rides) {
  const out = [];
  for (const m of (await api.outside.list()).sort((a, b) => !!b.activity - !!a.activity)) if (!twin(rides, m) && !out.some((x) => near(x.createdAt, m.createdAt))) out.push(m);
  return out;
}

// ------------------------------------------------------- from the account ---

// The line of an activity as Strava writes it (Google's polyline). -> [lat, lon, lat, lon...]
export function readLine(text) {
  const out = [];
  let i = 0, la = 0, lo = 0;
  const next = () => {
    let r = 0, k = 0, c;
    do {
      c = text.charCodeAt(i++) - 63;
      r |= (c & 31) << k;
      k += 5;
    } while (c >= 32 && i < text.length);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < text.length) out.push((la += next()) / 1e5, (lo += next()) / 1e5);
  return out;
}

// Does this rough line go by these places [[lat, lon]], in any order? (it is drawn with few points: 250 m)
export function goesBy(line, places, most = 250) {
  return places.every(([la, lo]) => {
    const kx = 111320 * Math.cos((la * Math.PI) / 180), ky = 111320;
    for (let i = 0, ax = 0, ay = 0; i < line.length; i += 2) {
      const bx = (line[i + 1] - lo) * kx, by = (line[i] - la) * ky, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, f = i && l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 1;
      if (Math.hypot(i ? ax + dx * f : bx, i ? ay + dy * f : by) < most) return true;
      ax = bx;
      ay = by;
    }
    return false;
  });
}

/**
 * Looks in the Strava account for the rides made outside that went over a segment, and keeps them.
 * o: { say(text), stop() }
 * -> { found: number, state: 'off' | 'scope' | 'later' | 'done' }
 */
export async function searchStrava(segs, rides, { say = () => {}, stop = () => false } = {}) {
  const st = await api.strava.status();
  if (!st.connected) return { found: 0, state: 'off' };
  say('Recherche dans vos sorties Strava…');
  const got = await api.strava.outside();
  if (!got) return { found: 0, state: 'off' };
  if (got.needScope) return { found: 0, state: 'scope' };
  const have = new Set((await api.outside.list()).map((m) => m.activity)), places = [];
  for (const s of segs) {
    const p = s.points || ((await api.segments.get(s.id)) || {}).points;
    if (p && p.length > 1) places.push({ box: s.box, at: [p[0], p[p.length >> 1], p[p.length - 1]] });
  }
  const todo = [];
  let since = performance.now();
  for (const a of got.items) {
    if (have.has(a.id) || twin(rides, { activity: a.id, createdAt: a.start })) continue;
    const line = readLine(a.line), box = boxOf(line.filter((_, i) => !(i & 1)), line.filter((_, i) => i & 1));
    if (places.some((s) => boxHolds(box, s.box, 0.0025) && goesBy(line, s.at))) todo.push(a);
    if (performance.now() - since > 12) {
      await new Promise((ok) => setTimeout(ok)); // the page stays usable
      if (stop()) return { found: 0, state: 'later' };
      since = performance.now();
    }
  }
  let found = 0, rate = got.rate;
  for (const [i, a] of todo.entries()) {
    if (stop() || (rate && (rate.left15 < 8 || (rate.leftDay != null && rate.leftDay < 40)))) return { found, state: 'later', left: todo.length - i };
    say(`Lecture de vos sorties Strava… ${i + 1} / ${todo.length}`);
    try {
      const r = await api.strava.activityStreams(a.id);
      rate = r.rate || rate;
      if (await keepRun(a, r.streams)) found++;
    } catch (e) {
      console.warn('strava', a.id, e);
      if (/429|limite/i.test(e.message)) return { found, state: 'later', left: todo.length - i };
    }
  }
  return { found, state: got.whole ? 'done' : 'later' };
}
