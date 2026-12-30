// What a rider could give over each duration, from their profile (FTP, weight) and their own best
// efforts: « Votre profil de puissance » of the statistics. Pure computations (no DOM).
//
// The curve has the shape of the omni-domain power-duration model (Puchowicz, Baker and Clarke, 2020):
// a reserve W' above the critical power CP, its spending held by the sprint power, and a slow
// decline with the logarithm of time beyond 30 minutes.
// The FTP and the long efforts give CP; the reserve and the sprint are those of a balanced rider
// of this weight, raised when the rider's own efforts have shown more.
import { durLabel, powerCurve } from './power.js';

export const SPOKES = [1, 5, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200];

const RESERVE = 300, RESERVE_MAX = 500; // J per kg
const SPRINT = 15, SPRINT_MAX = 26; // W per kg
const LONG = 1800, FADE = 0.08; // share of CP lost each time the duration is multiplied by e
const STEADY = [600, 900, 1200, 1800, 2700, 3600, 5400, 7200], HARD = [30, 60, 90, 120, 180, 240, 300], SHORT = [1, 5, 10, 15];

const above = (d, m) => (m.reserve / d) * (1 - Math.exp((-d * (m.sprint - m.cp)) / m.reserve));
const fade = (d) => (d > LONG ? 1 - FADE * Math.log(d / LONG) : 1);

/** Watts over d seconds for { cp, reserve, sprint } */
export const wattsFor = (d, m) => above(d, m) + m.cp * fade(d);

// the smallest value of [lo, hi] that reaches w over d seconds (more of it always gives more watts)
function least(lo, hi, d, w, make) {
  if (wattsFor(d, make(lo)) >= w) return lo;
  if (wattsFor(d, make(hi)) <= w) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (wattsFor(d, make(mid)) < w) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** best: { d: { w } } (recordsOf), profile: { ftp, weightKg } → { cp, reserve, sprint, from }
 *  from: the duration of the effort that set the level, or null when it is the FTP of the profile */
export function modelOf(best, profile) {
  const kg = profile.weightKg, w = (d) => (best[d] ? best[d].w : 0);
  // (the FTP is 95 % of 20 minutes)
  const m = { cp: Math.max(40, profile.ftp / 0.95 - (RESERVE * kg) / 1200), reserve: RESERVE * kg, sprint: 0 };
  let from = null;
  for (const d of STEADY) {
    const cp = (w(d) - m.reserve / d) / fade(d);
    if (cp > m.cp) [m.cp, from] = [cp, d];
  }
  m.sprint = Math.max(SPRINT * kg, m.cp * 2);
  for (const d of HARD) m.reserve = least(m.reserve, RESERVE_MAX * kg, d, w(d), (reserve) => ({ ...m, reserve }));
  for (const d of SHORT) m.sprint = least(m.sprint, Math.max(m.sprint, SPRINT_MAX * kg), d, w(d), (sprint) => ({ ...m, sprint }));
  return { ...m, from };
}

/** One line per spoke: { d, w, id, could, share, more }: what was done (w null: no ride as long),
 *  what could be, done / could, and the watts to gain */
export function potential(shown, model) {
  return SPOKES.map((d) => {
    const r = shown[d], could = Math.round(wattsFor(d, model)), w = r ? r.w : null;
    return { d, w, id: r ? r.id : null, date: r ? r.date : null, could, share: w == null ? null : w / could, more: w == null ? null : Math.max(0, could - w) };
  });
}

/** Was the best effort of d seconds of a ride a full one? The heart tells it from 2 minutes on: it comes
 *  close to its maximum. true, false, or null when nothing can say (shorter effort, no heart rate) */
export function fullEffort(samples, d, maxHr) {
  const hr = samples.hr || [], from = powerCurve(samples.power || [], [d]).at[d];
  if (d < 120 || from === undefined || !maxHr) return null;
  // (the first minute, the heart is still climbing)
  const beats = hr.slice(from + (d >= 300 ? 60 : 30), from + d + 10).filter((x) => x > 40);
  if (beats.length < d * 0.5) return null;
  const mean = beats.reduce((a, b) => a + b, 0) / beats.length, top = beats.reduce((a, b) => Math.max(a, b), 0);
  return d <= 1800 ? top >= 0.93 * maxHr : mean >= (d <= 3600 ? 0.84 : 0.78) * maxHr;
}

const NEAR = 0.95, SOME = 0.88;
export const LEVELS = {
  best: { label: 'Point fort', cls: 'ok' },
  high: { label: 'À votre niveau', cls: 'ok' },
  some: { label: 'Un peu de marge', cls: 'dim' },
  low: { label: 'À travailler', cls: '' },
  easy: { label: 'À refaire à fond', cls: 'dim' }, // (below the level, with a heart that says it was not a full effort)
};
export const levelOf = (row) => (row.share == null ? null : row.share >= NEAR ? 'high' : row.full === false ? 'easy' : row.share >= SOME ? 'some' : 'low');

/** The duration where the rider is the best: the one closest to what is possible */
export const strongest = (rows) => rows.reduce((a, r) => (r.share != null && (!a || r.share > a.share) ? r : a), null);

/** The durations with the most to gain, the largest first (3 at most) */
export const toImprove = (rows) => rows.filter((r) => r.share != null && r.share < NEAR).sort((a, b) => a.share - b.share).slice(0, 3);

// what makes each duration grow
const HOW = [
  [15, 'Sprint', 'des sprints de 6 à 15 s à fond, avec 3 à 5 min de repos complet entre deux'],
  [120, 'Effort court et violent', '5 à 8 fois 45 s à 1 min 30 à fond, avec 4 à 5 min de repos entre deux'],
  [300, 'Puissance aérobie (PMA)', '4 à 6 fois 3 à 5 min très dures, avec autant de repos'],
  [1800, 'Seuil', '2 à 4 fois 10 à 20 min autour de votre FTP'],
  [Infinity, 'Endurance', 'des sorties plus longues, avec les efforts soutenus placés vers la fin'],
];
export const howTo = (d) => {
  const [, name, text] = HOW.find((h) => d <= h[0]);
  return { name, text };
};

/** « 1 min, 2 min et 15 s » */
export function spoken(rows) {
  const l = rows.map((r) => durLabel(r.d));
  return l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`;
}
