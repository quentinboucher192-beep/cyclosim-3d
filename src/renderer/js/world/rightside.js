// Where one rides on the road: in the middle of the lane on the right, a little
// to the right of a road that has one lane only. Never in the distance ridden,
// which stays that of the route.
import { ROAD_HALF } from './terrain.js';
import { wider } from './lanes.js';
import { turnsBack } from './turnback.js';

const EDGE = 0.45, SOFT = 12; // (m: kept from the edge of the asphalt; to go from one place to another)

const halfAt = (route, i) => (route.onRing && route.onRing[i] ? route.rings[route.ringId[i]].ringHalf : ROAD_HALF + wider(route, i));

// metres to the right of the middle at each point of the route, dir: 1 or -1
// (ridden the other way: the bends turn the other way)
function placesOf(route, dir) {
  const { n, ds, tx, tz, lanes, onRing } = route, T = new Float32Array(n), w = Math.max(1, Math.round(6 / ds)), soft = Math.max(1, Math.round(SOFT / ds));
  for (let i = 0; i < n; i++) {
    const half = halfAt(route, i), k = (lanes && lanes[i]) || 2;
    let v = onRing && onRing[i] ? Math.min(1, half * 0.3) : k === 1 ? 0.7 : half * (1 - 1 / k);
    // (inside of a tight bend, never closer to its centre than half of its radius)
    const a = Math.max(0, i - w), b = Math.min(n - 1, i + w), turn = Math.atan2(tx[a] * tz[b] - tz[a] * tx[b], tx[a] * tx[b] + tz[a] * tz[b]) * dir;
    if (turn > 0.05) v = Math.min(v, (0.5 * (b - a) * ds) / turn);
    T[i] = Math.min(v, half - EDGE);
  }
  for (let i = 0; i + 1 < n; i++) if (turnsBack(route, i)) T[i] = T[i + 1] = 0; // (turns round in the middle)
  // the least of what is around, then the mean of it: no step, never more than T
  const M = new Float32Array(n), S = new Float64Array(n + 1), Q = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0, j = 0; i < n; i++) {
    for (; j < n && j <= i + soft; j++) {
      while (tail > head && T[Q[tail - 1]] >= T[j]) tail--;
      Q[tail++] = j;
    }
    while (Q[head] < i - soft) head++;
    M[i] = T[Q[head]];
  }
  for (let i = 0; i < n; i++) S[i + 1] = S[i] + M[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - soft), b = Math.min(n, i + soft + 1);
    T[i] = (S[b] - S[a]) / (b - a);
  }
  return T;
}

export class RightSide {
  constructor(path) {
    this.path = path;
    this.of = new Map();
  }

  // p: what path.sample() gave
  at(p) {
    const { path } = this, { route } = path;
    if (!this.of.has(p.dir)) this.of.set(p.dir, placesOf(route, p.dir));
    const T = this.of.get(p.dir), q = Math.max(0, Math.min(route.n - 1.001, p.d / route.ds)), i = Math.floor(q);
    let v = T[i] + (T[i + 1] - T[i]) * (q - i);
    // out and back: one turns round in the middle
    if (path.mode === 'outback') {
      if (p.dir < 0 || p.lap > 1) v *= Math.min(1, Math.abs(p.d - path.start) / 20);
      v *= Math.min(1, Math.abs(path.end - p.d) / 20);
    }
    return v;
  }

  // what there is on each side of it, up to the edge of the asphalt and to the middle of the road
  room(p) {
    const at = this.at(p), i = Math.max(0, Math.min(this.path.route.n - 1, Math.round(p.d / this.path.route.ds)));
    return { right: Math.max(0.3, halfAt(this.path.route, i) - EDGE - at), left: Math.max(0.5, at) };
  }

  // the same for somebody beside: side metres more to the right, on the asphalt
  beside(p, side) {
    const { route } = this.path, most = Math.max(0.5, halfAt(route, Math.max(0, Math.min(route.n - 1, Math.round(p.d / route.ds)))) - EDGE);
    return Math.max(-most, Math.min(most, this.at(p) + side));
  }
}
