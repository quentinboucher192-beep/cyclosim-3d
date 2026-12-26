// How to ride a long route outside: the watts of each stretch, the time it takes with a
// given wind, the stops, what to eat and drink. Estimates, from the physics of the
// application at a steady speed and rules of thumb of endurance.
import { BikePhysics, G } from '../sim/physics.js';

export const EFFORTS = [{ id: 'calm', label: 'Tranquille', k: 0.92 }, { id: 'even', label: 'Régulier', k: 1 }, { id: 'strong', label: 'Ambitieux', k: 1.06 }];
export const WINDS = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'];
// The share of the FTP that is held over so many hours of riding
const HELD = [[0.5, 1.02], [1, 0.97], [2, 0.88], [3, 0.82], [5, 0.74], [8, 0.67], [10, 0.64], [12, 0.61], [16, 0.57], [24, 0.5]];
export function shareFor(hours) {
  let i = 1;
  while (i < HELD.length - 1 && HELD[i][0] < hours) i++;
  const [a, x] = HELD[i - 1], [b, y] = HELD[i], t = Math.max(0, Math.min(1, (hours - a) / (b - a)));
  return x + (y - x) * t;
}
// How it feels, out of ten, for a share of the FTP
export const feelOf = (k) => (k < 0.5 ? 2 : k < 0.68 ? 3 : k < 0.76 ? 4 : k < 0.86 ? 5 : k < 0.95 ? 6 : k < 1.05 ? 7 : 8);
const LOST = 1.04; // (bends, junctions, traffic lights)
const PIECE = 250, FASTEST = 15.3, SHELTER = 0.6; // (m; 55 km/h downhill on an open road; the wind at the height of a rider is weaker than the one that is forecast)

export function piecesOf(route) {
  const n = Math.max(1, Math.round(route.length / PIECE)), len = route.length / n, out = [], a = {}, b = {};
  route.sample(0, a);
  let x = a.x, z = a.z, y = a.y;
  for (let i = 1; i <= n; i++) {
    route.sample(i * len, b);
    const dx = b.x - x, dz = b.z - z, l = Math.hypot(dx, dz) || 1;
    // (x: east, z: south; where it goes to)
    out.push({ s: (i - 1) * len, len, grade: ((b.y - y) / len) * 100, alt: (b.y + y) / 2, east: dx / l, north: -dz / l });
    ({ x, z, y } = b);
  }
  return out;
}

// The steady speed for some watts, the air coming at `head` m/s
function speedFor(phys, watts, grade, rho, head) {
  const th = Math.atan(grade / 100), still = phys.mass * G * (Math.sin(th) + phys.crr * Math.cos(th));
  const need = (v) => (still + 0.5 * rho * phys.cda * (v + head) * Math.abs(v + head)) * v - watts * phys.eff;
  let lo = 0.3, hi = FASTEST;
  if (need(hi) <= 0) return hi;
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2;
    if (need(m) > 0) hi = m;
    else lo = m;
  }
  return lo;
}

/**
 * o: { ftp, kg, bikeKg, cda, crr, effort (EFFORTS.k), wind: { from: 0-7, kmh } }
 * -> { sec, share, np, avg, kj, pieces: [{ s, len, grade, w, v, t (at its start) }] }
 */
export function paceRoute(route, o) {
  const phys = new BikePhysics({ riderKg: o.kg, bikeKg: (o.bikeKg || 8.5) + 2, cda: (o.cda || 0.32) * 1.06, crr: Math.max(o.crr || 0.004, 0.005) }); // (bottles, clothes in the wind, a real road)
  const list = o.pieces || piecesOf(route), wind = o.wind || { from: 0, kmh: 0 }, from = (wind.from * Math.PI) / 4, blow = (wind.kmh / 3.6) * SHELTER;
  let sec = route.length / 7.5, share = 0, base = 0, out = null;
  const ride = (watts) => {
    let t = 0, p4 = 0, work = 0;
    out = list.map((p) => {
      const g = p.grade, head = o.blows ? o.blows(p, t) * SHELTER : blow * (p.east * Math.sin(from) + p.north * Math.cos(from)); // (blows: the wind that is forecast there at that moment, m/s against)
      // a little more uphill and into the wind, much less downhill
      const k = (g > 0 ? Math.min(1.32, 1 + 0.05 * g) : Math.max(0.25, 1 + 0.11 * g)) + Math.max(-0.05, Math.min(0.06, head * 0.01));
      let w = watts * k;
      const rho = BikePhysics.airDensity(p.alt), slow = phys.powerFor(1.9, g, p.alt); // (7 km/h at least)
      if (g > 0) w = Math.max(w, slow);
      const v = speedFor(phys, w, g, rho, head);
      if (v >= FASTEST) w *= 0.3; // (it goes by itself)
      const at = t, dt = (p.len / v) * LOST;
      t += dt;
      p4 += dt * w ** 4;
      work += dt * w;
      return { s: p.s, len: p.len, grade: g, w, v: v / LOST, t: at };
    });
    return { t, np: (p4 / t) ** 0.25, avg: work / t, kj: work / 1000 };
  };
  let r = null;
  for (let i = 0; i < 7; i++) {
    share = Math.min(1.02, shareFor(sec / 3600) * (o.effort || 1));
    base = r ? base * ((share * o.ftp) / r.np) : share * o.ftp;
    r = ride(base);
    sec = r.t;
  }
  return { sec, share, np: r.np, avg: r.avg, kj: r.kj, pieces: out };
}

