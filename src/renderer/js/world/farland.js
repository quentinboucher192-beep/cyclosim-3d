// The land beyond the tiles, up to the horizon. All that takes time to work out
// (what grows where, the light of the sun and of the sky, the shadows of the
// mountains and of the woods) is worked out once, in slices, into one picture of
// the land, already lit. Each point of the screen then reads that picture, a
// drawing of trees or of rock (canopy.js): two readings.
import * as THREE from 'three';
import { mulberry32, TileNoise, smoothstep } from './noise.js';
import { REF_DIR, SUN_E, SUN_COLOR, skyLight } from './light.js'; // (painted with the light of the afternoon, then brought to the hour: see relight)
import { cloudShadowGLSL } from './sky.js';
import { FINE, WEATHER } from './weather.js';
import * as GROUND from './ground.js';
import { canopyTexture, frontTexture, CLIFF, drawMatter, matterBeside, rockWall, WOOD_SIZE, CLIFF_SIZE } from './canopy.js';
import { digWater } from './waterways.js';
import { atOnce } from './slices.js';
import { pack } from './packed.js';
import { letGo } from './sent.js';
import { photos } from './decoded.js';
import { landBeside } from './beside.js';
import { seasoned } from './season.js';
import { firsAt, toneAt } from './stands.js';

const TILE = 250; // (the tiles near the rider: see terrain.js)
const PIC = 2048; // points a side of the picture of the land
const FULL = 5.5; // the light that the picture calls 1
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// ------------------------------------------------------------ the relief ---
// The mountains of the routes that have no real relief: 32 km of them that
// repeat, raised little by little while the water that runs down wears them. The
// ridges, their spurs and the valleys between come from there, as in nature.
const EN = 256, ED = 125; // points a side, metres between two
let worn = null;
function* wear() {
  if (worn) return;
  const n = EN * EN, h = new Float32Array(n), low = new Uint8Array(n), to = new Int32Array(n), len = new Float32Array(n), area = new Float32Array(n), order = new Int32Array(n), first = new Int32Array(n + 1), at = new Int32Array(n), kids = new Int32Array(n);
  const rnd = mulberry32(9071), valley = new TileNoise(12, 4, 4), side = new TileNoise(13, 6, 4);
  for (let j = 0, o = 0; j < EN; j++) {
    if (j % 32 === 0) yield;
    for (let i = 0; i < EN; i++, o++) {
      const v = Math.abs(valley.fbm(i / EN, j / EN));
      // (the large rivers: the ground does not rise there)
      low[o] = v < 0.022 ? 1 : 0;
      h[o] = low[o] ? 0 : 20 + 160 * v + 40 * side.fbm(i / EN, j / EN) + 14 * rnd();
    }
  }
  const DX = [-1, 0, 1, -1, 1, -1, 0, 1], DZ = [-1, -1, -1, 0, 0, 1, 1, 1], UP = 60, K = UP / (0.8 * ED);
  for (let it = 0; it < 40; it++) {
    // where the water of each point goes: down the steepest side
    for (let j = 0, o = 0; j < EN; j++) {
      if (j % 48 === 0) yield;
      for (let i = 0; i < EN; i++, o++) {
        let best = 0, r = o, l = 1;
        if (!low[o]) {
          for (let q = 0; q < 8; q++) {
            const p = ((j + DZ[q]) & (EN - 1)) * EN + ((i + DX[q]) & (EN - 1)), d = DX[q] && DZ[q] ? 1.4142 : 1, s = (h[o] - h[p]) / d;
            if (s > best) {
              best = s;
              r = p;
              l = d;
            }
          }
        }
        to[o] = r;
        len[o] = l;
      }
    }
    yield;
    // from the mouths up to the springs
    first.fill(0);
    for (let o = 0; o < n; o++) if (to[o] !== o) first[to[o] + 1]++;
    for (let o = 0; o < n; o++) first[o + 1] += first[o];
    for (let o = 0; o < n; o++) at[o] = first[o];
    for (let o = 0; o < n; o++) if (to[o] !== o) kids[at[to[o]]++] = o;
    let e = 0;
    for (let o = 0; o < n; o++) if (to[o] === o) order[e++] = o;
    for (let k = 0; k < e; k++) for (let q = first[order[k]]; q < first[order[k] + 1]; q++) order[e++] = kids[q];
    yield;
    area.fill(1);
    for (let k = n - 1; k >= 0; k--) if (to[order[k]] !== order[k]) area[to[order[k]]] += area[order[k]];
    yield;
    for (let k = 0; k < n; k++) {
      if (k % 24000 === 0) yield;
      const o = order[k], r = to[o];
      if (low[o]) continue;
      if (r === o) h[o] += UP;
      else {
        const f = (K * area[o] ** 0.36) / len[o];
        h[o] = (h[o] + UP + f * h[r]) / (1 + f);
      }
    }
  }
  worn = h;
}
const curve = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
// Their height, 0 to 1500 m, about 420 m on average.
function ranges(n, x, z) {
  // (the finer folds, and no straight line of the grid left)
  const a = n.noise(x / 700, z / 700), b = n.noise(x / 260 + 4, z / 260), X = (x + 90 * a + 30 * b) / ED, Z = (z + 90 * n.noise(x / 700 + 9, z / 700 - 4) + 30 * n.noise(x / 260 - 7, z / 260 + 3)) / ED;
  const i = Math.floor(X), j = Math.floor(Z), u = X - i, v = Z - j, M = EN - 1, i0 = (i - 1) & M, i1 = i & M, i2 = (i + 1) & M, i3 = (i + 2) & M, r = [0, 0, 0, 0];
  for (let q = 0; q < 4; q++) {
    const y = ((j + q - 1) & M) * EN;
    r[q] = curve(worn[y + i0], worn[y + i1], worn[y + i2], worn[y + i3], u);
  }
  const h = Math.max(0, curve(r[0], r[1], r[2], r[3], v)), fold = (w) => (1 - Math.abs(w)) ** 2;
  return h + Math.min(1, h / 260) * (17 * fold(n.noise(x / 420, z / 420)) + 8 * fold(n.noise(x / 180 + 5, z / 180)) + 3.5 * fold(n.noise(x / 80, z / 80 + 9)));
}

// The mountains that the tiles raise around the route: more than 1 km from it, their
// sharp tops are rounded off (they were needles, all alone); the ranges are further.
export const roundTop = (m, d) => (m > 0.1 ? 0.1 + (m - 0.1) * lerp(1, 0.2, smoothstep(1000, 1600, d)) : Math.max(m, -0.12));
// Height of the ground far away. The tiles never reach further from the route
// than `reach`: beyond, the invented mountains are free to rise.
const AROUND = Array.from({ length: 8 }, (_, q) => [Math.cos(q * 0.785) * (q & 1 ? 1 : 0.55), Math.sin(q * 0.785) * (q & 1 ? 1 : 0.55)]);
function farHeight(field, x, z, reach) {
  if (field.geo) return field.height(x, z, null, true);
  const d = field.routeDistance(x, z), k = smoothstep(reach, reach + 1600, d);
  if (d < reach) return field.height(x, z, null, true);
  // (the hills of the tiles; no step where the nearest part of the route is suddenly
  // another, higher one)
  const A = field.mountAmp, n = field.noise, r = Math.min(3000, (d - reach) * 0.8);
  let base = field._bilinear(field.base, x, z);
  for (let q = 0; q < 8; q++) base += field._bilinear(field.base, x + r * AROUND[q][0], z + r * AROUND[q][1]);
  base /= 9;
  const hills = n.fbm(x / 430, z / 430, 4) * field.hillAmp + n.fbm(x / 1600 + 31.7, z / 1600 - 12.1, 3) * field.hillAmp * 2.4;
  const m = roundTop(field.noise2.ridged(x / 4300, z / 4300, 4) - 0.38, d);
  const h = base + hills + m * A * smoothstep(400, 3500, d);
  if (k <= 0) return h;
  // (the ranges are higher the further they are)
  return lerp(h, base + hills * 0.3 - 0.08 * A + (ranges(n, x, z) * A * (0.9 + 0.35 * smoothstep(3500, 9000, d))) / 1050, k);
}

// ------------------------------------------------------------- the light ---
let HARM = null;
// What the sky gives to a surface, whichever way it faces: nine numbers a colour.
function skyHarmonics() {
  if (HARM) return HARM;
  const c = new THREE.Color(), d = new THREE.Vector3(), S = 800, k = Array.from({ length: 9 }, () => [0, 0, 0]);
  for (let i = 0; i < S; i++) {
    const y = 1 - (2 * (i + 0.5)) / S, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    skyLight(d, c);
    const B = [0.282095, 0.488603 * d.y, 0.488603 * d.z, 0.488603 * d.x, 1.092548 * d.x * d.y, 1.092548 * d.y * d.z, 0.315392 * (3 * d.z * d.z - 1), 1.092548 * d.x * d.z, 0.546274 * (d.x * d.x - d.y * d.y)];
    for (let q = 0; q < 9; q++) for (let e = 0; e < 3; e++) k[q][e] += (B[q] * 4 * Math.PI * [c.r, c.g, c.b][e]) / S;
  }
  const W = [0.886227, 1.023328, 1.023328, 1.023328, 0.858086, 0.858086, 1, 0.858086, 0.429043];
  for (let q = 0; q < 9; q++) if (q !== 6) for (let e = 0; e < 3; e++) k[q][e] *= W[q];
  return (HARM = k);
}
function skyAt(x, y, z, out) {
  const k = skyHarmonics();
  for (let e = 0; e < 3; e++) {
    out[e] = Math.max(0, k[0][e] + k[1][e] * y + k[2][e] * z + k[3][e] * x + k[4][e] * x * y + k[5][e] * y * z + k[6][e] * (0.743125 * z * z - 0.247708) + k[7][e] * x * z + k[8][e] * (x * x - y * y));
  }
  return out;
}

const SUN = [SUN_E * SUN_COLOR.r, SUN_E * SUN_COLOR.g, SUN_E * SUN_COLOR.b];
const SUN_H = Math.hypot(REF_DIR.x, REF_DIR.z), SUN_T = REF_DIR.y / SUN_H; // (how steep its rays are)
const TOX = REF_DIR.x / SUN_H, TOZ = REF_DIR.z / SUN_H; // (toward the sun, on the map)

// The mean of the heights around each point (2 R + 1 of them a side).
function* soft(H, W, R) {
  const D = 2 * R + 1, last = W - 1, tmp = new Float32Array(W * W), out = new Float32Array(W * W), col = new Float32Array(W);
  for (let b = 0; b < W; b++) {
    if (b % 24 === 0) yield;
    const o = b * W;
    let sum = 0;
    for (let a = -R; a <= R; a++) sum += H[o + Math.max(0, Math.min(last, a))];
    for (let a = 0; a < W; a++) {
      tmp[o + a] = sum / D;
      sum += H[o + Math.min(last, a + R + 1)] - H[o + Math.max(0, a - R)];
    }
  }
  for (let a = 0; a < W; a++) col[a] = tmp[a] * (R + 1);
  for (let b = 1; b <= R; b++) for (let a = 0; a < W; a++) col[a] += tmp[Math.min(last, b) * W + a];
  for (let b = 0; b < W; b++) {
    if (b % 24 === 0) yield;
    const add = Math.min(last, b + R + 1) * W, sub = Math.max(0, b - R) * W;
    for (let a = 0; a < W; a++) {
      out[b * W + a] = col[a] / D;
      col[a] += tmp[add + a] - tmp[sub + a];
    }
  }
  return out;
}

// The heights as the light sees them. Those that are known are 27 m apart around the
// route, 108 m further on: too smooth for a gully, and a slope looked flat. So what
// stands out of the land around does so a little more; and water has run down the
// slopes: ribs and gullies along the fall line, wherever it is steep (ribs: from one to
// the next, m; the fine ones run down the sides of the large ones). Waves across the
// slope, from the middles of the cells of a grid, mixed.
// (away: 0 near the road, 1 from 1300 m on, for a row of the relief)
const COARSE = 12;
function awayRow({ W, near }, b, out) {
  const V = Math.ceil(W / COARSE) + 1, n = ((b / COARSE) | 0) * V, t = b / COARSE - ((b / COARSE) | 0);
  for (let a = 0; a < W; a++) {
    const i = (a / COARSE) | 0, u = a / COARSE - i, o = n + i;
    out[a] = (near[o] * (1 - u) + near[o + 1] * u) * (1 - t) + (near[o + V] * (1 - u) + near[o + V + 1] * u) * t;
  }
  return out;
}
const WAVE = Float32Array.from({ length: 1024 }, (_, i) => Math.cos((i / 512) * Math.PI));
function* carve(G, field, cx, cz, ribs) {
  const { h, s, W, H } = G, A = yield* soft(H, W, Math.max(1, Math.round(50 / s))), B = yield* soft(A, W, Math.max(2, Math.round(190 / s))), D = new Float32Array(W * W), last = W - 1;
  // (not near the road: the ground there has its own relief)
  const Q = COARSE, V = Math.ceil(W / Q) + 1, near = (G.near = new Float32Array(V * V).fill(1)), away = new Float32Array(W);
  if (field.routeDistance) for (let b = 0; b < V; b++) {
    if (b % 8 === 0) yield;
    for (let a = 0; a < V; a++) near[b * V + a] = smoothstep(350, 1300, field.routeDistance(cx - h + a * Q * s, cz - h + b * Q * s));
  }
  let U = A; // (the slope that the water runs down)
  for (let q = 0; q < ribs.length; q++) {
    // (not those that the points are too far apart for)
    if (ribs[q] < 4 * s) continue;
    const l = ribs[q], c = l * 1.25, k = (1024 * c) / l, R = new Float32Array(W * W);
    for (let b = 0; b < W; b++) {
      yield;
      const up = Math.max(0, b - 1) * W, dn = Math.min(last, b + 1) * W, z = cz - h + b * s, pz = z / c, iz = Math.floor(pz);
      awayRow(G, b, away);
      for (let a = 0; a < W; a++) {
        const o = b * W + a, gx = (U[b * W + Math.min(last, a + 1)] - U[b * W + Math.max(0, a - 1)]) / (2 * s), gz = (U[dn + a] - U[up + a]) / (2 * s), g = Math.sqrt(gx * gx + gz * gz);
        R[o] = U[o];
        if (g < 0.12 || away[a] < 0.01) continue;
        const m = smoothstep(0.12, 0.55, g) * away[a];
        const px = (cx - h + a * s) / c, ix = Math.floor(px), ex = (-gz / g) * k, ez = (gx / g) * k;
        let C = 0, S = 0, all = 0, much = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const e = Math.imul((ix + i) * 73856093 ^ (iz + j) * 19349663 ^ (q * 83492791), 0x5bd1e995), dx = px - ix - i - ((e >>> 8) & 255) / 255, dz = pz - iz - j - ((e >>> 16) & 255) / 255, t = 1 - (dx * dx + dz * dz) / 2.25;
          if (t <= 0) continue;
          const v = t * t, w = (dx * ex + dz * ez + (e >>> 24) * 4) | 0;
          C += v * WAVE[w & 1023];
          S += v * WAVE[(w + 768) & 1023];
          all += v;
          much += v * ((e >>> 3) & 31);
        }
        // (its two sides are flat, like a roof: one takes the sun, the other does not; no
        // two gullies have the same depth)
        R[o] += m * l * (0.045 + 0.0052 * (much / (all + 1e-3))) * (Math.abs(Math.atan2(S, C)) * 0.6366 - 1) * Math.min(1, (C * C + S * S) * 5);
      }
    }
    U = R;
  }
  for (let b = 0, o = 0; b < W; b++) {
    if (b % 24 === 0) yield;
    awayRow(G, b, away);
    for (let a = 0; a < W; a++, o++) D[o] = U[o] + (H[o] - A[o]) + away[a] * (0.7 * (H[o] - A[o]) + 0.45 * (A[o] - B[o]));
  }
  G.A = A;
  G.B = B;
  return D;
}

// The relief around (cx, cz), as squares one inside the other, each coarser than
// the one before, and the light that each of its points receives.
// levels: [{ h: half its side (m), s: distance between two points }]
export function* makeRelief(field, cx, cz, levels, reach, ribs = [260, 115]) {
  if (!field.geo) yield* wear();
  const L = levels.map(({ h, s }) => {
    const n = Math.round((2 * h) / s), W = n + 1;
    return { h, s, n, W, H: new Float32Array(W * W), F: null };
  });
  for (let k = 0; k < L.length; k++) {
    const { h, s, W, H } = L[k], In = L[k - 1];
    const rows = Math.max(1, Math.round(1400 / W));
    for (let b = 0, o = 0; b < W; b++) {
      if (b % rows === 0) yield;
      const z = -h + b * s;
      for (let a = 0; a < W; a++, o++) {
        const x = -h + a * s;
        // (known already, where the finer square is)
        if (In && Math.abs(x) <= In.h && Math.abs(z) <= In.h) H[o] = In.H[Math.round((z + In.h) / In.s) * In.W + Math.round((x + In.h) / In.s)];
        else H[o] = farHeight(field, cx + x, cz + z, reach);
      }
    }
  }
  for (const G of L) G.D = yield* carve(G, field, cx, cz, ribs);
  // the light, from the widest square to the finest: the shadows of the
  // mountains come in from outside
  for (let k = L.length - 1; k >= 0; k--) yield* lightOn(L[k], L[k + 1]);
  return L;
}

