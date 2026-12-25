// The trophies, the level and the year of the rider, from the summaries of the saved
// rides only: nothing is kept elsewhere, so a deleted ride takes back what it gave.
import { weekStart, totals } from './records.js';
import { CLASSICS } from '../route/classics.js';

const DAY = 86400000;
// (the simulator does not count, nor what lasted less than two minutes)
export const counts = (m) => !m.sim && m.duration >= 120 && m.distance > 0;
const sorted = (all) => all.filter(counts).sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));

// One point per kilometre and one for ten metres climbed
export const pointsOf = (m) => (m.distance || 0) / 1000 + (m.ascent || 0) / 10;
export const levelNeeds = (n) => 50 * n * (n - 1);
export const RANKS = [[1, 'Premiers tours de roue'], [5, 'Bonne cadence'], [10, 'Longue échappée'], [15, 'Haute montagne'], [25, 'Hors catégorie'], [40, 'Légende']];
export function levelOf(points) {
  const p = Math.max(0, points), n = Math.floor((1 + Math.sqrt(1 + p / 12.5)) / 2 + 1e-9);
  return { n, points: Math.round(p), from: levelNeeds(n), to: levelNeeds(n + 1), rank: RANKS.filter(([k]) => k <= n).pop()[1] };
}

const best = (d) => (s, m) => Math.max(s, (m.curve && m.curve[d]) || 0);
const kilos = (d) => (s, m) => Math.max(s, m.weightKg > 0 && m.curve && m.curve[d] ? m.curve[d] / m.weightKg : 0);
// [id, icon, name, what it counts, unit, digits, the four steps, how a ride adds to it]
export const FAMILIES = [
  ['far', 'map', 'Avaleur de kilomètres', 'Distance totale', 'km', 0, [100, 500, 2000, 10000], (s, m) => s + m.distance / 1000],
  ['up', 'mountain', 'Toit du monde', 'Dénivelé total', 'm', 0, [1000, 8849, 25000, 100000], (s, m) => s + (m.ascent || 0)],
  ['long', 'expand', 'Au long cours', 'Plus longue sortie', 'km', 0, [40, 100, 180, 280], (s, m) => Math.max(s, m.distance / 1000)],
  ['steep', 'up', 'Journée en altitude', 'Dénivelé d’une sortie', 'm', 0, [500, 1000, 2000, 4000], (s, m) => Math.max(s, m.ascent || 0)],
  ['hours', 'clock', 'Selle de marbre', 'Durée d’une sortie', 'h', 1, [1, 2, 4, 8], (s, m) => Math.max(s, m.duration / 3600)],
  ['rides', 'bike', 'Toujours en selle', 'Nombre de sorties', '', 0, [10, 50, 150, 365], (s) => s + 1],
  ['weeks', 'repeat', 'Réglé comme une horloge', 'Semaines de suite', '', 0, [2, 4, 12, 26], null],
  ['cols', 'flag', 'Chasse aux cols', 'Grands cols gravis', '', 0, [1, 3, 6, 10], null],
  ['five', 'bolt', 'Cinq minutes de feu', 'Meilleures 5 min', 'W/kg', 2, [3, 4, 5, 6], kilos(300)],
  ['twenty', 'gauge', 'Moteur diesel', 'Meilleures 20 min', 'W/kg', 2, [2.5, 3.5, 4.5, 5.5], kilos(1200)],
  ['sprint', 'trend', 'Coup de canon', 'Meilleures 5 s', 'W', 0, [500, 800, 1100, 1400], best(5)],
  ['energy', 'heart', 'Centrale électrique', 'Énergie produite', 'kJ', 0, [5000, 25000, 100000, 500000], (s, m) => s + (m.kj || 0)],
  ['records', 'star', 'Toujours plus fort', 'Records battus', '', 0, [5, 25, 100, 300], (s, m) => s + (m.prs ? m.prs.length : 0)],
  ['tours', 'trophy', 'Course par étapes', 'Tours terminés', '', 0, [1, 3, 6, 12], (s, m) => s + (m.race && m.race.tour && m.race.tour.last ? 1 : 0)],
  ['wins', 'medal', 'Bras levés', 'Courses gagnées', '', 0, [1, 5, 15, 50], (s, m) => s + (m.race && m.race.place === 1 && m.race.many > 1 ? 1 : 0)],
  ['chase', 'target', 'Insaisissable', 'Plus longue échappée', 'min', 0, [8, 15, 25, 45], (s, m) => Math.max(s, m.chase ? m.chase.sec / 60 : 0)],
];
export const METALS = ['Bronze', 'Argent', 'Or', 'Platine'];

