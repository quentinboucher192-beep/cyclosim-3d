// A ride that a failure cut: written while riding (src/main/journal.js), put together
// again at the next launch, taken up where it was or saved as it is.
import { api } from '../api.js';
import { simulated } from '../stats/simulated.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { Route } from '../route/route.js';
import { sameWay } from '../route/retrack.js';
import { RidePath } from '../route/ridepath.js';
import { newRecords, loadRideMetas } from '../stats/records.js';
import { withSent } from '../workout/allrides.js';
import { powerCurve } from '../stats/power.js';
import { RideSession, rideMeta } from './session.js';

const EVERY = 5000;

// While riding. what: { id, routeDoc, pathOpts, workout, others }
export function rideJournal(session, what, resumed = false) {
  let from = resumed ? session.samples.t.length : 0, said = resumed ? session.events.length : 0, at = 0, on = false, off = false;
  const lost = (e) => {
    if (!off) console.warn('journal', e.message);
    off = true; // (a full disk: the ride goes on, and is still saved now and then)
  };
  return {
    // (called often)
    step() {
      if (off || session.finished || performance.now() < at) return;
      at = performance.now() + EVERY;
      if (!on) {
        on = true;
        if (resumed) api.journal.again().catch(lost);
        else {
          const { id, routeDoc, pathOpts, workout, others } = what, laps = pathOpts && pathOpts.laps === Infinity ? 'inf' : pathOpts && pathOpts.laps;
          api.journal.start({ v: 1, id, startedAt: session.startedAt, routeId: routeDoc.id, route: { id: routeDoc.id, name: routeDoc.name, source: routeDoc.source, points: routeDoc.points }, pathOpts: { ...pathOpts, laps }, workout: workout || null, others, devices: session.devicesAtStart || null }).catch(lost);
        }
      }
      const S = session.samples, n = S.t.length, cut = {};
      for (const k in S) cut[k] = S[k].slice(from, n);
      api.journal.add({ s: cut, e: session.events.slice(said), st: session.snapshot() }).catch(lost);
      from = n;
      said = session.events.length;
    },
    end() {
      off = true;
      return api.journal.end().catch((e) => console.warn('journal', e.message));
    },
  };
}

// The pieces put together: { head, at, st, samples, events }, or null without enough of it
export function joined(j) {
  if (!j) return null;
  const samples = {}, events = [];
  for (const p of j.parts) {
    if (!p || !p.s || !p.st) continue;
    for (const k in p.s) (samples[k] = samples[k] || []).push(...p.s[k]);
    events.push(...(p.e || []));
  }
  const last = j.parts.filter((p) => p && p.st).pop();
  if (!last || !samples.t || last.st.elapsed < 10 || !j.head.route || !(j.head.route.points || []).length) return null;
  return { head: j.head, at: j.at, st: last.st, samples, events };
}
export const cutRide = async () => joined(await api.journal.read().catch(() => null));

// The route as it is in the library now (its relief), or as it was ridden
export async function roadOf(r) {
  const now = await api.routes.get(r.head.routeId).catch(() => null), same = now && sameWay(now.points, r.head.route.points);
  const routeDoc = same ? now : r.head.route;
  return { routeDoc, route: new Route(routeDoc) };
}

// Saved as it is, as « Terminer » would have done it
export async function keepRide(r) {
  const { routeDoc, route } = await roadOf(r), session = new RideSession({ path: new RidePath(route, r.head.pathOpts), devices: app.devices, settings: state.settings, workout: r.head.workout, erg: false, routeDoc });
  session.restore(r);
  const doc = session.toRideDoc();
  doc.id = r.head.id;
  doc.devices.end = doc.devices.start;
  doc.prs = simulated(doc) ? [] : newRecords(powerCurve(doc.samples.power).curve, withSent(state.settings.ftpPlan, await loadRideMetas()).filter((m) => m.id !== doc.id));
  await api.rides.save(doc, rideMeta(doc));
  await api.journal.end();
  return doc;
}
