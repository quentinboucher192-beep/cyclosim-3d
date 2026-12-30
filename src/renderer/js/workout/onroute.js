// A session laid on a route: each effort gets the stretch of road that suits it
// (a steady climb of the right length, ridden once or in laps), the easy parts get
// gentle road. Worked out again each time from the FTP and the weight: more watts
// go further in the same time, so the stretches follow.
import { expandWorkout, stepWatts } from './workout.js';
import { BikePhysics } from '../sim/physics.js';
import { RidePath } from '../route/ridepath.js';

const HARD = 0.76; // of the FTP: from here on it is an effort
const SHORT = 90; // s: a rest that short belongs to the effort around it (30/30, over-under)
const TURNS = [1, 2, 3, 4, 6, 8, 12];

// Ridden as one feels: a test is an effort at about the FTP, anything else is easy
const isTest = (st) => st.from == null && /test/i.test(st.label || '');
const wattsAt = (st, f, ftp) => stepWatts(st, f, ftp) ?? ftp * (isTest(st) ? 1.03 : 0.6);

// The blocks of the session: { from, count (steps), sec, watts (mean), hard, ramp }
export function blocksOf(workout, ftp) {
  const { steps } = expandWorkout(workout, ftp);
  if (!steps.length) return [];
  const mean = (s) => (wattsAt(s, 0, ftp) + wattsAt(s, 1, ftp)) / 2;
  const make = (from, to, hard) => {
    const list = steps.slice(from, to), sec = list.reduce((a, s) => a + s.duration, 0);
    return { from, count: to - from, start: list[0].start, sec, watts: list.reduce((a, s) => a + mean(s) * s.duration, 0) / sec, hard, list };
  };
  if (steps.some((s) => s.kind === 'ramptest')) return [{ ...make(0, steps.length, true), ramp: true, watts: ftp * 0.9 }];
  const group = (hard) => {
    const out = [];
    for (let i = 0, j; i < steps.length; i = j) {
      for (j = i + 1; j < steps.length && hard[j] === hard[i]; j++);
      out.push([i, j, hard[i]]);
    }
    return out;
  };
  const long = ([a, b]) => steps.slice(a, b).reduce((t, s) => t + s.duration, 0);
  let hard = steps.map((s) => mean(s) >= HARD * ftp);
  group(hard).forEach(([a, b, h], i, all) => !h && i && i < all.length - 1 && long([a, b]) <= SHORT && hard.fill(true, a, b));
  // (a few quick turns of the legs in a warm-up are no reason to change road)
  group(hard).forEach(([a, b, h]) => h && long([a, b]) <= SHORT && hard.fill(false, a, b));
  // (nor is one short block at the start, before the real efforts)
  const main = group(hard).filter(([, , h]) => h), most = Math.max(0, ...main.slice(1).map(long));
  if (main.length > 1 && long(main[0]) <= 300 && long(main[0]) < 0.6 * most) hard.fill(false, main[0][0], main[0][1]);
  return group(hard).map(([a, b, h]) => make(a, b, h));
}

// Speeds held at some watts, by gradient (m/s)
function speeds(phys, watts, top) {
  const v = new Float64Array(121);
  for (let i = 0; i <= 120; i++) {
    let lo = 0.8, hi = top;
    for (let k = 0; k < 24; k++) {
      const m = (lo + hi) / 2;
      if (phys.powerFor(m, (i - 60) / 2, 300) > watts) hi = m;
      else lo = m;
    }
    v[i] = lo;
  }
  return v;
}

function survey(route) {
  const { n, ds, length } = route, sum = () => new Float64Array(n);
  const g = sum(), g1 = sum(), g2 = sum(), low = sum(), steep = sum(), k = Math.max(1, Math.round(50 / ds));
  for (let i = 0; i < n; i++) g[i] = route.meanGrade(Math.max(0, i - k) * ds, Math.min(length, (i + k) * ds));
  for (let i = 1; i < n; i++) {
    g1[i] = g1[i - 1] + g[i];
    g2[i] = g2[i - 1] + g[i] * g[i];
    low[i] = low[i - 1] + (g[i] < 1 ? 1 : 0);
    steep[i] = steep[i - 1] + (Math.abs(g[i]) > 4 ? 1 : 0);
  }
  return { g, g1, g2, low, steep };
}

