// The ground: real matter, photographed (grass, dead leaves, needles, soil,
// gravel, scree, rock, pebbles, asphalt, sand, snow...), each with its colour, its relief and
// its height, mixed as they are outdoors. The aerial photo only says what lies
// there and gives the large variations of colour; the layers give what the eye
// sees from the saddle. Where two of them meet the higher one shows: stones
// stand out of the soil, grass comes through the gravel. No straight cut.
//
// A tile near the road also has a "cover" map: how far the asphalt is, and
// what lies under the trees and the bushes (litter, bare soil at their foot,
// shade).
import * as THREE from 'three';
import { photos } from './decoded.js';
import { spread, paint, painting } from './slices.js';
import { TileNoise, mulberry32 } from './noise.js';
import { photoLevel, setPhotoLevel } from './photomats.js';
import { DAY_GLSL, SUN_DIR } from './light.js';
import { onceSent, letGo } from './sent.js';
import { lent, given, forgetLent } from './lent.js';
import { loadPlants } from './plants.js';
import { preloadCars } from './cars.js';
import { preloadAnimals } from './animals.js';
import { noLand, LAND_HEAD, LAND_GLSL } from './land.js';
import { pack } from './packed.js';
import { paintAt, throwFor, unevenHere } from './footing.js';

// size: metres (it divides a tile of 250 m, and 50 m: the second look, turned
// by the angle of the 3-4-5 triangle, repeats at the edges of the tiles too).
// mean: of the picture (linear). gain: its brightness outdoors. ref: the light
// of such a ground in the aerial photos. like: how much it follows the light
// and the hue of the photo. bump: strength of its relief. low: how much its
// hollows lie in the shade for a modest graphics card (a stone: 1).
const LAYERS = {
  GRASS: { grass: 1, low: 0.4, file: 'Grass004', size: 1.5625, mean: [0.1248, 0.159, 0.0346], gain: 0.72, ref: 0.13, like: [0.7, 0.95], bump: 1 },
  DRY: { grass: 0.9, low: 0.4, file: 'leafy_grass', size: 2, mean: [0.3248, 0.2395, 0.1087], gain: 0.72, ref: 0.22, like: [0.7, 0.75], bump: 1 },
  SPROUT: { grass: 0.5, low: 0.6, file: 'brown_mud_leaves_01', size: 1.25, mean: [0.1445, 0.1049, 0.0396], gain: 0.95, ref: 0.16, like: [0.55, 0.7], bump: 1.1 },
  LEAVES: { low: 0.7, file: 'forest_leaves_03', size: 2.5, mean: [0.0705, 0.0534, 0.0345], gain: 1.3, ref: 0.05, like: [0.15, 0.25], bump: 1.1 }, // (its mean once dulled, see DULL)
  NEEDLES: { low: 0.5, file: 'needles', size: 1.5625, mean: [0.0996, 0.0603, 0.0321], gain: 1.25, ref: 0.05, like: [0.15, 0.25], bump: 1 },
  MOSS: { grass: 0.15, low: 0.4, file: 'moss', size: 1.35, mean: [0.0586, 0.0734, 0.022], gain: 1, ref: 0.05, like: [0.15, 0.2], bump: 1.15 },
  SOIL: { low: 0.65, file: 'dry_mud_field_001', size: 3.125, mean: [0.1408, 0.1068, 0.0662], gain: 1.15, ref: 0.21, like: [0.6, 0.35], bump: 1.1 }, // (brown, even in a green meadow)
  GRAVEL: { low: 0.65, file: 'rock_ground_02', size: 1.5625, mean: [0.1946, 0.18, 0.1517], gain: 1.2, ref: 0.24, like: [0.4, 0.2], bump: 1 },
  SCREE: { low: 0.8, file: 'scree_mixed', size: 2.5, mean: [0.228, 0.1972, 0.1494], gain: 1, ref: 0.26, like: [0.5, 0.05], bump: 1.35 },
  ROCK: { file: 'rock_boulder_dry', size: 2.5, mean: [0.3015, 0.277, 0.2502], gain: 0.66, ref: 0.22, like: [0.45, 0.15], bump: 1.6 },
  CLIFF: { file: 'cliff_side', size: 10, mean: [0.2673, 0.2353, 0.2052], gain: 0.78, ref: 0.22, like: [0.45, 0.15], bump: 1.4 },
  PEBBLES: { file: 'ganges_river_pebbles', size: 2.5, mean: [0.2238, 0.1965, 0.1661], gain: 0.9, ref: 0.25, like: [0.3, 0.3], bump: 1.2 },
  ASPHALT: { low: 0.35, file: 'asphalt_04', size: 3.125, mean: [0.2396, 0.2223, 0.2112], gain: 0.5, ref: 0.15, like: [0.5, 0.75], bump: 0.7 }, // (no cracks: they would be drawn again and again)
  // (these only where a route has some, see needed())
  FIELD: { low: 0.6, file: 'farm_soil', size: 2, mean: [0.0974, 0.0507, 0.0214], gain: 1.75, ref: 0.1, like: [0.75, 0.95], bump: 1.4, or: 'SOIL' },
  STRAW: { low: 0.4, file: 'stubble', size: 1.5625, mean: [0.1976, 0.1529, 0.0907], gain: 1.5, ref: 0.24, like: [0.6, 0.35], bump: 1.2, or: 'DRY' },
  SAND: { low: 0.36, file: 'sand_grain', size: 1.5625, mean: [0.4237, 0.3406, 0.2078], gain: 1.07, ref: 0.26, like: [0.35, 0.1], bump: 0.8, or: 'GRAVEL' },
  SNOW: { low: 0.95, file: 'snow_crust', size: 3.125, mean: [0.7517, 0.7591, 0.7741], gain: 1.055, ref: 0.6, like: [0, 0], bump: 0.7, or: 'GRAVEL' },
};
// The snow, one and the same on the ground and on the rock (cliffs.js): clean;
// the dirt of its last metre; in the shade, where the sky alone lights it.
export const SNOW_TONE = 'vec3(0.793, 0.801, 0.817)', SNOW_DIRT = 'vec3(0.8, 0.755, 0.69)', SNOW_BLUE = 'vec3(0.91, 0.98, 1.09)';
// The folds the wind has laid in the snow, one and the same here, on the rock
// and far away: 35 m and 8 m from crest to crest, gentle on the side the wind
// comes from, a sharp crest, a hollow behind it. p: metres in the world (x, z);
// px: metres a pixel covers there; rag: a noise from 0 to 1, the crests are
// ragged by it (0.5: they are not). Given back: how steeply the snow rises
// there (xy: along x and z, metres per metre), how deep in the shade of a crest
// (z, 0 to 1), how much of its grain shows (w: it is calm on the windward side).
export const SNOW_SHADE = 'vec3(0.8, 0.95, 1.15)', SNOW_FOLDS = `
vec4 snowFolds(vec2 p, float px, float rag) {
  float s = dot(p, vec2(0.8, 0.6)), c = dot(p, vec2(-0.6, 0.8));
  // (the crests wander, end and begin again, never at the same distance)
  vec3 u = vec3(s * 0.013 + 0.6, s * 0.047 + 1.0, s * 0.13 + 2.0), cu = cos(u), su = sin(u);
  vec4 a = vec4(c * 0.041 + 1.7 * su.x, c * 0.019 - s * 0.007 + 2.1, c * 0.083 + 0.9 * su.y, c * 0.057 + s * 0.031 + 0.4), sn = sin(a), cs = cos(a);
  vec2 f = vec2(s / 35.0 + 0.3 * sn.x + 0.55 * sn.y + 0.3 * su.y, s / 8.0 + 0.45 * sn.z + 0.9 * sn.x + 0.5 * su.z + (rag - 0.5) * 0.3);
  // (which way they rise: along the wind and beside it)
  vec2 ds = vec2(0.02857 + 0.00663 * cs.x * cu.x - 0.00385 * cs.y + 0.0141 * cu.y, 0.125 + 0.019 * cs.z * cu.y + 0.0199 * cs.x * cu.x + 0.065 * cu.z);
  vec2 dc = vec2(0.0123 * cs.x + 0.01045 * cs.y, 0.0374 * cs.z + 0.0369 * cs.x);
  // (how sharp: here and there only; the small ones in a few places)
  vec2 q = fract(f), no = fract(sin(floor(f) * vec2(12.9898, 39.346)) * 437.585);
  vec2 sharp = vec2(smoothstep(-0.35, 0.85, sn.w * 0.7 + cs.y * cu.x * 0.5), smoothstep(0.2, 0.75, cs.w * 0.75 + sn.z * cu.z * 0.45) * smoothstep(0.25, 0.6, no.y));
  // (none that a pixel cannot show)
  vec2 high = vec2(2.0 * (0.45 + 0.55 * sharp.x) * (0.7 + 0.3 * no.x), 0.1 + 0.26 * sharp.y) * (1.0 - smoothstep(vec2(5.0, 1.0), vec2(16.0, 3.2), vec2(px)));
  // (0.72 of the way up, the rest down: steep at once, then into the hollow)
  vec2 soft = max(vec2(0.13, 0.2) * (1.0 - sharp) + 0.012, px * vec2(0.03, 0.125)), lee = smoothstep(0.72 - soft, 0.72 + soft, q), v = clamp(q / 0.72, 0.0, 1.0), e1 = clamp((q - 0.72) / 0.28, 0.0, 1.0);
  vec2 g = high * mix(1.72 * smoothstep(0.0, 0.35, v) * (1.15 - 0.3 * v), -10.7 * (1.0 - e1) * (1.0 - e1), lee), dark = lee * (1.0 - smoothstep(0.05, 0.9, e1)) * sharp * sqrt(sharp) * smoothstep(vec2(0.0), vec2(0.3, 0.15), high);
  float along = dot(g, ds), beside = dot(g, dc);
  // (the side away from the wind lies in a soft shade; its grain shows around the
  // sharp crests, in the hollows and in a few places more)
  return vec4(vec2(0.8, 0.6) * along + vec2(-0.6, 0.8) * beside, min(1.0, 0.85 * (dark.x + dark.y) + clamp(-2.4 * along, 0.0, 0.45)), clamp(0.2 + 0.8 * max(sharp.y, lee.x * sharp.x) + 0.7 * smoothstep(0.15, 0.75, sn.x * cs.w), 0.0, 1.0));
}
`;
const NAMES = Object.keys(LAYERS);
export const layerOf = (n) => NAMES.indexOf(n);
export const lookOf = (n) => LAYERS[n];
const layer = layerOf;
// The same picture at another scale: the small gravel of a yard.
const MORE = [{ id: 'FINE', of: 'GRAVEL', size: 0.78125, low: 0.5 }];
// (how bright the picture of a layer is: linear)
export const layerLight = (n) => 0.2126 * LAYERS[n].mean[0] + 0.7152 * LAYERS[n].mean[1] + 0.0722 * LAYERS[n].mean[2];

// ----------------------------------------------------------- the pictures ---
// Two arrays of textures (colour + height, relief), and one of soft noises:
// one reading each for every layer. Decoded before each ride, and given back
// once the graphics card has them.
const sets = new Map();
let noise = null;

// Which layers this route may show (all of them when nothing is known of it):
// the others are not decoded nor sent, another stands for them.
let skip = '';
function needed(route) {
  const Y = route && (route.y || route.ele), out = [];
  if (Y && Y.length) {
    let lo = Infinity, hi = -Infinity;
    for (const y of Y) {
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    if (hi < 1600) out.push('SNOW');
    if (lo > 1200) out.push('FIELD', 'STRAW');
  }
  skip = out.join();
}
const here = () => NAMES.filter((k) => !skip.split(',').includes(k));

// While the ground is drawn from above for the grass (blades.js): its colour
// and what grows there, without the light. And whether there is such grass.
export const CAPTURE = { value: 0 }, BLADES = { value: 0 };
// (1: no pass of the picture darkens what touches the ground, its shade must)
export const CLOSE = { value: 0 };

function noiseTexture() {
  if (noise && (noise.version || noise.userData.asked === painting.for)) return noise;
  const t = new THREE.DataTexture(null, 256, 256);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.userData.asked = painting.for;
  paint(paintNoise(t), 'tuile');
  return (noise = t);
}
function* paintNoise(t) {
  const N = 256, d = new Uint8Array(N * N * 4), rnd = mulberry32(77);
  const f = [new TileNoise(31, 8, 5), new TileNoise(32, 8, 4), new TileNoise(33, 8, 4)];
  for (let j = 0; j < N; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < N; i++) {
      const o = (j * N + i) * 4;
      for (let k = 0; k < 3; k++) d[o + k] = Math.max(0, Math.min(255, 127.5 + 127.5 * f[k].fbm(i / N, j / N)));
      d[o + 3] = rnd() * 255;
    }
  }
  t.image.data = d;
  t.needsUpdate = true;
}

// The ground seen from 5 m on, 12.5 x 12.5 m of it ready made: two photographs
// enlarged (their grain is the one of a meadow seen from afar) and the clumps
// its plants grow in. One reading says how the ground leans there (rg), how
// much light comes down between the plants (b, as a factor of 2) and which
// plants grow (a). It repeats without a seam.
const CLUMPS = 12.5, CN = 512;
let clumps = null;
function clumpTexture() {
  if (clumps) return clumps;
  // (until the photographs are there: flat)
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (clumps = t);
}

// A, B: { c, n }, the pixels of the two photographs (colour; relief and
// height), CN x CN. A few milliseconds at a time.
function* clumpJob(A, B) {
  // the clumps, on a coarse grid: how high, which plants, how much light
  const N = CN, M = N / 4, G = 14, S = CLUMPS / G, rnd = mulberry32(4711), list = [], soft = new TileNoise(41, 3, 5), rough = new TileNoise(43, 20, 3);
  for (let k = 0; k < G * G; k++) list.push({ x: rnd(), z: rnd(), r: 0.62 + 0.8 * rnd() * rnd(), h: 0.25 + 0.75 * rnd(), t: rnd(), a: rnd() * 6.28 });
  const H = new Float32Array(M * M), T = new Float32Array(M * M), Q = new Float32Array(M * M);
  for (let j = 0; j < M; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < M; i++) {
      const u = (i / M) * G, v = (j / M) * G, ci = Math.floor(u), cj = Math.floor(v), o = j * M + i, w = rough.fbm(i / M, j / M), s = soft.fbm(i / M, j / M);
      let sum = 1e-3, top = 0, t = 5e-4;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const c = list[((cj + b + G) % G) * G + ((ci + a + G) % G)], x = (u - ci - a - c.x) * S, z = (v - cj - b - c.z) * S;
        // (round, but ragged; they melt into one another)
        const q = Math.max(0, Math.hypot(x, z) / c.r + 0.35 * w + 0.12 * Math.sin(3 * Math.atan2(z, x) + c.a));
        if (q >= 1) continue;
        const h = c.h * (1 - q * q) ** 1.5, e = h * h * h;
        sum += e;
        top += h * e;
        t += c.t * e;
      }
      H[o] = (0.34 * top) / sum + 0.04 * w + 0.3 * s;
      T[o] = (0.5 * t) / sum + 0.4 * s;
      Q[o] = (0.55 * top) / sum + 0.12 * s;
    }
  }
  // the light of the photographs, over their mean
  const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
  for (const p of [A, B]) {
    const L = (p.L = new Float32Array(N * N));
    let m = 0;
    for (let i = 0; i < N * N; i++) {
      if (i % 65536 === 0) yield;
      m += L[i] = 0.2126 * linear[p.c[i * 4]] + 0.7152 * linear[p.c[i * 4 + 1]] + 0.0722 * linear[p.c[i * 4 + 2]];
    }
    m /= N * N;
    for (let i = 0; i < N * N; i++) L[i] = Math.max(0.35, Math.min(2.1, L[i] / m));
  }
  const d = new Uint8ClampedArray(N * N * 4), k = M / CLUMPS / 2, W = [0, 0, 0, 0];
  for (let j = 0; j < N; j++) {
    if (j % 16 === 0) yield;
    const y = j / 4, b = Math.floor(y), fy = y - b, rows = [(b + M - 1) % M, b, (b + 1) % M, (b + 2) % M].map((r) => r * M);
    for (let i = 0; i < N; i++) {
      const x = i / 4, a = Math.floor(x), fx = x - a, a0 = (a + M - 1) % M, a2 = (a + 1) % M, a3 = (a + 2) % M, o = j * N + i, q = (N - 1 - i) * N + j; // (the second one: a quarter turned)
      W[0] = (1 - fx) * (1 - fy);
      W[1] = fx * (1 - fy);
      W[2] = (1 - fx) * fy;
      W[3] = fx * fy;
      const [r0, r1, r2, r3] = rows, at = (F) => F[r1 + a] * W[0] + F[r1 + a2] * W[1] + F[r2 + a] * W[2] + F[r2 + a2] * W[3];
      const gx = H[r1 + a0] * W[0] + H[r1 + a] * W[1] + H[r2 + a0] * W[2] + H[r2 + a] * W[3] - H[r1 + a2] * W[0] - H[r1 + a3] * W[1] - H[r2 + a2] * W[2] - H[r2 + a3] * W[3];
      const gz = H[r0 + a] * W[0] + H[r0 + a2] * W[1] + H[r1 + a] * W[2] + H[r1 + a2] * W[3] - H[r2 + a] * W[0] - H[r2 + a2] * W[1] - H[r3 + a] * W[2] - H[r3 + a2] * W[3];
      d[o * 4] = 128 + 102 * gx * k + 0.44 * (A.n[o * 4] - 128) + 0.32 * (B.n[q * 4 + 1] - 128);
      d[o * 4 + 1] = 128 + 102 * gz * k - 0.44 * (A.n[o * 4 + 1] - 128) + 0.32 * (B.n[q * 4] - 128);
      d[o * 4 + 2] = 132 * (0.38 + 0.62 * A.L[o]) * (0.5 + 0.5 * B.L[q]) * (0.74 + at(Q));
      d[o * 4 + 3] = 255 * (0.22 + at(T) + 0.1 * (A.L[o] - 1));
    }
  }
  return new Uint8Array(d.buffer);
}

const srgb8 = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

// (a modest graphics card: few readings, but sharp ones)
// For the last pass: the pictures of the ground, and for each kind (see
// fineTell in weather.js) how many of them in a metre, and where it lies there.
export function groundGrain() {
  const p = pictures(), rows = [...NAMES.map((k) => LAYERS[k].size), ...MORE.map((m) => m.size)];
  return groundLite() ? { map: p.col, kinds: rows.map((s, i) => new THREE.Vector2(1 / s, p.at[i])) } : null;
}
export const groundLite = () => !!photoLevel().lite;
const sharp = () => Math.max(4, photoLevel().aniso);

// (once: kept for the next rides)
let clumpsDone = false;
async function bakeClumps(images) {
  const c = document.createElement('canvas');
  c.width = c.height = CN;
  const g = c.getContext('2d', { willReadFrequently: true }), px = [], rest = () => new Promise((f) => setTimeout(f));
  for (const im of images) {
    g.drawImage(im, 0, 0, CN, CN);
    px.push(g.getImageData(0, 0, CN, CN).data);
    await rest();
  }
  const job = clumpJob({ c: px[0], n: px[1] }, { c: px[2], n: px[3] }), t = clumpTexture();
  for (let last = performance.now(); ; ) {
    const r = job.next();
    if (r.done) {
      t.dispose(); // (another size: it is created again)
      t.image = { data: r.value, width: CN, height: CN };
      t.needsUpdate = true;
      clumpsDone = true;
      return;
    }
    if (performance.now() - last < 3) continue;
    await rest();
    last = performance.now();
  }
}