// Away from the road the light is that of a photograph taken later in the day: the sun
// eight degrees lower (flat ground gets the same, a slope that faces it more, the others less,
// and a ridge throws its shade further), warmer; the shade darker and bluer. The air in
// between takes most of it back.
const LATE = 0.68, WARM = [1.1, 1.03, 0.9], COLD = [0.72, 0.84, 1];
// red, green, blue light, share of the sun, slope (1: flat), height, more sun on the
// trees, slope with its ribs, height above the land around
const NF = 9;
function* lightOn(G, Out) {
  const { h, s, W, H } = G, F = (G.F = Array.from({ length: NF }, () => new Float32Array(W * W)));
  F[5] = H;
  // how much higher the land around is
  const blur = yield* soft(H, W, Math.max(2, Math.round(280 / s))), last = W - 1, { D, A, B } = G;
  // the shadows: up to where the ray that grazes the land toward the sun passes
  // (a column after the other, the ones on the side of the sun first)
  const S = (G.S = new Float32Array(W * W)), dz = -TOZ / TOX, step = s / Math.abs(TOX), fall = SUN_T * step, V = Math.ceil(W / COARSE) + 1;
  const outer = (x, z) => {
    if (!Out) return -1e9;
    const fx = clamp01((x + Out.h) / (2 * Out.h)) * (Out.W - 1), fz = clamp01((z + Out.h) / (2 * Out.h)) * (Out.W - 1), i = Math.min(Out.W - 2, fx | 0), j = Math.min(Out.W - 2, fz | 0), o = j * Out.W + i;
    return lerp(lerp(Out.S[o], Out.S[o + 1], fx - i), lerp(Out.S[o + Out.W], Out.S[o + Out.W + 1], fx - i), fz - j);
  };
  for (let a = 0; a < W; a++) {
    if (a % 10 === 0) yield;
    for (let b = 0; b < W; b++) {
      const o = b * W + a, q = b + dz;
      if (a === 0 || q > last) {
        S[o] = outer(-h + a * s, -h + b * s);
        continue;
      }
      const j = Math.min(last - 1, q | 0), t = q - j, p = j * W + a - 1;
      S[o] = Math.max(D[p] * (1 - t) + D[p + W] * t, S[p] * (1 - t) + S[p + W] * t) - fall * lerp(1, LATE, G.near[((b / COARSE) | 0) * V + ((a / COARSE) | 0)]);
    }
  }
  const away = new Float32Array(W), sky = [0, 0, 0], { x: LX, y: LY, z: LZ } = REF_DIR, T = (G.T = new Uint8Array(W * W)); // (T: the sun on its trees)
  for (let b = 0; b < W; b++) {
    if (b % 2 === 0) yield;
    const up = Math.max(0, b - 1), dn = Math.min(last, b + 1);
    awayRow(G, b, away);
    for (let a = 0; a < W; a++) {
      const o = b * W + a, l = Math.max(0, a - 1), r = Math.min(last, a + 1), v = away[a];
      let nx = (D[b * W + l] - D[b * W + r]) / ((r - l) * s), nz = (D[up * W + a] - D[dn * W + a]) / ((dn - up) * s);
      const ny = 1 / Math.sqrt(1 + nx * nx + nz * nz), flat = 1 / Math.sqrt(1 + ((H[b * W + l] - H[b * W + r]) / ((r - l) * s)) ** 2 + ((H[up * W + a] - H[dn * W + a]) / ((dn - up) * s)) ** 2);
      nx *= ny;
      nz *= ny;
      const face = Math.max(0, Math.min(LY * 1.75, ny * LY + (nx * LX + nz * LZ) / lerp(1, LATE, v))), out = Math.max(-1, Math.min(1, (D[o] - A[o] + 9) / 15)), out2 = Math.max(-1, Math.min(1, (A[o] - B[o]) / 22)), rib = 1 + out * (out > 0 ? 0.17 : 0.34) + out2 * (out2 > 0 ? 0.08 : 0.22), sun = face * rib * clamp01(((D[o] - S[o]) / fall) * 3.5);
      // (a wood takes the light as its slope does; a little more: its tops stand up
      // straight, and 14 m higher; rib: less light at the bottom of a gully)
      const tops = (face * 0.84 + LY * 0.16) * rib * clamp01(((D[o] + 14 - S[o]) / fall) * 3.5);
      // (and further away they are dark: it is their shade between them that one sees)
      F[6][o] = (tops * (1 - 0.24 * v) - sun) / FULL;
      T[o] = 255 * Math.min(1, tops / LY);
      const open = Math.max(0.45, Math.min(1.15, 1 - ((blur[o] - H[o]) / 280) * 1.5)) * rib;
      skyAt(nx, ny, nz, sky);
      // (and what the sunlit land around sends back: less blue)
      const back = 0.12 + 0.75 * (1 - ny), grey = 0.35 * (0.3 * sky[0] + 0.59 * sky[1] + 0.11 * sky[2]);
      for (let e = 0; e < 3; e++) sky[e] = (0.65 * sky[e] + grey) * lerp(1, COLD[e], v);
      const less = 1 - 0.15 * v;
      F[0][o] = (SUN[0] * (sun * lerp(1, WARM[0], v) + 0.06 * back * less) + sky[0] * open) / FULL;
      F[1][o] = (SUN[1] * (sun * lerp(1, WARM[1], v) + 0.066 * back * less) + sky[1] * open) / FULL;
      F[2][o] = (SUN[2] * (sun * lerp(1, WARM[2], v) + 0.03 * back * less) + sky[2] * open) / FULL;
      F[3][o] = (SUN[1] * sun) / (SUN[1] * sun + sky[1] * open + 1e-4);
      F[4][o] = flat;
      F[7][o] = ny;
      F[8][o] = D[o] - A[o];
    }
  }
}

// ----------------------------------------------------- where the picture is ---
// The picture has more points a metre near its middle. knots: metres from the
// middle, and how far from the middle of the picture each of them is (0 to 0.5).
const EVEN = (h) => [[h, 0.5]];
export const INVENTED = [[3000, 0.3125], [6000, 0.40625], [11000, 0.5]];
function placeOf(knots, u) {
  const s = u < 0.5 ? -1 : 1, v = Math.abs(u - 0.5);
  let m0 = 0, v0 = 0;
  for (const [m, w] of knots) {
    if (v <= w) return s * (m0 + ((v - v0) / (w - v0)) * (m - m0));
    m0 = m;
    v0 = w;
  }
  return s * m0;
}

// For each column of the picture: which points of the relief it lies between.
function columns(L, knots, C) {
  const X = new Float32Array(C), level = new Uint8Array(C), at = L.map(() => ({ i: new Int16Array(C), t: new Float32Array(C) }));
  for (let c = 0; c < C; c++) {
    const x = (X[c] = placeOf(knots, (c + 0.5) / C));
    level[c] = L.findIndex((G) => Math.abs(x) <= G.h);
    L.forEach((G, k) => {
      const f = Math.max(0, Math.min(G.n - 1e-3, (x + G.h) / G.s));
      at[k].i[c] = f | 0;
      at[k].t[c] = f - (f | 0);
    });
  }
  return { X, level, at };
}

// The fields of the relief along one row of the picture.
function rowOf(G, z, fields, out) {
  const f = Math.max(0, Math.min(G.n - 1e-3, (z + G.h) / G.s)), j = f | 0, t = f - j, a = j * G.W, b = a + G.W;
  for (let q = 0; q < fields.length; q++) {
    const F = fields[q], O = out[q];
    for (let i = 0; i < G.W; i++) O[i] = F[a + i] + (F[b + i] - F[a + i]) * t;
  }
}

const LIN = new Float32Array(256); // sRGB bytes to light
for (let i = 0; i < 256; i++) LIN[i] = i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4;
const BYTE = new Uint8ClampedArray(4097); // and back
for (let i = 0; i <= 4096; i++) BYTE[i] = 255 * (i / 4096 <= 0.0031308 ? (i / 4096) * 12.92 : 1.055 * (i / 4096) ** (1 / 2.4) - 0.055) + 0.5;
const toByte = (v) => BYTE[v >= 1 ? 4096 : v <= 0 ? 0 : (v * 4096 + 0.5) | 0];

// Grain that repeats every 512 points: ragged borders, patches (0 to 1).
let GRAIN = null;
function* grain() {
  if (GRAIN) return GRAIN;
  const n = new TileNoise(77, 16, 6), g = new Float32Array(512 * 512);
  for (let j = 0, o = 0; j < 512; j++) {
    if (j % 6 === 0) yield;
    for (let i = 0; i < 512; i++, o++) g[o] = clamp01(0.5 + 0.62 * n.fbm(i / 512, j / 512));
  }
  return (GRAIN = g);
}

// The light on the tops of a wood, seen from afar: clumps of 20 to 50 m, one side of
// each in the sun, the dark between them. About 1; it repeats like the grain.
let CROWNS = null;
function* crowns() {
  if (CROWNS) return CROWNS;
  const N = 512, y = new Float32Array(N * N), out = new Float32Array(N * N), rnd = mulberry32(977);
  for (const [cell, r, high] of [[8, 6.2, 3.2], [4, 3.3, 1.9]]) {
    const n = N / cell, P = Float32Array.from({ length: n * n * 3 }, rnd);
    for (let j = 0, o = 0; j < N; j++) {
      if (j % 12 === 0) yield;
      for (let i = 0; i < N; i++, o++) {
        const ci = (i / cell) | 0, cj = (j / cell) | 0;
        let top = 0;
        for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
          const e = (((cj + q + n) % n) * n + ((ci + p + n) % n)) * 3, dx = i - (ci + p + P[e]) * cell, dz = j - (cj + q + P[e + 1]) * cell, R = r * (0.7 + 0.5 * P[e + 2]), t = 1 - (dx * dx + dz * dz) / (R * R);
          if (t > 0) top = Math.max(top, Math.sqrt(t) * (0.6 + 0.6 * P[e + 2]));
        }
        y[o] += top * high;
      }
    }
  }
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o++) {
    const gx = y[j * N + ((i + 1) & 511)] - y[j * N + ((i + 511) & 511)], gz = y[((j + 1) & 511) * N + i] - y[((j + 511) & 511) * N + i], ny = 1 / Math.sqrt(1 + 0.09 * (gx * gx + gz * gz));
    out[o] = 0.3 + 0.78 * Math.max(0, REF_DIR.y - 0.3 * (gx * REF_DIR.x + gz * REF_DIR.z)) * ny / REF_DIR.y * (0.5 + 0.16 * y[o]);
  }
  let mean = 0;
  for (const v of out) mean += v / (N * N);
  for (let o = 0; o < N * N; o++) out[o] /= mean;
  return (CROWNS = out);
}

// ------------------------------------------------------- what grows there ---
// Leaves (what they send back of the light): firs, broadleaves.
const FIR = [0.046, 0.06, 0.0205], LEAF = [0.084, 0.11, 0.024]; // (as the trees near the road are seen)

// One row of the land: albedo in r, g, b, matter in k (-1 rock, 0 open land, 1
// wood). Two ways to know it: the aerial photo, or a guess.

// The photo, cleaned: without the veil of the air under the plane (veil), the
// light of its own sun (lit: how much each slope got of it), the blue of its
// shades. A wood, then, is what stays dark.
// wt: how much of each point is water (from the map), or null.
function photoRow(px, o, C, veil, green, lit, ny, cut, rise, H, wt, r, g, b, k, wa, gr, go, gi, noise, cx, X, z) {
  const [vr, vg, vb] = veil;
  for (let c = 0; c < C; c++, o += 4) {
    let R = Math.max(0.001, LIN[px[o]] - vr), G = Math.max(0.0012, LIN[px[o + 1]] - vg), B = Math.max(0.0008, LIN[px[o + 2]] - vb);
    const h = H[c], n = gr[go + gi[c]] - 0.5, y = ny[c], top = h > 1800 ? Math.min(1, (h + n * 260 - 1800) / 350) : 0;
    let l = 0.3 * R + 0.59 * G + 0.11 * B;
    // in the shade of a mountain: dark, and as blue as the sky
    // (6e-3, 12e-3: in the dark the colours of the photo are only noise, in squares)
    const blue = B / (G + 6e-3), sh = clamp01((blue - 0.8) * 4) * clamp01(1.6 - l * 11), e = sh > 0 ? lerp(lit[c], Math.min(1.1, lit[c]), sh) : lit[c];
    const blind = clamp01((0.016 - l) * 150), dark = l * e * (1 + 1.1 * sh), red = (R - G) / (G + 12e-3);
    if (sh > 0) {
      const v = 1 + 2 * sh;
      R *= v;
      G *= v;
      B *= v * lerp(1, 0.66, sh);
    }
    // (as bright as the near tiles make it: see TONE in ground.js)
    R *= 1.28 * e;
    G *= 1.28 * e;
    B *= 1.28 * e;
    l = 0.3 * R + 0.59 * G + 0.11 * B;
    const sat = (G - 0.5 * (R + B)) / (G + 12e-3);
    // (still water: flat and blue)
    const wet = Math.max(wt ? wt[c] * clamp01((y - 0.975) * 80) : 0, y > 0.985 ? clamp01((blue - 0.86) * 8) * clamp01((-red - 0.16) * 9) : 0);
    let w = clamp01((0.074 - dark - 0.02 * clamp01((sat - 0.26) * 9)) / 0.024 + n * 0.7) * clamp01((0.12 + 0.7 * sh + blind - red) * 8) * (1 - top) * (1 - wet);
    // (a steep face that is dark, and not green: rock)
    // (in a deep shade the photo cannot tell, its colours are noise (blind): a wood, unless
    // it is a real cliff)
    const wall = clamp01((0.72 - y + n * 0.12) * 6) * (1 - Math.max(sh, blind) * clamp01((y - 0.42) * 7));
    if (wall > 0) w *= 1 - wall * clamp01((0.24 - sat) * 9);
    // bare rock: grey, and not flat (a road, a village); or too steep for a tree
    let q = clamp01((0.22 - sat) * 7) * clamp01((l - 0.09) * 12) * clamp01((0.95 - y + n * 0.06) * 10) + clamp01((0.62 - y + n * 0.14) * 7) * clamp01((0.34 - sat + 0.4 * top) * 5);
    // (nor does anything grow above 2700 m)
    // (where it is green and steep, the rock shows between the grass)
    q = Math.max(clamp01(q), clamp01((h + n * 300 - 2500) / 400), 0.42 * wall) * (1 - w);
    // a town: flat and grey. From afar, its trees hide half of it
    const town = y > 0.955 && h < 1650 ? clamp01((1650 - h) / 150) * clamp01((y - 0.955) * 40) * clamp01((0.17 - sat) * 8) * clamp01((l - 0.05) * 20) * clamp01((0.2 - red) * 10) * (1 - w) * (1 - q) * (1 - wet) * (1 - top) : 0;
    // snow: bright, up there, neither red nor green
    const white = l > 0.16 ? top * clamp01((l - 0.62 + 0.3 * clamp01((blue - 0.98) * 8) + 0.35 * clamp01((h - 2700) / 800)) * 6) * clamp01((0.12 - red) * 12) : 0;
    const mauve = clamp01((B / (G + 6e-3) - 0.9) * 7) * (1 - wet) * (1 - w) * (1 - white);
    if (mauve > 0 && l < 0.4) {
      // (what is left of the blue of a shade)
      R = lerp(R, l * 1.03, mauve);
      G = lerp(G, l * 1.02, mauve);
      B = lerp(B, l * 0.8, mauve);
    }
    if (town > 0) {
      const t = town * (0.6 + n * 0.5);
      R = lerp(R, 0.092, t);
      G = lerp(G, 0.105, t);
      B = lerp(B, 0.052, t);
      l = lerp(l, 0.095, t);
    }
    if (w > 0) {
      // (its tone: a part of the photo's, on what leaves are)
      const f = clamp01((h - 500) / 900 + (0.04 - dark) * 12 + n * 0.9) * 0.4 + 0.6 * firsAt(noise, cx + X[c], z, h), v = (0.5 + 14 * Math.min(dark, 0.055)) * (1 + 0.27 * toneAt(noise, cx + X[c], z)), t = 0.88 * w;
      R = lerp(R, lerp(LEAF[0], FIR[0], f) * v, t);
      G = lerp(G, lerp(LEAF[1], FIR[1], f) * v, t);
      B = lerp(B, lerp(LEAF[2], FIR[2], f) * v, t);
    } else if (q < 1 && sat > 0) {
      // (grass is neither blue nor mint)
      const t = (1 - q) * clamp01(sat * 7) * (1 - wet) * clamp01(2.2 - l * 5);
      B = lerp(B, Math.min(B, 0.4 * G + 0.08 * R), t);
      R = lerp(R, Math.max(R, 0.78 * G), t);
    } else if (red > 0) {
      // (nor is the earth of a field pink)
      const t = 0.8 * (1 - q) * clamp01(red * 7);
      G = lerp(G, Math.max(G, 0.75 * R), t);
      B = lerp(B, Math.min(B, 0.5 * R), t);
    }
    if (q > 0) {
      // (its veins, not the red or the blue that is left in a shade)
      const t = q * lerp(0.95, 0.5, clamp01((l - 0.07) * 12));
      R = lerp(R, l * 1.05, t);
      G = lerp(G, l * 1.01, t);
      B = lerp(B, l * 0.88, t);
    }
    if (l > 0.16) {
      // what is bright in the photo is not white, it was in full sun; the snow is
      const d = lerp(1 / (1 + 2 * (l - 0.16)), 0.76 / Math.max(l, 0.3), white), v = 0.85 * white;
      R = lerp(R * d, l * d, v);
      G = lerp(G * d, l * d * 1.01, v);
      B = lerp(B * d, l * d * 1.03, v);
    } else if (q > 0) {
      // (rock in a shade that nothing cleared)
      const u = lerp(1, Math.min(2.6, 0.16 / (l + 0.02)), 0.75 * q);
      R *= u;
      G *= u;
      B *= u;
    }
    if (l < 0.06 && wet < 0.5) {
      // (and nothing dark is purple)
      R = Math.min(R, 1.02 * G);
      B = Math.min(B, 0.86 * G);
    }
    // above the woods the photo is a wash of pale greens and pinks: what is rock, what is
    // scree and what is grass have their own colour there, and a limit that one can see.
    // Rock in beds, on the ribs and the steep faces; scree under it, in the gullies;
    // grass where it is less steep. The photo says how green it is, and how bright.
    const alp = clamp01((h + n * 240 - 1250) / 220) * (1 - w) * (1 - wet) * (1 - white) * (1 - town);
    if (alp > 0) {
      const s = cut[c], bed = gr[((((h / 3.1 + 0.02 * c) | 0) & 511) * 512 + (((gi[c] >> 2) + 97) & 511))] - 0.5, tooth = gr[((go >> 9) * 3 % 512) * 512 + ((gi[c] * 3) & 511)] - 0.5;
      const at = Math.max(0, Math.min(9.99, (h - 1200) / 300)), mid = lerp(green[at | 0], green[(at | 0) + 1], at % 1) - 0.045;
      const bare = (mid - sat) * 5 + (0.8 - s) * 3.2 + Math.max(-0.35, Math.min(0.35, rise[c] * 0.02)) + bed * 1.1 + n * 0.8 + tooth * 0.5;
      const rk = clamp01(0.5 + bare * 9), sc = (1 - rk) * clamp01(0.5 + ((mid + 0.01 - sat) * 6 + (0.88 - s) * 4 - rise[c] * 0.03 + n * 0.9) * 7), v = alp * 0.92;
      const b1 = Math.max(0.15, Math.min(0.34, 0.12 + 0.48 * l)) * (0.86 + 1.1 * bed + 0.8 * tooth), b2 = Math.max(0.19, Math.min(0.34, 0.16 + 0.45 * l)) * (1 + 0.5 * tooth), b3 = Math.max(0.07, Math.min(0.17, 0.045 + 0.36 * l)) * (1 + 0.7 * tooth + 0.5 * n);
      // (dry and brown, or green)
      const gr1 = 1 - rk - sc, wet1 = clamp01((sat - 0.03) * 6);
      R = lerp(R, rk * b1 * 1.03 + sc * b2 * 1.05 + gr1 * b3 * lerp(1.1, 0.84, wet1), v);
      G = lerp(G, rk * b1 + sc * b2 + gr1 * b3, v);
      B = lerp(B, rk * b1 * 0.9 + sc * b2 * 0.88 + gr1 * b3 * lerp(0.6, 0.36, wet1), v);
      q = lerp(q, Math.max(rk, 0.35 * sc), v);
    }
    // (nothing is black)
    const up = (l < 0.03 ? Math.sqrt(0.03 / (l + 1e-3)) : 1) * (1 - 0.18 * q * (1 - white));
    r[c] = R * up;
    g[c] = G * up;
    b[c] = B * up;
    wa[c] = wet;
    k[c] = w > q || town > 0.1 ? Math.max(w, town * clamp01(0.5 + n * 1.5)) : -q * (1 - white);
  }
}

