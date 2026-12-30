// « Et si… ? »: the kind of rider one is, from the best efforts, and the time it takes to go
// up the great climbs with other watts, another weight, another bike. Estimates.
import { COLS } from '../route/cols.js';
import { Route } from '../route/route.js';
import { BikePhysics } from '../sim/physics.js';
import { counts } from './palmares.js';

// W/kg of a beginner and of the best in the world, by duration: the usual marks of
// coaches. They only serve to compare one's own durations with each other.
const MARKS = { 5: [10.17, 24.04], 60: [5.64, 11.5], 300: [2.33, 7.6], 1200: [1.96, 6.74] };
export const TYPES = {
  5: ['Sprinteur', 'Votre force, c’est l’explosion : le sprint final est pour vous.', 'bolt'],
  60: ['Puncheur', 'Les côtes courtes et les coups durs vous vont bien.', 'trend'],
  300: ['Attaquant', 'Cinq minutes très fort : de quoi partir et ne plus être repris.', 'target'],
  1200: ['Rouleur-grimpeur', 'Plus l’effort dure, plus vous êtes à votre place : les longs cols sont votre terrain.', 'mountain'],
};
export function riderType(metas, kg, now = Date.now()) {
  const list = metas.filter((m) => counts(m) && m.curve && now - new Date(m.createdAt) < 180 * 864e5), at = Object.entries(MARKS).map(([d, [lo, hi]]) => {
    const m = list.reduce((a, q) => ((q.curve[d] || 0) / (q.weightKg || kg) > a ? (q.curve[d] || 0) / (q.weightKg || kg) : a), 0);
    return { d: +d, wkg: m, score: (m - lo) / (hi - lo) };
  });
  if (at.some((q) => !q.wkg)) return null;
  const mean = at.reduce((a, q) => a + q.score, 0) / 4, by = [...at].sort((a, b) => b.score - a.score);
  return { list: at.map((q) => ({ ...q, off: q.score - mean })), best: by[0].d, worst: by[3].d, even: by[0].score - by[3].score < 0.08 };
}

const known = new Map();
// A climb as pieces of road: { id, name, from, km, up, road: [[m, %, altitude]] }
export function climb(id) {
  if (!known.has(id)) {
    const c = COLS.find((q) => q.id === id);
    known.set(id, { id, name: c.name, from: c.from, km: c.km, up: c.up, road: roadOf(new Route({ id, name: c.name, points: c.points() })) });
  }
  return known.get(id);
}
// (the ten best known: the others can be added in the box)
export const climbs = () => COLS.filter((c) => c.first).map((c) => climb(c.id));
export function roadOf(route) {
  const n = Math.max(40, Math.min(400, Math.round(route.length / 100))), step = route.length / n;
  return Array.from({ length: n }, (_, i) => [step, route.meanGrade(i * step, (i + 1) * step), route.elevationAt((i + 0.5) * step)]);
}

// What is held for a time, as a part of the threshold: a little more than it for less
// than an hour, a little less for longer
const held = (sec, b) => 1 + b.w / (b.cp * Math.max(120, Math.min(3600, sec))) - (sec > 3600 ? 0.075 * Math.log2(sec / 3600) : 0);

/** Seconds on a road for a rider. b: { cp, w } (see battery.js); bike: { riderKg, bikeKg, cda, crr } -> { sec, watts } */
export function timeOn(road, b, bike) {
  const phys = new BikePhysics(bike);
  let sec = 2400, watts = b.cp;
  // (the watts held depend on the time, and the time on the watts)
  for (let k = 0; k < 7; k++) {
    watts = b.cp * Math.min(1.5, held(sec, b));
    let t = 0;
    for (const [m, g, alt] of road) {
      let lo = 0.6, hi = 17;
      for (let i = 0; i < 18; i++) {
        const v = (lo + hi) / 2;
        if (phys.powerFor(v, g, alt) > watts) hi = v;
        else lo = v;
      }
      t += m / lo;
    }
    if (Math.abs(t - sec) < 0.5) break;
    sec = t;
  }
  return { sec, watts };
}
// The watts that gain as much as one kilo less, on this road
export function wattsPerKilo(road, b, bike) {
  const aim = timeOn(road, b, { ...bike, riderKg: bike.riderKg - 1 }).sec, now = timeOn(road, b, bike).sec, ten = timeOn(road, { ...b, cp: b.cp + 10 }, bike).sec;
  return (10 * (now - aim)) / (now - ten);
}
