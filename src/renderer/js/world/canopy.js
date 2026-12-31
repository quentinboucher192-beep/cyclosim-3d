// The matter of the land seen from afar: a forest, from above and from the front,
// made here once, in slices, and a wall of rock, from a file. Three pictures that repeat
// without a seam. They hold no colour: which way each point faces, how much light
// reaches it, and its tint. The colours come from the picture of the land (farland.js).
import * as THREE from 'three';
import { mulberry32, TileNoise, smoothstep } from './noise.js';
import { pack } from './packed.js';
import { beside } from './beside.js';

const N = 512; // points a side
export const WOOD_SIZE = 240, CLIFF_SIZE = 320; // metres

// (flat and plain until it is made)
function picture() {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 100]), 1, 1, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
// Its smaller sizes are made here: a plain mean is an even carpet from 1 km on,
// where a crown is as small as a pixel, when a real wood stays a crowd of lit tops
// and dark gaps. Each size keeps its own share (KEEP) of the contrast of the first.
const KEEP = [1, 1, 0.98, 0.94, 0.86, 0.7, 0.46, 0.22, 0.07, 0];
function* fill(t, data, anisotropy) {
  const levels = [{ data, width: N, height: N }], spread = [], wide = (a, n, c, mean) => {
    let s = 0;
    for (let o = c; o < n * n * 4; o += 4) s += (a[o] - mean) ** 2;
    return Math.sqrt(s / (n * n));
  };
  const mean = [0, 0, 0, 0];
  for (let o = 0; o < N * N * 4; o++) mean[o & 3] += data[o] / (N * N);
  for (let c = 0; c < 4; c++) {
    yield;
    spread[c] = wide(data, N, c, mean[c]);
  }
  for (let l = 1, n = N >> 1, from = data; n >= 1; l++, n >>= 1) {
    const small = new Float32Array(n * n * 4), out = new Uint8Array(n * n * 4), w = n * 8;
    for (let j = 0, o = 0; j < n; j++) {
      if (j % 32 === 0) yield;
      for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++, o++) {
        const a = j * 2 * w + i * 8 + c;
        small[o] = (from[a] + from[a + 4] + from[a + w] + from[a + w + 4]) / 4;
      }
    }
    for (let c = 0; c < 4; c++) {
      const k = Math.min(3.2, (KEEP[l] * spread[c]) / Math.max(1e-3, wide(small, n, c, mean[c])));
      for (let o = c; o < n * n * 4; o += 4) out[o] = Math.max(0, Math.min(255, Math.round(mean[c] + (small[o] - mean[c]) * k)));
    }
    levels.push({ data: out, width: n, height: n });
    from = small;
  }
  yield;
  t.dispose(); // (another size: it is created again)
  t.image = { data, width: N, height: N, depth: 1 };
  t.mipmaps = levels;
  t.generateMipmaps = false;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
}
const wood = { tex: null, made: false }, front = { tex: null, made: false };
export const canopyTexture = () => (wood.tex = wood.tex || picture());
export const frontTexture = () => (front.tex = front.tex || picture());
// The wall of rock (made by scripts/make-far.py): red and green the way it faces, along it
// and up, blue how much light gets there. A uniform for every material: its picture
// comes later (without it the rock is plain).
export const CLIFF = { value: picture() };
let rock = null;
export function rockWall() {
  rock ??= new THREE.TextureLoader().loadAsync('assets/materials/ground/cliff.jpg').then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.name = 'cliff';
    CLIFF.value = pack(t, 'normal');
  }).catch((e) => console.warn('rock', e && e.message));
  return rock;
}

// The same on other threads (see beside.js). What could not be done there is still to be
// made: drawMatter, after this.
let coming = null;
export function matterBeside(anisotropy = 4) {
  return (coming ??= Promise.all([[wood, canopyTexture, 'wood'], [front, frontTexture, 'front']].map(async ([m, tex, what]) => {
    const data = m.made ? null : await beside(what);
    if (!data || m.made) return;
    fill(tex(), data, anisotropy);
    m.made = true;
  })).finally(() => (coming = null)));
}

// Makes them (a job, see slices.js).
export function* drawMatter(anisotropy = 4) {
  if (!wood.made) {
    yield* fill(canopyTexture(), yield* drawWood(), anisotropy);
    wood.made = true;
  }
  if (!front.made) {
    yield* fill(frontTexture(), yield* drawFront(), anisotropy);
    front.made = true;
  }
}

