// Photographed materials (CC0, Poly Haven): colour and normal maps in
// assets/materials, loaded once and shared. Each with its size in metres
// and its mean colour (linear), to use it as a detail on a tinted surface.
import * as THREE from 'three';
import { photos, expect } from './decoded.js';
import { spread } from './slices.js';

export const MATS = {
  painted_plaster_wall: { m: 2.0, mean: [0.4167, 0.3722, 0.3591] },
  grey_plaster_02: { m: 1.0, mean: [0.2823, 0.2305, 0.1589] },
  plaster_stone_wall_01: { m: 2.3, mean: [0.334, 0.2547, 0.1717] },
  old_stone_wall: { m: 2.0, mean: [0.2541, 0.193, 0.1307] },
  clay_roof_tiles_02: { m: 2.5, mean: [0.3152, 0.0848, 0.0234] },
  ceramic_roof_01: { m: 3.5, mean: [0.3011, 0.196, 0.0947] },
  grey_roof_tiles: { m: 3.0, mean: [0.1265, 0.1131, 0.0771] },
  asphalt_02: { m: 3.0, mean: [0.1154, 0.1131, 0.101] },
  gravel_floor_02: { m: 2.0, mean: [0.432, 0.4109, 0.3548] },
  leafy_grass: { m: 2.0, mean: [0.3237, 0.2375, 0.1033] },
  forest_leaves_02: { m: 3.0, mean: [0.2949, 0.1757, 0.0508] },
  farm_soil: { m: 2.0, mean: [0.0969, 0.0477, 0.0173] },
  mossy_rock: { m: 3.0, mean: [0.1642, 0.1568, 0.0998] },
};

const cache = new Map();
const loader = new THREE.TextureLoader();

// What a graphics card can afford: how sharp at grazing angles, one or two
// looks at each material (two hide its repetition), relief on the walls; lite:
// the ground with few readings (ground.js).
const LEVELS = {
  low: { aniso: 2, two: false, relief: false, pack: 1024, ground: 512, lite: true },
  medium: { aniso: 4, two: true, relief: true, pack: 1024, ground: 1024, lite: true },
  high: { aniso: 8, two: true, relief: true, pack: 2048, ground: 1024 },
};
let level = LEVELS.medium;
export const photoLevel = () => level;
// (called before the world builds its materials)
export function setPhotoLevel(name) {
  level = LEVELS[name] || LEVELS.medium;
  for (const t of cache.values()) t.anisotropy = level.aniso;
  for (const t of packs.values()) t.anisotropy = t.userData.aniso ? roadAniso() : level.aniso;
}

