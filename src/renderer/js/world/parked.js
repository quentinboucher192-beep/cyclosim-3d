// The cars parked in the yards and on the places of a village: no make, no
// badge, plain shapes seen from the road. A body in one skin drawn over its
// ribs, its windows laid on it, four wheels. They go with the fences of the
// tile (street.js): the same picture, the same program, no draw call of their own.

// kinds: a small hatchback, an estate car, a van. Metres: long, half wide,
// high; the top of the nose, of the doors, of the bonnet at its rear end, of the
// tail; base: along the car (from its middle, the front above 0), the foot and
// the top of the windscreen, the top and the foot of the rear window
const KINDS = [
  { len: 3.95, w: 0.84, top: 1.46, nose: 0.78, belt: 0.95, base: [1.06, 0.36, -1.5, -1.86], bonnet: 0.94, tail: 0.98, axles: [1.27, -1.25], r: 0.31 },
  { len: 4.45, w: 0.88, top: 1.5, nose: 0.79, belt: 0.96, base: [1.12, 0.4, -1.85, -2.12], bonnet: 0.95, tail: 0.99, axles: [1.4, -1.34], r: 0.325 },
  { len: 4.6, w: 0.92, top: 1.88, nose: 0.92, belt: 1.13, base: [1.5, 0.92, -2.14, -2.24], bonnet: 1.1, tail: 1.14, axles: [1.46, -1.42], r: 0.325 },
];
// (white and greys most of all)
const PAINT = [[1.06, 1.06, 1.04], [0.9, 0.9, 0.88], [0.66, 0.68, 0.7], [0.36, 0.375, 0.39], [0.15, 0.16, 0.18], [0.07, 0.075, 0.085], [0.09, 0.15, 0.3], [0.3, 0.042, 0.04], [0.27, 0.36, 0.41], [0.46, 0.42, 0.35], [0.11, 0.19, 0.17]];
// (those of a van)
const PLAIN = [PAINT[0], PAINT[1], PAINT[0], PAINT[2], PAINT[3], PAINT[6]];
const SHADE = [0.55, 0.62, 0.84, 1, 1, 1], SKY = [0.05, 0.06, 0.07], GLASS = [0.2, 0.245, 0.285], RUBBER = [0.045, 0.045, 0.048], PLASTIC = [0.085, 0.088, 0.092], DARK = [0.022, 0.022, 0.023];

/** One car. G: the Shape it goes into; X, Z: from the world to the tile; v(m):
 * where a height is in the plain band of the picture; BAND: metres of picture
 * along; p: { x, z, dx, dz: where its nose points }; y(x, z): the ground;
 * n, c: 0..1, which car, which paint. */