// What a stretch costs for an effort uphill: far from the slope wished (%), uneven,
// with flat or descent in it, to be ridden several times, very short
const climbing = (wish) => (c) => Math.max(0, Math.abs(c.mean - wish) - 1.5) + 0.35 * c.spread + 8 * c.low + 0.35 * (c.k - 1) + Math.max(0, (600 - c.len) / 150);

// The stretches of a route that suit an effort. still: the physics of the rider,
// cap: the speed never passed (m/s)
function finder(route, still, cap = 25) {
  const { n, ds } = route;
  const S = survey(route), clocks = new Map();
  // time to reach each point of the route at these watts
  const clock = (watts) => {
    const key = Math.round(watts);
    if (!clocks.has(key)) {
      const v = speeds(still, watts, cap), t = new Float64Array(n);
      for (let i = 1; i < n; i++) t[i] = t[i - 1] + ds / v[Math.max(0, Math.min(120, Math.round(S.g[i] * 2) + 60))];
      clocks.set(key, t);
    }
    return clocks.get(key);
  };
  const search = (b, value) => {
    const t = clock(b.watts), out = [], hop = Math.max(1, Math.round(25 / ds));
    for (const k of TURNS) {
      const want = b.sec / k;
      for (let i = 0, j = 0; i < n - 1; i += hop) {
        while (j < n - 1 && t[j] - t[i] < want) j++;
        if (t[j] - t[i] < want * 0.995) break;
        const m = j - i, len = m * ds;
        if (len < 200) continue;
        const mean = (S.g1[j] - S.g1[i]) / m, spread = Math.sqrt(Math.max(0, (S.g2[j] - S.g2[i]) / m - mean * mean));
        out.push({ i, j, k, mean, cost: value({ i, j, k, len, mean, spread, low: (S.low[j] - S.low[i]) / m, steep: (S.steep[j] - S.steep[i]) / m }) });
      }
    }
    if (!out.length) out.push({ i: 0, j: n - 1, k: Math.max(1, b.sec / t[n - 1]), mean: S.g1[n - 1] / n, cost: 99 }); // (the whole route is too short: laps of it)
    return out.sort((a, c) => a.cost - c.cost);
  };
  // different places, the best first
  const places = (list) => {
    const out = [];
    for (const c of list) {
      if (out.length > 5) break;
      if (out.every((o) => Math.min(o.j, c.j) - Math.max(o.i, c.i) < 0.35 * Math.min(o.j - o.i, c.j - c.i))) out.push(c);
    }
    return out;
  };
  return { S, clock, search, places };
}

/**
 * @param {Route} route
 * @param {{ ftp, weightKg, bikeKg, cda, crr }} rider
 * @param {object} picks  { key of an effort: how many times another stretch was asked for }
 * @returns {{ legs: object[], time: number, road: {s,e,g,length}, climbs: boolean }}
 *   road: the road as it is ridden, against the time
 */