// kind: 'col' (sRGB) or 'nrm' (normal map, OpenGL convention)
export function photoTex(name, kind = 'col') {
  const key = name + '_' + kind;
  if (cache.has(key)) return cache.get(key);
  const t = loader.load(`assets/materials/${key}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = level.aniso;
  if (kind === 'col') t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

// Twelve photographed rooms (facades.js): seen through the windows.
export function roomsTex() {
  if (cache.has('rooms')) return cache.get('rooms');
  const t = loader.load('assets/materials/rooms/rooms.webp');
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  cache.set('rooms', t);
  return t;
}

export const meanColor = (name) => new THREE.Vector3(...MATS[name].mean);

// Detail packs: up to four photographs in the four channels of ONE texture,
// each as a factor on the colour of the surface it covers (its luminance
// over its mean). One look reads them all: reading one photograph after the
// other made the ground more than ten times slower to draw.
const PACK_GAIN = 3;
const packs = new Map();
function detailPack(names) {
  if (names === ROADS) return roadPack(); // (its gravel is there too)
  const size = level.pack, key = names.join('+') + size;
  if (packs.has(key)) return packs.get(key);
  const one = Math.round(255 / PACK_GAIN); // (no detail until the photos are there)
  const t = new THREE.DataTexture(new Uint8Array([one, one, one, one]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = level.aniso;
  t.needsUpdate = true;
  packs.set(key, t);
  const files = names.map((n) => `assets/materials/${n}_col.jpg`);
  t.userData.ready = photos(files, (imgs) => spread((function* () {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    const lin = new Float32Array(256);
    for (let i = 0; i < 256; i++) lin[i] = i <= 10 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4);
    const N = size * size, out = new Uint8Array(N * 4).fill(one), lum = new Float32Array(N), PART = 1 << 17;
    for (const [k, im] of imgs.entries()) {
      yield;
      g.drawImage(im, 0, 0, size, size);
      yield;
      const d = g.getImageData(0, 0, size, size).data;
      let sum = 0;
      for (let i = 0, j = 0; i < N; ) {
        yield;
        for (const e = i + PART; i < e; i++, j += 4) sum += lum[i] = 0.3 * lin[d[j]] + 0.59 * lin[d[j + 1]] + 0.11 * lin[d[j + 2]];
      }
      const f = 255 / PACK_GAIN / (sum / N);
      for (let i = 0; i < N; ) {
        yield;
        for (const e = i + PART; i < e; i++) out[i * 4 + k] = Math.min(255, lum[i] * f + 0.5);
      }
    }
    t.dispose(); // (another size: the texture is created again)
    t.image = { data: out, width: size, height: size };
    t.needsUpdate = true;
    return out;
  })())).catch((e) => console.warn('detail pack', names.join(', '), e && e.message));
  return t;
}

// The pictures of the roads (assets/materials/road, made from the photographs
// of asphalt and gravel: scripts/make-road-textures.py): grey sheets of up to
// four pictures one under the other, each one becomes a channel.
// from: for each channel [file, which of its pictures, how many it has]
function sheets(key, w, h, from, blank, aniso) {
  if (packs.has(key)) return packs.get(key);
  const t = new THREE.DataTexture(new Uint8Array(blank), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.userData.aniso = aniso;
  t.needsUpdate = true;
  packs.set(key, t);
  const files = [...new Set(from.map((f) => f[0]))];
  t.userData.ready = photos(files.map((n) => `assets/materials/road/${n}.jpg`), (imgs) => spread((function* () {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), out = new Uint8Array(w * h * 4);
    g.imageSmoothingQuality = 'high';
    for (const [k, [n, i, of]] of from.entries()) {
      const im = imgs[files.indexOf(n)], part = im.height / of;
      yield;
      g.drawImage(im, 0, i * part, im.width, part, 0, 0, w, h);
      yield;
      const d = g.getImageData(0, 0, w, h).data;
      for (let o = 0; o < d.length; ) {
        yield;
        for (const e = Math.min(d.length, o + (1 << 20)); o < e; o += 4) out[o + k] = d[o];
      }
    }
    t.dispose(); // (another size: the texture is created again)
    t.image = { data: out, width: w, height: h };
    t.needsUpdate = true;
    return out;
  })())).catch((e) => console.warn('road pictures', e && e.message));
  return t;
}

// A road is seen at a grazing angle: sharper looks than elsewhere are worth
// their price there, and nowhere else.
const roadAniso = () => Math.min(16, level.aniso * 2);
// On the ground, in all directions: asphalt (3.125 m), gravel, cracks, soft
// patches (12.5 m).
const roadPack = () => sheets('road pack ' + level.pack, level.pack, level.pack, [['grain', 0, 1], ['ground', 0, 3], ['ground', 1, 3], ['ground', 2, 3]], [85, 85, 0, 128], roadAniso());
// Along a road, 6.5 m across and 52 m long: cracks, tone, paint that is left.
const roadWear = () => sheets('road wear', 1024, 2048, [['wear', 0, 3], ['wear', 1, 3], ['wear', 2, 3]], [0, 128, 180, 0], roadAniso());
export function roadPhotoUniforms() {
  return { uPhPack: { value: roadPack() }, uWear: { value: roadWear() } };
}

// The ground near the road, photographed: grass, forest floor, soil, rock,
// as a detail on the colour of the aerial photo (which keeps the hue).
export const groundPhotoHead = () => `
uniform sampler2D uGpPack; // grass, leaves, soil, rock
uniform sampler2D uGpSlope; // the relief of the soil, of the leaves
uniform sampler2D uPhSlope; // the relief of the rock, of the gravel
// (outside any branch: the screen's own gradients; 2.5 and 3.125 m: both
// divide a tile of the ground, 250 m)
vec4 gpLook(vec2 p) {
${level.two ? `  vec4 d = (texture2D(uGpPack, p / 2.5) + texture2D(uGpPack, vec2(p.y, -p.x) / 3.125 + 0.29)) * 0.5;
  return max(1.0 + (d * ${PACK_GAIN.toFixed(1)} - 1.0) * 1.4, vec4(0.15));` : `  return max(texture2D(uGpPack, p / 2.5) * ${PACK_GAIN.toFixed(1)}, vec4(0.15));`}
}
`;
const GROUND = ['leafy_grass', 'forest_leaves_02', 'farm_soil', 'mossy_rock'], ROADS = ['asphalt_02', 'gravel_floor_02'];
export function groundPhotoUniforms() {
  return { uGpPack: { value: detailPack(GROUND) }, uGpSlope: { value: slopes([GROUND, 2], [GROUND, 1]) }, uPhSlope: { value: slopes([GROUND, 3], [ROADS, 1]) } };
}

// The relief of the photographs: the light of a channel read as heights, its
// slopes along u and v (rg: the first one, ba: the second; 0.5: flat). A
// normal map, that is: it lights the ground as its bumps would.
function slopes(...two) {
  const size = level.pack, n = size >> 1, key = 'slopes ' + JSON.stringify(two) + size;
  if (packs.has(key)) return packs.get(key);
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = level.aniso;
  t.needsUpdate = true;
  packs.set(key, t);
  const out = new Uint8Array(n * n * 4).fill(128);
  expect(Promise.all(two.map(async ([names, ch], k) => {
    const d = await detailPack(names).userData.ready;
    if (!d) return;
    await spread((function* () {
    const L = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      if (j % 64 === 0) yield;
      for (let i = 0; i < n; i++) {
        const o = (j * 2 * size + i * 2) * 4 + ch;
        L[j * n + i] = ((d[o] + d[o + 4] + d[o + size * 4] + d[o + size * 4 + 4]) * PACK_GAIN) / 1020;
      }
    }
    for (let j = 0; j < n; j++) {
      if (j % 32 === 0) yield;
      const a = ((j + n - 1) % n) * n, b = j * n, c = ((j + 1) % n) * n;
      for (let i = 0; i < n; i++) {
        const l = (i + n - 1) % n, r = (i + 1) % n;
        const du = L[a + r] + 2 * L[b + r] + L[c + r] - L[a + l] - 2 * L[b + l] - L[c + l], dv = L[c + l] + 2 * L[c + i] + L[c + r] - L[a + l] - 2 * L[a + i] - L[a + r];
        // (a quarter of the light over one point: as steep as it can say)
        out[(b + i) * 4 + k * 2] = Math.max(0, Math.min(255, 128 + du * 64));
        out[(b + i) * 4 + k * 2 + 1] = Math.max(0, Math.min(255, 128 + dv * 64));
      }
    }
    })());
  })).then(() => {
    t.dispose();
    t.image = { data: out, width: n, height: n };
    t.needsUpdate = true;
  }));
  return t;
}
