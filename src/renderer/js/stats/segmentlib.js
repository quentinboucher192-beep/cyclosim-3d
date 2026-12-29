// The rider's segments: saving, and keeping the list of their efforts up to
// date with the rides. Every ride is read once per segment, and only if it
// went through the area; the efforts are kept in the summary of the segment.
import { api } from '../api.js';
import { simulated } from './simulated.js';
import { newId } from '../workout/workout.js';
import { rideBox } from '../ride/session.js';
import { Route } from '../route/route.js';
import { getRun, isOutside } from './outside.js';
import { boxOf, boxHolds, effortsOf, segmentFacts, segmentLine, segmentPoints, segmentProfile } from './segments.js';

const WATTS = 1; // the same for the estimated watts
const FIGURES = 1; // raise it when the figures of a segment are worked out another way (1: its steepest gradient)
export const DRAWN = 'map'; // (the « route » of a segment drawn on the map, that has no GPX yet)
const RULES = 3; // raise it when the passages are found another way: every ride is read again

// What in a ride can change its efforts: another weight, another relief...
const stamp = (m) => [RULES, m.duration, Math.round(m.distance || 0), m.avgPower, m.ascent, m.weightKg, ...(m.outside ? ['o' + WATTS] : [])].join('|');

export async function listSegments() {
  return api.segments.list();
}

// Everything known about a portion of a route.
function describe(route, routeDoc, start, end) {
  const points = segmentPoints(route, start, end);
  const f = segmentFacts(route, start, end);
  const r1 = (v) => Math.round(v * 10) / 10;
  // the line for the small map, in metres
  const line = segmentLine(points), step = Math.max(1, Math.ceil(line.n / 90)), path = [];
  for (let i = 0; i < line.n - 1; i += step) path.push([Math.round(line.x[i]), Math.round(line.y[i])]);
  path.push([Math.round(line.x[line.n - 1]), Math.round(line.y[line.n - 1])]);
  return {
    points,
    info: {
      routeId: routeDoc.id,
      routeName: routeDoc.name,
      start: r1(start),
      end: r1(end),
      length: r1(f.length),
      gain: Math.round(f.gain),
      loss: Math.round(f.loss),
      avg: r1(f.avg),
      max: r1(f.max),
      fig: FIGURES,
      prof: segmentProfile(route, start, end),
      path,
      box: boxOf(points.map((p) => p[0]), points.map((p) => p[1])),
      relief: (routeDoc.terrain && routeDoc.terrain.at) || null,
    },
  };
}

// Creates a segment, or changes the limits of an existing one (`old`: its
// summary). Its efforts are then looked for again in every ride.
export async function saveSegment({ name, route, routeDoc, start, end, old = null }) {
  const { points, info } = describe(route, routeDoc, start, end);
  const moved = !old || info.routeId === DRAWN || old.routeId !== info.routeId || Math.abs(old.start - info.start) > 0.5 || Math.abs(old.end - info.end) > 0.5;
  const meta = { ...(old || {}), id: old ? old.id : newId('sg'), name, createdAt: old ? old.createdAt : new Date().toISOString(), ...info };
  if (moved) {
    meta.efforts = [];
    meta.seen = {};
  }
  await api.segments.save({ id: meta.id, name, createdAt: meta.createdAt, points }, meta);
  // (shared with the clan: its line there follows)
  if (moved && old && old.cloud) await (await import('../cloud/group.js')).segmentMoved(meta, points).catch(async (e) => (await import('../ui/dom.js')).toast(`« ${name} » n’est plus partagé avec le clan : ${e.message}`, 'warn', 9000));
  return meta;
}

// The segment has its own GPX from now on: its line, from end to end.
export async function giveRoute(meta, doc, length) {
  Object.assign(meta, { routeId: doc.id, routeName: doc.name, start: 0, end: Math.round(length * 10) / 10, relief: null });
  await api.segments.saveMeta(meta);
}

export async function renameSegment(meta, name) {
  meta.name = name;
  await api.segments.saveMeta(meta);
}

export async function favourSegment(meta, on) {
  meta.fav = on || undefined;
  await api.segments.saveMeta(meta);
}

export async function removeSegment(id) {
  await api.segments.remove(id);
  for (const r of await api.routes.all()) if (r.runFor === id) await api.routes.remove(r.id); // (the road that led to it)
}

