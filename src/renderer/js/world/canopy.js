// The matter of the land seen from afar: a forest, from above and from the front,
// and a wall of rock. Three pictures made here once, in slices, that repeat without a
// seam. They hold no colour: which way each point faces, how much light reaches
// it, and its tint. The colours come from the picture of the land (farland.js).
import * as THREE from 'three';
import { mulberry32, TileNoise, smoothstep } from './noise.js';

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
function fill(t, data, anisotropy) {
  t.dispose(); // (another size: it is created again)
  t.image = { data, width: N, height: N, depth: 1 };
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
}
const wood = { tex: null, made: false }, front = { tex: null, made: false }, cliff = { tex: null, made: false, photos: null };
export const canopyTexture = () => (wood.tex = wood.tex || picture());
export const frontTexture = () => (front.tex = front.tex || picture());
export const cliffTexture = () => (cliff.tex = cliff.tex || picture());

// Makes them (a job, see slices.js). photos: of the rock, decoded.
export function* drawMatter(photos, anisotropy = 4) {
  if (!wood.made) {
    fill(canopyTexture(), yield* drawWood(), anisotropy);
    wood.made = true;
  }
  if (!front.made) {
    fill(frontTexture(), yield* drawFront(), anisotropy);
    front.made = true;
  }
  if (!cliff.made && photos) {
    fill(cliffTexture(), yield* drawCliff(photos), anisotropy);
    cliff.made = true;
  }
}

// The photograph of a rock face (50 m of it): its relief and its colours.
export function rockPhotos() {
  if (!cliff.photos) {
    const il = new THREE.ImageLoader(), f = 'assets/materials/ground/aerial_rocks_02';
    cliff.photos = Promise.all([il.loadAsync(f + '_n.jpg'), il.loadAsync(f + '_c.jpg')]).then((ims) => {
      const c = document.createElement('canvas');
      c.width = c.height = N;
      const g = c.getContext('2d', { willReadFrequently: true });
      return [[ims[0], N], [ims[0], SP], [ims[1], SP]].map(([im, S]) => {
        g.drawImage(im, 0, 0, S, S);
        return g.getImageData(0, 0, S, S).data;
      });
    }).catch((e) => {
      console.warn('rock', e && e.message);
      return null;
    });
  }
  return cliff.photos;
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
function* drawWood() {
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
function* drawFront() {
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

// A wall of rock, 320 x 320 m, made of the photographed rock, that looks alike at
// any size: once over the whole wall (its buttresses, its gullies), and, finer,
// from another place of it every 40 m, so that nothing repeats. x, y: the way it
// faces, along the wall and up; z: light, dark in the hollows; w: ledges where
// something grows.
const SP = 160; // points of the photograph, for 100 m of the wall
function* drawCliff([wide, nrm, col]) {
  const rnd = mulberry32(617), data = new Uint8Array(N * N * 4);
  const Q = 8, step = N / Q, at = Array.from({ length: Q * Q }, () => [(rnd() * SP) | 0, (rnd() * SP) | 0]);
  let mean = 0;
  for (let q = 0; q < SP * SP; q++) mean += col[q * 4] + 2 * col[q * 4 + 1] + col[q * 4 + 2];
  mean /= SP * SP;
  for (let j = 0, o = 0; j < N; j++) {
    if (j % 8 === 0) yield;
    const b = Math.floor(j / step), fy = smoothstep(0.1, 0.9, (j % step) / step);
    for (let i = 0; i < N; i++, o++) {
      const a = Math.floor(i / step), fx = smoothstep(0.1, 0.9, (i % step) / step), W = ((N - 1 - j) * N + (N - 1 - i)) * 4;
      let ws = 0, x = 0, y = 0, h = 0, c = 0, g = 0;
      for (let k = 0; k < 4; k++) {
        const p = k & 1, q = k >> 1, t = (p ? fx : 1 - fx) * (q ? fy : 1 - fy);
        if (t < 0.004) continue;
        // (where two pieces meet, the higher rock wins)
        const [ou, ov] = at[((b + q) % Q) * Q + ((a + p) % Q)], e = (((SP * 9 - 1 - j + ov) % SP) * SP + ((i + ou) % SP)) * 4, w = t * t * Math.exp(nrm[e + 2] / 28);
        ws += w;
        x += w * (nrm[e] - 127.5);
        y += w * (nrm[e + 1] - 127.5);
        h += w * nrm[e + 2];
        c += w * (col[e] + 2 * col[e + 1] + col[e + 2]);
        g += w * (col[e + 1] - 0.5 * (col[e] + col[e + 2]));
      }
      // (the wide one, mirrored: another rock)
      const X = -2.1 * (wide[W] - 127.5) + (1.6 * x) / ws, Y = 2.1 * (wide[W + 1] - 127.5) + (1.6 * y) / ws, l = Math.max(127, Math.hypot(X, Y) * 1.06);
      data[o * 4] = 128 + (127 * X) / l;
      data[o * 4 + 1] = 128 + (127 * Y) / l;
      const green = smoothstep(17, 34, g / ws);
      data[o * 4 + 2] = 255 * Math.max(0.04, Math.min(1, 0.5 + (wide[W + 2] - 128) / 230 + (h / ws - 128) / 420 + (1 - green) * (c / ws / mean - 1.08) * 0.42));
      data[o * 4 + 3] = 255 * green;
    }
  }
  return data;
}
