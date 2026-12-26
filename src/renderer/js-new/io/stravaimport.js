// Strava activity (summary + streams) -> CycloSim ride document, and the GPS
// track -> route points ([lat, lon, ele]) for the library.
import { Route } from '../route/route.js';
import { computeSummary } from '../ride/session.js';

const R1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

export const stravaRideId = (activityId) => 'rs' + activityId;

// Weight at a given date from the profile's weight log (falls back to the
// current weight).
export function weightAt(profile, iso) {
  const log = (profile.weightLog || []).filter((w) => w && w.date && w.kg).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const day = String(iso || '').slice(0, 10);
  let kg = null;
  for (const w of log) if (String(w.date).slice(0, 10) <= day) kg = w.kg;
  return kg || profile.weightKg;
}

// Route points from the GPS track: one point every `step` metres at most.
export function trackPoints(latlng, altitude, step = 8) {
  const pts = [];
  let last = null;
  const toRad = Math.PI / 180;
  const dist = (a, b) => {
    const x = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad);
    const y = (b[0] - a[0]) * toRad;
    return Math.sqrt(x * x + y * y) * 6371000;
  };
  for (let i = 0; i < latlng.length; i++) {
    const ll = latlng[i];
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) continue;
    const ele = altitude && Number.isFinite(altitude[i]) ? Math.round(altitude[i] * 10) / 10 : null;
    if (!last || dist(last, ll) >= step || i === latlng.length - 1) {
      if (last && dist(last, ll) < 0.5) continue;
      pts.push([Math.round(ll[0] * 1e6) / 1e6, Math.round(ll[1] * 1e6) / 1e6, ele]);
      last = ll;
    }
  }
  return pts;
}

// Indoor ride without GPS: a straight road with the recorded altitude (or
// flat), only used to replay the ride.
function syntheticPoints(distance, altitude, total) {
  const pts = [];
  const n = Math.max(2, Math.ceil(total / 20) + 1);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const d = (total * k) / (n - 1);
    while (j < distance.length - 1 && distance[j + 1] < d) j++;
    const ele = altitude && altitude.length ? altitude[Math.min(j, altitude.length - 1)] : 100;
    pts.push([45 + d / 111320, 5 + Math.sin(d / 900) * 0.0015, Math.round((ele ?? 100) * 10) / 10]);
  }
  return pts;
}

/**
 * @param {object} act   summary from api.strava.activities()
 * @param {object} st    streams {time, distance, latlng, altitude, velocity_smooth, heartrate, cadence, watts, grade_smooth}
 * @param {object} profile current rider profile (weight, ftp...)
 * @returns {{doc:object, routePoints:Array|null}}
 */
export function stravaToRide(act, st, profile) {
  const time = st.time || [];
  const watts = st.watts || [];
  if (time.length < 30 || !watts.length) throw new Error('pas de données de puissance seconde par seconde');
  const n0 = time.length;
  const get = (arr, i) => (arr && arr[i] != null && Number.isFinite(+arr[i]) ? +arr[i] : null);
  // raw distance (m): stream, or integrated speed
  let rawDist = st.distance && st.distance.length === n0 ? st.distance.map(Number) : null;
  if (!rawDist) {
    rawDist = [0];
    for (let i = 1; i < n0; i++) rawDist.push(rawDist[i - 1] + (get(st.velocity_smooth, i) || 0) * Math.max(0, time[i] - time[i - 1]));
  }

  // 1 Hz samples on a "moving" clock: gaps up to 10 s are interpolated,
  // longer gaps (stops, auto-pause) are skipped like a paused ride.
  const S = { t: [], dist: [], speed: [], power: [], cad: [], hr: [], grade: [], alt: [], lat: [], lon: [], target: [] };
  let clock = 0;
  const push = (i, j, f) => {
    const L = (arr) => {
      const a = get(arr, i), b = get(arr, j);
      if (a == null) return b;
      if (b == null) return a;
      return a + (b - a) * f;
    };
    S.t.push(clock);
    S.dist.push(L(rawDist) ?? 0);
    S.speed.push(L(st.velocity_smooth));
    const p = L(watts);
    S.power.push(p == null ? 0 : Math.max(0, Math.round(p)));
    const c = L(st.cadence), h = L(st.heartrate);
    S.cad.push(c == null ? null : Math.round(c));
    S.hr.push(h == null ? null : Math.round(h));
    S.grade.push(R1(L(st.grade_smooth)));
    S.alt.push(R1(L(st.altitude)));
    const ll = st.latlng && st.latlng[f < 0.5 ? i : j];
    S.lat.push(ll ? ll[0] : null);
    S.lon.push(ll ? ll[1] : null);
    S.target.push(null);
  };
  push(0, 0, 0);
  for (let i = 1; i < n0; i++) {
    const gap = time[i] - time[i - 1];
    if (!(gap > 0)) continue;
    if (gap > 10) {
      clock += 1;
      push(i, i, 0);
      continue;
    }
    for (let k = 1; k < gap; k++) {
      clock += 1;
      push(i - 1, i, k / gap);
    }
    clock += 1;
    push(i, i, 0);
  }
  const n = S.t.length;

  // speed from the distance when Strava has no speed stream
  for (let i = 0; i < n; i++) {
    if (S.speed[i] == null) S.speed[i] = i ? Math.max(0, S.dist[i] - S.dist[i - 1]) : 0;
    S.speed[i] = Math.round(S.speed[i] * 100) / 100;
  }
  // altitude: fill holes
  let lastAlt = S.alt.find((a) => a != null) ?? 100;
  for (let i = 0; i < n; i++) {
    if (S.alt[i] == null) S.alt[i] = lastAlt;
    else lastAlt = S.alt[i];
  }

  // route: the GPS track, or a straight road for indoor rides without GPS
  const hasGps = (st.latlng || []).some((ll) => ll && Number.isFinite(ll[0]));
  const routePoints = hasGps ? trackPoints(st.latlng, st.altitude) : null;
  const points = routePoints && routePoints.length >= 2 ? routePoints : syntheticPoints(rawDist, st.altitude, Math.max(50, rawDist[n0 - 1] || 0));
  const route = new Route({ id: 'tmp', name: act.name, points });
  // positions along the route: Strava distance scaled to the route length
  const total = S.dist[n - 1] || 1;
  const k = route.length / total;
  for (let i = 0; i < n; i++) S.dist[i] = Math.round(S.dist[i] * k * 10) / 10;
  // grade: Strava's, else from the route
  for (let i = 0; i < n; i++) if (S.grade[i] == null) S.grade[i] = R1(route.gradeAt(S.dist[i]));

  const prof = { ...profile, weightKg: weightAt(profile, act.start) };
  const summary = computeSummary(S, prof.ftp);
  if (act.elevation) summary.ascent = Math.round(act.elevation);
  const doc = {
    id: stravaRideId(act.id),
    name: act.name,
    createdAt: act.start,
    startedAt: act.start,
    routeId: null,
    routeName: act.name,
    route: { name: act.name, points, synthetic: !hasGps || undefined },
    pathOpts: { start: 0, end: null, mode: 'once', laps: 1 },
    profile: prof,
    workout: null,
    samples: S,
    summary,
    strava: { activityId: String(act.id), url: 'https://www.strava.com/activities/' + act.id, imported: true },
    source: 'strava',
    import: { from: 'strava', sportType: act.sportType, trainer: !!act.trainer, powerMeter: !!act.powerMeter, gps: hasGps, importedAt: new Date().toISOString() },
  };
  return { doc, routePoints: hasGps ? routePoints : null };
}
