// Boulders and stones: beds of the torrents, foot of the cliffs, roadsides.
// - Six shapes are cut at start as nature does it: blocks bounded by the
//   joints of the rock, their corners knocked off, edges worn round, chips
//   and broken steps. Each one is a mesh with few triangles, placed where the
//   shape needs them, and a small picture of its true relief (normals and
//   hollows), read by direction from its centre.
// - The grain comes from a photograph of rock, in metres, whatever the size
//   of the stone; its lichen is kept on some and turned to bare rock on the
//   others.
// - One shared material: grey stones of all kinds, moss, dirt at the foot,
//   wet and dark at the water line.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { NOISE_GLSL } from './sky.js';
import { withCloudShadow } from './weather.js';
import { photoTex, photoLevel } from './photomats.js';
import { atOnce } from './slices.js';

// ----------------------------------------------------------------- noise ---
// Gradient noise in space (Perlin), about -0.7..0.7.
const PERM = new Uint8Array(512), GX = new Float32Array(512), GY = new Float32Array(512), GZ = new Float32Array(512);
{
  const rnd = mulberry32(1909), p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const G = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1];
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
    const g = (PERM[i] % 12) * 3;
    GX[i] = G[g];
    GY[i] = G[g + 1];
    GZ[i] = G[g + 2];
  }
}
// at the points D[k] * r[k] * f + (ox, oy, oz), from the one number `at` on
function noiseLine(D, r, at, n, f, ox, oy, oz, out) {
  for (let t = 0; t < n; t++) {
    const q = (at + t) * 3, s = r[at + t] * f, X = D[q] * s + ox, Y = D[q + 1] * s + oy, Z = D[q + 2] * s + oz;
    const i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), x = X - i, y = Y - j, z = Z - k, x1 = x - 1, y1 = y - 1, z1 = z - 1;
    const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10), w = z * z * z * (z * (z * 6 - 15) + 10);
    const a = PERM[i & 255] + (j & 255), b = PERM[(i + 1) & 255] + (j & 255), l = k & 255;
    const aa = PERM[a] + l, ab = PERM[a + 1] + l, ba = PERM[b] + l, bb = PERM[b + 1] + l;
    const n0 = GX[aa] * x + GY[aa] * y + GZ[aa] * z, n1 = GX[ba] * x1 + GY[ba] * y + GZ[ba] * z;
    const n2 = GX[ab] * x + GY[ab] * y1 + GZ[ab] * z, n3 = GX[bb] * x1 + GY[bb] * y1 + GZ[bb] * z;
    const n4 = GX[aa + 1] * x + GY[aa + 1] * y + GZ[aa + 1] * z1, n5 = GX[ba + 1] * x1 + GY[ba + 1] * y + GZ[ba + 1] * z1;
    const n6 = GX[ab + 1] * x + GY[ab + 1] * y1 + GZ[ab + 1] * z1, n7 = GX[bb + 1] * x1 + GY[bb + 1] * y1 + GZ[bb + 1] * z1;
    const c = n0 + u * (n1 - n0), d = n2 + u * (n3 - n2), e = n4 + u * (n5 - n4), g = n6 + u * (n7 - n6), h = c + v * (d - c);
    out[t] = h + w * (e + v * (g - e) - h);
  }
}

// ---------------------------------------------------------------- shapes ---
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// size: half sides of the block; lean: how far its faces are from square;
// cuts: corners and edges knocked off, cut: how deep; worn: 0 sharp edges,
// 1 round ones; steps: blocks broken off, leaving a ledge; chips; lumps:
// undulation of the faces; layers: ledges of a rock in sheets; cracks. (The
// first one has everything: what it runs is then ready for the others.)
const RECIPES = [
  { seed: 66, size: [0.5, 0.4, 0.33], lean: 0.24, cuts: 5, cut: 0.24, worn: 0.2, steps: 2, chips: 6, lumps: 0.025, layers: 0.4, cracks: 2 }, // broken block
  { seed: 11, size: [0.5, 0.36, 0.4], lean: 0.2, cuts: 6, cut: 0.2, worn: 0.35, steps: 1, chips: 5, lumps: 0.03, layers: 0, cracks: 1 }, // block
  { seed: 27, size: [0.5, 0.42, 0.36], lean: 0.34, cuts: 7, cut: 0.26, worn: 0.5, steps: 0, chips: 5, lumps: 0.035, layers: 0, cracks: 1 }, // wedge
  { seed: 35, size: [0.5, 0.19, 0.38], lean: 0.16, cuts: 6, cut: 0.2, worn: 0.35, steps: 1, chips: 4, lumps: 0.02, layers: 1, cracks: 0 }, // slab
  { seed: 41, size: [0.5, 0.37, 0.43], lean: 0, cuts: 14, cut: 0.05, worn: 0.9, steps: 0, chips: 2, lumps: 0.045, layers: 0, cracks: 0 }, // rolled, nearly round
  { seed: 58, size: [0.5, 0.35, 0.42], lean: 0.25, cuts: 9, cut: 0.28, worn: 0.7, steps: 0, chips: 3, lumps: 0.04, layers: 0, cracks: 1 }, // half worn
];

const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};