// Where the sun of the photo was, that is on which slopes the photo is bright
// (the log of its light, as a plane over the slopes: east, south); its veil: the darkest
// that is seen in each colour; and how green it is above the woods (green: every 300 m
// from 1200 m on, the middle value there: a pasture is pale at 2600 m, or in the south).
function* photoSun(L, read, cols) {
  const G = L[0], C = PIC, { X } = cols, low = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)], high = [], sea = L[0].sea || 0;
  let n = 0, all = 0, sx = 0, sz = 0, sl = 0, xx = 0, zz = 0, xz = 0, xl = 0, zl = 0;
  for (let j = 7, t = 0; j < C; j += 13, t++) {
    if (t % 4 === 0) yield;
    const px = read(j, 1), b = Math.round((X[j] + G.h) / G.s);
    if (b < 1 || b >= G.n) continue;
    for (let i = 7; i < C; i += 13) {
      const a = Math.round((X[i] + G.h) / G.s), o = i * 4;
      if (a < 1 || a >= G.n) continue;
      all++;
      for (let e = 0; e < 3; e++) low[e][px[o + e]]++;
      const l = 0.3 * LIN[px[o]] + 0.59 * LIN[px[o + 1]] + 0.11 * LIN[px[o + 2]];
      if (l > 0.5) continue; // (snow)
      const top = G.H[b * G.W + a] - sea - 1200;
      if (top > 0) high.push(Math.min(9, (top / 300) | 0), LIN[px[o]], LIN[px[o + 1]], LIN[px[o + 2]]);
      const q = b * G.W + a, ny = G.F[4][q], x = ((G.H[q - 1] - G.H[q + 1]) / (2 * G.s)) * ny, z = ((G.H[q - G.W] - G.H[q + G.W]) / (2 * G.s)) * ny, v = Math.log(l + 0.01);
      n++;
      sx += x;
      sz += z;
      sl += v;
      xx += x * x;
      zz += z * z;
      xz += x * z;
      xl += x * v;
      zl += z * v;
    }
  }
  const veil = low.map((d) => {
    let s = 0, i = 0;
    while (i < 60 && (s += d[i]) < all * 0.01) i++;
    return Math.max(0, LIN[i] - 0.006);
  });
  // (the green in it is that of the trees, not of the air)
  veil[1] = Math.min(veil[1], 0.55 * (veil[0] + veil[2]));
  const bins = Array.from({ length: 10 }, () => []), green = new Float32Array(11).fill(-1);
  for (let k = 0; k < high.length; k += 4) {
    const g = 1.28 * (high[k + 2] - veil[1]), m = 0.64 * (high[k + 1] - veil[0] + high[k + 3] - veil[2]);
    if (g > 0.07) bins[high[k]].push((g - m) / (g + 0.012));
  }
  // (too few points to tell: as in the one below)
  bins.forEach((v, k) => (green[k] = v.length > 40 ? v.sort((a, b) => a - b)[v.length >> 1] : k ? green[k - 1] : 0.2));
  green[10] = green[9];
  if (n < 500) return { sun: [0, 0], veil, green };
  xx = xx / n - (sx / n) ** 2 + 2e-3;
  zz = zz / n - (sz / n) ** 2 + 2e-3;
  xz = xz / n - (sx * sz) / (n * n);
  xl = xl / n - (sx * sl) / (n * n);
  zl = zl / n - (sz * sl) / (n * n);
  const d = xx * zz - xz * xz;
  return { sun: [(xl * zz - zl * xz) / d, (zl * xx - xl * xz) / d], veil, green };
}

// ------------------------------------------------------------- the fields ---
// Fields, 2 km that repeat: blocks of parallel strips, each block its own way.
// id: which field; edge: metres to its border.
const LOTS = 512, LOT_M = 2000;
let lots = null;
function* makeLots() {
  if (lots) return lots;
  const rnd = mulberry32(4711), Q = 5, id = new Uint8Array(LOTS * LOTS), edge = new Uint8Array(LOTS * LOTS), m = LOT_M / LOTS, cell = LOT_M / Q;
  const bend = new TileNoise(5, 6, 3), bend2 = new TileNoise(6, 6, 3), blocks = [];
  for (let k = 0; k < Q * Q; k++) {
    const a = rnd() * Math.PI, cut = (lo, hi) => {
      const o = [-900];
      while (o[o.length - 1] < 900) o.push(o[o.length - 1] + lo + (hi - lo) * rnd());
      return o;
    };
    const thin = rnd() < 0.45;
    blocks.push({ x: rnd(), z: rnd(), c: Math.cos(a), s: Math.sin(a), u: thin ? cut(38, 90) : cut(80, 190), v: thin ? cut(190, 420) : cut(110, 260), seed: (rnd() * 1e9) | 0 });
  }
  const find = (L, t) => {
    let a = 0, b = L.length - 1;
    while (b - a > 1) {
      const c = (a + b) >> 1;
      if (L[c] <= t) a = c;
      else b = c;
    }
    return a;
  };
  for (let j = 0, o = 0; j < LOTS; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < LOTS; i++, o++) {
      const x = (i + 0.5) * m + 34 * bend.fbm(i / LOTS, j / LOTS), z = (j + 0.5) * m + 34 * bend2.fbm(i / LOTS, j / LOTS), ci = Math.floor(x / cell), cj = Math.floor(z / cell);
      let d1 = 1e9, d2 = 1e9, B = null, bx = 0, bz = 0;
      for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
        const c = blocks[((cj + q + Q) % Q) * Q + ((ci + p + Q) % Q)], ex = x - (ci + p + c.x) * cell, ez = z - (cj + q + c.z) * cell, d = Math.hypot(ex, ez);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          B = c;
          bx = ex;
          bz = ez;
        } else if (d < d2) d2 = d;
      }
      const u = bx * B.c + bz * B.s, v = bz * B.c - bx * B.s, a = find(B.u, u), b = find(B.v, v + (a % 3) * 47);
      const w = v + (a % 3) * 47, e = Math.min(u - B.u[a], B.u[a + 1] - u, w - B.v[b], B.v[b + 1] - w, (d2 - d1) * 0.5);
      id[o] = (Math.imul(B.seed + a * 7919 + b * 104729, 2654435761) >>> 24) & 255;
      edge[o] = Math.max(0, Math.min(255, e * 8));
    }
  }
  return (lots = { id, edge });
}
// What is grown (albedo): pastures, hay, mown grass, wheat, stubble, earth, maize.
const CROPS = [
  [0.086, 0.122, 0.036], [0.1, 0.13, 0.04], [0.118, 0.138, 0.046], [0.142, 0.15, 0.058], [0.07, 0.11, 0.03],
  [0.185, 0.17, 0.075], [0.27, 0.212, 0.098], [0.232, 0.185, 0.095], [0.165, 0.122, 0.08], [0.055, 0.092, 0.026],
];
const cropOf = (id, farm) => {
  // (up the hill: only grass)
  const v = ((id * 37) & 255) / 255;
  return v < 1 - 0.62 * farm ? ((id * 11) & 255) % 5 : 5 + (((id * 23) & 255) % 5);
};

// What an invented land is made of at each point of the relief: how much it
// wants to be a wood, to be farmed (the woods where the tiles have theirs).
function* guess(field, G, cx, cz) {
  const { W, h, s, H } = G, wood = new Float32Array(W * W), farm = new Float32Array(W * W), n = field.noise, ny = G.F[4];
  const every = Math.max(1, Math.round(2400 / W));
  for (let b = 0, o = 0; b < W; b++) {
    if (b % every === 0) yield;
    for (let a = 0; a < W; a++, o++) {
      const x = cx - h + a * s, z = cz - h + b * s, y = H[o], f = n.fbm(x / 650, z / 650, 2), v = n.noise(x / 210 + 5, z / 210 - 3);
      const steep = clamp01((0.965 - ny[o]) * 9);
      const lone = smoothstep(field.treeLine + 60, field.treeLine - 260, y + v * 130);
      wood[o] = (f + 0.16 * v + 0.55 * steep + 0.02) * lone - (1 - lone) * 0.6;
      farm[o] = (1 - steep) * smoothstep(1250, 780, y + v * 120);
    }
  }
  G.wood = wood;
  G.farm = farm;
}

// sown(x, z): what the tiles near the rider sow there, [r, g, b, metres to the border]
// or null, when they know it: the same fields then, as far as the tiles go.
const SOWN = 2700;
function guessRow(X, z, C, cx, cz, field, ny, H, sun, wd, fm, r, g, b, k, gr, L, sown) {
  const wz = cz + z, gz = ((Math.floor(wz / 9) % 512) + 512) % 512, gz2 = ((Math.floor(wz / 2.9) % 512) + 512) % 512, m = LOTS / LOT_M;
  const snowL = field.snowLine, treeL = field.treeLine;
  for (let c = 0; c < C; c++) {
    const wx = cx + X[c], n1 = gr[gz * 512 + (Math.floor(wx / 9) & 511)], n2 = gr[gz2 * 512 + (Math.floor(wx / 2.9) & 511)], h = H[c], y = ny[c];
    let w = clamp01((wd[c] + (n1 - 0.5) * 0.42 + (n2 - 0.5) * 0.2) * 13), q = 0, R, G, B;
    const alp = smoothstep(treeL - 500, treeL + 100, h + (n1 - 0.5) * 300);
    // (bushes, a tree on its own)
    if (w < 0.7 && h < treeL + 60) w = Math.max(w, clamp01((n2 + 0.35 * n1 - 0.93) * 8) * 0.7);
    // grass: greener and drier patches, brown up in the mountains
    const dry = clamp01(0.5 + (n1 - 0.5) * 1.9 + (n2 - 0.5) * 0.6), t = 0.86 + 0.28 * n2;
    R = lerp(lerp(0.09, 0.148, dry), 0.158, alp) * t;
    G = lerp(lerp(0.126, 0.148, dry), 0.146, alp) * t;
    B = lerp(lerp(0.038, 0.056, dry), 0.066, alp) * t;
    const f = fm[c];
    if (sown && Math.max(Math.abs(X[c]), Math.abs(z)) < SOWN + 300 * n1) {
      const p = y > 0.97 && h < 1500 ? sown(wx, wz) : null;
      if (p) {
        // (a crop, and no tree in it; its border is grass)
        const a = clamp01(p[3] * 0.4), v = 0.86 + 0.28 * n2;
        R = lerp(R, p[0] * v, a);
        G = lerp(G, p[1] * v, a);
        B = lerp(B, p[2] * v, a);
        w *= 1 - a;
      }
    } else if (f > 0.02) {
      const li = ((Math.floor(wx * m) % LOTS) + LOTS) % LOTS, lj = ((Math.floor(wz * m) % LOTS) + LOTS) % LOTS, o = lj * LOTS + li;
      const id = L.id[o] ^ ((Math.imul(Math.floor((wx * m) / LOTS) * 31 + Math.floor((wz * m) / LOTS) * 17, 97) & 63) << 1), e = L.edge[o] / 8, p = CROPS[cropOf(id, f)], a = clamp01(f * 2.2 - 0.3 + (n1 - 0.5)) * 0.92, v = (0.82 + 0.36 * n2) * (0.9 + ((id & 15) / 15) * 0.2);
      R = lerp(R, p[0] * v, a);
      G = lerp(G, p[1] * v, a);
      B = lerp(B, p[2] * v, a);
      // hedges along some of the borders, with gaps; a lone tree here and there
      const hedge = (id & 3) !== 0 ? clamp01((5.2 - e) * 0.45) * clamp01((n1 + n2 - 0.62) * 5) : 0;
      if (e < 4 && hedge < 0.4) {
        R = lerp(R, 0.15, 0.35 * a);
        G = lerp(G, 0.142, 0.35 * a);
        B = lerp(B, 0.065, 0.35 * a);
      }
      w = Math.max(w, hedge * 0.85 * clamp01(f * 3));
    }
    // rock: up there on the steepest faces, screes under it; where trees grow they hold
    // on to them, but for a few ledges
    if (y < 0.8 && alp < 1) w = Math.max(w, clamp01((0.8 - y) * 9 + (n1 - 0.5) * 0.8) * (1 - alp));
    const bed = y < 0.92 ? gr[(Math.round(h / 1.4 + 0.02 * wx) & 511) * 512 + (Math.round((wx + 1.4 * wz) / 16) & 511)] - 0.5 : 0;
    q = clamp01((0.38 + 0.435 * alp - y + (n1 - 0.5) * 0.24 + (n2 - 0.5) * 0.5 + bed * 0.3) * 22);
    if (q > 0) {
      const trees = h < treeL - 100 ? clamp01((gr[(Math.floor(wz / 0.9) & 511) * 512 + (Math.floor((wx + 0.3 * wz) / 0.9) & 511)] - 0.5 + (n1 - 0.5) * 0.35) * 16) : 0;
      q *= 1 - trees;
      w = Math.max(w, trees) * (1 - q);
    }
    const scree = clamp01((0.9 - y + (n1 - 0.5) * 0.2) * 7) * alp * (1 - q);
    if (scree > 0) {
      const v = 0.9 + 0.2 * n2;
      R = lerp(R, 0.3 * v, scree);
      G = lerp(G, 0.285 * v, scree);
      B = lerp(B, 0.255 * v, scree);
    }
    if (q > 0) {
      const v = 0.78 + 0.44 * n1;
      // (weathered where trees grow)
      R = lerp(R, lerp(0.232, 0.272, alp) * v, q);
      G = lerp(G, lerp(0.236, 0.27, alp) * v, q);
      B = lerp(B, lerp(0.198, 0.235, alp) * v, q);
    }
    if (w > 0) {
      const u = clamp01((h - 560) / 700 + (n1 - 0.5) * 1.5), v = 0.86 + 0.28 * n2;
      R = lerp(R, lerp(LEAF[0], FIR[0], u) * v, w);
      G = lerp(G, lerp(LEAF[1], FIR[1], u) * v, w);
      B = lerp(B, lerp(LEAF[2], FIR[2], u) * v, w);
    }
    // snow: longer in the shade
    const snow = clamp01((h - snowL + 330 - sun[c] * 380 + (n1 - 0.5) * 420 + (n2 - 0.5) * 160) / 90) * clamp01((y - 0.62) * 9);
    if (snow > 0) {
      R = lerp(R, 0.78, snow);
      G = lerp(G, 0.82, snow);
      B = lerp(B, 0.87, snow);
      q *= 1 - snow;
      w *= 1 - snow;
    }
    r[c] = R;
    g[c] = G;
    b[c] = B;
    k[c] = w > q ? w : -q;
  }
}

