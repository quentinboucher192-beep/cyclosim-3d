// What lies on the ground along the walls of a house and climbs on them: grass
// that nobody mows, soil and weeds, a strip of gravel, one of old concrete, the
// dust of a street. One for each of its four sides, chosen by what the house is
// and by the ground that the aerial photo shows there; the same one for the foot
// of the wall (walls.js), for the ground (ground.js) and for the plants
// (street.js).
import * as THREE from 'three';

export const GRASS = 0, SOIL = 1, GRAVEL = 2, HARD = 3, DUST = 4;
// (their colour on a wall)
const FEET = [[0.1, 0.1, 0.052], [0.15, 0.124, 0.092], [0.28, 0.25, 0.2], [0.24, 0.225, 0.196], [0.16, 0.15, 0.131]];
export const feetColours = () => FEET.map((c) => new THREE.Vector3(...c));
// On the ground: [how strong against the wall, how wide (m)]. Up to 153 of 255
// more and more soil, then gravel, then concrete (see ground.js): the edge of a
// strip crumbles into gravel, then into soil.
const PAINT = [[40, 1.3], [152, 1.5], [208, 1.05], [255, 1.15], [120, 1.3]], SHOP = [255, 1.9], FENCE = [90, 1.2];
// plants along it: how much of its length, how tall
export const PLANTS = [[0.76, 1.5], [0.68, 1.15], [0.5, 0.8], [0.42, 0.62], [0.48, 0.66]];

const quarter = (a, nx, nz) => (Math.round((Math.atan2(nz, nx) - a) / (Math.PI / 2)) + 8) & 3;
/** Which one lies in front of a wall of b that looks toward (nx, nz). */
export const footAt = (b, nx, nz) => (b && b.feet ? b.feet[1 + quarter(b.feet[0], nx, nz)] : SOIL);

/** How the ground is painted along that wall. (b: none for a garden wall) */
export function paintAt(b, nx, nz) {
  if (!b) return FENCE;
  return b.shopSides && b.shopSides.some((s) => s[0] * nx + s[1] * nz > 0.9) ? SHOP : PAINT[footAt(b, nx, nz)];
}

// b: the house; pts: its outline, counter-clockwise, from the middle of the tile
// (at cx, cz); kind: 'town' | 'house' | 'shed' | 'church'; num: its number (0
// to 1); photo: { pixels, P, S, x0, z0 } or null.
export function layFeet(b, pts, cx, cz, kind, num, photo) {
  const n = pts.length, sum = [0, 0, 0, 0].map(() => [0, 0, 0, 0]);
  let far = 0, turn = 0;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, l = Math.hypot(pts[j] - pts[i], pts[j + 1] - pts[i + 1]);
    if (l > far) {
      far = l;
      turn = Math.atan2(-(pts[j] - pts[i]), pts[j + 1] - pts[i + 1]);
    }
  }
  for (let i = 0; photo && photo.pixels && i < n; i += 2) {
    const j = (i + 2) % n, l = Math.hypot(pts[j] - pts[i], pts[j + 1] - pts[i + 1]);
    if (l < 1.5) continue;
    const nx = (pts[j + 1] - pts[i + 1]) / l, nz = -(pts[j] - pts[i]) / l, q = sum[quarter(turn, nx, nz)], { pixels, P, S, x0, z0 } = photo;
    for (const t of [0.25, 0.75]) {
      const x = pts[i] + (pts[j] - pts[i]) * t + nx * 2 + cx, z = pts[i + 1] + (pts[j + 1] - pts[i + 1]) * t + nz * 2 + cz;
      const u = Math.floor(((x - x0) / S) * P), v = Math.floor(((z - z0) / S) * P);
      if (u < 0 || v < 0 || u >= P || v >= P) continue;
      const o = (v * P + u) * 4;
      for (let k = 0; k < 3; k++) q[k] += pixels[o + k] * l;
      q[3] += l;
    }
  }
  b.feet = [turn];
  for (let k = 0; k < 4; k++) {
    const [r, g, bl, w] = sum[k], most = Math.max(r, g, bl, 1), green = w > 0 && g > r * 1.02 && (most - Math.min(r, g, bl)) / most > 0.12;
    b.feet.push(pick(kind, green, (num * 7.3 + (k & 1) * 0.31 + (k === 2 ? 0.17 : 0)) % 1));
  }
}
const pick = (kind, green, q) => {
  if (kind === 'town') return green ? (q < 0.35 ? HARD : q < 0.7 ? GRAVEL : SOIL) : q < 0.5 ? HARD : q < 0.7 ? GRAVEL : DUST;
  if (kind === 'church') return q < 0.35 ? GRAVEL : q < 0.6 ? HARD : green ? GRASS : SOIL;
  if (kind === 'shed') return green ? (q < 0.55 ? GRASS : SOIL) : q < 0.5 ? SOIL : q < 0.75 ? DUST : HARD;
  return green ? (q < 0.34 ? GRASS : q < 0.6 ? SOIL : q < 0.82 ? GRAVEL : HARD) : q < 0.3 ? SOIL : q < 0.6 ? GRAVEL : q < 0.85 ? HARD : DUST;
};

