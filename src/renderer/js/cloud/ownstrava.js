// My best passages over a shared segment in the rides that come from Strava. Strava lets its
// activities be shown to their own rider only: this is worked out here and shown here, it
// is never sent. (The times that everybody sees come from group.js.)
import { api } from '../api.js';
import { loadRideMetas } from '../stats/records.js';
import { getRun, outsideRuns, searchStrava } from '../stats/outside.js';
import { boxHolds, effortsOf, segmentPoints } from '../stats/segments.js';
import { isOff } from '../stats/segmentlib.js';
import { readTrace, traceOf } from './trace.js';

const known = new Map(); // « segment ride » -> its passages, as long as the app is open
export const readRide = (id) => (/^out-/.test(id) ? getRun(id) : api.rides.get(id));
const stravaRides = async () => {
  const metas = await loadRideMetas();
  return [...metas.filter((r) => r.strava && r.strava.imported), ...(await outsideRuns(metas)).filter((r) => r.activity)];
};

// Does one of them go near this box?
export const anyStrava = async (box) => (await stravaRides()).some((r) => boxHolds(r.box, box));

/**
 * q: a segment with its line, its box and its profile (group.detailOf); stop(): true to give up.
 * mine: the same one in my « Segments », whose passages are already known.
 * -> { time, watts, wkg }: the best passage of each kind, { ms, watts, wkg, est, date, ride, t0, sec } or null
 */
export async function ownStrava(q, mine = null, stop = () => false) {
  const all = [];
  for (const r of await stravaRides()) {
    if (!boxHolds(r.box, q.box)) continue;
    const key = `${q.id} ${r.id}`, read = mine && (mine.seen || {})[r.id];
    if (!read && !known.has(key)) {
      const doc = await readRide(r.id).catch(() => null);
      known.set(key, doc ? effortsOf(q.line, q.length, doc, false, q.prof) : []);
      await new Promise((ok) => setTimeout(ok)); // (the page stays usable)
      if (stop()) return null;
    }
    // (without those that the rider leaves out)
    for (const e of read ? (mine.efforts || []).filter((x) => x.ride === r.id && !isOff(mine, x)) : known.get(key)) all.push({ ms: Math.round(e.sec * 1000), watts: e.w, wkg: e.wkg, est: !!e.est, date: r.createdAt, ride: r.id, t0: e.t0, sec: e.sec });
  }
  const best = (by) => all.reduce((a, e) => (e[by] != null && (!a || (by === 'ms' ? e.ms < a.ms : e[by] > a[by])) ? e : a), null);
  return { time: best('ms'), watts: best('watts'), wkg: best('wkg') };
}

// The rides of the Strava account that went over it and are not read yet: once for each
// segment while the app is open. d, q: of group.detailOf. -> did something new come in?
const looked = new Set();
export async function lookStrava(d, q, { say = () => {}, stop = () => false } = {}) {
  if (looked.has(q.id) || !(await api.strava.status()).connected) return false;
  looked.add(q.id);
  const k = d.route.length / d.total, points = segmentPoints(d.route, q.a * k, Math.min(d.route.length, q.b * k));
  try {
    const got = await searchStrava([{ id: q.id, box: q.box, points }], await loadRideMetas(), { say, stop });
    if (got.state === 'later') looked.delete(q.id);
    return got.found > 0;
  } catch (e) {
    looked.delete(q.id);
    console.warn('strava', e.message);
    return false;
  }
}

// One of these passages in the list of those to ride against (setup.js)
export const ownRow = (e, segment, me) => ({ id: 'own', segment, name: me.name, shirt: me.shirt, ms: e.ms, own: { ride: e.ride, t0: e.t0, sec: e.sec } });

// The same one as rivals.js wants it
export async function ownRival({ segment, shirt, own }, detail) {
  const q = detail.segments.find((x) => x.id === segment), doc = await readRide(own.ride), t = q && doc && traceOf(doc.samples, own.t0, own.sec, q.length), track = t && readTrace(`${t.step} ${t.trace}`);
  if (!track) throw new Error('Cette sortie Strava ne dit pas où vous étiez à chaque instant.');
  return { name: 'Votre record', shirt: shirt || '#9aa7c7', mine: true, seg: { id: q.id, name: q.name, box: q.box, whole: !!q.whole }, line: q.line, track, sec: own.sec };
}