export function layOut(route, workout, rider, picks = {}) {
  const { ftp } = rider, blocks = blocksOf(workout, ftp), { n, ds, length } = route;
  const phys = () => new BikePhysics({ riderKg: rider.weightKg, bikeKg: rider.bikeKg, cda: rider.cda, crr: rider.crr });
  const { S, clock, search, places } = finder(route, phys());

  const chosen = new Map();
  const effort = (b) => {
    const key = `${Math.round(b.sec / 15)}-${Math.round((100 * b.watts) / ftp)}`;
    if (!chosen.has(key)) {
      const p = b.watts / ftp, wish = b.ramp ? 4 : p < 0.9 ? 4.5 : p < 1.05 ? 6 : p < 1.25 ? 7 : 5;
      const all = places(search(b, climbing(wish)));
      chosen.set(key, { key, all, at: all[(picks[key] || 0) % all.length] });
    }
    return chosen.get(key);
  };
  const easy = (b, before, after) => {
    // from the top of the effort the road simply goes on, if it does not climb
    if (before) {
      const t = clock(b.watts), i = before.j;
      let j = i;
      while (j < n - 1 && t[j] - t[i] < b.sec) j++;
      if (t[j] - t[i] >= b.sec * 0.99 && (S.g1[j] - S.g1[i]) / (j - i) <= 2.5 && S.g.slice(i, j).every((g) => g < 6)) return { i, j, k: 1 };
    }
    return search(b, (c) => Math.max(0, Math.abs(c.mean - 0.5) - 1) + 0.3 * c.spread + 8 * c.steep + 0.5 * (c.k - 1) - (after && Math.abs(c.j - after.i) * ds < 40 ? 2.5 : 0))[0];
  };

  const efforts = blocks.filter((b) => b.hard), legs = [];
  let before = null, no = 0;
  blocks.forEach((b, i) => {
    let at, more = {};
    if (b.hard) {
      const e = effort(b);
      at = e.at;
      more = { key: e.key, choices: e.all.length, no: ++no };
    } else if (!efforts.length) at = { i: 0, j: n - 1, k: 1 }; // (all of it is easy: the route as it is)
    else at = easy(b, before, blocks[i + 1] ? effort(blocks[i + 1]).at : null);
    before = b.hard ? at : null;
    const start = at.i * ds, to = at.j * ds;
    legs.push({
      step: b.from, start, to, s0: 0, hard: b.hard, sec: b.sec, watts: b.watts, from: b.start, list: b.list, ...more,
      // (ridden once: some road is kept behind the end, for a rider quicker than expected)
      end: at.k === 1 && efforts.length ? Math.min(length, to + 0.15 * (to - start) + 100) : to,
      name: b.ramp || b.list.some(isTest) ? 'Test' : b.hard ? (efforts.length > 1 ? `Effort ${no} sur ${efforts.length}` : 'Effort') : !efforts.length ? 'Endurance' : !no ? 'Échauffement' : no === efforts.length ? 'Retour au calme' : 'Récupération',
    });
  });

  // The ride itself, second by second: distances, speeds, and the road felt
  const path = new RidePath(route, { mode: 'seance', legs }), ph = phys(), t = [], e = [], g = [], q = {}, km = [];
  let s = 0, time = 0, up = 0;
  legs.forEach((leg, k) => {
    path.enter(k, s, time);
    leg.s0 = s;
    leg.up = 0;
    leg.hardest = null;
    for (const st of leg.list) {
      for (let x = 0; x < st.duration; x++) {
        const w = wattsAt(st, x / st.duration, ftp), was = path.locate(s, q).d, y = route.elevationAt(was), grade = route.gradeAt(was);
        if (time % 5 === 0) {
          t.push(time);
          e.push(up);
          g.push(grade);
          km.push(s);
        }
        const s1 = s + ph.step(1, w, grade, y);
        if (!path.crossesTeleport(s, s1)) {
          const dy = path.elevationAt(s1) - y;
          up += dy;
          if (dy > 0) leg.up += dy;
        }
        s = s1;
        time++;
      }
    }
    leg.dist = s - leg.s0;
    leg.turns = leg.dist / (leg.end - leg.start);
    leg.speed = leg.dist / leg.sec;
    // (nothing hard: the time is over long before the route is, most often)
    if (!efforts.length && leg.dist < leg.to - leg.start) leg.stop = leg.start + leg.dist;
    leg.mean = route.meanGrade(leg.start, leg.stop ?? leg.to);
    if (leg.hard) {
      let at = leg.start;
      const last = Math.max(leg.start, leg.to - 100);
      for (let d = leg.start; d <= last; d += ds) if (route.meanGrade(d, d + 100) > route.meanGrade(at, at + 100)) at = d;
      leg.hardest = { d: at, grade: route.meanGrade(at, Math.min(length, at + 100)) };
    }
  });
  t.push(time);
  e.push(up);
  g.push(0);
  km.push(s);
  const top = efforts.length ? legs.filter((x) => x.hard) : [];
  return { legs, time, dist: s, road: { s: t, e, g, length: time }, ridden: (at) => km[Math.min(km.length - 1, Math.round(at / 5))], climbs: top.every((x) => x.mean >= 2.5) };
}

const FILL = 'Endurance';