// The planes and spheres that cut a stone out of the rock.
function makeRecipe(o) {
  const rnd = mulberry32(o.seed), [a, b, c] = o.size, faces = [], normals = [];
  const r1 = () => rnd() * 2 - 1;
  const add = (v, h) => {
    const n = unit(v);
    normals.push(n);
    faces.push(n[0] / h, n[1] / h, n[2] / h);
    return n;
  };
  // the joints: three families
  const joints = [];
  if (o.lean) {
    for (let k = 0; k < 3; k++) {
      for (const side of [-1, 1]) {
        const v = [r1() * o.lean, r1() * o.lean, r1() * o.lean], h = o.size[k] * (0.94 + 0.12 * rnd());
        v[k] = side;
        joints.push({ n: add(v, h), h });
      }
    }
  }
  // the corners (8) and the edges (12) of the block, some of them cut
  // (a round stone: its six sides and its eight corners)
  const dirs = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const k = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (o.lean ? k > 1 : k % 2) dirs.push([x, y, z]);
      }
    }
  }
  for (let i = dirs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
  }
  for (let k = 0; k < o.cuts; k++) {
    const d = dirs[k % dirs.length], n = unit([(d[0] + r1() * 0.35) / a, (d[1] + r1() * 0.35) / b, (d[2] + r1() * 0.35) / c]);
    // (how far the block, or the ellipsoid, goes in that direction)
    const box = Math.abs(n[0]) * a + Math.abs(n[1]) * b + Math.abs(n[2]) * c, ell = Math.hypot(n[0] * a, n[1] * b, n[2] * c);
    add(n, o.lean ? box * (1 - o.cut * (0.6 + 0.8 * rnd())) : ell * (1 - o.cut * (0.4 + 1.6 * rnd())));
  }
  const steps = [];
  for (let k = 0; k < o.steps; k++) {
    // a block gone between two joints: a ledge and a riser
    const p = Math.floor(rnd() * 3), q = (p + 1 + Math.floor(rnd() * 2)) % 3;
    const f = joints[p * 2 + (rnd() < 0.5 ? 0 : 1)], g = joints[q * 2 + (rnd() < 0.5 ? 0 : 1)];
    const t = (j, d) => {
      const n = unit([j.n[0] + r1() * 0.12, j.n[1] + r1() * 0.12, j.n[2] + r1() * 0.12]), h = j.h * d;
      return [n[0] / h, n[1] / h, n[2] / h];
    };
    steps.push(...t(f, 0.5 + 0.25 * rnd()), ...t(g, 0.45 + 0.3 * rnd()));
  }
  const none = new Float64Array(0);
  const R = { worn: o.worn, lumps: o.lumps, layers: o.layers, faces: Float64Array.from(faces), steps: Float64Array.from(steps), chips: none, cracks: none, waves: Float64Array.from({ length: 8 }, (_, i) => r1() * (i < 3 ? 0.45 : 1)), ox: rnd() * 50, oy: rnd() * 50, oz: rnd() * 50, layer: unit([r1() * 0.25, 1, r1() * 0.25]) };
  // chips: broad shells struck off, each at the most prominent of a few places
  const chips = [], TRY = 8, D = new Float64Array(TRY * 12), r = new Float64Array(TRY * 4);
  for (let k = 0; k < o.chips; k++) {
    for (let t = 0; t < TRY; t++) {
      const v = unit([r1(), r1(), r1()]), x = unit([v[1] - v[2], v[2] - v[0], v[0] - v[1]]), y = [v[1] * x[2] - v[2] * x[1], v[2] * x[0] - v[0] * x[2], v[0] * x[1] - v[1] * x[0]];
      for (let i = 0; i < 3; i++) {
        D[t * 12 + i] = v[i];
        // (three others around it)
        D[t * 12 + 3 + i] = v[i] * 0.93 + x[i] * 0.37;
        D[t * 12 + 6 + i] = v[i] * 0.93 - x[i] * 0.185 + y[i] * 0.32;
        D[t * 12 + 9 + i] = v[i] * 0.93 - x[i] * 0.185 - y[i] * 0.32;
      }
    }
    cut(R, D, 0, TRY * 4, r, false);
    let best = 0, most = -1;
    for (let t = 0; t < TRY; t++) {
      const out = r[t * 4] - 0.93 * (r[t * 4 + 1] + r[t * 4 + 2] + r[t * 4 + 3]) / 3;
      if (out > most) {
        most = out;
        best = t;
      }
    }
    const i = best * 12, rho = 0.35 + 0.8 * rnd(), e = r[best * 4] + rho - (0.25 + 0.35 * rnd()) * Math.min(Math.max(most, 0.03), 0.16);
    chips.push(D[i] * e, D[i + 1] * e, D[i + 2] * e, e * e - rho * rho);
    R.chips = Float64Array.from(chips);
  }
  const cracks = [];
  for (let k = 0; k < o.cracks; k++) {
    const j = joints[Math.floor(rnd() * joints.length)], n = unit([j.n[0] + r1() * 0.3, j.n[1] + r1() * 0.3, j.n[2] + r1() * 0.3]);
    cracks.push(n[0], n[1], n[2], j.h * (0.1 + 0.4 * rnd()));
  }
  R.cracks = Float64Array.from(cracks);
  return R;
}

// How far a stone goes from its centre along n unit vectors of D, from the
// one number `at` on: into r. fine: with the relief too small for the mesh.
// (In passes over many points: short loops on typed arrays are fast at once.)
const LOT = 512, LOW = new Float64Array(LOT), MID = new Float64Array(LOT), TINY = new Float64Array(LOT);
function cut(R, D, at, n, r, fine) {
  cutPlanes(R.faces, R.steps, R.waves, R.worn, D, at, n, r);
  noiseLine(D, r, at, n, 5.3, R.oy, R.oz, R.ox, MID);
  cutChips(R.chips, D, at, n, r);
  if (fine) noiseLine(D, r, at, n, 17, R.oz, R.ox, R.oy, TINY);
  finish(R, R.layer, R.cracks, fine ? 1 : 0, D, at, n, r);
}
// Smooth maximum of what the planes allow: a round one (power 8) and a sharp
// one (power 32), the edges are more or less worn from place to place.
function cutPlanes(F, T, W, worn, D, at, n, r) {
  for (let k = 0; k < n; k++) {
    const o = (at + k) * 3, x = D[o], y = D[o + 1], z = D[o + 2];
    let a = 0, b = 0;
    for (let i = 0; i < F.length; i += 3) {
      const q = x * F[i] + y * F[i + 1] + z * F[i + 2];
      if (q > 0) {
        const q2 = q * q, q4 = q2 * q2, q8 = q4 * q4, q16 = q8 * q8;
        a += q8;
        b += q16 * q16;
      }
    }
    a = Math.sqrt(Math.sqrt(Math.sqrt(a)));
    b = Math.sqrt(Math.sqrt(Math.sqrt(Math.sqrt(Math.sqrt(b)))));
    // (changes slowly around the stone, about -0.5..0.5)
    const low = x * W[0] + y * W[1] + z * W[2] + x * y * W[3] + y * z * W[4] + z * x * W[5] + (x * x - z * z) * 0.5 * W[6] + x * y * z * 2 * W[7];
    let v = b + (a - b) * Math.min(Math.max(worn + low * 0.7, 0), 1);
    // the ledges: beyond both planes of a step, nothing
    for (let i = 0; i < T.length; i += 6) {
      const p = x * T[i] + y * T[i + 1] + z * T[i + 2], q = x * T[i + 3] + y * T[i + 4] + z * T[i + 5];
      const h = Math.max(0.3 - Math.abs(p - q), 0), m = Math.min(p, q) - (h * h) / 1.2, g = Math.max(0.22 - Math.abs(m - v), 0);
      v = Math.max(m, v) + (g * g) / 0.88;
    }
    LOW[k] = low;
    r[at + k] = 1 / v;
  }
}
function cutChips(C, D, at, n, r) {
  for (let k = 0; k < n; k++) {
    const o = (at + k) * 3, x = D[o], y = D[o + 1], z = D[o + 2];
    let l = r[at + k];
    for (let i = 0; i < C.length; i += 4) {
      const p = x * C[i] + y * C[i + 1] + z * C[i + 2], q = p * p - C[i + 3];
      if (p > 0 && q > 0) l = Math.min(l, p - Math.sqrt(q) + 0.03 * MID[k]);
    }
    r[at + k] = l;
  }
}
function finish(R, L, K, fine, D, at, n, r) {
  const { lumps, layers } = R, smooth = fine * (1.25 - 0.75 * R.worn), lx = L[0], ly = L[1], lz = L[2];
  for (let k = 0; k < n; k++) {
    const o = (at + k) * 3, l = r[at + k], x = D[o] * l, y = D[o + 1] * l, z = D[o + 2] * l, low = LOW[k], mid = MID[k];
    let e = 1 + lumps * (low * 1.6 + mid * 0.8);
    if (layers > 0) {
      // sheets of rock: on the sides, each one stands back by its own amount
      const p = x * lx + y * ly + z * lz, u = p * 15 + mid * 0.5, i = Math.floor(u), f = Math.min(Math.max((u - i - 0.8) * 5, 0), 1), g = PERM[i & 255], h = PERM[(i + 1) & 255];
      e -= layers * 0.075 * (1 - Math.abs(p / l)) * ((g + (h - g) * f) / 255) * Math.min(Math.max(0.6 + low * 1.5, 0), 1);
    }
    if (fine > 0) {
      // (some sides are smooth, others rough)
      const t = TINY[k];
      e += Math.min(Math.max(0.5 + low * 1.6, 0.12), 1.1) * smooth * t * (0.014 + 0.02 * mid);
      const w = 0.017 * Math.min(Math.max(0.55 + low * 2.4, 0), 1);
      for (let i = 0; i < K.length; i += 4) {
        const u = Math.abs(x * K[i] + y * K[i + 1] + z * K[i + 2] - K[i + 3] + 0.05 * mid + 0.015 * t);
        if (u < w) e -= 2.06 * (w - u);
      }
    }
    r[at + k] = l * e;
  }
}

