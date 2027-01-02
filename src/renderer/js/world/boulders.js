// Boulders and stones: beds of the torrents, foot of the cliffs, roadsides.
// - Six shapes are cut at start as nature does it: blocks bounded by the
//   joints of the rock, their corners knocked off, edges worn round, chips
//   and broken steps. Each one is a mesh with few triangles, pulled onto the
//   shape so that its ridges stay sharp, and a small picture of its true
//   relief (normals and hollows), read by direction from its centre.
// - All the meshes are made of the same corners and triangles: whatever its
//   shapes, a lot is drawn in two calls (big stones, small ones).
// - The grain comes from a photograph of rock, in metres, whatever the size
//   of the stone; its lichen is kept on some and turned to bare rock on the
//   others.
// - One shared material: grey stones of all kinds, moss, dirt at the foot,
//   wet and dark at the water line. The ground around them gets less light.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { NOISE_GLSL } from './sky.js';
import { withCloudShadow, SKY_LOST } from './weather.js';
import { photoTex, photoLevel } from './photomats.js';
import { atOnce } from './slices.js';
import { lastingMaterials } from './lent.js';
import { layerOf } from './ground.js';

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
// undulation of the faces; layers: ledges of a rock in sheets; cracks;
// asMade: how many lie this way up (else one in two); often: how common (else
// 1: this one would be known again anywhere). (The first one has
// everything: what it runs is then ready for the others.)
const RECIPES = [
  { seed: 69, size: [0.5, 0.4, 0.33], lean: 0.24, cuts: 5, cut: 0.24, worn: 0.2, steps: 1, chips: 7, lumps: 0.025, layers: 0.4, cracks: 2, often: 0.7 }, // broken block
  { seed: 14, size: [0.5, 0.36, 0.4], lean: 0.2, cuts: 6, cut: 0.2, worn: 0.35, steps: 0, chips: 6, lumps: 0.03, layers: 0, cracks: 1 }, // block
  { seed: 27, size: [0.5, 0.42, 0.36], lean: 0.34, cuts: 7, cut: 0.26, worn: 0.5, steps: 0, chips: 5, lumps: 0.035, layers: 0, cracks: 1, asMade: 0 }, // wedge
  { seed: 35, size: [0.5, 0.19, 0.38], lean: 0.16, cuts: 6, cut: 0.2, worn: 0.35, steps: 1, chips: 4, lumps: 0.02, layers: 1, cracks: 0, asMade: 0 }, // slab
  { seed: 71, size: [0.5, 0.37, 0.42], lean: 0, cuts: 26, cut: 0.08, worn: 0.8, steps: 0, chips: 0, lumps: 0.012, layers: 0, cracks: 0, asMade: 1 }, // rolled, nearly round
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
  // the corners (8) and the edges (12) of the block, some of them cut (a round
  // stone has no block: it is worn from all sides)
  const dirs = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        const k = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (k > (o.lean ? 1 : 0)) dirs.push([x, y, z]);
      }
    }
  }
  for (let i = dirs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
  }
  for (let k = 0; k < o.cuts; k++) {
    const d = o.lean ? dirs[k % dirs.length] : unit(dirs[k]), j = o.lean ? 0.35 : 0.2, n = unit([(d[0] + r1() * j) / a, (d[1] + r1() * j) / b, (d[2] + r1() * j) / c]);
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
      const p = x * lx + y * ly + z * lz, u = p * 15 + mid * 0.5, i = Math.floor(u), f = Math.min(Math.max((u - i - 0.65) * 2.9, 0), 1), g = PERM[i & 255], h = PERM[(i + 1) & 255];
      e -= layers * 0.075 * (1 - Math.abs(p / l)) * ((g + (h - g) * f) / 255) * Math.min(Math.max(0.6 + low * 1.5, 0), 1);
    }
    if (fine > 0) {
      // (some sides are smooth, others rough)
      const t = TINY[k];
      e += Math.min(Math.max(0.5 + low * 1.6, 0.12), 1.1) * smooth * t * (0.014 + 0.02 * mid);
      const w = 0.023 * Math.min(Math.max(0.55 + low * 2.4, 0), 1);
      for (let i = 0; i < K.length; i += 4) {
        const u = Math.abs(x * K[i] + y * K[i + 1] + z * K[i + 2] - K[i + 3] + 0.05 * mid + 0.015 * t);
        if (u < w) e -= 1.6 * (w - u);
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

const MAP = 96; // side of the pictures of the relief
const CUTS = [2, 3, 5, 9]; // levels of detail of the meshes: 48, 108, 300 and 972 triangles
const HOLD = [[0.05, 0.03, 0.02, 0.02], [0.05, 0.03, 0.02, 0.02], [0.1, 0.05, 0.05], [0.1, 0.05]]; // (see pull: freer, some triangles would turn over)

// The corners and triangles of all the meshes: a cube, its sides cut in S x S
// squares for each S of CUTS, one after the other (corner, first: where each
// level starts).
function cubes() {
  const at = [], tri = [], corner = [0], first = [0];
  for (const S of CUTS) {
    const id = new Map();
    const p = (a, e, u, v) => {
      const c = [0, 0, 0];
      c[a] = e;
      c[(a + 1) % 3] = u;
      c[(a + 2) % 3] = v;
      const k = (c[0] * 16 + c[1]) * 16 + c[2];
      if (!id.has(k)) {
        id.set(k, at.length / 3);
        for (const t of c) at.push((2 * t) / S - 1);
      }
      return id.get(k);
    };
    for (let a = 0; a < 3; a++) {
      for (const e of [0, S]) {
        for (let i = 0; i < S; i++) {
          for (let j = 0; j < S; j++) {
            const A = p(a, e, i, j), B = p(a, e, i + 1, j), C = p(a, e, i + 1, j + 1), D = p(a, e, i, j + 1), q = e ? [A, B, C, D] : [A, D, C, B];
            // (cut towards the nearest corner of the cube)
            if (i + 0.5 < S / 2 === j + 0.5 < S / 2) tri.push(q[0], q[1], q[2], q[0], q[2], q[3]);
            else tri.push(q[0], q[1], q[3], q[1], q[2], q[3]);
          }
        }
      }
    }
    corner.push(at.length / 3);
    first.push(tri.length);
  }
  return { at, tri: Uint16Array.from(tri), corner, first };
}

// The pictures of the relief are worked out with a margin, WIDE samples on each
// side: what comes after a side of the square is folded back inside it.
const WIDE = 6, ROW = MAP + 2 * WIDE;
function foldMargin(P) {
  const L = MAP - 1;
  for (let j = -WIDE; j < MAP + WIDE; j++) {
    for (let i = -WIDE; i < MAP + WIDE; i++) {
      if (i >= 0 && i <= L && j >= 0 && j <= L) {
        i = L;
        continue;
      }
      let a = i, b = j;
      if (a < 0 || a > L) {
        a = a < 0 ? -a : 2 * L - a;
        b = L - b;
      }
      if (b < 0 || b > L) {
        b = b < 0 ? -b : 2 * L - b;
        a = L - a;
      }
      const o = ((j + WIDE) * ROW + i + WIDE) * 3, k = ((b + WIDE) * ROW + a + WIDE) * 3;
      P[o] = P[k];
      P[o + 1] = P[k + 1];
      P[o + 2] = P[k + 2];
    }
  }
}

let SHAPES = null, WORK = null;

// The six shapes, their longest side 1: the corners of their meshes, and the
// picture of their relief: normals (of the shape itself) and hollows. Made in
// small steps, see below.
function* cutShapes() {
  const N = MAP, D = new Float64Array(N * N * 3), P = new Float64Array(ROW * ROW * 3), n = new Float64Array(ROW * ROW * 3), broad = new Float64Array(ROW * ROW * 3), r = new Float64Array(N * N);
  const net = cubes(), all = net.corner[CUTS.length], relief = new Uint8Array(N * N * 4 * RECIPES.length), mesh = new Float32Array(all * 8 * RECIPES.length), low = [];
  for (let k = 0; k < N * N; k++) unfold((2 * (k % N)) / (N - 1) - 1, (2 * Math.floor(k / N)) / (N - 1) - 1, D, k);
  yield;
  let far = 0;
  for (let s = 0; s < RECIPES.length; s++) {
    const R = makeRecipe(RECIPES[s]);
    yield;
    for (let j = 0; j < N; j++) {
      cutLine(R, D, j, r, P);
      if (j % 16 === 15) yield;
    }
    foldMargin(P);
    for (let j = 0; j < N; j++) {
      normalLine(P, j, 1, n);
      normalLine(P, j, 3, broad);
    }
    yield;
    for (let j = 0; j < N; j++) paintLine(n, r, P, j, relief, s * N * N * 4);
    yield;
    const X = new Float64Array(all * 3), Y = new Float64Array(all * 3);
    for (let l = 0; l < CUTS.length; l++) {
      fit(net, l, RECIPES[s].size, P, broad, X);
      faceNormals(net, l, X, Y);
      yield;
    }
    let size = 0;
    for (let k = 0; k < 3; k++) {
      let a = 0, b = 0;
      for (let i = net.corner[CUTS.length - 1] * 3 + k; i < all * 3; i += 3) {
        a = Math.min(a, X[i]);
        b = Math.max(b, X[i]);
      }
      size = Math.max(size, b - a);
    }
    for (let i = 0; i < all; i++) {
      const a = (s * 2 * all + i) * 4, b = a + all * 4;
      for (let k = 0; k < 3; k++) {
        mesh[a + k] = X[i * 3 + k] / size;
        mesh[b + k] = Y[i * 3 + k];
      }
      far = Math.max(far, Math.hypot(mesh[a], mesh[a + 1], mesh[a + 2]));
    }
    low.push(Float64Array.from(X.subarray(net.corner[1] * 3, net.corner[2] * 3), (v) => v / size));
    yield;
  }
  // (the edges of the second level, whose corners are in `low`)
  const edges = [], o = net.corner[1];
  for (let i = net.first[1]; i < net.first[2]; i++) {
    const a = net.tri[i], b = net.tri[i % 3 === 2 ? i - 2 : i + 1];
    if (a < b) edges.push(a - o, b - o);
  }
  SHAPES = { net, relief, mesh, low, edges, far };
}

function makeShapes() {
  if (!WORK) WORK = cutShapes();
  while (!SHAPES) WORK.next();
  return SHAPES;
}
// They are cut while the app has nothing else to do, before any world asks for
// them: the first torrent of a ride does not have to wait.
if (typeof requestIdleCallback === 'function') {
  const go = (idle) => {
    if (!WORK) WORK = cutShapes();
    while (!SHAPES && idle.timeRemaining() > 3) WORK.next();
    if (!SHAPES) requestIdleCallback(go);
  };
  requestIdleCallback(go);
}

// ---- the picture of the relief, line by line
// (in small functions, here as elsewhere: they are only used at start, and
// must be fast at once)
function cutLine(R, D, j, r, P) {
  cut(R, D, j * MAP, MAP, r, true);
  for (let i = 0, k = j * MAP, o = ((j + WIDE) * ROW + WIDE) * 3; i < MAP; i++, k++, o += 3) {
    const l = r[k];
    P[o] = D[k * 3] * l;
    P[o + 1] = D[k * 3 + 1] * l;
    P[o + 2] = D[k * 3 + 2] * l;
  }
}
// (from the samples `far` away on the four sides)
function normalLine(P, j, far, n) {
  const U = far * 3, V = far * ROW * 3;
  for (let o = ((j + WIDE) * ROW + WIDE) * 3, e = o + MAP * 3; o < e; o += 3) {
    const ux = P[o + U] - P[o - U], uy = P[o + U + 1] - P[o - U + 1], uz = P[o + U + 2] - P[o - U + 2], vx = P[o + V] - P[o - V], vy = P[o + V + 1] - P[o - V + 1], vz = P[o + V + 2] - P[o - V + 2];
    const x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux, l = 1 / Math.sqrt(x * x + y * y + z * z + 1e-30);
    n[o] = x * l;
    n[o + 1] = y * l;
    n[o + 2] = z * l;
  }
}
// What is around each sample, over the plane that touches the stone there (in
// parts of its size): higher, it lies in a hollow; lower, on an edge. (Not the
// distances to the centre: the middle of any flat side is nearer than its rim,
// and would pass for a hollow.)
function paintLine(n, r, P, j, out, at) {
  const U = 6, V = 6 * ROW, S = 12, T = 12 * ROW, C = 18, G = 18 * ROW; // (2, 4 and 6 samples away)
  for (let i = 0, k = j * MAP, o = ((j + WIDE) * ROW + WIDE) * 3; i < MAP; i++, k++, o += 3) {
    const x = n[o], y = n[o + 1], z = n[o + 2], d = x * P[o] + y * P[o + 1] + z * P[o + 2], q = at + k * 4;
    const near = over(P, o + U, x, y, z) + over(P, o - U, x, y, z) + over(P, o + V, x, y, z) + over(P, o - V, x, y, z);
    const wide = over(P, o + C, x, y, z) + over(P, o - C, x, y, z) + over(P, o + G, x, y, z) + over(P, o - G, x, y, z) + over(P, o + S + T, x, y, z) + over(P, o + S - T, x, y, z) + over(P, o - S + T, x, y, z) + over(P, o - S - T, x, y, z);
    // (0 for a ball: 0.0028 and 0.024 is how far it curves away)
    const v = -(((near / 4 - d) / r[k] + 0.0028) * 26 + ((wide / 8 - d) / r[k] + 0.024) * 11);
    out[q] = x * 127 + 128;
    out[q + 1] = y * 127 + 128;
    out[q + 2] = z * 127 + 128;
    out[q + 3] = 128 + (127 * v) / Math.sqrt(1 + v * v);
  }
}
const over = (P, o, x, y, z) => x * P[o] + y * P[o + 1] + z * P[o + 2];

// ---- the meshes
// Where in P the sample in the direction (x, y, z) from the centre is.
function sampleAt(x, y, z) {
  const l = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z)), h = (MAP - 1) / 2;
  let u = x * l, v = z * l;
  if (y < 0) {
    const t = (1 - Math.abs(v)) * (u < 0 ? -1 : 1);
    v = (1 - Math.abs(u)) * (v < 0 ? -1 : 1);
    u = t;
  }
  return ((Math.round((v + 1) * h) + WIDE) * ROW + Math.round((u + 1) * h) + WIDE) * 3;
}
// The corners of one level (into X), as near the stone as they can be: from
// the points of its surface P and its broad normals n.
function fit({ at, tri, corner, first }, l, size, P, n, X) {
  const from = corner[l], to = corner[l + 1], A = new Float64Array((to - from) * 6), B = new Float64Array((to - from) * 3);
  for (let i = from; i < to; i++) {
    const k = sampleAt(at[i * 3] * size[0], at[i * 3 + 1] * size[1], at[i * 3 + 2] * size[2]);
    for (let c = 0; c < 3; c++) X[i * 3 + c] = P[k + c];
  }
  for (const hold of HOLD[l]) {
    A.fill(0);
    B.fill(0);
    pull(tri, first[l], first[l + 1], from, P, n, X, hold, A, B);
    solve(from, to, A, B, X);
  }
}
// Each corner is pulled to the planes that touch the stone all over its
// triangles: they meet on the ridges and on the corners, which stay sharp
// (least squares; hold: how much it stays amid its neighbours).
const SPOTS = [1 / 3, 1 / 3, 1 / 3, 0.8, 0.1, 0.1, 0.1, 0.8, 0.1, 0.1, 0.1, 0.8, 0.45, 0.45, 0.1, 0.1, 0.45, 0.45, 0.45, 0.1, 0.45];
function pull(tri, f0, f1, from, P, n, X, hold, A, B) {
  for (let f = f0; f < f1; f += 3) {
    const a = tri[f] * 3, b = tri[f + 1] * 3, c = tri[f + 2] * 3;
    for (let q = 0; q < SPOTS.length; q += 3) {
      const u = SPOTS[q], v = SPOTS[q + 1], w = SPOTS[q + 2];
      const x = u * X[a] + v * X[b] + w * X[c], y = u * X[a + 1] + v * X[b + 1] + w * X[c + 1], z = u * X[a + 2] + v * X[b + 2] + w * X[c + 2];
      const k = sampleAt(x, y, z), nx = n[k], ny = n[k + 1], nz = n[k + 2], gap = nx * (P[k] - x) + ny * (P[k + 1] - y) + nz * (P[k + 2] - z);
      drag(X, a, from, u, nx, ny, nz, gap, A, B);
      drag(X, b, from, v, nx, ny, nz, gap, A, B);
      drag(X, c, from, w, nx, ny, nz, gap, A, B);
    }
    keep(X, a, b, from, hold, A, B);
    keep(X, b, c, from, hold, A, B);
    keep(X, c, a, from, hold, A, B);
  }
}
function drag(X, o, from, w, x, y, z, gap, A, B) {
  const i = (o / 3 - from) * 3, k = i * 2, q = w * (x * X[o] + y * X[o + 1] + z * X[o + 2] + gap);
  A[k] += w * x * x;
  A[k + 1] += w * x * y;
  A[k + 2] += w * x * z;
  A[k + 3] += w * y * y;
  A[k + 4] += w * y * z;
  A[k + 5] += w * z * z;
  B[i] += x * q;
  B[i + 1] += y * q;
  B[i + 2] += z * q;
}
function keep(X, o, to, from, hold, A, B) {
  const i = (o / 3 - from) * 3, k = i * 2;
  A[k] += hold;
  A[k + 3] += hold;
  A[k + 5] += hold;
  B[i] += hold * X[to];
  B[i + 1] += hold * X[to + 1];
  B[i + 2] += hold * X[to + 2];
}
function solve(from, to, A, B, X) {
  for (let i = from, o = 0; i < to; i++, o += 3) {
    const a = A[o * 2], b = A[o * 2 + 1], c = A[o * 2 + 2], d = A[o * 2 + 3], e = A[o * 2 + 4], f = A[o * 2 + 5], x = B[o], y = B[o + 1], z = B[o + 2];
    const p = d * f - e * e, q = c * e - b * f, r = b * e - c * d, s = a * f - c * c, t = b * c - a * e, u = a * d - b * b, k = 1 / (a * p + b * q + c * r);
    X[i * 3] = (x * p + y * q + z * r) * k;
    X[i * 3 + 1] = (x * q + y * s + z * t) * k;
    X[i * 3 + 2] = (x * r + y * t + z * u) * k;
  }
}
// The normals of the corners: each one leans to the larger triangles around
// it, so that the broad sides stay flat.
function faceNormals({ tri, corner, first }, l, X, Y) {
  for (let f = first[l]; f < first[l + 1]; f += 3) {
    const a = tri[f] * 3, b = tri[f + 1] * 3, c = tri[f + 2] * 3;
    const ux = X[b] - X[a], uy = X[b + 1] - X[a + 1], uz = X[b + 2] - X[a + 2], vx = X[c] - X[a], vy = X[c + 1] - X[a + 1], vz = X[c + 2] - X[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const o of [a, b, c]) {
      Y[o] += x;
      Y[o + 1] += y;
      Y[o + 2] += z;
    }
  }
  for (let o = corner[l] * 3; o < corner[l + 1] * 3; o += 3) {
    const k = 1 / (Math.hypot(Y[o], Y[o + 1], Y[o + 2]) || 1);
    Y[o] *= k;
    Y[o + 1] *= k;
    Y[o + 2] *= k;
  }
}

