// The plan follows what was really ridden. Nothing is stored but the rides: the
// calendar is worked out again from them each time, so that a ride sent late, or
// taken back, puts everything in its place.
import { workoutStats } from './workout.js';
import { planOf, rideDay, dateOf, movesOf, counted, addDays, dayKey, startOf, mondayOf, easier, longer } from './ftpplan.js';

// Training load, on the scale of the TSS (100 = one hour flat out)
const PER_HOUR = { long: 44, endu: 46, recup: 30, tempo: 56, col: 62 };
export const loadOf = (s, ftp) => (s.out ? (s.out.min / 60) * PER_HOUR[s.kind] : workoutStats(s.workout, ftp).tss + (s.kind === 'test' ? 33 : 0));
// …of a ride without a power meter: from the time spent at each heart rate, or
// else from how it felt (1 easy, 2 as planned, 3 hard, 4 exhausting)
const effort = (share) => Math.max(0.4, Math.min(1.1, 0.42 + (share - 0.5) * 1.5));
export function loadOfRide({ min, hr, beats, feel }, maxHr) {
  if (beats) {
    const t = Object.entries(beats), all = t.reduce((a, [, s]) => a + s, 0);
    return ((min / 60) * 100 * t.reduce((a, [b, s]) => a + s * effort(b / maxHr) ** 2, 0)) / all;
  }
  return (min / 60) * 100 * (hr ? effort(hr / maxHr) : [0.66, 0.58, 0.68, 0.8, 0.88][feel || 0]) ** 2;
}

const KEY = ['seuil', 'vo2', 'overs'];
const soft = (s) => s.kind === 'endu' || s.kind === 'recup';
const heavy = (s) => KEY.includes(s.kind) || s.kind === 'tempo' || s.kind === 'col' || s.kind === 'long' || !!(s.out && s.out.min >= 120);