// The way each point of a relief faces (r, g), from its heights (m).
function* facing(H, data, size) {
  const k = N / size / 2;
  for (let j = 0; j < N; j++) {
    if (j % 60 === 0) yield;
    const up = ((j + N - 1) % N) * N, dn = ((j + 1) % N) * N;
    for (let i = 0; i < N; i++) {
      const o = j * N + i, nx = (H[j * N + ((i + N - 1) % N)] - H[j * N + ((i + 1) % N)]) * k, nz = (H[up + i] - H[dn + i]) * k, l = Math.hypot(nx, 1, nz);
      data[o * 4] = Math.round(128 + (127 * nx) / l);
      data[o * 4 + 1] = Math.round(128 + (127 * nz) / l);
    }
  }
}

// A forest from above, 240 x 240 m, about 3500 trees: firs (pointed) in groups,
// broadleaves (lumpy domes) in others, the old ones above the young ones. x, y:
// the way it faces; z: 0 on the ground between the trees, 1 at the top; w: tint,
// dark firs first.
export function* drawWood() {
  const rnd = mulberry32(2207), H = new Float32Array(N * N), T = new Uint8Array(N * N).fill(20), px = WOOD_SIZE / N, trees = [];
  const groups = new TileNoise(31, 5, 2), lumps = new TileNoise(9, 48, 3), age = new TileNoise(14, 7, 2);
  // (how many a side, their size, how many are missing)
  for (const [G, size, none] of [[24, 1.4, 0.45], [40, 1, 0.05], [46, 0.7, 0.2]]) {
    for (let k = 0; k < G * G; k++) if (rnd() > none) trees.push([(((k % G) + 1.3 * rnd()) * WOOD_SIZE) / G, ((((k / G) | 0) + 1.3 * rnd()) * WOOD_SIZE) / G, size]);
  }
  for (let k = 0; k < trees.length; k++) {
    if (k % 40 === 0) yield;
    const [x, z, size] = trees[k], old = age.fbm(x / WOOD_SIZE, z / WOOD_SIZE);
    if (size > 1.2 ? old < -0.1 : size < 0.8 && old > 0.3) continue;
    const r1 = rnd(), r2 = rnd(), r3 = rnd(), a0 = rnd() * 6.28, fir = groups.fbm(x / WOOD_SIZE, z / WOOD_SIZE) + (r1 - 0.5) * 1.1 > -0.08;
    const R = (fir ? 2.9 + 1.5 * r2 : 3 + 2.2 * r2) * size, high = (fir ? 6.4 : 4) * (0.7 + 0.6 * r3) * size, base = ((fir ? 1 : 2.3) + 2 * rnd()) * size, n = 5 + ((rnd() * 4) | 0);
    const tint = fir ? 20 + 100 * rnd() : 105 + 125 * rnd(), q = Math.ceil((R * 1.15) / px), ci = Math.floor(x / px), cj = Math.floor(z / px);
    for (let b = -q; b <= q; b++) {
      for (let a = -q; a <= q; a++) {
        const dx = (ci + a + 0.5) * px - x, dz = (cj + b + 0.5) * px - z, d = Math.hypot(dx, dz) / R;
        if (d >= 1.12) continue;
        // (a fir: a cone and its branches; a broadleaf: a lumpy dome)
        const e = fir ? 1 - d * (1 + 0.12 * Math.sin(Math.atan2(dz, dx) * n + a0)) : Math.sqrt(Math.max(0, 1.24 - d * d)) - 0.35;
        const h = base + high * e, o = ((cj + b + 2 * N) % N) * N + ((ci + a + 2 * N) % N);
        if (e > 0 && h > H[o]) {
          H[o] = h;
          T[o] = tint;
        }
      }
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    if (j % 12 === 0) yield;
    for (let i = 0; i < N; i++) {
      const o = j * N + i;
      if (H[o] > 0) H[o] += 0.9 * lumps.fbm(i / N, j / N);
      data[o * 4 + 2] = 255 * Math.min(1, 0.06 + 0.94 * (Math.max(0, H[o]) / 10.5) ** 0.8);
      data[o * 4 + 3] = T[o];
    }
  }
  yield* facing(H, data, WOOD_SIZE);
  return data;
}

// The same forest from the front, as a slope that faces us shows it: 240 m wide, and
// as much in height. The top of each tree stands before the tree above it. x, y: the
// way it faces, along the slope and up; z: 1 at a top, 0 in the dark under it; w: tint.
export function* drawFront() {
  const rnd = mulberry32(4211), D = new Float32Array(N * N), data = new Uint8Array(N * N * 4), px = WOOD_SIZE / N;
  const groups = new TileNoise(35, 5, 2), lumps = new TileNoise(10, 60, 3), A = 50, B = 70;
  for (let o = 0; o < N * N; o++) data.set([128, 176, 8, 90], o * 4);
  // (near: the highest is the nearest to us)
  const dot = (i, j, near, nx, ny, light, tint) => {
    const o = (((j % N) + N) % N) * N + (((i % N) + N) % N);
    if (near <= D[o]) return;
    D[o] = near;
    const n = Math.max(1, Math.hypot(nx, ny) * 1.05);
    data[o * 4] = 128 + (127 * nx) / n;
    data[o * 4 + 1] = 128 + (127 * ny) / n;
    data[o * 4 + 2] = 255 * Math.max(0.03, Math.min(1, light));
    data[o * 4 + 3] = Math.max(0, Math.min(255, tint));
  };
  const lump = (i, j) => lumps.fbm((((i % N) + N) % N) / N, (((j % N) + N) % N) / N);
  for (let k = 0; k < A * B; k++) {
    if (k % 25 === 0) yield;
    // (u: along the slope; foot: how high it stands; the lowest foot is the nearest)
    const u = (((k % A) + 1.3 * rnd()) * WOOD_SIZE) / A, foot = ((((k / A) | 0) + 1.3 * rnd()) * WOOD_SIZE) / B, size = rnd();
    const fir = groups.fbm(u / WOOD_SIZE, foot / WOOD_SIZE) + (rnd() - 0.5) * 1.1 > -0.08;
    if (fir) {
      // branches one above the other, that hang
      const R = 2.6 + 1.3 * size, high = 15 + 9 * rnd(), w0 = rnd() * 9, tint = 20 + 100 * rnd(), ci = Math.floor(u / px), top = Math.floor((foot + high) / px), q = Math.ceil((R * 1.25) / px);
      for (let b = 0; b < 15 / px; b++) {
        const down = (b + 0.5) * px, step = ((down + w0) / 1.5) % 1, wide = R * Math.min(1, (down / (0.62 * high)) ** 0.9) * (0.66 + 0.42 * step);
        for (let a = -q; a <= q; a++) {
          const x = (ci + a + 0.5) * px - u, l = lump(ci + a, top - b);
          if (Math.abs(x) < wide * (1 + 0.5 * l) + 0.1) dot(ci + a, top - b, high + 5 - down, (x / (wide + 0.1)) * 0.92 + 0.3 * l, 0.2 + 0.45 * (1 - step), (1.04 - down / 12.5) * (0.78 + 0.3 * (1 - step)), tint);
        }
      }
      continue;
    }
    // a dome, dark, and the bunches of leaves all over it, that catch the light
    const R = 2.9 + 2.3 * size, high = 11 + 6 * rnd(), tint = 100 + 120 * rnd(), n = 9 + Math.round(7 * size);
    for (let m = -1; m < n; m++) {
      const a = m * 2.4 + size * 9, e = m < 0 ? 0 : 0.86 * Math.sqrt((m + 0.5) / n), X = R * e * Math.cos(a), Y = R * 0.92 * e * Math.sin(a), r = m < 0 ? R : R * (0.27 + 0.15 * rnd()), own = tint + (m < 0 ? -20 : 50 * (rnd() - 0.5));
      const cx = u + X, cy = foot + high - R + Y, i0 = Math.floor(cx / px), j0 = Math.floor(cy / px), q = Math.ceil((r * 1.2) / px);
      for (let b = m < 0 ? -2 * q : -q; b <= q; b++) for (let c = -q; c <= q; c++) {
        const x = ((i0 + c + 0.5) * px - cx) / r, y = ((j0 + b + 0.5) * px - cy) / r, l = lump(i0 + c, j0 + b), f = Math.hypot(x, m < 0 ? Math.max(y, 0) : y) * (1 - 0.45 * l);
        if (f >= 1) continue;
        const gx = (X + x * r) / R, gy = (Y + y * r) / R, near = high - R + Y + y * r + 5 + (m < 0 ? 0 : 1.2 + 1.6 * Math.sqrt(Math.max(0, 1 - e * e)) + 0.8 * (1 - f));
        const light = 0.98 - (1 - gy) * R / 11;
        if (m < 0) dot(i0 + c, j0 + b, near, gx * 0.8, 0.1 + 0.5 * gy, light * 0.5, own);
        else dot(i0 + c, j0 + b, near, 0.5 * gx + 0.62 * x + 0.3 * l, 0.12 + 0.42 * gy + 0.62 * y + 0.3 * l, light * (0.86 + 0.34 * y - 0.12 * f), own);
      }
    }
  }
  return data;
}