// -------------------------------------------------------------- material ---
const GRAIN = 1.5; // metres covered by the photograph

// Where a corner of a mesh is, and how it shrinks far away: for the material
// and for its shadow. (position.x: the number of the corner.)
const CORNER_GLSL = `
attribute vec4 aStone; // its colour, its shape
uniform highp sampler2D uStMesh; // two lines per shape: the corners, their normals
vec3 stCorner(int line) { return texelFetch(uStMesh, ivec2(int(position.x + 0.5), int(aStone.w + 0.5) * 2 + line), 0).xyz; }
// (a stone of one or two pixels shrinks to nothing: no sparkle; and the last
// ones grow little by little when one comes near)
float stShrink(float size, float zoom, float far) { return smoothstep(0.0022, 0.0046, size * zoom / far) * (1.0 - smoothstep(215.0, 255.0, far)); }
`;
const VERT_HEAD = `
${CORNER_GLSL}
attribute vec4 aStoneK; // lichen, moss, sheets of rock, a number of its own (over 1: it is not washed by the water)
attribute vec4 aStoneQ; // how it is turned
attribute vec4 aStoneG; // the ground around it: height from its centre, slopes; where its white vein is
attribute vec4 aStoneW; // the water: height, slopes; how much of the ground is piled against its foot (m)
flat varying vec4 vStone, vStoneK, vStoneQ, vStoneS;
flat varying vec2 vStoneT;
varying vec3 vStoneP, vStoneH;
vec3 stTurn(vec3 v) { return v + 2.0 * cross(aStoneQ.xyz, cross(aStoneQ.xyz, v) + aStoneQ.w * v); }
vec3 stBack(vec3 v) { return v + 2.0 * cross(aStoneQ.xyz, cross(aStoneQ.xyz, v) - aStoneQ.w * v); }
`;
// (instanceMatrix: stretched, then slanted, then turned: its measures are
// found back from it)
const VERT_NORMAL = `
  vec3 stUpright = stBack(instanceMatrix[1].xyz);
  vStoneS = vec4(length(instanceMatrix[0].xyz), stUpright.y, length(instanceMatrix[2].xyz), aStoneG.w);
  vStoneT = stUpright.xz / stUpright.y;
  vec3 objectNormal = stCorner(1) / vStoneS.xyz;
  objectNormal.y -= dot(objectNormal.xz, vStoneT);
`;
const VERT_BODY = `
  vec3 transformed = stCorner(0);
{
  vStone = aStone;
  vStoneK = aStoneK;
  vStoneQ = aStoneQ;
  vStoneP = transformed;
  vec3 r = mat3(instanceMatrix) * transformed;
  float size = max(vStoneS.x, max(vStoneS.y, vStoneS.z));
  vec3 eye = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz - cameraPosition;
  transformed *= stShrink(size, projectionMatrix[1][1], length(eye));
  // (the cut at its foot: only as deep as the eye looks down on the ground, or
  // one would see through)
  float down = dot(normalize(eye + r), vec3(aStoneG.y, -1.0, aStoneG.z));
  vStoneH = vec3(r.y - aStoneG.x - dot(r.xz, aStoneG.yz), r.y - aStoneW.x - dot(r.xz, aStoneW.yz), min(aStoneW.w, 0.2 * size * (down - 0.05)));
}
`;
// A light only counts a shadow once the thing that casts it is some way off
// (its bias: 20 cm for the near sun of world.js, 1 m for the far one): a small
// stone had none, a big one stood off its own. So the stones are drawn nearer
// to the sun by a part of that distance in the shadow maps, and take as much
// off when they read them.
const PULL = 0.85;
const VERT_SHADOW = `
#include <shadowmap_vertex>
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  #ifdef USE_REVERSED_DEPTH_BUFFER
  for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i++) vDirectionalShadowCoord[i].z -= ${PULL.toFixed(2)} * directionalLightShadows[i].shadowBias * vDirectionalShadowCoord[i].w;
  #else
  for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i++) vDirectionalShadowCoord[i].z += ${PULL.toFixed(2)} * directionalLightShadows[i].shadowBias * vDirectionalShadowCoord[i].w;
  #endif
#endif
`;
const FRAG_HEAD = `
flat varying vec4 vStone, vStoneK, vStoneQ, vStoneS;
flat varying vec2 vStoneT; // (how it is slanted)
varying vec3 vStoneP, vStoneH; // (place in its own space; heights over the ground, over the water, and what lies against its foot)
uniform sampler2D uStCol, uStNrm;
uniform sampler2DArray uStShape;
uniform mat3 normalMatrix;
uniform float uStRain;
vec3 stN = vec3(0.0), stFilm = vec3(0.0);
float stWet = 0.0, stShade = 1.0;
${NOISE_GLSL}
// the two coordinates of p across the axis a, and back
vec2 stDown(vec3 p, int a) { return a == 0 ? p.yz : a == 1 ? p.zx : p.xy; }
vec3 stUp(vec2 t, int a) { return a == 0 ? vec3(0.0, t) : a == 1 ? vec3(t.y, 0.0, t.x) : vec3(t, 0.0); }
vec3 stTurn(vec3 v) { return v + 2.0 * cross(vStoneQ.xyz, cross(vStoneQ.xyz, v) + vStoneQ.w * v); }
vec3 stBack(vec3 v) { return v + 2.0 * cross(vStoneQ.xyz, cross(vStoneQ.xyz, v) - vStoneQ.w * v); }
`;
const FRAG_BODY = `
{
  // (in the stone's own space, in metres: the same grain on all of them)
  vec3 p = vStoneP * vStoneS.xyz;
  p.xz += vStoneT * p.y;
  vec3 px = dFdx(p), py = dFdy(p);
  float own = fract(vStoneK.w), aged = step(1.0, vStoneK.w), size = max(vStoneS.x, max(vStoneS.y, vStoneS.z)), pixel = max(length(px), length(py));
  // ---- its true relief, by direction from its centre
  vec3 d = vStoneP / (abs(vStoneP.x) + abs(vStoneP.y) + abs(vStoneP.z));
  vec2 o = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
  vec3 ux = dFdx(vStoneP), uy = dFdy(vStoneP);
  float lod = 0.5 * log2(max(max(dot(ux, ux), dot(uy, uy)) / dot(vStoneP, vStoneP), 1e-12)) + ${Math.log2((MAP - 1) / Math.sqrt(4 * Math.PI)).toFixed(3)};
  vec4 s = textureLod(uStShape, vec3((o * 0.5 + 0.5) * ${((MAP - 1) / MAP).toFixed(7)} + ${(0.5 / MAP).toFixed(7)}, vStone.w), clamp(lod, 0.0, 4.0)); // (coarser, the normals would cancel out)
  vec3 n = (s.xyz - 0.50196) / vStoneS.xyz;
  n.y -= dot(n.xz, vStoneT);
  n = normalize(n);
  float hollow = s.a * 2.0 - 1.0; // (-: a hollow, +: an edge)
  // ---- the photograph, laid on the two sides that the surface faces most
  // (the true one and that of the mesh: it is stretched on neither)
  vec3 w = normalize(abs(n) + abs(stBack((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz)));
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
  // (less contrast on the small ones of a bed: they are worn and washed)
  vec3 col = vStone.rgb * mix(1.0, min(grain, 2.2), mix(0.35, 0.6, max(aged, smoothstep(0.3, 0.9, size))) + 0.35 * uStRain) * (0.75 + 0.5 * big);
  // light and dark bands of a rock in sheets
  col *= 1.0 + 0.45 * vStoneK.z * (vnoise(vec2((p.y + 0.14 * (big - 0.5)) * 34.0, own * 40.0)) - 0.5) * (1.0 - smoothstep(0.008, 0.03, pixel));
  // a vein of quartz or calcite
  float vein = abs(p.x * 0.62 + p.y * 0.4 + p.z * 0.68 + 0.06 * (big - 0.5) - vStoneS.w), wide = 0.012 * big * smoothstep(0.25, 0.7, vnoise(p.zy * 9.0 + own * 71.0)); // (it swells and dies out)
  col = mix(col, vec3(0.42, 0.4, 0.36) * (0.6 + 0.4 * grain), 0.8 * (1.0 - smoothstep(wide, wide + pixel + 0.002, vein)) * wide / (wide + pixel));
  col *= 1.0 + (hollow > 0.0 ? 0.12 : 0.3) * hollow;
  // ---- the foot: gravel lies against it (seen from near, it is cut unevenly:
  // the ground goes on inside), it is dirty and gets less light
  float foot = vStoneH.x, dry = smoothstep(0.1, 0.5, vStoneH.y), tuft = vnoise(p.xz * 12.0 + own * 31.0), nigh = 1.0 - smoothstep(0.01, 0.025, pixel);
  float pile = vStoneH.z * nigh * smoothstep(0.1, 0.4, dot(normalize(vNormal), normalize(vViewPosition))); // (not on its outline)
  pile = max(pile, 0.0) * max(0.35 * tuft + 0.9 * big - 0.45 + 0.4 * (grain - 1.0), 0.0);
  if (pile > 0.0 && foot > -0.04 && foot < pile) discard;
  foot -= pile;
  float dirt = 1.0 - smoothstep(0.0, 0.03 + 0.1 * size, foot + 0.12 * size * (big - 0.5) - 0.03 * (grain - 1.0));
  col = mix(col, mix(vec3(0.13, 0.115, 0.09), vec3(0.075, 0.057, 0.037), aged) * (0.5 + 0.5 * grain), 0.7 * dirt * dry);
  // (the crack between it and the ground; thinner than a pixel, it is spread out)
  float gap = 0.01 + 0.015 * size, blur = gap + 0.5 * pixel;
  col *= 1.0 - 0.5 * gap / blur * exp(-max(foot, 0.0) / blur);
  stShade = mix(0.4, 1.0, smoothstep(-0.03, 0.03 + 0.16 * size, foot)) * (1.0 + 0.5 * min(hollow, 0.0));
  // ---- lichen and moss, out of reach of the water
  col = mix(col, ph * 1.1, li * vStoneK.x * dry * smoothstep(0.35, 0.6, big));
  float up = stTurn(stN).y;
  float moss = up + 0.9 * (big - 0.5) + 0.5 * (tuft - 0.5) - 0.2 * hollow + 0.35 * (grain - 1.0) - mix(1.25, 0.62, vStoneK.y);
  col *= 1.0 - 0.25 * smoothstep(-0.12, 0.0, moss) * dry * step(0.001, vStoneK.y); // (dark and damp around it)
  moss = smoothstep(-0.03, 0.2, moss) * dry * step(0.001, vStoneK.y);
  col = mix(col, mix(vec3(0.034, 0.043, 0.012), vec3(0.092, 0.098, 0.026), tuft * 0.6 + 0.4 * big) * (0.4 + 0.7 * grain), 0.92 * moss);
  // (cushions, seen from near)
  if (moss > 0.01 && pixel < 0.012) stN = normalize(stN + 0.9 * moss * (1.0 - smoothstep(0.004, 0.012, pixel)) * (vec3(vnoise(p.yz * 45.0), vnoise(p.zx * 45.0 + 9.0), vnoise(p.xy * 45.0 + 5.0)) - 0.5));
  // ---- wet under the water line and 10 cm over it
  stWet = 1.0 - smoothstep(-0.02, 0.03, vStoneH.y - 0.1 - 0.06 * (big - 0.5) - 0.02 * (grain - 1.0));
  col = min(col, vec3(0.6));
  // (wet by the rain: dark as well, by patches; the film of water is that of the last pass, see wetland.js)
  diffuseColor.rgb = mix(col, 0.64 * pow(col, vec3(1.25)), max(stWet, uStRain * mix(0.45, 1.0, smoothstep(0.35, 0.65, 0.6 * big + 0.4 * tuft))));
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
// sun, not over the green ground that the sky light stands for. (It goes out with
// the day: 1 until the end of dusk, whatever the weather. See dim in torrentmats.js.)
const FRAG_BOUNCE = `
#if NUM_HEMI_LIGHTS > 0
  {
    vec3 below = vec3(0.075, 0.073, 0.066);
    #if NUM_DIR_LIGHTS > 0
    below += directionalLights[0].color * 0.1 * vCloudS;
    #endif
    below *= 1.0 - 0.75 * uStRain; // (what lies around is wet and dark too)
    irradiance += (below - hemisphereLights[0].groundColor) * (0.5 - 0.5 * dot(geometryNormal, hemisphereLights[0].direction)) * (1.0 - (1.0 - smoothstep(0.03, 0.08, dyLow.g)) * (1.0 - dyAllK.rgb));
  }