// The efforts of a session spread over a whole route that takes much longer than it:
// where the road climbs as they need, and as evenly as that allows. Null: no room.
function spreadOut(route, workout, rider) {
  const { ftp } = rider, { n, ds, length } = route, phys = () => new BikePhysics({ riderKg: rider.weightKg, bikeKg: rider.bikeKg, cda: rider.cda, crr: rider.crr });
  const { S, clock } = finder(route, phys()), blocks = blocksOf(workout, ftp), first = blocks.findIndex((b) => b.hard), last = blocks.findLastIndex((b) => b.hard);
  const warm = blocks.slice(0, first), cool = blocks.slice(last + 1), units = [];
  // (a shorter effort that opens the legs stays just before the one it prepares)
  for (let i = first; i <= last; i += 2) {
    const next = blocks[i + 2], open = i === first && next && blocks[i].sec < 0.95 * next.sec;
    units.push({ list: open ? blocks.slice(i, i + 3) : [blocks[i]], rest: blocks[open ? i + 3 : i + 1] });
    if (open) i += 2;
  }
  units[units.length - 1].rest = null;
  const after = (i, b) => {
    const t = clock(b.watts), end = t[i] + b.sec;
    let lo = i, hi = n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[m] < end) lo = m + 1;
      else hi = m;
    }
    return lo; // (n: past the end)
  };
  const go = (i, list) => list.reduce((at, b) => (at < n ? after(at, b) : n), i);
  const easy = clock(0.65 * ftp), from = go(0, warm);
  let end = n - 1;
  for (const b of [...cool].reverse()) {
    const t = clock(b.watts), top = t[end];
    while (end > 0 && top - t[end] < b.sec) end--;
  }
  if (from >= end) return null;
  const hop = Math.max(1, Math.round(Math.max(25, length / 1200) / ds)), at = [];
  for (let i = from; i < end; i += hop) at.push(i);
  // each effort at each place: where it ends, where its rest ends, what the road costs
  const table = units.map((u) => at.map((i) => {
    let j = i, cost = 0, sum = 0;
    const most = Math.max(...u.list.map((b) => (b.hard ? b.sec : 0)));
    for (const b of u.list) {
      const a = j;
      j = go(a, [b]);
      if (j > end) return null;
      if (!b.hard || b.sec < 0.75 * most) continue;
      const m = Math.max(1, j - a), mean = (S.g1[j] - S.g1[a]) / m, p = b.watts / ftp;
      cost += b.sec * (4 * Math.max(0, -mean) + Math.min(12, climbing(p < 0.9 ? 4.5 : p < 1.05 ? 6 : 7)({ mean, len: 600, k: 1, spread: Math.sqrt(Math.max(0, (S.g2[j] - S.g2[a]) / m - mean * mean)), low: (S.low[j] - S.low[a]) / m })));
      sum += b.sec;
    }
    const r = u.rest ? go(j, [u.rest]) : j;
    return r > end ? null : { r, cost: cost / sum };
  }));
  const spare = easy[n - 1] - workoutTime(blocks), share = [0.6, ...units.slice(1).map(() => 1), 0.8], one = spare / share.reduce((a, b) => a + b, 0);
  if (spare < 600) return null;
  const uneven = (sec, k) => 3 * (sec / one - share[k]) ** 2;
  let best = table[0].map((c, x) => (c ? { v: c.cost + uneven(easy[at[x]] - easy[from], 0), way: [x] } : null));
  for (let k = 1; k < units.length; k++) {
    best = table[k].map((c, x) => {
      if (!c) return null;
      let v = Infinity, y = -1;
      for (let z = 0; z < x; z++) {
        if (!best[z] || table[k - 1][z].r > at[x]) continue;
        const w = best[z].v + uneven(easy[at[x]] - easy[table[k - 1][z].r], k);
        if (w < v) [v, y] = [w, z];
      }
      return y < 0 ? null : { v: v + c.cost, way: [...best[y].way, x] };
    });
  }
  let win = null;
  best.forEach((b, x) => {
    if (!b) return;
    const v = b.v + uneven(easy[end] - easy[table[units.length - 1][x].r], units.length);
    if (!win || v < win.v) win = { v, way: b.way };
  });
  if (!win) return null;

  // Ridden once to know how long the endurance lasts until each of these places
  const ph = phys(), segs = [];
  let s = 0;
  const step = (w) => (s += ph.step(1, ph.enough(w, route.gradeAt(s), route.elevationAt(s)), route.gradeAt(s), route.elevationAt(s)));
  const ride = (list) => {
    for (const b of list) for (const st of b.list) {
      for (let x = 0; x < st.duration && s < length; x++) step(wattsAt(st, x / st.duration, ftp));
      segs.push(st.from == null ? { type: 'free', duration: st.duration, label: st.label } : st.from === st.to ? { type: 'steady', duration: st.duration, power: st.from, unit: st.unit, label: st.label } : { type: 'ramp', duration: st.duration, from: st.from, to: st.to, unit: st.unit, label: st.label });
    }
  };
  const until = (d) => {
    let sec = 0;
    while (s < d && sec < 86400) {
      step(0.65 * ftp);
      sec++;
    }
    if (sec) segs.push({ type: 'steady', duration: sec, power: 65, label: FILL, till: true });
  };
  ride(warm);
  units.forEach((u, k) => {
    until(at[win.way[k]] * ds);
    ride(u.list);
    if (u.rest) ride([u.rest]);
  });
  until(end * ds);
  ride(cool);
  const tail = segs[segs.length - 1];
  for (let sec = 0; s < length && sec < 3600; sec++) {
    step(ftp * 0.45);
    tail.duration++;
  }
  return { ...workout, segments: segs };
}
const workoutTime = (blocks) => blocks.reduce((a, b) => a + b.sec, 0);

