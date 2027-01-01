// What a loop is worth, measured on its track alone: the share ridden twice, the distance and
// the climbing against what was asked, the sharp turns, the wind on the way out and home.
const RAD = Math.PI / 180, KY = 111195;
export const LIMITS = { km: 0.05, climb: 0.15, twice: 0.05 };

// The climbing wished: metres for each kilometre, [least, aimed at, most]
export const CLIMBS = [
  { id: 'easy', name: 'Roulant', per: [0, 4.5, 6.5] },
  { id: 'rolling', name: 'Vallonné', per: [7, 10, 13] },
  { id: 'hard', name: 'Costaud', per: [14, 18, 26] },
];
// wish: { km, climb: 'easy' | 'rolling' | 'hard' or a number of metres } -> [least, aimed at, most] in metres
export function climbRange({ km, climb }) {
  if (Number.isFinite(climb)) return [climb * (1 - LIMITS.climb), climb, climb * (1 + LIMITS.climb)].map(Math.round);
  return (CLIMBS.find((c) => c.id === climb) || CLIMBS[1]).per.map((v) => Math.round((v * km) / 10) * 10);
}

// The track in metres around its first point, a point each `step` m: { x, y, s }
export function flat(pts, step = 20) {
  const la = pts[0][0], lo = pts[0][1], kx = KY * Math.cos(la * RAD), x = [0], y = [0];
  let px = 0, py = 0, over = 0, long = 0;
  for (let i = 1; i < pts.length; i++) {
    const qx = (pts[i][1] - lo) * kx, qy = (pts[i][0] - la) * KY, d = Math.hypot(qx - px, qy - py);
    if (!d) continue;
    for (let s = step - over; s <= d; s += step) x.push(px + ((qx - px) * s) / d), y.push(py + ((qy - py) * s) / d);
    over = (over + d) % step;
    long += d;
    (px = qx), (py = qy);
  }
  return { x, y, step, long };
}

/**
 * The share (0 to 1) of the way that is on a road already ridden, either way round. A road
 * beside it goes the same way within 18 m; a crossing or a roundabout does not count.
 */
export function riddenTwice(pts) {
  const { x, y, step } = flat(pts), n = x.length, side = 25, squares = new Map(), key = (a, b) => a * 1e6 + b;
  const dir = (i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(x[b] - x[a], y[b] - y[a]) || 1;
    return [(x[b] - x[a]) / l, (y[b] - y[a]) / l];
  };
  const back = new Uint8Array(n), D = Array.from({ length: n }, (_, i) => dir(i));
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(x[i] / side), cy = Math.floor(y[i] / side);
    for (let a = -1; a <= 1 && !back[i]; a++) for (let b = -1; b <= 1 && !back[i]; b++) for (const k of squares.get(key(cx + a, cy + b)) || []) {
      // (what is just behind on a hairpin is another road)
      if ((i - k) * step < 120 || Math.hypot(x[i] - x[k], y[i] - y[k]) > 18 || Math.abs(D[i][0] * D[k][0] + D[i][1] * D[k][1]) < 0.85) continue;
      back[i] = 1;
      break;
    }
    const k = key(cx, cy);
    if (!squares.has(k)) squares.set(k, []);
    squares.get(k).push(i);
  }
  // (less than 60 m in one go is a junction)
  let sum = 0;
  for (let i = 0; i < n;) {
    let k = i;
    while (k < n && back[k]) k++;
    if (k - i >= 3) sum += k - i;
    i = Math.max(k, i + 1);
  }
  return n > 1 ? sum / n : 0;
}

/**
 * How the wind is taken, from -1 to 1: 1 is all in the face at first and all in the back at
 * the end. For a loop it only depends on the side of the start where it goes.
 * wind: { east, north } where it goes to
 */
export function windOrder(pts, wind) {
  const w = Math.hypot(wind.east, wind.north), { x, y } = flat(pts, 100), n = x.length;
  if (!w || n < 3) return 0;
  let sum = 0, most = 0;
  for (let i = 1; i < n; i++) {
    const along = ((x[i] - x[i - 1]) * wind.east + (y[i] - y[i - 1]) * wind.north) / w, k = (2 * i) / n - 1;
    sum += along * k;
    most += Math.abs(k) * Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]) * (2 / Math.PI);
  }
  return Math.max(-1, Math.min(1, sum / most));
}

// The share of the time with the wind in the face and in the back, in each half
export function halves(rows, length) {
  const out = [{ face: 0, back: 0, all: 0 }, { face: 0, back: 0, all: 0 }];
  for (const r of rows) {
    const h = out[r.s < length / 2 ? 0 : 1];
    h.all += r.sec;
    if (h[r.w.name] !== undefined) h[r.w.name] += r.sec;
  }
  return out.map((h) => ({ face: h.all ? h.face / h.all : 0, back: h.all ? h.back / h.all : 0 }));
}

// got: { km, up, twice } against the wish -> { km, climb, twice (kept or not), ok, miss (0: perfect) }
export function judge(got, wish) {
  const [lo, aim, hi] = climbRange(wish), off = Math.abs(got.km / wish.km - 1), out = got.up < lo ? (lo - got.up) / wish.km : got.up > hi ? (got.up - hi) / wish.km : 0;
  const r = { km: off <= LIMITS.km + 1e-9, climb: out <= 1e-9, twice: got.twice <= LIMITS.twice + 1e-9 };
  // (a little for being near what was aimed at, much for being out)
  r.miss = off * 6 + Math.max(0, off - LIMITS.km) * 40 + Math.abs(got.up - aim) / wish.km / 40 + out * 0.6 + got.twice * 4 + Math.max(0, got.twice - LIMITS.twice) * 80;
  r.ok = r.km && r.climb && r.twice;
  // (a few metres of climbing out of the wish: not a reason to give up the right side of the wind)
  r.near = r.ok || (r.km && r.twice && out < aim / wish.km / 10);
  return r;
}

// The squares of about 50 m a track goes through, one each 60 m, and those with their
// neighbours: worked out once for each track
const known = new WeakMap();
function squaresOf(pts) {
  let q = known.get(pts);
  if (q) return q;
  const { x, y } = flat(pts, 60), la = pts[0][0], lo = pts[0][1], kx = KY * Math.cos(la * RAD), on = [], wide = new Set();
  x.forEach((v, i) => {
    const a = Math.round((la + y[i] / KY) * 2200), b = Math.round((lo + v / kx) * 1500);
    on.push(a * 1e7 + b);
    for (let c = -1; c <= 1; c++) for (let d = -1; d <= 1; d++) wide.add((a + c) * 1e7 + b + d);
  });
  known.set(pts, (q = { on, wide }));
  return q;
}
// The share of the track a that is on the track b
export function shared(a, b) {
  const { on } = squaresOf(a), { wide } = squaresOf(b);
  return on.reduce((n, k) => n + (wide.has(k) ? 1 : 0), 0) / Math.max(1, on.length);
}
