// Recompute a past ride with a corrected weight and/or an updated relief:
// the recorded power is replayed second by second through the same physics as
// the live ride, on the same route portion. Power, heart rate and cadence do
// not change; speed, distance, time on the route, altitude and gradient do.
import { BikePhysics } from '../sim/physics.js';
import { Route } from '../route/route.js';
import { RidePath } from '../route/ridepath.js';
import { CDA_PRESETS, computeSummary } from './session.js';

const KEEP = ['power', 'cad', 'hr', 'target', 'tgrade', 'tconf', 'tspeed', 'tpower', 'mode', 'ctl', 'draft'];

function makePath(doc, points) {
  const route = new Route({ id: doc.routeId || 'route', name: doc.routeName || doc.name, points: points || doc.route.points });
  const po = doc.pathOpts || {};
  if (po.legs) return new RidePath(route, { ...po, total: null });
  return new RidePath(route, { ...po, laps: po.laps === 'inf' ? Infinity : po.laps });
}

// Integrates the recorded power. Returns the new samples (truncated if the
// end of the route is reached earlier) and the ascent.
function run(doc, path, { riderKg, bikeKg, cda, crr }) {
  const S0 = doc.samples;
  const n = S0.t.length;
  const ph = new BikePhysics({ riderKg, bikeKg, cda, crr });
  ph.v = Math.max(0, S0.speed[0] || 0);
  const S = { t: [], dist: [], pos: [], speed: [], grade: [], alt: [], lat: [], lon: [] };
  for (const k of KEEP) if (Array.isArray(S0[k])) S[k] = [];
  let s = Math.max(0, S0.dist[0] || 0);
  let ascent = 0;
  const loc = {};
  const rec = (k) => {
    const l = path.locate(s, loc);
    const p = path.route.sample(l.d, {});
    const [lat, lon] = path.route.latLon(p.x, p.z);
    S.t.push(S0.t[k]);
    S.dist.push(Math.round(s * 10) / 10);
    S.pos.push(Math.round(l.d * 10) / 10);
    S.speed.push(Math.round(ph.v * 100) / 100);
    S.grade.push(Math.round(path.gradeAt(s) * 10) / 10);
    S.alt.push(Math.round(path.elevationAt(s) * 10) / 10);
    S.lat.push(Math.round(lat * 1e6) / 1e6);
    S.lon.push(Math.round(lon * 1e6) / 1e6);
    for (const key of KEEP) if (S[key]) S[key].push(S0[key][k] ?? null);
  };
  rec(0);
  let ended = false;
  for (let k = 1; k < n && !ended; k++) {
    const dt = Math.max(0, S0.t[k] - S0.t[k - 1]);
    const steps = Math.max(1, Math.round(dt / 0.05));
    const h = dt / steps;
    const p = S0.power[k] || 0;
    // (a session: the stretches changed with the time)
    if (path.legs) while (path.now < path.legs.length - 1 && path.legs[path.now + 1].t < S0.t[k]) path.enter(path.now + 1, s, path.legs[path.now + 1].t);
    for (let j = 0; j < steps; j++) {
      const altBefore = path.elevationAt(s);
      const prev = s;
      s += ph.step(h, p, path.gradeAt(s), altBefore, S0.draft ? (S0.draft[k] || 0) / 100 : 0);
      if (!path.infinite && s >= path.total) {
        s = path.total;
        ended = true;
      }
      if (!path.crossesTeleport(prev, s)) {
        const a = path.elevationAt(s);
        if (a > altBefore) ascent += a - altBefore;
      }
      if (ended) break;
    }
    rec(k);
  }
  return { S, ascent, legs: path.legs ? { legs: path.legs, total: s } : null };
}

