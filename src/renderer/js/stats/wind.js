// The weather along a route, at the hour one goes by: the wind against the rider, on the
// side or behind, the rain, the cold, the night, and a mark out of 100 for each departure.
import { paceRoute, piecesOf, stopsFor, sunOf } from './pacing.js';

export const REST = 10; // min for a stop
const KEYS = ['temp', 'feels', 'prob', 'rain', 'wind', 'gust', 'cloud', 'code', 'dew', 'low', 'mid', 'high'];
const rad = Math.PI / 180;

// The places where the forecast is asked for: about one each 12 km (rounded, about a kilometre)
export function placesOf(route) {
  const n = Math.max(2, Math.min(24, Math.ceil(route.length / 12000) + 1)), out = [], a = {};
  for (let i = 0; i < n; i++) {
    const s = (route.length * i) / (n - 1);
    route.sample(s, a);
    const [lat, lon] = route.latLon(a.x, a.z);
    out.push({ s, lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 });
  }
  return out;
}

// got: { hours: [s], points: [{ temp: [], ... }] } in the order of `places`
export class Sky {
  constructor(places, got) {
    this.places = places;
    this.hours = got.hours;
    this.points = got.points;
    // (the last hours of the last days are not always there)
    let n = got.hours.length;
    while (n > 1 && got.points.some((p) => p.wind[n - 1] == null || p.temp[n - 1] == null)) n--;
    this.from = got.hours[0];
    this.to = got.hours[n - 1];
  }

  // What the sky does at s metres of the route, at the time `at` (s)
  at(s, at) {
    const P = this.places, H = this.hours;
    let k = 0;
    while (k < P.length - 2 && P[k + 1].s < s) k++;
    const f = Math.max(0, Math.min(1, (s - P[k].s) / Math.max(1, P[k + 1].s - P[k].s))), h = Math.max(0, Math.min(H.length - 1.001, (at - H[0]) / 3600)), i = Math.floor(h), g = h - i;
    const o = {}, near = f < 0.5 ? this.points[k] : this.points[k + 1];
    const mix = (key, to = (x) => x) => {
      let v = 0, w = 0;
      for (const [p, a] of [[this.points[k], 1 - f], [this.points[k + 1], f]]) for (const [j, b] of [[i, 1 - g], [i + 1, g]]) if (p[key] && p[key][j] != null) (v += to(p[key][j]) * a * b), (w += a * b);
      return w > 0 ? v / w : null;
    };
    for (const key of KEYS) o[key] = key === 'code' ? near.code[g < 0.5 ? i : i + 1] : mix(key);
    // (what falls in an hour is written at its end)
    const wet = (p) => p.rain[Math.min(H.length - 1, i + 1)] || 0;
    o.rain = wet(this.points[k]) * (1 - f) + wet(this.points[k + 1]) * f;
    // what one sees (a thick mist counts more than its share in the mean of two places)
    const far = mix('vis', (x) => Math.log(Math.max(30, x)));
    o.vis = far == null ? (o.code === 45 || o.code === 48 ? 200 : null) : Math.exp(far);
    // the foot of the low clouds (m above the sea): not in the forecast, worked out from how
    // close the air is to its dew point (125 m for each degree)
    const G = [this.points[k].ground, this.points[k + 1].ground], ground = G[0] == null || G[1] == null ? null : G[0] * (1 - f) + G[1] * f;
    o.base = o.low == null || o.low < 25 || o.dew == null || o.temp == null || ground == null ? null : ground + Math.max(30, Math.min(2800, 125 * (o.temp - o.dew)));
    // the wind is an arrow: its two sides are mixed, not its angle
    let e = 0, n = 0;
    for (const [p, a] of [[this.points[k], 1 - f], [this.points[k + 1], f]]) for (const [j, b] of [[i, 1 - g], [i + 1, g]]) {
      const w = p.wind[j] || 0, d = (p.dir[j] || 0) * rad;
      e -= w * Math.sin(d) * a * b;
      n -= w * Math.cos(d) * a * b;
    }
    o.east = e; // (km/h, where it goes to)
    o.north = n;
    o.wind = Math.hypot(e, n);
    return o;
  }
}

// The wind for someone who goes that way: against (km/h, under 0: it pushes), across
// (over 0: it comes from the left), and its name
export function toRider(o, east, north) {
  const along = o.east * east + o.north * north, across = o.east * north - o.north * east;
  const name = o.wind < 6 ? 'calm' : -along > o.wind * 0.5 ? 'face' : along > o.wind * 0.5 ? 'back' : across > 0 ? 'left' : 'right';
  return { against: -along, across, name };
}