// (more here, less there: -1 to 1, s metres along a wall; k: which wall)
const some = (i, k) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
export function uneven(s, k) {
  const a = s / 1.9, i = Math.floor(a), t = a - i, u = t * t * (3 - 2 * t), b = s / 0.8, j = Math.floor(b), q = b - j;
  return 1.3 * (some(i, k) * (1 - u) + some(i + 1, k) * u) + 0.7 * (some(j, k + 9) * (1 - q) + some(j + 1, k + 9) * q) - 1;
}
// The same for the many points of one wall, so long (m): its dice are thrown once.
let A = new Float64Array(64), B = new Float64Array(128);
export function throwFor(long, k) {
  const n = Math.ceil(long / 1.9) + 2, m = Math.ceil(long / 0.8) + 2;
  if (A.length < n) A = new Float64Array(2 * n);
  if (B.length < m) B = new Float64Array(2 * m);
  for (let i = 0; i < n; i++) A[i] = some(i, k);
  for (let j = 0; j < m; j++) B[j] = some(j, k + 9);
}
export function unevenHere(s) {
  const a = s / 1.9, i = Math.floor(a), t = a - i, u = t * t * (3 - 2 * t), b = s / 0.8, j = Math.floor(b), q = b - j;
  return 1.3 * (A[i] * (1 - u) + A[i + 1] * u) + 0.7 * (B[j] * (1 - q) + B[j + 1] * q) - 1;
}

/** A few stones at the foot of a house: [x, z, size] of each. rnd: 0 to 1. */
export function stonesAlong(b, rnd) {
  const P = b.pts, n = P.length, out = [];
  let turn = 0;
  for (let i = 0; i < n; i += 2) turn += P[i] * P[(i + 3) % n] - P[(i + 2) % n] * P[i + 1];
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, dx = P[j] - P[i], dz = P[j + 1] - P[i + 1], l = Math.hypot(dx, dz);
    if (l < 1.2) continue;
    const s = (turn > 0 ? 1 : -1) / l, nx = dz * s, nz = -dx * s, kind = footAt(b, nx, nz);
    if (kind > GRAVEL || (b.shopSides && b.shopSides.some((q) => q[0] * nx + q[1] * nz > 0.9))) continue;
    for (let q = rnd() * 3; q < l; q += 1.6 + 3 * rnd()) {
      if (rnd() > (kind === GRAVEL ? 0.3 : 0.5)) continue;
      for (let m = 1 + Math.floor(3.6 * rnd() * rnd()); m > 0; m--) {
        const size = 0.05 + 0.13 * rnd() ** 2, at = q + 0.7 * (rnd() - 0.5), off = size * 0.35 + 0.42 * rnd() ** 2, x = P[i] + (dx * at) / l + nx * off, z = P[i + 1] + (dz * at) / l + nz * off;
        if (at < 0.1 || at > l - 0.1 || (b.gaps || []).some((g) => Math.hypot(g[0] - x, g[1] - z) < g[2] + 0.3)) continue;
        out.push([x, z, size]);
      }
    }
  }
  return out;
}