// ----- the sphere unfolded in a square, -1..1 (octahedral map): its centre is
// the top (+y), its corners the bottom; each point of its sides is there twice
function unfold(u, v, out, k) {
  const y = 1 - Math.abs(u) - Math.abs(v);
  let x = u, z = v;
  if (y < 0) {
    x = (1 - Math.abs(v)) * (u < 0 ? -1 : 1);
    z = (1 - Math.abs(u)) * (v < 0 ? -1 : 1);
  }
  const l = 1 / Math.sqrt(x * x + y * y + z * z);
  out[k * 3] = x * l;
  out[k * 3 + 1] = y * l;
  out[k * 3 + 2] = z * l;
}

// A closed mesh of S x S x 2 triangles around a stone (S even).
function gridMesh(R, S) {
  const id = new Int32Array((S + 1) * (S + 1)), P = new Float64Array((S * S + 2) * 3), F = new Int32Array(S * S * 6);
  let n = 0;
  for (let j = 0; j <= S; j++) {
    for (let i = 0; i <= S; i++) {
      // the sides are folded onto themselves
      let a = i, b = j;
      if ((i === 0 || i === S) && j > S / 2) b = S - j;
      if ((j === 0 || j === S) && i > S / 2) a = S - i;
      if ((i === 0 || i === S) && (j === 0 || j === S)) a = b = 0;
      if (a !== i || b !== j) id[j * (S + 1) + i] = id[b * (S + 1) + a];
      else {
        id[j * (S + 1) + i] = n;
        unfold((2 * i) / S - 1, (2 * j) / S - 1, P, n++);
      }
    }
  }
  const r = new Float64Array(n);
  cut(R, P, 0, n, r, false);
  for (let k = 0; k < n * 3; k++) P[k] *= r[(k / 3) | 0];
  for (let j = 0, o = 0; j < S; j++) {
    for (let i = 0; i < S; i++, o += 6) {
      const k = j * (S + 1) + i, a = id[k], b = id[k + 1], c = id[k + S + 1], d = id[k + S + 2];
      if (i < S / 2 === j < S / 2) F.set([a, c, b, b, c, d], o);
      else F.set([a, c, d, a, d, b], o);
    }
  }
  return { P, F };
}