#endif
#include <lights_fragment_maps>
`;
const FRAG_SKY = `
#include <aomap_fragment>
  reflectedLight.indirectDiffuse *= stShade * mix(vec3(1.0), vec3(1.06, 1.0, 0.9), uStRain); // (the light of a grey sky, as on the rocks of cliffs.js)
  if (stWet > 0.0) {
    // the sun and the sky in the film of water (none under the water: there,
    // no air touches the stone)
    vec3 v = normalize(vViewPosition), r = (vec4(reflect(-v, stFilm), 0.0) * viewMatrix).xyz;
    float f = 0.02 + 0.98 * pow(1.0 - saturate(dot(v, stFilm)), 5.0);
    vec3 sky = mix(vec3(0.05, 0.055, 0.045), mix(vec3(0.62, 0.84, 1.1), vec3(0.14, 0.24, 0.48), smoothstep(0.0, 0.7, r.y)), smoothstep(-0.15, 0.15, r.y)) * (1.0 - (1.0 - smoothstep(0.03, 0.08, dyLow.g)) * (1.0 - dyAllK.rgb));
    totalEmissiveRadiance += (reflectedLight.directSpecular + sky * f * stWet) * stShade * smoothstep(-0.03, 0.01, vStoneH.y);
  }
`;
const change = (glsl, parts) => {
  for (const [from, to] of parts) glsl = glsl.replace(from, () => to);
  return glsl;
};

let MATERIAL = null, MATERIAL_KEY = '', DEPTH = null, SHADE = null;
lastingMaterials(() => [MATERIAL, DEPTH, SHADE]);
// (the rain on them, 0 to 1: see downpour.js)
export const STONE_RAIN = { value: 0 };
const uniforms = { uStRain: STONE_RAIN, uStCol: { value: null }, uStNrm: { value: null }, uStShape: { value: null }, uStMesh: { value: null }, uStEye: { value: new THREE.Vector4() }, uStPull: { value: 0 } };

function shapeTextures() {
  if (uniforms.uStMesh.value) return;
  const { relief, mesh, net } = makeShapes(), all = net.corner[CUTS.length];
  const t = (uniforms.uStShape.value = new THREE.DataArrayTexture(relief, MAP, MAP, RECIPES.length));
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  const m = (uniforms.uStMesh.value = new THREE.DataTexture(mesh, all, RECIPES.length * 2, THREE.RGBAFormat, THREE.FloatType));
  m.needsUpdate = true;
}

// The material of all the boulders. (The first call ends the cutting of the
// shapes: better done while the world loads.)
export function boulderMaterial() {
  const lv = photoLevel(), key = lv.relief ? 'n' : '';
  if (MATERIAL && MATERIAL_KEY === key) return MATERIAL;
  if (MATERIAL) MATERIAL.dispose();
  shapeTextures();
  uniforms.uStCol.value = photoTex('mossy_rock');
  uniforms.uStNrm.value = photoTex('mossy_rock', 'nrm');
  const m = new THREE.MeshLambertMaterial();
  m.name = 'boulders';
  if (lv.relief) m.defines = { STONE_BUMP: '' };
  // (drawn after the shade on the ground around them, before the water: see
  // boulderMesh)
  m.transparent = true;
  m.blending = THREE.NoBlending;
  m.shadowSide = THREE.FrontSide; // (their back is in the ground: with it, light would pass under them)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = VERT_HEAD + change(sh.vertexShader, [
      ['#include <beginnormal_vertex>', VERT_NORMAL],
      ['#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * stTurn(objectNormal);'],
      ['#include <begin_vertex>', VERT_BODY],
      ['#include <shadowmap_vertex>', VERT_SHADOW],
    ]);
    sh.fragmentShader = FRAG_HEAD + change(sh.fragmentShader, [
      ['#include <lights_lambert_pars_fragment>', FRAG_LIGHT],
      ['#include <color_fragment>', FRAG_BODY],
      ['#include <normal_fragment_begin>', FRAG_NORMAL],
      ['#include <normal_fragment_maps>', ''],
      ['#include <lights_fragment_maps>', FRAG_BOUNCE],
      ['#include <aomap_fragment>', FRAG_SKY],
      // (in the rain it says it is a rock, as those of cliffs.js do: nothing said, it shone as a wet roof)
      ['#include <opaque_fragment>', `#include <opaque_fragment>\nif (abs(fract(uFine.w) - 0.05) < 0.04) gl_FragColor.a = fineTell(${1 + layerOf('CLIFF')}, ${SKY_LOST}, 0.495);`],
    ]);
  };
  m.customProgramCacheKey = () => 'boulder3' + key;
  MATERIAL_KEY = key;
  MATERIAL = withCloudShadow(m, 'st');
  return MATERIAL;
}