// The relief of a route was downloaded after its segments were made: their
// altitudes and gradients follow. So do the figures worked out in an older way
// (FIGURES). Returns the segments that changed.
export async function refreshRelief(segs, routes) {
  const changed = [];
  const byId = new Map(routes.map((r) => [r.id, r]));
  for (const s of segs) {
    const r = byId.get(s.routeId);
    const old = (s.fig || 0) < FIGURES;
    if (!old && (!r || ((r.terrain && r.terrain.at) || null) === (s.relief || null))) continue;
    try {
      if (!r) {
        // (its route is no longer in the library: from its own line)
        const line = await api.segments.get(s.id), own = new Route({ points: line.points });
        Object.assign(s, { max: Math.round(own.steepest() * 10) / 10, fig: FIGURES });
        await api.segments.saveMeta(s);
        changed.push(s);
        continue;
      }
      const doc = await api.routes.get(r.id);
      const route = new Route(doc);
      const { info } = describe(route, doc, Math.min(s.start, route.length - 1), Math.min(s.end, route.length));
      Object.assign(s, { gain: info.gain, loss: info.loss, avg: info.avg, max: info.max, prof: info.prof, relief: info.relief, fig: FIGURES });
      await api.segments.saveMeta(s);
      changed.push(s);
    } catch (e) {
      console.warn('segment', s.id, e);
    }
  }
  return changed;
}

// Looks for the passages of the rides that were not read yet. `segs` and
// `rides` are the summaries; the segments are changed in place and saved.
// onProgress(done, total) for the rides to read; stop() -> true to give up.
// Returns the segments that changed. The passages of the rides made outside stay
// as they are when `rides` has only those of the History (whole: it has them all).
export async function updateEfforts(segs, all, onProgress = null, stop = () => false, whole = false) {
  const changed = new Set();
  // (those of the simulator count no more than if they were not there)
  const rides = all.filter((r) => !r.sim);
  const known = new Set(rides.map((r) => r.id));
  for (const s of segs) {
    s.efforts = s.efforts || [];
    s.seen = s.seen || {};
    for (const id of Object.keys(s.seen)) {
      if (known.has(id) || (!whole && isOutside(id))) continue;
      delete s.seen[id];
      s.efforts = s.efforts.filter((e) => e.ride !== id);
      changed.add(s);
    }
  }
  const put = (s, r, st, found) => {
    s.efforts = s.efforts.filter((e) => e.ride !== r.id).concat(found);
    s.seen[r.id] = st;
    changed.add(s);
  };
  const todo = [];
  for (const r of rides) {
    const st = stamp(r);
    let need = segs.filter((s) => s.seen[r.id] !== st);
    if (r.box !== undefined) {
      need = need.filter((s) => {
        if (boxHolds(r.box, s.box)) return true;
        put(s, r, st, []);
        return false;
      });
    }
    if (need.length) todo.push({ r, st, need });
  }
  const lines = new Map();
  const lineOf = async (s) => {
    if (!lines.has(s.id)) {
      const doc = await api.segments.get(s.id);
      lines.set(s.id, doc && doc.points && doc.points.length > 1 ? segmentLine(doc.points) : null);
    }
    return lines.get(s.id);
  };
  let done = 0;
  for (const { r, st, need } of todo) {
    if (stop()) break;
    if (onProgress) onProgress(++done, todo.length);
    try {
      const doc = await (r.outside ? getRun(r.id) : api.rides.get(r.id));
      if (!doc) continue;
      if (r.box === undefined) {
        // ride saved before the segments existed
        r.box = rideBox(doc);
        await api.rides.saveMeta(r);
      }
      for (const s of need) {
        const line = boxHolds(r.box, s.box) ? await lineOf(s) : null;
        put(s, r, st, line ? effortsOf(line, s.length, doc, false, s.prof) : []);
      }
    } catch (e) {
      console.warn('efforts', r.id, e);
    }
    await new Promise((ok) => setTimeout(ok)); // the page stays usable
  }
  for (const s of changed) {
    try {
      await api.segments.saveMeta(s);
    } catch (e) {
      console.warn('segment', s.id, e); // deleted in the meantime
    }
  }
  return changed;
}