/**
 * The session on the whole route, once from one end to the other. Its efforts stay
 * as they are, laid on the climbs all along the road with endurance between them;
 * an easy session gets longer (or shorter) until the time fits the road. The warm-up
 * grows with the road. While riding, the easy parts end at a place, not at a time
 * (workout.marks, see WorkoutRunner): the efforts come where they are shown here.
 * @returns the same as layOut, and { workout: the one to ride, cut: the route is
 *   over before the efforts are }
 */
export function layWhole(route, workout, rider) {
  const { ftp } = rider, { length } = route;
  const ride = (w, seen = null) => {
    const ph = new BikePhysics({ riderKg: rider.weightKg, bikeKg: rider.bikeKg, cda: rider.cda, crr: rider.crr }), { steps, total } = expandWorkout(w, ftp);
    let s = 0, time = 0;
    for (const st of steps) for (let x = 0; x < st.duration && s < length; x++, time++) {
      const y = route.elevationAt(s), grade = route.gradeAt(s);
      if (seen) seen(time, s, y, grade);
      s += ph.step(1, ph.enough(wattsAt(st, x / st.duration, ftp), grade, y), grade, y);
    }
    return { s: Math.min(s, length), time, over: s >= length, total };
  };
  workout = longerStart(workout, ftp, () => ride({ segments: [{ type: 'steady', duration: 86400, power: 65 }] }).time, (w) => ride(w).over);
  // the easy part that takes the time that is left: the longest one of an easy
  // session, or else some endurance after the last effort
  const segs = workout.segments.map((b) => ({ ...b })), easy = !blocksOf(workout, ftp).some((b) => b.hard);
  let at = -1;
  if (easy) segs.forEach((b, i) => b.type === 'steady' && (at < 0 || b.duration > segs[at].duration) && (at = i));
  if (at < 0) {
    at = segs.length > 1 ? segs.length - 1 : segs.length;
    segs.splice(at, 0, { type: 'steady', duration: 1, power: 65, label: 'Endurance jusqu’à la fin du parcours' });
  }
  const make = (sec) => ({ ...workout, segments: segs.map((b, i) => (i === at ? { ...b, duration: sec, till: true } : b)) });
  let lo = 1, hi = 60;
  while (hi < 86400 && !ride(make(hi)).over) hi *= 2;
  for (let k = 0; k < 18 && hi - lo > 5; k++) {
    const m = (lo + hi) / 2;
    if (ride(make(m)).over) hi = m;
    else lo = m;
  }
  const none = !easy && ride(workout).over, wide = none || easy ? null : spreadOut(route, workout, rider), w = none ? workout : wide || make(Math.ceil(hi));
  const t = [], e = [], g = [], km = [], where = [], own = expandWorkout(w, ftp).steps;
  let up = 0, last = null;
  const end = ride(w, (time, s, y, grade) => {
    if (last != null) up += y - last;
    last = y;
    where.push(s);
    if (time % 5) return;
    t.push(time);
    e.push(up);
    g.push(grade);
    km.push(s);
  });
  t.push(end.time);
  e.push(up);
  g.push(0);
  km.push(end.s);
  const blocks = blocksOf(w, ftp).filter((b) => b.start < end.time), count = blocks.filter((b) => b.hard).length;
  let no = 0;
  const rest = (b) => b.list.some((x) => x.label === FILL);
  const legs = blocks.map((b) => {
    const start = where[b.start], to = Math.max(start + 20, where[b.start + b.sec] ?? end.s), sec = Math.min(b.sec, end.time - b.start), top = route.steepest(start, to);
    if (b.hard) no++;
    return { step: b.from, start, to, end: to, s0: start, hard: b.hard, sec, watts: b.watts, from: b.start, list: b.list, no: b.hard ? no : undefined, choices: 1, turns: 1, speed: (to - start) / sec, mean: route.meanGrade(start, to), up: route.ascentBetween(start, to), top,
      name: b.ramp || b.list.some(isTest) ? 'Test' : b.hard ? (count > 1 ? `Effort ${no} sur ${count}` : 'Effort') : !count ? 'Endurance' : !no ? (rest(b) ? 'Échauffement puis endurance' : 'Échauffement') : no === count ? 'Endurance jusqu’à la fin' : rest(b) ? 'Récupération puis endurance' : 'Récupération' };
  });
  const marks = none ? null : [...own.map((x) => where[x.start] ?? length), length];
  return { whole: true, spread: !!wide, workout: marks ? { ...w, marks } : w, cut: end.over && end.time < end.total - 60, legs, time: end.time, dist: end.s, road: { s: t, e, g, length: end.time }, ridden: (x) => km[Math.min(km.length - 1, Math.round(x / 5))], climbs: true };
}