// CdA / Crr used during the ride: stored since 1.2.1; for older rides the CdA
// is found again from the recorded distance (bisection with the original weight).
export function rideAero(doc) {
  if (doc.sim && doc.sim.cda) return { cda: doc.sim.cda, crr: doc.sim.crr || 0.004, fitted: false };
  const crr = 0.004;
  if (doc.source === 'strava') return { cda: CDA_PRESETS.hoods.cda, crr, fitted: false };
  const path = makePath(doc);
  const S0 = doc.samples;
  const target = S0.dist[S0.dist.length - 1] - (S0.dist[0] || 0);
  const riderKg = doc.profile?.weightKg || 75, bikeKg = doc.profile?.bikeKg || 8.5;
  const dist = (cda) => {
    const { S } = run(doc, path, { riderKg, bikeKg, cda, crr });
    return S.dist[S.dist.length - 1] - (S.dist[0] || 0);
  };
  let lo = 0.15, hi = 0.6;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    // more drag -> less distance
    if (dist(mid) > target) lo = mid;
    else hi = mid;
  }
  return { cda: Math.round(((lo + hi) / 2) * 1000) / 1000, crr, fitted: true };
}

/**
 * @param {object} doc ride document
 * @param {{riderKg:number, bikeKg?:number, points?:Array}} opts
 * @returns {{doc:object, before:object, after:object}} corrected copy (original kept in doc.original)
 */
export function resimulateRide(doc, { riderKg, bikeKg, points = null, aero = null }) {
  const src = doc.original ? restoreOriginal(doc) : doc; // always start from what was really recorded
  bikeKg = bikeKg ?? src.profile?.bikeKg ?? 8.5;
  const out = structuredClone(src);
  const before = { weightKg: src.profile?.weightKg, bikeKg: src.profile?.bikeKg, ...brief(src.summary) };
  const imported = src.source === 'strava';
  if (imported) {
    // real outdoor ride: speeds are real, only the weight (W/kg) and the
    // relief shown change
    out.profile = { ...out.profile, weightKg: riderKg, bikeKg };
    if (points) {
      const path = makePath(src, points);
      out.route = { ...out.route, points };
      const S = out.samples;
      for (let i = 0; i < S.dist.length; i++) {
        S.alt[i] = Math.round(path.elevationAt(S.dist[i]) * 10) / 10;
        S.grade[i] = Math.round(path.gradeAt(S.dist[i]) * 10) / 10;
      }
    }
  } else {
    const ae = aero || rideAero(src);
    const path = makePath(src, points);
    const { S, ascent, legs } = run(src, path, { riderKg, bikeKg, cda: ae.cda, crr: ae.crr });
    out.samples = { ...out.samples, ...S };
    for (const k of Object.keys(out.samples)) if (Array.isArray(out.samples[k]) && out.samples[k].length > S.t.length) out.samples[k] = out.samples[k].slice(0, S.t.length);
    out.profile = { ...out.profile, weightKg: riderKg, bikeKg };
    if (legs) out.pathOpts = { ...out.pathOpts, ...legs };
    if (points) out.route = { ...out.route, points };
    out.summary = computeSummary(out.samples, out.profile.ftp || 250);
    out.summary.ascent = Math.round(ascent);
    out.sim = { ...(out.sim || {}), cda: ae.cda, crr: ae.crr };
  }
  out.original = { profile: src.profile, pathOpts: src.pathOpts, route: points ? src.route : undefined, samples: src.samples, summary: src.summary, sim: src.sim };
  out.corrected = { at: new Date().toISOString(), weightKg: riderKg, bikeKg, relief: !!points };
  if (out.strava && !out.strava.imported) out.strava = { ...out.strava, outdated: true };
  const after = { weightKg: riderKg, bikeKg, ...brief(out.summary) };
  return { doc: out, before, after };
}

// The ride as it was recorded.
export function restoreOriginal(doc) {
  if (!doc.original) return doc;
  const out = structuredClone(doc);
  const o = out.original;
  out.profile = o.profile;
  if (o.pathOpts) out.pathOpts = o.pathOpts;
  if (o.route) out.route = o.route;
  out.samples = o.samples;
  out.summary = o.summary;
  if (o.sim) out.sim = o.sim;
  else delete out.sim;
  delete out.original;
  delete out.corrected;
  if (out.strava && out.strava.outdated) delete out.strava.outdated;
  return out;
}

function brief(s) {
  return { duration: s.duration, distance: s.distance, avgSpeed: s.duration ? (s.distance / s.duration) * 3.6 : 0, maxSpeed: (s.maxSpeed || 0) * 3.6, ascent: s.ascent, avgPower: s.avgPower };
}