function pictures() {
  // (the light version has no use for the slopes: a set of its own)
  const S = photoLevel().ground, lite = groundLite(), id = S + (lite ? 'L' : '') + skip;
  if (sets.has(id)) return sets.get(id);
  const list = here(), n = list.length, one = (depth, px) => {
    const t = new THREE.DataArrayTexture(px, 1, 1, depth);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    return t;
  };
  // (until they are decoded: plain means)
  const c1 = new Uint8Array(n * 4), n1 = new Uint8Array(n * 2).fill(128);
  list.forEach((k, i) => c1.set([...LAYERS[k].mean.map(srgb8), 128], i * 4));
  const col = one(n, c1), nrm = one(n, n1);
  col.format = THREE.RGBAFormat;
  col.colorSpace = THREE.SRGBColorSpace;
  nrm.format = THREE.RGFormat;
  col.needsUpdate = nrm.needsUpdate = true;
  pack(col, 'both'), pack(nrm, 'pair');
  const at = NAMES.map((k) => list.indexOf(list.includes(k) ? k : LAYERS[k].or)), set = { col, nrm, ready: null, at: new Float32Array([...at, ...MORE.map((m) => at[layer(m.of)])]) };
  sets.set(id, set);
  set.ready = (async () => {
    const C = new Uint8Array(S * S * 4 * n), N = lite ? null : new Uint8Array(S * S * 2 * n);
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    const px = (im) => {
      g.drawImage(im, 0, 0, S, S);
      return g.getImageData(0, 0, S, S).data;
    };
    const two = {};
    await Promise.all(list.map(async (k, l) => {
      const f = 'assets/materials/ground/' + LAYERS[k].file, both = [f + '_c.jpg', f + '_n.jpg'];
      if (lite && !clumpsDone && (k === 'SPROUT' || k === 'GRASS')) two[k] = both;
      const o4 = l * S * S * 4, o2 = l * S * S * 2;
      await photos(both, ([a, b]) => spread((function* () {
        const p = px(a);
        C.set(p, o4);
        letGo(p);
        yield;
        const q = px(b);
        for (let i = 0; i < S * S; i++) {
          if (i % 131072 === 0) yield;
          C[o4 + i * 4 + 3] = q[i * 4 + 2]; // (height)
          if (lite) continue;
          N[o2 + i * 2] = q[i * 4];
          N[o2 + i * 2 + 1] = q[i * 4 + 1];
        }
        letGo(q);
      })()), S);
    }));
    if (two.SPROUT && two.GRASS) await photos([...two.SPROUT, ...two.GRASS], bakeClumps, CN);
    c.width = c.height = 0;
    for (const [t, data] of lite ? [[col, C]] : [[col, C], [nrm, N]]) {
      t.dispose(); // (another size: it is created again)
      t.image = { data, width: S, height: S, depth: n };
      t.anisotropy = sharp();
      t.needsUpdate = true;
      onceSent(t, () => {
        set.sent = true;
        letGo(data);
      });
    }
  })().catch((e) => console.warn('ground', e && e.message));
  return set;
}

// The end of a ride: what was given back is decoded again for the next one.
export function forgetGround() {
  for (const [S, set] of sets) {
    if (!set.sent) continue;
    set.col.dispose();
    set.nrm.dispose();
    sets.delete(S);
  }
  forgetLent();
}

// Before the world is built: the pictures of the ground, decoded.
export function preloadGround(quality, route = null) {
  setPhotoLevel(quality);
  needed(route);
  return Promise.all([pictures().ready, loadPlants(), preloadCars(), preloadAnimals()]);
}

// (the rock of the country, over the layers of rock and of scree: see cliffs.js)
export const ROCK_TONE = { value: new THREE.Vector3(1, 1, 1) };
export function groundUniforms(cover = null, land = null) {
  const p = pictures();
  for (const t of [p.col, p.nrm]) t.anisotropy = sharp();
  return { uGC: { value: p.col }, uGN: { value: p.nrm }, uNz: { value: noiseTexture() }, uClumps: { value: clumpTexture() }, uCover: { value: cover || noCover() }, uLand: { value: land || noLand() }, uGL: { value: p.at }, uCapture: CAPTURE, uBlades: BLADES, uClose: CLOSE, uRock: ROCK_TONE };
}

// -------------------------------------------------------------- the cover ---
// RGBA over a tile: R litter, G bare soil at the foot of a plant, B distance
// to the edge of the route's asphalt (-2 to 14 m), A shade: of leaves up to
// LEAFY (flecks of sun in it), darker behind a house.
const E0 = -2, E1 = 14, LEAFY = 204;
// (so little litter that none is seen: the mark of the stones at the foot of a
// rock, see foots in cliffs.js. Bare soil without it: a plant, a house)
export const FALLEN = 4;
let blank = null;
const noCover = () => {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([0, 0, 255, 0]), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
};

// (on the ground: which way the shadows go, how long for one metre of height)
const AWAY = (() => {
  const l = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  return [-SUN_DIR.x / l, -SUN_DIR.z / l, l / SUN_DIR.y];
})();

// How far it is from (x, z) to the outline P, toward the sun.
function sunward(P, x, z) {
  const [ux, uz] = AWAY, n = P.length;
  let near = Infinity, inside = false;
  for (let i = 0; i < n; i += 2) {
    const j = (i + 2) % n, ax = P[i] - x, az = P[i + 1] - z, ex = P[j] - P[i], ez = P[j + 1] - P[i + 1], den = ex * uz - ez * ux;
    if (Math.abs(den) < 1e-9) continue;
    const s = (ax * uz - az * ux) / -den, t = (ax * ez - az * ex) / den;
    if (s < 0 || s >= 1 || t < 0) continue;
    inside = !inside;
    near = Math.min(near, t);
  }
  return inside ? 0 : near;
}

export class Cover {
  constructor(x0, z0, S, C) {
    // (its first and last texels are centred on the edges of the tile, as those
    // of the tile beside it: no seam)
    const h = S / (2 * (C - 1));
    Object.assign(this, { x0: x0 - h, z0: z0 - h, S: S + 2 * h, C });
    this.across = null;
    this.d = lent(C * C * 4);
    new Uint32Array(this.d.buffer).fill(0x00ff0000); // (0, 0, 255, 0)
    this.tex = new THREE.DataTexture(this.d, C, C);
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = true;
    this.tex.needsUpdate = true;
  }

  _box(x, z, r) {
    const k = this.C / this.S, a = (x - this.x0) * k - 0.5, b = (z - this.z0) * k - 0.5, q = r * k, C1 = this.C - 1;
    const u0 = Math.max(0, Math.ceil(a - q)), u1 = Math.min(C1, Math.floor(a + q)), v0 = Math.max(0, Math.ceil(b - q)), v1 = Math.min(C1, Math.floor(b + q));
    return { a, b, u0, u1, v0, v1, k };
  }

  // (a job, in small steps)
  *route(route, half) {
    const { x0, z0, S, C, d } = this, m = half + E1 + (route.extraMost || 0), k = S / C;
    const { x: X, z: Z } = route;
    let done = 0;
    for (let i = 0; i + 1 < route.n; i++) {
      const ax = X[i], az = Z[i], bx = X[i + 1], bz = Z[i + 1];
      if (Math.max(ax, bx) < x0 - m || Math.min(ax, bx) > x0 + S + m || Math.max(az, bz) < z0 - m || Math.min(az, bz) > z0 + S + m) continue;
      if (++done % 5 === 0) yield;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1e-9, h0 = half + (route.extra ? route.extra[i] : 0), dh = route.extra ? route.extra[i + 1] - route.extra[i] : 0;
      const u0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - x0) / k)), u1 = Math.min(C - 1, Math.ceil((Math.max(ax, bx) + m - x0) / k));
      const v0 = Math.max(0, Math.floor((Math.min(az, bz) - m - z0) / k)), v1 = Math.min(C - 1, Math.ceil((Math.max(az, bz) + m - z0) / k));
      for (let v = v0; v <= v1; v++) {
        const z = z0 + (v + 0.5) * k;
        for (let u = u0; u <= u1; u++) {
          const x = x0 + (u + 0.5) * k;
          let t = ((x - ax) * vx + (z - az) * vz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + vx * t - x, pz = az + vz * t - z, e = Math.sqrt(px * px + pz * pz) - (h0 + dh * t);
          if (e >= E1) continue;
          const q = e <= E0 ? 0 : (((e - E0) / (E1 - E0)) * 255 + 0.5) | 0, o = (v * C + u) * 4 + 2;
          if (q < d[o]) d[o] = q;
        }
      }
    }
    if (!done) return;
    yield;
    yield* this._across();
  }

  // How many texels away the asphalt of the route is, toward the sun (255: none,
  // or too far). The road shows no shadow: what came over it would be a stain.
  *_across() {
    const { C, d } = this, wide = Math.abs(AWAY[0]) > Math.abs(AWAY[1]), [m, n] = wide ? AWAY : [AWAY[1], AWAY[0]], F = new Uint8Array(C * C).fill(255), a = (E0 / (E0 - E1)) * 255 - 4;
    let any = false;
    for (let i = 0; i < C; i++) {
      if (i % 48 === 47) yield;
      const p = m > 0 ? i : C - 1 - i, q = m > 0 ? p - 1 : p + 1, by = Math.floor(((i - 1) * n) / Math.abs(m)) - Math.floor((i * n) / Math.abs(m));
      for (let r = 0; r < C; r++) {
        const o = wide ? r * C + p : p * C + r, r2 = r + by;
        if (d[o * 4 + 2] < a) {
          F[o] = 0;
          any = true;
        } else if (i && r2 >= 0 && r2 < C) F[o] = Math.min(255, F[wide ? r2 * C + q : q * C + r2] + 1);
      }
    }
    this.across = any ? F : null;
    this.pace = (this.S / C) * Math.hypot(1, n / m); // (one of them, in metres)
  }

  // what lies round a plant: litter out to the edge of its crown (one tree has
  // little, a wood much), bare soil at its foot, shade
  plant(x, z, { crown, litter = 1, foot = 1, soil = 1, shade = 0 }) {
    // (the leaves lie further out than its branches reach)
    const R = crown * 1.2 + (crown > 0.9 ? 0.9 : 0), { a, b, u0, u1, v0, v1, k } = this._box(x, z, Math.max(R, foot)), { d, C } = this;
    for (let v = v0; v <= v1; v++) {
      for (let u = u0; u <= u1; u++) {
        const r = Math.sqrt((u - a) * (u - a) + (v - b) * (v - b)) / k, o = (v * C + u) * 4;
        const f = Math.min(1, Math.max(0, (R - r) / (R * 0.6))), g = 153 * soil * Math.min(1, Math.max(0, (foot - r) / (foot * 0.75))), s = 255 * shade * Math.min(1, Math.max(0, (crown * 1.05 - r) / (crown * 0.55)));
        // (none on what lies along a house nor on fallen stones, both above 153)
        if (d[o] !== FALLEN && d[o + 1] <= 153) d[o] = Math.min(255, d[o] + 255 * litter * f);
        if (g > d[o + 1]) d[o + 1] = g;
        if (s > d[o + 3]) d[o + 3] = Math.min(s, LEAFY);
      }
    }
  }

  // no dead leaves nor bare soil, nor the ferns that stand there, around (x, z);
  // true if some of it is here
  clear(x, z, R) {
    if (x < this.x0 - R || z < this.z0 - R || x > this.x0 + this.S + R || z > this.z0 + this.S + R) return false;
    const { a, b, u0, u1, v0, v1, k } = this._box(x, z, R), { d, C } = this;
    for (let v = v0; v <= v1; v++) {
      for (let u = u0; u <= u1; u++) {
        const o = (v * C + u) * 4, f = Math.min(1, Math.max(0, (R - Math.hypot(u - a, v - b) / k) / 0.5));
        if (d[o] !== FALLEN) d[o] *= 1 - f;
        d[o + 1] *= 1 - f;
      }
    }
    return true;
  }

  // The shadow of a crown (its radius, from which height to which) and of its
  // trunk, laid on the ground away from the sun: for a picture without shadow
  // maps.
  cast(x, z, { crown, lo, hi, cone = false, k = 1 }) {
    const [ux, uz, l] = AWAY, end = hi * l, s0 = lo * l, mid = (s0 + end) / 2, half = Math.hypot(crown, (end - s0) / 2), { d, C, across: F } = this;
    const a0 = this._box(x + ux * mid, z + uz * mid, half + 1);
    for (let v = a0.v0; v <= a0.v1; v++) {
      for (let u = a0.u0; u <= a0.u1; u++) {
        const px = (u + 0.5) / a0.k + this.x0 - x, pz = (v + 0.5) / a0.k + this.z0 - z, s = px * ux + pz * uz, c = Math.abs(px * uz - pz * ux);
        const o = (v * C + u) * 4 + 3;
        if (F && F[o >> 2] < 255 && F[o >> 2] * this.pace < s - 1) continue;
        // (a fir: a disc and its point; the others: an egg)
        const q = !cone ? Math.sqrt(((s - mid) / half) ** 2 + (c / crown) ** 2) : s < s0 ? Math.sqrt((s - s0) ** 2 + c * c) / crown : c / Math.max(0.05, crown * (1 - (s - s0) / (end - s0)));
        let a = Math.min(1, Math.max(0, (1.12 - q) * 2.6));
        if (s > 0 && s < mid) a = Math.max(a, 0.85 * Math.min(1, Math.max(0, 1.5 - c * 3)));
        if (a <= 0) continue;
        // (never as dark as behind a house: LEAFY)
        if (d[o] < LEAFY) d[o] = LEAFY - (LEAFY - d[o]) * (1 - a * k);
      }
    }
  }

  // How much is left of it before the doors [x, z, half as wide], 1 to 0.25.
  _trodden(doors, x, z) {
    let free = 1;
    for (let i = 0; i < doors.length; i++) {
      const q = doors[i], dx = x - q[0], dz = z - q[1];
      free = Math.min(free, 0.25 + 0.75 * Math.max(0, Math.sqrt(dx * dx + dz * dz) - q[2] + 0.35));
    }
    return free;
  }

  // A house (its outline, so high): what lies along its walls (footing.js), and
  // its shadow if there are no shadow maps.
  house(pts, high, shadow, b0) {
    const { d, C, across: F } = this, k = C / this.S, n = pts.length, P = new Float64Array(n);
    for (let i = 0; i < n; i++) P[i] = (pts[i] - (i & 1 ? this.z0 : this.x0)) * k; // (in texels)
    const gaps = b0 && b0.gaps && b0.gaps.length ? b0.gaps : null;
    let turn = 0;
    for (let i = 0; i < n; i += 2) turn += P[i] * P[(i + 3) % n] - P[(i + 2) % n] * P[i + 1];
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n, ax = P[i], az = P[i + 1], ex = P[j] - ax, ez = P[j + 1] - az, l2 = ex * ex + ez * ez || 1e-9;
      const long = Math.sqrt(l2), to = (turn > 0 ? 1 : -1) / long, [much, wide] = paintAt(b0, ez * to, -ex * to), w = wide * 1.5 * k, id = Math.round(pts[i] * 3 + pts[i + 1] * 7);
      // (as wide as it can get, and the doors that are near enough)
      const most = 1.42 * wide, strip = much > 153, reach = strip ? most + 0.21 : most, far = (reach * k) ** 2;
      let doors = null;
      if (gaps) for (const q of gaps) {
        const x = (q[0] - this.x0) * k - ax, z = (q[1] - this.z0) * k - az, t = Math.max(0, Math.min(1, (x * ex + z * ez) / l2));
        if (Math.hypot(ex * t - x, ez * t - z) / k < reach + q[2] + 0.7) (doors ||= []).push(q);
      }
      throwFor(long / k, id);
      const metres = 1 / k, along = 1 / (long * k), across = 1 / l2, first = unevenHere(0), last = unevenHere(long / k);
      const v1 = Math.min(C - 1, Math.ceil(Math.max(az, az + ez) + w));
      for (let v = Math.max(0, Math.floor(Math.min(az, az + ez) - w)); v <= v1; v++) {
        // (the piece of wall beside this row)
        const y = v + 0.5 - az, t0 = Math.abs(ez) > 0.01 ? Math.max(0, Math.min(1, (y - w) / ez)) : 0, t1 = Math.abs(ez) > 0.01 ? Math.max(0, Math.min(1, (y + w) / ez)) : 1;
        const u0 = Math.max(0, Math.floor(ax + Math.min(ex * t0, ex * t1) - w)), u1 = Math.min(C - 1, Math.ceil(ax + Math.max(ex * t0, ex * t1) + w));
        const yz = y * ez, yx = y * ex, y2 = y * y, z2 = (ez - y) * (ez - y);
        for (let u = u0, o = (v * C + u0) * 4 + 1; u <= u1; u++, o += 4) {
          // (s: beside the wall, or before its first or its last corner)
          const x = u + 0.5 - ax, s = x * ex + yz, c = s <= 0 ? x : s >= l2 ? ex - x : x * ez - yx, q2 = s <= 0 ? c * c + y2 : s >= l2 ? c * c + z2 : c * c * across;
          // (nothing this far away, or as much of it already)
          if (q2 >= far) continue;
          const m = Math.sqrt(q2) * metres;
          if (much * Math.min(1, strip ? (most - m) / 0.6 + 0.35 : 1 - m / most) <= d[o]) continue;
          // (wider here, narrower there; a strip has an edge, soil has none)
          const un = s <= 0 ? first : s >= l2 ? last : unevenHere(s * along), at = wide * (1 + 0.42 * un);
          let g = much * (0.86 + 0.14 * un) * Math.max(0, Math.min(1, strip ? (at - m) / 0.6 + 0.35 : 1 - m / at));
          // (before a door people walk)
          if (doors) g *= this._trodden(doors, (u + 0.5) * metres + this.x0, (v + 0.5) * metres + this.z0);
          if (g > d[o]) d[o] = g;
        }
      }
    }
    if (!shadow) return;
    // its shadow: the outline moved away from the sun, with all it sweeps. Row
    // by row, each cut in four, from where to where it goes
    const sx = AWAY[0] * AWAY[2] * high * k, sz = AWAY[1] * AWAY[2] * high * k, row = new Float32Array(C + 1);
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < n; i += 2) {
      lo = Math.min(lo, P[i], P[i] + sz);
      hi = Math.max(hi, P[i], P[i] + sz);
    }
    for (let v = Math.max(0, Math.floor(lo)), v1 = Math.min(C - 1, Math.floor(hi)); v <= v1; v++) {
      row.fill(0);
      for (let q = 0; q < 4; q++) {
        const y = v + 0.125 + q * 0.25, from = [], at = [];
        for (let i = 0; i < n; i += 2) {
          const j = (i + 2) % n, ax = P[i], az = P[i + 1], bx = P[j], bz = P[j + 1];
          if (y < Math.min(az, bz) + Math.min(0, sz) || y > Math.max(az, bz) + Math.max(0, sz)) continue;
          let a = Infinity, b = -Infinity;
          const cut = (x0, z0, x1, z1) => {
            if (z0 > y === z1 > y) return;
            const x = x0 + ((x1 - x0) * (y - z0)) / (z1 - z0);
            a = Math.min(a, x);
            b = Math.max(b, x);
          };
          cut(ax, az, bx, bz);
          if (b > -Infinity) at.push(b);
          cut(ax + sx, az + sz, bx + sx, bz + sz);
          cut(ax, az, ax + sx, az + sz);
          cut(bx, bz, bx + sx, bz + sz);
          if (a < b) from.push([a, b]);
        }
        at.sort((a, b) => a - b);
        for (let i = 0; i + 1 < at.length; i += 2) from.push([at[i], at[i + 1]]);
        from.sort((a, b) => a[0] - b[0]);
        for (let i = 0, end = 0; i < from.length; i++) {
          const a = Math.max(end, from[i][0]), b = Math.min(C, from[i][1]);
          if (b <= a) continue;
          for (let u = a | 0; u < b; u++) row[u] += Math.min(b, u + 1) - Math.max(a, u);
          end = b;
        }
      }
      for (let u = 0, o = v * C * 4 + 3; u < C; u++, o += 4) {
        if (row[u] <= 0) continue;
        const f = F ? F[o >> 2] : 255;
        if (f < 255 && f * this.pace * k < Math.hypot(sx, sz) && f * this.pace * k < sunward(P, u + 0.5, v + 0.5)) continue;
        d[o] = Math.max(d[o], 63.75 * row[u]);
      }
    }
  }

  // Everything is painted: sent once more, then given back.
  done() {
    this.tex.needsUpdate = true;
    const d = this.d;
    onceSent(this.tex, () => given(d));
    this.d = null;
  }

  dispose() {
    this.tex.dispose();
  }
}