// Fewer triangles, where they matter: the edge whose loss changes the shape
// least goes first (quadric errors, Garland and Heckbert). For meshes of nv
// points and nf triangles; gives one for each number of triangles of `goals`,
// from the finest to the lightest.
// (In small functions: they are only used at start, and must be fast at once.)
function simplifier(nv, nf) {
  const FAN = 16, max = nf * 6; // (FAN: triangles around a point, at most)
  const Q = new Float64Array(nv * 10), fan = new Int16Array(nv * FAN), deg = new Uint8Array(nv), age = new Int16Array(nv), mark = new Int32Array(nv), gone = new Uint8Array(nf);
  const heap = new Int32Array(max), cost = new Float64Array(max), ends = new Int16Array(max * 4), to = new Float64Array(max * 3);
  let P = Q, F = heap, size = 0, made = 0, left = 0, tick = 0;

  // what a triangle adds to the error of its three points
  const weigh = (f) => {
    const a = F[f * 3] * 3, b = F[f * 3 + 1] * 3, c = F[f * 3 + 2] * 3, E = 1e-3; // (E: a little pull to where the point is, there is always a solution)
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const w = Math.sqrt(x * x + y * y + z * z) + 1e-12;
    x /= w;
    y /= w;
    z /= w;
    const d = -(x * P[a] + y * P[a + 1] + z * P[a + 2]);
    for (let k = 0; k < 3; k++) {
      const v = F[f * 3 + k], o = v * 10, X = P[v * 3], Y = P[v * 3 + 1], Z = P[v * 3 + 2];
      fan[v * FAN + deg[v]++] = f;
      Q[o] += w * (x * x + E);
      Q[o + 1] += w * x * y;
      Q[o + 2] += w * x * z;
      Q[o + 3] += w * (x * d - E * X);
      Q[o + 4] += w * (y * y + E);
      Q[o + 5] += w * y * z;
      Q[o + 6] += w * (y * d - E * Y);
      Q[o + 7] += w * (z * z + E);
      Q[o + 8] += w * (z * d - E * Z);
      Q[o + 9] += w * (d * d + E * (X * X + Y * Y + Z * Z));
    }
  };
  // the edges wait in a heap, the cheapest first; an edge is out of date once
  // one of its ends has moved
  const push = (a, b) => {
    const i = a * 10, j = b * 10;
    const A = Q[i] + Q[j], B = Q[i + 1] + Q[j + 1], C = Q[i + 2] + Q[j + 2], D = Q[i + 3] + Q[j + 3], G = Q[i + 4] + Q[j + 4];
    const H = Q[i + 5] + Q[j + 5], I = Q[i + 6] + Q[j + 6], J = Q[i + 7] + Q[j + 7], K = Q[i + 8] + Q[j + 8];
    const c0 = G * J - H * H, c1 = C * H - B * J, c2 = B * H - C * G, c3 = A * J - C * C, c4 = B * C - A * H, c5 = A * G - B * B;
    const det = -1 / (A * c0 + B * c1 + C * c2);
    const x = (D * c0 + I * c1 + K * c2) * det, y = (D * c1 + I * c3 + K * c4) * det, z = (D * c2 + I * c4 + K * c5) * det;
    const e = made++, c = D * x + I * y + K * z + Q[i + 9] + Q[j + 9];
    cost[e] = c;
    ends[e * 4] = a;
    ends[e * 4 + 1] = b;
    ends[e * 4 + 2] = age[a];
    ends[e * 4 + 3] = age[b];
    to[e * 3] = x;
    to[e * 3 + 1] = y;
    to[e * 3 + 2] = z;
    let k = size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (cost[heap[p]] <= c) break;
      heap[k] = heap[p];
      k = p;
    }
    heap[k] = e;
  };
  const pop = () => {
    const e = heap[0], last = heap[--size], c = cost[last];
    let k = 0;
    for (let n = 1; n < size; n = k * 2 + 1) {
      if (n + 1 < size && cost[heap[n + 1]] < cost[heap[n]]) n++;
      if (cost[heap[n]] >= c) break;
      heap[k] = heap[n];
      k = n;
    }
    heap[k] = last;
    return e;
  };
  // would a triangle around v turn over if v went to the end of e, u being gone?
  const turns = (v, u, e) => {
    const X = to[e * 3], Y = to[e * 3 + 1], Z = to[e * 3 + 2];
    for (let i = v * FAN, n = i + deg[v]; i < n; i++) {
      const f = fan[i] * 3, k = F[f] === v ? 0 : F[f + 1] === v ? 1 : 2, b = F[f + (k === 2 ? 0 : k + 1)], c = F[f + (k === 0 ? 2 : k - 1)];
      if (b === u || c === u) continue;
      const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2], cx = P[c * 3] - bx, cy = P[c * 3 + 1] - by, cz = P[c * 3 + 2] - bz;
      const ax = P[v * 3] - bx, ay = P[v * 3 + 1] - by, az = P[v * 3 + 2] - bz, ex = X - bx, ey = Y - by, ez = Z - bz;
      const mx = cy * az - cz * ay, my = cz * ax - cx * az, mz = cx * ay - cy * ax, nx = cy * ez - cz * ey, ny = cz * ex - cx * ez, nz = cx * ey - cy * ex;
      if (mx * nx + my * ny + mz * nz < 0.35 * Math.sqrt((mx * mx + my * my + mz * mz) * (nx * nx + ny * ny + nz * nz))) return true;
    }
    return false;
  };
  // how many neighbours two points share
  const shared = (a, b) => {
    let n = 0;
    tick++;
    for (let i = a * FAN, m = i + deg[a]; i < m; i++) for (let k = 0, f = fan[i] * 3; k < 3; k++) mark[F[f + k]] = tick;
    mark[a] = mark[b] = 0;
    for (let i = b * FAN, m = i + deg[b]; i < m; i++) {
      for (let k = 0, f = fan[i] * 3; k < 3; k++) {
        const v = F[f + k];
        if (mark[v] === tick) {
          mark[v] = 0;
          n++;
        }
      }
    }
    return n;
  };
  // b goes into a: their two triangles disappear, the others of b become a's
  const join = (a, b, e) => {
    for (let k = 0; k < 3; k++) P[a * 3 + k] = to[e * 3 + k];
    for (let k = 0; k < 10; k++) Q[a * 10 + k] += Q[b * 10 + k];
    let n = 0;
    for (let i = 0; i < deg[a]; i++) {
      const f = fan[a * FAN + i], o = f * 3;
      if (F[o] === b || F[o + 1] === b || F[o + 2] === b) gone[f] = 1;
      else fan[a * FAN + n++] = f;
    }
    for (let i = 0; i < deg[b]; i++) {
      const f = fan[b * FAN + i], o = f * 3;
      if (gone[f]) continue;
      F[F[o] === b ? o : F[o + 1] === b ? o + 1 : o + 2] = a;
      fan[a * FAN + n++] = f;
    }
    deg[a] = n;
    age[a]++;
    age[b] = -1;
    left -= 2;
    // its edges are new ones
    mark[a] = ++tick;
    for (let i = 0; i < n; i++) {
      for (let k = 0, f = fan[a * FAN + i] * 3; k < 3; k++) {
        const v = F[f + k];
        if (mark[v] === tick) continue;
        mark[v] = tick;
        let m = 0;
        for (let h = 0; h < deg[v]; h++) if (!gone[fan[v * FAN + h]]) fan[v * FAN + m++] = fan[v * FAN + h];
        deg[v] = m;
        push(a, v);
      }
    }
  };
  const copy = () => {
    const at = new Int16Array(nv).fill(-1), pos = [], idx = [];
    for (let o = 0; o < nf * 3; o++) {
      if (gone[(o / 3) | 0]) continue;
      const v = F[o];
      if (at[v] < 0) {
        at[v] = pos.length / 3;
        pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      }
      idx.push(at[v]);
    }
    return { pos, idx };
  };
  return (mesh, goals) => {
    ({ P, F } = mesh);
    for (const t of [Q, deg, age, mark, gone]) t.fill(0);
    size = made = tick = 0;
    left = nf;
    for (let f = 0; f < nf; f++) weigh(f);
    for (let o = 0; o < nf * 3; o++) {
      const a = F[o], b = F[o % 3 === 2 ? o - 2 : o + 1];
      if (a < b) push(a, b);
    }
    return goals.map((goal) => {
      while (left > goal && size > 0) {
        const e = pop(), a = ends[e * 4], b = ends[e * 4 + 1];
        if (age[a] !== ends[e * 4 + 2] || age[b] !== ends[e * 4 + 3] || deg[a] + deg[b] > FAN) continue;
        // (the surface stays whole: the ends of an edge share two neighbours)
        if (shared(a, b) === 2 && !turns(a, b, e) && !turns(b, a, e)) join(a, b, e);
      }
      return copy();
    });
  };
}

const MAP = 96; // side of the pictures of the relief
const GRID = 18, FINE = 380, LIGHT = 120; // meshes: cells of the first one, triangles of the two others
let SHAPES = null;