// --------------------------------------------------------------- the snow ---
// On the road of a high pass, the snow that lies around the rider (ground.js: in the
// hollows and on the north faces from 2300 m on, nearly everywhere above 3000 m) goes on
// as far as one sees: the same banks, at the same places. Elsewhere the photo has it.
const PASS = 2000; // (m: a route that goes higher)
const SNOW = [0.793, 0.801, 0.817], BLUE = [0.91, 0.98, 1.09], DEEP = [0.73, 0.94, 1.2]; // (as ground.js: the snow; in the shade; in that of a mountain)
const FOLD = Math.atan2(0.6, 0.8); // (the wind that made its folds: where it blows to, from the east toward the south)
// The two noises that its banks follow (red and green of noiseTexture in ground.js), and
// its folds: how much they lean along the wind and across it. They repeat.
let DRIFT = null;
function* drifts() {
  if (DRIFT) return DRIFT;
  const N = 256, f = new TileNoise(31, 8, 5), g = new TileNoise(32, 8, 4), w = new TileNoise(58, 6, 2), v = new TileNoise(59, 11, 3), red = new Float32Array(N * N), green = new Float32Array(N * N), h = new Float32Array(N * N), along = new Float32Array(N * N), across = new Float32Array(N * N);
  for (let j = 0, o = 0; j < N; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < N; i++, o++) {
      const x = i / N, y = j / N;
      red[o] = 0.5 * f.fbm(x, y);
      green[o] = 0.5 * g.fbm(x, y);
      // (gentle where the wind comes from, steep behind: the top leans over)
      const a = w.fbm(x, y), b = w.fbm(x + 0.045 * a, y + 0.01 * a);
      h[o] = w.fbm(x + 0.05 * b, y) + 0.3 * v.fbm(x + 0.02 * b, y);
    }
  }
  // (the ribs and the gullies of the high faces: sharp crests, 30 to 200 m apart; 5 m a point)
  const e = new TileNoise(71, 9, 3), d = new TileNoise(72, 22, 2), t = new TileNoise(74, 48, 2), k = new TileNoise(73, 5, 2), rib = new Float32Array(N * N * 4), ribX = new Float32Array(N * N * 4), ribZ = new Float32Array(N * N * 4), M = 2 * N, crest = (v) => (1 - Math.min(1, Math.abs(v) * 2.6)) ** 2;
  for (let j = 0, o = 0; j < M; j++) {
    if (j % 6 === 0) yield;
    for (let i = 0; i < M; i++, o++) {
      const x = i / M, y = j / M, a = x + 0.05 * k.fbm(x, y), b = y + 0.05 * k.fbm(x + 0.37, y + 0.61), r1 = crest(e.fbm(a, b));
      rib[o] = 0.55 * r1 + 0.27 * crest(d.fbm(a, b)) * (0.4 + 0.6 * r1) + 0.18 * crest(t.fbm(a, b));
    }
  }
  for (let j = 0, o = 0; j < M; j++) for (let i = 0; i < M; i++, o++) {
    ribX[o] = rib[j * M + ((i + 1) & (M - 1))] - rib[j * M + ((i - 1) & (M - 1))];
    ribZ[o] = rib[((j + 1) & (M - 1)) * M + i] - rib[((j - 1) & (M - 1)) * M + i];
  }
  const m = N - 1;
  for (let j = 0, o = 0; j < N; j++) for (let i = 0; i < N; i++, o++) {
    along[o] = (h[j * N + ((i + 1) & m)] - h[j * N + ((i - 1) & m)]) * 4;
    across[o] = (h[((j + 1) & m) * N + i] - h[((j - 1) & m) * N + i]) * 4;
  }
  return (DRIFT = { red, green, along, across, rib, ribX, ribZ });
}

// ------------------------------------------------------------ the picture ---
// Paints the picture of the land (a job, see slices.js). read(y, rows): the
// photo (RGBA bytes), or null: an invented land.
export function* paint(field, L, cx, cz, knots, read, sown = null) {
  const C = PIC, out = new Uint8Array(C * C * 4), cols = columns(L, knots, C), { X, level, at } = cols, gr = yield* grain(), cr = yield* crowns(), pass = field.route && field.route.stats.maxEle > PASS, high = !!read, dr = high ? yield* drifts() : null;
  // (the noises go with the ground, not with the picture: when it is made again
  // further on, nothing moves)
  const u = knots === INVENTED ? 4.7 : (2 * L[L.length - 1].h) / C, gi = Int32Array.from(X, (x) => Math.round((cx + x) / u) & 511), gj = Int32Array.from(X, (z) => Math.round((cz + z) / u) & 511);
  let fieldsMap = null, veil = null, green = null;
  if (!read) {
    fieldsMap = yield* makeLots();
    for (const G of L) yield* guess(field, G, cx, cz);
  } else {
    // (what the sun of the photo gave to each slope)
    L[0].sea = field.sea;
    const was = yield* photoSun(L, read, cols), [ex, ez] = was.sun;
    // (the darkest of a coarse photo is not as dark: it was mixed with what is beside it)
    green = was.green;
    veil = was.veil.map((v) => v * (u > 15 ? 0.8 : 1));
    for (const G of L) {
      const ny = G.F[4], e = (G.lit = new Float32Array(G.W * G.W)), H = G.H, W = G.W;
      for (let b = 0; b < W; b++) {
        if (b % 30 === 0) yield;
        const dn = Math.min(W - 1, b + 1) * W, up = Math.max(0, b - 1) * W;
        for (let a = 0; a < W; a++) {
          const o = b * W + a, z = ((H[up + a] - H[dn + a]) / (2 * G.s)) * ny[o], x = ((H[b * W + Math.max(0, a - 1)] - H[b * W + Math.min(W - 1, a + 1)]) / (2 * G.s)) * ny[o];
          e[o] = Math.exp(-Math.max(-0.9, Math.min(0.6, 0.85 * (ex * x + ez * z))));
        }
      }
    }
  }
  // (which way the wide slope goes down)
  if (high) for (const G of L) {
    const dx = (G.downX = new Float32Array(G.W * G.W)), dz = (G.downZ = new Float32Array(G.W * G.W)), { A, W } = G;
    for (let b = 0, o = 0; b < W; b++) {
      if (b % 60 === 0) yield;
      const dn = Math.min(W - 1, b + 1) * W, up = Math.max(0, b - 1) * W;
      for (let a = 0; a < W; a++, o++) {
        dx[o] = (A[b * W + Math.max(0, a - 1)] - A[b * W + Math.min(W - 1, a + 1)]) / (2 * G.s);
        dz[o] = (A[up + a] - A[dn + a]) / (2 * G.s);
      }
    }
  }
  if (pass) for (const G of L) {
    const e = (G.north = new Float32Array(G.W * G.W)), { H, W } = G;
    for (let b = 0, o = 0; b < W; b++) {
      if (b % 60 === 0) yield;
      const dn = Math.min(W - 1, b + 1) * W, up = Math.max(0, b - 1) * W;
      for (let a = 0; a < W; a++, o++) e[o] = Math.max(0, ((H[dn + a] - H[up + a]) / (2 * G.s)) * G.F[4][o]);
    }
  }
  const K = L.map((G) => {
    const src = read ? [...G.F, G.lit] : [...G.F, G.wood, G.farm];
    if (high) src.push(G.downX, G.downZ);
    if (pass) src.push(G.north);
    return { src, row: src.map(() => new Float32Array(G.W)) };
  });
  const F = Array.from({ length: NF + 4 }, () => new Float32Array(C));
  const geo = field.geo, water = read && geo.water && geo.water.length ? new Float32Array(C) : null;
  // rows ahead: the shadows of the woods, and their small holes (see close)
  const AH = 5, RW = AH + 5, ring = Array.from({ length: RW }, () => ({ r: new Float32Array(C), g: new Float32Array(C), b: new Float32Array(C), k: new Float32Array(C), w: new Float32Array(C), y: new Float32Array(C), h: new Float32Array(C), s: high ? new Float32Array(C) : null, a: high ? new Float32Array(C) : null, u: high ? [0, 1, 2].map(() => new Float32Array(C)) : null, l: [0, 1, 2, 3, 6].map(() => new Float32Array(C)) }));
  // On a steep face each point of the photo is drawn out into a streak: the rock there
  // takes the colour of the rock around it, 60 m or so (Q: its sum, row after row, for
  // every other point), and its own relief from its drawing.
  const near = Math.min(0.5, u / 62), near2 = Math.min(0.5, u / 31), half = C >> 1, Q = read ? [0, 1, 2, 3].map(() => new Float32Array(half)) : null, T = read ? new Float32Array(half) : null;
  let still = 0; // (rows since the last rock: what is left of it, then nothing to do)
  const blend = (O) => {
    const { k } = O, src = [O.r, O.g, O.b];
    if (k.some((v) => v < 0)) still = 60;
    else if (--still < 0) return;
    for (let q = 0; q < 4; q++) {
      const A = Q[q], S = src[q];
      let v = 0;
      for (let a = 0, c = 0; a < half; a++, c += 2) {
        const w = k[c] < 0 ? -k[c] : 0;
        T[a] = v += ((S ? w * S[c] : w) - v) * near2;
      }
      for (let a = half - 1; a >= 0; a--) {
        v += (T[a] - v) * near2;
        A[a] += (v - A[a]) * near;
      }
    }
  };
  // The snow of one row: how much of each point it covers. Near the road the very banks of
  // ground.js; from 600 m to 1500 m away, more and more, those of the relief: it fills the
  // hollows and lies on the gentle slopes.
  const was = high ? new Float32Array(C).fill(-1e4) : null;
  // (the ribs at a place: laid down the slope, in one of 8 directions, or between two)
  const ribs = (O, c, x, z, gx, gz) => {
    const turn = Math.atan2(gz, gx) * (4 / Math.PI) + 8, k = Math.floor(turn + 0.5), g = turn - k, both = Math.min(1, (0.5 - Math.abs(g)) * 5), [U, VX, VZ] = O.u;
    let h = 0, hx = 0, hz = 0;
    for (let e = 0; e < 2; e++) {
      const w = e ? 0.5 - 0.5 * both : 0.5 + 0.5 * both;
      if (w <= 0) break;
      const q = ((e ? k + (g > 0 ? 1 : 7) : k) & 7) * (Math.PI / 4), dx = Math.cos(q), dz = Math.sin(q), i = ((Math.round((z * dx + x * dz * -1) / 5 + 37 * q) & 511) << 0) + ((Math.round((x * dx + z * dz) / 13) & 511) << 9), a = dr.ribX[i], b = dr.ribZ[i] / 2.6;
      h += w * dr.rib[i];
      hx += w * (b * dx - a * dz);
      hz += w * (b * dz + a * dx);
    }
    VX[c] = hx;
    VZ[c] = hz;
    return (U[c] = h);
  };
  const whiten = (O, z) => {
    const { s, r, g, b, k } = O, H = F[5], DX = F[NF + 1], DZ = F[NF + 2], N = pass ? F[NF + 3] : null, sea = field.sea || 0, wz = cz + z, at = (v, m, o) => Math.floor((v / m + o) * 256) & 255;
    const z1 = at(wz, 410, 0.4) * 256, z2 = at(wz, 50, 0) * 256, z3 = at(wz, 170, 0.2) * 256, gz = (Math.round(wz / 5) & 511) * 512;
    let before = -1e4;
    for (let c = 0; c < C; c++) {
      s[c] = 0;
      const h = H[c];
      if (!pass) {
        // (elsewhere the photo knows where it lies)
        if (h < 2300) continue;
        const q = clamp01((Math.min(r[c], g[c], b[c]) - 0.45) * 7) * clamp01((h - 2300) / 150) * (1 - Math.max(0, k[c]));
        if (q <= 0) continue;
        s[c] = q;
        O.a[c] = 1;
        ribs(O, c, cx + X[c], wz, DX[c], DZ[c]);
        r[c] = lerp(r[c], SNOW[0], 0.8 * q);
        g[c] = lerp(g[c], SNOW[1], 0.8 * q);
        b[c] = lerp(b[c], SNOW[2], 0.8 * q);
        k[c] *= 1 - q;
        continue;
      }
      if (h < 1850) {
        was[c] = before = -1e4;
        continue;
      }
      const x = cx + X[c], away = smoothstep(600, 1500, field.routeDistance(x, wz)), out1 = Math.max(-25, Math.min(25, F[8][c])), few = 1 - 0.6 * away;
      const left = h + sea * (1 - away) - 3010 + 900 * N[c] + few * (760 * dr.green[z1 + at(x, 410, 0.4)] + 500 * dr.red[z3 + at(x, 170, 0.2)]) + 50 * dr.red[z2 + at(x, 50, 0)] + away * (700 * (F[7][c] - 0.8) + 0.9 * Math.max(0, h - 2450) - 12 * out1);
      const lx = before > -1e4 ? left - before : 0, lz = was[c] > -1e4 ? left - was[c] : 0;
      was[c] = before = left;
      // (its border, one point wide; and what the photo has)
      const white = clamp01((Math.min(r[c], g[c], b[c]) - 0.5) * 8);
      let q = Math.max(clamp01(0.5 + left / Math.max(30, Math.sqrt(lx * lx + lz * lz))) * clamp01((h - 1900) / 50), white);
      if (q <= 0) continue;
      // (rock comes through on the steep ribs, and only there, in thin broken lines)
      const n = gr[gz + (Math.round(x / 5) & 511)] - 0.5, bed = gr[((Math.round(h / 3 + 0.02 * x) & 511) * 512) + (Math.round((x + 1.4 * wz) / 11) & 511)] - 0.5;
      const crest = Math.max(-8, Math.min(14, out1)), bare = lerp(0.67 + 0.014 * crest, 0.52 + 0.016 * crest + 1.15 * (ribs(O, c, x, wz, DX[c], DZ[c]) - 0.4), away), some = lerp(0.34, 0.24, away);
      q *= 1 - clamp01((bare - 0.13 * clamp01(left / 350) - F[7][c] + some * (n + bed)) * 8);
      q *= 1 - Math.max(0, k[c]);
      s[c] = q;
      O.a[c] = away;
      r[c] = lerp(r[c], SNOW[0], q);
      g[c] = lerp(g[c], SNOW[1], q);
      b[c] = lerp(b[c], SNOW[2], q);
      k[c] *= 1 - q;
    }
  };
  let strip = null, s0 = 0, made = 0;
  const STRIP = 32;
  const make = (y) => {
    const O = ring[y % RW], z = X[y], lz = level[y];
    for (let q = lz; q < L.length; q++) rowOf(L[q], z, K[q].src, K[q].row);
    for (let q = 0; q < K[0].src.length; q++) {
      const T = F[q];
      for (let c = 0; c < C; c++) {
        const lv = level[c] > lz ? level[c] : lz, A = at[lv], R = K[lv].row[q], i = A.i[c];
        T[c] = R[i] + (R[i + 1] - R[i]) * A.t[c];
      }
    }
    if (field.sea) for (let c = 0; c < C; c++) F[5][c] -= field.sea; // (the true altitude)
    for (let q = 0; q < 4; q++) O.l[q].set(F[q]);
    O.l[4].set(F[6]);
    // (the map also has the glaciers among its rivers: up there the photo knows better)
    if (water) for (let c = 0; c < C; c++) water[c] = F[5][c] > 2300 ? 0 : clamp01((geo.waterAt(cx + X[c], cz + z) - 0.8) * 5); // (not on its banks)
    if (read) {
      photoRow(strip, (y - s0) * C * 4, C, veil, green, F[NF], F[4], F[7], F[8], F[5], water, O.r, O.g, O.b, O.k, O.w, gr, gj[y] * 512, gi, field.noise, cx, X, cz + z);
      O.y.set(F[4]);
      O.h.set(F[5]);
      blend(O);
    }
    else guessRow(X, z, C, cx, cz, field, F[4], F[5], F[3], F[NF], F[NF + 1], O.r, O.g, O.b, O.k, gr, fieldsMap, sown);
    if (high) whiten(O, z);
  };
  // A hole of a few metres in a wood: from the side only the trees around it are seen.
  const close = (y) => {
    const [N2, N1, O, S1, S2] = [-2, -1, 0, 1, 2].map((d) => ring[(y + d) % RW]), k = O.k, t = 0.5;
    for (let c = 2; c < C - 2; c++) {
      if (k[c] > t || (k[c - 1] <= t && k[c - 2] <= t) || (k[c + 1] <= t && k[c + 2] <= t) || (N1.k[c] <= t && N2.k[c] <= t) || (S1.k[c] <= t && S2.k[c] <= t)) continue;
      // (not a path, that goes on)
      if ((N1.k[c - 1] <= t && N2.k[c - 2] <= t) || (S1.k[c + 1] <= t && S2.k[c + 2] <= t) || (N1.k[c + 1] <= t && N2.k[c + 2] <= t) || (S1.k[c - 1] <= t && S2.k[c - 2] <= t) || O.w[c] > 0) continue;
      const a = k[c - 1] > t ? c - 1 : c - 2, b = k[c + 1] > t ? c + 1 : c + 2;
      for (const q of [O.k, O.r, O.g, O.b]) q[c] = (q[a] + q[b]) / 2;
    }
  };
  const FX = Math.cos(FOLD), FZ = Math.sin(FOLD), tone = [0, 0, 0];
  for (let y = 0; y < C; y++) {
    // (smaller steps at first: the code is still cold)
    if (y % 5 === 0 || y < 60 || sown) yield;
    for (; made <= Math.min(C - 1, y + AH + 2); made++) {
      if (y === 0) yield;
      if (read && made % STRIP === 0) {
        yield;
        strip = read(made, STRIP);
        s0 = made;
        yield;
      }
      make(made);
      if (made > 3 && u < 10) close(made - 2);
    }
    // the shadow of the trees: 15 m high, they darken 20 m of what is behind
    const O = ring[y % RW], m = Math.abs(X[Math.min(C - 1, y + 1)] - X[y]), thin = Math.min(1, 9 / m), j1 = Math.min(AH, Math.max(1, Math.round((TOZ * 9) / m))), j2 = Math.min(AH, Math.max(1, Math.round((TOZ * 19) / m)));
    const K1 = ring[Math.min(C - 1, y + j1) % RW].k, K2 = ring[Math.min(C - 1, y + j2) % RW].k, K0 = ring[Math.max(0, y - Math.min(2, j1)) % RW].k;
    const N0 = gj[y] * 512, N1 = ((gj[y] + 2) & 511) * 512, N2 = ((gj[y] + 211) & 511) * 512;
    let p = y * C * 4;
    for (let c = 0; c < C; c++, p += 4) {
      const mx = c + 1 < C ? X[c + 1] - X[c] : 1, i1 = c + Math.min(-1, Math.round((TOX * 9) / mx)), i2 = c + Math.min(-1, Math.round((TOX * 19) / mx));
      const k = O.k[c], w = k > 0 ? k : 0;
      let sh = Math.max(i1 >= 0 ? K1[i1] : 0, (i2 >= 0 ? K2[i2] : 0) * 0.8) - w;
      // (and the edge of a wood that faces the sun is bright)
      const sunny = O.l[3][c];
      let e = 1;
      if (sh > 0.05) e = 1 - 0.8 * sh * sunny;
      else if (w > 0.4 && i1 >= 0) {
        const open = w - Math.max(0, K1[i1]);
        if (open > 0) e = 1 + 0.55 * thin * open * sunny;
        // (and the other edge is a dark line)
        const i0 = Math.min(C - 1, 2 * c - i1), dark = w - Math.max(0, K0[i0]);
        if (dark > 0) e *= 1 - 0.5 * thin * dark;
      }
      // the folds that the relief is too coarse for: brighter where they go down
      // toward the sun; and no two places have quite the same tone
      const f0 = gi[c];
      e *= 1 + (gr[N0 + f0] - gr[N1 + ((f0 - 3) & 511)]) * (0.6 + 0.9 * sunny) * (1 - 0.6 * w) + (gr[N2 + ((f0 + 177) & 511)] - 0.5) * 0.35;
      if (w > 0) e *= 1 + w * (cr[N0 + f0] - 1) * (0.35 + 0.55 * sunny);
      // (pale rock in the shade also gets the light of the sunny slopes across the valley)
      else if (k < 0) e *= 1 - 0.45 * k * (1 - sunny);
      // (snow is lit by the snow around it as well, that is in the sun)
      let R = O.r[c], G = O.g[c], B = O.b[c];
      if (read && k < 0 && O.y[c] < 0.9 && Q[3][c >> 1] > 0.02) {
        const a = c >> 1, t = Math.min(0.85, (0.9 - O.y[c]) * 4.5) * Math.min(1, -k * 1.6), v = t / Q[3][a];
        // (its beds, from 10 to 80 m thick, a little tilted; here and there)
        const x = cx + X[c], z = cz + X[y], much = Math.max(0.2, Math.min(1, (gr[(Math.round(z / 26) & 511) * 512 + (Math.round(x / 26) & 511)] - 0.36) * 4));
        const bed = 1 + (gr[(Math.round(O.h[c] / 2.5 + 0.05 * x + 0.03 * z) & 511) * 512 + (Math.round((x + 1.4 * z) / 14) & 511)] - 0.5) * 1.5 * Math.max(0, Math.min(t, (0.84 - O.y[c]) * 4)) * much;
        R = (R + v * Q[0][a] - t * R) * bed;
        G = (G + v * Q[1][a] - t * G) * bed;
        B = (B + v * Q[2][a] - t * B) * bed;
      }
      const back = G > 0.5 ? (G - 0.5) * 0.4 : 0, top = w * O.l[4][c], wet = O.w[c], white = high ? O.s[c] * (1 - wet) : 0;
      if (white > 0.02) {
        // its folds: 60 to 120 m wide, and smaller ones on them; bright toward the sun,
        // blue behind (the sky lights them, and the snow around)
        const x = cx + X[c], z = cz + X[y], a = x * FX + z * FZ, b = z * FX - x * FZ;
        const i1 = ((Math.round(b / 2.6) & 255) << 8) + (Math.round(a / 1.7) & 255), i2 = ((Math.round(b / 1.1 + 40) & 255) << 8) + (Math.round(a / 0.6 + 90) & 255);
        // (and on the steep faces the ribs and the gullies)
        const steep = smoothstep(0.96, 0.8, O.y[c]), far = O.a[c], calm = far * (1 - 0.6 * steep), torn = 2.6 * far * (0.2 + 0.8 * steep);
        const da = calm * (0.2 * dr.along[i1] + 0.1 * dr.along[i2]), db = calm * (0.13 * dr.across[i1] + 0.06 * dr.across[i2]);
        const gx = da * FX - db * FZ + torn * O.u[1][c], gz = da * FZ + db * FX + torn * O.u[2][c];
        // (near the road the light is that of the snow there: no more; further away what faces the
        // sun is held back a little, or no rib would show in it)
        const sun = (O.l[3][c] * O.l[1][c] * FULL) / (SUN[1] * WARM[1]), n0 = Math.max(0, sun - 0.9 * (gx * TOX + gz * TOZ) * Math.min(1, sun * 8)), n = n0 * (1 - far * Math.max(0, Math.min(0.3, 0.42 * (n0 - 0.3)))), blue = 1 - smoothstep(0.1, 0.75, n), e1 = 1 + (e - 1) * (1 - white) * (1 - 0.5 * far);
        // (it looks at the sky, less so in a gully; and at the sunlit snow around)
        const open = 1 + far * (0.55 * (O.u[0][c] - 0.42) + 0.4 * back), mid = (SUN[0] * WARM[0] + SUN[1] * WARM[1] + SUN[2] * WARM[2]) / 3;
        for (let q = 0; q < 3; q++) {
          const S = (SUN[q] * WARM[q]) / FULL, sky = Math.max(0, O.l[q][c] - S * sun);
          tone[q] = lerp(O.l[q][c] + back, (sky * open + (lerp(SUN[q] * WARM[q], mid, 0.75 * far) / FULL) * n) * lerp(1, lerp(BLUE[q], DEEP[q], far), blue), white) * e1;
        }
        out[p] = toByte(R * tone[0]);
        out[p + 1] = toByte(G * tone[1]);
        out[p + 2] = toByte(B * tone[2]);
        out[p + 3] = 127.5 + 127.5 * k * (1 - wet);
        continue;
      }
      // (a river, from afar, shows the sky)
      out[p] = toByte(lerp(R * (O.l[0][c] + back + top * SUN[0]) * e, 0.19, wet));
      out[p + 1] = toByte(lerp(G * (O.l[1][c] + back * 0.9 + top * SUN[1]) * e, 0.24, wet));
      out[p + 2] = toByte(lerp(B * (O.l[2][c] + back * 0.5 + top * SUN[2]) * e, 0.295, wet));
      out[p + 3] = 127.5 + 127.5 * k * (1 - wet);
    }
  }
  return out;
}