// -------------------------------------------------------------- the shader ---
const V3 = (a) => `vec3(${a.map((v) => v.toFixed(4)).join(', ')})`;
const F = (v) => v.toFixed(4);
// Where a meadow is in flower (0 to 1): patches, thin on their borders, and few
// of them; and which flowers there: 0 of all kinds, 1 yellow (buttercups), 2
// purple (scabious, clover), 3 red (poppies), 4 white (daisies). For the ground
// and for its plants (blades.js).
export const BLOOM_GLSL = `
vec2 gdBloom(vec2 p, float ragged) {
  float a = sin(p.x * 0.071 + 1.3 * sin(p.y * 0.043)) * sin(p.y * 0.063 + 2.0 * sin(p.x * 0.029)) + ragged; // (90 m from one to the next)
  float s = sin(p.x * 0.0131 + 0.7) + sin(p.y * 0.0117 + 1.9 * sin(p.x * 0.0061));
  return vec2(smoothstep(0.34, 0.85, a), s > 1.45 ? 3.0 : s > 0.55 ? 1.0 : s > -0.35 ? 0.0 : s > -1.35 ? 2.0 : 4.0);
}
`;
export const PETAL_GLSL = `
vec3 gdPetal(float k) { return k < 0.5 ? vec3(0.42, 0.38, 0.22) : k < 1.5 ? vec3(0.52, 0.38, 0.03) : k < 2.5 ? vec3(0.25, 0.13, 0.28) : k < 3.5 ? vec3(0.3, 0.036, 0.022) : vec3(0.5, 0.5, 0.42); }
`;
// (a call for one layer; `wall`: projected on the side it faces)
const add = (n, w, wall = false, size = 0) => {
  const L = LAYERS[n];
  return `gdAdd(uGL[${layer(n)}], ${F(size || L.size)}, ${V3(L.mean)}, ${F(L.ref)}, ${F(L.gain)}, vec2(${F(L.like[0])}, ${F(L.like[1])}), ${F(L.bump)}, ${w}, ${wall});`;
};

// (for a modest graphics card: the same layers in a table, only the two that
// weigh most are read; the last lines: MORE)
const TABLE = [...NAMES.map((n) => LAYERS[n]), ...MORE.map((m) => ({ ...LAYERS[m.of], ...m }))];
const row = (n) => (layer(n) < 0 ? NAMES.length + MORE.findIndex((m) => m.id === n) : layer(n));
const pick = (n, w) => `gdPick(${row(n)}, ${w});`;
// (last year's leaves are grey brown, not orange)
const DULL = 'mix(dot(c.rgb, GD_LUMA) * vec3(1.16, 0.97, 0.78), c.rgb, 0.4)';
const LITE = `
const vec4 GD_A[${TABLE.length}] = vec4[${TABLE.length}](${TABLE.map((L) => `vec4(${L.mean.map((v) => v.toFixed(4)).join(', ')}, ${F(L.size)})`).join(', ')});
const vec4 GD_B[${TABLE.length}] = vec4[${TABLE.length}](${TABLE.map((L) => `vec4(${F(L.ref)}, ${F(L.gain)}, ${F(L.like[0])}, ${F(L.like[1])})`).join(', ')});
// (how much grass grows on each)
const float GD_G[${TABLE.length}] = float[${TABLE.length}](${TABLE.map((L) => F(L.grass || 0)).join(', ')});
// (how deep its hollows are)
const float GD_H[${TABLE.length}] = float[${TABLE.length}](${TABLE.map((L) => F(L.low || 1)).join(', ')});
float gW1 = 0.0, gW2 = 0.0;
int gK1 = 0, gK2 = 0;
void gdPick(int k, float w) {
  if (w > gW1) { gW2 = gW1; gK2 = gK1; gW1 = w; gK1 = k; }
  else if (w > gW2) { gW2 = w; gK2 = k; }
}
vec3 gdTint(int k) {
  vec4 A = GD_A[k], B = GD_B[k];
  vec3 hue = clamp((gdMacro / gdL) * (dot(A.rgb, GD_LUMA) / A.rgb), 0.5, 1.9);
  // (needles in the sun: brown, not orange)
  return (B.y * pow(clamp(gdL / B.x, 0.3, 2.4), B.z)) * mix(vec3(1.0), hue, B.w) * (k >= ${layer('SCREE')} && k <= ${layer('CLIFF')} ? uRock : k == ${layer('NEEDLES')} ? vec3(0.86, 1.02, 1.3) : vec3(1.0));
}
#ifdef GROUND_NEAR
int gdTold = -1; // (what the last pass will read once more, see fineTell in weather.js)
float gdMuch = 0.0;
bool gdFlat(int k) { return !gSteep && k != ${layer('ROCK')} && k != ${layer('CLIFF')} && k != ${layer('STRAW')} && k != ${layer('SNOW')}; } // (snow: its crust, read so fine, makes hatches from afar)
vec4 gdRead(int k, out vec3 u, out vec2 dx, out vec2 dy, out vec2 sun) {
  vec3 T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
  if (k == ${layer('ROCK')} || k == ${layer('CLIFF')} || (gSteep && ((gBank || k >= SIDEWAYS) && k <= ${layer('PEBBLES')} || k == ${layer('SNOW')}))) { T = gTwo ? -gWT : gWT; B = gWB; }
  else if (gTwo) { vec3 t = 0.8 * T - 0.6 * B; B = 0.6 * T + 0.8 * B; T = t; }
  vec3 P = gP;
  // (in a field: along its rows, wherever it lies)
  if (k == ${layer('STRAW')}) { P = vec3(vWorldXZ.x, 0.0, vWorldXZ.y); T = vec3(gdWay.x, 0.0, gdWay.y); B = vec3(-gdWay.y, 0.0, gdWay.x); }
  float s = 1.0 / GD_A[k].w;
  // (from afar, beds of a metre or two: small ones look like masonry)
  if ((gCrag > 0.0 || gSteep) && k == ${layer('CLIFF')} && vViewDist + 16.0 * n0.a > 40.0) s *= gCrag > 0.0 ? 0.29 : 0.4;
  if (gBank && k < ${layer('SCREE')} && vViewDist + 16.0 * n0.a > 28.0) s *= 0.5;
  float fine1 = 0.75 * s; // (a little sharper than right)
  // (just right, where the last pass adds what is finer)
  if (uFine.w > 1.5 && gdFlat(k)) fine1 = s / uFine.x;
  dx = vec2(dot(gPx, T), dot(gPx, B)) * fine1;
  dy = vec2(dot(gPy, T), dot(gPy, B)) * fine1;
  // (toward the sun, 3 cm of the ground, more when a pixel is wider)
  sun = normalize(vec2(dot(GD_SUN, T), dot(GD_SUN, B))) * s;
  u = vec3(vec2(dot(P, T), dot(P, B)) * s + (gTwo ? 0.37 : 0.0), uGL[k]);
  vec4 c = textureGrad(uGC, u, dx, dy);
  if (k == ${layer('LEAVES')}) c.rgb = ${DULL};
  if (gSteep && gCrag == 0.0 && k == ${layer('CLIFF')}) { float l1 = dot(c.rgb, GD_LUMA); c.rgb *= 1.0 - 0.65 * max(0.0, l1 - 0.33) / max(l1, 0.01); } // (its palest chips: squares of paper)
  if (gCrag > 0.0 && k == ${layer('CLIFF')}) { float l1 = dot(c.rgb, GD_LUMA); c.rgb = mix(c.rgb, l1 * clamp(1.0 + 1.2 * (l1 / 0.24 - 0.93), 0.5, 1.6) * vec3(1.04, 0.92, 0.82), min(1.0, 1.1 * gCrag)); }
  return c;
}
#endif
`;

// Open land from 40 m on: the tufts are gone, what shows there is larger. How it
// goes up and down (50 to 80 m from one crest to the next), and what each piece of
// it is used for: mown, grazed, left alone, with its edges. Drawn, not read; the
// same here and in the land beyond the tiles (farland.js). p: metres in the world;
// dx, dy: of a pixel. Given back: how steeply it rises (xy), how high (z, -1 to 1),
// what it is used for (w: -0.5 long and dark, 0.5 short and pale).
export const VALLEY_GLSL = `
vec4 valleyAt(vec2 p, vec2 dx, vec2 dy) {
  const vec2 A = vec2(0.083, 0.041), B = vec2(-0.038, 0.071), C = vec2(0.029, -0.117);
  vec2 q = p + 11.0 * sin(p.yx * vec2(0.043, 0.037));
  vec3 a = vec3(dot(q, A), dot(q, B), dot(q, C)), w = abs(vec3(dot(dx, A), dot(dx, B), dot(dx, C))) + abs(vec3(dot(dy, A), dot(dy, B), dot(dy, C))), k = 1.0 - smoothstep(0.8, 2.6, w), c = cos(a) * k;
  vec2 g = vec2(dot(p, vec2(0.8, 0.6)), dot(p, vec2(-0.6, 0.8)));
  g.x += 7.0 * sin(g.y * 0.021);
  float row = floor(g.x / 58.0), wide = 90.0 + 50.0 * fract(sin(row * 12.9898) * 43758.5453), col = floor(g.y / wide + 0.37 * row);
  float use = fract(sin(dot(vec2(row, col), vec2(39.346, 11.135))) * 24634.6345) - 0.5;
  // (its edge: what no machine reaches, long grass, 2 m wide)
  vec2 e = abs(fract(vec2(g.x / 58.0, g.y / wide + 0.37 * row)) - 0.5);
  float edge = min((0.5 - e.x) * 58.0, (0.5 - e.y) * wide), px = min(length(dx), length(dy));
  use = mix(use, -0.75, (1.0 - smoothstep(0.7, 1.6 + px, edge)) * min(1.0, 2.0 / (px + 1.0)));
  float far = max(length(dx), length(dy));
  return vec4((A * c.x + B * c.y) * 3.0 + C * (2.0 * c.z), dot(sin(a) * k, vec3(0.4, 0.35, 0.25)), use * (1.0 - smoothstep(25.0, 70.0, far)));
}
const float VALLEY_USE = 0.9;
const vec3 VALLEY_LOW = vec3(0.52, 0.68, 0.54), VALLEY_TOP = vec3(1.52, 1.32, 1.1), VALLEY_LONG = vec3(0.58, 0.68, 0.54), VALLEY_SHORT = vec3(1.5, 1.34, 1.12);
// (what it does to a colour, c; flat2: how flat it lies there. What is yellow already, in
// flower or dry, grows lighter or darker, not more golden)
vec3 valleyTint(vec3 c, vec4 v, float flat2) {
  vec3 k = mix(VALLEY_LOW, VALLEY_TOP, 0.5 + 0.5 * v.z) * mix(vec3(1.0), mix(VALLEY_LONG, VALLEY_SHORT, 0.5 + v.w), flat2);
  return mix(k, vec3(0.2 + 0.8 * k.g), smoothstep(0.72, 1.0, c.r / max(c.g, 1e-3)));
}
`;
// (the rich and the dry patches of a meadow, and what the above does: each was chosen for
// itself. Where both make it pale it was lemon yellow, where both make it dark nearly black:
// there the lesser of the two hardly counts. Where they do not agree both stay as they are)
export const LUSH_GLSL = `
const vec3 LUSH_RICH = vec3(0.5, 0.62, 0.52), LUSH_DRY = vec3(1.42, 1.28, 1.08);
vec3 valleyBoth(vec3 a, vec3 b) {
  float u = log2(a.g), v = log2(b.g);
  return pow(a * b, vec3(1.0 - (u * v > 0.0 ? 0.95 * min(abs(u), abs(v)) / abs(u + v) : 0.0)));
}
`;
// Goes before main(). Needs the varyings vTileXZ (place in the tile, m),
// vWorldXZ, vWorldY, vViewDist, vNat (normal of the terrain, in the world);
// lite: vLarge too (GROUND_LARGE, at the vertices).
export const GROUND_LARGE = 'vLarge = textureLod(uNz, vWorldXZ / 410.0 + 0.4, 0.0).rgb;';
export const groundHead = (near, lite = false) => `
${near ? '#define GROUND_NEAR' : ''}
${lite ? '#define GROUND_LITE\nvarying vec3 vLarge;\nuniform sampler2D uClumps;' : ''}
uniform mediump sampler2DArray uGC;
${lite ? '' : 'uniform mediump sampler2DArray uGN;'}
uniform float uGL[${NAMES.length + MORE.length}]; // where each layer lies in the arrays
uniform sampler2D uNz;
uniform sampler2D uCover;
uniform float uCapture;
uniform float uBlades, uClose;
uniform vec3 uRock;
const vec3 GD_LUMA = vec3(0.2126, 0.7152, 0.0722);
${DAY_GLSL}
#define GD_SUN SUN_AT
${SNOW_FOLDS}vec3 reliefN = vec3(0.0);  // the light on the relief: how the normal turns
float gdSun = 1.0;         // sun that reaches the bottom of the relief
float gdSky = 1.0;         // light of the sky there
float gdShade = 0.0;       // shade of the trees, of the bushes
float gdBlades = 0.0;      // how much grass grows here, and how tall (0 to 1)
float gdTall = 0.0;
float gdLitter = 0.0;      // dead leaves
vec4 n0 = vec4(0.5), n1 = vec4(0.5), n2 = vec4(0.5); // soft noises
vec3 gP, gPx, gPy, gdMacro, gSumC = vec3(0.0), gSumN = vec3(0.0), gT0, gB0;
float gdL, gdFine, gTop = 0.0, gSumH = 0.0, gSum = 0.0, gBest = 0.0, gBestH = 0.5, gS0 = 1.0;
vec4 gBestU = vec4(0.0);
bool gTwo = false, gSteep = false, gBank = false; // (gBank: a steep face below the snow, all of it read from the side)
float gBare = 0.0; // (a steep slope high up: stones and rock)
float gCrag = 0.0; // (rock that comes through the snow of a steep face)
// (on a steep slope, what is read from the side: all of it where there are photos,
// which cannot show such a face, only what is stone on an invented route)
#ifdef USE_MAP
const int SIDEWAYS = 0;
#else
const int SIDEWAYS = ${layer('SCREE')};
#endif
const vec2 ROCK_NEAR = vec2(50.0, 130.0);
const vec2 SHELF = vec2(0.55, 8.6); // (ledges of a steep face: 5 m long, 1 m high)
vec3 gWT = vec3(1.0, 0.0, 0.0), gWB = vec3(0.0, 0.0, 1.0); // (along and down a slope of rock)
vec2 gdWay = vec2(1.0, 0.0);
// (h: which way it falls, up: how flat it is; rag: the borders between them are ragged)
void gdWays(vec2 h, float up, float rag) {
  h += (rag - 0.5) * 0.7 * vec2(-h.y, h.x);
  vec2 q = abs(h);
  q = max(q.x, q.y) * 0.333 > min(q.x, q.y) ? step(q.yx, q) : 0.6 + 0.2 * step(q.yx, q);
  h = q * vec2(h.x < 0.0 ? -1.0 : 1.0, h.y < 0.0 ? -1.0 : 1.0);
  up += (rag - 0.5) * 0.3;
  vec2 sl = up < 0.316 ? vec2(0.0, 1.0) : gSteep ? vec2(0.6, 0.8) : vec2(0.8, 0.6);
  gWT = vec3(h.y, 0.0, -h.x);
  gWB = vec3(h.x * sl.x, -sl.y, h.y * sl.x);
}
${lite ? 'const float SNOW_THIN = 0.9;' : 'const float SNOW_THIN = 0.35;'}
${BLOOM_GLSL}${PETAL_GLSL}${VALLEY_GLSL}${LUSH_GLSL}
${LAND_HEAD}
${lite ? LITE : `void gdAdd(float l, float size, vec3 mean, float ref, float gain, vec2 like, float bump, float w, bool wall) {
  if (w < max(0.02, 0.07 * gTop)) return; // (it would count for less than a hundredth)
  vec3 hue = clamp((gdMacro / gdL) * (dot(mean, GD_LUMA) / mean), 0.5, 1.9);
  vec3 tint = (gain * pow(clamp(gdL / ref, 0.3, 2.4), like.x)) * mix(vec3(1.0), hue, like.y);
  if (l > ${layer('SCREE')}.0 - 0.5 && l < ${layer('CLIFF')}.0 + 0.5) tint *= uRock;
  if (l > ${layer('NEEDLES')}.0 - 0.5 && l < ${layer('NEEDLES')}.0 + 0.5) tint *= vec3(0.86, 1.02, 1.3); // (brown, not orange)

#ifdef GROUND_NEAR
  vec3 T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
  if (wall || (gSteep && (gBank || l > float(SIDEWAYS) - 0.5) && l < ${layer('PEBBLES')}.0 + 0.5)) { T = gTwo ? -gWT : gWT; B = gWB; }
  else if (gTwo) { vec3 t = 0.8 * T - 0.6 * B; B = 0.6 * T + 0.8 * B; T = t; }
  if (wall && (gCrag > 0.0 || gSteep) && l > ${layer('CLIFF')}.0 - 0.5 && vViewDist + 16.0 * n0.a > 40.0) size *= 2.5;
  if (gBank && l < ${layer('SCREE')}.0 - 0.5 && vViewDist + 16.0 * n0.a > 28.0) size *= 2.0;
  vec2 dx = vec2(dot(gPx, T), dot(gPx, B)) / size, dy = vec2(dot(gPy, T), dot(gPy, B)) / size;
  vec3 u = vec3(vec2(dot(gP, T), dot(gP, B)) / size + (gTwo ? 0.37 : 0.0), l);
  // (what shows through here and there only: read less finely along the line of sight)
  if (w < 0.6 * gTop) {
    float ax = dot(dx, dx), ay = dot(dy, dy);
    if (ax > 4.0 * ay) dx *= 2.0 * sqrt(ay / ax);
    else if (ay > 4.0 * ax) dy *= 2.0 * sqrt(ax / ay);
  }
  vec4 c = textureGrad(uGC, u, dx, dy);
  if (l > ${layer('LEAVES')}.0 - 0.5 && l < ${layer('LEAVES')}.0 + 0.5) c.rgb = ${DULL};
  if (gSteep && gCrag == 0.0 && wall && l > ${layer('CLIFF')}.0 - 0.5) { float l1 = dot(c.rgb, GD_LUMA); c.rgb *= 1.0 - 0.65 * max(0.0, l1 - 0.33) / max(l1, 0.01); } // (its palest chips: squares of paper)
  if (gCrag > 0.0 && wall) { float l1 = dot(c.rgb, GD_LUMA); c.rgb = mix(c.rgb, l1 * clamp(1.0 + 1.2 * (l1 / 0.24 - 0.93), 0.5, 1.6) * vec3(1.04, 0.92, 0.82), min(1.0, 1.1 * gCrag)); }
  // the higher one shows
  float a = w * w * exp2(8.0 * (c.a - 0.5));
  gSumC += a * c.rgb * tint;
  if (gdFine > 0.0 && w > max(0.08, 0.2 * gTop)) {
    vec2 n = (textureGrad(uGN, u, dx, dy).rg - 0.502) * 4.0;
    gSumN += (a * bump) * (T * n.x - B * n.y);
  }
  gSumH += a * c.a;
  gSum += a;
  if (a > gBest) { gBest = a; gBestU = vec4(u, 0.0); gBestH = c.a; gT0 = T; gB0 = B; gS0 = size; }
#else
  float a = w * w;
  gSumC += a * mean * tint;
  gSum += a;
#endif
}`}
`;

// The photo as the eye would see that ground: aerial photos are hazy, their
// shade is blue, and cars are parked on them. Reads diffuseColor.rgb, \`paved\`
// (0 to 1: the ground of a town); leaves gdMacro.
const TONE = `
  {
    vec3 c = diffuseColor.rgb;
    float l0 = dot(c, vec3(0.299, 0.587, 0.114)), sh = 1.0 - smoothstep(0.02, 0.09, l0), low = 1.0 - smoothstep(1900.0, 2300.0, vWorldY);
    c *= mix(mix(vec3(1.03, 1.04, 0.88), vec3(1.12, 1.08, 0.66), sh), vec3(1.0), paved);
    // no ground is blue or teal near the road: wet grass, shaded slopes
    float cold = smoothstep(0.02, 0.3, (c.b - c.r) / max(max(c.g, c.b), 1e-3)) * (1.0 - smoothstep(200.0, 700.0, vViewDist)) * low;
    c = mix(c, dot(c, vec3(0.299, 0.587, 0.114)) * vec3(1.0, 1.08, 0.55), cold);
    // (nor is grass mint green)
    {
      float gk = smoothstep(0.98, 1.08, c.g / max(c.r, 1e-3)) * low * (1.0 - paved);
      c.b = mix(c.b, min(c.b, 0.5 * c.g), gk);
      c.r = mix(c.r, max(c.r, 0.74 * c.g), gk);
    }
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, 1.12) * mix(1.12, 0.9, smoothstep(0.18, 0.5, l));
    // the cars: colours that no ground has
    float gg = max(c.g, 1e-3), mx = max(c.r, max(c.g, c.b)), rg = max(max(c.r, c.g), 1e-3);
    float car = max(max(smoothstep(4.5, 8.0, c.r / gg), smoothstep(1.7, 3.0, c.b / rg)), smoothstep(0.02, 0.12, (min(c.r, c.b) - c.g) / max(mx, 1e-3)));
    car = max(car, max(smoothstep(1.15, 1.6, c.b / rg) * 0.8, smoothstep(1.6, 2.4, c.r / gg) * smoothstep(0.68, 0.88, c.b / gg)));
    c = mix(c, vec3(l) * vec3(1.02, 1.0, 0.92), car * low);
    c.g += max(min(c.r, c.b) - c.g, 0.0) * 0.85;
    // (no plant is that yellow: leaves send a little blue back)
    c.b = max(c.b, 0.31 * dot(c, GD_LUMA) * (1.0 - paved));
    gdMacro = max(c, vec3(0.004));
  }
`;