// The share of the usual effort with which the route lasts `sec` without wind
export function effortFor(route, o, sec, pieces = piecesOf(route)) {
  let lo = 0.4, hi = 1.3;
  for (let i = 0; i < 9; i++) {
    const m = (lo + hi) / 2;
    if (paceRoute(route, { ...o, pieces, effort: m }).sec > sec) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

const clamp = (v) => Math.max(0, Math.min(100, v));
const suns = new Map();
export function isDark(lat, lon, at) {
  const d = new Date(at * 1000), key = `${d.toDateString()} ${lat.toFixed(0)} ${lon.toFixed(0)}`;
  if (!suns.has(key)) suns.set(key, sunOf(lat, lon, d));
  const sun = suns.get(key), sec = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
  return !!sun && (sec < sun.up - 1200 || sec > sun.down + 1200);
}
// What one sees at `alt` metres (m, null: not told), and whether the road is in the clouds there
export function sight(o, alt) {
  const inside = o.base != null && o.low >= 50 && alt != null && alt > o.base;
  return { far: inside ? Math.min(150, o.vis ?? 150) : o.vis, inside };
}
export const seenName = (m) => (m == null ? 'non annoncée' : m < 200 ? 'brouillard épais' : m < 1000 ? 'brouillard' : m < 4000 ? 'brume' : m < 10000 ? 'correcte' : 'bonne');
// What each thing costs, out of 100, at one place
function costs(o, w, dark, see) {
  const wind = 2.6 * Math.max(0, w.against - 2) + 0.6 * Math.abs(w.across) - 0.5 * Math.max(0, -w.against) + 0.7 * Math.max(0, (o.gust || 0) - 40);
  const rain = Math.min(60, o.rain * 22 + Math.max(0, (o.prob || 0) - 30) * 0.25);
  const cold = o.feels == null ? 0 : Math.max(0, 6 - o.feels) * 2 + Math.max(0, o.feels - 30) * 3, ice = o.temp != null && o.temp <= 1 ? (o.rain > 0.05 ? 35 : 10) : 0;
  const fog = see.far == null ? 0 : 35 * Math.max(0, Math.min(1, Math.log(4000 / see.far) / Math.log(4000 / 150)));
  return { wind, rain, cold: cold + ice, ice, dark: dark ? 15 : 0, fog };
}

/**
 * The ride that leaves at `start` (s). o: what paceRoute wants; o.sec: the time on the bike that
 * is wanted, whatever the wind (the climbs and the wind only share it out).
 * -> { rows: [{ s, len, east, north, at, o, w, mark, dark }], sec, total, mark, wind, ... }
 */
export function rideIn(route, sky, start, o, pieces = piecesOf(route)) {
  // (the wind changes the hour, which changes the wind: twice is enough)
  const calm = paceRoute(route, { ...o, pieces }), stops = o.stops ?? stopsFor(calm.sec);
  const clock = (t, sec) => start + t + Math.min(stops, Math.floor((t / sec) * (stops + 1))) * REST * 60;
  const blows = (p, t) => toRider(sky.at(p.s + p.len / 2, clock(t, calm.sec)), p.east, p.north).against / 3.6;
  const pace = paceRoute(route, { ...o, pieces, blows }), k = o.sec ? o.sec / pace.sec : 1;
  for (const q of pace.pieces) (q.t *= k), (q.v /= k);
  pace.sec *= k;
  const rows = pace.pieces.map((q, i) => {
    const p = pieces[i], at = clock(q.t, pace.sec), here = sky.at(p.s + p.len / 2, at), see = sight(here, p.alt), w = toRider(here, p.east, p.north), pl = sky.places[Math.min(sky.places.length - 1, Math.round((p.s / route.length) * (sky.places.length - 1)))];
    const dark = isDark(pl.lat, pl.lon, at), c = costs(here, w, dark, see);
    return { s: p.s, see, len: p.len, sec: q.len / q.v, v: q.v, alt: p.alt, east: p.east, north: p.north, at, o: here, w, dark, c, mark: clamp(100 - c.wind - c.rain - c.cold - c.dark - c.fog) };
  });
  return { ...sumOf(rows), rows, sec: pace.sec, calm: calm.sec * k, stops, start, end: clock(pace.sec - 1, pace.sec) + 1, past: start < sky.from - 3600, unknown: clock(pace.sec, pace.sec) > sky.to };
}

function sumOf(rows) {
  let T = 0;
  const m = { wind: 0, rain: 0, cold: 0, dark: 0, fog: 0 }, part = { face: 0, back: 0, left: 0, right: 0, calm: 0 }, out = { gust: 0, prob: 0, mm: 0, wet: 0, low: Infinity, high: -Infinity, feels: Infinity, blow: 0, feel: 0, temp: 0, gusts: 0, cloud: 0, push: 0, far: Infinity, farAt: 0, foggy: 0, hidden: 0, base: Infinity, ice: 0, probAt: 0, gustAt: 0 };
  for (const r of rows) {
    T += r.sec;
    for (const k in m) m[k] += r.c[k] * r.sec;
    part[r.w.name] += r.sec;
    out.blow += r.o.wind * r.sec;
    out.push -= r.w.against * r.sec; // (km/h in the back, all along)
    out.temp += (r.o.temp || 0) * r.sec;
    out.feel += (r.o.feels || 0) * r.sec;
    out.gusts += (r.o.gust || 0) * r.sec;
    out.cloud += (r.o.cloud || 0) * r.sec;
    out.mm += (r.o.rain * r.sec) / 3600;
    if (r.o.rain > 0.1) out.wet += r.sec;
    if (r.c.ice) out.ice += r.sec;
    if (r.see.far != null && r.see.far < out.far) (out.far = r.see.far), (out.farAt = r.s);
    if (r.see.far != null && r.see.far < 1000) out.foggy += r.sec;
    if (r.see.inside) out.hidden += r.sec;
    if (r.o.base != null) out.base = Math.min(out.base, r.o.base);
    if ((r.o.gust || 0) > out.gust) (out.gust = r.o.gust), (out.gustAt = r.s);
    if ((r.o.prob || 0) > out.prob) (out.prob = r.o.prob), (out.probAt = r.s);
    out.low = Math.min(out.low, r.o.temp ?? Infinity);
    out.high = Math.max(out.high, r.o.temp ?? -Infinity);
    out.feels = Math.min(out.feels, r.o.feels ?? Infinity);
  }
  for (const k in m) m[k] /= T;
  for (const k in part) part[k] /= T;
  for (const k of ['blow', 'temp', 'feel', 'gusts', 'cloud', 'push']) out[k] /= T;
  out.night = m.dark / 15;
  return { ...out, part, cost: m, windMark: Math.round(clamp(100 - m.wind)), mark: Math.round(clamp(100 - m.wind - m.rain - m.cold - m.dark - m.fog)) };
}

// The marks of all the departures, hour by hour: quick, with the times of a ride without
// wind. -> [{ at, mark, windMark, dark }], null in place of what is not known.
export function departures(route, sky, o, pieces = piecesOf(route)) {
  const pace = paceRoute(route, { ...o, pieces }), k = o.sec ? o.sec / pace.sec : 1;
  for (const q of pace.pieces) (q.t *= k), (q.v /= k);
  pace.sec *= k;
  const stops = o.stops ?? stopsFor(pace.sec), step = Math.max(1, Math.round(pieces.length / 60)), few = [];
  for (let i = step >> 1; i < pieces.length; i += step) few.push(i);
  const total = pace.sec + stops * REST * 60, out = [];
  for (let at = sky.from; at <= sky.to; at += 3600) {
    if (at + total > sky.to + 3600) {
      out.push(null);
      continue;
    }
    const rows = few.map((i) => {
      const p = pieces[i], q = pace.pieces[i], t = at + q.t * (total / pace.sec), here = sky.at(p.s, t), w = toRider(here, p.east, p.north), pl = sky.places[Math.round((p.s / route.length) * (sky.places.length - 1))], dark = isDark(pl.lat, pl.lon, t);
      const see = sight(here, p.alt);
      return { s: p.s, sec: q.len / q.v, o: here, w, dark, see, c: costs(here, w, dark, see) };
    });
    const sum = sumOf(rows);
    // (round a loop the wind cannot always push: it is better kept for the way back)
    const half = (list) => sumOf(list).push, home = route.closed ? half(rows.slice(rows.length >> 1)) - half(rows.slice(0, rows.length >> 1)) : 0;
    out.push({ at, mark: sum.mark, windMark: sum.windMark, night: sum.night, sec: total, push: sum.push, back: sum.part.back, face: sum.part.face, rank: rankOf(sum, home) });
  }
  return out;
}

// Which departure is the better one: the wind in the back before all the rest. What is
// dangerous (a storm, ice) or really wet can still put one aside; the cold and the night weigh little.
export function rankOf(r, home = 0) {
  const storm = 3 * Math.max(0, r.gusts - 45) + 2 * Math.max(0, r.gust - 70);
  return 3 * Math.min(25, r.push) + 40 * (r.part.back - r.part.face) + 0.8 * Math.max(-20, Math.min(20, home)) - 0.8 * r.cost.rain - 1.5 * r.cost.fog - 0.5 * r.cost.cold - 1.2 * r.cost.dark - storm;
}
// Several departures, the best first: never two that are nearly the same. `ok`: those one would accept
export function proposals(marks, ok, n = 6, apart = 3 * 3600, perDay = 2) {
  const out = [], days = new Map(), day = (at) => new Date(at * 1000).toDateString();
  for (const m of marks.filter((q) => q && ok(q)).sort((a, b) => b.rank - a.rank)) {
    if (out.length >= n) break;
    if (out.some((q) => Math.abs(q.at - m.at) < apart) || (days.get(day(m.at)) || 0) >= perDay) continue;
    days.set(day(m.at), (days.get(day(m.at)) || 0) + 1);
    out.push(m);
  }
  return out;
}
// The mark all along the ride, moment by moment: [{ t (s since the departure), mark, wind, row }].
// (every bend of the road turns the wind: the mean of a few minutes around)
export function along(ride, n = 120) {
  const T = ride.end - ride.start, rows = ride.rows, mid = rows.map((r) => r.at - ride.start + r.sec / 2), half = Math.max(240, T * 0.022), out = [];
  for (let i = 0, a = 0; i <= n; i++) {
    const t = (T * i) / n;
    while (a < rows.length - 1 && mid[a] < t - half) a++;
    let w = 0, m = 0, g = 0, east = 0, north = 0, near = a;
    for (let k = a; k < rows.length && (mid[k] <= t + half || !w); k++) {
      const r = rows[k];
      w += r.sec;
      m += r.mark * r.sec;
      g += clamp(100 - r.c.wind) * r.sec;
      east += (r.o.east * r.east + r.o.north * r.north) * r.sec;
      north += (r.o.east * r.north - r.o.north * r.east) * r.sec;
      if (Math.abs(mid[k] - t) < Math.abs(mid[near] - t)) near = k;
    }
    out.push({ t, mark: clamp(m / w), wind: clamp(g / w), push: east / w, across: north / w, row: near });
  }
  return out;
}

// The stretches where the wind is the same for the rider: [{ name, from, to }], the long ones
export function stretches(rows, least = 0.06) {
  const L = rows[rows.length - 1].s + rows[rows.length - 1].len, kind = (r) => (r.w.name === 'face' ? 'face' : r.w.name === 'back' ? 'back' : 'other');
  // (a bend does not count: the main one within 1.5 km)
  const half = Math.max(1, Math.round(750 / rows[0].len)), list = [];
  rows.forEach((r, i) => {
    const n = { face: 0, back: 0, other: 0 };
    for (let j = Math.max(0, i - half); j <= Math.min(rows.length - 1, i + half); j++) n[kind(rows[j])]++;
    const k = n.face >= n.back && n.face >= n.other ? 'face' : n.back >= n.other ? 'back' : 'other', q = list[list.length - 1];
    if (q && q.name === k) q.to = r.s + r.len;
    else list.push({ name: k, from: r.s, to: r.s + r.len });
  });
  return list.filter((q) => q.to - q.from > least * L);
}

export const markName = (m) => (m >= 85 ? 'Excellentes conditions' : m >= 70 ? 'Bonnes conditions' : m >= 55 ? 'Conditions correctes' : m >= 40 ? 'Conditions difficiles' : 'Mauvaises conditions');
export const level = (m) => (m >= 85 ? 5 : m >= 70 ? 4 : m >= 55 ? 3 : m >= 40 ? 2 : 1);
export const WIND_NAMES = { face: 'de face', back: 'dans le dos', left: 'de gauche', right: 'de droite', calm: 'presque nul' };
const FROM = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
export const comesFrom = (o) => ((w) => (/^[eo]/.test(w) ? `d’${w}` : `du ${w}`))(FROM[Math.round(((((Math.atan2(-o.east, -o.north) / rad) % 360) + 360) % 360) / 45) % 8]);
// the drawing of the sky for the codes of the WMO
export const skyKind = (code, cloud) => (code == null ? (cloud > 70 ? 'cloud' : cloud > 30 ? 'cloudsun' : 'sun') : code >= 95 ? 'storm' : code >= 85 || (code >= 71 && code <= 77) ? 'snow' : code >= 51 ? 'rain' : code >= 45 ? 'fog' : code === 3 ? 'cloud' : code === 2 ? 'cloudsun' : code === 1 ? 'cloudsun' : 'sun');
export const SKY_NAMES = { sun: 'Ciel clair', cloudsun: 'Éclaircies', cloud: 'Couvert', fog: 'Brouillard', rain: 'Pluie', snow: 'Neige', storm: 'Orage' };
export function clothes(r) {
  const f = r.feels, out = f <= 2 ? ['veste d’hiver', 'gants chauds', 'bonnet sous le casque', 'couvre-chaussures'] : f <= 8 ? ['veste', 'cuissard long', 'gants longs', 'couvre-chaussures'] : f <= 13 ? ['manches longues', 'jambières', 'gants'] : f <= 18 ? ['manchettes', 'gilet pour les descentes'] : ['tenue d’été', 'crème solaire'];
  if (r.wet > 600 || r.prob >= 45) out.push('imperméable');
  if (r.night > 0.02 || r.foggy > 300) out.push('éclairage avant et arrière');
  if (r.foggy > 300) out.push('gilet réfléchissant');
  return out;
}