function landTexture(data, anisotropy) {
  const t = new THREE.DataTexture(data, PIC, PIC, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  // (once sent to the graphics card, 16 MB less in the memory of the page)
  t.onUpdate = () => {
    t.onUpdate = null;
    t.image = { data: null, width: PIC, height: PIC, depth: 1 };
    letGo(data);
  };
  return pack(t, 'both');
}

// ----------------------------------------------------------- the material ---
const v3 = (a) => `vec3(${a.map((x) => x.toFixed(5)).join(', ')})`;
// The front of the forests (canopy.js). lookDown: 1 where we look down on them so
// much that it is their tops we see. frontWood: x: sun, z: how high (1: the top of a
// tree), w: tint. Trees stand upright: they are drawn as seen from one of 32 directions
// and from a few heights, the nearest to the eye's; tied to the ground, they do not
// move with it; one gives way to the next.
const FRONT = `uniform sampler2D uFront;
const float WS = ${(1 / WOOD_SIZE).toFixed(7)};
const vec2 SLANT = vec2(${(REF_DIR.x / REF_DIR.y).toFixed(4)}, ${(REF_DIR.z / REF_DIR.y).toFixed(4)});
float lookDown(vec3 V) {
  return smoothstep(0.7, 1.1, V.y / max(length(V.xz), 1e-3));
}
// from: the direction and the height
vec4 frontFrom(vec2 from, vec3 p, vec3 dx, vec3 dy) {
  float g = from.x * ${(Math.PI / 16).toFixed(6)}, k = 0.07 + 0.19 * from.y;
  vec2 to = vec2(cos(g), sin(g)), along = vec2(-to.y, to.x);
  // (k: how fast one row rises behind the other: as fast as the eye goes down)
  vec2 at = vec2(dot(p.xz, along), p.y - k * dot(p.xz, to));
  // (97.5: 13 drawings in the whole turn, that closes)
  // (no row of trees is level for long)
  at += vec2(22.0 * sin(at.y / 270.0 + g), 6.0 * sin(at.x / 47.0) + 5.0 * sin(at.x / 17.3 + 2.0 * sin(at.y / 39.0))) + ${((13 * WOOD_SIZE) / 32).toFixed(3)} * from.x + 37.0 * from.y;
  vec4 q = textureGrad(uFront, at * WS, vec2(dot(dx.xz, along), dx.y - k * dot(dx.xz, to)) * WS, vec2(dot(dy.xz, along), dy.y - k * dot(dy.xz, to)) * WS);
  // (against the sun we see the side of the trees that is in the shade)
  q.x = max(0.0, 1.0 + 0.22 * dot(SLANT, to) + 0.8 * dot(q.xy * 2.008 - vec2(1.008, 1.4), vec2(dot(SLANT, along), 1.0)));
  return q;
}
vec4 frontWood(vec3 p, vec3 dx, vec3 dy, vec3 V) {
  float turn = atan(V.z, V.x) * ${(16 / Math.PI).toFixed(6)}, high = (V.y / max(length(V.xz), 1e-3) - 0.07) / 0.19;
  vec2 a = vec2(floor(turn), ceil(high)), b;
  float next = smoothstep(0.38, 0.62, turn - a.x), under = smoothstep(0.78, 1.0, a.y - high), k = 0.0;
  if (next > 0.0 && next < 1.0) {
    if (under > 0.5) a.y -= 1.0;
    b = a + vec2(1.0, 0.0);
    k = next;
  } else {
    a.x += next;
    b = a - vec2(0.0, 1.0);
    k = under;
  }
  vec4 t = frontFrom(a, p, dx, dy);
  if (k > 0.0) {
    vec4 q = frontFrom(b, p, dx, dy);
    t = mix(t, q, smoothstep(0.35, 0.65, k + (q.z - t.z) * 0.5 * (1.0 - abs(2.0 * k - 1.0))));
  }
  // A forest on a side is no even cover: stands of dark firs among the beeches, 60 to 200 m
  // wide, and under them humps and hollows, one flank of each in the sun, the other not.
  vec2 w = p.xz + 26.0 * sin(p.zx / 83.0), a1 = vec2(w.x + w.y, w.x - w.y) / vec2(61.0, 71.0), a2 = vec2(w.x + 0.4 * w.y, 0.4 * w.x - w.y) / vec2(23.0, 27.0) + sin(a1.yx);
  float stand = sin(w.x / 37.0 + 1.7 * sin(w.y / 61.0)) * sin(w.y / 43.0 + 1.9 * sin(w.x / 71.0));
  vec2 s1 = sin(a1), c1 = cos(a1), s2 = sin(a2), c2 = cos(a2), g1 = vec2(c1.x * s1.y + s1.x * c1.y, c1.x * s1.y - s1.x * c1.y) + 0.5 * vec2(c2.x * s2.y + s2.x * c2.y, c2.x * s2.y - s2.x * c2.y);
  t.w = clamp(t.w - 0.10 + 0.26 * stand, 0.0, 1.0);
  t.x *= clamp(0.9 - 0.75 * dot(g1, normalize(SLANT)), 0.22, 1.12);
  return t;
}
// The colour of the trees, on the colour of the land (l: how bright it is).
vec3 woodColour(vec3 c, float l, vec4 t, float lit) {
  // (leaves let the light through: no side of a crown is black)
  float sky = 0.62 + 0.72 * t.z;
  // (at the edge of a wood, or between houses, the picture is half something else
  // already, grey or pale: not the trees)
  c = mix(c, l * vec3(0.9, 1.17, 0.36), lit * smoothstep(0.42, 0.7, c.b / max(c.g, 1e-3)));
  c = mix(c, vec3(0.09, 0.114, 0.03), smoothstep(0.1, 0.18, l));
  return c * mix(sky, 0.3 * sky + 0.78 * t.x * (0.45 + 0.92 * t.z), lit) * mix(vec3(0.76, 0.85, 0.88), vec3(1.36, 1.19, 0.84), t.w);
}
`;
// The ground above the trees (assets/materials/ground/alp.jpg, made by scripts/make-alp.py):
// three pieces of slope seen from the front, one under the other: the shape of a whole
// slope, a pasture, rock. A uniform for every material, as CLIFF.
const ALP = { value: new THREE.DataArrayTexture(new Uint8Array(12).fill(128), 1, 1, 3) };
let alp = null;
function alpGround() {
  alp ??= photos(['assets/materials/ground/alp.jpg'], ([im]) => {
    const S = im.width, c = document.createElement('canvas'), t = ALP.value;
    c.width = S;
    c.height = 3 * S;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0);
    t.dispose(); // (another size: it is created again)
    t.image = { data: new Uint8Array(g.getImageData(0, 0, S, 3 * S).data.buffer), width: S, height: S, depth: 3 };
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.name = 'alp';
    t.needsUpdate = true;
    pack(t, 'normal');
  }).catch((e) => console.warn('alp', e && e.message));
  return alp;
}
ALP.value.needsUpdate = true;
const ALPINE = `// (no picture: two numbers that go from one place to the next, -0.5 to 0.5)
vec2 hash2(vec2 c) {
  vec3 p = fract(vec3(c.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xx + p.yz) * p.zy) - 0.5;
}
vec2 noise2(vec2 p) {
  vec2 c = floor(p), f = p - c;
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(hash2(c), hash2(c + vec2(1.0, 0.0)), f.x), mix(hash2(c + vec2(0.0, 1.0)), hash2(c + 1.0), f.x), f.y);
}
uniform mediump sampler2DArray uAlp;
uniform float uSea;
uniform float uPass; // (1: the road goes over a high pass, see whiten)
float gHigh = 0.0; // how far the ground of a place stands out of what is around it (-0.5 to 0.5)
// The slope at a place (on: 0 where there is none of this ground), as seen from the front,
// whichever way it faces: 8 of them (k). T: along it, D: down it; p: the place on it (m);
// b: its shape there; to: how far aside the land is read (m); plain: a pasture without gullies.
struct Slope { float on, k, plain; vec2 D, T, p, px, py, to; vec3 b; };
vec2 facing(float k) {
  return vec2(cos(k * ${(Math.PI / 4).toFixed(6)}), sin(k * ${(Math.PI / 4).toFixed(6)}));
}
vec2 onSlope(vec2 f, vec3 v) {
  return vec2(f.x * v.z - f.y * v.x, 0.9 * dot(f, v.xz) - 0.43 * v.y);
}
vec3 shapeAt(float k, vec3 P, vec3 dx, vec3 dy) {
  vec2 f = facing(k);
  return textureGrad(uAlp, vec3(onSlope(f, P) / 437.0 + vec2(0.61 * k, 0.0), 0.0), onSlope(f, dx) / 437.0, onSlope(f, dy) / 437.0).rgb;
}
Slope slopeAt(vec3 P, vec3 nat, vec3 dx, vec3 dy) {
  Slope q = Slope(0.0, 0.0, 0.0, vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0), vec2(0.0), vec3(0.5));
  // (cliffs have their own rock; far away, a point of the picture is one of the screen)
  if (nat.y > 0.66) q.on = smoothstep(1500.0, 1700.0, P.y - uSea) * (1.0 - smoothstep(4500.0, 6500.0, distance(cameraPosition, P)));
  if (q.on > 0.0) {
    // (between two of them, both)
    float turn = atan(nat.z, abs(nat.x) + abs(nat.z) > 1e-5 ? nat.x : 1.0) * ${(4 / Math.PI).toFixed(6)} + 8.0, k = floor(turn + 0.5), g = turn - k, both = (0.5 - abs(g)) / 0.07;
    q.b = shapeAt(mod(k, 8.0), P, dx, dy);
    if (both < 1.0) q.b = mix(q.b, shapeAt(mod(g > 0.0 ? k + 1.0 : k + 7.0, 8.0), P, dx, dy), 0.5 - 0.5 * both);
    // (what is small changes at once, along a gully)
    q.k = mod(floor(turn + 0.5 + 0.35 * (q.b.z - 0.5)), 8.0);
    vec2 f = facing(q.k);
    q.p = onSlope(f, P);
    q.px = onSlope(f, dx);
    q.py = onSlope(f, dy);
    q.D = nat.xz / max(length(nat.xz), 1e-4);
    q.T = vec2(-q.D.y, q.D.x);
    // (here and there, for 50 to 150 m)
    q.plain = smoothstep(0.35, -0.25, sin(P.x * 0.021 + 1.6 * sin(P.z * 0.013)) * sin(P.z * 0.023 + 1.6 * sin(P.x * 0.011)));
    q.to = q.on * (1.0 - 0.6 * q.plain) * (q.T * (36.0 * (q.b.x - 0.5)) - q.D * (44.0 * (q.b.z - 0.5)));
  }
  return q;
}
// c: the picture of the land there; rock: its share of it; l: how bright it is
vec3 alpine(Slope q, vec3 nat, vec3 dx, vec3 dy, vec3 c, float rock, float l, float lit, float away) {
  // (far away, the picture shows it all: the relief melts into it, tufts and stones first)
  float near = 1.0 - smoothstep(1300.0, 3200.0, away), fine = 1.0 - smoothstep(500.0, 2000.0, away), bare = clamp((rock - 0.01) / 0.33, 0.0, 1.0), hb = q.b.z - 0.5;
  bool stony = bare + hb > 0.5;
  float A = stony ? 1.0 / 150.0 : 1.0 / 110.0;
  vec3 a = textureGrad(uAlp, vec3(q.p * A + vec2((stony ? 0.37 : 0.23) * q.k, 0.0), stony ? 2.0 : 1.0), q.px * A, q.py * A).rgb;
  // (at a pass, 2 km away, the small drawing is one tone: no step between grass and rock)
  a.z = mix(a.z, 0.5, uPass * smoothstep(1200.0, 2400.0, away));
  // Where the photo is half rock, half grass, it is one or the other here: rock where
  // the ground stands high (e: as soft as the pixel is large)
  float d1 = dot(dx, dx), d2 = dot(dy, dy), ha = a.z - 0.5, h = 0.9 * ha + hb;
  gHigh = h;
  float e = min(0.05 + (uPass > 0.5 ? 0.1 * uFine.x * sqrt(0.5 * (d1 + d2)) : 0.05 * sqrt(max(min(d1, d2), max(d1, d2) / 16.0))), 0.5);
  float s = max(smoothstep(0.5 - e, 0.5 + e, bare + h), 0.85 * smoothstep(0.86, 0.95, a.z));
  // the edge of the shade is as broken
  float at = l / mix(0.13, 0.27, rock), f = clamp(at * 4.0 - 1.2, 0.0, 1.0);
  float edge = (0.3 + 0.25 * smoothstep(0.4 - e, 0.6 + e, f + h * 3.2 * f * (1.0 - f))) / (0.3 + 0.25 * f);
  c *= edge;
  lit = smoothstep(0.16, 0.42, at * edge);
  const vec3 STONE = vec3(2.05, 1.92, 3.5); // (against grass)
  vec3 grass = c / mix(vec3(1.0), STONE, bare), stone = mix(dot(grass, vec3(0.63, 1.24, 0.23)) * vec3(1.05, 1.0, 0.86), grass * STONE, max(bare, 1.0 - lit));
  float gully = near * (stony ? 1.0 : 1.0 - 0.95 * q.plain);
  // (junipers are dark; the grass is greener in the hollows, dry above them)
  grass *= mix(vec3(1.0), vec3(0.42, 0.5, 0.42), smoothstep(0.16, 0.08, a.z)) * mix(vec3(0.88, 1.05, 0.82), vec3(1.13, 0.95, 1.18), clamp(0.5 + 0.8 * hb * gully + 0.6 * ha * fine, 0.0, 1.0));
  // the relief in the light: beds and rubble; tufts, and where it is steep the paths of
  // the cows. (In the shade it is the sky that shows them.)
  vec2 t = (a.xy - 0.5) * (stony ? vec2(2.0) : vec2(1.4 - 0.5 * q.plain, 0.5 + 1.1 * smoothstep(0.97, 0.86, nat.y))) * fine + (q.b.xy - 0.5) * vec2(2.0, 1.6) * gully;
  vec3 off = vec3(q.T.x * t.x + q.D.x * 0.9 * t.y, -0.43 * t.y, q.T.y * t.x + q.D.y * 0.9 * t.y);
  const vec3 TO_SUN = ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])};
  float turned = dot(off, TO_SUN) / max(dot(nat, TO_SUN), 0.3), sun = turned > 0.0 ? 1.0 + turned / (1.0 + 0.25 * turned) : exp(1.35 * turned);
  float deep = 1.0 + dot(stony ? vec2(0.85, 0.6) : vec2(0.6, 0.45), vec2(ha * fine, hb * gully));
  return mix(grass, stone, s) * deep * mix(1.0 + 1.4 * off.y + 0.5 * (ha * fine + hb * gully), 0.22 + 0.78 * sun, lit);
}
`;
// (the folds that the wind has laid in the snow near the road, if this ground has them)
const { VALLEY_GLSL = '', SNOW_FOLDS = '', SNOW_SHADE = 'vec3(0.8, 0.95, 1.15)' } = GROUND;
// The ribs and the gullies of the slope (q: see slopeAt) on the snow of the picture. x: is it
// in the sun, the edge moved by them; y: how much they turn toward the sun; z: how much
// they look up; w: how much of them there is.
const SNOWY = `vec4 snowRibs(Slope q, vec3 nat, float much, float sunny) {
  const vec3 TO_SUN = ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])};
  float face = much * smoothstep(0.985, 0.85, nat.y);
  vec2 t = (q.b.xy - 0.5) * vec2(2.3, 1.8) * face;
  vec3 off = vec3(q.T.x * t.x + q.D.x * 0.9 * t.y, -0.43 * t.y, q.T.y * t.x + q.D.y * 0.9 * t.y);
  return vec4(sunny + 0.5 * (q.b.z - 0.5) * face, dot(off, TO_SUN) / max(dot(nat, TO_SUN), 0.3), 1.3 * off.y + 0.5 * much * (q.b.z - 0.5), much);
}
// The light of the snow with them (S: that of the picture; r: snowRibs; wide: how much r
// changes from a pixel to the next). A point of the picture is 7 m, up to 4 or 5 pixels, and
// its edges are 2 or 3 points wide: here they are as fine as the pixels allow, no finer.
vec3 snowLight(vec3 S, vec4 r, vec2 wide, float sunny) {
  const vec3 SHADE = vec3(0.42, 0.56, 0.76);
  float w = clamp(wide.x, 0.1, 0.5), fine = mix(sunny, smoothstep(0.5 - w, 0.5 + w, r.x), 0.75 * r.w), e = clamp(wide.y, 0.06, 0.3);
  S *= mix(SHADE, vec3(1.0), fine) / mix(SHADE, vec3(1.0), sunny);
  float dark = smoothstep(0.3 - e, 0.3 + e, -r.y) * fine;
  S *= mix(1.0 + r.z, clamp(1.0 + (r.y > 0.0 ? 0.35 : 0.8) * r.y, 0.35, 1.2), fine);
  return S * mix(vec3(1.0), vec3(0.68, 0.87, 1.1), dark);
}
`;
const LAND = `uniform sampler2D uFar;
uniform vec2 uFarO;
uniform vec2 uFarK;
uniform vec3 uFarS;
vec2 landAt(vec2 p) {
  p -= uFarO;
  vec2 a = abs(p);
  return 0.5 + sign(p) * (min(a, uFarK.x) * uFarS.x + clamp(a - uFarK.x, 0.0, uFarK.y - uFarK.x) * uFarS.y + max(a - uFarK.y, 0.0) * uFarS.z);
}
`;

