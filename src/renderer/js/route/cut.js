// Cuts a road into portions (climbs, descents, false flats, flat and rolling
// parts) where the terrain changes, and nowhere else.
//
// The climbs come first, whatever the rest of the road is: every rise from its
// foot, where the slope passes 2.5 %, to its top; two rises with a short dip or
// a flat part between them are one climb. What lies between the climbs is then
// described with as few portions as possible: every kind stands for a range of
// gradients, a stretch costs the height (m) by which the road leaves that
// range, one more portion costs a few metres, and the cheapest description is
// found exactly (dynamic programming). A list that is too long to be useful
// loses the smallest changes first, then the smallest climbs, everywhere on the
// road: a hill is never hidden while a smaller one is shown.

const STEP = 25; // m
const LOW = 1, HIGH = 3; // % between flat, false flat and descent, for one step
export const CLIMB_GRADE = 2.5, FALSE_FLAT = 1; // % on average, for a portion
const SLACK = 12; // m lost against 2.5 % after its top: the rise is over
const SHORT = 220; // m, too short to be a portion of its own
const SIZE = 19, GREAT = 40; // m, what a rise must weigh to be a climb, and to be shown even in a long list (60 m at 5 %)
const CHANGE = [11, 30]; // m, what one more portion between them must be worth: at first, and on a road that changes all the time

// How far (%) a gradient is out of the range of each kind.
const RANGE = {
  descent: (g) => Math.max(0, g + HIGH),
  down: (g) => Math.max(0, g + LOW, -HIGH - g),
  flat: (g) => Math.max(0, Math.abs(g) - LOW),
  up: (g) => Math.max(0, g - HIGH, LOW - g),
  // many small hills, none of them worth a name: a bit dearer than a range that
  // fits, much cheaper than changing at every bump
  rolling: (g) => 0.45 + Math.max(0, Math.abs(g) - 2.8),
};
const KINDS = Object.keys(RANGE), K = KINDS.length;

// Portions a rider can use on such a distance: 8 for 15 km, 9 for 30, 12 for 60.
// (more on a road with many climbs: up to 1.7 times, 3 times when they are great)
export const usefulCount = (length) => Math.floor(5 + 0.91 * Math.sqrt(length / 1000));

// Kind of a stretch from its own figures: the only rule of the application, so
// that the same gradient always gets the same word.
export function kindOf({ avg, gain, loss, length }) {
  if (avg >= CLIMB_GRADE) return 'climb';
  if (avg <= -CLIMB_GRADE) return 'descent';
  const hilly = gain + loss > Math.max(30, length * 0.011);
  // a false flat goes one way: with real ups and downs in it, it is rolling
  const back = avg > 0 ? loss / (gain || 1) : gain / (loss || 1);
  if (Math.abs(avg) >= FALSE_FLAT && !(hilly && back > 0.4)) return avg > 0 ? 'up' : 'down';
  return hilly ? 'rolling' : 'flat';
}

export const goesDown = (kind) => kind === 'descent' || kind === 'down';

// The rises of the road (e: altitudes), each from its foot to its top.
function risesOf(e, ds) {
  // altitude above a road that goes up at 2.5 % all the time
  const h = e.map((v, i) => v - (i * ds * CLIMB_GRADE) / 100), out = [];
  let lo = 0, hi = -1;
  for (let i = 1; i < h.length; i++) {
    if (hi < 0) {
      if (h[i] < h[lo]) lo = i;
      else if (h[i] - h[lo] >= SLACK) hi = i;
    } else if (h[i] > h[hi]) hi = i;
    else if (h[hi] - h[i] >= SLACK) {
      out.push({ a: lo, b: hi });
      lo = i;
      hi = -1;
    }
  }
  if (hi >= 0) out.push({ a: lo, b: hi });
  // A dip or a flat part does not break a long climb: what it costs is weighed
  // against what there is on both sides of it, the smallest dip first.
  const worth = (p) => h[p.b] - h[p.a];
  for (;;) {
    let best = -1, least = 1;
    for (let i = 0; i + 1 < out.length; i++) {
      const A = out[i], B = out[i + 1], wa = worth(A), wb = worth(B);
      if ((B.a - A.b) * ds > 300 + 0.15 * (B.b - A.a) * ds) continue;
      const dip = (h[A.b] - h[B.a]) / (0.35 * Math.min(wa, wb) + 0.05 * Math.max(wa, wb));
      if (dip <= least) (least = dip), (best = i);
    }
    if (best < 0) break;
    out.splice(best, 2, { a: out[best].a, b: out[best + 1].b });
  }
  return out.map((p) => ({ ...p, worth: worth(p) }));
}