// What the segments need to know of a ride that is open, as its summary has it.
export const rideFacts = (doc) => ({
  id: doc.id,
  name: doc.name,
  createdAt: doc.createdAt,
  duration: doc.summary.duration,
  distance: doc.summary.distance,
  avgPower: doc.summary.avgPower,
  ascent: doc.summary.ascent,
  weightKg: (doc.profile && doc.profile.weightKg) || null,
  box: rideBox(doc),
});

// One ride alone, that is open (its sheet): its passages over all the segments
// are brought up to date, those of the other rides stay as they are. Returns the
// segments that it went over.
export async function updateRide(segs, doc) {
  const ride = rideFacts(doc), st = stamp(ride), went = [];
  if (simulated(doc)) return went;
  for (const s of segs) {
    if (!boxHolds(ride.box, s.box)) continue;
    s.efforts = s.efforts || [];
    s.seen = s.seen || {};
    if (s.seen[doc.id] !== st) {
      const line = await api.segments.get(s.id);
      const found = line && line.points && line.points.length > 1 ? effortsOf(segmentLine(line.points), s.length, doc) : [];
      s.efforts = s.efforts.filter((e) => e.ride !== doc.id).concat(found);
      s.seen[doc.id] = st;
      api.segments.saveMeta(s).catch((e) => console.warn('segment', s.id, e));
    }
    if (s.efforts.some((e) => e.ride === doc.id)) went.push(s);
  }
  return went;
}

// The passages of a ride that do not count, because somebody was in front, or because
// it was made on the simulator. -> [{ seg, passes }]
export async function draftedIn(segs, doc) {
  const out = [], sim = simulated(doc);
  if (!doc.samples || (!sim && !(doc.samples.draft || []).some((v) => v != null))) return out;
  const box = rideBox(doc);
  for (const s of segs) {
    if (!boxHolds(box, s.box)) continue;
    const line = await api.segments.get(s.id), passes = line && line.points && line.points.length > 1 ? effortsOf(segmentLine(line.points), s.length, doc, true).filter((e) => sim || e.drafted) : [];
    if (passes.length) out.push({ seg: s, passes });
  }
  return out;
}

// Passages [{ id of the segment, t0 }] over one segment, of a ride that has just been
// computed again (another weight, another relief): for each of them the one that has
// the same place among those of this ride, or null when there is none any more.
export async function samePassages(doc, list) {
  const s = (await listSegments()).find((x) => x.id === list[0].id);
  if (!s) return list.map(() => null);
  const mine = () => (s.efforts || []).filter((e) => e.ride === doc.id).sort((a, b) => a.t0 - b.t0);
  const was = mine(), place = list.map((p) => was.findIndex((e) => Math.abs(e.t0 - p.t0) < 0.5));
  await updateRide([s], doc);
  const now = mine();
  return list.map((p, i) => {
    const e = now[place[i]];
    return e ? { ...p, t0: e.t0, sec: e.sec } : null;
  });
}

// Are there rides that may hold this segment and were not read yet?
export function unread(s, rides) {
  for (const r of rides) if ((s.seen || {})[r.id] !== stamp(r) && (r.box === undefined || boxHolds(r.box, s.box))) return true;
  return false;
}

// An estimated passage may be left out by the rider: it stays in the list of the
// segment (`off`), so it can come back.
const sameOne = (a, e) => a.ride === e.ride && Math.abs(a.t0 - e.t0) < 5;
export const isOff = (seg, e) => (seg.off || []).some((a) => sameOne(a, e));
export async function leaveOut(seg, e, on) {
  seg.off = [...(seg.off || []).filter((a) => !sameOne(a, e)), ...(on ? [{ ride: e.ride, t0: e.t0 }] : [])];
  await api.segments.saveMeta(seg);
}

// The efforts of a segment with what their ride is called and its date (off: those left out instead).
export function withRides(seg, rides, off = false) {
  const byId = rides instanceof Map ? rides : new Map(rides.map((r) => [r.id, r]));
  return (seg.efforts || [])
    .filter((e) => byId.has(e.ride) && isOff(seg, e) === off)
    .map((e) => {
      const r = byId.get(e.ride);
      return { ...e, name: r.name, date: r.createdAt, strava: !!(r.strava && r.strava.imported), ...(r.outside ? { outside: true, activity: r.activity } : {}) };
    });
}