// c, painted in the afternoon, in the light of now (inSun: how much of the sun it had).
const relight = (inSun, cloud) => `float faced = max(dot(nat, ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])}), 0.2), facing = smoothstep(-0.05, 0.25, dot(nat, SUN_AT)) * max(dot(nat, SUN_AT), 0.0);
  c *= (1.0 - 0.86 * ${inSun}) * dySkyK.rgb + mix(0.86 * ${inSun}, facing * mix(3.6, 0.86 / faced, ${inSun}), dySun.w) * dySunK.rgb * ${cloud};`;

// The tiles near the rider: from 200 m on (at 265 m wholly), their woods are those
// of the land far away, behind the trees that stand there. So a tile changes nothing
// in them when it comes nearer. (sh: the shader of the ground, with vWorldXZ,
// vWorldY and vNat; u: of the FarTerrain)
export function farWoods(sh, u) {
  Object.assign(sh.uniforms, { uFar: u.uFar, uFarO: u.uFarO, uFarK: u.uFarK, uFarS: u.uFarS, uFront: { value: frontTexture() } });
  sh.fragmentShader = LAND + FRONT + sh.fragmentShader.replace('#include <opaque_fragment>', `{
  vec3 P = vec3(vWorldXZ.x, vWorldY, vWorldXZ.y), eye = cameraPosition - P, dx = dFdx(P), dy = dFdy(P);
  float away = length(eye);
  if (away > 195.0) {
    vec4 land = textureLod(uFar, landAt(P.xz), 0.0);
    vec3 V = eye / away;
    float wood = clamp(land.a * 2.0 - 1.0, 0.0, 1.0) * smoothstep(195.0, 268.0, away) * (1.0 - lookDown(V));
    if (wood > 0.02) {
      vec4 t = frontWood(P, dx, dy, V);
      float l = dot(land.rgb, vec3(0.3, 0.59, 0.11)), lit = smoothstep(0.16, 0.42, l / 0.058);
      vec3 c = woodColour(land.rgb, l, t, lit), nat = normalize(vNat);
      ${relight('lit', 'vCloudS')}
      outgoingLight = mix(outgoingLight, c * ${(FULL / Math.PI).toFixed(5)}, smoothstep(0.0, 0.3, wood * 1.3 - (1.0 - t.z)));
    }
  }
}
#include <opaque_fragment>`);
}

// It lights nothing: the picture holds the light already. Only the clouds, the
// relief of the trees and of the rock, and the air are added.
// tile: for the tiles that are far from the camera, the same matter as beyond
// them; map: with the finer detail of their own photo (C points a side).
export function landMaterial(u, { tile = false, map = null, C = 0 } = {}) {
  const m = new THREE.MeshBasicMaterial(map ? { map } : {}), points = (m.userData.C = { value: C });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, map ? { uPhotoC: points, uNz: GROUND.groundUniforms().uNz } : null, { uWood: { value: canopyTexture() }, uFront: { value: frontTexture() }, uCliff: CLIFF, uAlp: ALP, uCloudTime: WEATHER.uCloudTime, uSunSlant: WEATHER.uSunSlant });
    sh.vertexShader = `uniform vec2 uFarO;
uniform vec2 uFarK;
uniform vec3 uFarS;
varying vec2 vLand;
varying vec3 vPos;
varying vec3 vNat;
varying float vCloud;
${cloudShadowGLSL}
` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vec2 lp = wp.xz - uFarO, la = abs(lp);
  vLand = 0.5 + sign(lp) * (min(la, uFarK.x) * uFarS.x + clamp(la - uFarK.x, 0.0, uFarK.y - uFarK.x) * uFarS.y + max(la - uFarK.y, 0.0) * uFarS.z);
  vPos = wp;
  vNat = normal;
  vCloud = cloudShadow(wp);
}`);
    sh.uniforms.uFine = FINE;
    sh.fragmentShader = `uniform vec4 uFine;