// The cheapest description of the road from step a to step b, when one more
// portion costs `change` metres.
function describe(g, ds, a, b, change) {
  const n = b - a, from = new Uint8Array(n * K), cost = new Float64Array(K); // from: kind of the step before
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let k = 1; k < K; k++) if (cost[k] < cost[best]) best = k;
    const turn = i ? cost[best] + change : Infinity;
    for (let k = 0; k < K; k++) {
      from[i * K + k] = cost[k] <= turn ? k : best;
      cost[k] = Math.min(cost[k], turn) + (RANGE[KINDS[k]](g[a + i]) * ds) / 100;
    }
  }
  let k = 0;
  for (let c = 1; c < K; c++) if (cost[c] < cost[k]) k = c;
  const parts = [];
  for (let i = n - 1, end = n; i >= 0; i--) {
    const p = from[i * K + k];
    if (i && p === k) continue;
    parts.push({ a: a + i, b: a + end });
    end = i;
    k = p;
  }
  return parts.reverse();
}

/**
 * @param {(d: number) => number} elevAt  altitude (m) at a distance (m)
 * @param {number} length  m
 * @returns {{ start, end, kind }[]}  the whole road, without gaps
 */
export function cutRoad(elevAt, length) {
  if (!(length > 200)) return [];
  const n = Math.max(8, Math.min(12000, Math.round(length / STEP)));
  const ds = length / n;
  const e = new Float64Array(n + 1), g = new Float64Array(n);
  // height climbed and lost since the start (every 5 m, as in stretchFacts)
  const up = new Float64Array(n + 1), down = new Float64Array(n + 1);
  e[0] = elevAt(0) || 0;
  for (let i = 0, last = e[0]; i < n; i++) {
    let plus = 0, minus = 0;
    for (let q = 1; q <= 5; q++) {
      const v = elevAt((i + q / 5) * ds) || 0;
      if (v > last) plus += v - last;
      else minus += last - v;
      last = v;
    }
    e[i + 1] = last;
    g[i] = ((e[i + 1] - e[i]) / ds) * 100;
    up[i + 1] = up[i] + plus;
    down[i + 1] = down[i] + minus;
  }
  const kind = (p) => {
    const len = (p.b - p.a) * ds;
    return kindOf({ avg: ((e[p.b] - e[p.a]) / len) * 100, gain: up[p.b] - up[p.a], loss: down[p.b] - down[p.a], length: len });
  };
  // Neighbours of the same kind are one portion.
  const joined = (list) => {
    for (;;) {
      const out = [];
      for (const p of list) {
        const last = out[out.length - 1], k = kind(p);
        if (last && last.kind === k) last.b = p.b;
        else out.push({ a: p.a, b: p.b, kind: k });
      }
      if (out.length === list.length) return out;
      list = out;
    }
  };
  // The height counts as much as the slope: 90 m at 4 % weigh more than 50 at 12.
  const size = (p) => {
    const height = e[p.b] - e[p.a];
    return Math.sqrt(Math.max(0, height) * Math.max(0, height - ((p.b - p.a) * ds * CLIMB_GRADE) / 100));
  };
  const short = Math.ceil(SHORT / ds);
  const rises = risesOf(e, ds).map((p) => ({ ...p, size: size(p) })).filter((p) => p.size >= SIZE);
  const sizes = rises.map((p) => p.size).sort((p, q) => q - p);
  // The road with its `count` greatest climbs.
  const cut = (count, change) => {
    const least = count ? sizes[count - 1] : Infinity, climbs = [];
    for (const { a, b, worth, size } of rises) {
      const last = climbs[climbs.length - 1];
      if (size < least) continue;
      if (last && a - last.b < short) (last.b = b), (last.worth += worth);
      else climbs.push({ a: a < short ? 0 : a, b, worth, climb: true });
    }
    const end = climbs[climbs.length - 1];
    if (end && n - end.b < short) end.b = n;
    const list = [];
    let at = 0;
    for (const p of [...climbs, { a: n, b: n }]) {
      const before = p.a > at ? describe(g, ds, at, p.a, change) : [], last = before[before.length - 1];
      // a great climb has the end of its approach with it when that goes up already
      const lost = last && ((last.b - last.a) * ds * CLIMB_GRADE) / 100 - (e[last.b] - e[last.a]);
      if (p.climb && last && e[last.b] >= e[last.a] && lost < 0.01 * p.worth) p.a = before.pop().a;
      list.push(...before);
      if (p.climb) list.push(p);
      at = p.b;
    }
    // no small climb between the others once a greater one was left out
    for (let i = 0; count < sizes.length && i < list.length; i++) {
      if (list[i].climb || kind(list[i]) !== 'climb' || size(list[i]) >= least) continue;
      const j = [i - 1, i + 1].filter((q) => list[q] && !list[q].climb).sort((p, q) => list[p].b - list[p].a - (list[q].b - list[q].a))[0];
      if (j === undefined) continue;
      const first = Math.min(i, j);
      list.splice(first, 2, { a: list[first].a, b: list[first + 1].b });
      i = -1;
    }
    return joined(list);
  };
  // Too many portions: what lies between the climbs loses its details first.
  const most = usefulCount(length);
  let count = sizes.length, change = CHANGE[0], list = cut(count, change);
  while (list.length > most && change < CHANGE[1]) {
    const next = cut(count, (change *= 1.06));
    if (list.length <= 1.15 * most && most - next.length > list.length - most) break; // (rather one too many than three too few)
    list = next;
  }
  // Then the smallest climbs go.
  while (count && list.length > (sizes[count - 1] < GREAT ? 1.7 : 3) * most) list = cut(--count, change);
  if (count < sizes.length) {
    // hills of the same size stay or go together
    let k = count;
    while (k && sizes[k - 1] < 1.1 * sizes[count]) k--;
    if (k < count && (k >= count / 2 || sizes[count] < GREAT)) list = cut(k, change);
  }
  return list.map((p, i) => ({ start: p.a * ds, end: i === list.length - 1 ? length : p.b * ds, kind: p.kind }));
}