export function parkedCar(G, X, Z, v, BAND, p, y, n, c) {
  const K = KINDS[n < 0.5 ? 0 : n < 0.85 ? 1 : 2], van = K === KINDS[2], H = K.len / 2, some = van ? PLAIN : PAINT, hue = some[Math.floor(c * some.length) % some.length], fx = p.dx, fz = p.dz, rx = -fz, rz = fx;
  // it stands on its four wheels: the plane of the ground under them
  const [e0, e1] = K.axles, g = [[e0, 0.7], [e0, -0.7], [e1, 0.7], [e1, -0.7]].map(([a, b]) => y(p.x + fx * a + rx * b, p.z + fz * a + rz * b));
  const up = (g[0] + g[1] - g[2] - g[3]) / (2 * (e0 - e1)), roll = (g[0] + g[2] - g[1] - g[3]) / 2.8, y0 = (g[0] + g[1] + g[2] + g[3]) / 4 - (up * (e0 + e1)) / 2;
  // a point (along, up, to the right), its normal, metres in the picture
  const put = ([a, h, b], [na, nh, nb], m, col, o = 1) => G.put(X(p.x + fx * a + rx * b), y0 + up * a + roll * b + h, Z(p.z + fz * a + rz * b), fx * na + rx * nb, nh - up * na - roll * nb, fz * na + rz * nb, fx, up, fz, 1, (a + 3) / BAND, v(m), col, o);
  // a flat piece, seen from the side of out (or from the outside of the car)
  const flat = (Q, col, { o0 = 1, o1 = o0, out = null, far = false } = {}) => {
    const [a, b, , d] = Q, e = b.map((k, i) => k - a[i]), f = d.map((k, i) => k - a[i]), m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const mid = [0, 1, 2].map((i) => (Q[0][i] + Q[1][i] + Q[2][i] + Q[3][i]) / 4), to = out || [mid[0] * 0.4, mid[1] - 0.7, mid[2]], turn = m[0] * to[0] + m[1] * to[1] + m[2] * to[2] < 0;
    const id = Q.map((q, k) => put(q, turn ? m.map((i) => -i) : m, 0.03 + (k > 1 ? 0.05 : 0), col, k > 1 ? o1 : o0));
    if (turn) id.reverse();
    G.quad(...id);
    if (far) G.k.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  };
  // ---- the body: ribs along it, each from the sill up to the middle of its top
  const shiny = hue.map((k, i) => k + SKY[i]), { w, nose, belt, bonnet, tail, top, base } = K, [x0, x1, x2, x3] = base, ribs = [
    // along, half width, sill, top edge
    [H, 0.74 * w, 0.31, nose - 0.12], [H - 0.05, 0.88 * w, 0.25, nose - 0.04], [H - 0.2, 0.965 * w, 0.21, nose + 0.02],
    [x0, w, 0.2, bonnet], [-0.35, w, 0.2, belt + 0.01], [x3 + 0.3, 0.99 * w, 0.22, tail], [-H + 0.13, 0.955 * w, 0.24, tail - 0.01], [-H + 0.02, 0.87 * w, 0.29, tail - 0.09], [-H, 0.77 * w, 0.34, tail - 0.2],
  ];
  const rows = ribs.map(([x, b, a, d]) => {
    const h = d - a;
    return [[x, a, b * 0.93], [x, a + 0.2 * h, b * 0.99], [x, a + 0.62 * h, b], [x, d - 0.07, b * 0.965], [x, d + 0.004, b * 0.86], [x, d + 0.028, 0]];
  }), last = rows.length - 1;
  const N = (i, j) => {
    const a = rows[Math.max(0, i - 1)][j], b = rows[Math.min(last, i + 1)][j], q = rows[i][Math.max(0, j - 1)], d = rows[i][Math.min(5, j + 1)], e = a.map((k, r) => b[r] - k), f = d.map((k, r) => k - q[r]);
    const m = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...m) || 1;
    return m.map((k) => k / l);
  };
  for (const s of [1, -1]) {
    const id = rows.map((R, i) => R.map(([x, h, b], j) => {
      const m = N(i, j), low = j === 0;
      if (j > 1) m[1] = Math.abs(m[1]);
      m[0] += i === 0 ? 0.9 : i === last ? -0.9 : 0;
      // (the sills and the feet of the bumpers are of dark plastic)
      return put([x, h, b * s], [m[0], j > 3 ? Math.max(m[1], j > 4 ? 0.9 : 0.55) : m[1], Math.abs(m[2]) * s], 0.02 + 0.02 * j, low ? PLASTIC : j > 3 ? shiny : hue, SHADE[j]);
    }));
    for (let i = 0; i < last; i++) for (let j = 0; j < 5; j++) {
      const a = id[i][j], b = id[i + 1][j], d = id[i + 1][j + 1], e = id[i][j + 1];
      if (s > 0) G.quad(b, a, e, d);
      else G.quad(a, b, d, e);
    }
    // (from afar: its sides, its bonnet, its two ends)
    const far = [0, 3, last];
    for (let q = 0; q < 2; q++) for (const [j, k] of [[0, 2], [2, 4], [4, 5]]) {
      const [a, b, d, e] = [id[far[q]][j], id[far[q + 1]][j], id[far[q + 1]][k], id[far[q]][k]];
      G.k.push(...(s > 0 ? [b, a, e, b, e, d] : [a, b, d, a, d, e]));
    }
    // its two ends
    for (const [R, e] of [[rows[0], 1], [rows[last], -1]]) for (const [j, k] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]) {
      const [x, h0, b0] = R[j], [, h1, b1] = R[k];
      flat([[x, h0, 0], [x, h0, b0 * s], [x, h1, b1 * s], [x, h1, 0]], hue, { o0: 0.95 * SHADE[j], o1: 0.95 * SHADE[k], out: [e, 0, 0] });
    }
  }
  // ---- the cabin: glass all around, its pillars and its roof over it
  const roofW = w * (van ? 0.85 : 0.71), beltW = w * 0.875, yr = top - 0.035;
  for (const s of [1, -1]) {
    // a piece of its side: t along (0: front, 1: rear), h up (0: the doors, 1: the roof)
    const lay = ([t, h], over) => {
      const lo = [x0 + (x3 - x0) * t, bonnet + (tail - bonnet) * t - 0.02], hi = x1 + (x2 - x1) * t;
      return [lo[0] + (hi - lo[0]) * h, lo[1] + (yr - lo[1]) * h, (beltW + (roofW - beltW) * h + over) * s];
    }, piece = (Q, col, over) => flat(Q.map((q) => lay(q, over)), col, { out: [0, 0.2, s], o0: col === GLASS ? 0.24 : 1, o1: 1, far: !over });
    piece([[0, 0], [1, 0], [1, 1], [0, 1]], van ? hue : GLASS, 0);
    if (van) piece([[0.09, 0.12], [0.33, 0.12], [0.31, 0.82], [0.07, 0.82]], GLASS, 0.012);
    else {
      for (const [a, b, d, e, col] of [[0, 0.03, 0.05, 0, hue], [0.46, 0.495, 0.488, 0.458, DARK], [0.86, 1, 1, 0.91, hue]]) piece([[a, 0], [b, 0], [d, 1], [e, 1]], col, 0.01);
      piece([[0, 0.91], [1, 0.91], [1, 1], [0, 1]], hue, 0.013);
    }
    // a mirror, the lines of the doors
    const mid = 0.2 + 0.62 * (belt - 0.19), mx = x0 - 0.36, m0 = beltW * s, m1 = (w + 0.14) * s, y1 = belt + 0.03, y2 = belt + 0.17;
    flat([[mx + 0.05, y1, m0], [mx + 0.02, y1, m1], [mx + 0.02, y2, m1], [mx + 0.05, y2, m0]], hue, { out: [1, 0, 0], o0: 0.8 });
    flat([[mx - 0.04, y1, m0], [mx - 0.04, y1, m1], [mx - 0.04, y2, m1], [mx - 0.04, y2, m0]], DARK, { out: [-1, 0, 0] });
    flat([[mx + 0.05, y2, m0], [mx + 0.02, y2, m1], [mx - 0.04, y2, m1], [mx - 0.04, y2, m0]], hue, { out: [0, 1, 0] });
    for (const x of van ? [x0 - 0.35, -0.12] : [x0 - 0.26, -0.3, -1.12]) for (const [h0, b0, h1, b1] of [[0.3, 0.972 * w, mid, w], [mid, w, belt - 0.06, 0.967 * w]]) flat([[x + 0.008, h0, (b0 + 0.006) * s], [x - 0.008, h0, (b0 + 0.006) * s], [x - 0.008, h1, (b1 + 0.006) * s], [x + 0.008, h1, (b1 + 0.006) * s]], hue.map((k) => k * 0.25), { out: [0, 0, s] });
  }
  // windscreen, rear window (that of a van: small, in its doors), roof
  const cross = (a, b, wa, wb, ya, yb, col, e) => flat([[a, ya, -wa], [a, ya, wa], [b, yb, wb], [b, yb, -wb]], col, { out: [e, 0.3, 0], o0: col === GLASS ? 0.24 : 1, o1: 1, far: a !== b });
  cross(x0, x1, beltW, roofW, bonnet - 0.01, yr, GLASS, 1);
  cross(x3, x2, beltW, roofW, tail - 0.01, yr, van ? hue : GLASS, -1);
  if (van) cross(x3 - 0.005, x2 - 0.012, beltW * 0.8, roofW * 0.8, tail + 0.14, yr - 0.14, GLASS, -1);
  else for (const s of [1, -1]) flat([[x3 - 0.01, tail, beltW * s], [x3 - 0.01, tail, beltW * 0.88 * s], [x2 - 0.012, yr, roofW * 0.88 * s], [x2 - 0.012, yr, roofW * s]], hue, { out: [-1, 0.3, 0] });
  const bright = shiny.map((k, i) => k + 0.5 * SKY[i]), low = [[x1 + 0.04, roofW], [x1 + 0.04, -roofW], [x2 - 0.05, -roofW], [x2 - 0.05, roofW]].map(([x, b], k) => put([x, yr, b], [k < 2 ? 0.5 : -0.5, 0.75, b > 0 ? 0.55 : -0.55], 0.05, bright)), high = [[x1 - 0.17, roofW * 0.8], [x1 - 0.17, -roofW * 0.8], [x2 + 0.18, -roofW * 0.8], [x2 + 0.18, roofW * 0.8]].map(([x, b]) => put([x, top, b], [0, 1, 0], 0.09, bright));
  for (let k = 0; k < 4; k++) G.quad(low[k], low[(k + 1) % 4], high[(k + 1) % 4], high[k]);
  G.quad(high[0], high[1], high[2], high[3]);
  G.k.push(high[0], high[1], high[2], high[0], high[2], high[3]);
  // ---- its lights, its plates, the dark grille
  // (around the corners: [along, across] by [along, across])
  const lamp = (Q, h, d, col, e) => {
    for (const s of [1, -1]) for (let k = 0; k + 1 < Q.length; k++) flat([Q[k], Q[k + 1], Q[k + 1], Q[k]].map(([x, b], i) => [x - (i > 1 ? 0.012 * e : 0), i > 1 ? h + d - (k + (i === 2 ? 1 : 0)) * 0.008 : h + (k + (i === 1 ? 1 : 0)) * 0.012, b * w * s]), k < 2 ? col : col.map((c1) => c1 * 0.8), { out: [e, 0, 0.6 * s] });
  };
  lamp([[H + 0.014, 0.5], [H + 0.014, 0.71], [H - 0.02, 0.866], [H - 0.14, 0.968]], nose - 0.25, 0.115, [1.2, 1.22, 1.26], 1);
  lamp([[-H - 0.014, 0.62], [-H - 0.014, 0.77], [-H + 0.008, 0.896], [-H + 0.11, 0.972]], tail - (van ? 0.6 : 0.42), van ? 0.36 : 0.19, [0.5, 0.035, 0.032], -1);
  cross(H + 0.01, H + 0.01, 0.6 * w, 0.52 * w, 0.36, 0.5, DARK, 1);
  cross(H + 0.016, H + 0.016, 0.26, 0.26, 0.41, 0.52, [1.3, 1.3, 1.28], 1);
  cross(-H - 0.01, -H - 0.01, 0.26, 0.26, 0.52, 0.63, [1.3, 1.3, 1.28], -1);
  // ---- its wheels, the dark of their arches, and of what is under it
  for (const xw of K.axles) for (const s of [1, -1]) {
    const m = 10, disc = (rad, b, col, mid, odd = col) => {
      const R = Array.from({ length: m }, (e, k) => put([xw + Math.cos((k / m) * 2 * Math.PI) * rad, Math.max(0.005, K.r + Math.sin((k / m) * 2 * Math.PI) * rad), b * s], [0, 0, s], 0.05, k % 2 ? odd : col)), q = put([xw, K.r, b * s], [0, 0, s], 0.05, mid);
      // (two sides of it at a time)
      for (let k = 0; k < m; k += 2) if (s > 0) G.quad(q, R[k], R[k + 1], R[(k + 2) % m]);
      else G.quad(q, R[(k + 2) % m], R[k + 1], R[k]);
    };
    disc(K.r + 0.025, w + 0.008, DARK, RUBBER);
    disc(K.r * 0.72, w + 0.02, [0.4, 0.41, 0.43], [0.2, 0.205, 0.215], [0.05, 0.05, 0.053]);
    // (their tread, seen from the front and from behind)
    for (const e of [1, -1]) flat([[xw + e * K.r * 0.8, 0.02, (w - 0.18) * s], [xw + e * K.r * 0.8, 0.02, w * s], [xw + e * K.r, K.r, w * s], [xw + e * K.r, K.r, (w - 0.18) * s]], RUBBER, { o0: 0.5, o1: 0.8, out: [e, 0, 0] });
  }
  flat([[H - 0.1, 0.03, w * 0.95], [H - 0.1, 0.03, -w * 0.95], [-H + 0.1, 0.03, -w * 0.95], [-H + 0.1, 0.03, w * 0.95]], DARK, { o0: 0.7, out: [0, 1, 0] });
}