#define textureGrad(s, p, dx, dy) textureGrad(s, p, (dx) * uFine.x, (dy) * uFine.x)
#undef texture2D
#define texture2D(s, p) texture(s, p, uFine.y)
uniform sampler2D uFar;
${map ? 'uniform float uPhotoC;\nuniform sampler2D uNz;' : ''}
uniform sampler2D uWood;
uniform sampler2D uCliff;
varying vec2 vLand;
varying vec3 vPos;
varying vec3 vNat;
varying float vCloud;
uniform vec3 uFarS;
` + FRONT + ALPINE + VALLEY_GLSL + SNOW_FOLDS + SNOWY + sh.fragmentShader.replace('#include <map_fragment>', `
{
  vec3 nat = normalize(vNat), dx = dFdx(vPos), dy = dFdy(vPos), V = normalize(cameraPosition - vPos);
  // (above the trees, it is read a little aside: its edges are as broken as the ground)
  Slope alp = slopeAt(vPos, nat, dx, dy);
  // (on a side the picture is seen drawn out: what goes from one colour to another there was a
  // smear a hundred metres long. The edges go in and out along the side, as ledges and
  // gullies make them)
  vec2 fray = vec2(0.0);
  float side1 = smoothstep(0.95, 0.86, nat.y) * (1.0 - smoothstep(5000.0, 8000.0, distance(cameraPosition, vPos)));
  if (side1 > 0.0) {
    vec2 q1 = vec2(abs(nat.x) > abs(nat.z) ? vPos.z : vPos.x, 1.3 * vPos.y);
    fray = side1 * (64.0 * noise2(q1 / 38.0) + 34.0 * noise2(q1 / 13.0 + 31.0));
  }
  vec4 land = textureGrad(uFar, vLand + (alp.to + fray) * uFarS.x, dFdx(vLand), dFdy(vLand));
  vec3 c = land.rgb;
  float wood = clamp(land.a * 2.0 - 1.0, 0.0, 1.0), rock = clamp(1.0 - land.a * 2.0, 0.0, 1.0);
  // (the picture is too coarse for the edge of a wood on a slope: 30 m of it were neither trees
  // nor meadow, a smear, and a gap between two of them was one all over. Here the trees go up
  // to the edge, and a gap has the trees and the colour of the wood around it; what is wide,
  // or lies flat, stays open)
  float brim1 = smoothstep(0.985, 0.94, nat.y) * (1.0 - smoothstep(1700.0, 2000.0, vPos.y));
  if (brim1 > 0.0 && wood < 0.7) {
    vec4 q = textureLod(uFar, vLand, 4.0);
    float k = brim1 * smoothstep(0.3, 0.62, q.a * 2.0 - 1.0);
    c = mix(c, mix(c, q.rgb, 0.8), k * (1.0 - wood));
    wood = mix(mix(wood, smoothstep(0.03, 0.42, wood), brim1), 1.0, k);
    rock *= 1.0 - k;
  }
  // is it in the sun: how bright it is, for what it is
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  // The snow of the high mountains, white in the sun, blue in the shade. The picture mixes it with
  // the ground beside it: here a place is one or the other (snow: how much of it the picture
  // has; S: its colour, and from here on c is the ground's)
  float snow = 0.0, sunny = 0.0, away = distance(cameraPosition, vPos);
  vec3 S = vec3(0.0);
  vec4 ribs = vec4(0.0);
  if (wood <= 0.02 && vPos.y - uSea > (uPass > 0.5 ? 1900.0 : 2400.0 - 200.0 * (alp.b.z - 0.5))) {
    sunny = smoothstep(0.7, 1.0, c.r / max(c.b, 1e-4));
    // (on rock it shows by its light, on grass by its blue)
    snow = clamp(mix((c.b - 0.55 * c.g) / mix(0.19, 0.36, sunny), l / (mix(0.15, 0.5, sunny) * (1.0 + 6.0 * max(0.0, 0.88 - c.b / max(c.g, 1e-4)))) - 0.5, min(5.0 * rock, 1.0)), 0.0, 1.0);
    if (snow > 0.0) {
      vec3 hue = mix(vec3(0.79, 1.0, 1.33), vec3(1.0), sunny);
      // (so high there is no more grass beside it)
      rock = max(min(1.0, rock / max(1.0 - snow, 0.1)), 0.7 * smoothstep(2500.0, 2750.0, vPos.y - uSea));
      float k = mix(mix(9.0, 6.0, sunny), mix(4.0, 3.0, sunny), rock), low = l / (1.0 + (k - 1.0) * snow);
      vec3 under = max(c - snow * k * low * hue, 0.3 * low) / max(1.0 - snow, 0.3);
      under.b = min(under.b, under.g * mix(0.52 * hue.b, 2.0, min(5.0 * rock, 1.0)));
      S = mix(k * low * hue, c, snow * snow);
      c = mix(under, low * hue * mix(vec3(1.1, 1.02, 0.5), vec3(1.07, 0.99, 0.83), rock), smoothstep(0.15, 0.6, snow));
      land.rgb = c;
      l = low;
      // (none beside the road: the snow there has none)
      ribs = snowRibs(alp, nat, alp.on * smoothstep(300.0, 1300.0, away) * (1.0 - 0.6 * uPass * smoothstep(2500.0, 4200.0, away)), sunny);
    }
  }
  float lit = smoothstep(0.16, 0.42, l / mix(mix(0.13, 0.058, wood), 0.27, rock));
${map ? `  // (where a tile goes from its near ground to this one, at a pass: the very banks of
  // ground.js. The picture is too coarse for them on a steep side: 0.1 in how it faces the
  // north is 90 m in height; there was a straight line between two tiles)
  float own = uPass * smoothstep(750.0, 450.0, away) * (1.0 - wood) * smoothstep(1880.0, 1930.0, vPos.y);
  if (own > 0.0) {
    vec2 n1 = textureGrad(uNz, vPos.xz / 50.0, dx.xz / 50.0, dy.xz / 50.0).rg - 0.5;
    float left = vPos.y - 3010.0 - 900.0 * min(nat.z, 0.0) + 760.0 * (textureLod(uNz, vPos.xz / 410.0 + 0.4, 0.0).g - 0.5) + 500.0 * (textureLod(uNz, vPos.xz / 170.0 + 0.2, 0.7).r - 0.5) + 50.0 * n1.x;
    float lies = smoothstep(-14.0, 14.0, left + 50.0 * n1.y) * smoothstep(0.53, 0.63, nat.y + 0.1 * n1.y);
    // (its light, where the picture has none: the sun, the sky and the snow around)
    vec3 fresh = vec3(${SNOW.map((v, e) => ((v * SUN[e]) / FULL).toFixed(4)).join(', ')}) * max(0.0, dot(nat, ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])})) * lit + vec3(${skyAt(0, 1, 0, []).map((v, e) => ((1.35 * v * SNOW[e]) / FULL).toFixed(4)).join(', ')});
    S = mix(fresh, S, smoothstep(0.1, 0.7, snow));
    sunny = mix(lit, sunny, smoothstep(0.1, 0.7, snow));
    snow = mix(snow, lies, own);
  }
` : ''}${tile && !map ? `  // (between the trees of the edge of a wood: the meadow, not the forest floor)
  vec3 open = c * mix(vec3(1.0), vec3(2.3, 1.8, 2.2), wood);
` : ''}${map ? `  {
    // (what the photo of the tile shows, that the picture is too coarse for;
    // not in the woods, nor at its very edge: its neighbour would not agree; nor on a
    // steep face: there it is only streaks)
    vec2 pu = (vMapUv * (uPhotoC - 1.0) + 0.5) / uPhotoC, ed = min(vMapUv, 1.0 - vMapUv), px = dFdx(pu), py = dFdy(pu);
    float k = smoothstep(0.0, 0.03, min(ed.x, ed.y)) * smoothstep(1.0, 0.4, wood) * smoothstep(0.62, 0.86, nat.y);
    if (k > 0.02) {
      const vec3 W = vec3(0.3, 0.59, 0.11);
      float fine = dot(textureGrad(map, pu, px, py).rgb, W) + 0.02, soft = dot(textureLod(map, pu, log2(uPhotoC / 28.0)).rgb, W) + 0.02;
      c *= mix(1.0, clamp(fine / soft, 0.45, 2.0), k);
    }
  }` : ''}
  // (bare rock is the wall below where it is steep, and everywhere when it is far: its beds still show there)
  float hb = 0.08 * (alp.b.z - 0.5);
  float low1 = rock + 2.5 * hb - 0.28, low2 = mix(1.1, 0.68, smoothstep(2000.0, 700.0, away)) - nat.y - hb, both = min(low1, low2), beds = both > 0.0 ? 1.0 : 0.0, over = uFine.x * fwidth(both);
  if (uPass > 0.5) beds = clamp(0.5 + both / max(1.65 * over, 1e-4), 0.0, 1.0); // (both of them, for a pixel)
  bool slope = alp.on > 0.0 && wood <= 0.02 && l < 0.45 && (rock > 0.02 || c.b < 0.92 * c.g) && snow <= 0.98;
  vec3 c1 = c;
  if (slope && beds < 1.0) c1 = mix(c, alpine(alp, nat, dx, dy, c, rock, l, lit, away), alp.on * smoothstep(0.45, 0.36, l));
  if (snow > 0.98) {
    // (nothing of the ground shows)
  } else if (slope && beds <= 0.0) {
    c = c1;
  } else if (wood > 0.02) {
    // the forest from the front; from above when we look down on it
    float down = lookDown(V), hid = 0.0;
    vec4 t = down < 1.0 ? frontWood(vPos, dx, dy, V) : vec4(0.0);
    if (down > 0.0) {
      // (bent a little, so that the ${WOOD_SIZE} m that repeat are never twice the same)
      vec4 q = textureGrad(uWood, (vPos.xz + 7.0 * sin(vPos.zx * vec2(0.031, 0.037))) * WS, dx.xz * WS, dy.xz * WS);
      // the far side of a crown is never seen: it is the next tree that shows there,
      // the side of it that faces us, a little in the shade
      vec3 n = vec3(q.x * 2.008 - 1.008, 0.0, q.y * 2.008 - 1.008);
      n.y = sqrt(max(0.0, 1.0 - dot(n, n)));
      float f = dot(n, V);
      n -= 2.0 * min(f, 0.0) * V;
      hid = smoothstep(0.12, -0.28, f) * down;
      q.x = max(0.0, 0.3 + 0.8 * dot(n, vec3(SLANT.x, 1.0, SLANT.y)));
      t = mix(t, q, down);
    }
    float cov = smoothstep(0.0, 0.3, wood * 1.3 - (1.0 - t.z));
    // (between the trees: bushes, brambles)
    c = mix(${tile && !map ? 'open' : 'c * (1.0 + 0.6 * wood)'} * (1.0 + (t.z - 0.5) * min(2.0 * wood, 0.7)), woodColour(c, l, t, lit) * (1.0 - 0.3 * hid), cov);
  } else if (rock > 0.02) {
    // (along x or along z, both where the wall turns from one to the other)
    float cs = 1.0 / ${CLIFF_SIZE.toFixed(1)}, ax = smoothstep(0.42, 0.58, abs(nat.x) / (abs(nat.x) + abs(nat.z) + 1e-4));
    vec2 up = vec2(dx.y, dy.y) * cs;
    vec4 t = vec4(0.0);
    vec2 s = vec2(0.0);
    vec3 wall = vec3(0.0);
    if (ax < 0.99) {
      t = textureGrad(uCliff, vPos.xy * cs, vec2(dx.x * cs, up.x), vec2(dy.x * cs, up.y));
      s = t.xy * 2.008 - 1.008;
      wall = vec3(s.x, s.y, 0.0);
    }
    if (ax > 0.01) {
      vec4 q = textureGrad(uCliff, vPos.zy * cs + 0.37, vec2(dx.z * cs, up.x), vec2(dy.z * cs, up.y));
      s = q.xy * 2.008 - 1.008;
      t = mix(t, q, ax);
      wall = mix(wall, vec3(0.0, s.y, s.x), ax);
    }
    const vec3 SUN = ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])};
    // (below 45 degrees it is broken rock and scree, not a wall)
    float steep = smoothstep(0.985, 0.8, nat.y), bold = mix(0.55, 1.0, smoothstep(0.86, 0.64, nat.y));
    wall *= bold;
    float sun = max(0.0, 1.0 - 0.5 * dot(wall, wall) + dot(wall, SUN) / max(dot(nat, SUN), 0.3) * 0.8);
    // (in the shade it is the sky that shows the ledges: they look up at it)
    float deep = mix(1.0, 0.3 + 1.4 * t.z, bold), tone = mix(0.14 + 0.6 * deep * max(mix(0.6, 0.25, bold), 1.0 + mix(0.6, 1.5, bold) * wall.y), deep * (0.17 + 0.92 * min(sun, 1.8)), lit);
    // (grass on the ledges, where the land is green)
    float grass = smoothstep(0.3, 0.62, wall.y) * clamp((c.g / max(c.r, 1e-3) - 0.92) * 6.0, 0.0, 1.0) * clamp((0.74 - c.b / max(c.g, 1e-3)) * 5.0, 0.0, 1.0);
    c = mix(c * tone, l * vec3(0.5, 0.66, 0.2) * (0.5 + t.z) * mix(1.0, sun, 0.5 * lit), grass * 0.8 * steep);
    c = mix(land.rgb, c, smoothstep(0.0, 0.2, rock) * (0.35 + 0.65 * steep));
    // (snow lies on its ledges)
    gHigh = 0.6 * (t.z - 0.5) - 0.7 * wall.y;
  } else {
    // (tufts, bushes, the unevenness of a meadow: more of them where it is steep; none on snow)
    float rough = mix(0.62, 0.16, smoothstep(0.72, 0.95, nat.y)) * smoothstep(0.5, 0.3, l);
    vec4 t = textureGrad(uWood, vec2(vPos.z, -vPos.x) / 113.0 + 0.04 * sin(vPos.xz * vec2(0.023, 0.027)), vec2(dx.z, -dx.x) / 113.0, vec2(dy.z, -dy.x) / 113.0);
    c *= 1.0 + dot(vec2(1.008 - t.y * 2.008, t.x * 2.008 - 1.008), SLANT) * 0.075 * lit + (t.z - 0.55) * rough;
${VALLEY_GLSL && `    // (the large shapes of open land, as ground.js has them nearer)
    float open2 = smoothstep(1500.0, 700.0, away) * smoothstep(0.45, 0.3, l) * (1.0 - smoothstep(1900.0, 2200.0, vPos.y)) * smoothstep(0.0, 0.12, c.g - c.b) * smoothstep(0.86, 0.96, c.g / max(c.r, 1e-3)) * (1.0 - snow); // (what is green: no rock, no sand)
    if (open2 > 0.01) {
      vec4 v2 = valleyAt(vPos.xz, dx.xz, dy.xz);
      float flat2 = smoothstep(0.78, 0.92, nat.y);
      const vec3 TO_SUN2 = ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])};
      float turned = dot(v2.xy, TO_SUN2.xz) * (0.4 + 0.6 * flat2) / max(dot(nat, TO_SUN2), 0.3);
      c *= 1.0 - open2 * lit * 0.8 * clamp(turned, -0.5, 0.6);
      flat2 *= VALLEY_USE;
      c *= mix(vec3(1.0), valleyTint(c, v2, flat2), open2);
    }
`}  }
  if (slope && beds > 0.0 && beds < 1.0) c = mix(c1, c, beds);
  // (the edges of the snow: as sharp as the pixel is small; uFine.x: when the pictures complete
  // one another, one sees finer than what each of them draws)
  float cover = snow - 2.4 * snow * (1.0 - snow) * (snow > 0.98 ? 0.0 : gHigh), e = clamp(0.8 * uFine.x * fwidth(cover), 0.04, 0.5);
  vec2 wide = 0.82 * uFine.x * fwidth(ribs.xy);
  if (snow > 0.0) {
    S = snowLight(S, ribs, wide, sunny);
${SNOW_FOLDS && `    // (the folds of the near snow go on: blue lips, up to 1.4 km from the eye)
    float much = uPass * smoothstep(1400.0, 700.0, away) * smoothstep(0.52, 0.78, nat.y);
    if (much > 0.01) {
      vec4 f = snowFolds(vPos.xz, 1.18 * uFine.x * max(length(dx), length(dy)), 0.5);
      f.xyz *= much;
      float t = -dot(f.xy, vec2(${REF_DIR.x.toFixed(5)}, ${REF_DIR.z.toFixed(5)})), turned = t / max(dot(nat, ${v3([REF_DIR.x, REF_DIR.y, REF_DIR.z])}), 0.3), part = 0.72 * sunny;
      S *= ((1.0 - part) * (1.0 + 0.4 * t * (1.0 - sunny)) + part * max(0.0, 1.0 + turned) * (1.0 - 0.6 * f.z)) * mix(vec3(1.0), ${SNOW_SHADE}, f.z);
    }
`}    // (in the sun the near ground shows its snow a third less bright than its light alone
    // would: this one too where they meet, and white further away)
    S /= 1.0 + 1.5 * uPass * max(0.0, S.g - 0.28) * (1.0 - smoothstep(400.0, 2200.0, away));
    snow = smoothstep(0.5 - e, 0.5 + e, cover);
    c = mix(c, S, snow);
  }
  // (a cloud stops the sun, not the sky)
  float inSun = mix(lit, sunny, snow);
  // What it takes of the sky and of the sun at this hour, against the afternoon it is painted
  // in: the light turns with the sun on its slopes; those that were in the shade are lit
  // when the sun has gone round (dySun.w).
  ${relight('inSun', 'vCloud')}
  diffuseColor.rgb = c * ${(FULL / Math.PI).toFixed(5)};
}`);
  };
  m.customProgramCacheKey = () => 'land2' + (tile ? 't' : '') + (map ? 'm' : '');
  return seasoned(m, 'land');
}

// The tiles that are far share one such material (land), each with its own photo
// (mesh.userData.photo; none yet: blank): with a material each, all that they have in
// common was sent again for each of them. They are drawn one after the other: from
// the second on, only the photo changes.
const LAST = { land: null, frame: 0, calls: 0 };
export function eachItsPhoto(mesh, land, blank) {
  mesh.onBeforeRender = (renderer, scene, camera, geometry, material) => {
    if (material !== land) return;
    const { map, C } = mesh.userData.photo || blank, { info, properties: P } = renderer, { frame, calls } = info.render, next = LAST.land === land && LAST.frame === frame && LAST.calls === calls;
    land.map = map;
    land.userData.C.value = C;
    Object.assign(LAST, { land, frame, calls: calls + 1 });
    if (!next) return;
    const gl = renderer.getContext(), { currentProgram: program } = P.get(land), own = program ? program.getUniforms().map : {};
    if (!own.map) return;
    own.uPhotoC.setValue(gl, C);
    renderer.state.bindTexture(gl.TEXTURE_2D, P.get(map).__webglTexture, gl.TEXTURE0 + own.map.cache[0]);
  };
}

// --------------------------------------------------------------- the ground ---
// mid: the mountains around, up to 7 km; far: the horizon, 22 km away; both only
// with a real relief. Without it, one of them does it all, up to 11 km.
const KINDS = {
  mid: { levels: [{ h: 7500, sp: 62.5, sub: 3 }], drop: 3, recenter: 1500, step: 750 },
  far: { levels: [{ h: 12000, sp: 125, sub: 3 }, { h: 22000, sp: 250, sub: 2 }], drop: 12, recenter: 2500, step: 1000, ribs: [430, 190] },
  all: { levels: [{ h: 2500, sp: 62.5, sub: 4 }, { h: 7500, sp: 125, sub: 3 }, { h: 11000, sp: 250, sub: 4 }], drop: 6, recenter: 1250, step: 500, knots: INVENTED },
};

// The triangles are sorted by direction around the middle: only those that the
// camera can see are drawn, in one go (they are there twice, for the turn of the circle).
// How far each sector goes is known in 16 directions as well (reach).
const SECTORS = 16, STEP = (2 * Math.PI) / SECTORS, _view = new THREE.Matrix4(), seen = new Uint8Array(SECTORS);
const DX = Array.from({ length: SECTORS }, (_, j) => Math.cos(j * STEP)), DZ = Array.from({ length: SECTORS }, (_, j) => Math.sin(j * STEP));
// a block of the sector k, r wide on each side of (x, z)
function reach(D, k, x, z, r) {
  for (let j = 0, o = k * SECTORS; j < SECTORS; j++, o++) {
    const d = x * DX[j] + z * DZ[j] + r * (Math.abs(DX[j]) + Math.abs(DZ[j]));
    if (d > D[o]) D[o] = d;
  }
}

export class FarTerrain {
  // inner: the finer ground is there, this one is cut out: the built tiles
  // (mask), or the ground of another FarTerrain.
  // sown: see guessRow.
  constructor(scene, field, kind, { reach = 2000, anisotropy = 4, mask = null, inside = null, slices = null, sown = null } = {}) {
    this.scene = scene;
    this.field = field;
    this.kind = KINDS[kind];
    this.reach = reach;
    this.anisotropy = Math.min(anisotropy, 8);
    this.mask = mask;
    this.inside = inside;
    this.slices = slices;
    this.sown = sown;
    this.extent = this.kind.levels[this.kind.levels.length - 1].h * 2;
    this.center = null; // of what is shown
    this._asked = null; // and of what is being made
    this.ready = true;
    this.onReady = null;
    this.onShow = null;
    const knots = (this.knots = this.kind.knots || EVEN(this.extent / 2)), k = knots.length === 3 ? knots : [knots[0], [2 * knots[0][0], 1], [3 * knots[0][0], 1.5]];
    const dot = new THREE.DataTexture(new Uint8Array([88, 104, 66, 128]), 1, 1);
    dot.colorSpace = THREE.SRGBColorSpace;
    dot.needsUpdate = true;
    this.blank = dot;
    this.uniforms = {
      uFar: { value: dot },
      uSea: { value: field.sea || 0 },
      uPass: { value: field.route && field.route.stats.maxEle > PASS ? 1 : 0 },
      uFarO: { value: new THREE.Vector2() },
      uFarK: { value: new THREE.Vector2(k[0][0], k[1][0]) },
      uFarS: { value: new THREE.Vector3(k[0][1] / k[0][0], (k[1][1] - k[0][1]) / (k[1][0] - k[0][0]), (k[2][1] - k[1][1]) / (k[2][0] - k[1][0])) },
    };
    this.material = landMaterial(this.uniforms);
    this._gen = 0;
    this.mesh = null;
    this._sun = null;
  }

  // How much of the sun the mountains leave to a tree at (x, z), 0 to 1.
  sunAt(x, z) {
    const G = this._sun;
    if (!G) return 1;
    const i = Math.round((x - G.x) / G.s), j = Math.round((z - G.z) / G.s);
    return i < 0 || j < 0 || i >= G.W || j >= G.W ? 1 : G.T[j * G.W + i] / 255;
  }

  // now: at once, not a little in each picture; far: so many times further than usual
  update(x, z, now = false, far = 1) {
    const at = this._asked, { recenter, step } = this.kind;
    if (at && Math.hypot(at[0] - x, at[1] - z) < recenter * far) return;
    const cx = Math.round(x / step) * step, cz = Math.round(z / step) * step, gen = ++this._gen;
    this._asked = [cx, cz];
    this.ready = false;
    const all = now || !this.slices || this.slices.now;
    this._make(gen, cx, cz, all).catch((e) => {
      console.warn('horizon', e);
      if (this._apart) this._apart.drop();
      if (gen === this._gen) this._done();
    });
  }

  _done() {
    this.ready = true;
    if (this.onReady) this.onReady();
  }

  // A job, or the whole of it at once.
  _run(gen, all, job) {
    if (all) return Promise.resolve(atOnce(job));
    return this.slices.do(job, 'horizon', () => gen !== this._gen);
  }

  async _make(gen, cx, cz, all) {
    const { levels, drop } = this.kind, field = this.field, squares = levels.map(({ h, sp, sub }) => ({ h, s: sp / sub }));
    // (before the start: on a thread beside the page, nothing is shown yet)
    const apart = !all && this.slices.beside && !this.slices.now ? landBeside({ field, cx, cz, squares, reach: this.reach, ribs: this.kind.ribs, knots: this.knots, invented: this.knots === INVENTED, sown: !!this.sown, size: PIC }) : null;
    let L = apart ? null : await this._run(gen, all, makeRelief(field, cx, cz, squares, this.reach, this.kind.ribs));
    if (gen !== this._gen || (!L && !apart)) return;
    let g = null;
    if (!this.mesh && L) {
      g = await this._run(gen, all, this._shape(L, cx, cz, drop));
      if (gen !== this._gen || !g) return;
    }
    // (the thread that makes this land waits for its photo: nothing here may wait for a thread before)
    const matter = apart ? matterBeside(this.anisotropy) : null;
    this._apart = apart;
    await Promise.all([rockWall(), alpGround()]);
    if (!apart) await this._run(gen, all, drawMatter(this.anisotropy));
    if (gen !== this._gen) return void (apart && apart.drop());
    // (the first one: something at once)
    if (g) this._show(g, null, cx, cz);
    let read = null, ctx = null, data = null;
    if (field.hasImagery) {
      const geo = field.geo, E = this.extent, cv = document.createElement('canvas');
      cv.width = cv.height = PIC;
      ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#6f7d52';
      ctx.fillRect(0, 0, PIC, PIC);
      const z = this.mask ? geo.midZ : geo.photo.length ? geo.photo[0].z : 0;
      try {
        await geo.drawPhotos(ctx, PIC, cx - E / 2, cz - E / 2, E, z);
      } catch (e) {
        console.warn('horizon photos', e);
      }
      if (gen !== this._gen) return void (apart && apart.drop());
      read = (y, rows) => ctx.getImageData(0, y, PIC, rows).data;
    }
    if (apart) {
      const made = await apart.paint(ctx);
      this._apart = null; // (it holds the picture)
      if (gen !== this._gen) return;
      if (made) ({ L, data } = made);
      else L = await this._run(gen, all, makeRelief(field, cx, cz, squares, this.reach, this.kind.ribs));
      await matter;
      await this._run(gen, all, drawMatter(this.anisotropy));
      if (gen !== this._gen || !L) return;
    }
    data ??= await this._run(gen, all || this.slices.now, paint(field, L, cx, cz, this.knots, read, this.sown));
    if (ctx) ctx.canvas.width = ctx.canvas.height = 0; // (16 MB, now)
    if (gen !== this._gen || !data) return;
    g = await this._run(gen, all || this.slices.now, this._shape(L, cx, cz, drop, data));
    if (gen !== this._gen || !g) return;
    this._sun = { T: L[0].T, W: L[0].W, s: L[0].s, x: cx - L[0].h, z: cz - L[0].h };
    this._show(g, landTexture(data, this.anisotropy), cx, cz);
    this._done();
  }

  // The new ground takes the place of the old one with its picture.
  _show(g, tex, cx, cz) {
    if (!this.mesh) {
      this.mesh = new THREE.Mesh(g, this.material);
      // (after the tiles: what they hide of it is not drawn)
      this.mesh.renderOrder = 3;
      this.mesh.onBeforeRender = (renderer, scene, camera) => this._look(camera);
      this.mesh.matrixAutoUpdate = false;
      this.scene.add(this.mesh);
    } else if (this.mesh.geometry !== g) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
    }
    this.mesh.position.set(cx, 0, cz);
    this.mesh.updateMatrix();
    this.mesh.updateMatrixWorld(true);
    this.uniforms.uFarO.value.set(cx, cz);
    this.uniforms.uSea.value = this.field.sea || 0;
    if (tex) {
      const old = this.uniforms.uFar.value;
      this.uniforms.uFar.value = tex;
      if (old !== this.blank) old.dispose();
    }
    this.center = [cx, cz];
    this.cut();
    if (this.onShow) this.onShow();
  }

  // Its shape: squares one inside the other, cut in blocks of the size of a tile.
  // (picture: what paint made, for the trees of the crests)
  *_shape(L, cx, cz, drop, picture = null) {
    const P = [], Nn = [], S = Array.from({ length: SECTORS }, () => []), { levels } = this.kind, first = [], far = new Float32Array(SECTORS * SECTORS).fill(-1e9);
    let base = 0;
    for (let q = 0; q < levels.length; q++) {
      const { h, sp, sub } = levels[q], G = L[q], n = Math.round((2 * h) / sp), W = n + 1, hole = q ? levels[q - 1].h : 0, hs = new Float32Array(W * W);
      yield;
      for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) {
        const o = b * sub * G.W + a * sub, out = G.H[o] - G.A[o];
        let y = G.H[o];
        // (a crest passes between two points of the mesh: not below it, away from the tiles;
        // as it is where two squares meet, on both sides: no slit between them)
        const x = a * sp - h, z = b * sp - h;
        if (out > 2 && a && b && a < n && b < n && (Math.abs(x) > hole || Math.abs(z) > hole) && !this._tiled(cx + x, cz + z)) {
          let top = y;
          for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) top = Math.max(top, G.H[o + v * G.W + u]);
          y += clamp01((out - 2) / 6) * (top - y);
        }
        hs[b * W + a] = y - drop;
      }
      yield* digWater(this.field, hs, null, cx - h, cz - h, W, sp, drop);
      // (where it meets the next square, twice as coarse: on its straight edges)
      if (q + 1 < levels.length) {
        for (let a = 1; a < n; a += 2) for (const o of [a, n * W + a]) hs[o] = (hs[o - 1] + hs[o + 1]) / 2;
        for (let b = 1; b < n; b += 2) for (const o of [b * W, b * W + n]) hs[o] = (hs[o - W] + hs[o + W]) / 2;
      }
      const at = new Int32Array(W * W).fill(-1), used = (x, z) => !(Math.abs(x) < hole && Math.abs(z) < hole);
      for (let b = 0; b < W; b++) {
        if (b % 16 === 0) yield;
        for (let a = 0; a < W; a++) {
          const x = -h + a * sp, z = -h + b * sp, o = b * W + a;
          if (!used(x, z)) continue;
          at[o] = base + P.length / 3;
          P.push(x, hs[o], z);
          // (its slope: over the whole width of the triangles around)
          const l = Math.max(0, a - 1), r = Math.min(n, a + 1), u = Math.max(0, b - 1), d = Math.min(n, b + 1);
          const nx = (hs[b * W + l] - hs[b * W + r]) / ((r - l) * sp), nz = (hs[u * W + a] - hs[d * W + a]) / ((d - u) * sp), len = Math.hypot(nx, 1, nz);
          Nn.push(Math.round((127 * nx) / len), Math.round(127 / len), Math.round((127 * nz) / len), 0);
        }
      }
      yield;
      // (block after block: 250 m)
      const cells = Math.max(1, Math.round(TILE / sp)), B = n / cells;
      for (let o = 0; o < B * B; o++) {
        if (o % (8 * B) === 0) yield;
        const bi = o % B, bj = Math.floor(o / B), bx = (bi + 0.5) * cells * sp - h, bz = (bj + 0.5) * cells * sp - h, k = Math.floor(Math.atan2(bz, bx) / STEP + SECTORS) % SECTORS, I = S[k];
        if (!q) first.push(k, I.length);
        else if (Math.abs(bx) > hole || Math.abs(bz) > hole) reach(far, k, bx, bz, (cells * sp) / 2);
        for (let b = bj * cells; b < (bj + 1) * cells; b++) for (let a = bi * cells; a < (bi + 1) * cells; a++) {
          const x = -h + (a + 0.5) * sp, z = -h + (b + 0.5) * sp;
          if (Math.abs(x) < hole && Math.abs(z) < hole) continue;
          const o = b * W + a, p = at[o], e = at[o + 1], f = at[o + W], g = at[o + W + 1];
          // (along the shorter of its two diagonals: no saw teeth on the ridges)
          if (Math.abs(hs[o] - hs[o + W + 1]) < Math.abs(hs[o + 1] - hs[o + W])) I.push(p, f, g, p, g, e);
          else I.push(p, f, e, e, f, g);
        }
      }
      if (picture && sp < 200) yield* this._crests(hs, W, sp, h, hole, cx, cz, picture, P, Nn, S, far);
    }
    yield;
    const g = new THREE.BufferGeometry(), nv = P.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(Nn), 4, true));
    // from: where each sector begins; at: and each block of the finest squares
    const from = [0];
    for (let k = 0; k < 2 * SECTORS; k++) from.push(from[k] + S[k % SECTORS].length);
    const N = from[SECTORS], all = new (nv < 65536 ? Uint16Array : Uint32Array)(N), idx = new all.constructor(2 * N);
    yield;
    S.forEach((I, k) => all.set(I, from[k]));
    idx.set(all);
    idx.set(all, N);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, N);
    yield;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const at = new Uint32Array(first.length / 2), sector = new Uint8Array(at.length);
    for (let o = 0; o < at.length; o++) at[o] = from[(sector[o] = first[2 * o])] + first[2 * o + 1];
    g.userData = { all, from, at, sector, far, reach: null, cut: null };
    return g;
  }

  // Can there be tiles here?
  _tiled(x, z) {
    return this.field.routeDistance(x, z) < this.reach + 100;
  }

  // The trees that stand on a crest, against the sky or the land behind: without them it
  // is a clean curve. Upright triangles, that face the middle (the rider is never far
  // from it), where the ground hides what comes after it; small teeth on bare rock.
  *_crests(hs, W, sp, h, hole, cx, cz, picture, P, Nn, S, far) {
    const { uFarK: { value: K }, uFarS: { value: Q } } = this.uniforms, n = W - 1, c = Math.round(n / 2), y0 = hs[c * W + c] + 2, N = Math.round(sp / 12.5);
    const at = (x, z) => {
      const a = Math.max(0, Math.min(n - 1e-3, (x + h) / sp)), b = Math.max(0, Math.min(n - 1e-3, (z + h) / sp)), i = a | 0, j = b | 0, o = j * W + i;
      return lerp(lerp(hs[o], hs[o + 1], a - i), lerp(hs[o + W], hs[o + W + 1], a - i), b - j);
    };
    const to = (p) => {
      const a = Math.abs(p);
      return Math.max(0, Math.min(PIC - 1, Math.floor((0.5 + Math.sign(p) * (Math.min(a, K.x) * Q.x + Math.max(0, Math.min(a, K.y) - K.x) * Q.y + Math.max(0, a - K.y) * Q.z)) * PIC)));
    };
    const rnd = mulberry32(31);
    for (let b = 1; b < n; b++) {
      if (b % 16 === 0) yield;
      for (let a = 1; a < n; a++) {
        const x = -h + a * sp, z = -h + b * sp, r = Math.hypot(x, z);
        if (r < 1500 || r > 8000 || (Math.abs(x) < hole && Math.abs(z) < hole)) continue;
        const y = hs[b * W + a], ux = x / r, uz = z / r, front = (y - at(x - ux * sp, z - uz * sp)) / sp, back = (at(x + ux * sp, z + uz * sp) - y) / sp, eye = (y - y0) / r;
        if (front < eye - 0.05 || back > eye + 0.05 || front - back < 0.08 || this._tiled(cx + x, cz + z)) continue;
        const from = P.length / 3, kind = [];
        for (let q = 0; q <= N; q++) {
          // (a point on the ground, then the top of a tree half way to the next)
          for (const top of q < N ? [0, 1] : [0]) {
            const d = ((q + 0.5 * top + (rnd() - 0.5) * 0.5) / N - 0.5) * sp * 1.1, px = x - uz * d, pz = z + ux * d, m = picture[(to(pz) * PIC + to(px)) * 4 + 3] / 127.5 - 1, up = rnd();
            const tall = m > 0.3 ? 7 + 11 * up : m < -0.4 ? 2 + 7 * up : 0;
            if (top) kind.push(tall);
            P.push(px, at(px, pz) + (top ? tall : -3), pz);
            Nn.push(0, 127, 0, 0);
          }
        }
        const k = Math.floor(Math.atan2(z, x) / STEP + SECTORS) % SECTORS;
        reach(far, k, x, z, sp);
        for (let q = 0; q < N; q++) if (kind[q]) S[k].push(from + 2 * q, from + 2 * q + 2, from + 2 * q + 1);
      }
    }
  }

  // Draws the sectors that this camera can see.
  _look(camera) {
    const g = this.mesh.geometry, { from, reach: R } = g.userData, { min, max } = g.boundingBox, [cx, cz] = this.center;
    if (!R) return;
    const e = _view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    seen.fill(1);
    for (let q = 0; q < 4; q++) {
      // (one of the four sides of what it sees, between two of the directions)
      const i = q >> 1, s = q & 1 ? -1 : 1, x = e[3] + s * e[i], y = e[7] + s * e[4 + i], z = e[11] + s * e[8 + i];
      const d = e[15] + s * e[12 + i] + x * cx + z * cz + Math.max(y * min.y, y * max.y), t = Math.atan2(z, x) / STEP + SECTORS, j = Math.floor(t);
      const u = (Math.hypot(x, z) * Math.sin((j + 1 - t) * STEP)) / Math.sin(STEP), v = (Math.hypot(x, z) * Math.sin((t - j) * STEP)) / Math.sin(STEP);
      for (let k = 0, o = 0; k < SECTORS; k++, o += SECTORS) if (d + u * R[o + (j % SECTORS)] + v * R[o + ((j + 1) % SECTORS)] < 0) seen[k] = 0;
    }
    // (all but the longest row of those that are not seen)
    let run = 0, best = 0, end = -1;
    for (let k = 0; k < 2 * SECTORS; k++) {
      run = seen[k % SECTORS] ? 0 : run + 1;
      if (run > best && run <= SECTORS) {
        best = run;
        end = k;
      }
    }
    const k = (end + 1) % SECTORS;
    g.setDrawRange(from[k], from[k + SECTORS - best] - from[k]);
  }

  // Leaves out the blocks where the finer ground is. Only what changes is sent
  // to the graphics card.
  cut() {
    const m = this.mesh;
    if (!m) return;
    const { h, sp } = this.kind.levels[0], g = m.geometry, D = g.userData, n = Math.round((2 * h) / TILE), per = 6 * Math.round(TILE / sp) ** 2, idx = g.index, N = D.all.length;
    if (!D.cut) D.cut = new Uint8Array(n * n);
    const i0 = Math.round((this.center[0] - h) / TILE), j0 = Math.round((this.center[1] - h) / TILE);
    let hidden = null;
    if (this.mask) {
      const { data, oi, oj } = this.mask;
      if (oi == null) return;
      hidden = (i, j) => i >= oi && j >= oj && i < oi + 32 && j < oj + 32 && data[(j - oj) * 32 + i - oi] > 0;
    } else if (this.inside) {
      // (it goes on a little under the finer one)
      const c = this.inside.center, r = this.inside.extent / 2 - TILE;
      hidden = (i, j) => !!c && Math.abs((i + 0.5) * TILE - c[0]) < r && Math.abs((j + 0.5) * TILE - c[1]) < r;
    } else return;
    let any = false;
    for (let b = 0, o = 0; b < n; b++) for (let a = 0; a < n; a++, o++) {
      const k = hidden(i0 + a, j0 + b) ? 1 : 0;
      if (k === D.cut[o]) continue;
      D.cut[o] = k;
      const s = D.at[o];
      for (const t of [s, s + N]) {
        if (k) idx.array.fill(0, t, t + per);
        else idx.array.set(D.all.subarray(s, s + per), t);
        idx.addUpdateRange(t, per);
      }
      any = true;
    }
    if (any) idx.needsUpdate = true;
    if (!any && D.reach) return;
    D.reach = D.far.slice();
    for (let b = 0, o = 0; b < n; b++) for (let a = 0; a < n; a++, o++) if (!D.cut[o]) reach(D.reach, D.sector[o], (a + 0.5) * TILE - h, (b + 0.5) * TILE - h, TILE / 2);
  }

  dispose() {
    this._gen++;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    const t = this.uniforms.uFar.value;
    if (t !== this.blank) t.dispose();
    this.blank.dispose();
    this.material.dispose();
  }
}
