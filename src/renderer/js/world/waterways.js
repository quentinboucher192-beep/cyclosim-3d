// The rivers and lakes of the map (IGN BD TOPO outlines) made ready for the
// relief: the level of each lake, the height, the direction and the slope of
// each river, and the ground dug under them.
import { ROAD_HALF } from './terrain.js';

// Box around a river or a lake: [x0, z0, x1, z1].
export function waterBox(w) {
  if (!w.bb) {
    const bb = [Infinity, Infinity, -Infinity, -Infinity], p = w.pts;
    for (let k = 0; k < p.length; k += 2) {
      bb[0] = Math.min(bb[0], p[k]);
      bb[1] = Math.min(bb[1], p[k + 1]);
      bb[2] = Math.max(bb[2], p[k]);
      bb[3] = Math.max(bb[3], p[k + 1]);
    }
    w.bb = bb;
  }
  return w.bb;
}

export function insideOf(p, x, z) {
  let inside = false;
  for (let n = p.length, k = 0, j = n - 2; k < n; j = k, k += 2) {
    const az = p[k + 1], bz = p[j + 1];
    if (az > z !== bz > z && x < ((p[j] - p[k]) * (z - az)) / (bz - az) + p[k]) inside = !inside;
  }
  return inside;
}

// The sides of an outline, by bands of 20 m from north to south: a river has
// thousands of them, a line only crosses those of its own band.
const BAND = 20, bands = new WeakMap();
function bandsOf(p) {
  let B = bands.get(p);
  if (B) return B;
  let z0 = Infinity, z1 = -Infinity;
  for (let k = 1; k < p.length; k += 2) {
    z0 = Math.min(z0, p[k]);
    z1 = Math.max(z1, p[k]);
  }
  const lists = Array.from({ length: Math.floor((z1 - z0) / BAND) + 1 }, () => []);
  for (let n = p.length, k = 0, j = n - 2; k < n; j = k, k += 2) {
    const az = p[k + 1], bz = p[j + 1];
    if (az === bz) continue;
    const b = Math.floor((Math.max(az, bz) - z0) / BAND);
    for (let i = Math.floor((Math.min(az, bz) - z0) / BAND); i <= b; i++) lists[i].push(j, k);
  }
  bands.set(p, (B = { z0, lists }));
  return B;
}

// Where a line z = constant crosses an outline (sorted x): the water is
// between each pair.
export function crossings(p, z, xs) {
  xs.length = 0;
  const { z0, lists } = bandsOf(p), l = lists[Math.floor((z - z0) / BAND)];
  if (!l) return xs;
  for (let i = 0; i < l.length; i += 2) {
    const j = l[i], k = l[i + 1], az = p[k + 1], bz = p[j + 1];
    if (az > z !== bz > z) xs.push(((p[j] - p[k]) * (z - az)) / (bz - az) + p[k]);
  }
  return xs.sort((a, b) => a - b);
}

// ---------------------------------------------------------------- lakes ---
// Level of a lake, the same all over it: the relief inside its outline, with
// the shift of the route where it passes closest, and a little under the road
// that runs along its shore.
export function lakeLevel(field, w) {
  if (w.level != null) return w.level;
  const p = w.pts, m = p.length / 2, bb = waterBox(w);
  let near = Infinity, nx = p[0], nz = p[1], road = Infinity;
  for (let k = 0; k < m; k++) {
    const x = p[k * 2], z = p[k * 2 + 1];
    const d = field.routeDistance(x, z);
    if (d < near) {
      near = d;
      nx = x;
      nz = z;
    }
    if (d < field.cs * 1.6 + 60) {
      const r = field.roadQuery(x, z, 25);
      if (r) road = Math.min(road, r.y);
    }
  }
  const step = Math.max(4, Math.sqrt(((bb[2] - bb[0]) * (bb[3] - bb[1])) / 500));
  const hs = [], xs = [];
  for (let z = bb[1] + step / 2; z < bb[3]; z += step) {
    crossings(p, z, xs);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      for (let x = xs[q] + step / 2; x < xs[q + 1]; x += step) {
        const g = field.geo ? field.geo.elevation(x, z) : null;
        if (g != null && !Number.isNaN(g)) hs.push(g);
      }
    }
  }
  if (!hs.length) for (let k = 0; k < m; k++) hs.push(field.height(p[k * 2], p[k * 2 + 1], null, true) - field.shift(p[k * 2], p[k * 2 + 1]));
  hs.sort((a, b) => a - b);
  const y = hs[hs.length >> 1] + field.shift(nx, nz);
  w.level = Math.max(y - 3, Math.min(y, road - 0.9));
  return w.level;
}

// --------------------------------------------------------------- rivers ---
export const NARROW = 12; // a stream narrower than that has a bed of its own (torrents.js) (m)