// What lies there. ROADS: the other roads of the tile (sideroads.js gives
// rdE: metres to the edge of their asphalt, rdTrack: gravel or dirt track,
// rdMid: the strip of grass in its middle, rdIsl: a roundabout's island).
// BED: the bed of a stream (vBed). COVER: the map of the cover.
// A face of rock: its beds, each with its own tone, and its cracks: dark lines along
// the beds, upright ones that stop at them, each as far as a pixel can show it; bent
// by the noises that are there already. (Drawn, not read. k: how much)
const CRACKS = (k) => `      {
        vec2 c0 = vec2(sideP.x + 5.0 * (n1.g - 0.5), sideP.y + 0.12 * sideP.x + 4.0 * (n1.r - 0.5) + 0.8 * (n0.g - 0.5));
        float w1 = length(vec2(sideX.y, sideY.y)) + 0.12 * length(vec2(sideX.x, sideY.x)), big1 = w1 > 0.16 ? 4.0 : 1.0, y1 = c0.y / (2.6 * big1), n5 = fract(sin(floor(y1) * 12.9898) * 43758.5453);
        float x1 = c0.x / ((3.0 + 4.0 * n5) * big1) + 7.0 * n5, t1 = w1 / (2.6 * big1), rock1 = ${k} * wRock * (0.15 + 0.85 * smoothstep(0.0, 0.7, abs(log2(max(w1, 1e-4) / 0.16)))); // (faint where the wide ones take over)
        float line1 = smoothstep(0.07 + 0.8 * t1, 0.0, abs(fract(y1) - 0.5 * n5 - 0.2)) * smoothstep(0.35, 0.6, n1.b + 0.4 * (n0.r - 0.5)) + 0.7 * smoothstep(0.05 + 0.5 * t1, 0.0, abs(fract(x1) - 0.5)) * smoothstep(0.62, 0.4, n1.b);
        gc *= 1.0 - 0.58 * min(line1, 1.0) * rock1 * (1.0 - smoothstep(0.2, 0.5, t1)) * smoothstep(12.0, 40.0, vd);
        gc *= 1.0 + 0.36 * rock1 * (n5 - 0.5) * (1.0 - smoothstep(0.3, 0.7, t1));
      }`;