// The six shapes, their longest side 1: two meshes each, and the picture of
// their relief: normals (of the shape itself) and hollows.
// (a job, see slices.js)
function* makeShapes() {
  if (SHAPES) return SHAPES;
  const N = MAP, D = new Float64Array(N * N * 3), P = new Float64Array(N * N * 3), n = new Float64Array(N * N * 3), r = new Float64Array(N * N), W = N + 2 * WIDE, mean = new Float64Array(W * W), tmp = new Float64Array(W * W);
  for (let k = 0; k < N * N; k++) unfold((2 * (k % N)) / (N - 1) - 1, (2 * Math.floor(k / N)) / (N - 1) - 1, D, k);
  const data = new Uint8Array(N * N * 4 * RECIPES.length), simplify = simplifier(GRID * GRID + 2, GRID * GRID * 2);
  const list = [];
  for (const [s, o] of RECIPES.entries()) {
    yield;
    const R = makeRecipe(o);
    for (let j = 0; j < N; j++) {
      if (j % 24 === 23) yield;
      cutLine(R, D, j * N, r, P);
    }
    yield;
    for (let j = 1; j < N - 1; j++) normalLine(P, j, n);
    foldSides(n);
    yield;
    for (let j = 0; j < W; j++) wideLine(r, j, mean);
    for (let j = 0; j < W; j++) meanLine(mean, tmp, j, W);
    for (let j = 0; j < W; j++) meanLine(tmp, mean, j, W);
    yield;
    for (let j = 0; j < N; j++) paintLine(n, r, mean, j, data, s * N * N * 4);
    yield;
    const lods = simplify(gridMesh(R, GRID), [FINE, LIGHT]);
    let size = 0;
    for (const { pos } of lods) {
      // (no spike out of the true shape)
      const d = Float64Array.from(pos), n = pos.length / 3, true_ = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const l = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        for (let k = 0; k < 3; k++) d[i * 3 + k] /= l;
      }
      cut(R, d, 0, n, true_, false);
      for (let i = 0; i < n; i++) {
        const l = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), t = Math.min(1, (1.03 * true_[i]) / l);
        for (let k = 0; k < 3; k++) pos[i * 3 + k] *= t;
      }
      for (let k = 0; k < 3 && pos === lods[0].pos; k++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = k; i < pos.length; i += 3) {
          lo = Math.min(lo, pos[i]);
          hi = Math.max(hi, pos[i]);
        }
        size = Math.max(size, hi - lo);
      }
    }
    list.push({ fine: meshOf(lods[0], size), light: meshOf(lods[1], size) });
  }
  SHAPES = { list, data };
  return SHAPES;
}

// ---- the picture of the relief, line by line
function cutLine(R, D, at, r, P) {
  cut(R, D, at, MAP, r, true);
  for (let k = at; k < at + MAP; k++) {
    const l = r[k];
    P[k * 3] = D[k * 3] * l;
    P[k * 3 + 1] = D[k * 3 + 1] * l;
    P[k * 3 + 2] = D[k * 3 + 2] * l;
  }
}
function normalLine(P, j, n) {
  const U = MAP * 3;
  for (let o = (j * MAP + 1) * 3, e = (j * MAP + MAP - 1) * 3; o < e; o += 3) {
    const ux = P[o + 3] - P[o - 3], uy = P[o + 4] - P[o - 2], uz = P[o + 5] - P[o - 1], vx = P[o + U] - P[o - U], vy = P[o + U + 1] - P[o - U + 1], vz = P[o + U + 2] - P[o - U + 2];
    const x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux, l = 1 / Math.sqrt(x * x + y * y + z * z + 1e-30);
    n[o] = x * l;
    n[o + 1] = y * l;
    n[o + 2] = z * l;
  }
}
// (the sides of the square, folded: the mean of what is on both sides of them)
function foldSides(n) {
  const N = MAP;
  const side = (o, a, b) => {
    for (let k = 0; k < 3; k++) n[o * 3 + k] = n[a * 3 + k] + n[b * 3 + k];
  };
  for (let k = 1; k < N - 1; k++) {
    side(k * N, k * N + 1, (N - 1 - k) * N + 1);
    side(k * N + N - 1, k * N + N - 2, (N - 1 - k) * N + N - 2);
    side(k, N + k, N + N - 1 - k);
    side((N - 1) * N + k, (N - 2) * N + k, (N - 2) * N + N - 1 - k);
  }
  for (const o of [0, N - 1, (N - 1) * N, N * N - 1]) n[o * 3 + 1] = -1;
}
// the mean radius around each sample: what is lower is a hollow, what is
// higher an edge (WIDE: how far around, in samples)
const WIDE = 5;
function wideLine(r, j, out) {
  const N = MAP, W = N + 2 * WIDE;
  for (let i = 0; i < W; i++) {
    let a = i - WIDE, b = j - WIDE;
    if (a < 0 || a > N - 1) {
      a = a < 0 ? -a : 2 * (N - 1) - a;
      b = N - 1 - b;
    }
    if (b < 0 || b > N - 1) {
      b = b < 0 ? -b : 2 * (N - 1) - b;
      a = N - 1 - a;
    }
    out[j * W + i] = r[b * N + a];
  }
}
// (turned: done twice, it goes in both directions)
function meanLine(src, dst, j, W) {
  let s = 0;
  for (let i = 0; i < 2 * WIDE; i++) s += src[j * W + i];
  for (let i = WIDE; i < W - WIDE; i++) {
    s += src[j * W + i + WIDE];
    dst[i * W + j] = s / (2 * WIDE + 1);
    s -= src[j * W + i - WIDE];
  }
}
function paintLine(n, r, mean, j, out, at) {
  const N = MAP, up = j > 1 ? 2 * N : 0, down = j < N - 2 ? 2 * N : 0;
  for (let i = 0, o = j * N, m = (j + WIDE) * (N + 2 * WIDE) + WIDE; i < N; i++, o++, m++) {
    const x = n[o * 3], y = n[o * 3 + 1], z = n[o * 3 + 2], l = 127 / Math.sqrt(x * x + y * y + z * z + 1e-30), q = at + o * 4, v = r[o];
    const near = (r[i > 1 ? o - 2 : o] + r[i < N - 2 ? o + 2 : o] + r[o - up] + r[o + down]) * 0.25;
    out[q] = x * l + 128;
    out[q + 1] = y * l + 128;
    out[q + 2] = z * l + 128;
    out[q + 3] = clamp(128 + ((v - near) * 5200 + (v - mean[m]) * 2300) / v, 0, 255);
  }
}

// The buffers of a mesh, shared by all the lots; each normal leans to the
// larger triangles around it, so that the broad sides stay flat.
function meshOf({ pos, idx }, size) {
  const p = Float32Array.from(pos, (v) => v / size), n = new Float32Array(p.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      n[o] += x;
      n[o + 1] += y;
      n[o + 2] += z;
    }
  }
  let far = 0;
  for (let i = 0; i < p.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
    far = Math.max(far, Math.hypot(p[i], p[i + 1], p[i + 2]));
  }
  return { pos: p, position: new THREE.BufferAttribute(p, 3), normal: new THREE.BufferAttribute(n, 3), index: new THREE.BufferAttribute(new Uint16Array(idx), 1), sphere: new THREE.Sphere(new THREE.Vector3(), far) };
}

