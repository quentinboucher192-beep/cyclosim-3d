// Sessions put on another day by the rider: plan.moved = { session: days after the
// one it was made for, or 'x' when another one took its place for good }. Days
// after, and not dates: they stay right when the great ride is put off.
import { addDays, dateOf, rideDay, startOf } from './ftpplan.js';

const apart = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
export const planEnd = (plan, weeks) => addDays(startOf(plan), 7 * weeks); // (the day after)

/** The one that is shown on that day */
const shownOn = (all, day, but) => all.find((x) => x !== but && !x.gone && x.date === day) || null;

/** Why a session cannot go to that day ('' when it can). all: the sessions as they are shown */
export function cannot({ plan, all, done, today, weeks }, s, day) {
  if (!s || s.gone || done[s.id] || day === s.date) return 'non';
  if (day < today) return 'Ce jour est déjà passé.';
  if (day < startOf(plan) || day >= planEnd(plan, weeks)) return 'Ce jour n’est pas dans le plan.';
  if (plan.km && day === rideDay(plan)) return 'Ce jour est celui de votre grande sortie.';
  const other = shownOn(all, day, s);
  if (other && done[other.id]) return 'La séance de ce jour est déjà faite.';
  if (other && s.date < today) return 'Une séance passée se met sur un jour de repos : l’autre ne peut pas reculer dans le passé.';
  return '';
}

/** The session goes to that day; the one that was there takes its place. -> that one, or null */
export function move({ plan, all }, s, day) {
  const other = shownOn(all, day, s), want = new Map([[s.id, day]]);
  if (other) want.set(other.id, s.date);
  // What the plan had arranged by itself around them stays as it was seen: a
  // session shown on another day than its own, or one that had given its place
  for (let more = true; more; ) {
    more = false;
    const taken = new Set(want.values());
    for (const x of all) {
      if (want.has(x.id) || !taken.has(dateOf(plan, x))) continue;
      want.set(x.id, x.gone ? 'x' : x.date);
      more = true;
    }
  }
  const moved = { ...plan.moved };
  for (const [id, to] of want) {
    const x = all.find((q) => q.id === id), n = to === 'x' ? 'x' : apart(addDays(startOf(plan), x.week0 * 7 + x.day), to);
    if (n) moved[id] = n;
    else delete moved[id];
  }
  plan.moved = moved;
  return other;
}

// Two hard days that touch, or a hard one in the last days before the great ride
const HARD = ['seuil', 'vo2', 'overs', 'tempo', 'col', 'test', 'long'];
export function tooHard(plan, all, days) {
  const hard = (d) => HARD.includes((shownOn(all, d) || {}).kind);
  if (plan.km && days.some((d) => hard(d) && d < rideDay(plan) && d >= addDays(rideDay(plan), -3))) return 'C’est une séance dure juste avant votre grande sortie.';
  return days.some((d) => hard(d) && (hard(addDays(d, 1)) || hard(addDays(d, -1)))) ? 'Deux séances dures se suivent : gardez si possible un jour facile entre les deux.' : '';
}