/**
 * Figures of a stretch ridden from `start` to `end` on this altitude function.
 * `max`: steepest gradient (over 20 m, as gradeAt in route.js), downhill for a
 * stretch that goes down (`steep`: both).
 */
export function stretchFacts(elevAt, start, end) {
  const length = Math.max(1, end - start), n = Math.max(2, Math.round(length / 5)), ds = length / n;
  const e = new Float64Array(n + 1);
  let gain = 0, loss = 0;
  for (let i = 0; i <= n; i++) {
    e[i] = elevAt(start + i * ds) || 0;
    if (!i) continue;
    if (e[i] > e[i - 1]) gain += e[i] - e[i - 1];
    else loss += e[i - 1] - e[i];
  }
  const w = Math.min(n, Math.max(1, Math.round(20 / ds)));
  let up = -Infinity, down = Infinity;
  for (let i = 0; i + w <= n; i++) {
    const g = ((e[i + w] - e[i]) / (w * ds)) * 100;
    if (g > up) up = g;
    if (g < down) down = g;
  }
  const avg = ((e[n] - e[0]) / length) * 100;
  const kind = kindOf({ avg, gain, loss, length }), steep = { up, down };
  return { length, kind, gain, loss, avg, max: goesDown(kind) ? down : up, steep, e0: e[0], e1: e[n] };
}