// -------------------------------------------------------------- material ---
const GRAIN = 1.5; // metres covered by the photograph
const VERT_HEAD = `
attribute vec4 aStone; // its colour, its shape
attribute vec4 aStoneK; // lichen, moss, sheets of rock, a number of its own
attribute vec4 aStoneQ; // how it is turned
attribute vec4 aStoneG; // the ground around it: height from its centre, slopes; where its white vein is
attribute vec4 aStoneW; // the water: height, slopes; how much of the ground is piled against its foot (m)
flat varying vec4 vStone, vStoneK, vStoneQ, vStoneS;
varying vec3 vStoneP, vStoneH;
`;
const VERT_BODY = `
{
  vStone = aStone;
  vStoneK = aStoneK;
  vStoneQ = aStoneQ;
  vStoneP = position;
  vStoneS = vec4(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz), aStoneG.w);
  vec3 r = mat3(instanceMatrix) * position;
  // (far away, a stone of one or two pixels shrinks to nothing: no sparkle)
  float size = max(vStoneS.x, max(vStoneS.y, vStoneS.z));
  vec3 eye = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz - cameraPosition;
  transformed *= smoothstep(0.0022, 0.0046, size * projectionMatrix[1][1] / length(eye));
  // (the cut at its foot: only as deep as the eye looks down on the ground, or
  // one would see through)
  float down = dot(normalize(eye + r), vec3(aStoneG.y, -1.0, aStoneG.z));
  vStoneH = vec3(r.y - aStoneG.x - dot(r.xz, aStoneG.yz), r.y - aStoneW.x - dot(r.xz, aStoneW.yz), min(aStoneW.w, 0.2 * size * (down - 0.05)));
}
`;
const FRAG_HEAD = `
flat varying vec4 vStone, vStoneK, vStoneQ, vStoneS;
varying vec3 vStoneP, vStoneH; // (place in its own space; heights over the ground, over the water, and what lies against its foot)
uniform sampler2D uStCol, uStNrm;
uniform sampler2DArray uStShape;
uniform mat3 normalMatrix;
vec3 stN = vec3(0.0), stFilm = vec3(0.0);
float stWet = 0.0, stShade = 1.0;
${NOISE_GLSL}
// the two coordinates of p across the axis a, and back
vec2 stDown(vec3 p, int a) { return a == 0 ? p.yz : a == 1 ? p.zx : p.xy; }
vec3 stUp(vec2 t, int a) { return a == 0 ? vec3(0.0, t) : a == 1 ? vec3(t.y, 0.0, t.x) : vec3(t, 0.0); }
vec3 stTurn(vec3 v) { return v + 2.0 * cross(vStoneQ.xyz, cross(vStoneQ.xyz, v) + vStoneQ.w * v); }
`;
const FRAG_BODY = `
{
  // (in the stone's own space, in metres: the same grain on all of them)
  vec3 p = vStoneP * vStoneS.xyz, px = dFdx(p), py = dFdy(p);
  float own = vStoneK.w, size = max(vStoneS.x, max(vStoneS.y, vStoneS.z)), pixel = max(length(px), length(py));
  // ---- its true relief, by direction from its centre
  vec3 d = vStoneP / (abs(vStoneP.x) + abs(vStoneP.y) + abs(vStoneP.z));
  vec2 o = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
  vec3 ux = dFdx(vStoneP), uy = dFdy(vStoneP);
  float lod = 0.5 * log2(max(max(dot(ux, ux), dot(uy, uy)) / dot(vStoneP, vStoneP), 1e-12)) + ${Math.log2((MAP - 1) / Math.sqrt(4 * Math.PI)).toFixed(3)};
  vec4 s = textureLod(uStShape, vec3((o * 0.5 + 0.5) * ${((MAP - 1) / MAP).toFixed(7)} + ${(0.5 / MAP).toFixed(7)}, vStone.w), clamp(lod, 0.0, 4.0)); // (coarser, the normals would cancel out)
  vec3 n = normalize((s.xyz - 0.50196) / vStoneS.xyz);
  float hollow = s.a * 2.0 - 1.0; // (-: a hollow, +: an edge)
  // ---- the photograph, laid on the two sides that the surface faces most
  vec3 w = abs(n);
  int a = w.x > w.y ? (w.x > w.z ? 0 : 2) : (w.y > w.z ? 1 : 2), c = w.x < w.y ? (w.x < w.z ? 0 : 2) : (w.y < w.z ? 1 : 2);
  int b = 3 - a - c;
  if (a == c) { a = 0; b = 1; }
  vec2 wt = max((vec2(w[a], w[b]) - 0.5773) / 0.4227, 0.0);
  float k = smoothstep(0.15, 0.85, wt.y / max(wt.x + wt.y, 1e-4));
  vec3 q = p / ${GRAIN.toFixed(2)} + own * vec3(17.0, 31.0, 47.0), qx = px / ${GRAIN.toFixed(2)}, qy = py / ${GRAIN.toFixed(2)}, bump = vec3(0.0);
  vec3 ph = textureGrad(uStCol, stDown(q, a), stDown(qx, a), stDown(qy, a)).rgb;
  if (k > 0.004) ph = mix(ph, textureGrad(uStCol, stDown(q, b), stDown(qx, b), stDown(qy, b)).rgb, k);
  #ifdef STONE_BUMP
  bump = stUp(textureGrad(uStNrm, stDown(q, a), stDown(qx, a), stDown(qy, a)).xy * 2.0 - 1.0, a);
  if (k > 0.004) bump = mix(bump, stUp(textureGrad(uStNrm, stDown(q, b), stDown(qx, b), stDown(qy, b)).xy * 2.0 - 1.0, b), k);
  #endif
  stN = normalize(n + bump * 1.2);
  stFilm = normalize(n + bump * 0.4);
  // ---- its colour
  float li = smoothstep(0.28, 0.5, (ph.g - ph.b) / max(ph.g, 1e-3)); // the lichen of the photograph
  float grain = dot(ph, vec3(0.2126, 0.7152, 0.0722)) / mix(0.147, 0.174, li);
  float big = 0.5 * vnoise(p.xz * 2.3 + own * 91.0) + 0.5 * vnoise(p.yx * 3.1 + own * 57.0);
  vec3 col = vStone.rgb * mix(1.0, grain, 0.6) * (0.75 + 0.5 * big);
  // light and dark bands of a rock in sheets
  col *= 1.0 + 0.75 * vStoneK.z * (vnoise(vec2((p.y + 0.14 * (big - 0.5)) * 34.0, own * 40.0)) - 0.5) * smoothstep(0.03, 0.008, pixel);
  // a vein of quartz or calcite
  float vein = abs(p.x * 0.62 + p.y * 0.4 + p.z * 0.68 + 0.06 * (big - 0.5) - vStoneS.w), wide = 0.004 + 0.012 * big * big;
  col = mix(col, vec3(0.42, 0.4, 0.36) * (0.6 + 0.4 * grain), smoothstep(wide + pixel, wide, vein) * wide / (wide + pixel));
  col *= 1.0 + 0.45 * hollow;
  // ---- the foot: gravel lies against it (seen from near, it is cut unevenly:
  // the ground goes on inside), it is dirty and gets less light
  float foot = vStoneH.x, dry = smoothstep(0.1, 0.5, vStoneH.y), tuft = vnoise(p.xz * 12.0 + own * 31.0);
  if (vStoneH.z > 0.0 && foot > -0.04 && foot < vStoneH.z * (tuft + 0.5 * big - 0.45) * smoothstep(0.025, 0.01, pixel) - 0.04 * smoothstep(0.01, 0.025, pixel)) discard;
  float dirt = 1.0 - smoothstep(0.0, 0.03 + 0.1 * size, foot + 0.12 * size * (big - 0.5) - 0.03 * (grain - 1.0));
  col = mix(col, vec3(0.13, 0.115, 0.09) * (0.5 + 0.5 * grain), 0.7 * dirt * dry);
  stShade = mix(0.5, 1.0, smoothstep(-0.03, 0.03 + 0.16 * size, foot)) * clamp(1.0 + 0.6 * hollow, 0.3, 1.0);
  // ---- lichen and moss, out of reach of the water
  col = mix(col, ph * 1.1, li * vStoneK.x * dry * smoothstep(0.35, 0.6, big));
  float up = stTurn(stN).y;
  float moss = up + 0.9 * (big - 0.5) + 0.5 * (tuft - 0.5) - 0.5 * hollow + 0.35 * (grain - 1.0) - mix(1.45, 0.8, vStoneK.y);
  col *= 1.0 - 0.45 * smoothstep(-0.12, 0.0, moss) * dry * step(0.001, vStoneK.y); // (dark and damp around it)
  moss = smoothstep(-0.03, 0.2, moss) * dry * step(0.001, vStoneK.y);
  col = mix(col, mix(vec3(0.034, 0.043, 0.012), vec3(0.092, 0.098, 0.026), tuft * 0.6 + 0.4 * big) * (0.4 + 0.7 * grain), 0.92 * moss);
  // ---- wet under the water line and 10 cm over it
  stWet = 1.0 - smoothstep(-0.02, 0.03, vStoneH.y - 0.1 - 0.06 * (big - 0.5) - 0.02 * (grain - 1.0));
  diffuseColor.rgb = mix(col, 0.64 * pow(col, vec3(1.25)), stWet);
}
`;
const FRAG_NORMAL = `
  vec3 normal = normalize(normalMatrix * stTurn(stN));
  stFilm = normalize(normalMatrix * stTurn(stFilm));
  vec3 nonPerturbedNormal = normalize(vNormal);
`;
const FRAG_LIGHT = `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  // (the light goes before the mesh itself turns away from it: no jagged edge)
  vec3 sun = directLight.color * smoothstep(-0.08, 0.22, dot(normalize(vNormal), directLight.direction));
  reflectedLight.directDiffuse += sun * saturate(dot(geometryNormal, directLight.direction)) * BRDF_Lambert(material.diffuseColor);
  // the film of water
  vec3 h = normalize(directLight.direction + geometryViewDir);
  float nh = saturate(dot(stFilm, h)), nl = saturate(dot(stFilm, directLight.direction)), a2 = 0.02;
  float t = nh * nh * (a2 - 1.0) + 1.0;
  reflectedLight.directSpecular += sun * nl * stWet * 0.005 * a2 / (PI * t * t) / max(0.1, saturate(dot(stFilm, geometryViewDir)));
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;
// The light that comes from below: stones lie among stones, grey and in the
// sun, not over the green ground that the sky light stands for.
const FRAG_BOUNCE = `
#if NUM_HEMI_LIGHTS > 0
  {
    vec3 below = vec3(0.075, 0.073, 0.066);
    #if NUM_DIR_LIGHTS > 0
    below += directionalLights[0].color * 0.1 * vCloudS;
    #endif
    irradiance += (below - hemisphereLights[0].groundColor) * (0.5 - 0.5 * dot(geometryNormal, hemisphereLights[0].direction));
  }
