// The trophies, the level and the year of the rider, from the summaries of the saved
// rides only: nothing is kept elsewhere, so a deleted ride takes back what it gave.
// (The trophies of the garage also need what stats/parts.js says of it: garageOf.)
import { weekStart, totals } from './records.js';
import { COLS, colOf } from '../route/cols.js';
import { BIKES, CATS } from './parts.js';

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
// The bike of a ride: the one there always was for the rides older than the garage,
// null for a ride that was made elsewhere (imported)
export const bikeOf = (m) => (m.from === 'strava' || m.sent ? null : BIKES.some((k) => k.id === m.bike) ? m.bike : 'route');
const catOf = (m) => (BIKES.find((k) => k.id === bikeOf(m)) || {}).cat;
const only = (cat, add) => (s, m, side) => (catOf(m) === cat ? add(s, m, side) : s);
const metres = (s, m) => s + m.distance / 1000, climbs = (s, m) => s + (m.ascent || 0), longest = (s, m) => Math.max(s, m.distance / 1000);
// [id, icon, name, what it counts, unit, digits, the four steps, how a ride adds to it
// (side: what is followed from one ride to the next)]
export const FAMILIES = [
  ['far', 'map', 'Avaleur de kilomètres', 'Distance totale', 'km', 0, [100, 500, 2000, 10000], metres],
  ['up', 'mountain', 'Toit du monde', 'Dénivelé total', 'm', 0, [1000, 8849, 25000, 100000], climbs],
  ['long', 'expand', 'Au long cours', 'Plus longue sortie', 'km', 0, [40, 100, 180, 280], longest],
  ['steep', 'up', 'Journée en altitude', 'Dénivelé d’une sortie', 'm', 0, [500, 1000, 2000, 4000], (s, m) => Math.max(s, m.ascent || 0)],
  ['hours', 'clock', 'Selle de marbre', 'Durée d’une sortie', 'h', 1, [1, 2, 4, 8], (s, m) => Math.max(s, m.duration / 3600)],
  ['rides', 'bike', 'Toujours en selle', 'Nombre de sorties', '', 0, [10, 50, 150, 365], (s) => s + 1],
  ['weeks', 'repeat', 'Réglé comme une horloge', 'Semaines de suite', '', 0, [2, 4, 12, 26], (s, m, side) => side.weeks],
  ['five', 'bolt', 'Cinq minutes de feu', 'Meilleures 5 min', 'W/kg', 2, [3, 4, 5, 6], kilos(300)],
  ['twenty', 'gauge', 'Moteur diesel', 'Meilleures 20 min', 'W/kg', 2, [2.5, 3.5, 4.5, 5.5], kilos(1200)],
  ['sprint', 'trend', 'Coup de canon', 'Meilleures 5 s', 'W', 0, [500, 800, 1100, 1400], best(5)],
  ['peak', 'up', 'Éclair', 'Meilleure seconde', 'W', 0, [600, 900, 1200, 1500], best(1)],
  ['punch', 'bolt', 'Coup de rein', 'Meilleures 30 s', 'W', 0, [350, 550, 750, 950], best(30)],
  ['energy', 'heart', 'Centrale électrique', 'Énergie produite', 'kJ', 0, [5000, 25000, 100000, 500000], (s, m) => s + (m.kj || 0)],
  ['records', 'star', 'Toujours plus fort', 'Records battus', '', 0, [5, 25, 100, 300], (s, m) => s + (m.prs ? m.prs.length : 0)],
  ['tours', 'trophy', 'Course par étapes', 'Tours terminés', '', 0, [1, 3, 6, 12], (s, m) => s + (m.race && m.race.tour && m.race.tour.last ? 1 : 0)],
  ['wins', 'medal', 'Bras levés', 'Courses gagnées', '', 0, [1, 5, 15, 50], (s, m) => s + (m.race && m.race.place === 1 && m.race.many > 1 ? 1 : 0)],
  ['chase', 'target', 'Insaisissable', 'Plus longue échappée', 'min', 0, [8, 15, 25, 45], (s, m) => Math.max(s, m.chase ? m.chase.sec / 60 : 0)],
];
// The bikes: what is in the garage (the last item is read there), what is done with
// them, and one trophy per category, whose gold gives a bike that no part builds
export const OF_BIKES = [
  ['owned', 'home', 'Garage bien rempli', 'Vélos dans votre garage', '', 0, [2, 10, 30, 60], 'bikes'],
  ['parts', 'search', 'Chercheur de pièces', 'Pièces trouvées en route', '', 0, [6, 60, 150, 300], 'parts'],
  ['kinds', 'swap', 'Un de chaque', 'Catégories avec un vélo gagné', '', 0, [1, 3, 5, 6], 'begun'],
  ['full', 'check', 'Collection complète', 'Catégories complètes', '', 0, [1, 2, 4, 6], 'full'],
  ['faithful', 'heart', 'Fidèle monture', 'Distance sur votre vélo préféré', 'km', 0, [100, 500, 1000, 5000], (s, m, side) => side.faithful],
  ['others', 'repeat', 'Toujours un autre', 'Vélos menés sur 10 km au moins', '', 0, [2, 8, 20, 40], (s, m, side) => side.ridden],
  ['aero', 'bolt', 'Fendre l’air', 'Distance sur un vélo Aéro', 'km', 0, [100, 500, 1500, 5000], only('aero', metres)],
  ['grimp', 'mountain', 'En danseuse', 'Dénivelé sur un vélo Grimpeur', 'm', 0, [2000, 10000, 30000, 100000], only('grimp', climbs)],
  ['endur', 'expand', 'Jusqu’au soir', 'Plus longue sortie sur un vélo Endurance', 'km', 0, [40, 80, 140, 200], only('endur', longest)],
  ['tt', 'clock', 'Seul contre la montre', 'Meilleures 20 min sur un vélo Chrono', 'W/kg', 2, [2.5, 3.2, 4, 5], only('tt', kilos(1200))],
  ['gravel', 'map', 'Hors des routes', 'Heures sur un vélo Gravel', 'h', 1, [3, 15, 50, 150], only('gravel', (s, m) => s + m.duration / 3600)],
  ['classic', 'flag', 'Comme autrefois', 'Grands cols gravis sur un vélo Classique', '', 0, [1, 3, 6, 10], only('classic', (s, m, side) => side.old.size)],
].filter(([id]) => !CATS[id] || BIKES.some((k) => k.cat === id)); // (no trophy for a category that has no bike yet)
// The climbs: each road up is one, a pass has one or several of them
const massif = (id, icon, name, of, steps) => [id, icon, name, `Montées gravies : ${of}`, '', 0, steps, (s, m, side) => side.massifs.get(of) || 0];
export const OF_COLS = [
  ['cols', 'flag', 'Chasse aux cols', 'Montées gravies', '', 0, [1, 3, 6, 10], (s, m, side) => side.cols.size],
  ['colmany', 'trophy', 'Collectionneur', 'Cols différents gravis', '', 0, [15, 40, 80, 150], (s, m, side) => side.names.size],
  ['colhc', 'mountain', 'Hors catégorie', 'Montées hors catégorie gravies', '', 0, [1, 5, 15, 40], (s, m, side) => side.hc],
  ['colpts', 'gauge', 'Maillot à pois', 'Points de difficulté gagnés', '', 0, [1000, 5000, 20000, 75000], (s, m, side) => side.points],
  ['coltop', 'up', 'Au-dessus des nuages', 'Plus haut col gravi', 'm', 0, [1000, 1500, 2000, 2700], (s, m, side) => side.top],
  ['colsteep', 'trend', 'Le mur', 'Plus forte pente moyenne gravie', '%', 1, [6, 7, 8, 9], (s, m, side) => side.steep],
  ['colday', 'repeat', 'Étape reine', 'Cols différents en une sortie', '', 0, [2, 3, 4, 6], (s, m, side) => side.day],
  ['colagain', 'heart', 'Mon col à moi', 'Fois en haut de la même montée', '', 0, [3, 10, 25, 50], (s, m, side) => side.again],
  ['colout', 'bike', 'Pour de vrai', 'Montées gravies dehors (Strava, montre)', '', 0, [1, 5, 15, 40], (s, m, side) => side.out.size],
  ['colall', 'target', 'Tour des massifs', 'Massifs où un col est gravi', '', 0, [2, 3, 5, 7], (s, m, side) => side.massifs.size],
  massif('mAlpes', 'mountain', 'Maître des Alpes', 'Alpes', [3, 15, 40, 80]),
  massif('mPyr', 'mountain', 'Maître des Pyrénées', 'Pyrénées', [3, 10, 25, 50]),
  massif('mMc', 'mountain', 'Maître du Massif central', 'Massif central', [2, 6, 12, 22]),
  massif('mVosges', 'mountain', 'Maître des Vosges', 'Vosges', [2, 5, 10, 16]),
  massif('mJura', 'mountain', 'Maître du Jura', 'Jura', [1, 3, 6, 10]),
  massif('mCorse', 'mountain', 'Maître de la Corse', 'Corse', [1, 3, 6, 9]),
];
// (the rides that only the plan has: see colrides.js)
let outside = [];
export const setOutside = (list) => void (outside = list);
export const METALS = ['Bronze', 'Argent', 'Or', 'Platine'];

