// The shade where a house stands on the ground: a strip along its walls sees
// only half of the sky. It is painted once in the cover of the tile (its A
// channel: see ground.js), which takes from the light of the sky, not from the
// sun. Nothing more is drawn or read.
const WIDE = 6, DARK = 225, HOME = 6; // (m from the wall; against it, of 255; what G says there at least)

// (used again for each house: how near the nearest wall is, squared, for one row
// of points; the walls)
let near = new Float64Array(0), W = new Float64Array(7 * 32);

// cover: of the tile; pts: the outline of the house [x, z, x, z…]; high: its
// walls. At d metres they hide (1 - d / √(d² + high²)) / 2 of the sky.
// close: darker still in the last hand or two (of 255; where nothing else in the
// picture shows that things touch: the low quality).
export function footShade(cover, pts, high = 5, close = 0) {
  const H = Math.min(high, 9), wide = Math.min(WIDE, 1 + H), { d, C, S, x0, z0 } = cover, k = C / S, n = pts.length, w = wide * k;
  if (near.length < C) near = new Float64Array(C).fill(Infinity);
  if (W.length < 3.5 * n) W = new Float64Array(7 * n);
  let v0 = C, v1 = -1, N = 0;
  for (let i = 0; i < n; i += 2, N += 7) {
    const j = (i + 2) % n, ax = (pts[i] - x0) * k, az = (pts[i + 1] - z0) * k, ex = (pts[j] - x0) * k - ax, ez = (pts[j + 1] - z0) * k - az;
    W[N] = ax;
    W[N + 1] = az;
    W[N + 2] = ex;
    W[N + 3] = ez;
    W[N + 4] = ex * ex + ez * ez || 1e-9;
    W[N + 5] = Math.max(0, Math.floor(Math.min(az, az + ez) - w));
    W[N + 6] = Math.min(C - 1, Math.ceil(Math.max(az, az + ez) + w));
    v0 = Math.min(v0, W[N + 5]);
    v1 = Math.max(v1, W[N + 6]);
  }
  const top = DARK * Math.min(1, 0.4 + H / 8), loss = (top * Math.hypot(wide, H)) / wide, end = w * w, m2 = 1 / (k * k), h2 = H * H;
  for (let v = v0; v <= v1; v++) {
    let from = C, to = -1;
    for (let i = 0; i < N; i += 7) {
      if (v < W[i + 5] || v > W[i + 6]) continue;
      const ax = W[i], ex = W[i + 2], ez = W[i + 3], l2 = W[i + 4], steep = Math.abs(ez) > 0.01;
      // (the piece of wall beside this row)
      const y = v + 0.5 - W[i + 1], a = steep ? (y - w) / ez : 0, b = steep ? (y + w) / ez : 1, t0 = Math.max(0, Math.min(1, Math.min(a, b))), t1 = Math.max(0, Math.min(1, Math.max(a, b)));
      const u0 = Math.max(0, Math.floor(ax + Math.min(ex * t0, ex * t1) - w)), u1 = Math.min(C - 1, Math.ceil(ax + Math.max(ex * t0, ex * t1) + w));
      const yz = y * ez, yx = y * ex, y2 = y * y, z2 = (ez - y) * (ez - y), across = 1 / l2;
      for (let u = u0; u <= u1; u++) {
        // (s: beside the wall, or before its first or its last corner)
        const x = u + 0.5 - ax, s = x * ex + yz, c = s <= 0 ? x : s >= l2 ? ex - x : x * ez - yx, q = s <= 0 ? c * c + y2 : s >= l2 ? c * c + z2 : c * c * across;
        if (q < near[u]) near[u] = q;
      }
      from = Math.min(from, u0);
      to = Math.max(to, u1);
    }
    for (let u = from, o = (v * C + from) * 4 + 3; u <= to; u++, o += 4) {
      const q = near[u];
      near[u] = Infinity;
      if (q >= end) continue;
      const m = q * m2, s = Math.max(top - loss * Math.sqrt(m / (m + h2)), close * Math.min(1, 1.45 - 1.3 * Math.sqrt(m)));
      if (s > d[o]) d[o] = s;
      if (s > 6 && d[o - 2] < HOME) d[o - 2] = HOME;
    }
  }
}

// The same around a thing that stands alone, a post, a trunk: r metres thick.
// Says if it is on this tile.
export function spotShade(cover, x, z, r, close) {
  const { d, C, S, x0, z0 } = cover, k = C / S, a = (x - x0) * k - 0.5, b = (z - z0) * k - 0.5, w = (r + 0.75) * k;
  let on = false;
  for (let v = Math.max(0, Math.ceil(b - w)); v <= Math.min(C - 1, Math.floor(b + w)); v++) {
    for (let u = Math.max(0, Math.ceil(a - w)); u <= Math.min(C - 1, Math.floor(a + w)); u++) {
      const s = close * Math.min(1, (r + 0.75 - Math.hypot(u - a, v - b) / k) / 0.45), o = (v * C + u) * 4 + 3;
      if (s > d[o]) d[o] = s;
      if (s > 6 && d[o - 2] < HOME) d[o - 2] = HOME;
      on = true;
    }
  }
  return on;
}