// Their shadow.
function depthMaterial() {
  if (DEPTH) return DEPTH;
  DEPTH = new THREE.MeshDepthMaterial();
  DEPTH.name = 'boulder shadows';
  DEPTH.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = CORNER_GLSL + 'uniform vec4 uStEye;\nuniform float uStPull;\n' + change(sh.vertexShader, [
      ['#include <begin_vertex>', `vec3 transformed = stCorner(0) * stShrink(length(instanceMatrix[0].xyz), uStEye.w, length((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz - uStEye.xyz));`],
      ['#include <project_vertex>', '#include <project_vertex>\nmvPosition.z += uStPull;\ngl_Position = projectionMatrix * mvPosition;'],
    ]);
  };
  DEPTH.customProgramCacheKey = () => 'boulder2depth';
  return DEPTH;
}

// The shade on the ground around the stones: they hide a part of the sky. It
// darkens what is drawn there, but not the light of the sun (its shadows are
// drawn as those of everything).
const SHADE_FAR = 90; // (m)
function shadeMaterial() {
  if (SHADE) return SHADE;
  const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor });
  m.name = 'boulder shade';
  m.onBeforeCompile = (sh) => {
    // (normal: how far from the foot, how high the stone is, how far the shade goes)
    sh.vertexShader = 'varying vec4 vShade;\n' + change(sh.vertexShader, [
      ['#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);'],
      ['#include <begin_vertex>', `#include <begin_vertex>
  vShade = vec4(normal, 1.0 - smoothstep(${(SHADE_FAR * 0.6).toFixed(1)}, ${SHADE_FAR.toFixed(1)}, length((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition)));`],
      // (it is laid over the ground, the stones are drawn after it)
      ['#include <logdepthbuf_vertex>', `#include <logdepthbuf_vertex>
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  vFragDepth = max(1.0, vFragDepth - 0.12 - 0.02 * gl_Position.w);
  #elif defined(USE_REVERSED_DEPTH_BUFFER)
  gl_Position.z *= 1.014;
  #else
  gl_Position.z -= 0.002 * gl_Position.w;
  #endif`],
    ]);
    sh.fragmentShader = 'varying vec4 vShade;\n' + change(sh.fragmentShader, [
      ['#include <opaque_fragment>', `
  {
    // the part of the sky hidden by a wall of that height; the crack at its
    // foot, where nothing comes in
    // (x < 0: under the stone; one sees it through the cut of its foot)
    float x = max(vShade.x, 0.0), h = vShade.y, u = min(x / vShade.z, 1.0);
    float gap = 0.02 + 0.07 * h, blur = gap + 0.5 * fwidth(vShade.x);
    float hidden = (0.5 - 0.5 * x / sqrt(x * x + h * h)) * (1.0 - u * u), crack = min(0.8 * gap / blur * exp(-vShade.x / blur), 0.96);
    float sky = dot(reflectedLight.indirectDiffuse, vec3(0.33)), sun = dot(reflectedLight.directDiffuse, vec3(0.33));
    float left = 1.0 - (hidden * sky / max(sky + sun, 1e-4) + crack * (1.0 - hidden)) * vShade.w;
    // (on colours already made for the screen)
    gl_FragColor = vec4(vec3(pow(max(left, 0.0), 0.55)), 1.0);
  }`],
      ['#include <tonemapping_fragment>', ''],
      ['#include <colorspace_fragment>', ''],
      ['#include <fog_fragment>', ''],
      ['#include <premultiplied_alpha_fragment>', ''],
      ['#include <dithering_fragment>', ''],
    ]);
  };
  m.customProgramCacheKey = () => 'boulder2shade';
  SHADE = withCloudShadow(m, 'st');
  return SHADE;
}

