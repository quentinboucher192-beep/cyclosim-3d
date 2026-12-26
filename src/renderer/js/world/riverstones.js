// The boulders of the wide rivers: where the water runs fast over its bed some
// come out of it (none from a deep river of the plain), others lie along its
// banks. White water streams behind them
// (see DepthMap in water.js). They are those of the torrents: nothing more to
// compile, one mesh for all those around the rider.
import { mulberry32 } from './noise.js';
import { boulderJob, disposeBoulders } from './boulders.js';
import { roadBeside } from './bridges.js';
import { ROAD_HALF } from './terrain.js';
import { depthAt } from './shores.js';
import { riverWidth } from './waterways.js';
import { atOnce } from './slices.js';

const BESIDE = 130; // only that near the route (m)
const NEAR = 170, AGAIN = 45; // drawn that near the rider, chosen again every so many metres
const BLOCKS = [5, 1, 5, 3, 2, 5]; // (see RECIPES in boulders.js)
const ROLLED = [5, 4, 5, 5, 4, 5]; // (in the water only the top of a block comes out: a pale square, seen from above)
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Those of the river w (see riverShape), once: w.stones = [{ x, y, z, s, seed,
// water, fx, fz: the current, fast: 0..1, d: metres from the bank, wet }]
// (a job, see slices.js)
export function* sowStones(field, shores, w) {
  const { pts: p, tris: T, ys, slope, flow } = w, out = [], rnd = mulberry32(1 + Math.abs(Math.round(p[0] * 7 + p[1] * 13)) % 1e6), few = 1 - smooth(22, 45, riverWidth(w)), D = new Float32Array(1), W = new Int16Array(1);
  // (y: the water there)
  const put = (x, z, s, off, k, y) => {
    const road = roadBeside(field, x, z, 14);
    if (road && road.d < ROAD_HALF + 1.6 + s * 0.5) return;
    if (!shores.raster(x, z, 1, 1, 1, 12, D, W).next().value || shores.list[W[0] - 1] !== w) return;
    const d = D[0], fast = smooth(0.005, 0.03, slope[k]);
    if (d < -2.4) return;
    // (what comes out of the water, however deep it is there: the rest is not
    // seen; well sunk in the stones of the bank)
    const bed = d > 0 ? y - Math.min(depthAt(d, w, x, z) + 0.12 * s, s * off + 0.1) : y - 0.1 * d - 0.12 * s;
    // (the large ones are blocks, half worn: a ball would look like one)
    const shape = s > 0.55 ? (d > 0.3 ? ROLLED : BLOCKS)[Math.floor(rnd() * BLOCKS.length)] : undefined;
    out.push({ x, y: bed, z, s, shape, seed: (rnd() * 1e9) | 0, water: y, fx: flow[k * 2], fz: flow[k * 2 + 1], fast, d });
  };
  for (let t = 0; t < T.length; t += 3) {
    if (t % 45 === 0) yield;
    const a = T[t], b = T[t + 1], c = T[t + 2], ax = p[a * 2], az = p[a * 2 + 1], ux = p[b * 2] - ax, uz = p[b * 2 + 1] - az, vx = p[c * 2] - ax, vz = p[c * 2 + 1] - az;
    if (field.routeDistance(ax + (ux + vx) / 3, az + (uz + vz) / 3) > BESIDE) continue;
    const fast = smooth(0.005, 0.03, (slope[a] + slope[b] + slope[c]) / 3), area = Math.abs(ux * vz - uz * vx) / 2;
    for (let n = area * (0.005 * few + 0.055 * fast) + rnd() * Math.max(few, fast); n >= 1; n--) {
      let e = rnd(), f = rnd();
      if (e + f > 1) (e = 1 - e), (f = 1 - f);
      const big = rnd();
      put(ax + ux * e + vx * f, az + uz * e + vz * f, 0.42 + 0.55 * rnd() + 1.3 * big ** 5, 0.08 + 0.3 * rnd(), [a, b, c][Math.floor(rnd() * 3)], ys[a] + (ys[b] - ys[a]) * e + (ys[c] - ys[a]) * f);
    }
  }
  // along the banks
  for (let m = p.length / 2, k = 0, j = m - 1; k < m; j = k++) {
    if (k % 15 === 0) yield;
    const ax = p[j * 2], az = p[j * 2 + 1], dx = p[k * 2] - ax, dz = p[k * 2 + 1] - az, l = Math.hypot(dx, dz);
    if (l < 0.5 || field.routeDistance(ax, az) > BESIDE) continue;
    const fast = smooth(0.005, 0.03, slope[k]);
    for (let n = l * (0.03 + 0.07 * few + 0.2 * fast) + rnd(); n >= 1; n--) {
      const s = rnd(), off = 1.5 - 3.4 * rnd(), big = rnd();
      put(ax + dx * s + ((dz / l) * w.turn) * off, az + dz * s - ((dx / l) * w.turn) * off, 0.3 + 0.45 * rnd() + (0.7 + 0.7 * fast) * big ** 5, 0.02 + 0.2 * rnd(), k, ys[j] + (ys[k] - ys[j]) * s);
    }
  }
  return (w.stones = out);
}

// Those around the rider, in the scene.
export class RiverStones {
  // few: the largest only, with less triangles
  constructor(scene, slices, { shadows = false, few = false } = {}) {
    Object.assign(this, { scene, slices, shadows, few });
    this.group = null;
    this.at = null;
    this.busy = false;
  }

  *_build(waters, x, z) {
    const list = [], wet = new Map(), least = this.few ? 0.42 : 0.32;
    for (const w of waters) for (const b of w.stones || []) {
      if (b.s < least || (b.x - x) ** 2 + (b.z - z) ** 2 > NEAR * NEAR) continue;
      list.push(b);
      wet.set(b.x, b.water);
    }
    yield;
    // (those that look the largest from here)
    const look = (b) => b.s / (25 + Math.hypot(b.x - x, b.z - z));
    list.sort((a, b) => look(b) - look(a));
    const g = list.length ? yield* boulderJob(list.slice(0, this.few ? 120 : 200), { shadows: this.shadows, wet: (q) => wet.get(q), one: true, most: this.few ? 1 : 2 }) : null;
    if (this.group) disposeBoulders(this.group);
    if (g) this.scene.add(g);
    this.group = g;
  }

  // waters: the rivers that are built
  update(waters, x, z, sync) {
    if (this.busy || (this.at && this.n === waters.length && Math.hypot(x - this.at[0], z - this.at[1]) < AGAIN)) return;
    if (!waters.length && !this.group) return;
    this.at = [x, z];
    this.n = waters.length;
    if (sync || !this.slices) return void atOnce(this._build(waters, x, z));
    this.busy = true;
    const end = () => (this.busy = false);
    this.slices.do(this._build(waters, x, z), 'eau').then(end, end);
  }

  dispose() {
    if (this.group) disposeBoulders(this.group);
    this.group = null;
  }
}