// Mean width of a river: a long thin shape, twice its area over its perimeter.
export function riverWidth(w) {
  if (w.width == null) {
    let area = 0, per = 0;
    for (let p = w.pts, n = p.length, k = 0; k < n; k += 2) {
      const j = (k + 2) % n;
      area += p[k] * p[j + 1] - p[j] * p[k + 1];
      per += Math.hypot(p[j] - p[k], p[j + 1] - p[k + 1]);
    }
    w.width = Math.abs(area) / Math.max(per, 1e-6);
  }
  return w.width;
}

// A wide river ready to be drawn: its outline cut into sides of 10 m at most
// and, at each point, the direction of the current (downhill), the height of
// the water and its slope. It is level from bank to bank (the relief half-way
// across).
export function* riverShape(field, w) {
  if (w.flow) return w;
  const src = w.pts, cut = [];
  const width = riverWidth(w);
  for (let n = src.length, k = 0; k < n; k += 2) {
    const j = (k + 2) % n, dx = src[j] - src[k], dz = src[j + 1] - src[k + 1], len = Math.hypot(dx, dz);
    const c = Math.max(1, Math.ceil(len / 10));
    for (let i = 0; i < c; i++) cut.push(src[k] + (dx * i) / c, src[k + 1] + (dz * i) / c);
  }
  yield;
  const p = Float32Array.from(cut), m = p.length / 2;
  const R = Math.max(18, Math.min(60, width * 3));
  const hash = new Map();
  const weight = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    const key = Math.floor(p[k * 2] / R) * 1e6 + Math.floor(p[k * 2 + 1] / R);
    let c = hash.get(key);
    if (!c) hash.set(key, (c = []));
    c.push(k);
    const j = (k + 1) % m, l = Math.hypot(p[j * 2] - p[k * 2], p[j * 2 + 1] - p[k * 2 + 1]) / 2;
    weight[k] += l;
    weight[j] += l;
  }
  const around = (x, z, f) => {
    const ci = Math.floor(x / R), cj = Math.floor(z / R);
    for (let a = ci - 1; a <= ci + 1; a++) for (let b = cj - 1; b <= cj + 1; b++) {
      const c = hash.get(a * 1e6 + b);
      if (!c) continue;
      for (const j of c) {
        const dx = p[j * 2] - x, dz = p[j * 2 + 1] - z;
        if (dx * dx + dz * dz < R * R) f(j, dx, dz);
      }
    }
  };
  // ---- the axis of the river around each point, all along it the same way
  const flow = new Float32Array(m * 2), mid = new Float32Array(m * 2);
  let px = 0, pz = 0;
  for (let k = 0; k < m; k++) {
    if (k % 128 === 0) yield;
    const x = p[k * 2], z = p[k * 2 + 1];
    let s = 0, sx = 0, sz = 0, xx = 0, zz = 0, xz = 0;
    around(x, z, (j, dx, dz) => {
      const q = weight[j];
      s += q;
      sx += q * dx;
      sz += q * dz;
      xx += q * dx * dx;
      zz += q * dz * dz;
      xz += q * dx * dz;
    });
    s = Math.max(s, 1e-6);
    sx /= s;
    sz /= s;
    const a = 0.5 * Math.atan2(2 * (xz / s - sx * sz), xx / s - sx * sx - (zz / s - sz * sz));
    let fx = Math.cos(a), fz = Math.sin(a);
    if (k && fx * px + fz * pz < 0) {
      fx = -fx;
      fz = -fz;
    }
    flow[k * 2] = px = fx;
    flow[k * 2 + 1] = pz = fz;
    // the point half-way across, level with this one
    const along = -(sx * fx + sz * fz);
    mid[k * 2] = x + sx + fx * along;
    mid[k * 2 + 1] = z + sz + fz * along;
  }
  // ---- heights
  const raw = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    if (k % 128 === 0) yield;
    raw[k] = field.height(mid[k * 2], mid[k * 2 + 1], null, true) + 0.25;
  }
  const ys = new Float32Array(m), slope = new Float32Array(m), sig = 14;
  let down = 0;
  for (let k = 0; k < m; k++) {
    if (k % 128 === 0) yield;
    const fx = flow[k * 2], fz = flow[k * 2 + 1];
    let s = 0, sy = 0, t = 0, ta = 0, ty = 0, taa = 0, tay = 0;
    around(p[k * 2], p[k * 2 + 1], (j, dx, dz) => {
      const a = dx * fx + dz * fz, y = raw[j] - raw[k];
      const q = weight[j], g = q * Math.exp((-0.5 * a * a) / (sig * sig));
      s += g;
      sy += g * y;
      t += q;
      ta += q * a;
      ty += q * y;
      taa += q * a * a;
      tay += q * a * y;
    });
    ys[k] = raw[k] + (s > 0 ? sy / s : 0);
    const cov = tay / t - (ta / t) * (ty / t), va = taa / t - (ta / t) * (ta / t);
    slope[k] = va > 1 ? cov / va : 0;
    down += slope[k] * weight[k];
  }
  for (let k = 0; k < m; k++) {
    if (down > 0) {
      flow[k * 2] = -flow[k * 2];
      flow[k * 2 + 1] = -flow[k * 2 + 1];
    }
    slope[k] = Math.abs(slope[k]);
  }
  // (all of it at once: nobody sees it half made)
  return Object.assign(w, { pts: p, R, hash, flow, ys, slope });
}