// The same face stands out in benches, a pace or two high, and in blocks: under each bench some shade, its
// edge in the light, each block turned its own way. (Drawn, not read; as far as a pixel can show it)
const BENCHES = `
  #ifdef GROUND_NEAR
  if (beds > 1.0 && wRock > 0.05 && vViewDist > 6.0 && vViewDist < 380.0 && uCapture < 0.5) {
    // (its beds: gently bent and never in rings, some thick, some thin. In the land, not on the face: they run on
    // around its corners)
    vec2 a1 = abs(sideX) + abs(sideY), b1 = vec2(dot(vWorldXZ, vec2(0.8, 0.6)), dot(vWorldXZ, vec2(-0.6, 0.8)));
    vec2 s1 = sin(0.13 * b1 + vec2(1.3, 0.2)) * 0.8 + sin(0.37 * b1.yx) * 0.35 + sin(1.13 * b1 + 0.5) * 0.13;
    float y0 = (sideP.y + 0.07 * b1.x + 0.05 * b1.y + s1.x + s1.y + 0.6 * (n0.g - 0.5)) / 2.9, y1 = y0 + 0.3 * sin(2.1 * y0), tall1 = 2.9 / (1.0 + 0.63 * cos(2.1 * y0));
    float w1 = a1.y + 0.12 * a1.x, n5 = fract(sin(floor(y1) * 12.9898) * 43758.5453), long1 = 3.0 + 5.0 * n5, x1 = (sideP.x + 1.2 * (n0.r - 0.5)) / long1 + 7.0 * n5;
    float n6 = fract(sin(floor(x1) * 78.233 + floor(y1) * 37.719) * 43758.5453), n7 = fract(n6 * 17.31);
    float k1 = smoothstep(6.0, 20.0, vViewDist) * (1.0 - smoothstep(0.3, 0.9, w1)) * (1.0 - smoothstep(200.0, 380.0, vViewDist)) * smoothstep(0.1, 0.6, wRock) * (1.0 - wSnow);
    // (along the face the eye would see that it is flat: none of it there)
    k1 *= smoothstep(0.12, 0.4, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));
    // (how far it stands out: here much, there not at all)
    float out1 = smoothstep(0.36, 0.66, wide1 + 0.35 * (n0.a - 0.5) + 0.5 * (n5 - 0.5)), deep1 = 0.2 + out1 * (0.45 + 0.9 * n5) * (0.5 + n0.r);
    float under1 = fract(y1) * tall1, over1 = tall1 - under1, side1 = dot(GD_SUN, sideT) > 0.0 ? fract(x1) : 1.0 - fract(x1);
    float dark1 = (0.25 + 0.75 * out1) * smoothstep(deep1 + w1, 0.1 * deep1, under1) * smoothstep(0.0, 0.05 + w1, under1);
    dark1 = max(dark1, 0.85 * (0.2 + 0.8 * out1) * smoothstep(0.7 + a1.x, 0.1, (1.0 - side1) * long1) * step(0.5, n7));
    reliefN += k1 * (sideT * (0.9 * (n6 - 0.5)) + vec3(0.0, 0.5 * (n7 - 0.5) + 0.8 * out1 * smoothstep(0.35 + w1, 0.05, over1), 0.0));
    gdSun *= 1.0 - 0.72 * k1 * dark1;
    gdSky *= 1.0 - 0.42 * k1 * dark1;
  }
  #endif
`;
export const GROUND_GLSL = `
{
  ${TONE}
  vec3 nat = normalize(vNat);
  vec3 sideT = vec3(1.0, 0.0, 0.0);
  vec2 sideP = vec2(0.0), sideX = sideP, sideY = sideP; // (metres along a steep face, and down it)
  float stand = nat.y, ledge = 0.0, beds = 1.0; // (1: it lies flat, 0: it stands upright; a ledge on a steep face, its rock)
  #ifndef WARPED
  n1 = texture2D(uNz, vWorldXZ / 50.0);
  #endif
  float wide1 = n1.b; // (as it lies in the land: see BENCHES)
  vec2 wdx = dFdx(vWorldXZ), wdy = dFdy(vWorldXZ);
  #ifdef GROUND_LITE
  n2.rgb = vLarge;
  // (from above, for the grass: as it looks from 25 m)
  float vd = uCapture > 0.5 ? 25.0 : vViewDist;
  #else
  n2 = texture2D(uNz, vWorldXZ / 410.0 + 0.4);
  float vd = vViewDist;
  #endif
  #ifdef GROUND_NEAR
  gP = vec3(vTileXZ.x, vWorldY, vTileXZ.y);
  gPx = dFdx(gP);
  gPy = dFdy(gP);
  // (as far as a pixel can show it: 6 to 14 cm wide)
  gdFine = 1.0 - max(smoothstep(70.0, 160.0, vViewDist), smoothstep(0.06, 0.14, min(length(wdx), length(wdy))));
  #ifndef WARPED
  n0 = texture2D(uNz, vTileXZ / 6.25);
  #endif
  // (which of the two looks, which side of a rock: by patches with ragged
  // borders, so that only one picture is read)
  #ifdef GROUND_LITE
  float rag = n0.g + (n0.a - 0.5) * 0.2;
  #else
  #ifndef ROADS
  vec4 nf = texture2D(uNz, vTileXZ / 0.78125);
  #endif
  float rag = n0.g + (nf.b - 0.5) * 0.3;
  #endif
  gTwo = n1.b + (rag - 0.5) * 0.5 > 0.5;
  // (rock: laid along the slope, never stretched: the nearest of twelve ways it
  // may face and of three slopes, whose repeats meet at the edges of the tiles;
  // near, a bank narrower than the grid is steeper than its normals say, and the
  // level edge above it flatter; from the camera: precise)
  vec3 lie = normalize((vec4(cross(dFdx(vViewPosition), dFdy(vViewPosition)), 0.0) * viewMatrix).xyz + vec3(0.0, 1e-12, 0.0));
  #ifndef USE_MAP
  vec3 face = lie;
  #endif
  // (but a face that stands upright where its corners say it is flat: grass was drawn out on it, in
  // long green smears)
  // (from above, for the grass, a face that lies flatter than its corners say: as from the road, or none was planted
  // along the brink of a drop nor at the foot of a rock, where the ground shows it)
  if ((vViewDist > 70.0 && (uCapture < 0.5 || lie.y < nat.y + 0.25) && (lie.y > 0.55 || nat.y < 0.62 || vViewDist > 450.0)) || (lie.y > nat.y - 0.08 && lie.y < nat.y + 0.25)) lie = nat;
  else if (lie.y < 0.6 || lie.y > nat.y) stand = lie.y;
  #ifndef USE_MAP
  if (vWorldY > 1750.0 || vViewDist + 16.0 * n0.a > 70.0) face = lie;
  #endif
  if (lie.y < 0.95) {
    #ifdef USE_MAP
    vec2 h = lie.xz / max(length(lie.xz), 1e-3);
    #else
    vec2 h = face.xz / max(length(face.xz), 1e-3);
    #endif
    gSteep = lie.y + (rag - 0.5) * 0.3 < 0.707;
    #ifdef USE_MAP
    // (its noises are read on the face: which one it is must not hang on them)
    gdWays(h, gSteep ? min(lie.y, 0.7) : max(lie.y, 0.71), 0.5);
    #endif
    // (what shares them out too: from above, it runs down the slope in stripes)
    #ifdef USE_MAP
    if (gSteep) {
    #else
    // (up in the snow all stays as it lies from above)
    if (gSteep && vWorldY < 1750.0 + 250.0 * n1.r) {
    #endif
      vec3 w = vec3(vWorldXZ.x, vWorldY, vWorldXZ.y);
      #ifdef USE_MAP
      // (on one of two upright planes, not on the way each triangle faces: they would jump from
      // one to the next, and its pictures end in squares)
      sideT = abs(h.x) > abs(h.y) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec2 wu = vec2(dot(w, sideT), -1.2 * w.y), wx = vec2(dot(gPx, sideT), -1.2 * gPx.y), wy = vec2(dot(gPy, sideT), -1.2 * gPy.y);
      #else
      // (one plane for many triangles, or their edges would show)
      gBank = true;
      sideT = abs(nat.x) + (n1.g - 0.5) * 0.5 > abs(nat.z) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec2 wu = vec2(dot(w, sideT), -1.2 * w.y), wx = vec2(dot(gPx, sideT), -1.2 * gPx.y), wy = vec2(dot(gPy, sideT), -1.2 * gPy.y);
      #endif
      n0 = textureGrad(uNz, wu / 6.25, wx / 6.25, wy / 6.25);
      // (its borders too as they lie on the face: from above each of them ran down
      // it as a plumb line, and the rock was a patchwork of squares)
      rag = n0.g + (n0.a - 0.5) * 0.2;
      // (drawn out along the level: ledges, with their grass)
      const vec2 WIDE = 1.0 / vec2(50.0, 20.0);
      n1 = textureGrad(uNz, wu * WIDE, wx * WIDE, wy * WIDE);
      ledge = smoothstep(0.56, 0.68, n1.g + (n0.g - 0.5) * 0.4) * smoothstep(0.34, 0.52, lie.y) * (1.0 - smoothstep(1900.0, 2300.0, vWorldY));
      gTwo = n1.b + (n0.g + (n0.a - 0.5) * 0.2 - 0.5) * 0.5 > 0.5;
      beds = 1.45;
      sideP = wu;
      sideX = wx;
      sideY = wy;
      #ifndef USE_MAP
      beds = mix(1.04, 1.45, smoothstep(14.0, 40.0, vViewDist));
      // (the edges of its large squares would show: the grass ends where the
      // slope as a whole is too steep)
      stand = min(nat.y, 0.85 * nat.y + 0.15 * lie.y) - 0.045;
      #endif
    }
    gdWays(h, gSteep ? min(lie.y, 0.7) : max(lie.y, 0.71), rag);
  }
  #else
  gdFine = 0.0;
  #endif
  // (what is seen from above is drawn out on a face that stands upright: rock, there)
  #ifdef USE_MAP
  gdMacro = mix(gdMacro, mix(vec3(0.2, 0.187, 0.165), vec3(0.105, 0.115, 0.043), ledge), max(0.9 - 0.9 * smoothstep(0.48, 0.76, stand), 0.6 * ledge));
  #else
  // (green up to the very border of the rock, drier there)
  float ribs = stand + (n1.r - 0.5) * 0.34 + (n0.r - 0.5) * 0.12 + 0.22 * ledge, bare1 = 1.0 - smoothstep(0.52, 0.64, ribs), low1 = 1.0 - smoothstep(1700.0, 1950.0, vWorldY), poor = (1.0 - smoothstep(0.64, 0.8, ribs)) * (1.0 - bare1) * low1;
  gdMacro = mix(gdMacro, mix(vec3(0.2, 0.187, 0.165), mix(mix(vec3(0.1, 0.115, 0.04), vec3(0.17, 0.148, 0.066), 0.65 * poor + 0.5 * (n1.b - 0.5)) * (0.7 + 0.6 * n0.g), vec3(0.2, 0.187, 0.165), bare1), low1), 0.85 - 0.85 * smoothstep(0.42 + 0.24 * low1, 0.66 + 0.14 * low1, stand));
  #endif
  gdL = max(dot(gdMacro, GD_LUMA), 0.004);

  // --- the photo: what is it? ---
  float mx = max(gdMacro.r, max(gdMacro.g, gdMacro.b)), mn = min(gdMacro.r, min(gdMacro.g, gdMacro.b));
  float gr = gdMacro.g / max(gdMacro.r, 1e-3);
  float grey = 1.0 - smoothstep(0.17, 0.38, (mx - mn) / mx);
  float green = smoothstep(0.88, 1.06, gr) * (1.0 - grey);
  float earth = (1.0 - smoothstep(0.66, 0.84, gr)) * (1.0 - grey);
  float straw = max(1.0 - grey - green - earth, 0.0);
  float litter = (1.0 - smoothstep(0.018, 0.055, gdL)) * 0.85, foot = 0.0, lies = 0.0, home = 0.0, slab = 0.0, shade = 0.0, rim = 0.0, woods = 0.0, e = 99.0;
  float fell = 0.0;
  #ifdef COVER
  {
    vec2 cs = 0.5 / vec2(textureSize(uCover, 0));
    vec4 cv = texture2D(uCover, mix(cs, 1.0 - cs, vTileXZ / 250.0 + 0.5));
    // (under the branches of a tree, of a bush, and a little further out, with a
    // ragged border; not at the foot of a wall nor of a rock)
    woods = smoothstep(0.07, 0.25, cv.r + ((n0.r - 0.5) * 0.3 + (n1.g - 0.5) * 0.35) * smoothstep(0.0, 0.1, cv.r)) * (1.0 - smoothstep(0.61, 0.66, cv.g));
    #ifndef USE_MAP
    // (no photo: lone trees in meadows, the grass comes closer to their foot)
    woods *= smoothstep(0.14, 0.42, cv.r + (n0.r - 0.5) * 0.25);
    #endif
    litter = max(litter * 0.7, max(cv.r, 0.62 * woods));
    rim = (cv.r + (n0.r - 0.5) * 0.3 * step(0.02, cv.r)) * (1.0 - woods);
    {
      #ifdef GROUND_LITE
      vec4 q0 = n0, q1 = n0.bbbb;
      #else
      #ifdef GROUND_NEAR
      vec4 q0 = n0;
      #else
      vec4 q0 = texture2D(uNz, vWorldXZ / 6.25);
      #endif
      vec4 q1 = vec4(0.5);
      if (litter > 0.0) q1 = textureGrad(uNz, vWorldXZ / 1.6, wdx / 1.6, wdy / 1.6); // (else no leaves: nothing to read)
      #endif
      litter = clamp(litter + ((q0.r - 0.5) * 1.7 + (q1.g - 0.5) * 1.1 + (n1.b - 0.5) * 0.9) * smoothstep(0.0, 0.2, litter) * (1.0 - 0.75 * litter), 0.0, 1.0);
    }
    // (the foot of a rock: what has rolled into the grass, FALLEN)
    float rk = smoothstep(0.004, 0.011, cv.r) * (1.0 - smoothstep(0.019, 0.035, cv.r));
    foot = min(cv.g * mix(1.667, 1.0, rk), 1.0);
    lies = cv.g;
    home = smoothstep(0.002, 0.018, cv.g);
    // (the foot of a rock, see foots in cliffs.js: what has rolled into the grass)
    fell = smoothstep(0.6, 0.66, cv.g) * rk;
    foot = mix(foot, 0.3, fell);
    lies *= 1.0 - rk;
    litter *= 1.0 - smoothstep(0.59, 0.615, cv.g);
    rim *= 1.0 - smoothstep(0.59, 0.615, cv.g);
    fell *= clamp((cv.g - 0.55) / 0.45, 0.0, 1.0);
    e = cv.b > 0.996 ? 99.0 : cv.b * ${F(E1 - E0)} + ${F(E0)};
    shade = cv.a;
  }
  #endif
  // (the paint of a yard ends softly: there it is the yard still, worn at its
  // border, ragged: hem, where earth and dead leaves gather and grass comes in,
  // not a clean line with a ribbon of gravel around it)
  float ragged = paved + ((n0.a + n0.r - 1.0) * 0.4 + (n0.g + n0.b - 1.0) * 0.4) * smoothstep(0.01, 0.12, paved) * (1.0 - smoothstep(0.6, 1.0, paved));
  float hem = smoothstep(0.08, 0.3, ragged) * (1.0 - smoothstep(0.45, 0.95, ragged + (n1.g - 0.5) * 0.5));
  float brink = smoothstep(0.004, 0.08, paved); // (what grows along a yard)
  paved = smoothstep(0.06, 0.44, ragged);
  // (nobody paves a bank: under the houses of a hillside its grass goes on, it was a grey sheet
  // hung there)
  float hung = paved;
  paved *= smoothstep(0.88, 0.955, nat.y + (n0.r - 0.5) * 0.08);
  hung -= paved;
  hem *= smoothstep(0.88, 0.955, nat.y);
  #ifdef ROADS
  paved *= 1.0 - rdIsl; // (the island of a roundabout is no yard)
  hem *= 1.0 - rdIsl;
  #endif
  float rural = 1.0 - paved, slim = 0.0, weedy = 0.0, dusty0 = 0.0, yard = 0.0;
  #ifdef ROADS
  if (uTownRoads > 0.5) rural = 0.0;
  // (slim: a strip of ground between two roads)
  if (rdAsphalt) { slim = 1.0 - smoothstep(1.4, 3.4, max(e, rdE)); e = min(e, rdE); }
  #endif

  // --- the side of the road: the photo shows the real asphalt there, often
  // wider than ours: grass, with gaps of soil, takes its place ---
  float side = rural * (1.0 - smoothstep(2.0, 5.0, e + (n1.r - 0.5) * 3.0));
  float bare0 = max(side * max(grey, earth * 0.7), hung);
  vec3 vergeC = mix(vec3(0.112, 0.118, 0.042), vec3(0.165, 0.142, 0.062), smoothstep(0.35, 0.75, n2.r)) * (0.8 + 0.5 * n1.g);
  gdMacro = mix(gdMacro, vergeC, bare0 * 0.85);
  gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  green = mix(green, 0.62 + 0.3 * n1.r, bare0);
  straw = mix(straw, 0.38 - 0.3 * n1.r, bare0);
  earth *= 1.0 - bare0;
  grey *= 1.0 - bare0;
  // --- under the trees: the photo shows their tops, dark, not what lies there:
  // short thin grass, dead leaves, moss, bare earth, in patches ---
  if (woods > 0.0) {
    gdMacro = mix(gdMacro, mix(vec3(0.1, 0.102, 0.046), vec3(0.14, 0.114, 0.066), smoothstep(0.35, 0.65, n1.r + (n0.b - 0.5) * 0.4)) * (0.8 + 0.4 * n0.g), 0.8 * woods);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
    green = mix(green, 0.5, woods);
    straw = mix(straw, 0.35, woods);
    earth *= 1.0 - woods;
    grey *= 1.0 - woods;
  }

  // --- how much of each ---
  // (on a slope the leaves slide down into the hollows)
  litter *= 1.0 - 0.6 * smoothstep(0.05, 0.3, 1.0 - nat.y) * smoothstep(0.42, 0.6, n0.r * 0.5 + n0.g * 0.3 + n1.b * 0.2);
  float open = 1.0 - litter;
  float gap = smoothstep(0.52, 0.72, n1.g + (n0.g - 0.5) * 0.5);
  float wGrass = green * open, wDry = (straw + 0.35 * green * smoothstep(0.5, 0.8, n2.g + (n0.r - 0.5) * 0.4)) * open;
  float wSprout = (0.55 * gap * (green + 0.6 * straw) + 0.25 * earth * smoothstep(0.55, 0.7, n1.r)) * open;
  float wSoil = earth * open, high = smoothstep(1500.0, 2100.0, vWorldY);
  // (high up: loose stones on the slopes and here and there, gravel between
  // them; where it is flatter, gravel in earth)
  float loose = 0.65 * max(1.0 - smoothstep(0.74, 0.86, nat.y), smoothstep(0.64, 0.76, n1.b + (n0.g - 0.5) * 0.4));
  float wGravel = grey * open * ((1.0 - high) * rural + high * (1.0 - loose)), wScree = grey * open * high * loose, wPebbles = 0.0, wAsphalt = 0.0, wFine = 0.0;
  // (high up the bare soil is full of stones)
  wGravel += wSoil * high;
  wSoil *= 1.0 - high;
  float wField = 0.0, wStraw = 0.0, wSand = 0.0, wSnow = 0.0, wMoss = 0.0, mown = 0.0, mud = 0.0;
  float needle = smoothstep(500.0, 1300.0, vWorldY + (n1.b - 0.5) * 1500.0);
  float wLeaves = litter * (1.0 - needle), wNeedles = litter * max(needle, 0.35 * smoothstep(0.5, 0.8, n0.r));
  wSprout += litter * 0.45 * smoothstep(0.45, 0.75, n1.r + (n0.b - 0.5) * 0.4);
  // moss, in the damp shade of the woods
  wMoss = litter * smoothstep(0.5, 0.68, n1.g + (n0.r - 0.5) * 0.35) * smoothstep(0.35, 0.7, litter) * 0.9;
  wLeaves *= 1.0 - 0.7 * wMoss;
  wNeedles *= 1.0 - 0.7 * wMoss;
  wSoil += woods * 0.8 * smoothstep(0.54, 0.66, n0.g * 0.55 + n1.r * 0.45);
  // the foot of a tree, of a bush: soil, a few leaves
  wSoil += foot * 1.1;
  wLeaves += foot * 0.6;
  wGrass *= 1.0 - foot;
  wDry *= 1.0 - foot;
  // (stones near the rock, small ones further out: fewer and fewer)
  if (fell > 0.0) {
    fell = clamp(fell + ((n0.r - 0.5) * 0.45 + (n1.g - 0.5) * 0.7) * min(1.0, 4.0 * fell), 0.0, 1.0);
    wScree += 1.1 * smoothstep(0.03, 0.72, fell);
    wGravel += 0.6 * smoothstep(0.05, 0.3, fell) * (1.0 - smoothstep(0.35, 0.7, fell));
    wSoil += 0.2 * smoothstep(0.1, 0.5, fell);
  }
  // rock, where it is too steep for anything else
  // (grass holds on to 50 degrees; the rock comes through in ribs)
  #ifdef USE_MAP
  float ny = stand + (n1.r - 0.5) * 0.34 + (n0.r - 0.5) * 0.12 + 0.22 * ledge;
  // (high up, a steep slope is bare: ribs of rock, stones in the hollows between
  // them, dry grass in what is left. Not where it is cut close to the road)
  #ifdef GROUND_NEAR
  if (vWorldY > 1600.0 && nat.y < 0.86) gBare = smoothstep(1600.0, 1750.0, vWorldY) * (1.0 - smoothstep(0.76, 0.86, nat.y)) * smoothstep(3.0, 7.0, e) * (1.0 - paved) * (1.0 - smoothstep(0.35, 0.8, wGrass)) * (1.0 - 0.8 * woods);
  if (gBare > 0.0) {
    ny += gBare * (0.5 * (n1.g - 0.5) + 0.25 * (n0.g - 0.5) - 0.07);
    float run2 = gBare * smoothstep(0.44, 0.54, n1.b + (n0.b - 0.5) * 0.5);
    wScree += 1.3 * run2 * (wDry + wSoil + 0.6 * wGrass);
    wDry *= 1.0 - 0.8 * run2;
    wSoil *= 1.0 - 0.6 * run2;
    wGrass *= 1.0 - 0.7 * run2;
  }
  #endif
  #else
  // (it thins out toward it: dry tufts, bare earth, stones; its edge is ragged)
  float ny = ribs + (n0.a - 0.5) * (gBank ? 0.24 : 0.12) * low1;
  poor *= 1.0 - smoothstep(0.7, 0.82, nat.y);
  wGrass *= 1.0 - 0.7 * poor;
  wDry += 0.5 * poor;
  wSoil += 0.7 * poor * smoothstep(0.5, 0.66, n0.b);
  wScree += 1.3 * poor * smoothstep(0.5, 0.62, n0.g + (n0.a - 0.5) * 0.3);
  #endif
  float wRock = max(1.0 - smoothstep(0.54, 0.66, ny), grey * (1.0 - smoothstep(0.78, 0.92, ny)));
  // (bare earth does not stay on a steep slope: dry grass, and stones)
  {
    float steep = wSoil * (1.0 - smoothstep(0.7, 0.86, nat.y));
    wSoil -= 0.75 * steep;
    wDry += 0.55 * steep;
    wScree += 0.5 * steep * smoothstep(0.4, 0.62, n1.b + (n0.g - 0.5) * 0.4);
  }
  // the edge of the asphalt: gravel, then soil, then the grass wins (in the
  // towns too, where the grass comes up to the road)
  // (not on what stands upright, under a road)
  float grow = 1.0, edge = max(rural, 0.75 * (1.0 - paved)) * smoothstep(0.42, 0.66, stand);
  // (1 where the land beside the road is green: the strip of soil and straw is narrow there. Gravel and dry earth: as wide as ever)
  // (never on what stands upright: the foot of a rock wall is as near)
  float turf1 = smoothstep(0.72, 0.86, nat.y) * smoothstep(0.3, 0.6, green) * (1.0 - smoothstep(0.2, 0.55, max(earth, grey)));
  if (edge > 0.0 && e < 4.0) {
    float x = e + (n0.r - 0.5) * 1.1 + (n1.g - 0.5) * 1.5 + (n0.a - 0.5) * 0.12 + 0.75 * slim;
    float g = edge * (1.0 - smoothstep(0.0, 0.6, x)), s = edge * (1.0 - smoothstep(0.3 - 0.2 * turf1 * rural, 1.7 - 0.95 * turf1 * rural, x + (n0.b - 0.5) * 0.9)) * (1.0 - g);
    float k = 1.0 - max(g, s * 0.75);
    wGrass *= k;
    wDry *= k;
    wLeaves *= mix(1.0, 0.6, g);
    wRock *= smoothstep(0.5, 2.0, e);
    wGravel = wGravel * k + g * 0.9 + s * 0.35;
    wSoil = wSoil * k + s * 0.5 + g * 0.35;
    wSprout += s * 0.25;
    wDry += s * 0.45;
    grow = smoothstep(-0.05, 0.6, x + 0.25) * mix(1.0 - 0.45 * s, 0.35, g);
  }
  #ifdef ROADS
  // beside a track: worn, the grass short and thin, some of its gravel thrown
  // into it, with a border that wanders
  float beside = (1.0 - rdTrack) * (1.0 - smoothstep(0.1, 1.7, dt + (n0.b - 0.5) * 1.5 + (n1.b - 0.5) * 1.3));
  if (beside > 0.0) {
    float b = beside * smoothstep(0.36, 0.6, n0.g * 0.6 + n0.r * 0.4 + 0.2 * beside);
    wSoil += 0.6 * b;
    wGravel += (0.2 + 0.5 * rdGravel) * b * beside;
    grow *= 1.0 - 0.5 * b;
    gdMacro = mix(gdMacro, vec3(0.168, 0.142, 0.092) * (0.8 + 0.4 * n1.g), 0.55 * b);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  // tracks: gravel or earth in the ruts, grass in the middle
  if (rdTrack > 0.0) {
    float k = 1.0 - rdTrack;
    wGrass = wGrass * k + rdTrack * rdMid * 0.7;
    wDry *= k; wLeaves *= mix(1.0, k, 0.7); wNeedles *= k; wRock *= k; wSprout = wSprout * k + 0.4 * rdTrack * rdMid;
    wGravel = wGravel * k + rdTrack * rdGravel * (1.0 - 0.6 * rdMid);
    // (dry and stony in some places; mud where the water stays)
    float sandy = smoothstep(0.5, 0.7, n2.g + (n1.g - 0.5) * 0.3);
    wGravel += rdTrack * (1.0 - rdGravel) * (1.0 - 0.6 * rdMid) * sandy;
    mud = rdTrack * (1.0 - rdGravel) * (1.0 - rdMid) * (1.0 - sandy) * smoothstep(0.5, 0.66, n1.r + (n0.g - 0.5) * 0.3);
    wMoss *= k;
    wSoil = wSoil * k + rdTrack * (1.0 - rdGravel) * (1.0 - 0.6 * rdMid) * (1.0 - sandy);
    grow *= mix(1.0, rdMid * 0.6, rdTrack);
    // (its own colour: the photo gives it that of the grass beside it)
    gdMacro = mix(gdMacro, mix(mix(vec3(0.15, 0.115, 0.075), vec3(0.25, 0.207, 0.148), sandy), vec3(0.235, 0.212, 0.172), rdGravel) * (0.8 + 0.4 * n1.g), rdTrack * (1.0 - rdMid) * 0.75);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  if (rdIsl > 0.0) {
    float k = 1.0 - rdIsl;
    wGrass = wGrass * k + rdIsl; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wRock *= k; wScree *= k;
    wDry += 0.7 * rdIsl * smoothstep(0.45, 0.65, n0.b * 0.6 + n1.r * 0.4);
    gdMacro = mix(gdMacro, mix(vec3(0.1, 0.122, 0.038), vec3(0.15, 0.142, 0.058), smoothstep(0.35, 0.65, n1.g * 0.5 + n0.g * 0.5)) * (0.8 + 0.4 * n0.r), rdIsl);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  #endif
  ${LAND_GLSL}
  if (paved > 0.0) {
    // (along it: earth and weeds, gravel only here and there)
    float k = 1.0 - paved, brim = 4.0 * paved * k * (1.0 - smoothstep(0.4, 0.62, n1.r + (n0.b - 0.5) * 0.4));
    wSoil += 0.9 * brim * wGravel;
    wSprout += 0.6 * brim;
    wGravel *= 1.0 - brim;
    wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wLeaves *= k; wNeedles *= k; wRock *= k; wScree *= k; wMoss *= k; wSand *= k;
    wGravel *= k;
    // (the yards are painted, see street.js: grey: asphalt; pale brown: gravel;
    // the one ends in the other once, not in a hundred islands)
    float court = smoothstep(0.28, 0.72, 0.5 + 0.3 * (n1.g - 0.5) + (n0.r - 0.5) * 0.12 + (0.5 - grey) * 0.9);
    // (weeds in it, in patches, most of them in the gravel)
    float weeds = n1.g + (n0.g - 0.5) * 0.7 + (n0.b - 0.5) * 0.3 + (n0.a - 0.5) * 0.5; // (single tufts, not puddles)
    weedy = paved * mix(0.3, 1.0, court) * smoothstep(0.53, 0.73, weeds);
    // (earth around them; asphalt stays asphalt, but at its very edge)
    dusty0 = paved * court * smoothstep(0.36, 0.62, weeds + (n0.r - 0.5) * 0.3);
    wAsphalt = paved * (1.0 - court) * (1.0 - 0.6 * weedy);
    wFine = paved * court * (1.0 - 0.8 * weedy); // (a yard: small gravel, trodden down)
    // (the wheels sweep the stones aside: drifts of them, as large as they are
    // on a path, between lanes trodden hard)
    float drift = smoothstep(0.46, 0.56, n0.r * 0.3 + n1.b * 0.5 + n0.a * 0.12 + 0.04) * (1.0 - weedy);
    wGravel += drift * (wFine + 0.55 * wAsphalt);
    wFine *= 1.0 - drift;
    wAsphalt *= 1.0 - 0.55 * drift;
    yard = paved * (1.0 - weedy) * (1.0 - drift);
    wSprout += 0.4 * weedy;
    wGrass += mix(0.55, 0.85, court) * weedy;
    hem *= mix(1.0 - smoothstep(0.2, 0.42, ragged), 1.0, court);
    wAsphalt *= 1.0 - 0.85 * hem;
    wFine *= 1.0 - 0.75 * hem;
    wSoil += 0.5 * dusty0 * (1.0 - weedy) + 0.8 * hem;
    wSprout += 0.4 * hem;
    gdMacro = mix(gdMacro, vec3(0.135, 0.115, 0.078) * (0.8 + 0.4 * n1.g), 0.7 * hem);
    // (green: their colour is not that of the gravel on the photo)
    gdMacro = mix(gdMacro, vergeC, 0.85 * weedy);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  // --- along a house (footing.js): soil and dead leaves over what is paved too,
  // or a strip of gravel, or of old concrete; no border is straight ---
  float strip = 0.0;
  if (foot > 0.01) {
    float rug = (n0.r - 0.5) * 0.5 + (n0.g - 0.5) * 0.35 + (n0.a - 0.5) * 0.12, dirt = clamp(foot + rug * foot * 2.2 * (1.0 - 0.55 * foot), 0.0, 1.0) * paved;
    strip = smoothstep(0.6, 0.72, lies + rug * 0.35);
    float hard = smoothstep(0.83, 0.93, lies + rug * 0.3), k = 1.0 - strip, k2 = k * (1.0 - 0.92 * dirt);
    wAsphalt *= k2; wFine *= k2; wGravel *= k;
    wSoil = (wSoil + dirt) * k; wLeaves = (wLeaves + 0.45 * dirt) * k; wSprout = (wSprout + 0.35 * dirt) * k + 0.25 * strip * smoothstep(0.5, 0.7, n0.b);
    wGrass *= k; wDry *= k; wNeedles *= k; wMoss *= k;
    wGravel += strip * (1.0 - hard);
    wAsphalt += strip * hard;
    slab = strip * hard;
    gdMacro = mix(gdMacro, vec3(0.15, 0.118, 0.078), 0.8 * dirt * k);
    gdMacro = mix(gdMacro, mix(vec3(0.27, 0.238, 0.185), vec3(0.235, 0.22, 0.19), hard) * (0.8 + 0.4 * n1.g), 0.9 * strip);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
    paved *= 1.0 - 0.75 * dirt * k;
  }
  float wet = 0.0, damp = 0.0, tufts = 0.0, bits = 0.0, shore1 = 0.0, hole1 = 0.0, dry1 = 1.0;
  #ifdef BED
  {
    // (sand thins out into the grass: tongues, drifts, single tufts)
    float own1 = smoothstep(0.3, 0.6, -vBed.y / max(vBed.x, 0.02)), line1 = vBed.x - 0.81 + smoothstep(0.735, 0.84, vBed.x) * (0.26 * (n0.g - 0.5) + 0.2 * (n0.b - 0.5) + 0.3 * (n1.b - 0.5));
    float stone = smoothstep(0.0, 0.5, vBed.x + own1 * smoothstep(0.0, 0.1, vBed.x) * (1.0 - smoothstep(0.4, 0.7, vBed.x)) * (1.5 * (n1.g - 0.5) + 0.7 * (n0.b - 0.5) + 0.3 * (n0.g - 0.5))
      - 0.8 * own1 * (1.0 - smoothstep(0.4, 0.47, n1.g * 0.65 + n0.b * 0.35)) * (1.0 - smoothstep(0.73, 0.8, vBed.x))), raw2 = clamp(vBed.y + (n0.r - 0.5) * 1.6 * vBed.y * (1.0 - vBed.y), 0.0, step(0.0, vBed.y));
    wet = smoothstep(0.76, 0.95, vBed.x);
    stone = clamp(stone + (n0.g - 0.5) * 2.0 * stone * (1.0 - stone), 0.0, 1.0);
    float k = (1.0 - stone) * (1.0 - raw2), cliff = 1.0 - smoothstep(0.5, 0.78, nat.y);
    wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wAsphalt *= k; wMoss *= k; wField *= k; wStraw *= k; wSand *= k;
    wPebbles += stone * (1.0 - cliff);
    wRock += max(stone, raw2) * cliff;
    wSoil += raw2 * (1.0 - cliff) * (1.0 - stone);
    grow *= k;
    // (a beach of sand rather than pebbles, see sandAt in shores.js)
    float beach = stone * (1.0 - cliff) * smoothstep(0.35, 0.65, (n0.b - 0.5) * 0.4 - vBed.y / max(vBed.x, 0.02));
    wPebbles -= beach;
    ${'SAND' in LAYERS ? 'wSand' : 'wFine'} += beach;
    // (as far as the water comes: damp, and little bits left along that line)
    damp = beach * smoothstep(-0.085, 0.06, line1) * (1.0 - wet);
    dry1 = 1.0 - smoothstep(-0.075, 0.075, line1 + 0.16 * (n0.r - 0.5));
    bits = beach * (1.0 - smoothstep(0.02, 0.06, abs(line1 - 0.045))) * mix(0.3, smoothstep(0.76, 0.86, n0.a * 0.9 + n0.r * 0.1), 1.0 - smoothstep(12.0, 40.0, vViewDist));
    tufts = beach * (1.0 - 0.8 * smoothstep(0.12, 0.7, vBed.x)) * (1.0 - damp) * smoothstep(0.54, 0.64, n0.b * 0.6 + n1.r * 0.4);
    grow = max(grow, tufts);
    shore1 = beach;
    hole1 = smoothstep(0.0, 0.25, own1 * smoothstep(0.0, 0.1, vBed.x) * (1.0 - stone) * (1.0 - cliff) * (1.0 - wet)); // (grass in the sand)
  }
  #endif
  {
    float k = 1.0 - wRock;
    wGrass *= k; wDry *= k; wSprout *= mix(k, 1.0, 0.3); wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wField *= k; wStraw *= k; wSand *= k;
    wMoss = max(wMoss * k, 0.0);
  }
  // mole hills: a few together, here and there in a meadow
  float moles = smoothstep(0.6, 0.67, n1.b * 0.7 + n2.r * 0.3);
  moles *= 1.0 - smoothstep(0.1, 0.4, wDry + hole1); // (none in poor ground)
  if (moles > 0.0 && wGrass + wDry > 0.7 && e > 1.0 && vWorldY < 1900.0 && (uCapture > 0.5 || vViewDist < 45.0)) {
    vec2 q = vWorldXZ / 1.6, c = mod(floor(q), 289.0), h = fract(sin(vec2(dot(c, vec2(12.9898, 78.233)), dot(c, vec2(39.346, 11.135)))) * 43758.5453), d = (fract(q) - 0.3 - 0.4 * h) * 1.6;
    float r = 0.13 + 0.12 * h.x, m = step(fract(h.x * 7.3 + h.y * 3.1), 0.35 * moles) * (1.0 - smoothstep(0.7, 1.15, (length(d) + 0.1 * (n0.r - 0.5)) / r));
    wSoil += 1.6 * m;
    wGrass *= 1.0 - m; wDry *= 1.0 - m; wSprout *= 1.0 - m;
    grow *= 1.0 - m;
    reliefN.xz += d / r * (0.8 * m);
    gdMacro = mix(gdMacro, vec3(0.1, 0.074, 0.05), m);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  // --- snow: what the summer has left of it, in the hollows and on the north
  // faces from 2300 m on, nearly everywhere above 3000 m; and where the photo
  // shows some ---
  vec4 folds = vec4(0.0, 0.0, 0.0, 1.0); // (of the snow, see SNOW_FOLDS)
  float dust = 0.0, melt = 0.0, snowD = -99.0; // (metres to its border, inside of it)
  // (the strip along the road leans in its own way: there its lie counts for nothing)
  float off1 = smoothstep(4.3, 9.0, e), high1 = vWorldY + mix(300.0, -900.0 * min(nat.z, 0.0), off1), det1 = wdx.x * wdy.y - wdx.y * wdy.x, long1 = 0.0;
  // (which way it falls: from its normal. From the pixels beside this one it was
  // wrong on very thin triangles, a dotted line, and cut the patches along edges)
  vec2 highG = -nat.xz / max(nat.y, 0.3);
  float dFdx1 = dFdx(vWorldY), dFdy1 = dFdy(vWorldY), fluted = 0.0; // (how the ribs of a steep face turn to the sun)
  if (vWorldY > 1900.0) {
    // (smooth banks, tens of metres long, read only where they can change what
    // is there; and near their border twice more: which way they lie, and so how
    // many metres it is to it)
    vec2 sp = vWorldXZ / 170.0 + 0.2, to = vec2(0.0, 1.0);
    float left = high1 - 3010.0 + 760.0 * (n2.g - 0.5) + 50.0 * (n1.r - 0.5), s0 = 0.5, gl1 = 14.0, wide1 = clamp(0.6 * max(length(wdx), length(wdy)), 0.14, 1.0 + 0.03 * vViewDist); // (not wider on a facet seen from its side: a line of brown points)
    if (abs(left) < 260.0) s0 = textureLod(uNz, sp, 0.7).r;
    left += 500.0 * (s0 - 0.5);
    float far1 = abs(left) / (150.0 + 20.0 * wide1);
    if (far1 < 1.0 && wide1 < 6.0) {
      to = 490.0 * vec2(textureLod(uNz, sp + vec2(0.006, 0.0), 0.7).r - s0, textureLod(uNz, sp + vec2(0.0, 0.006), 0.7).r - s0) + highG;
      far1 = 1.0 - smoothstep(0.6, 1.0, far1);
      gl1 = mix(14.0, sqrt(dot(to, to) + 110.0), far1);
      // (its holes and its patches are longer down the slope)
      vec2 run = abs(nat.xz) * off1 + 0.02, l1 = vec2(26.0, 8.0);
      long1 = dot(run / (run.x + run.y), vec2(textureGrad(uNz, vWorldXZ / l1, wdx / l1, wdy / l1).g, textureGrad(uNz, vWorldXZ / l1.yx + 0.4, wdx / l1.yx, wdy / l1.yx).g)) - 0.5;
      long1 *= far1;
    }
    // (its border wanders; what is left of it lies in smaller patches around it,
    // and the ground comes through where it is thin)
    float d0 = left / gl1, d1 = d0 + 3.4 * (n0.b * 0.55 + n0.g * 0.45 - 0.5) + 4.0 * (n1.g - 0.5) + 8.0 * long1, thin1 = max(wide1, SNOW_THIN);
    float white = smoothstep(0.38, 0.62, gdL) * (1.0 - smoothstep(0.25, 0.5, (mx - mn) / mx)) * smoothstep(1900.0, 2150.0, vWorldY);
    d1 = max(d1, (white - 0.5) * 3.0 - 40.0 * max(0.2 - white, 0.0));
    float steep2 = (1.0 - smoothstep(0.62, 0.76, nat.y)) * off1, rib1 = 0.5, rib2 = 0.0, shelf = 0.0;
    // (single patches beyond it, fewer and fewer; on a steep face its ledges hold them)
    d1 = max(d1, -3.0 * steep2 + max(5.5 * (n0.r * 0.6 + n0.b * 0.4 - 0.62), 9.0 * long1 - 1.1 + 1.6 * (n0.g - 0.5)) + 0.25 * min(d1, 0.0));
    // (a bank holds it too; far away rock shows through on the steep faces. Near
    // the road it has melted, but for some crumbs; none on the asphalt)
    float steep1 = 0.16 * (1.0 - smoothstep(40.0, 160.0, vViewDist)), hold = mix(3.0, (nat.y + (n0.g - 0.5) * 0.14 - 0.58 + steep1) * 14.0, off1);
    if (steep2 > 0.0 && uCapture < 0.5) {
      // (from the side it faces; from both, a few degrees wide, where it turns)
      vec2 way2 = abs(nat.xz) / (abs(nat.x) + abs(nat.z));
      float x2 = smoothstep(0.42, 0.58, way2.x), y2 = vWorldY / 74.0;
      vec2 dy2 = vec2(dFdx1, dFdy1) / 74.0, to2 = normalize(GD_SUN.xz) * max(0.35, 0.004 * vViewDist);
      if (x2 > 0.0) {
        float at2 = vWorldXZ.y / 23.0 + 0.04 * sin(vWorldY * 0.21);
        vec2 gx = vec2(wdx.y / 23.0, dy2.x), gy = vec2(wdy.y / 23.0, dy2.y);
        float r = textureGrad(uNz, vec2(at2, y2), gx, gy).r;
        rib1 += x2 * (r - 0.5);
        rib2 += x2 * (r - textureGrad(uNz, vec2(at2 + to2.y / 23.0, y2), gx, gy).r);
        shelf += x2 * textureGrad(uNz, vec2(at2, y2) * SHELF + vec2(0.0, 0.5 * sin(1.3 * at2)), gx * SHELF, gy * SHELF).g;
      }
      if (x2 < 1.0) {
        float at2 = vWorldXZ.x / 23.0 + 0.04 * sin(vWorldY * 0.21) + 0.37;
        vec2 gx = vec2(wdx.x / 23.0, dy2.x), gy = vec2(wdy.x / 23.0, dy2.y);
        float r = textureGrad(uNz, vec2(at2, y2), gx, gy).r;
        rib1 += (1.0 - x2) * (r - 0.5);
        rib2 += (1.0 - x2) * (r - textureGrad(uNz, vec2(at2 + to2.x / 23.0, y2), gx, gy).r);
        shelf += (1.0 - x2) * textureGrad(uNz, vec2(at2, y2) * SHELF + vec2(0.0, 0.5 * sin(1.3 * at2)), gx * SHELF, gy * SHELF).g;
      }
      hold = mix(hold, (nat.y - 0.56 + 0.4 * steep1 - 1.1 * (rib1 - 0.5) - 0.35 * (n1.g - 0.5)) * 7.0, steep2);
      fluted = steep2 * rib2;
    }
    float road = 0.9 * (e - 1.6) + 3.6 * (n1.g - 0.5) + 2.2 * (n0.b - 0.5);
    d0 = min(d1, hold);
    // (below the snow line, what lies on its ledges: longer than high, cut
    // sharp; in metres)
    if (shelf > 0.0) d0 = max(d0, 5.0 * (shelf - 0.65 + 0.5 * (rib1 - 0.5) - 0.06 * smoothstep(0.0, 900.0, -left) - 0.2 * smoothstep(-150.0, 100.0, left)) - 4.0 * (1.0 - steep2) - 2.0 * smoothstep(180.0, 420.0, vViewDist));
    d1 = min(d0, road);
    d1 = min(max(d1, min(d0 * 0.2, 0.3 * (n0.a - 0.7) + 0.12 * min(road, 0.0))), (e - 0.1) * 3.0) - 9.0 * paved;
    snowD = d1;
    wSnow = smoothstep(-thin1, thin1, d1);
    // (clean but for its last metre; around it the ground is soaked, its grass
    // yellow and still lying flat)
    if (wSnow > 0.0 && uCapture < 0.5) {
      float px1 = max(length(wdx), length(wdy)), in1 = max(smoothstep(6.0, 55.0, left), smoothstep(0.55, 0.95, white)), lies1 = smoothstep(1.5, 5.0, e) * in1 * smoothstep(0.52, 0.78, nat.y);
      px1 = min(px1, 0.2 + 0.03 * vViewDist);
      folds = snowFolds(vWorldXZ, px1, n0.g * 0.7 + n0.r * 0.3);
      folds.xyz *= lies1;
      folds.w = mix(1.0, folds.w * (1.0 - 0.75 * steep2), in1 * smoothstep(5.0, 16.0, vViewDist));
      reliefN.xz -= folds.xy * wSnow;
    }
    dust = wSnow * (0.08 * smoothstep(0.5, 0.8, n1.g) + 0.6 * (1.0 - smoothstep(0.05, 1.1, d1 + 0.9 * (n0.g - 0.5))));
    melt = (1.0 - wSnow) * smoothstep(-1.7, -0.25, d1 + 1.8 * (n0.b - 0.5) + 1.4 * (n1.g - 0.5)) * smoothstep(0.0, 1.0, hold) * smoothstep(0.0, 0.4, e) * (1.0 - paved);
    wDry += 0.5 * melt * wGrass;
    wGrass *= 1.0 - 0.6 * melt;
    wSoil += 0.3 * melt;
    grow *= 1.0 - 0.4 * melt;
    float k = 1.0 - wSnow;
    wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wMoss *= k;
    grow *= k * k;
    float bare = 0.85 * steep2 * k;
    if (bare > 0.0) {
      wGrass *= 1.0 - bare; wDry *= 1.0 - bare; wSprout *= 1.0 - bare; wSoil *= 1.0 - bare; wMoss *= 1.0 - bare; grow *= 1.0 - bare;
      melt *= 1.0 - bare;
      wRock = max(wRock, bare);
      gdMacro = mix(gdMacro, vec3(0.225, 0.222, 0.215), 0.8 * bare);
      gdL = max(dot(gdMacro, GD_LUMA), 0.01);
      gCrag = bare;
    }
  }

  vec2 snowG = vec2(dFdx(snowD), dFdy(snowD)); // (which way it lies)
  snowG = vec2(snowG.x * wdy.y - snowG.y * wdx.y, snowG.y * wdx.x - snowG.x * wdy.x) * sign(det1);

  // --- the matter ---
  #ifdef GROUND_LITE
  float soft = 1.0 - paved * 0.7, green1 = clamp(wGrass + wDry + 0.6 * wSprout, 0.0, 1.0);
  ${['GRASS', 'DRY', 'SPROUT', 'LEAVES', 'NEEDLES', 'SOIL', 'GRAVEL', 'SCREE', 'PEBBLES', 'ASPHALT', 'FIELD', 'STRAW', 'SAND', 'SNOW', 'MOSS'].map((n) => pick(n, 'w' + n[0] + n.slice(1).toLowerCase())).join('\n  ')}
  ${pick('FINE', 'wFine')}
  ${pick('ROCK', 'wRock * (0.55 + 0.45 * n1.b) * step(gCrag, 0.3)')}
  ${pick('CLIFF', 'wRock * (0.9 - 0.45 * n1.b) * beds + gCrag')}
  // (the share of the second, in the eyes of the grass: it grows in patches,
  // where the ground is green)
  float gs = gW2 * gW2 * gW2 / max(gW1 * gW1 * gW1 + gW2 * gW2 * gW2, 1e-6), grassy = mix(GD_G[gK1], GD_G[gK2], gs);
  // (far away a photograph is one plain tone: it is no longer read)
  vec3 t1 = gdTint(gK1), t2 = gW2 > 0.0 ? gdTint(gK2) : t1, gc = GD_A[gK1].rgb * t1;
  if (gW2 > 0.0) gc = mix(gc, GD_A[gK2].rgb * t2, gW2 * gW2 / max(gW1 * gW1 + gW2 * gW2, 1e-9));
  float stone1 = 0.0; // (a loose stone: no tint of the plants on it)
  #ifdef GROUND_NEAR
  // (not a cliff: its picture is as wide as a house)
  bool snowy = gK1 == ${layer('SNOW')} || gK2 == ${layer('SNOW')} && gW2 > 0.0, sandy = !snowy && (gK1 == ${layer('SAND')} || gK2 == ${layer('SAND')} && gW2 > 0.0);
  #ifdef USE_MAP
  bool foot1 = !snowy && !sandy && gBare > 0.5;
  #else
  bool foot1 = !snowy && !sandy && (gBank || nat.y < 0.82 && vWorldY < 1750.0);
  #endif
  float grain = gK1 == ${layer('ROCK')} || gK1 == ${layer('CLIFF')} ? 1.0 : 1.0 - (snowy || sandy ? smoothstep(80.0, 120.0, vd) : foot1 ? smoothstep(90.0, 150.0, vd) : smoothstep(mix(30.0, 60.0, woods), mix(46.0, 95.0, woods), vd));
  if (grain > 0.0) {
    vec3 u, u2;
    vec2 dx, dy, dx2, dy2, sun, sun2;
    int top1 = gK1;
    vec4 c = gdRead(gK1, u, dx, dy, sun);
    gBestH = c.a;
    vec3 fine = c.rgb * t1;
    // (where two of them meet the higher one shows; loose stones on asphalt,
    // stones through thin snow: fewer and fewer of them, down to single ones)
    bool stones1 = !snowy && !sandy && (gK1 == ${layer('SCREE')} || gK2 == ${layer('SCREE')});
    float loose1 = gK1 == ${layer('ASPHALT')} || gK2 == ${layer('ASPHALT')} || snowy || sandy ? 0.1 : stones1 ? 0.15 : 0.22;
    if (gW2 > (stones1 ? 0.07 : loose1 < 0.2 ? 0.04 : 0.2) * gW1) {
      vec4 q = gdRead(gK2, u2, dx2, dy2, sun2);
      // (one or the other, with a thin border: half of each is a blur. A wider
      // one further on, where the stones are no longer seen one by one)
      // (grains of the one lie on the other)
      float over = q.a - c.a + loose1 * log2(gW2 / gW1) + 0.3 * (n0.a - 0.5), rim2 = (stones1 ? 0.05 : 0.1) + 0.35 * smoothstep(stones1 ? 12.0 : 5.0, stones1 ? 60.0 : 28.0, vd), lip = 9.0;
      if (snowy) {
        // (snow: cut sharp, in metres; stones and stalks come through where it is thin)
        lip = snowD + 0.25 * ((gK1 == ${layer('SNOW')} ? c.a : q.a) - 0.5) - (gCrag > 0.0 ? 0.7 : 0.6) * ((gK1 == ${layer('SNOW')} ? q.a : c.a) - 0.5) + (gCrag > 0.0 ? 0.1 : 0.32) * (n0.a - 0.5);
        over = gK1 == ${layer('SNOW')} ? -lip : lip;
        rim2 = clamp(0.35 * (length(wdx) + length(wdy)), 0.012, 0.05 + 0.01 * vd);
      } else if (sandy) {
        // (sand: it lies between the others and fills their hollows, in drifts)
        over = 0.3 * log2(gW2 / gW1) + 0.9 * (gK1 == ${layer('SAND')} ? q.a - 0.5 : 0.5 - c.a) + (gK1 == ${layer('SAND')} ? -1.0 : 1.0) * (0.9 * (n0.g - 0.5) + 0.4 * (n0.a - 0.5));
        rim2 = 0.07 + 0.35 * smoothstep(6.0, 40.0, vd);
      }
      // (the grains change at once, the tone little by little: dust and earth of
      // the one lie on the other; not on snow)
      vec3 m1 = GD_A[gK1].rgb * t1, m2 = GD_A[gK2].rgb * t2, m = mix(m1, m2, 0.5 * smoothstep(0.167, 0.5, gW2 / (gW1 + gW2)));
      float dusty = snowy ? 0.0 : stones1 ? 0.12 : 0.65; // (a stone in the grass keeps the colour of stone)
      fine = mix(fine * mix(vec3(1.0), m / max(m1, vec3(1e-3)), dusty), q.rgb * t2 * mix(vec3(1.0), m / max(m2, vec3(1e-3)), dusty), smoothstep(-rim2, rim2, over));
      if (stones1) {
        // (earth around the stones, and in what grows between them)
        float grown = gK1 == ${layer('SCREE')} ? over : -over;
        fine = mix(fine, GD_A[${layer('SOIL')}].rgb * gdTint(${layer('SOIL')}) * (0.45 + 0.8 * (gK1 == ${layer('SCREE')} ? q.a : c.a)), 0.75 * smoothstep(-0.02, 0.02, grown) * (1.0 - smoothstep(0.04, 0.17, grown + 0.12 * (n0.b - 0.5))));
      }
      if (over > 0.0) { u = u2; dx = dx2; dy = dy2; sun = sun2; gBestH = q.a; top1 = gK2; }
      // (thin sand is damp and darker)
      if (sandy && top1 == ${layer('SAND')}) fine *= 0.76 + 0.24 * smoothstep(0.0, 0.6, abs(over));
      if (snowy) {
        // (a few centimetres thick: the lip grey and icy, in the light on one
        // side, its fine shade on the ground on the other)
        vec2 to1 = normalize(snowG + 1e-6);
        float close1 = 1.0 - smoothstep(12.0, 40.0, vd), lip1 = smoothstep(-0.01, 0.015, lip) * (1.0 - smoothstep(0.03, 0.15, lip)) * close1;
        reliefN.xz -= to1 * (1.1 * lip1);
        vec3 soak = mix(vec3(1.0), mix(vec3(0.5, 0.465, 0.42), vec3(0.85), min(1.0, 1.2 * gCrag)), smoothstep(-0.5, -0.05, lip + 0.35 * (n0.g - 0.5))), grey = mix(vec3(0.6, 0.605, 0.61), vec3(1.0), smoothstep(0.0, 0.32, lip + 0.2 * (n0.b - 0.5)));
        fine *= mix(soak, grey, smoothstep(-rim2, rim2, lip)) * (1.0 - 0.4 * close1 * smoothstep(-0.14, -0.02, lip) * (1.0 - smoothstep(-0.01, 0.01, lip)) * smoothstep(-0.2, 0.5, dot(to1, normalize(GD_SUN.xz))));
      }
    }
    // snow and sand are read once more, smaller near the eye (crystals and
    // crumbs; coloured grains), wider further on (the hollows, the long ripples)
    // (smooth where the water comes)
    if (top1 == ${layer('SAND')} && damp > 0.0) fine = mix(fine, GD_A[${layer('SAND')}].rgb * (gK1 == ${layer('SAND')} ? t1 : t2), 0.45 * damp);
    vec4 q9 = vec4(0.5);
    vec3 u9 = u;
    float s9 = vd > 9.0 ? 0.26 : 4.7, big9 = 0.0;
    bool loose9 = top1 == ${layer('SNOW')} || top1 == ${layer('SAND')};
    // (where the snow is calm there is nothing more to read)
    float rough1 = top1 == ${layer('SNOW')} ? smoothstep(0.22, 0.85, folds.w) : 1.0;
    if (loose9 && (vd < 9.0 || rough1 > 0.0)) {
      u9 = vec3(u.xy * s9 + 0.21, u.z);
      q9 = textureGrad(uGC, u9, dx * s9, dy * s9);
      big9 = smoothstep(9.0, 17.0, vd);
      float a9 = vd > 9.0 ? (top1 == ${layer('SAND')} ? 0.3 : 0.65 * rough1) * big9 : 1.0 - smoothstep(3.5, 9.0, vd);
      fine *= mix(vec3(1.0), q9.rgb / GD_A[top1].rgb, a9) * (1.0 + (vd > 9.0 ? 0.35 : top1 == ${layer('SAND')} ? 0.25 : 0.8) * a9 * (q9.a - 0.5));
    }
    if (gCrag > 0.3 && top1 == ${layer('CLIFF')} && vd < 170.0) {
      s9 = vd + 24.0 * n0.a > 40.0 ? 2.3 : 2.6;
      q9 = textureGrad(uGC, vec3(u.xy * s9 + 0.21, u.z), dx * s9, dy * s9);
      float gc9 = clamp(1.0 + 1.1 * (dot(q9.rgb, GD_LUMA) / 0.24 - 0.95), 0.5, 1.5) * (0.75 + 0.5 * q9.a);
      fine *= mix(1.0, gc9, min(1.0, 1.2 * gCrag) * (1.0 - smoothstep(90.0, 170.0, vd)));
    }
    // (a face of rock right beside the road: its picture, as wide as a house, has nothing finer than two fingers)
    float close9 = top1 == ${layer('CLIFF')} && gCrag < 0.3 ? 1.0 - smoothstep(8.0, 16.0, vd) : 0.0, lit9 = 0.0;
    if (close9 > 0.0) {
      vec4 r9 = textureGrad(uGC, vec3(u.xy * 15.0, uGL[${layer('ROCK')}]), dx * 16.0, dy * 16.0);
      lit9 = r9.a - textureGrad(uGC, vec3((u.xy + sun * (0.012 + 0.0006 * vd)) * 15.0, uGL[${layer('ROCK')}]), dx * 16.0, dy * 16.0).a;
      fine *= mix(1.0, clamp(dot(r9.rgb, GD_LUMA) / ${layerLight('ROCK').toFixed(4)}, 0.3, 1.6), 0.85 * close9);
    }
    if (top1 == ${layer('SNOW')}) fine = mix(GD_A[top1].rgb * (gK1 == top1 ? t1 : t2), fine, 0.2 + 0.8 * folds.w);
    if (foot1 && top1 < ${layer('SCREE')}) fine *= 0.5 + gBestH;
    float plain1 = 1.0 - 0.3 * GD_G[top1 == ${layer('SCREE')} ? top1 : gK1];
    if (top1 == ${layer('SCREE')}) { stone1 = grain; fine *= mix(vec3(1.05, 1.06, 1.02), vec3(1.08, 1.1, 1.2), smoothstep(0.35, 0.6, gBestH)) * mix(vec3(1.0), vec3(1.36, 1.28, 1.14), gBare); }
    gc = mix(gc, fine, grain * plain1);
    if (gdFlat(top1)) {
      gdTold = top1;
      gdMuch = grain * plain1 * (1.0 - wet);
      // (a dark picture with a few pale leaves: on pale soil further on they were sparks)
      if (top1 == ${layer('LEAVES')}) gdMuch *= 1.0 - 0.7 * smoothstep(10.0, 18.0, vViewDist);
    }
    // its relief: the sides that face the sun are bright, the others and the
    // bottom dark: one more reading, a little way toward the sun
    float near = 1.0 - (gK1 == ${layer('ROCK')} || gK1 == ${layer('CLIFF')} ? (gCrag > 0.0 ? smoothstep(70.0, 260.0, vd) : smoothstep(ROCK_NEAR.x, ROCK_NEAR.y, vd)) : top1 == ${layer('SAND')} ? smoothstep(16.0, 40.0, vd) : loose9 ? smoothstep(11.0, 24.0, vd) : foot1 ? smoothstep(50.0, 120.0, vd) : smoothstep(13.0, 30.0, vd));
    if (top1 == ${layer('SNOW')}) near *= rough1;
    if (near > 0.0) {
      float step1 = 0.03 + (gCrag > 0.0 ? 0.0045 : 0.0011) * vd, h = textureGrad(uGC, vec3(u.xy + sun * step1, u.z), dx, dy).a;
      // (asphalt is almost flat)
      #ifdef GROUND_LITE
      near *= mix(GD_H[loose9 ? top1 : gK1], 1.0, paved);
      #else
      near *= mix(GD_H[loose9 ? top1 : gK1], 0.62, paved);
      #endif
      near *= 1.0 - 0.7 * damp;
      // (pale and soft ones: no black in their hollows)
      vec3 clear1 = top1 == ${layer('SNOW')} ? vec3(0.5, 0.8, 0.28) : top1 == ${layer('SAND')} ? vec3(0.55, 0.78, 0.4) : vec3(0.22, 0.5, 0.62);
      gdSun *= clamp(1.0 + near * (gCrag > 0.3 ? 4.5 : 3.4) * (gBestH - h), clear1.x, gCrag > 0.3 ? 1.35 : 1.75);
      gdSky = mix(1.0, clear1.y + clear1.z * gBestH, near);
    }
    gdSun *= clamp(1.0 + 1.7 * close9 * lit9, 0.4, 1.5);
    // (in the shade a face of rock is lit by the snow and the slopes around it)
    if (top1 == ${layer('CLIFF')}) gdSky *= 1.0 + 0.85 * min(1.0, 1.2 * gCrag);
    big9 *= 1.0 - smoothstep(60.0, 120.0, vd);
    if (top1 == ${layer('SNOW')} && big9 > 0.0) {
      float h = textureGrad(uGC, vec3(u9.xy + sun * (s9 * (0.09 + 0.002 * vd)), u9.z), dx * s9, dy * s9).a;
      big9 *= GD_H[top1] * rough1;
      gdSun *= clamp(1.0 + big9 * 3.4 * (q9.a - h), 0.3, 1.6);
      gdSky *= mix(1.0, 0.6 + 0.5 * q9.a, big9);
      gdSun = max(gdSun, 0.5);
      gdSky = max(gdSky, 0.85);
    }
  }
  #endif
  // seen from further away: the clumps, their light, their shade and their
  // plants; larger patches of them beyond. Each as far as a pixel can show it
  {
    float l1 = length(vec3(wdx, dFdx(vWorldY))), l2 = length(vec3(wdy, dFdy(vWorldY))), fp = max(min(l1, l2), max(l1, l2) * 0.25), kg = (1.0 - paved) * mix(0.8, 1.0, green1);
    float ka = kg * smoothstep(4.0, 14.0, vd) * (1.0 - smoothstep(0.25, 0.6, fp)), kb = kg * smoothstep(20.0, 60.0, vd) * (1.0 - smoothstep(1.4, 3.5, fp)), dim = 1.0;
    // (from the side their light and shade would be long streaks: a meadow has
    // none, its plants stand up)
    float open1 = smoothstep(0.12, 0.5, min(l1, l2) / max(max(l1, l2), 1e-6)) * (1.0 - wSnow);
    // (a face of rock: its ribs and its hollows, some metres wide)
    if (beds > 1.0) {
      // (from afar the same ones, four times as large: buttresses and gullies. One or
      // the other, so that it is read once only)
      float at1 = vd + 60.0 * (n1.r - 0.5), far1 = step(210.0, at1), scale1 = mix(1.0, 0.25, far1);
      vec4 q = textureGrad(uClumps, sideP * vec2(0.055, 0.032) * scale1 + 0.13, sideX * vec2(0.04, 0.024) * scale1, sideY * vec2(0.04, 0.024) * scale1);
      float k = smoothstep(6.0, 20.0, vd) * (1.0 - smoothstep(1500.0, 3000.0, vd)) * (0.4 + 0.6 * smoothstep(0.0, 0.4, abs(log2(max(at1, 1.0) / 210.0))));
      reliefN += (sideT * (q.r * 2.0 - 1.004) + gWB * (q.g * 2.0 - 1.004)) * (0.9 * k * mix(0.5, 1.0, wRock));
      gc *= mix(1.0, 0.4 + 1.2 * q.b, k * mix(0.35, 0.95, wRock)) * mix(1.0, 0.5 + n0.g, green1 * smoothstep(12.0, 40.0, vd));
      // (its beds: some stand out, pale and dry, some lie back in the shade)
      gc *= 1.0 + 0.9 * k * wRock * (n1.r + 0.6 * n0.b - 0.8);
${CRACKS('k')}
    }
    if (beds > 1.0 || gCrag > 0.3) ka = kb = 0.0; // (nor has a face of rock)
    ka *= (1.0 - 0.6 * max(wSnow, wSand)) * mix(1.0, smoothstep(0.22, 0.85, folds.w), wSnow);
    kb *= 1.0 - 0.6 * wSnow;
    kb *= 1.0 - 0.5 * wSand;
    ka *= 1.0 - 0.7 * ldIn;
    kb *= 1.0 - 0.7 * ldIn;
    // (their plants' tints: on dead leaves and earth they would turn orange)
    float hue1 = (1.0 - wSnow) * (1.0 - 0.9 * stone1);
    #ifndef USE_MAP
    hue1 *= mix(0.25, 1.0, green1);
    #endif
    // (a slope that the sun only brushes: the least hummock would be a black line)
    float lit1 = smoothstep(0.0, 0.6, dot(nat, GD_SUN));
    if (ka > 0.0) {
      vec4 q = textureGrad(uClumps, vWorldXZ * 0.08, wdx * 0.06, wdy * 0.06);
      reliefN.xz += (q.rg * 2.0 - 1.004) * (0.7 * ka * lit1 * mix(0.4, 1.0, open1));
      dim = mix(1.0, 2.0 * q.b, ka * mix(mix(0.16, 0.62, litter), 0.85, open1));
      gc *= mix(vec3(1.0), mix(vec3(0.86, 1.03, 0.86), vec3(1.14, 1.0, 0.9), smoothstep(0.3, 0.75, q.a)), 0.7 * ka * hue1);
    }
    if (kb > 0.0) {
      vec4 q = textureGrad(uClumps, vec2(vWorldXZ.y, -vWorldXZ.x) * 0.0077 + 0.31, vec2(wdx.y, -wdx.x) * 0.0058, vec2(wdy.y, -wdy.x) * 0.0058);
      reliefN.xz += vec2(1.004 - q.g * 2.0, q.r * 2.0 - 1.004) * (0.45 * kb * lit1 * mix(0.5, 1.0, open1));
      dim *= mix(1.0, 2.0 * q.b, kb * mix(mix(0.22, 0.6, litter), mix(0.55, 0.7, litter), open1));
      gc *= mix(vec3(1.0), mix(vec3(0.84, 0.98, 0.86), vec3(1.14, 1.03, 0.96), smoothstep(0.28, 0.75, q.a)), 0.75 * kb * hue1);
    }
    // (both together are never black)
    gc *= max(dim, 0.25 + 0.75 * dim);
  }
  #ifdef GROUND_NEAR
  // (a yard, trodden, goes up and down, and the gravel beside the road: humps of a hand to a pace and wide
  // hollows, in the noise that is there already: how it changes from pixel to pixel says how it leans)
  {
    float px1 = max(length(wdx), length(wdy)), bare1 = max(paved * (1.0 - 0.7 * weedy), 0.60 * min(1.0, wGravel + wFine) * (1.0 - green1) * (1.0 - smoothstep(2.5, 4.0, e))) * (1.0 - wSnow) * (1.0 - strip), k0 = bare1 * (1.0 - smoothstep(0.12, 0.4, px1)), k1 = bare1 * (1.0 - smoothstep(0.8, 2.4, px1));
    float up0 = 0.6 * n0.r + 0.4 * n0.b - 0.5, up1 = n1.r - 0.5, D1 = wdx.x * wdy.y - wdx.y * wdy.x;
    vec2 dh = vec2(dFdx(up0), dFdy(up0)) * (0.2 * k0) + vec2(dFdx(up1), dFdy(up1)) * (0.8 * k1), lean1 = vec2(dh.x * wdy.y - dh.y * wdx.y, dh.y * wdx.x - dh.x * wdy.x) / (abs(D1) > 1e-9 ? D1 : 1e9);
    reliefN.xz -= lean1 / max(1.0, length(lean1) / 0.45);
  }
  #endif
  // large patches, drier and greener, lighter and darker
  gc *= mix(vec3(1.0), mix(vec3(0.88, 0.96, 0.9), vec3(1.1, 1.04, 0.98), clamp(0.5 + soft * ((n1.r - 0.5) * 1.2 + (n2.b - 0.5) * 1.1), 0.0, 1.0)), 1.0 - max(wSnow, 0.75 * ldIn));
  #else
  ${['Grass', 'Dry', 'Sprout', 'Leaves', 'Needles', 'Soil', 'Gravel', 'Fine', 'Scree', 'Pebbles', 'Asphalt', 'Field', 'Straw', 'Sand', 'Snow', 'Moss', 'Rock'].map((n) => `gTop = max(gTop, w${n});`).join(' ')}
  ${add('GRASS', 'wGrass')}
  ${add('DRY', 'wDry')}
  ${add('SPROUT', 'wSprout')}
  ${add('LEAVES', 'wLeaves')}
  ${add('NEEDLES', 'wNeedles')}
  ${add('SOIL', 'wSoil')}
  ${add('GRAVEL', 'wGravel')}
  ${add('GRAVEL', 'wFine', false, 0.78125)}
  ${add('SCREE', 'wScree')}
  ${add('PEBBLES', 'wPebbles')}
  ${add('ASPHALT', 'wAsphalt')}
  ${['FIELD', 'STRAW', 'SAND', 'SNOW'].map((n) => add(n, 'w' + n[0] + n.slice(1).toLowerCase())).join('\n  ')}
  ${add('MOSS', 'wMoss')}
  ${add('ROCK', 'wRock * (0.55 + 0.45 * n1.b) * step(gCrag, 0.3)', true)}
  ${add('CLIFF', 'wRock * (0.9 - 0.45 * n1.b) * beds + gCrag', true)}
  vec3 gc = gSumC / max(gSum, 1e-4);
  gc = mix(gc, ${SNOW_TONE}, 0.7 * wSnow * (1.0 - folds.w));
  #ifdef GROUND_NEAR
  if (gCrag > 0.3 && gBestU.z == ${layer('CLIFF')}.0) {
    float s9 = 2.3 / gS0;
    vec4 q9 = textureGrad(uGC, vec3(gBestU.xy * (s9 * gS0) + 0.21, gBestU.z), vec2(dot(gPx, gT0), dot(gPx, gB0)) * (0.7 * s9), vec2(dot(gPy, gT0), dot(gPy, gB0)) * (0.7 * s9));
    float gc9 = clamp(1.0 + 1.1 * (dot(q9.rgb, GD_LUMA) / 0.24 - 0.95), 0.5, 1.5) * (0.75 + 0.5 * q9.a);
    gc *= mix(1.0, gc9, min(1.0, 1.2 * gCrag) * (1.0 - wSnow));
  }
  #endif
  float soft = (1.0 - paved * 0.7) * (1.0 - wSnow) * (1.0 - min(1.0, 1.2 * gCrag)); // (no plant's tint on snow)
  // large patches, lighter and darker, as the ground has at every scale
  gc *= 1.0 + soft * ((n1.r - 0.5) * 0.3 + (n2.b - 0.5) * 0.25);
  // (these too lie on a steep face as it stands: from above they were long plumb lines on it)
  float face1 = step(1.0001, beds);
  vec2 lie1 = face1 > 0.0 ? sideP : vTileXZ, lie1x = dFdx(vTileXZ), lie1y = dFdy(vTileXZ);
  if (face1 > 0.0) {
    // (a little out of focus: its finest grain would twinkle as one rides)
    lie1x = 2.0 * sideX;
    lie1y = 2.0 * sideY;
  }
  if (face1 > 0.0) {
    float k9 = min(1.0, beds) * smoothstep(6.0, 20.0, vd) * (1.0 - smoothstep(1500.0, 3000.0, vd)) * (1.0 - wSnow);
${CRACKS('k9')}
  }
  // seen from further away the small matter melts into one smooth tone:
  // larger clumps take over, each at its distance
  {
    float k1 = smoothstep(7.0, 32.0, vViewDist) * (1.0 - smoothstep(260.0, 480.0, vViewDist)), k2 = smoothstep(35.0, 130.0, vViewDist) * (1.0 - smoothstep(1100.0, 2000.0, vViewDist));
    float c1 = dot(textureGrad(uGC, vec3(lie1 / 12.5, ${layer('SPROUT')}.0), lie1x / 12.5, lie1y / 12.5).rgb, GD_LUMA) / ${F(0.2126 * LAYERS.SPROUT.mean[0] + 0.7152 * LAYERS.SPROUT.mean[1] + 0.0722 * LAYERS.SPROUT.mean[2])};
    vec4 g2 = textureGrad(uGC, vec3(vec2(lie1.y, -lie1.x) / 50.0 + 0.17, ${layer('GRASS')}.0), vec2(lie1x.y, -lie1x.x) / 50.0, vec2(lie1y.y, -lie1y.x) / 50.0);
    float c2 = dot(g2.rgb, GD_LUMA) / ${F(0.2126 * LAYERS.GRASS.mean[0] + 0.7152 * LAYERS.GRASS.mean[1] + 0.0722 * LAYERS.GRASS.mean[2])};
    gc *= mix(1.0, clamp(c1, 0.4, 1.9), 0.6 * k1 * soft) * mix(1.0, clamp(c2, 0.45, 1.8), 0.7 * k2 * soft);
    // (drier on the hummocks, greener in the hollows)
    gc *= mix(vec3(1.0), mix(vec3(0.9, 1.05, 0.85), vec3(1.12, 0.99, 0.95), smoothstep(0.35, 0.65, g2.a)), 0.6 * soft * max(k1, k2) * (1.0 - face1 * wRock));
  }
  #ifdef GROUND_NEAR
  reliefN += gSumN / max(gSum, 1e-4) * (gdFine * mix(1.0, 0.25 + 0.75 * folds.w, wSnow));
  // it goes up and down: clods and hummocks, seen from further away
  {
    float bump = max(soft, 0.6 * wSnow * folds.w) * (1.0 - smoothstep(150.0, 260.0, vViewDist));
    vec2 b1 = textureGrad(uGN, vec3(lie1 / 12.5, ${layer('SPROUT')}.0), lie1x / 12.5, lie1y / 12.5).rg - 0.502, b2 = textureGrad(uGN, vec3(vec2(lie1.y, -lie1.x) / 50.0 + 0.17, ${layer('GRASS')}.0), vec2(lie1x.y, -lie1x.x) / 50.0, vec2(lie1y.y, -lie1y.x) / 50.0).rg - 0.502;
    reliefN += (face1 > 0.0 ? 0.5 * (sideT * (b1.x - b2.y) - gWB * (b1.y + b2.x)) : vec3(b1.x - b2.y, 0.0, -b1.y - b2.x)) * (1.1 * bump);
  }
  // (a yard, trodden, goes up and down, and the gravel beside the road: humps of a hand to a pace and wide
  // hollows, in the noise that is there already: how it changes from pixel to pixel says how it leans)
  {
    float green1 = clamp(wGrass + wDry + 0.6 * wSprout, 0.0, 1.0);
    float px1 = max(length(wdx), length(wdy)), bare1 = max(paved * (1.0 - 0.7 * weedy), 0.60 * min(1.0, wGravel + wFine) * (1.0 - green1) * (1.0 - smoothstep(2.5, 4.0, e))) * (1.0 - wSnow) * (1.0 - strip), k0 = bare1 * (1.0 - smoothstep(0.12, 0.4, px1)), k1 = bare1 * (1.0 - smoothstep(0.8, 2.4, px1));
    float up0 = 0.6 * n0.r + 0.4 * n0.b - 0.5, up1 = n1.r - 0.5, D1 = wdx.x * wdy.y - wdx.y * wdy.x;
    vec2 dh = vec2(dFdx(up0), dFdy(up0)) * (0.3 * k0) + vec2(dFdx(up1), dFdy(up1)) * k1, lean1 = vec2(dh.x * wdy.y - dh.y * wdx.y, dh.y * wdx.x - dh.x * wdy.x) / (abs(D1) > 1e-9 ? D1 : 1e9);
    reliefN.xz -= lean1 / max(1.0, length(lean1) / 0.45);
  }
  // the sun does not reach the bottom of the relief
  float close = (1.0 - smoothstep(12.0, 45.0, vViewDist)) * mix(1.0, folds.w, wSnow);
  if (close > 0.0 && gSum > 0.0) {
    vec2 sd = vec2(dot(GD_SUN, gT0), dot(GD_SUN, gB0)) / gS0, dx = vec2(dot(gPx, gT0), dot(gPx, gB0)) / gS0, dy = vec2(dot(gPy, gT0), dot(gPy, gB0)) / gS0;
    // (the first step, 1.4 cm: as long as a pixel is not wider than two of them)
    float thin1 = 1.0 - smoothstep(0.018, 0.03, min(length(wdx), length(wdy))), h1 = gBestH;
    if (thin1 > 0.0) h1 = mix(gBestH, textureGrad(uGC, vec3(gBestU.xy + sd * 0.014, gBestU.z), dx, dy).a, thin1);
    float h2 = textureGrad(uGC, vec3(gBestU.xy + sd * 0.045, gBestU.z), dx, dy).a;
    gdSun = 1.0 - close * 0.75 * smoothstep(0.02, 0.32, max(h1 - gBestH - 0.06, h2 - gBestH - 0.2));
    gdSky = mix(1.0, 0.62 + 0.38 * smoothstep(0.05, 0.55, gBestH), close);
  }
  // (a face of rock right beside the road: its picture, as wide as a house, has nothing finer than two fingers)
  if (gBestU.z == ${layer('CLIFF')}.0 && gCrag < 0.3 && vd < 16.0) {
    float close9 = (1.0 - smoothstep(8.0, 16.0, vd)) * (1.0 - wSnow) * gBest / max(gSum, 1e-4);
    vec2 u9 = vec2(dot(gP, gT0), dot(gP, gB0)) * 1.5, dx9 = vec2(dot(gPx, gT0), dot(gPx, gB0)) * 1.2, dy9 = vec2(dot(gPy, gT0), dot(gPy, gB0)) * 1.2;
    vec4 r9 = textureGrad(uGC, vec3(u9, ${layer('ROCK')}.0), dx9, dy9);
    gc *= mix(1.0, clamp(dot(r9.rgb, GD_LUMA) / ${layerLight('ROCK').toFixed(4)}, 0.3, 1.6), 0.85 * close9);
    gdSun *= clamp(1.0 + 1.7 * close9 * (r9.a - textureGrad(uGC, vec3(u9 + vec2(dot(GD_SUN, gT0), dot(GD_SUN, gB0)) * (1.5 * (0.012 + 0.0006 * vd)), ${layer('ROCK')}.0), dx9, dy9).a), 0.4, 1.5);
  }
  gdSky *= 1.0 + 0.85 * min(1.0, 1.2 * gCrag);
  #endif
  #endif
${BENCHES}
  // sand: soft undulations, one to three metres long, a few centimetres high (how
  // the light falls on them)
  if (wSand > 0.3 && vViewDist < 160.0) {
    vec2 sd1 = normalize(GD_SUN.xz) * 0.4;
    float und1 = textureLod(uNz, (vWorldXZ - sd1) / 50.0, 1.0).g - textureLod(uNz, (vWorldXZ + sd1) / 50.0, 1.0).g;
    gdSun *= 1.0 + 1.2 * clamp(und1, -0.25, 0.25) * smoothstep(0.3, 0.7, wSand) * (1.0 - smoothstep(60.0, 160.0, vViewDist));
  }
  // ripples on sand: in patches a few metres wide, the crests sharp and short, no
  // two patches the same way; none where the water comes. (Drawn, not read)
  if (wSand > 0.5 && vViewDist < 90.0) {
    float patch1 = smoothstep(0.52, 0.62, max(n1.r, n1.b)) * smoothstep(0.5, 0.85, wSand) * min(dry1, 1.0 - wet) * smoothstep(0.3, 0.5, n0.b + 0.12);
    if (patch1 > 0.0) {
      vec2 p = vWorldXZ, s1 = sin(p * vec2(0.37, 0.29)), c1 = cos(p * vec2(0.37, 0.29)), a1 = p.yx * vec2(0.83, 0.71) + 1.7 * s1, w1 = sin(a1), k1 = cos(a1);
      // (metres across them, bent; which way that runs)
      float at1 = dot(p, vec2(0.8, 0.6)) + 0.6 * (w1.x + w1.y) + 0.3 * (n0.g - 0.5) + 0.16 * (n0.r - 0.5);
      vec2 g1 = vec2(0.8, 0.6) + 0.6 * vec2(k1.x * 0.629 * c1.x + k1.y * 0.71, k1.x * 0.83 + k1.y * 0.493 * c1.y);
      patch1 *= 1.0 - smoothstep(0.05, 0.12, abs(dot(g1, wdx)) + abs(dot(g1, wdy)));
      vec2 h1 = 1.0 - 2.0 * abs(fract(vec2(at1, at1 + 0.016 * dot(g1, normalize(GD_SUN.xz))) / 0.135) - 0.5);
      h1 *= sqrt(h1);
      patch1 *= 0.35 + 0.65 * shore1;
      gdSun *= 1.0 + 1.2 * patch1 * clamp(h1.x - h1.y, -0.4, 0.4);
      gc *= 1.0 + 0.2 * patch1 * (h1.x - 0.4);
    }
  }
  if (fluted != 0.0) {
    // (snow: soft and blue on the side away from the sun; rock: hard)
    folds.z = min(1.0, folds.z + clamp(-3.2 * fluted, 0.0, 0.7));
    gdSun *= clamp(1.0 + mix(6.0, 1.6, wSnow) * fluted, 0.35, 1.5);
  }
  gdSun *= 1.0 - 0.6 * folds.z * wSnow;
  gc *= mix(vec3(1.0), ${SNOW_SHADE}, folds.z * wSnow) * (1.0 + 0.24 * wSnow * (1.0 - smoothstep(0.2, 0.8, folds.w))); // (calm, it is almost white)
  gc *= mix(vec3(1.0), ${SNOW_DIRT}, min(dust, 1.0)) * mix(vec3(1.0), vec3(0.76, 0.71, 0.55), melt);
  // (snow in the shade is lit by the sky alone: blue)
  gc *= mix(vec3(1.0), ${SNOW_BLUE}, wSnow * (1.0 - smoothstep(0.25, 0.85, dot(normalize(nat + 0.6 * reliefN), GD_SUN))));
  // (the grass that ends at a yard, and that in it: low, matted, dark between its tufts. It was one flat
  // yellow there, cut out like a carpet)
  gc *= mix(vec3(1.0), vec3(0.8, 0.9, 0.8) * (0.55 + 0.9 * n0.a), max(brink * (1.0 - 0.6 * paved), weedy) * min(1.0, wGrass + wDry + 0.5 * wSprout) * (1.0 - wSnow));
  // (a yard is not one tone either)
  gc *= 1.0 + paved * ((n1.r - 0.5) * 0.36 + (n0.b - 0.5) * 0.22);
  if (yard > 0.0) {
    // (trodden: darker where the wheels pass and where water stands after the rain)
    gc *= 1.0 - yard * 0.3 * smoothstep(0.54, 0.4, n0.g * 0.5 + n1.g * 0.5);
  }
  // the large shapes of open land, from 40 m on (see VALLEY_GLSL)
  // (not seen from above: the grass has its own, blades.js)
  float open2 = min(1.0, wGrass + 0.8 * wDry + 0.5 * wSprout) * (1.0 - woods) * (1.0 - paved) * (1.0 - ldIn + mown) * (1.0 - wSnow) * smoothstep(2.0, 9.0, e) * (1.0 - smoothstep(1900.0, 2200.0, vWorldY)) * smoothstep(14.0, 36.0, vViewDist) * step(uCapture, 0.5);
  #ifdef ROADS
  open2 *= (1.0 - rdIsl) * (1.0 - rdTrack);
  #endif
  float path2 = (vWorldY + 1.5 * (n1.r - 0.5)) / 1.1, thin2 = fwidth(path2);
  vec3 land2 = vec3(1.0);
  if (open2 > 0.01) {
    vec4 v2 = valleyAt(vWorldXZ, wdx, wdy);
    float flat2 = smoothstep(0.78, 0.92, nat.y);
    reliefN.xz -= v2.xy * (open2 * (0.4 + 0.6 * flat2));
    flat2 *= VALLEY_USE * (1.0 - mown);
    land2 = mix(vec3(1.0), valleyTint(gc, v2, flat2), open2);
    gc *= land2;
    // (where it is steep, the paths of the cows: along the level)
    float much2 = open2 * (1.0 - smoothstep(0.88, 0.96, nat.y)) * smoothstep(0.35, 0.6, n1.b) * exp(-5.0 * thin2 * thin2);
    gc *= 1.0 + 0.3 * much2 * sin(6.2831853 * path2);
  }
  // (a meadow is not one even carpet: rich and tall by places, short and dry beside
  // it, five to fifteen metres wide. In the grass as well: it is told so from above)
  float lush = 0.0, mead = min(1.0, wGrass + 0.8 * wDry + 0.5 * wSprout) * (1.0 - woods) * (1.0 - paved) * (1.0 - ldIn) * (1.0 - 0.35 * mown) * (1.0 - wSnow) * (1.0 - 0.6 * smoothstep(90.0, 260.0, vViewDist));
  #ifdef ROADS
  mead *= (1.0 - rdIsl) * (1.0 - rdTrack);
  #endif
  if (mead > 0.01) {
    lush = mead * (2.0 * smoothstep(0.42, 0.58, 0.68 * n1.g + 0.32 * n0.r + 0.12 * (n0.b - 0.5)) - 1.0);
    // (a rich meadow is rich up to the asphalt: a pale hem lay between the two. The dry one fades out beside the road)
    lush *= mix(smoothstep(1.0, 4.0, e), smoothstep(-0.1, 1.1, e), lush > 0.0 ? turf1 : 0.0);
    gc *= valleyBoth(land2, mix(vec3(1.0), lush > 0.0 ? LUSH_RICH : LUSH_DRY, abs(lush))) / land2;
  }
  // the fields: their rows, their shade, and the plants when one sees no more between them
  gc = mix(gc * ldTone * ldShade, ldPlant, ldCover);
  if (mud > 0.0) {
    // (wet: dark, and the sky shines in its hollows at a low angle)
    float low1 = 1.0 - clamp(dot(normalize(cameraPosition - vec3(vWorldXZ.x, vWorldY, vWorldXZ.y)), nat), 0.0, 1.0);
    gc = gc * (1.0 - 0.45 * mud) + vec3(0.13, 0.15, 0.17) * (mud * low1 * low1 * low1 * (1.0 - smoothstep(0.25, 0.6, gBestH)));
  }
  gdBlades = clamp(wGrass + 0.85 * wDry + 0.45 * wSprout + 0.25 * wMoss - 0.25 * wLeaves, 0.0, 1.0);
  #ifdef GROUND_LITE
  gdBlades = mix(gdBlades, grassy * smoothstep(0.0, 0.3, gdBlades), 0.7);
  #endif
  // (bare soil is never bare: weeds, in patches)
  gdBlades = max(gdBlades, (0.05 + 0.4 * smoothstep(0.45, 0.75, n1.g + (n0.r - 0.5) * 0.5)) * (wSoil + 0.4 * wGravel + 0.25 * litter) * (1.0 - 0.7 * foot));
  gdBlades = max(gdBlades, 0.8 * tufts);
  // (pale sand between and under the tufts: hardly any shade)
  if (uCapture < 0.5) {
    gdBlades *= 1.0 - 0.8 * max(shore1, hole1);
    gc *= 1.0 + 0.6 * hole1 * (1.0 - smoothstep(0.1, 0.5, wSand));
  }
  gdBlades *= grow * (1.0 - paved * (1.0 - 0.95 * max(weedy, 0.35 * max(dusty0, hem)))) * (1.0 - wet);
  // (single tufts stand over the border of a yard: no clean line)
  gdBlades = max(gdBlades, 0.8 * hem * grow * smoothstep(0.44, 0.56, 0.5 * (n0.a + n0.b)) * (1.0 - wet) * max(0.0, 1.0 - 4.0 * foot)); // (none before a door)
  gdBlades *= 1.0 - woods * (0.7 - 0.4 * smoothstep(0.4, 0.62, n0.b));
  // (on the needles: short tufts, in patches, where some light comes down)
  float weed1 = smoothstep(0.42, 0.56, n1.g * 0.6 + n0.r * 0.4) * wNeedles * grow * (1.0 - paved) * (1.0 - wet);
  gdBlades = max(gdBlades, 0.8 * weed1);
  // (mown near the asphalt and in the villages, left alone at the foot of the
  // trees and of the bushes)
  gdTall = mix(0.45, 1.0, green) * (0.35 + 0.75 * smoothstep(0.32, 0.72, n1.g * 0.6 + n2.r * 0.4)) * mix(0.45, 1.0, smoothstep(0.7, 3.8, e + n0.g - 0.5)) * (1.0 - 0.45 * litter);
  // (in tufts, never like a brush)
  gdTall *= 0.7 + 0.75 * smoothstep(0.42, 0.72, n0.b * 0.6 + n0.r * 0.4);
  // (short grass: what the cows or the mower have left stands in clumps)
  float clump = smoothstep(0.54, 0.64, n0.g * 0.45 + n0.b * 0.25 + n1.b * 0.3) * (1.0 - woods) * (1.0 - paved);
  // (where the mower does not reach: against the asphalt, here and there)
  gdTall = max(gdTall, 0.62 * rural * smoothstep(-0.1, 0.12, e) * (1.0 - smoothstep(0.35, 0.8, e)) * smoothstep(0.42, 0.6, n1.b + (n0.g - 0.5) * 0.5));
  gdTall = mix(gdTall, 0.12 + 0.1 * n0.r, mown) * (1.0 - 0.55 * ldWorn);
  gdTall = mix(gdTall, 0.12 + 0.18 * n0.b + 0.45 * weed1, 0.9 * woods);
  gdTall = max(gdTall, mix(0.6, 0.42, mown) * clump);
  gdTall *= 1.0 + 0.55 * lush;
  gdLitter = (wLeaves + 0.2 * wNeedles) * (1.0 - paved) * (1.0 - wet);
  #ifdef ROADS
  gdTall *= 1.0 - 0.6 * beside;
  if (uTownRoads > 0.5) gdTall *= 0.55;
  #endif
  // (beside the road the mower passes once, a metre at most: behind that the grass stands high, in ear, as far as the
  // meadow, wider here, narrower there, with gaps. Along a mown field and between the houses a narrower strip of it;
  // none before a house. This height is known to blades.js, gmCalm)
  float kept = mown;
  #ifdef ROADS
  kept = max(kept, uTownRoads * 0.4);
  #endif
  float uncut = (1.0 - paved) * (1.0 - woods) * (1.0 - wSnow) * (1.0 - home) * (1.0 - smoothstep(0.02, 0.1, fell)) * smoothstep(0.45, 1.3, e + 0.9 * (n0.g - 0.5) + 1.6 * (n1.g - 0.5)) * (1.0 - smoothstep(mix(4.0, 2.6, kept), mix(9.0, 5.5, kept), e + mix(7.0, 3.5, kept) * (n1.b - 0.5)));
  #ifdef ROADS
  uncut *= (1.0 - rdIsl) * (1.0 - rdTrack) * (1.0 - beside);
  #endif
  // (where it is in flower only half of it stands: all of it would be one sheet of petals)
  if (uncut > 0.0) uncut *= 1.0 - 0.85 * gdBloom(vWorldXZ, 0.6 * (n1.g - 0.5)).x * smoothstep(0.42, 0.52, 0.6 * n0.r + 0.4 * n1.g);
  gdTall = max(gdTall, 0.78 * uncut * smoothstep(0.34, 0.5, 0.6 * n1.r + 0.4 * n0.b));
  // (and between the asphalt and that grass: thin and short, it left a smooth pale hem, most of all with fewer tufts.
  // It closes, and rises towards the high one; only where the land is green: gravel and dry earth stay what they are)
  float join = rural * (1.0 - paved) * (1.0 - woods) * (1.0 - wSnow) * (1.0 - home) * (1.0 - mown) * (1.0 - ldIn) * (1.0 - wet) * (1.0 - smoothstep(0.02, 0.1, fell)) * smoothstep(-0.12, 0.2, e + 0.4 * (n0.g - 0.5)) * (1.0 - smoothstep(1.8, 3.6, e)) * turf1 * (1.0 - smoothstep(0.45, 0.9, wGravel));
  #ifdef ROADS
  join *= (1.0 - rdIsl) * (1.0 - rdTrack) * (1.0 - beside);
  #endif
  gdBlades = max(gdBlades, join * (0.74 + 0.26 * n0.b));
  gdTall = max(gdTall, join * mix(0.42, 0.62, smoothstep(0.35, 0.65, 0.6 * n1.b + 0.4 * n0.r)));
  gdTall = max(gdTall, 0.85 * smoothstep(0.03, 0.3, foot) * (1.0 - smoothstep(0.6, 1.0, foot)));
  gdTall = max(gdTall, 0.72 * smoothstep(0.05, 0.22, rim) * (1.0 - smoothstep(0.45, 0.8, rim)));
  gdTall = mix(gdTall, 0.3, smoothstep(0.0, 0.3, fell));
  // (tufts between the stones, fewer and fewer)
  gdBlades = max(gdBlades, 0.7 * smoothstep(0.02, 0.12, fell)) * (1.0 - smoothstep(0.02, 0.2, fell) * (1.0 - 0.9 * smoothstep(0.0, 0.1, n1.g * 0.55 + n0.b * 0.45 - 0.405 - 0.15 * fell)));
  // (a meadow in flower, beyond the plants themselves, see blades.js: from there
  // a flower is no longer a dot, only a tint)
  if (uCapture < 0.5 && wGrass > 0.35 && vViewDist > 20.0 && vWorldY < 1900.0) {
    vec2 bm = gdBloom(vWorldXZ, 0.6 * (n1.g - 0.5));
    gc = mix(gc, gdPetal(bm.y) * 0.62, bm.x * (1.0 - mown) * smoothstep(0.22, 0.38, gdTall) * min(gdBlades * 1.3, 1.0) * smoothstep(20.0, 55.0, vViewDist) * (0.03 + 0.1 * smoothstep(0.35, 0.75, n0.b)));
  }
  // (a meadow from afar: what stands high is dark, what is short is pale)
  // (short grass is a little yellower; not where the land has made it pale already)
  gc *= mix(vec3(1.0), mix(mix(vec3(1.1, 1.06, 0.93), vec3(1.0), smoothstep(1.0, 1.3, land2.g)), vec3(0.7, 0.82, 0.63), smoothstep(0.2, 0.85, gdTall)), smoothstep(0.3, 0.75, gdBlades) * (1.0 - wSnow) * (1.0 - ldIn) * (1.0 - woods));
  // (under the trees: black earth in the hollows, last year's leaves in drifts)
  gc *= mix(vec3(1.0), mix(vec3(0.5, 0.53, 0.55), vec3(1.22, 1.15, 1.02), smoothstep(0.38, 0.62, n0.r * 0.4 + n0.b * 0.25 + n1.b * 0.35)), woods * (1.0 - wSnow) * (1.0 - paved) * smoothstep(0.1, 0.5, litter));
  // (what lies on a slope under the trees has lost its colour in a winter: brown, not orange)
  gc = mix(gc, dot(gc, GD_LUMA) * vec3(1.13, 0.98, 0.82), 0.5 * min(1.0, wNeedles + wLeaves + wSoil + wDry) * woods * smoothstep(0.03, 0.15, 1.0 - nat.y) * (1.0 - wSnow) * (1.0 - paved));
  // (a yard: dust and earth in patches)
  gc *= mix(vec3(1.0), mix(vec3(0.92), vec3(0.7, 0.665, 0.58), dusty0), paved * (1.0 - weedy) * (1.0 - strip) * smoothstep(0.0, 0.3, wFine + dusty0));
  gc *= mix(vec3(1.0), vec3(2.25, 2.12, 1.84) * (0.8 + 0.4 * n0.b), slab);
  // (where rock stands on its scree)
  gc *= 1.0 - 0.38 * shade * smoothstep(0.0, 0.12, fell);
  #ifdef GROUND_LITE
  gdShade = shade;
  gc *= (1.0 - 0.56 * shade * uCapture) * (1.0 - (0.36 - 0.24 * strip) * foot) * (1.0 - 0.34 * shade * home * (1.0 - uCapture)) * (1.0 - 0.62 * uClose * home * smoothstep(0.35, 0.92, shade));
  #elif defined(GROUND_NEAR)
  gc *= (1.0 - (0.22 + 0.18 * home) * shade) * (1.0 - (0.2 - 0.12 * strip) * foot);
  #else
  gc *= (1.0 - 0.5 * shade) * (1.0 - (0.25 - 0.1 * strip) * foot);
  #endif
  gc *= (1.0 - 0.45 * wet) * (1.0 - 0.32 * damp) * mix(vec3(1.0), vec3(0.45, 0.4, 0.33), 0.75 * bits) * (1.0 - 0.17 * wSand * (1.0 - damp) * (1.0 - wet) * smoothstep(0.54, 0.62, n1.r * 0.65 + n0.g * 0.35));
  // (the plants take the colour of the ground: on stones and in a yard, their own)
  if (uCapture > 0.5) gc = mix(gc, vergeC, 0.75 * max(paved, min(wGravel, 1.0)));
  diffuseColor.rgb = gc;
}
`;

