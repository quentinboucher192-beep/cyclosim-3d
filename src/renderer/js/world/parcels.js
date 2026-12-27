// The real fields around a route, as the farmers declared them (geodata.js:
// what is sown in each), and the sand on the shore of the lakes: the picture of
// a tile that land.js gives to the ground and to the grass (kind, way of the
// rows, metres to the border, tone).
import { cropOf } from './crops.js';
import { landTexture, LAND } from './land.js';

const { R, STEP, FAR } = LAND;
const hash = (a, b) => {
  let h = Math.imul(Math.round(a), 374761393) ^ Math.imul(Math.round(b), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// (in summer some of the wheat is still standing; the rape has gone, and so has
// the hay of many meadows)
const GROWS = {
  w: (r) => (r < 0.62 ? 'wheat' : 'stubble'),
  c: () => 'stubble',
  m: () => 'maize',
  v: () => 'vine',
  s: () => 'sunflower',
  g: (r) => (r < 0.7 ? 'hay' : null),
  p: (r) => (r < 0.25 ? 'hay' : null),
};

// What is known of a parcel, or of a lake, from its outline (once).
function known(p) {
  const { pts } = p;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, c2 = 0, s2 = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const dx = pts[i] - pts[j], dz = pts[i + 1] - pts[j + 1];
    // (its rows follow its long side)
    c2 += dx * dx - dz * dz;
    s2 += 2 * dx * dz;
    x0 = Math.min(x0, pts[i]);
    x1 = Math.max(x1, pts[i]);
    z0 = Math.min(z0, pts[i + 1]);
    z1 = Math.max(z1, pts[i + 1]);
  }
  const a = Math.atan2(s2, c2) / 2, r = hash(x0 * 3, z0 * 3), id = GROWS[p.crop] && GROWS[p.crop](r);
  p.box = [x0, z0, x1, z1];
  p.dir = Math.floor((((a < 0 ? a + Math.PI : a) / Math.PI) * 64 + 0.5) % 64);
  p.sows = id ? cropOf(id) + 1 : 0;
  p.tone = hash(x1 * 3, z1 * 3);
}

// Metres to an outline, no more than `far` of them: less(at pixel, metres).
function* along(pts, x0, z0, far, less) {
  for (let i = 0, j = pts.length - 2, n = 0; i < pts.length; j = i, i += 2) {
    const ax = pts[j] - x0, az = pts[j + 1] - z0, bx = pts[i] - x0, bz = pts[i + 1] - z0;
    const u0 = Math.max(0, Math.ceil((Math.min(ax, bx) - far) / STEP)), u1 = Math.min(R - 1, Math.floor((Math.max(ax, bx) + far) / STEP));
    const v0 = Math.max(0, Math.ceil((Math.min(az, bz) - far) / STEP)), v1 = Math.min(R - 1, Math.floor((Math.max(az, bz) + far) / STEP));
    if (u0 > u1 || v0 > v1) continue;
    if ((n += (u1 - u0 + 1) * (v1 - v0 + 1)) > 9000) {
      n = 0;
      yield;
    }
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
    for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
      const x = u * STEP, z = v * STEP, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (d < far) less(v * R + u, d);
    }
  }
}

// f(first pixel, last pixel) of each piece of a row inside an outline.
function inside(pts, x0, z0, f) {
  const xs = [];
  for (let v = 0; v < R; v++) {
    const z = z0 + v * STEP;
    xs.length = 0;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const az = pts[j + 1], bz = pts[i + 1];
      if (az > z !== bz > z) xs.push(((pts[i] - pts[j]) * (z - az)) / (bz - az) + pts[j]);
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const a = Math.max(0, Math.ceil((xs[q] - x0) / STEP)), b = Math.min(R - 1, Math.floor((xs[q + 1] - x0) / STEP));
      if (a <= b) f(v * R + a, v * R + b);
    }
  }
}

// The picture of a tile (a job). geo: the parcels and the lakes; road(x, z):
// metres to the middle of the route; noise. { tex, sown(x, z) } or null.
export function* parcelMap(x0, z0, geo, road, noise) {
  const S = (R - 1) * STEP, meets = (b, m) => b[0] < x0 + S + m && b[2] > x0 - m && b[1] < z0 + S + m && b[3] > z0 - m;
  let d = null, E = null;
  const begin = () => {
    if (d) return;
    d = new Uint8Array(R * R * 4);
    E = new Float32Array(R * R).fill(FAR);
  };
  for (const p of geo.parcels || []) {
    if (!p.box) known(p);
    if (!p.sows || !meets(p.box, 0)) continue;
    begin();
    inside(p.pts, x0, z0, (a, b) => {
      for (let o = a; o <= b; o++) {
        d[o * 4] = p.sows;
        d[o * 4 + 1] = p.dir;
        d[o * 4 + 3] = p.tone * 255;
      }
    });
    yield* along(p.pts, x0, z0, FAR, (o, m) => {
      if (m < E[o]) E[o] = m;
    });
    yield;
  }
  // a beach here and there, where the shore is not too short
  const sand = cropOf('sand') + 1;
  for (const w of geo.water || []) {
    if (w.kind !== 'l') continue;
    if (!w.box) known(w);
    if (Math.max(w.box[2] - w.box[0], w.box[3] - w.box[1]) < 90 || !meets(w.box, 11)) continue;
    begin();
    const near = new Map();
    yield* along(w.pts, x0, z0, 11, (o, m) => {
      if (!(near.get(o) <= m)) near.set(o, m);
    });
    const wet = new Set();
    inside(w.pts, x0, z0, (a, b) => {
      for (let o = a; o <= b; o++) if (near.has(o)) wet.add(o);
    });
    for (const [o, m] of near) {
      const x = x0 + (o % R) * STEP, z = z0 + Math.floor(o / R) * STEP, wide = 11 * Math.min(1, Math.max(0, 0.35 + 2.4 * noise.fbm(x / 95 + 7, z / 95, 2)));
      if (wide < 2 || (!wet.has(o) && m > wide)) continue;
      d[o * 4] = sand;
      d[o * 4 + 1] = 0;
      d[o * 4 + 3] = 128;
      // (not cut along the road with a ruler either)
      const r = road(x, z);
      E[o] = Math.min(wet.has(o) ? FAR : wide - m, r < 14 ? r - 7.5 - 9 * Math.max(0, noise.fbm(x / 17, z / 17, 2)) : FAR);
    }
    yield;
  }
  if (!d) return null;
  let any = false;
  for (let o = 0; o < R * R; o++) {
    if (o % (R * 9) === 0) yield;
    if (!d[o * 4]) continue;
    const e = Math.min(E[o], road(x0 + (o % R) * STEP, z0 + Math.floor(o / R) * STEP) - 7);
    if (e <= 0) d[o * 4] = d[o * 4 + 1] = d[o * 4 + 3] = 0;
    else {
      d[o * 4 + 2] = Math.min(255, (e / FAR) * 255);
      any = true;
    }
  }
  if (!any) return null;
  const kinds = new Uint8Array(R * R);
  for (let o = 0; o < R * R; o++) kinds[o] = d[o * 4] && d[o * 4 + 2] > 40 ? d[o * 4] : 0;
  const tex = yield* landTexture(d);
  return {
    tex,
    // (nothing but its crop grows in the middle of a field)
    sown: (x, z) => kinds[Math.max(0, Math.min(R - 1, Math.round((z - z0) / STEP))) * R + Math.max(0, Math.min(R - 1, Math.round((x - x0) / STEP)))] > 0,
  };
}