#endif
#include <lights_fragment_maps>
`;
const FRAG_SKY = `
#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= stShade;
  if (stWet > 0.0) {
    // the sun and the sky in the film of water
    vec3 v = normalize(vViewPosition), r = (vec4(reflect(-v, stFilm), 0.0) * viewMatrix).xyz;
    float f = 0.02 + 0.98 * pow(1.0 - saturate(dot(v, stFilm)), 5.0);
    vec3 sky = mix(vec3(0.05, 0.055, 0.045), mix(vec3(0.62, 0.84, 1.1), vec3(0.14, 0.24, 0.48), smoothstep(0.0, 0.7, r.y)), smoothstep(-0.15, 0.15, r.y));
    totalEmissiveRadiance += (reflectedLight.directSpecular + sky * f * stWet) * stShade;
  }
`;

let MATERIAL = null, MATERIAL_KEY = '', RELIEF = null;

// The material of all the boulders. (The first call cuts the shapes: better
// done while the world loads.)
export function boulderMaterial() {
  const lv = photoLevel(), key = lv.relief ? 'n' : '';
  if (MATERIAL && MATERIAL_KEY === key) return MATERIAL;
  if (MATERIAL) MATERIAL.dispose();
  if (!RELIEF) {
    RELIEF = new THREE.DataArrayTexture(atOnce(makeShapes()).data, MAP, MAP, RECIPES.length);
    RELIEF.magFilter = THREE.LinearFilter;
    RELIEF.minFilter = THREE.LinearMipmapLinearFilter;
    RELIEF.generateMipmaps = true;
    RELIEF.needsUpdate = true;
  }
  const m = new THREE.MeshLambertMaterial();
  m.name = 'boulders';
  if (lv.relief) m.defines = { STONE_BUMP: '' };
  m.shadowSide = THREE.FrontSide; // (their back is in the ground: with it, light would pass under them)
  const uniforms = { uStCol: { value: photoTex('mossy_rock') }, uStNrm: { value: photoTex('mossy_rock', 'nrm') }, uStShape: { value: RELIEF } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
    sh.fragmentShader =
      FRAG_HEAD +
      sh.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', FRAG_LIGHT)
        .replace('#include <color_fragment>', FRAG_BODY)
        .replace('#include <normal_fragment_begin>', FRAG_NORMAL)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_maps>', FRAG_BOUNCE)
        .replace('#include <aomap_fragment>', FRAG_SKY);
  };
  m.customProgramCacheKey = () => 'boulder1' + key;
  MATERIAL_KEY = key;
  MATERIAL = withCloudShadow(m, 'st');
  return MATERIAL;
}

// ---------------------------------------------------------------- meshes ---
// Rocks of the Alps: their colour (linear), how common they are, and how
// much they are made of sheets.
const ROCKS = [
  { c: [0.235, 0.228, 0.214], w: 4, sheets: 0 }, // granite
  { c: [0.165, 0.165, 0.162], w: 3, sheets: 1 }, // gneiss
  { c: [0.29, 0.279, 0.25], w: 2.5, sheets: 0 }, // limestone
  { c: [0.112, 0.116, 0.121], w: 1.2, sheets: 0.6 }, // schist
  { c: [0.2, 0.158, 0.114], w: 0.9, sheets: 0.3 }, // rusty
  { c: [0.148, 0.158, 0.14], w: 0.7, sheets: 0.3 }, // greenish
];
const BIG = 0.6; // from that size on, the finer mesh (m)

// The numbers of a stone come from its own seed.
function seeded(b) {
  const v = b.seed == null ? b.x * 12.9 + b.z * 78.2 : b.seed, i = Math.floor(v);
  return mulberry32((Math.imul(i | 0, 0x9e3779b1) ^ Math.floor((v - i) * 4294967295)) >>> 0);
}

// The plane that goes through a surface around (x, z), r metres away: height
// at the centre and slopes; null where there is nothing.
function planeOf(f, x, z, r) {
  const c = f(x, z), at = r > 0 ? [f(x - r, z), f(x + r, z), f(x, z - r), f(x, z + r)] : [], some = at.filter((v) => v != null);
  if (c == null && !some.length) return null;
  const slope = (a, b) => (a == null || b == null ? 0 : (b - a) / (2 * r));
  return [c == null ? some.reduce((a, b) => a + b, 0) / some.length : c, slope(at[0], at[1]), slope(at[2], at[3])];
}

const UP = new THREE.Vector3(0, 1, 0);

// The boulders of `list` ({ x, y, z, s, seed }, in the world): a group to add
// to the scene itself. wet(x, z): height of the water there, or null;
// ground(x, z), if given: height of the ground as it is drawn, for slopes and
// for the gravel at their feet; worn: 0 for the sharp blocks of a scree, 1 for
// the round stones of a river, null for all.
export const boulderMesh = (list, opts) => atOnce(boulderJob(list, opts));
// (the same, a job: see slices.js)
export function* boulderJob(list, { shadows = false, wet = null, ground = null, worn = null } = {}) {
  const shapes = (yield* makeShapes()).list, material = boulderMaterial(), group = new THREE.Group();
  group.name = 'boulders';
  if (!list.length) return group;
  // (measured from the middle of the lot: precise far from the origin)
  const mid = group.position;
  for (const b of list) mid.set(mid.x + b.x / list.length, mid.y + b.y / list.length, mid.z + b.z / list.length);
  mid.round();
  const lots = shapes.map(() => [[], []]);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), A = new THREE.Vector3();
  let total = 0;
  for (const r of ROCKS) total += r.w;
  const pick = [];
  RECIPES.forEach((r, k) => pick.push(...Array(worn == null ? 1 : Math.round(9 * Math.exp(-(((r.worn - 0.2 - 0.65 * worn) / 0.25) ** 2)))).fill(k)));
  let count = 0;
  for (const b of list) {
    if (++count % 6 === 0) yield;
    const rnd = seeded(b), s = b.s, big = s >= BIG;
    const u = rnd(), k = b.shape != null ? b.shape : pick[Math.floor(u * pick.length)], shape = shapes[k];
    let w = rnd() * total, rock = 0;
    while (rock < ROCKS.length - 1 && (w -= ROCKS[rock].w) > 0) rock++;
    const R = ROCKS[rock], tone = 0.78 + 0.44 * rnd(), warm = (rnd() - 0.5) * 0.1;
    const soil = (ground && planeOf(ground, b.x, b.z, s * 0.45)) || [b.y, 0, 0], water = wet && planeOf(wet, b.x, b.z, big ? s * 0.45 : 0);
    // its turn: on the slope, on a broad side, either way up, leaning a little
    // (a slab less than a block)
    const lean = 1.2 * RECIPES[k].size[1];
    Q.setFromUnitVectors(UP, A.set(-soil[1] * 0.7, 1, -soil[2] * 0.7).normalize());
    Q.multiply(T.setFromAxisAngle(UP, rnd() * Math.PI * 2));
    Q.multiply(T.setFromAxisAngle(A.set(1, 0, 0), (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * lean));
    Q.multiply(T.setFromAxisAngle(A.set(0, 0, 1), (rnd() - 0.5) * lean));
    S.set(1 - 0.16 * rnd(), 0.86 + 0.28 * rnd(), 0.86 + 0.24 * rnd()).multiplyScalar(s);
    M.compose(P.set(0, 0, 0), Q, S);
    // how far it goes under and over the slope from its centre
    const v = shape.light.pos, e = M.elements, a = e[1] - e[0] * soil[1] - e[2] * soil[2], c = e[5] - e[4] * soil[1] - e[6] * soil[2], d = e[9] - e[8] * soil[1] - e[10] * soil[2];
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < v.length; i += 3) {
      const y = a * v[i] + c * v[i + 1] + d * v[i + 2];
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    // sunk by about a third
    const y = b.y - lo - (0.28 + 0.1 * rnd()) * (hi - lo), old = rnd(), moss = rnd(), vein = rnd(), own = rnd();
    M.setPosition(b.x - mid.x, y - mid.y, b.z - mid.z);
    lots[k][big ? 0 : 1].push({
      m: M.clone(),
      d: [
        ...[R.c[0] * tone * (1 + warm), R.c[1] * tone, R.c[2] * tone * (1 - warm), k],
        ...[big ? (0.25 + 0.75 * old) ** 2 : 0.06 * old, big ? Math.max(0, moss * 2 - 1) : 0, R.sheets, own],
        ...[Q.x, Q.y, Q.z, Q.w],
        ...[soil[0] - y, soil[1], soil[2], vein < 0.2 ? (vein * 10 - 1) * 0.3 * s : 99],
        ...(water ? [water[0] - y, water[1], water[2]] : [-999, 0, 0]),
        ground && s > 0.4 ? Math.min(0.06 * s * Math.min(s, 1), 0.09) : 0,
      ],
    });
  }
  lots.forEach((lods, k) => {
    lods.forEach((lot, l) => {
      if (!lot.length) return;
      const src = l ? shapes[k].light : shapes[k].fine, g = new THREE.BufferGeometry();
      g.setAttribute('position', src.position);
      g.setAttribute('normal', src.normal);
      g.setIndex(src.index);
      const n = lot[0].d.length, data = new THREE.InstancedInterleavedBuffer(new Float32Array(lot.length * n), n);
      let o = 0;
      for (const [name, size] of [['aStone', 4], ['aStoneK', 4], ['aStoneQ', 4], ['aStoneG', 4], ['aStoneW', 4]]) {
        g.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, o));
        o += size;
      }
      g.boundingSphere = src.sphere;
      const mesh = new THREE.InstancedMesh(g, material, lot.length);
      lot.forEach((b, i) => {
        mesh.setMatrixAt(i, b.m);
        data.array.set(b.d, i * n);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = !!shadows;
      mesh.addEventListener('dispose', freeStones);
      group.add(mesh);
    });
  });
  return group;
}

// What belongs to one lot goes with its mesh; the shapes stay, for the others.
function freeStones(e) {
  const g = e.target.geometry;
  e.target.removeEventListener('dispose', freeStones);
  g.deleteAttribute('position');
  g.deleteAttribute('normal');
  g.setIndex(null);
  g.dispose();
}

export function disposeBoulders(group) {
  if (group.parent) group.parent.remove(group);
  for (const m of group.children.slice()) m.dispose();
  group.clear();
}