// ---------------------------------------------------------------- stones ---
// Rocks of the Alps: their colour (linear), how common they are, and how
// much they are made of sheets.
const ROCKS = [
  { c: [0.235, 0.228, 0.214], w: 4, sheets: 0 }, // granite
  { c: [0.165, 0.165, 0.162], w: 3, sheets: 1 }, // gneiss
  { c: [0.29, 0.279, 0.25], w: 2.5, sheets: 0 }, // limestone
  { c: [0.112, 0.116, 0.121], w: 1.2, sheets: 0.6 }, // schist
  { c: [0.186, 0.156, 0.122], w: 0.7, sheets: 0.3 }, // rusty
  { c: [0.148, 0.158, 0.14], w: 0.7, sheets: 0.3 }, // greenish
];
const ROCKS_W = ROCKS.reduce((s, r) => s + r.w, 0);
const BIG = 0.6; // from that size on, the finer meshes (m)

// The numbers of a stone come from its own seed.
function seeded(b) {
  const v = b.seed == null ? b.x * 12.9 + b.z * 78.2 : b.seed, i = Math.floor(v);
  return mulberry32((Math.imul(i | 0, 0x9e3779b1) ^ Math.floor((v - i) * 4294967295)) >>> 0);
}

// The shapes to choose from, for stones more or less worn: 0 sharp, 1 round.
const shapesOf = (worn) => RECIPES.flatMap((r, k) => Array(Math.round(12 * (r.often ?? 1) * Math.exp(-(((r.worn - 0.2 - 0.65 * worn) / 0.28) ** 2)))).fill(k));

