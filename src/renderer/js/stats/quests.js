// Three challenges a week, made for the rider: what they ask comes from the last six weeks,
// and when a training plan is followed they never ask for more than the plan does.
// Kept in the settings (S.quests): the week, its three challenges, and those won before.
import { weekStart } from './records.js';
import { counts } from './palmares.js';
import { adapt } from '../workout/planadapt.js';
import { addDays, dayKey, doneOf, rideDay, startOf } from '../workout/ftpplan.js';

const DAY = 86400000, WEEKS = 6;
export const mondayKey = (d) => dayKey(weekStart(d));
const back = (key, n) => addDays(key, -7 * n);
const nice = (v, step) => Math.max(step, Math.round(v / step) * step);
const s = (n) => (n > 1 ? 's' : '');
const most = (list, f) => list.reduce((a, m) => Math.max(a, f(m) || 0), 0), sum = (list, f) => list.reduce((a, m) => a + (f(m) || 0), 0);
const days = (list) => new Set(list.map((m) => new Date(m.createdAt).toDateString())).size;
const curve = (d) => (m) => m.curve && m.curve[d];

// kind: [icon, name, what is asked for (goal), unit, how far the week is (its rides, those before, the plan)]
export const KINDS = {
  plan: ['target', 'Fidèle au plan', (g) => `Faire ${g} séance${s(g)} de votre plan`, '', (w, b, x) => x.plan],
  km: ['map', 'Avaler la route', (g) => `Rouler ${g} km cette semaine`, 'km', (w) => sum(w, (m) => m.distance) / 1000],
  up: ['mountain', 'Prendre de la hauteur', (g) => `Grimper ${g} m cette semaine`, 'm', (w) => sum(w, (m) => m.ascent)],
  days: ['bike', 'Régulier', (g) => `Rouler ${g} jour${s(g)} différents`.replace('1 jour différents', '1 jour'), '', (w) => days(w)],
  long: ['clock', 'Le temps long', (g) => `Une sortie de ${g} minutes ou plus`, 'min', (w) => most(w, (m) => m.duration) / 60],
  steady: ['gauge', 'Vingt minutes au train', (g) => `Tenir ${g} W pendant 20 minutes`, 'W', (w) => most(w, curve(1200))],
  five: ['bolt', 'Cinq minutes de caractère', (g) => `Tenir ${g} W pendant 5 minutes`, 'W', (w) => most(w, curve(300))],
  sprint: ['trend', 'Un bon coup de reins', (g) => `Dépasser ${g} W pendant 5 secondes`, 'W', (w) => most(w, curve(5))],
  review: ['check', 'Travail soigné', (g) => `Une séance notée ${g}/100 ou mieux`, '/100', (w) => most(w, (m) => m.review && m.review.score)],
  fresh: ['star', 'Terre inconnue', () => 'Rouler sur un parcours jamais fait', '', (w, b) => new Set(w.filter((m) => m.routeName && !b.some((o) => o.routeName === m.routeName)).map((m) => m.routeName)).size],
  chase: ['target', 'Insaisissable', (g) => `Tenir ${g} minutes en échappée`, 'min', (w) => most(w, (m) => m.chase && m.chase.sec) / 60],
  race: ['medal', 'Sur la boîte', () => 'Finir dans les trois premiers d’une course virtuelle', '', (w) => w.filter((m) => m.race && m.race.many > 3 && m.race.place <= 3).length],
  col: ['flag', 'Géant de la route', () => 'Gravir un grand col du carnet', '', (w) => sum(w, (m) => (m.cols || []).length)],
};
const SETS = { free: [['km', 'up', 'days', 'long'], ['steady', 'five', 'sprint', 'review'], ['fresh', 'chase', 'race', 'col']], plan: [['plan'], ['review'], ['fresh', 'chase']], rest: [['days'], ['review'], ['fresh']] };

const weekIn = (list, key) => list.filter((m) => mondayKey(m.createdAt) === key);

// The sessions of the plan in a week: { many, done }, or null without a plan that runs then
export function planWeek(plan, metas, ftp, key, today) {
  if (!plan || !plan.event || key < startOf(plan) || key > rideDay(plan)) return null;
  const own = metas.filter((m) => !m.sent), done = doneOf(plan, own, ftp), week = adapt(plan, own, done, ftp, today).sessions.filter((q) => !q.gone && q.date >= key && q.date < addDays(key, 7));
  return { many: week.length, done: week.filter((q) => done[q.id]).length, last: !!plan.km && addDays(key, 7) > rideDay(plan) };
}