// The same ride with the wind from each side, and without: [{ from, sec }]
export function windRose(route, o, kmh) {
  const pieces = piecesOf(route);
  return WINDS.map((_, from) => ({ from, sec: paceRoute(route, { ...o, pieces, wind: { from, kmh } }).sec }));
}

// Stops cut the ride in equal times; at: seconds of riding
export const stopsFor = (sec) => (sec < 3.5 * 3600 ? 0 : Math.min(8, Math.round(sec / 3600 / 2.7) - 1 || 1));
export const timeAt = (P, s) => {
  const p = P.pieces[Math.min(P.pieces.length - 1, Math.max(0, Math.floor(s / P.pieces[0].len)))];
  return p.t + (Math.min(p.len, Math.max(0, s - p.s)) / p.v);
};
const placeAt = (P, t) => {
  const p = P.pieces.filter((q) => q.t <= t).pop();
  return Math.min(p.s + p.len, p.s + (t - p.t) * p.v);
};
const mean = (P, a, b) => {
  let w = 0, t = 0;
  for (const p of P.pieces) {
    const l = Math.min(b, p.s + p.len) - Math.max(a, p.s);
    if (l > 0) (w += (p.w * l) / p.v), (t += l / p.v);
  }
  return t ? w / t : 0;
};

/**
 * What goes on the sheet, in the order of the road.
 * o: { climbs: [{ name, start, end, avg, gain }], stops, rest (min), startSec (of the day) }
 */
export function sheetOf(P, length, { climbs = [], stops = 0, rest = 10, startSec = 0 }) {
  const rows = [], rests = [];
  for (let i = 1; i <= stops; i++) rests.push(placeAt(P, (P.sec * i) / (stops + 1)));
  const clock = (s) => startSec + timeAt(P, s) + rests.filter((r) => r < s - 1).length * rest * 60;
  rests.forEach((s, i) => rows.push({ kind: 'stop', s, at: clock(s), name: `Arrêt ${i + 1}`, min: rest }));
  const kept = climbs.slice().sort((a, b) => b.gain - a.gain).slice(0, 10);
  for (const c of kept) rows.push({ kind: 'climb', s: c.start, at: clock(c.start), name: c.name, length: c.end - c.start, avg: c.avg, w: mean(P, c.start, c.end), sec: timeAt(P, c.end) - timeAt(P, c.start) });
  // a mark in the long stretches without anything
  const step = length > 150000 ? 25000 : length > 60000 ? 10000 : 5000;
  for (let s = step; s < length - step / 2; s += step) if (!rows.some((r) => Math.abs(r.s - s) < step * 0.3 || (r.kind === 'climb' && r.s < s && s < r.s + r.length))) rows.push({ kind: 'mark', s, at: clock(s), name: `Kilomètre ${Math.round(s / 1000)}`, w: mean(P, s, Math.min(length, s + step)) });
  rows.sort((a, b) => a.s - b.s);
  return { rows, end: startSec + P.sec + stops * rest * 60 };
}

// What to take: carbohydrates (g) and water (l), over the whole time outside
export function foodFor(P, total) {
  const h = total / 3600, per = h < 1.25 ? 0 : h < 2.5 ? 45 : P.share > 0.7 ? 75 : 60;
  return { per, carbs: Math.round((per * h) / 10) * 10, water: Math.max(0.5, Math.round(h * 0.6 * 2) / 2), kcal: Math.round(P.kj) };
}

// Sunrise and sunset at a place, in seconds of the local day; null where it does not rise or set.
// (usual formula of the hour angle, good to a few minutes)
export function sunOf(lat, lon, date) {
  const rad = Math.PI / 180, noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12), n = Math.round((noon - new Date(date.getFullYear(), 0, 1, 12)) / 864e5), b = ((2 * Math.PI) / 365) * n;
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(b) - 0.032077 * Math.sin(b) - 0.014615 * Math.cos(2 * b) - 0.040849 * Math.sin(2 * b));
  const dec = 0.006918 - 0.399912 * Math.cos(b) + 0.070257 * Math.sin(b) - 0.006758 * Math.cos(2 * b) + 0.000907 * Math.sin(2 * b);
  const c = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec);
  if (Math.abs(c) > 1) return null;
  const half = Math.acos(c) / rad, mid = 720 - 4 * lon - eq - noon.getTimezoneOffset();
  return { up: (mid - 4 * half) * 60, down: (mid + 4 * half) * 60 };
}