// The ground as its tiles draw it: known at points `cell` metres apart, 0.625
// along the streams (flat triangles, see torrents.js), 5 elsewhere (see
// hummocks.js). Between them the true height is up to half a metre off: a
// stone would hang in the air.
function asDrawn(ground, list, cell) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const b of list) {
    x0 = Math.min(x0, b.x);
    x1 = Math.max(x1, b.x);
    z0 = Math.min(z0, b.z);
    z1 = Math.max(z1, b.z);
  }
  const E = Math.ceil(5 / cell), i0 = Math.floor(x0 / cell) - E, j0 = Math.floor(z0 / cell) - E, W = Math.ceil(x1 / cell) + E + 1 - i0, H = Math.ceil(z1 / cell) + E + 1 - j0;
  if (!(W * H < 4e6)) return ground;
  const seen = new Uint8Array(W * H), h = new Float64Array(W * H);
  const at = (i, j) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return ground((i + i0) * cell, (j + j0) * cell);
    const o = j * W + i;
    if (!seen[o]) {
      seen[o] = 1;
      h[o] = ground((i + i0) * cell, (j + j0) * cell) ?? NaN;
    }
    return h[o];
  };
  return (x, z) => {
    const a = x / cell - i0, b = z / cell - j0, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, h10 = at(i + 1, j), h01 = at(i, j + 1);
    if (cell < 1 && u + v <= 1) {
      const h00 = at(i, j);
      return h00 + u * (h10 - h00) + v * (h01 - h00);
    }
    const h11 = at(i + 1, j + 1);
    if (cell < 1) return h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11);
    return (at(i, j) * (1 - u) + h10 * u) * (1 - v) + (h01 * (1 - u) + h11 * u) * v;
  };
}

// The plane that goes through a surface around (x, z), r metres away: height
// at the centre and slopes; null where there is nothing.
const there = (v) => v != null && v === v;
function planeOf(f, x, z, r) {
  const c = f(x, z), at = r > 0 ? [f(x - r, z), f(x + r, z), f(x, z - r), f(x, z + r)] : [], some = at.filter(there);
  if (!there(c) && !some.length) return null;
  const slope = (a, b) => (there(a) && there(b) ? (b - a) / (2 * r) : 0);
  return [there(c) ? c : some.reduce((a, b) => a + b, 0) / some.length, slope(at[0], at[1]), slope(at[2], at[3])];
}

// ---- one stone at a time: its corners once it is turned (those of a light
// mesh), from its centre; how far out they are, and in which of eight
// directions
let CX = null, CY = null, CZ = null, FAR = null, WAY = null;
function turnCorners(low, e) {
  const n = low.length / 3;
  if (!CX) [CX, CY, CZ, FAR, WAY] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Uint8Array(n)];
  for (let i = 0; i < n; i++) {
    const a = low[i * 3], b = low[i * 3 + 1], c = low[i * 3 + 2], x = e[0] * a + e[4] * b + e[8] * c, z = e[2] * a + e[6] * b + e[10] * c;
    CX[i] = x;
    CY[i] = e[1] * a + e[5] * b + e[9] * c;
    CZ[i] = z;
    FAR[i] = x * x + z * z;
    WAY[i] = (x < 0 ? 4 : 0) + (z < 0 ? 2 : 0) + (x * x < z * z ? 1 : 0);
  }
}
// How far its rim hangs over the ground at worst, its centre being at (x, y,
// z): the lowest of its outer corners in each direction. (A step or a bank is
// no plane.)
const OUT = new Float64Array(8), RIM = new Uint8Array(8);
function hangs(soil, x, y, z) {
  OUT.fill(0);
  RIM.fill(0);
  for (let i = 0; i < FAR.length; i++) if (FAR[i] > OUT[WAY[i]]) OUT[WAY[i]] = FAR[RIM[WAY[i]] = i];
  for (let i = 0; i < FAR.length; i++) if (FAR[i] > 0.5 * OUT[WAY[i]] && CY[i] < CY[RIM[WAY[i]]]) RIM[WAY[i]] = i;
  let most = 0;
  for (const i of RIM) most = Math.max(most, y + CY[i] - soil(x + CX[i], z + CZ[i]) || 0);
  return most;
}
// (how far, at worst, the ground around it falls under the plane G)
function falls(soil, G, x, z) {
  let most = 0;
  for (const i of RIM) most = Math.max(most, G[0] + G[1] * CX[i] + G[2] * CZ[i] - soil(x + CX[i], z + CZ[i]) || 0);
  return most;
}
// Where a stone may lie, from the place it was given (parts of the way it may
// go): on a wall or on the edge of a step, it has rolled to a better place.
const PLACES = [[0, 0]];
for (const r of [0.5, 1]) for (let k = 0; k < 6; k++) PLACES.push([r * Math.cos(k * 1.0472 + r), r * Math.sin(k * 1.0472 + r)]);