// The weeks in a row, and the great climbs, ride after ride
function follow() {
  let week = null, run = 0, most = 0;
  const cols = new Map();
  return {
    cols,
    add(m) {
      const w = +weekStart(m.createdAt);
      if (w !== week) run = week != null && Math.round((w - week) / DAY) === 7 ? run + 1 : 1;
      week = w;
      most = Math.max(most, run);
      for (const c of m.cols || []) {
        const had = cols.get(c.id);
        if (!had) cols.set(c.id, { first: m.createdAt, sec: c.sec, times: 1, ride: m.id });
        else {
          had.times++;
          if (c.sec < had.sec) (had.sec = c.sec), (had.ride = m.id);
        }
      }
    },
    get weeks() {
      return most;
    },
  };
}

export function palmares(all) {
  const list = sorted(all), side = follow(), out = FAMILIES.map(([id, icon, name, what, unit, digits, steps]) => ({ id, icon, name, what, unit, digits, steps, value: 0, got: [] }));
  let points = 0;
  for (const m of list) {
    points += pointsOf(m);
    side.add(m);
    out.forEach((t, i) => {
      const add = FAMILIES[i][7];
      t.value = add ? add(t.value, m) : t.id === 'weeks' ? side.weeks : side.cols.size;
      while (t.got.length < 4 && t.value >= t.steps[t.got.length]) t.got.push({ at: m.createdAt, ride: m.id });
    });
  }
  return { rides: list.length, level: levelOf(points), trophies: out, cols: CLASSICS.map((c) => ({ id: c.id, name: c.name, from: c.from, km: c.km, up: c.up, ...(side.cols.get(c.id) || {}) })), won: out.reduce((n, t) => n + t.got.length, 0), most: out.length * 4 };
}

// What one ride brought: { level: null | the new one, trophies: [{ name, metal, … }], cols: [name] }
export function broughtBy(all, id) {
  const now = palmares(all), was = palmares(all.filter((m) => m.id !== id));
  return {
    level: now.level.n > was.level.n ? now.level : null,
    trophies: now.trophies.flatMap((t, i) => t.got.slice(was.trophies[i].got.length).map((_, k) => ({ id: t.id, name: t.name, icon: t.icon, metal: was.trophies[i].got.length + k }))),
    cols: now.cols.filter((c, i) => c.first && !was.cols[i].first).map((c) => c.name),
  };
}

export const yearsOf = (all) => [...new Set(all.filter(counts).map((m) => new Date(m.createdAt).getFullYear()))].sort((a, b) => b - a);

// One year: what its pages say; null without a ride
export function yearOf(all, year) {
  const list = sorted(all), mine = list.filter((m) => new Date(m.createdAt).getFullYear() === year);
  if (!mine.length) return null;
  const T = totals(mine), months = new Array(12).fill(0), hours = new Array(12).fill(0), days = new Set(), week = new Array(7).fill(0), roads = new Map(), side = follow();
  for (const m of mine) {
    const d = new Date(m.createdAt);
    months[d.getMonth()] += m.distance / 1000;
    hours[d.getMonth()] += m.duration / 3600;
    week[(d.getDay() + 6) % 7]++;
    days.add(d.toDateString());
    side.add(m);
    if (m.routeName) {
      const r = roads.get(m.routeName) || { name: m.routeName, times: 0, distance: 0 };
      r.times++;
      r.distance += m.distance;
      roads.set(m.routeName, r);
    }
  }
  const most = (f) => mine.reduce((a, b) => (f(b) > f(a) ? b : a)), top = (l) => l.indexOf(Math.max(...l));
  const before = list.filter((m) => new Date(m.createdAt).getFullYear() < year);
  const power = [5, 60, 300, 1200].map((d) => {
    const w = mine.reduce(best(d), 0), was = before.reduce(best(d), 0), m = mine.find((x) => x.curve && x.curve[d] === w);
    return { d, w, was, wkg: m && m.weightKg ? w / m.weightKg : null };
  }).filter((p) => p.w > 0);
  const p0 = palmares(before), p1 = palmares(list.filter((m) => new Date(m.createdAt).getFullYear() <= year));
  return {
    year, rides: mine.length, days: days.size, distance: T.distance, ascent: T.ascent, duration: T.duration, kj: T.kj, months, hours, month: top(months), week, weekday: top(week), weeks: side.weeks,
    long: most((m) => m.distance), high: most((m) => m.ascent || 0), road: [...roads.values()].sort((a, b) => b.times - a.times || b.distance - a.distance)[0] || null,
    power, records: mine.reduce((n, m) => n + (m.prs ? m.prs.length : 0), 0), cols: [...side.cols.keys()].map((id) => CLASSICS.find((c) => c.id === id).name),
    trophies: p1.won - p0.won, level: p1.level, was: before.length ? p0.level.n : 0,
  };
}
