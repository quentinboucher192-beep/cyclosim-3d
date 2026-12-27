// « Mon Tour »: a race of several stages against the same virtual riders. The stages are
// taken from the library, cut to the time wished; the general ranking adds up the times,
// and there are points at each finish and at the top of the climbs.
// Kept in the settings: S.tour (the one that goes on), S.tours (those that are over).
import { dice } from '../ride/field.js';
import { BikePhysics } from '../sim/physics.js';

export const SHAPES = [['mixed', 'Un peu de tout'], ['flat', 'Plutôt plat'], ['mountain', 'Haute montagne']];
export const STAGES = [3, 5, 7], LENGTHS = [30, 45, 60, 90];
export const KINDS = { flat: ['Plaine', '#4ade80'], hilly: ['Vallonnée', '#fbbf24'], mountain: ['Montagne', '#f87171'] };
const ORDER = {
  mixed: ['flat', 'hilly', 'mountain', 'flat', 'hilly', 'mountain', 'mountain'], flat: ['flat', 'flat', 'hilly', 'flat', 'hilly', 'flat', 'hilly'], mountain: ['hilly', 'mountain', 'mountain', 'hilly', 'mountain', 'mountain', 'mountain'],
};
const FINISH = [25, 20, 16, 14, 12, 10, 8, 6, 4, 3, 2, 1];
// a climb is worth its length by its gradient: [from, name, points]
const TOPS = [[80000, 'hors catégorie', [20, 15, 12, 10, 8, 6, 4, 2]], [64000, '1re catégorie', [10, 8, 6, 4, 2, 1]], [32000, '2e catégorie', [5, 3, 2, 1]], [16000, '3e catégorie', [2, 1]], [8000, '4e catégorie', [1]]];
export const topOf = (length, avg) => TOPS.find((t) => length * avg >= t[0]) || null;

// Seconds for each hundredth of a route, from the profile of its card
function times(meta, watts, bike) {
  const phys = new BikePhysics(bike), known = new Map(), step = meta.distance / meta.prof.g.length;
  return meta.prof.g.map((x) => {
    const k = Math.max(-15, Math.min(25, Math.round(x * 2) / 2));
    if (!known.has(k)) {
      let lo = 0.8, hi = 19;
      for (let i = 0; i < 20; i++) {
        const m = (lo + hi) / 2;
        if (phys.powerFor(m, k, 300) > watts) hi = m;
        else lo = m;
      }
      known.set(k, lo);
    }
    return step / known.get(k);
  });
}

// The stage that a route makes for a time wished (s), or null
export function stageOf(meta, sec, watts, bike) {
  if (!meta.prof || !meta.prof.g || meta.prof.g.length < 10 || !(meta.distance > 1500)) return null;
  const T = times(meta, watts, bike), all = T.reduce((a, t) => a + t, 0), n = T.length;
  let from = 0, laps = 1, time = all;
  if (all > sec * 1.2) {
    // too long: its end, where it is decided
    time = 0;
    for (from = n; from > 0 && time < sec; from--) time += T[from - 1];
  } else if (all < sec * 0.7) {
    // too short: laps, or there and back
    const one = meta.closed ? all : all + times({ ...meta, prof: { g: meta.prof.g.map((x) => -x) } }, watts, bike).reduce((a, t) => a + t, 0);
    laps = Math.min(12, Math.round(sec / one));
    if (!laps || (!meta.closed && laps * one > sec * 1.35)) return all > sec * 0.45 ? make(0, 1, all) : null;
    if (!meta.closed) return { ...make(0, laps, one * laps), back: true, length: Math.round(meta.distance * 2 * laps) };
    time = all * laps;
  }
  return make(from, laps, time);
  function make(i0, L, t) {
    const E = meta.prof.e, start = i0 ? Math.round((meta.distance * i0) / n / 100) * 100 : 0, length = (meta.distance - start) * L;
    let up = 0;
    for (let i = Math.max(1, i0 + 1); i < E.length; i++) up += Math.max(0, E[i] - E[i - 1]);
    up = Math.round((i0 ? up : Math.max(up, meta.ascent || 0)) * L);
    const steep = up / (length / 1000);
    return { routeId: meta.id, name: meta.name, start, end: Math.round(meta.distance * 10) / 10, laps: L, length: Math.round(length), up, time: Math.round(t), kind: steep < 7 ? 'flat' : steep < 25 ? 'hilly' : 'mountain' };
  }
}