// ---- the shade around a stone, on the ground: rings around the line where
// it comes out of it
const SPOKES = 12, RINGS = 3, COS = [], SIN = [], REACH = new Float64Array(SPOKES), ROUND = new Float64Array(SPOKES);
for (let k = 0; k < SPOKES; k++) {
  COS.push(Math.cos((k * 2 * Math.PI) / SPOKES));
  SIN.push(Math.sin((k * 2 * Math.PI) / SPOKES));
}
// (its triangles: a fan, then the rings)
const SHADE_AT = 1 + RINGS * SPOKES, SHADE_TRI = [];
for (let k = 0; k < SPOKES; k++) {
  const a = 1 + k, b = 1 + ((k + 1) % SPOKES);
  SHADE_TRI.push(0, b, a);
  for (let r = 0; r < (RINGS - 1) * SPOKES; r += SPOKES) SHADE_TRI.push(a + r, b + r, a + r + SPOKES, b + r, b + r + SPOKES, a + r + SPOKES);
}
let HIGH = null, CUTX = null, CUTZ = null;
// (into out: { n: stones so far, at: places, how: see shadeMaterial })
function shadeAround(out, edges, soil, G, x, y, z, tall, mid) {
  if (!HIGH) [HIGH, CUTX, CUTZ] = [new Float64Array(CX.length), new Float64Array(edges.length / 2), new Float64Array(edges.length / 2)];
  // where its edges go through the ground
  for (let i = 0; i < HIGH.length; i++) HIGH[i] = y + CY[i] - G[0] - G[1] * CX[i] - G[2] * CZ[i];
  let n = 0, cx = 0, cz = 0;
  for (let e = 0; e < edges.length; e += 2) {
    const i = edges[e], j = edges[e + 1], a = HIGH[i], b = HIGH[j];
    if (a < 0 === b < 0) continue;
    const t = a / (a - b);
    cx += CUTX[n] = CX[i] + t * (CX[j] - CX[i]);
    cz += CUTZ[n++] = CZ[i] + t * (CZ[j] - CZ[i]);
  }
  if (n < 3) return;
  cx /= n;
  cz /= n;
  REACH.fill(0);
  for (let i = 0; i < n; i++) {
    const a = CUTX[i] - cx, b = CUTZ[i] - cz;
    for (let k = 0; k < SPOKES; k++) REACH[k] = Math.max(REACH[k], a * COS[k] + b * SIN[k]);
  }
  // (the outline that touches those lines: 0.866 and 0.5, how they are turned)
  let least = Infinity;
  for (let k = 0; k < SPOKES; k++) {
    least = Math.min(least, REACH[k]);
    ROUND[k] = Math.min(REACH[k], Math.min(REACH[(k + 1) % SPOKES], REACH[(k + SPOKES - 1) % SPOKES]) / 0.866, Math.min(REACH[(k + 2) % SPOKES], REACH[(k + SPOKES - 2) % SPOKES]) / 0.5);
  }
  const wide = 0.1 + 0.6 * tall, { at, how } = out;
  for (let i = 0, o = out.n++ * SHADE_AT * 3; i < SHADE_AT; i++, o += 3) {
    // (the middle, then the rings)
    const k = (i + SPOKES - 1) % SPOKES, ring = Math.ceil(i / SPOKES), far = ring === 0 ? -least : ring === 1 ? 0 : ring === 2 ? 0.3 * wide : wide, r = ring ? ROUND[k] + far : 0;
    const a = cx + COS[k] * r, b = cz + SIN[k] * r, h = soil(x + a, z + b);
    at[o] = x + a - mid.x;
    at[o + 1] = (there(h) ? h : G[0] + G[1] * a + G[2] * b) + 0.015 - mid.y;
    at[o + 2] = z + b - mid.z;
    how[o] = far;
    how[o + 1] = tall;
    how[o + 2] = wide;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
// (what the material reads for each stone, by fours: see VERT_HEAD)
const PARTS = ['aStone', 'aStoneK', 'aStoneQ', 'aStoneG', 'aStoneW'], EACH = PARTS.length * 4;

// The boulders of `list` ({ x, y, z, s, seed }, in the world): a group to add
// to the scene itself.
// - wet(x, z): height of the water there, or null.
// - ground(x, z): height of the ground, for slopes, steps, and what lies at
//   their feet. With it a stone may move by 0.7 m to lie well, and those that
//   would stand on a wall are left out.
// - cell: how far apart are the points between which that ground is drawn
//   (m); lift(x, z): what is added to it, the hummocks beside the road.
// - one: a single mesh for all of them; most: how fine they may be drawn
//   (0 to 3); shade: those smaller than that have none around them.
// - worn: 0 for the sharp blocks of a scree, 1 for the round stones of a
//   river (0.35, or 0.55 in the water).
export const boulderMesh = (list, opts) => atOnce(boulderJob(list, opts));
// (the same as a job, see slices.js)
export function* boulderJob(list, { shadows = false, wet = null, ground = null, lift = null, cell = wet ? 0.625 : 5, worn = null, one = false, most = 3, shade: least = 0 } = {}) {
  const shapes = makeShapes(), group = new THREE.Group();
  group.name = 'boulders';
  if (!list.length) return group;
  // (measured from the middle of the lot: precise far from the origin)
  const mid = group.position;
  for (const b of list) mid.set(mid.x + b.x / list.length, mid.y + b.y / list.length, mid.z + b.z / list.length);
  mid.round();
  const M = new THREE.Matrix4(), K = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q0 = new THREE.Quaternion(), T = new THREE.Quaternion(), A = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const flat = ground && asDrawn(ground, list, cell), drawn = flat && lift ? (x, z) => flat(x, z) + lift(x, z) : flat;
  const bigs = one ? 0 : list.reduce((n, b) => n + (b.s >= BIG ? 1 : 0), 0), lots = [list.length - bigs, bigs].map((n) => ({ n: 0, at: new Float32Array(n * 16), data: new Float32Array(n * EACH) })), shade = drawn && { n: 0, at: new Float32Array(list.length * SHADE_AT * 3), how: new Float32Array(list.length * SHADE_AT * 3) };
  // (the small ones have rolled more)
  const land = !wet, age = worn ?? (land ? 0.35 : 0.55), pick = [shapesOf(Math.min(1, age + 0.2)), shapesOf(age)];
  let count = 0;
  for (const b of list) {
    if (++count % 6 === 0) yield;
    const rnd = seeded(b), s = b.s, big = s >= BIG;
    const choice = pick[big ? 1 : 0], u = rnd(), k = b.shape ?? choice[Math.floor(u * choice.length)], recipe = RECIPES[k], thick = recipe.size[1];
    let w = rnd() * ROCKS_W, rock = 0;
    while (rock < ROCKS.length - 1 && (w -= ROCKS[rock].w) > 0) rock++;
    if (b.rock >= 0) rock = b.rock; // (that of the cliff it has fallen from)
    // washed at each flood, or old: darker, with lichen and moss
    const water = wet && planeOf(wet, b.x, b.z, big ? s * 0.45 : 0), aged = rnd() < 0.5 ? !water : land;
    const R = b.c ? { ...ROCKS[rock], c: b.c } : ROCKS[rock], tone = (0.78 + 0.44 * rnd()) * (b.dim ?? 1) * (land ? (worn === 0 ? 1.05 : 0.68) : aged ? 0.85 : 1), warm = (rnd() - 0.5) * 0.1;
    // how it is turned: on a broad side, either way up (asMade: how many lie as
    // they were made), leaning a little, a thick one often much more
    const lean = (thick > 0.3 && rnd() < 0.45 ? 2.4 : 0.9) * thick;
    Q0.setFromAxisAngle(UP, rnd() * Math.PI * 2);
    Q0.multiply(T.setFromAxisAngle(X, (rnd() < (recipe.asMade ?? 0.5) ? 0 : Math.PI) + (rnd() - 0.5) * lean));
    Q0.multiply(T.setFromAxisAngle(Z, (rnd() - 0.5) * lean));
    // no two are the same: stretched and slanted, as the joints of a rock are
    // seldom square
    const sx = s * (1 - 0.16 * rnd()), sy = s * (0.86 + 0.28 * rnd()), sz = s * (0.86 + 0.24 * rnd()), tx = (rnd() - 0.5) * 0.5, tz = (rnd() - 0.5) * 0.5;
    K.set(sx, tx * sy, 0, 0, 0, sy, 0, 0, 0, tz * sy, sz, 0, 0, 0, 0, 1);
    const deep = 0.27 + 0.1 * rnd() + 0.15 * recipe.worn, soil = drawn || (() => b.y);
    let G = null, x = 0, y = 0, z = 0, tall = 0;
    const way = Math.min(0.7, 0.4 + 0.5 * s); // (m: a small one, less far, and never on a road)
    for (const [dx, dz] of drawn ? PLACES : [[0, 0]]) {
      x = b.x + dx * way;
      z = b.z + dz * way;
      const P = planeOf(soil, x, z, s * 0.45);
      if (!P || Math.hypot(P[1], P[2]) > 1) continue; // (nothing lies loose on a wall)
      // it lies on the slope
      Q.setFromUnitVectors(UP, A.set(-P[1] * 0.7, 1, -P[2] * 0.7).normalize()).multiply(Q0);
      turnCorners(shapes.low[k], M.makeRotationFromQuaternion(Q).multiply(K).elements);
      // sunk by about a third (a round one more, or it would seem to float),
      // and until its rim touches the ground all around; not to the top
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < CX.length; i++) {
        const h = CY[i] - P[1] * CX[i] - P[2] * CZ[i];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      y = P[0] - lo - deep * (hi - lo);
      const more = hangs(soil, x, y, z) + 0.02 * s, room = (0.62 - deep) * (hi - lo);
      if (drawn && more > room + 0.05) continue;
      y -= Math.min(more, room);
      tall = y + hi - P[0];
      G = P;
      break;
    }
    if (!G) continue;
    const old = rnd(), moss = rnd(), vein = rnd(), own = rnd();
    const dull = aged || big, lichen = dull ? (0.25 + 0.75 * old) ** 2 * (b.fresh ?? 1) : 0.06 * old, green = !dull ? 0 : Math.max(0, land ? moss * 1.6 - 0.6 : moss * 2 - 1) * (b.fresh ?? 1);
    // (only on a ground known for sure, and without a step there: or one would
    // see under it)
    const pile = drawn && (wet || lift) && falls(drawn, G, x, z) < 0.035 ? Math.min(0.02 + 0.05 * s, 0.09) : 0;
    const lot = lots[big && !one ? 1 : 0];
    M.setPosition(x - mid.x, y - mid.y, z - mid.z).toArray(lot.at, lot.n * 16);
    lot.data.set([
      R.c[0] * tone * (1 + warm), R.c[1] * tone, R.c[2] * tone * (1 - warm), k,
      lichen, green, R.sheets, aged ? 1 + own : own,
      Q.x, Q.y, Q.z, Q.w,
      G[0] - y, G[1], G[2], vein < 0.2 ? (vein * 10 - 1) * 0.3 * s : 99,
      water ? water[0] - y : -999, water ? water[1] : 0, water ? water[2] : 0, pile,
    ], lot.n++ * EACH);
    if (drawn && s >= least) shadeAround(shade, shapes.edges, soil, G, x, y, z, tall, mid);
  }
  lots.forEach((lot, big) => lot.n && group.add(stonesOf(lot, !!big, shadows, most)));
  if (shade && shade.n) group.add(shadeOf(shade, shadows));
  return group;
}

// ---------------------------------------------------------------- meshes ---
let CORNERS = null, TRIANGLES = null; // (the same for all)

function stonesOf({ n, at, data }, big, shadows, most) {
  const { net, far } = makeShapes(), g = new THREE.BufferGeometry();
  if (!CORNERS) {
    const id = new Float32Array(net.corner[CUTS.length] * 3);
    for (let i = 0; i < id.length; i += 3) id[i] = i / 3;
    CORNERS = new THREE.BufferAttribute(id, 3);
    TRIANGLES = new THREE.BufferAttribute(net.tri, 1);
  }
  g.setAttribute('position', CORNERS);
  g.setAttribute('normal', CORNERS); // (read elsewhere, but without it three.js would find the normals itself)
  g.setIndex(TRIANGLES);
  const each = new THREE.InstancedInterleavedBuffer(data.subarray(0, n * EACH), EACH);
  PARTS.forEach((name, k) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(each, 4, k * 4)));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), far * 1.15); // (slanted, they reach a little further)
  const mesh = new THREE.InstancedMesh(g, boulderMaterial(), n);
  mesh.instanceMatrix.array.set(at.subarray(0, n * 16));
  mesh.computeBoundingSphere();
  mesh.name = big ? 'big stones' : 'small stones';
  mesh.userData.big = big;
  mesh.userData.most = most;
  mesh.userData.all = n;
  mesh.castShadow = mesh.receiveShadow = !!shadows;
  mesh.customDepthMaterial = depthMaterial();
  mesh.renderOrder = -1; // (after the shade around them, before all that one sees through: water, mist)
  mesh.onBeforeRender = finer;
  mesh.onBeforeShadow = coarser;
  mesh.addEventListener('dispose', freeStones);
  return mesh;
}

