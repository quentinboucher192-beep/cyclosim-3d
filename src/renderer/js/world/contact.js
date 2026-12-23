// The shade where a house stands on the ground: a strip along its walls sees
// only half of the sky. It is painted once in the cover of the tile (its A
// channel: see ground.js), which takes from the light of the sky, not from the
// sun. Nothing more is drawn or read.
const WIDE = 6, DARK = 225, HOME = 6; // (m from the wall; against it, of 255; what G says there at least)

// cover: of the tile; pts: the outline of the house [x, z, x, z…]; high: its
// walls. At d metres they hide (1 - d / √(d² + high²)) / 2 of the sky.
export function footShade(cover, pts, high = 5) {
  const H = Math.min(high, 9), wide = Math.min(WIDE, 1 + H), { d, C, S, x0, z0 } = cover, k = C / S, n = pts.length, w = wide * k, least = 1 - wide / Math.hypot(wide, H);
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, ax = (pts[i] - x0) * k, az = (pts[i + 1] - z0) * k, ex = (pts[j] - x0) * k - ax, ez = (pts[j + 1] - z0) * k - az, l2 = ex * ex + ez * ez || 1e-9;
    const v1 = Math.min(C - 1, Math.ceil(Math.max(az, az + ez) + w)), steep = Math.abs(ez) > 0.01;
    for (let v = Math.max(0, Math.floor(Math.min(az, az + ez) - w)); v <= v1; v++) {
      // (the piece of wall beside this row)
      const y = v + 0.5 - az, a = steep ? (y - w) / ez : 0, b = steep ? (y + w) / ez : 1, t0 = Math.max(0, Math.min(1, Math.min(a, b))), t1 = Math.max(0, Math.min(1, Math.max(a, b)));
      const u1 = Math.min(C - 1, Math.ceil(ax + Math.max(ex * t0, ex * t1) + w));
      for (let u = Math.max(0, Math.floor(ax + Math.min(ex * t0, ex * t1) - w)); u <= u1; u++) {
        const x = u + 0.5 - ax, t = Math.max(0, Math.min(1, (x * ex + y * ez) / l2)), q = 1 - Math.sqrt((ex * t - x) ** 2 + (ez * t - y) ** 2) / w;
        if (q <= 0) continue;
        const m = (1 - q) * wide, s = DARK * Math.min(1, 0.4 + H / 8) * Math.max(0, (1 - m / Math.sqrt(m * m + H * H) - least) / (1 - least)), o = (v * C + u) * 4 + 3;
        if (s > d[o]) d[o] = s;
        if (s > 6 && d[o - 2] < HOME) d[o - 2] = HOME;
      }
    }
  }
}