// A warm-up of ten minutes is short for three hours: up to twice as long, 20 min at most
function longerStart(workout, ftp, time, over) {
  const [b, next] = workout.segments, { steps, total } = expandWorkout(workout, ftp), k = Math.min(2, time() / total);
  if (!next || k < 1.15 || !(b.type === 'ramp' || b.type === 'steady') || steps.some(isTest) || Math.max(wattsAt(steps[0], 0, ftp), wattsAt(steps[0], 1, ftp)) >= HARD * ftp || b.duration >= 1200) return workout;
  if (workout.segments.every((x) => x === b || !(x.duration > b.duration)) && !workout.segments.some((x) => x.type === 'intervals')) return workout; // (it is the session itself)
  const w = { ...workout, segments: [{ ...b, duration: Math.min(1200, Math.round((b.duration * k) / 60) * 60) }, ...workout.segments.slice(1)] };
  return over(w) ? workout : w;
}

// What a ride keeps of them
export const pathOf = (legs) => ({ mode: 'seance', legs: legs.map(({ step, start, end, to, s0, name, hard, sec, stop }) => ({ step, start, end, to, s0, name, hard, sec, ...(stop ? { stop } : {}) })) });

/**
 * A ride outside on a real road: nobody is carried back to the foot of a climb, so
 * a climb that is ridden again is first ridden down. The watts are only there to
 * estimate the times (there is no power meter outside).
 * @param {{ min, steps }} out  what the plan asks for (ftpplan.js)
 * @param {object[]} climbs  the climbs of the route (route/climbs.js)
 * @returns {{ parts, time, dist, laps, short, poor }}  parts: { name, start, to, from, sec, step, up, hard, times, down }
 */