// How fine they are drawn: by the distance of the nearest one.
const EYE = new THREE.Vector3();
function nearest(mesh, camera) {
  const m = mesh.instanceMatrix.array;
  EYE.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(INVERSE.copy(mesh.matrixWorld).invert());
  let d = Infinity;
  for (let i = 12; i < m.length; i += 16) d = Math.min(d, (m[i] - EYE.x) ** 2 + (m[i + 1] - EYE.y) ** 2 + (m[i + 2] - EYE.z) ** 2);
  return Math.sqrt(d);
}
const INVERSE = new THREE.Matrix4();
function level(geometry, l) {
  const { first } = SHAPES.net;
  geometry.setDrawRange(first[l], first[l + 1] - first[l]);
}
function finer(renderer, scene, camera, geometry) {
  const d = nearest(this, camera);
  level(geometry, Math.min(this.userData.most, this.userData.big ? (d < 14 ? 3 : d < 70 ? 2 : 1) : d < 9 ? 2 : d < (this.userData.most < 2 ? 25 : 45) ? 1 : 0));
  // (from far away, only the largest: the first of a list in order of size)
  if (this.userData.most < 2) this.count = Math.ceil(this.userData.all * (d > 110 ? 0.3 : d > 55 ? 0.6 : 1));
}
function coarser(renderer, object, camera, shadowCamera, geometry) {
  level(geometry, this.userData.big ? (nearest(this, camera) < 25 ? 2 : 1) : 0);
  this.count = this.userData.all;
  const e = camera.matrixWorld.elements;
  uniforms.uStEye.value.set(e[12], e[13], e[14], camera.projectionMatrix.elements[5]);
  uniforms.uStPull.value = PULL * biasOf(this, shadowCamera);
}
// The distance under which a light counts no shadow (m). (camera: the one that
// draws its shadow map; the light it belongs to is looked for once.)
const LIGHTS = new WeakMap();
function biasOf(object, camera) {
  if (!LIGHTS.has(camera)) {
    let top = object;
    while (top.parent) top = top.parent;
    top.traverse((o) => {
      if (o.isDirectionalLight && o.shadow.camera === camera) LIGHTS.set(camera, o);
    });
    if (!LIGHTS.has(camera)) LIGHTS.set(camera, null);
  }
  const light = LIGHTS.get(camera);
  return light ? Math.max(0, -light.shadow.bias * (camera.far - camera.near)) : 0;
}

function shadeOf({ n, at, how }, shadows) {
  const g = new THREE.BufferGeometry(), N = n * SHADE_AT, id = new (N > 65535 ? Uint32Array : Uint16Array)(n * SHADE_TRI.length);
  for (let i = 0; i < id.length; i++) id[i] = Math.floor(i / SHADE_TRI.length) * SHADE_AT + SHADE_TRI[i % SHADE_TRI.length];
  g.setAttribute('position', new THREE.BufferAttribute(at.subarray(0, N * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(how.subarray(0, N * 3), 3));
  g.setIndex(new THREE.BufferAttribute(id, 1));
  const mesh = new THREE.Mesh(g, shadeMaterial());
  mesh.name = 'shade';
  mesh.receiveShadow = !!shadows;
  mesh.renderOrder = -2;
  mesh.onBeforeRender = function (renderer, scene, camera, geometry) {
    const s = geometry.boundingSphere, d = EYE.setFromMatrixPosition(camera.matrixWorld).distanceTo(AT.copy(s.center).applyMatrix4(this.matrixWorld)) - s.radius;
    geometry.setDrawRange(0, d < SHADE_FAR ? Infinity : 0);
  };
  return mesh;
}
const AT = new THREE.Vector3();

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
  for (const m of group.children.slice()) {
    if (m.isInstancedMesh) m.dispose();
    else m.geometry.dispose();
  }
  group.clear();
}