// The weeks in a row, the great climbs and the kilometres of each bike, ride after ride
function follow() {
  let week = null, run = 0, most = 0;
  const cols = new Map(), old = new Set(), km = new Map();
  return {
    cols, old, names: new Set(), massifs: new Map(), out: new Set(), hc: 0, points: 0, top: 0, steep: 0, day: 0, again: 0,
    add(m) {
      const bike = bikeOf(m);
      if (bike) km.set(bike, (km.get(bike) || 0) + m.distance / 1000);
      if (catOf(m) === 'classic') for (const c of m.cols || []) old.add(c.id);
      this.addCols(m);
      const w = +weekStart(m.createdAt);
      if (w !== week) run = week != null && Math.round((w - week) / DAY) === 7 ? run + 1 : 1;
      week = w;
      most = Math.max(most, run);
    },
    addCols(m) {
      const list = (m.cols || []).filter((c) => colOf(c.id));
      this.day = Math.max(this.day, new Set(list.map((c) => colOf(c.id).name)).size);
      for (const c of list) {
        const k = colOf(c.id);
        this.points += k.score;
        if (m.only || m.sent || m.from === 'strava') this.out.add(c.id);
        const had = cols.get(c.id);
        if (!had) {
          cols.set(c.id, { first: m.createdAt, sec: c.sec, times: 1, ride: m.id });
          this.names.add(k.name);
          if (k.massif) this.massifs.set(k.massif, (this.massifs.get(k.massif) || 0) + 1);
          if (k.cat === 'HC') this.hc++;
          this.top = Math.max(this.top, k.top);
          this.steep = Math.max(this.steep, k.avg);
          this.again = Math.max(this.again, 1);
        } else {
          had.times++;
          this.again = Math.max(this.again, had.times);
          if (c.sec != null && (had.sec == null || c.sec < had.sec)) (had.sec = c.sec), (had.ride = m.id);
        }
      }
    },
    get weeks() {
      return most;
    },
    get faithful() {
      return Math.max(0, ...km.values());
    },
    get ridden() {
      return [...km.values()].filter((d) => d >= 10).length;
    },
  };
}

