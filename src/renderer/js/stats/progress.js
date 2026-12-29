// Progression over all the rides saved in the app: what improves, what
// declines. Pure computations on the ride metas (no DOM).
import { RECORD_DURATIONS } from './power.js';

const DAY = 86400000;
const indexOf = (date) => Math.floor((+new Date(date) - new Date(date).getTimezoneOffset() * 60000) / DAY);
const days = new Map(); // date of a ride -> its day (asked for thousands of times by the tables below)
export function dayIndex(date) {
  if (typeof date !== 'string') return indexOf(date);
  let d = days.get(date);
  if (d === undefined) days.set(date, (d = indexOf(date)));
  return d;
}
export const dayDate = (i) => new Date(i * DAY + new Date(i * DAY).getTimezoneOffset() * 60000);

export const PROGRESS_PERIODS = [
  { id: '90', label: '3 mois', days: 90 },
  { id: '180', label: '6 mois', days: 180 },
  { id: '365', label: '12 mois', days: 365 },
  { id: 'all', label: 'Tout', days: null },
];
export const WINDOW = 42; // days compared: the last 6 weeks with the 6 before

const orders = new WeakMap(); // list of rides -> the same, oldest first
function sorted(list) {
  let out = orders.get(list);
  if (out && out.of === list.length) return out;
  out = list.filter((m) => m && m.createdAt).map((m) => [+new Date(m.createdAt), m]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  out.of = list.length;
  orders.set(list, out);
  return out;
}

// Best power (and W/kg) over `d` seconds among the rides of [from, to) days.
function bestIn(list, d, from, to) {
  let best = null;
  for (const m of list) {
    const t = dayIndex(m.createdAt);
    if (t < from || t >= to) continue;
    const w = !m.sim && m.curve && m.curve[d];
    if (!w) continue;
    if (!best || w > best.w) best = { w, wkg: m.weightKg ? w / m.weightKg : null, id: m.id, name: m.name, date: m.createdAt };
  }
  return best;
}

// The change of one value between the previous window and the last one:
// { now, before, delta, pct, dir: 1 progress, -1 regression, 0 stable,
// null not enough data }. `tol`: relative change still counted as stable.
export function change(now, before, tol = 0.01, higherIsBetter = true) {
  if (now == null || before == null || !before) return { now, before, delta: null, pct: null, dir: null };
  const delta = now - before, pct = delta / Math.abs(before);
  let dir = Math.abs(pct) < tol ? 0 : pct > 0 ? 1 : -1;
  if (!higherIsBetter) dir = -dir;
  return { now, before, delta, pct, dir };
}

// Every record duration: the best of the last WINDOW days against the best
// of the WINDOW days before.
export function powerTrends(all, today = dayIndex(new Date())) {
  const list = sorted(all);
  return RECORD_DURATIONS.map((d) => {
    const a = bestIn(list, d, today - WINDOW + 1, today + 1);
    const b = bestIn(list, d, today - 2 * WINDOW + 1, today - WINDOW + 1);
    const c = change(a && a.w, b && b.w);
    const k = change(a && a.wkg, b && b.wkg);
    return { d, recent: a, previous: b, ...c, wkg: k };
  });
}

// Training load per day: fitness (CTL, 42-day average of the daily TSS),
// fatigue (ATL, 7 days), form (TSB = fitness - fatigue of the day before).
export function loadSeries(all, today = dayIndex(new Date())) {
  const list = sorted(all);
  if (!list.length) return [];
  const tss = new Map();
  for (const m of list) {
    const t = dayIndex(m.createdAt);
    tss.set(t, (tss.get(t) || 0) + (m.tss || 0));
  }
  const first = dayIndex(list[0].createdAt);
  const out = [];
  let ctl = 0, atl = 0;
  for (let t = first; t <= today; t++) {
    const form = ctl - atl;
    const x = tss.get(t) || 0;
    ctl += (x - ctl) / 42;
    atl += (x - atl) / 7;
    out.push({ day: t, ctl, atl, tsb: form, tss: x });
  }
  return out;
}

export function formLabel(tsb) {
  if (tsb > 15) return { text: 'Très frais : idéal pour un objectif, mais la forme physique baisse si cela dure', tone: 'warn' };
  if (tsb > 5) return { text: 'Frais : prêt à performer', tone: 'ok' };
  if (tsb > -10) return { text: 'Équilibré : entraînement et récupération se compensent', tone: 'ok' };
  if (tsb > -30) return { text: 'Charge productive : la fatigue construit la forme', tone: 'ok' };
  return { text: 'Fatigue élevée : prévoir de la récupération', tone: 'err' };
}

// For one duration: each ride's best, the best of the last WINDOW days at
// each ride, and the least-squares trend of the rides' bests (W per day).
export function powerHistory(all, d, fromDay = -Infinity) {
  const list = sorted(all).filter((m) => !m.sim && m.curve && m.curve[d]);
  const rides = [], rolling = [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i], t = dayIndex(m.createdAt);
    if (t < fromDay) continue;
    rides.push({ day: t, w: m.curve[d], wkg: m.weightKg ? m.curve[d] / m.weightKg : null, name: m.name });
    let best = 0;
    for (let k = i; k >= 0; k--) {
      const tk = dayIndex(list[k].createdAt);
      if (tk <= t - WINDOW) break;
      best = Math.max(best, list[k].curve[d]);
    }
    rolling.push({ day: t, w: best });
  }
  return { rides, rolling, trend: regression(rides.map((r) => [r.day, r.w])) };
}

// Estimated FTP (95 % of the best 20 min of the last WINDOW days) at each
// ride, and in W/kg with the weight of that day.
export function ftpHistory(all, fromDay = -Infinity) {
  const list = sorted(all).filter((m) => !m.sim);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const t = dayIndex(list[i].createdAt);
    if (t < fromDay) continue;
    let best = 0;
    for (let k = i; k >= 0; k--) {
      if (dayIndex(list[k].createdAt) <= t - WINDOW) break;
      best = Math.max(best, (list[k].curve && list[k].curve[1200]) || 0);
    }
    if (!best) continue;
    const ftp = Math.round(best * 0.95);
    const kg = list[i].weightKg;
    out.push({ day: t, ftp, wkg: kg ? ftp / kg : null });
  }
  return out;
}

export function regression(pts) {
  const n = pts.length;
  if (n < 3) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const den = n * sxx - sx * sx;
  if (!(Math.abs(den) > 1e-9)) return null;
  const slope = (n * sxy - sx * sy) / den;
  const icpt = (sy - slope * sx) / n;
  return { slope, at: (x) => icpt + slope * x, x0: pts[0][0], x1: pts[n - 1][0] };
}

// Volume: hours a week over the last 4 weeks against the 4 weeks before.
export function volumeTrend(all, today = dayIndex(new Date())) {
  let a = 0, b = 0, na = 0, nb = 0;
  for (const m of all) {
    const t = dayIndex(m.createdAt);
    if (t > today - 28 && t <= today) {
      a += m.duration || 0;
      na++;
    } else if (t > today - 56 && t <= today - 28) {
      b += m.duration || 0;
      nb++;
    }
  }
  return { ...change(nb || na ? a / 4 / 3600 : null, nb ? b / 4 / 3600 : null, 0.05), rides: na, ridesBefore: nb };
}
