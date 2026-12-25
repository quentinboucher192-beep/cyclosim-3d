// What the home page says: worked out here, drawn in screens/home.js.
import { KINDS, addDays, dayKey, dateOf, doneOf, rideDay, startOf } from '../workout/ftpplan.js';
import { adapt } from '../workout/planadapt.js';
import { workoutStats } from '../workout/workout.js';
import { counts, palmares } from './palmares.js';
import { mondayKey } from './quests.js';
import { loadSeries } from './progress.js';

const DAY = 864e5, noon = (k) => new Date(`${k}T12:00:00`);

/** The plan today: null without one, or { left (days before the great day), km, today, next, rest, done, week } */
export function planToday(S, rides, now) {
  const plan = S.ftpPlan, today = dayKey(now), ftp = (S.profile || {}).ftp || 200;
  if (!plan || !plan.event) return null;
  const day = rideDay(plan);
  if (today > day || today < addDays(startOf(plan), -7)) return null;
  const done = doneOf(plan, rides, ftp), all = adapt(plan, rides, done, ftp, today).sessions.filter((s) => !s.gone).map((s) => ({ ...s, date: s.date || dateOf(plan, s) })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const min = (s) => (s.out ? s.out.min : workoutStats(s.workout, ftp).total / 60), brief = (s) => s && { id: s.id, title: s.title, date: s.date, min: Math.round(min(s)), out: !!s.out, kind: s.kind, name: (KINDS[s.kind] || {}).name || '', workout: s.workout || null, note: s.note || '' };
  const mine = all.filter((s) => s.date === today), next = all.find((s) => !done[s.id] && s.date >= today), from = mondayKey(now), week = all.filter((s) => s.date >= from && s.date < addDays(from, 7));
  const open = mine.find((s) => !done[s.id]) || all.find((s) => s.overdue && !done[s.id]);
  return {
    left: Math.round((noon(day) - noon(today)) / DAY), km: plan.km, day, started: today >= startOf(plan),
    today: brief(open), did: !open && mine.some((s) => done[s.id]), next: brief(next && next !== open ? next : all.find((s) => !done[s.id] && s.date > today)),
    week: { min: week.reduce((a, s) => a + min(s), 0), many: week.length, done: week.filter((s) => done[s.id]).length },
  };
}

/** This week, day by day: { days: [{ key, min, next }], min, km, up, rides } ; sent: rides sent to the plan */
export function weekNow(rides, sent, now) {
  const from = mondayKey(now), today = dayKey(now), days = Array.from({ length: 7 }, (_, i) => ({ key: addDays(from, i), min: 0, now: addDays(from, i) === today, next: addDays(from, i) > today }));
  const w = { days, min: 0, km: 0, up: 0, rides: 0 }, add = (key, min, km, up) => {
    const d = days.find((x) => x.key === key);
    if (!d) return;
    d.min += min;
    w.min += min;
    w.km += km;
    w.up += up;
    w.rides++;
  };
  for (const m of rides) if (counts(m)) add(dayKey(new Date(m.createdAt)), m.duration / 60, m.distance / 1000, m.ascent || 0);
  const known = new Set(rides.map((m) => m.id));
  for (const x of sent) if (x.min && !known.has(x.ride)) add(x.date, x.min, x.km || 0, x.up || 0);
  return w;
}

/** The fitness of the last six weeks: { pts: [number], now, change } or null */
export function fitness(rides, now) {
  const list = loadSeries(rides.filter(counts)).slice(-42).map((d) => d.ctl);
  return list.length < 7 || !now ? null : { pts: list, now: Math.round(list[list.length - 1]), change: Math.round(list[list.length - 1] - list[0]) };
}

/** The trophy that is nearest: { name, what, left, unit, share, metal } or null */
export function nearest(rides, shed = null) {
  const list = palmares(rides, shed).trophies.filter((t) => t.got.length < 4 && t.value > 0).map((t) => {
    const goal = t.steps[t.got.length], was = t.got.length ? t.steps[t.got.length - 1] : 0;
    return { name: t.name, what: t.what, icon: t.icon, unit: t.unit, digits: t.digits, left: goal - t.value, goal, value: t.value, metal: t.got.length, share: (t.value - was) / (goal - was) };
  }).filter((t) => t.share > 0 && t.share < 1);
  return list.sort((a, b) => b.share - a.share)[0] || null;
}