/** all: the summaries; shed: garageOf(settings), without it the trophies of the garage stay at 0 */
export function palmares(all, shed = null, more = outside) {
  const ways = [...FAMILIES, ...OF_COLS, ...OF_BIKES], kept = new Set(all.map((m) => m.id)), list = [...sorted(all), ...more.filter((m) => !kept.has(m.id))].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt)), side = follow(), out = ways.map(([id, icon, name, what, unit, digits, steps], i) => ({ id, icon, name, what, unit, digits, steps, value: 0, got: [], cols: i >= FAMILIES.length && i < FAMILIES.length + OF_COLS.length, bikes: i >= FAMILIES.length + OF_COLS.length }));
  let points = 0;
  for (const m of list) {
    if (m.only) side.addCols(m);
    else {
      points += pointsOf(m);
      side.add(m);
    }
    out.forEach((t, i) => {
      const add = ways[i][7];
      if (typeof add === 'string' || (m.only && !t.cols)) return;
      t.value = add(t.value, m, side);
      while (t.got.length < 4 && t.value >= t.steps[t.got.length]) t.got.push({ at: m.createdAt, ride: m.id });
    });
  }
  // (the garage is what it is today: no date)
  if (shed) out.forEach((t, i) => {
    if (typeof ways[i][7] !== 'string') return;
    t.value = shed[ways[i][7]] || 0;
    t.got = t.steps.filter((s) => t.value >= s).map(() => ({ at: null, ride: null }));
  });
  return { rides: sorted(all).length, level: levelOf(points), trophies: out, cols: COLS.map((c) => ({ id: c.id, name: c.name, from: c.from, km: c.km, up: c.up, avg: c.avg, cat: c.cat, rank: c.rank, massif: c.massif, ...(side.cols.get(c.id) || {}) })), won: out.reduce((n, t) => n + t.got.length, 0), most: out.length * 4 };
}

/** The rewards that the rides deserve: the ids of the bikes of the categories at « Or » */
export const rewards = (all) => palmares(all).trophies.filter((t) => t.bikes && t.got.length > 2).flatMap((t) => BIKES.filter((k) => k.reward && k.cat === t.id).map((k) => k.id));

// What one ride brought: { level: null | the new one, trophies: [{ name, metal, … }], cols: [name] }
// (shed, shedWas: the garage after it and before it)
export function broughtBy(all, id, shed = null, shedWas = shed) {
  const now = palmares(all, shed), was = palmares(all.filter((m) => m.id !== id), shedWas);
  return {
    level: now.level.n > was.level.n ? now.level : null,
    trophies: now.trophies.flatMap((t, i) => t.got.slice(was.trophies[i].got.length).map((_, k) => ({ id: t.id, name: t.name, icon: t.icon, metal: was.trophies[i].got.length + k }))),
    cols: [...new Set(now.cols.filter((c, i) => c.first && !was.cols[i].first).map((c) => c.name))],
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
  const until = (y) => outside.filter((m) => new Date(m.createdAt).getFullYear() <= y);
  const p0 = palmares(before, null, until(year - 1)), p1 = palmares(list.filter((m) => new Date(m.createdAt).getFullYear() <= year), null, until(year));
  return {
    year, rides: mine.length, days: days.size, distance: T.distance, ascent: T.ascent, duration: T.duration, kj: T.kj, months, hours, month: top(months), week, weekday: top(week), weeks: side.weeks,
    long: most((m) => m.distance), high: most((m) => m.ascent || 0), road: [...roads.values()].sort((a, b) => b.times - a.times || b.distance - a.distance)[0] || null,
    power, records: mine.reduce((n, m) => n + (m.prs ? m.prs.length : 0), 0), cols: [...side.names],
    trophies: p1.won - p0.won, level: p1.level, was: before.length ? p0.level.n : 0,
  };
}
