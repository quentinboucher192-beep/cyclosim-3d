// Altitude of a road from noisy points.
//
// The altitudes of a GPX rarely come from the road itself: GPS altitudes jump
// by several metres, and those read on a relief map are taken on the hillside
// next to the road, on top of the mountain in a tunnel, at the bottom of the
// valley on a bridge. The gradient, which is what the legs feel, is very
// sensitive to it: one metre of error over 20 m of road makes 5 %.
//
// 1. the impossible jumps are found (tunnel, bridge, lost GPS) and crossed in a
//    straight line;
// 2. the rest is smoothed as a road is built: the gradient may change, but not
//    from one metre to the next. The noisier the altitudes, the stronger the
//    smoothing; a clean altitude (barometer) is hardly touched.

// Smooth curve y closest to e: minimises Σ w(y−e)² + Σ λ(y'')², in one pass
// (five-diagonal system). lam: one value per point.
function smoothCurve(e, w, lam) {
  const n = e.length;
  const y = new Float64Array(n);
  if (n < 3) {
    y.set(e);
    return y;
  }
  // matrix: diagonal d, first (u) and second (v) upper diagonals
  const d = new Float64Array(n), u = new Float64Array(n), v = new Float64Array(n);
  for (let i = 0; i < n; i++) d[i] = w[i] + 1e-9;
  for (let i = 1; i < n - 1; i++) {
    const l = lam[i];
    d[i - 1] += l;
    d[i] += 4 * l;
    d[i + 1] += l;
    u[i - 1] -= 2 * l;
    u[i] -= 2 * l;
    v[i - 1] += l;
  }
  // LDLᵀ
  for (let i = 0; i < n; i++) {
    const b = w[i] * e[i] + 1e-9 * e[i];
    let di = d[i], ui = u[i], yi = b;
    if (i > 0) {
      const l1 = u[i - 1]; // already divided by its pivot
      di -= l1 * l1 * d[i - 1];
      ui -= l1 * v[i - 1] * d[i - 1];
      yi -= l1 * y[i - 1];
    }
    if (i > 1) {
      const l2 = v[i - 2];
      di -= l2 * l2 * d[i - 2];
      yi -= l2 * y[i - 2];
    }
    d[i] = di;
    u[i] = ui / di;
    v[i] = v[i] / di;
    y[i] = yi;
  }
  for (let i = 0; i < n; i++) y[i] /= d[i];
  for (let i = n - 2; i >= 0; i--) {
    y[i] -= u[i] * y[i + 1];
    if (i + 2 < n) y[i] -= v[i] * y[i + 2];
  }
  return y;
}

// Penalty that keeps the waves longer than `len` metres.
const penalty = (len, ds) => 1 / Math.pow(2 * Math.sin(Math.min(Math.PI / 2, (Math.PI * ds) / len)), 4);

// Tunnels, bridges and lost altitudes: the altitude leaves the road by a jump
// no road makes, and comes back to it further on by another one.
// Returns the altitudes with these parts crossed in a straight line.
export function crossJumps(e, ds, noise = 0, { maxLen = 4000, steep = 0.3 } = {}) {
  const n = e.length;
  const out = Float64Array.from(e);
  const k = Math.max(1, Math.round(20 / ds));
  const lim = steep * k * ds;
  // the jumps: runs of impossible slopes of the same sign
  const jumps = [];
  for (let i = 0; i + k < n; i++) {
    const h = e[i + k] - e[i];
    if (Math.abs(h) < lim) continue;
    const s = Math.sign(h), last = jumps[jumps.length - 1];
    if (last && last.s === s && i <= last.b + k) last.b = i + k;
    else jumps.push({ a: i, b: i + k, s });
  }
  // (small ones are only noise, which the smoothing deals with)
  const big = jumps.filter((j) => Math.abs(e[j.b] - e[j.a]) >= Math.max(10, 7 * noise));
  const span = Math.round(maxLen / ds);
  let done = -1;
  for (let p = 0; p < big.length; p++) {
    const A = big[p];
    if (A.a <= done) continue;
    // the return: the first jump the other way after which the road goes on
    // where it was, give or take a gradient a road can have
    for (let q = p + 1; q < big.length && big[q].b - A.a <= span; q++) {
      const Z = big[q];
      if (Z.s === A.s) continue;
      const len = (Z.b - A.a) * ds, dh = e[Z.b] - e[A.a];
      if (Math.abs(dh) > 0.13 * len + 2) continue;
      for (let i = A.a; i <= Z.b; i++) out[i] = e[A.a] + (dh * (i - A.a)) / (Z.b - A.a);
      done = Z.b;
      break;
    }
  }
  return out;
}

// Noise of the altitudes in metres, around each point: the typical (median)
// distance to a smoothed curve, over 600 m. The median ignores the
// places where the road itself changes its gradient at once, like hairpins.
export function altitudeNoise(e, ds, scale = 150) {
  const n = e.length;
  const y = smoothCurve(e, new Float64Array(n).fill(1), new Float64Array(n).fill(penalty(scale, ds)));
  const r = y.map((v, i) => Math.abs(e[i] - v));
  const step = Math.max(1, Math.round(100 / ds)), half = Math.round(300 / ds);
  const at = [];
  for (let c = 0; ; c += step) {
    const mid = Math.min(c, n - 1);
    const part = r.slice(Math.max(0, mid - half), Math.min(n, mid + half + 1)).sort();
    at.push(part[part.length >> 1] * 1.48);
    if (c >= n - 1) break;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const f = i / step, k = Math.min(at.length - 1, Math.floor(f)), k1 = Math.min(at.length - 1, k + 1);
    out[i] = at[k] + (at[k1] - at[k]) * (f - k);
  }
  return out;
}

// Shortest waves of the gradient that are kept (m) for a noise (m). Best values
// found on roads of known gradients: exact, barometer, altitudes rounded to 1 m,
// relief maps, and the classic climbs against the altitudes measured on the road.
const LENGTHS = [[0.01, 40], [0.05, 80], [0.075, 110], [0.11, 180], [0.35, 250], [0.55, 290], [0.9, 370], [2, 450]];
export function smoothLength(noise) {
  if (noise <= LENGTHS[0][0]) return LENGTHS[0][1];
  for (let i = 1; i < LENGTHS.length; i++) {
    const [s0, l0] = LENGTHS[i - 1], [s1, l1] = LENGTHS[i];
    if (noise <= s1) return l0 + ((l1 - l0) * Math.log(noise / s0)) / Math.log(s1 / s0);
  }
  return LENGTHS[LENGTHS.length - 1][1];
}

/**
 * Altitudes of the road, one every ds metres.
 * @param {Float64Array} raw altitudes of the track, one every ds metres
 */
export function roadAltitude(raw, ds, len = smoothLength) {
  const n = raw.length;
  if (n < 5) return Float64Array.from(raw);
  const all = Float64Array.from(altitudeNoise(raw, ds)).sort();
  const e = crossJumps(raw, ds, all[n >> 1]);
  const noise = altitudeNoise(e, ds);
  const lam = noise.map((s) => penalty(len(s), ds));
  const w = new Float64Array(n).fill(1);
  let y = smoothCurve(e, w, lam);
  // the points far from the curve count less and less
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      const s = 0.25 + 1.2 * noise[i], r = (e[i] - y[i]) / s;
      w[i] = 1 / (1 + r * r);
    }
    y = smoothCurve(e, w, lam);
  }
  return y;
}