/** A Tour, before its start. o: { routes (metas), count, minutes, shape, seed, watts, bike, skip: { stage: how many other routes were asked for } } -> stages */
export function drawStages({ routes, count, minutes, shape = 'mixed', seed, watts, bike, skip = {} }) {
  const all = routes.map((r) => stageOf(r, minutes * 60, watts, bike)).filter(Boolean), random = dice(seed), used = [];
  if (!all.length) return [];
  const kinds = ORDER[shape].slice(0, count), rank = { flat: 0, hilly: 1, mountain: 2 }, luck = new Map(all.map((s) => [s.routeId, random()]));
  return kinds.map((kind, i) => {
    // (the kind wished first, then what is the least like a stage already there)
    const cost = (s) => Math.abs(rank[s.kind] - rank[kind]) * 3 + used.filter((u) => u === s.routeId).length * 4 + Math.abs(Math.log(s.time / (minutes * 60))) * 3 + luck.get(s.routeId), list = [...all].sort((a, b) => cost(a) - cost(b));
    const s = list[(skip[i] || 0) % list.length];
    used.push(s.routeId);
    return { ...s };
  });
}

// The tops of a stage, along the way as it is ridden: [{ at (m), name, cat, points }]
export function topsOf(stage, portions) {
  const out = [], lap = (stage.end - stage.start) * (stage.back ? 2 : 1), all = stage.laps * lap;
  for (let L = 0; L < stage.laps; L++) for (const p of portions) {
    const t = p.end > stage.start && topOf(p.end - Math.max(p.start, stage.start), p.avg);
    if (t && p.end <= stage.end + 1) out.push({ at: Math.min(all - 1, L * lap + p.end - stage.start), name: p.name, cat: t[1], points: t[2] });
  }
  return out;
}

/** A stage is over. rows: [{ k (0: me), name, shirt, sec, tops: [s] }] in the order of the finish -> what is kept of it */
export function closeStage(rows, tops) {
  const points = {}, climbs = {}, won = tops.map((t, i) => {
    const order = rows.filter((r) => r.tops && r.tops[i] > 0).sort((a, b) => a.tops[i] - b.tops[i]);
    order.slice(0, t.points.length).forEach((r, j) => (climbs[r.k] = (climbs[r.k] || 0) + t.points[j]));
    return { name: t.name, cat: t.cat, first: order.length ? order[0].k : null };
  });
  rows.forEach((r, i) => (points[r.k] = FINISH[i] || 0));
  return { rows: rows.map((r) => [r.k, Math.round(r.sec * 10) / 10]), points, climbs, tops: won };
}

// The rankings after the stages ridden: { done, general: [{k, name, shirt, sec, gap}], points, climbs, lead, green, climber }
export function standings(tour) {
  const ridden = tour.stages.filter((s) => s.done), who = [{ k: 0, name: 'Vous', shirt: tour.shirt }, ...tour.riders];
  const sum = (r, f) => ridden.reduce((a, s) => a + (f(s.done, r.k) || 0), 0), last = ridden.length ? ridden[ridden.length - 1].done.rows.map((q) => q[0]) : [];
  const all = who.map((r) => ({ ...r, sec: sum(r, (d, k) => (d.rows.find((q) => q[0] === k) || [])[1]), pts: sum(r, (d, k) => d.points[k]), top: sum(r, (d, k) => d.climbs[k]) }));
  const general = [...all].sort((a, b) => a.sec - b.sec || last.indexOf(a.k) - last.indexOf(b.k)).map((r, i, L) => ({ ...r, gap: r.sec - L[0].sec }));
  const by = (f) => all.filter((r) => r[f] > 0).sort((a, b) => b[f] - a[f] || a.sec - b.sec);
  const points = by('pts'), climbs = by('top');
  return { done: ridden.length, general, points, climbs, lead: ridden.length ? general[0].k : null, green: points.length ? points[0].k : null, climber: climbs.length ? climbs[0].k : null };
}
export const nextStage = (tour) => tour.stages.findIndex((s) => !s.done);
export const nth = (n) => (n === 1 ? '1er' : `${n}e`);