// what the challenges of a week are; before: the rides older than it
export function choose(before, key, week, last = []) {
  const recent = before.filter((m) => mondayKey(m.createdAt) >= back(key, WEEKS)), n = new Set(recent.map((m) => mondayKey(m.createdAt))).size || 1, seed = Math.round(Date.parse(key + 'T00:00Z') / DAY / 7);
  const avg = (f) => sum(recent, f) / n, top = (d) => most(recent, curve(d)), goals = {
    plan: week && week.many ? Math.max(1, week.many - 1) : 0,
    km: nice((avg((m) => m.distance) / 1000) * 1.05 || 30, 5),
    up: nice(avg((m) => m.ascent) * 1.05 || 300, 50),
    days: Math.max(2, Math.min(6, Math.round(days(recent) / n) || 2)),
    long: nice((most(recent, (m) => m.duration) / 60) * 0.85 || 40, 5),
    steady: nice(top(1200) * 0.92, 5) * !!top(1200),
    five: nice(top(300) * 0.95, 5) * !!top(300),
    sprint: nice(top(5) * 0.92, 10) * !!top(5),
    review: 80, fresh: 1, race: 1, col: 1,
    chase: week ? 5 : Math.max(5, Math.min(30, Math.round((most(before, (m) => m.chase && m.chase.sec) / 60) * 0.9) || 5)),
  };
  // (the week of the long ride, and the one before a rest: nothing to chase)
  const set = !week ? SETS.free : week.many && !week.last ? SETS.plan : SETS.rest;
  return set.map((kinds, i) => {
    const can = kinds.filter((k) => goals[k] > 0), other = can.filter((k) => !last.includes(k)), pool = other.length ? other : can.length ? can : ['days'];
    // (the three draws do not go together)
    const kind = pool[((Math.imul(seed * 8 + i + 1, 2654435761) >>> 0) % 9973) % pool.length];
    return { kind, goal: set === SETS.rest && kind === 'days' ? 1 : goals[kind] };
  });
}

/** Brings S.quests up to date with the rides -> { key, list: [{ kind, goal, value, done, icon, name, text, unit }], left (days), total, streak, changed } */
export function quests(S, metas, now = new Date()) {
  const key = mondayKey(now), rides = metas.filter(counts), today = dayKey(now), ftp = S.profile.ftp || 200;
  let q = S.quests, changed = false;
  const state = (list, k) => {
    const w = weekIn(rides, k), b = rides.filter((m) => mondayKey(m.createdAt) < k), p = planWeek(S.ftpPlan, metas, ftp, k, today) || { done: 0 };
    return list.filter((c) => KINDS[c.kind]).map((c) => {
      const [icon, name, text, unit, far] = KINDS[c.kind], value = far(w, b, { plan: p.done }) || 0;
      return { ...c, icon, name, text: text(c.goal), unit, value, done: value >= c.goal - 1e-6 };
    });
  };
  if (!q || !q.list || q.week !== key) {
    const won = (q && q.won) || [];
    // (the week that ends goes with those won)
    if (q && q.list && q.week < key) {
      const n = state(q.list, q.week).filter((c) => c.done).length;
      if (n) won.push([q.week, n]);
    }
    q = { week: key, list: choose(rides.filter((m) => mondayKey(m.createdAt) < key), key, planWeek(S.ftpPlan, metas, ftp, key, today), q && q.list ? q.list.map((c) => c.kind) : []), won: won.slice(-300) };
    S.quests = q;
    changed = true;
  }
  const list = state(q.list, key), here = list.filter((c) => c.done).length, had = new Set(q.won.map((w) => w[0]));
  let streak = here ? 1 : 0;
  for (let k = back(key, 1); had.has(k); k = back(k, 1)) streak++;
  return { key, list, left: 7 - ((now.getDay() + 6) % 7), total: here + q.won.reduce((a, w) => a + w[1], 0), streak, changed };
}

// ------------------------------------------------------------- the week in figures
/** null without a ride that week */
export function weekReport(metas, key) {
  const rides = metas.filter(counts), mine = weekIn(rides, key), older = rides.filter((m) => mondayKey(m.createdAt) < key);
  if (!mine.length) return null;
  const T = (l) => ({ rides: l.length, duration: sum(l, (m) => m.duration), distance: sum(l, (m) => m.distance), ascent: sum(l, (m) => m.ascent), tss: sum(l, (m) => m.tss), kj: sum(l, (m) => m.kj) });
  // (the mean of the four weeks before, those without a ride too, from the first ride on)
  const first = older.reduce((a, m) => (mondayKey(m.createdAt) < a ? mondayKey(m.createdAt) : a), key), n = [1, 2, 3, 4].filter((i) => back(key, i) >= first).length, four = T(older.filter((m) => mondayKey(m.createdAt) >= back(key, 4)));
  const usual = n ? Object.fromEntries(Object.entries(four).map(([k, v]) => [k, v / n])) : null;
  const power = [5, 60, 300, 1200].map((d) => ({ d, w: most(mine, curve(d)), best: most(older, curve(d)) })).filter((p) => p.w > 0);
  return {
    key, ...T(mine), usual, power, days: Array.from({ length: 7 }, (_, i) => T(mine.filter((m) => (new Date(m.createdAt).getDay() + 6) % 7 === i))),
    long: mine.reduce((a, m) => (m.duration > a.duration ? m : a)), records: sum(mine, (m) => (m.prs || []).length), cols: sum(mine, (m) => (m.cols || []).length), next: rides.some((m) => mondayKey(m.createdAt) > key), prev: older.length ? older.reduce((a, m) => (mondayKey(m.createdAt) > a ? mondayKey(m.createdAt) : a), '') : null, after: rides.filter((m) => mondayKey(m.createdAt) > key).reduce((a, m) => (!a || mondayKey(m.createdAt) < a ? mondayKey(m.createdAt) : a), null),
  };
}