// { sessions: copies with their real `date` (gone: why it is no longer ridden,
//   note: why it changed, overdue: a test that was missed), notes: [{ id, date, text }] }
export function adapt(plan, rides, done, ftp, today) {
  const ride = rideDay(plan), begin = plan.custom ? plan.custom.made : startOf(plan), keep = plan.keep || {}, sent = plan.sent || [];
  const quiet = (d) => !!plan.km && d >= addDays(ride, -6) && d <= ride;
  // (moved: the days the rider chose are not chosen again by the plan)
  const moved = movesOf(plan), weekOf = (d) => Math.floor(Math.round((new Date(d + 'T12:00') - new Date(startOf(plan) + 'T12:00')) / 864e5) / 7);
  const list = planOf(plan).sessions.filter((s) => counted(plan, s)).map((s) => ({ ...s, date: dateOf(plan, s), week: weekOf(dateOf(plan, s)), week0: s.week, first: s, ...(moved[s.id] === 'x' ? { gone: 'Remplacée' } : {}) })), notes = [];
  const on = (date, but) => list.find((s) => s.date === date && !s.gone && s !== but);
  const open = (s) => s && !s.gone && !done[s.id];
  const say = (s, text) => {
    s.note = s.note ? `${s.note} ${text}` : text;
    notes.push({ id: s.id, date: s.date, title: s.title, text });
  };

  // 1. What was ridden on another day
  const dayOf = (s) => (done[s.id].ride ? dayKey(new Date(done[s.id].ride.createdAt)) : done[s.id].sent ? done[s.id].sent.date : null);
  for (const s of list) {
    const day = done[s.id] && dayOf(s);
    if (!day || day === s.date) continue;
    const other = on(day, s);
    if (other && (done[other.id] || other.kind === 'test')) continue;
    // (ridden early: the two change places, but watts never go to the weekend)
    if (other && day < s.date && !other.out === !s.out) other.date = s.date;
    else if (other) other.gone = 'Remplacée';
    s.date = day;
  }

  // 2. Rides harder than planned: the next hard session is made easier
  const got = {}, spent = {}, tired = new Set();
  const add = (day, load) => day >= begin && day <= today && (got[day] = (got[day] || 0) + load);
  // (a ride of the application that was sent: its load is known; as a bonus it
  // changes nothing either)
  const gifts = new Set(sent.filter((r) => r.bonus && r.ride).map((r) => r.ride)), known = new Set(rides.map((r) => r.id));
  for (const r of rides) {
    if (gifts.has(r.id)) continue;
    const day = dayKey(new Date(r.createdAt));
    add(day, r.tss || 0);
    // (« Épuisant » in the diary of the ride)
    if (r.note && r.note.feel === 5 && day >= addDays(begin, -3)) spent[day] = true;
  }
  for (const r of sent) {
    if (r.bonus) continue; // (a gift: the rider wants nothing changed for it)
    // (just before the plan began: the legs remember it too)
    if (r.date < begin && r.date >= addDays(begin, -3)) got[r.date] = (got[r.date] || 0) + r.load;
    if (!known.has(r.ride)) add(r.date, r.load);
    if (r.feel === 4) spent[r.date] = true;
  }
  for (const day of Object.keys(got).sort()) {
    if ((plan.km && day === ride) || (done.event && done.event.sent && done.event.sent.date === day)) continue;
    const s0 = on(day), planned = s0 ? loadOf(s0.first, ftp) : 0, more = got[day] - planned;
    const level = spent[day] || more >= 120 ? 2 : more >= 60 && got[day] >= 1.35 * planned ? 1 : 0;
    const why = spent[day] ? 'la sortie d’avant vous a laissé à bout de forces.' : s0 ? 'la séance d’avant a été plus dure que prévu.' : 'une sortie en plus a été faite juste avant.';
    for (let n = 1; n <= level; n++) tired.add(addDays(day, n));
    let left = level;
    for (let n = 1; n <= level + 1 && left; n++) {
      const s = on(addDays(day, n));
      if (!open(s) || s.eased || keep[s.id]) continue;
      if (s.kind === 'test') {
        // (a test needs fresh legs: it goes later in its week)
        const to = quiet(s.date) || moved[s.id] ? null : list.find((x) => open(x) && !x.out && !moved[x.id] && x.date >= addDays(s.date, 2) && x.week === s.week);
        if (!to) continue;
        const from = s.date;
        s.date = to.date;
        to.date = from;
        easier(to, 2);
        s.eased = to.eased = true;
        say(s, `Test déplacé pour le passer avec de bonnes jambes : ${why}`);
        left--;
      } else if (heavy(s)) {
        if (s.kind === 'long' && level < 2) continue;
        easier(s, level);
        s.eased = true;
        say(s, `Allégée : ${why}`);
        left--;
      }
    }
  }

  // 3. What was missed: what matters most finds another place, the rest is let go
  for (const s of list.filter((x) => open(x) && x.date < today).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (s.kind === 'test') {
      const next = list.find((x) => x.kind === 'test' && x !== s && x.date > s.date);
      const to = list.filter((x) => open(x) && x !== s && !x.out && !moved[x.id] && x.date >= today && !KEY.includes(x.kind) && x.kind !== 'test' && !quiet(x.date) && !tired.has(x.date)).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
      if (!to || (next && to.date > addDays(next.date, -9))) {
        s.gone = 'Manqué';
        continue;
      }
      to.gone = 'Remplacée';
      s.date = to.date;
      s.overdue = true;
      say(s, 'Test obligatoire manqué : il prend cette place.');
    } else if (s.out && !soft(s)) {
      const to = list.find((x) => open(x) && x.out && soft(x) && !moved[x.id] && x.week === s.week && x.date >= today && !quiet(x.date));
      if (!to) continue;
      to.gone = 'Remplacée';
      s.date = to.date;
      say(s, 'Pas faite le jour prévu : elle passe ici. Si vous l’avez faite, envoyez-la.');
    } else if (KEY.includes(s.kind) && !quiet(s.date)) {
      const hard = (d) => {
        const x = on(d, s);
        return x && heavy(x) && !(x.date < today && open(x));
      };
      const to = list.find((x) => open(x) && !x.out && soft(x) && !moved[x.id] && x.week === s.week && x.date >= today && !hard(addDays(x.date, 1)) && !hard(addDays(x.date, -1)));
      if (!to) continue;
      to.gone = 'Remplacée';
      s.date = to.date;
      say(s, 'Séance clé manquée : elle prend la place d’une séance facile.');
    }
  }

  // 4. A long ride missed or cut short: the next one makes up for it, but never
  // in the last week before the great day
  let owed = 0;
  for (const s of list.filter((x) => x.kind === 'long' && !x.gone && x.date < ride).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const d = done[s.id], min = Math.max(s.first.out.min, owed);
    if (d) owed = d.sent && d.sent.min < 0.7 * s.first.out.min ? min : 0;
    else if (s.date < today) owed = min;
    else if (owed > s.out.min && !s.eased && !keep[s.id] && s.date <= addDays(ride, -7)) {
      longer(s, owed);
      say(s, 'Allongée : la sortie longue d’avant a manqué ou a été raccourcie.');
      owed = 0;
    }
  }

  // 5. Back after more than a week without riding: one easy session first
  const rode = [...Object.keys(got), ...sent.map((r) => r.date), ...list.filter((s) => done[s.id] && s.date <= today).map((s) => s.date)].sort().pop() || begin;
  if (today > addDays(rode, 8)) {
    const s = list.filter((x) => open(x) && !x.out && x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    if (s && KEY.includes(s.kind) && !s.eased && !keep[s.id]) {
      easier(s, 1);
      say(s, 'Reprise en douceur après plus d’une semaine sans rouler.');
    }
  }
  return { sessions: list, notes: notes.filter((n) => n.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1)) };
}

// Which session a ride of that day was: the one of the day, or else the
// last ride outside of the same week that was not done. On a day of rest before
// the weekend it is a bonus: what is planned stays to be ridden.
export function matchOf(sessions, done, date) {
  const free = sessions.filter((s) => !s.gone && !done[s.id]), far = (s) => Math.abs(new Date(s.date) - new Date(date)) / 864e5;
  const s = free.find((x) => x.date === date) || free.filter((x) => x.out && mondayOf(x.date) === mondayOf(date) && x.date < date && far(x) <= 3).sort((x, y) => far(x) - far(y))[0];
  return s ? s.id : '';
}