export function layOutside(route, out, rider, climbs, pick = 0) {
  const { n, ds, length } = route, { S, clock, search, places } = finder(route, new BikePhysics({ riderKg: rider.weightKg, bikeKg: rider.bikeKg, cda: rider.cda, crr: rider.crr }), 12.5);
  const power = ([lo, hi]) => rider.ftp * Math.max(0.45, Math.min(1.02, 0.5 + ((lo + hi) / 200 - 0.6) * 1.57));
  const { steps } = out, slow = clock(power([65, 75])), index = (d) => Math.min(n - 1, Math.round(d / ds)), base = (a, b) => slow[b] - slow[a];
  const parts = [], m = steps[0].label === 'Échauffement' && /^(?:(\d+) × )?(\d+) min/.exec(steps[1].time);
  let time = 0, dist = 0, poor = false;
  const add = (name, i, j, step, sec, more = {}) => {
    parts.push({ name, start: i * ds, to: j * ds, from: time, sec, step, up: route.ascentBetween(i * ds, j * ds), mean: route.meanGrade(i * ds, j * ds), ...more });
    time += sec;
    dist += (more.times ? 2 * more.times - 1 : 1) * (j - i) * ds;
  };
  if (m) {
    const many = +(m[1] || 1), watts = power(steps[1].hr), away = Math.min(length * 0.2, 6000);
    const ranked = places(search({ sec: m[2] * 60, watts }, (c) => climbing(5.5)(c) + (c.i * ds < away ? 4 : 0)));
    poor = ranked[0].mean < 2 || ranked[0].k > 4;
    const from = pick % ranked.length, list = [...ranked.slice(from), ...ranked.slice(0, from)], first = list[0];
    // as many different climbs as there are good ones, else the best of them again
    const good = [];
    for (const c of list) if (good.length < many && (c === first || (c.k === 1 && c.mean >= 3 && c.cost < first.cost + 1.5)) && good.every((o) => c.i >= o.j || c.j <= o.i)) good.push({ ...c, efforts: 0 });
    for (let e = 0; e < many; e++) good[e % good.length].efforts++;
    good.sort((a, b) => a.i - b.i);
    let at = 0, no = 0;
    const up = clock(watts), rest = steps.find((s) => s.label === 'Entre deux') || steps[0], last = steps[steps.length - 1];
    for (const c of good) {
      const i = Math.max(at, c.i), times = Math.max(1, Math.round(c.efforts * c.k)), one = up[c.j] - up[i], down = ((c.j - i) * ds) / 9;
      if (i > at) add(no ? 'Entre deux' : 'Échauffement', at, i, no ? rest : steps[0], base(at, i));
      const who = c.efforts > 1 ? `Efforts ${no + 1}${c.efforts > 2 ? ' à' : ' et'} ${no + c.efforts}` : many > 1 ? `Effort ${no + 1}` : steps[1].label;
      no += c.efforts;
      if (c.j > i) add(who, i, c.j, steps[1], times * one + (times - 1) * down, { hard: true, times, one, down });
      at = Math.max(at, c.j);
    }
    if (at < n - 1) add('Le reste de la sortie', at, n - 1, last, base(at, n - 1));
  } else {
    // (an hour to hold back, if there is one, then the rest)
    const hour = steps[0].time === '1 h' && steps.length > 1 ? 3600 : 0;
    let j = 0;
    while (hour && j < n - 1 && slow[j] < hour) j++;
    if (hour) add(steps[0].label, 0, j, steps[0], slow[j]);
    if (j < n - 1) add(hour ? steps[1].label : steps[0].label, j, n - 1, steps[hour ? 1 : 0], base(j, n - 1));
    const most = steps.find((s) => /côtes|bosses/i.test(s.label) && s !== steps[0]);
    if (most) for (const c of climbs) {
      const i = index(c.start), k = index(c.end);
      if (k > i) parts.push({ name: c.name || 'Côte', start: c.start, to: c.end, from: slow[i], sec: clock(power(most.hr))[k] - clock(power(most.hr))[i], step: most, up: route.ascentBetween(c.start, c.end), mean: route.meanGrade(c.start, c.end), hard: true, climb: true });
    }
    parts.sort((a, b) => a.start - b.start || !!a.climb - !!b.climb);
  }
  const laps = m ? 1 : Math.max(1, Math.round((out.min * 60) / time));
  return { parts, time, dist, laps, left: out.min * 60 - time, poor };
}