// Height of a river's surface at (x, z), from the nearest points of its banks.
function riverY(w, x, z) {
  const p = w.pts, R = w.R, ci = Math.floor(x / R), cj = Math.floor(z / R);
  let s = 0, y = 0;
  for (let a = ci - 1; a <= ci + 1; a++) for (let b = cj - 1; b <= cj + 1; b++) {
    const c = w.hash.get(a * 1e6 + b);
    if (!c) continue;
    for (const j of c) {
      const dx = p[j * 2] - x, dz = p[j * 2 + 1] - z, d = dx * dx + dz * dz + 1, q = 1 / (d * d);
      s += q;
      y += q * w.ys[j];
    }
  }
  return s > 0 ? y / s : null;
}

// ----------------------------------------------------------- the ground ---
// The ground under the rivers and lakes: below the surface, deeper away from
// the shore, whatever the coarse relief or the embankment of a road next to
// it say (else the water is torn by patches of ground).
// `hs`: heights on a grid of W x W points, every `sp` metres from (gx, gz);
// `ds`: how far the route is from each point (null: a coarse grid, `drop`
// metres lower, where only the lakes count).
export function* digWater(field, hs, ds, gx, gz, W, sp, drop = 0) {
  const geo = field.geo;
  if (!geo || !geo.water || !geo.water.length) return;
  const B = ds ? 5 : 1, G = W + 2 * B; // (a wider grid: the same distances on both sides of a tile's edge)
  const ox = gx - sp * B, oz = gz - sp * B, ex = ox + sp * (G - 1), ez = oz + sp * (G - 1);
  const xs = [];
  for (const w of geo.water) {
    const lake = w.kind === 'l', bb = waterBox(w);
    if ((!ds && !lake) || bb[2] < ox || bb[0] > ex || bb[3] < oz || bb[1] > ez) continue;
    if (!lake && riverWidth(w) < NARROW) continue; // (torrents.js digs those)
    if (!lake) yield* riverShape(field, w);
    yield;
    // distance to the shore, in steps, inside the outline
    const d = new Float32Array(G * G);
    let any = false;
    for (let r = Math.max(0, Math.ceil((bb[1] - oz) / sp)); r <= Math.min(G - 1, Math.floor((bb[3] - oz) / sp)); r++) {
      crossings(w.pts, oz + r * sp, xs);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        for (let c = Math.max(0, Math.ceil((xs[q] - ox) / sp)); c <= Math.min(G - 1, Math.floor((xs[q + 1] - ox) / sp)); c++) {
          d[r * G + c] = 9;
          any = true;
        }
      }
    }
    if (!any) continue;
    for (let r = 1; r < G; r++) for (let c = 1; c < G - 1; c++) {
      const o = r * G + c;
      if (d[o]) d[o] = Math.min(d[o], d[o - 1] + 1, d[o - G] + 1, d[o - G - 1] + 1.4, d[o - G + 1] + 1.4);
    }
    for (let r = G - 2; r >= 0; r--) for (let c = G - 2; c > 0; c--) {
      const o = r * G + c;
      if (d[o]) d[o] = Math.min(d[o], d[o + 1] + 1, d[o + G] + 1, d[o + G + 1] + 1.4, d[o + G - 1] + 1.4);
    }
    const level = lake ? lakeLevel(field, w) : 0;
    for (let b = 0; b < W; b++) {
      for (let a = 0; a < W; a++) {
        const o = (b + B) * G + a + B, i = b * W + a;
        // (not under the road: it crosses on its embankment)
        if (ds && ds[i] < ROAD_HALF + 2.5) continue;
        const bank = !d[o] && ds && (d[o - 1] || d[o + 1] || d[o - G] || d[o + G]);
        if (!d[o] && !bank) continue;
        const x = gx + a * sp, z = gz + b * sp;
        // (an island, well inside the lake, stays)
        if (lake && d[o] > (ds ? 4 : 1.5) && hs[i] + drop > level + 1.5 && geo.elevation(x, z) + field.shift(x, z) > level + 1.5) continue;
        const y = lake ? level : riverY(w, x, z);
        if (y == null) continue;
        if (bank) hs[i] = Math.max(hs[i], y + 0.12);
        else hs[i] = Math.min(hs[i], ds ? y - 0.35 - Math.min(3, (d[o] - 1) * (lake ? 0.7 : 0.4)) : y - 2 - drop / 2);
      }
    }
  }
}