// Last of all: seen from above, that is all there is to say (blades.js reads
// it: colour, how much grows and how tall in one number); seen from the
// road, the ground lies in the shade of its grass.
export const GROUND_OUT = `
if (uCapture > 0.5) {
  if (ldCode > 0.0) {
    // (a field: the colour of its plants, and which they are)
    gl_FragColor = vec4(ldPlant, ldCode);
    return;
  }
  // (below zero: mostly dead leaves, and a little grass)
  float gb = clamp(gdBlades, 0.0, 1.0), gl = clamp(gdLitter, 0.0, 1.0);
  gl_FragColor = vec4(diffuseColor.rgb, gl > gb ? -floor(gl * 31.0 + 0.5) - 0.98 * gb : floor(gb * 31.0 + 0.5) + clamp(gdTall, 0.0, 1.0) * 0.98);
  return;
}
// (the ground between the tufts lies in their shade)
#ifdef GROUND_LITE
diffuseColor.rgb *= 1.0 - uBlades * 0.32 * smoothstep(0.0, 0.7, gdBlades) * (0.45 + 0.55 * smoothstep(0.1, 0.5, gdTall)) * (1.0 - smoothstep(40.0, 150.0, vViewDist));
#else
diffuseColor.rgb *= 1.0 - uBlades * 0.28 * gdBlades * smoothstep(0.1, 0.6, gdTall) * (1.0 - smoothstep(10.0, 36.0, vViewDist));
#endif
`;
