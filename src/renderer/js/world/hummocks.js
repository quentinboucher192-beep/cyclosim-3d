// The ground along the road is not flat: hummocks, clods and hollows, for
// real, in the shape of the terrain. The squares of 5 m near the road are cut
// finer and go up and down by up to 25 cm; still flat under the road, the
// other roads, the houses and the water.
import { TileNoise } from './noise.js';
import { roadsNear, roadGap } from './torrents.js';
import { isTown } from './groundphoto.js';

const TILE = 40; // metres: the noise repeats
const noise = new TileNoise(71, 11, 3), slow = new TileNoise(72, 5, 1);

const lift = (x, z) => {
  const u = x / TILE, v = z / TILE;
  return 0.3 * noise.fbm(u, v) + 0.16 * slow.fbm(u * 0.5, v * 0.5);
};

// The squares of a tile to be cut in F x F, like those of Torrents.refine;
// skip: marks them; at(x, z): how much the ground is lifted there. (A job, see
// slices.js.)
export function* hummocks(field, i, j, x0, z0, N, sp, hs, ds, W, F, skip) {
  const geo = field.geo, S = N * sp;
  if (geo && isTown(geo, i, j)) return null;
  // (metres from the road; in coarse cuts, for a modest graphics card, less)
  const REACH = F < 5 ? 17 : 27;
  let any = false;
  // how much each corner may move
  const k = new Float32Array(W * W), roads = geo ? roadsNear(geo.roads || [], x0, z0, x0 + S, z0 + S) : [], houses = [];
  if (geo) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(i + a, j + b) || []) houses.push(h);
  const free = (b, a) => b >= 0 && a >= 0 && b < N && a < N && !skip[b * N + a];
  for (let b = 1; b < N; b++) {
    yield;
    for (let a = 1; a < N; a++) {
      const o = (b + 1) * W + a + 1, d = ds[o], x = x0 + a * sp, z = z0 + b * sp;
      if (d > REACH || !free(b, a) || !free(b - 1, a) || !free(b, a - 1) || !free(b - 1, a - 1)) continue;
      if (roads.length && roadGap(roads, x, z) < sp * 1.5) continue;
      if (geo && geo.waterAt(x, z) + geo.waterAt(x - sp, z) + geo.waterAt(x + sp, z) + geo.waterAt(x, z - sp) + geo.waterAt(x, z + sp) > 0) continue;
      let near = false;
      for (const h of houses) {
        for (let q = 0; q < h.pts.length && !near; q += 2) near = Math.hypot(h.pts[q] - x, h.pts[q + 1] - z) < 11;
        if (near) break;
      }
      if (near) continue;
      k[o] = Math.min(1, (REACH - d) / 9);
      any = true;
    }
  }
  if (!any) return null;
  // (between the corners, in squares: p, q along x and z)
  const mix = (g, p, q) => {
    const a = Math.min(W - 2, Math.max(0, Math.floor(p + 1))), b = Math.min(W - 2, Math.max(0, Math.floor(q + 1))), u = p + 1 - a, v = q + 1 - b, o = b * W + a;
    return (g[o] * (1 - u) + g[o + 1] * u) * (1 - v) + (g[o + W] * (1 - u) + g[o + W + 1] * u) * v;
  };
  const up = (p, q, x, z) => {
    const w = mix(k, p, q);
    if (w <= 0) return 0;
    const d = mix(ds, p, q), t = Math.min(1, Math.max(0, (d - 4.7) / 3));
    return t <= 0 ? 0 : w * t * t * (3 - 2 * t) * lift(x, z);
  };
  const M = F + 3, zero = new Float32Array(M * M), squares = [];
  for (let b = 0; b < N; b++) {
    for (let a = 0; a < N; a++) {
      const o = (b + 1) * W + a + 1;
      if (skip[b * N + a] || k[o] + k[o + 1] + k[o + W] + k[o + W + 1] === 0) continue;
      const H = new Float32Array(M * M);
      for (let m = 0; m < M; m++) {
        for (let l = 0; l < M; l++) {
          const p = a + (l - 1) / F, q = b + (m - 1) / F;
          H[m * M + l] = mix(hs, p, q) + up(p, q, x0 + p * sp, z0 + q * sp);
        }
      }
      squares.push({ a, b, F, H, B: zero, C: zero });
      if (squares.length % 8 === 0) yield;
    }
  }
  return { squares, at: (x, z) => up((x - x0) / sp, (z - z0) / sp, x, z) };
}
