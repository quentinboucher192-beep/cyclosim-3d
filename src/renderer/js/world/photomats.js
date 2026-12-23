// Photographed materials (CC0, Poly Haven): colour and normal maps in
// assets/materials, loaded once and shared. Each with its size in metres
// and its mean colour (linear), to use it as a detail on a tinted surface.
import * as THREE from 'three';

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
// looks at each material (two hide its repetition), relief on the walls.
const LEVELS = {
  low: { aniso: 2, two: false, relief: false, pack: 1024, ground: 512 },
  medium: { aniso: 4, two: true, relief: true, pack: 1024, ground: 1024 },
  high: { aniso: 8, two: true, relief: true, pack: 2048, ground: 1024 },
};
let level = LEVELS.medium;
export const photoLevel = () => level;
// (called before the world builds its materials)
export function setPhotoLevel(name) {
  level = LEVELS[name] || LEVELS.medium;
  for (const t of cache.values()) t.anisotropy = level.aniso;
  for (const t of packs.values()) t.anisotropy = level.aniso;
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
  const il = new THREE.ImageLoader();
  t.userData.ready = Promise.all(names.map((n) => il.loadAsync(`assets/materials/${n}_col.jpg`))).then((imgs) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    const lin = new Float32Array(256);
    for (let i = 0; i < 256; i++) lin[i] = i <= 10 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4);
    const N = size * size, out = new Uint8Array(N * 4).fill(one), lum = new Float32Array(N);
    imgs.forEach((im, k) => {
      g.drawImage(im, 0, 0, size, size);
      const d = g.getImageData(0, 0, size, size).data;
      let sum = 0;
      for (let i = 0, j = 0; i < N; i++, j += 4) sum += lum[i] = 0.3 * lin[d[j]] + 0.59 * lin[d[j + 1]] + 0.11 * lin[d[j + 2]];
      const f = 255 / PACK_GAIN / (sum / N);
      for (let i = 0; i < N; i++) out[i * 4 + k] = Math.min(255, lum[i] * f + 0.5);
    });
    t.dispose(); // (another size: the texture is created again)
    t.image = { data: out, width: size, height: size };
    t.needsUpdate = true;
    return out;
  }).catch((e) => console.warn('detail pack', names.join(', '), e && e.message));
  return t;
}

// Asphalt and gravel photographed, as a detail on the painted road texture
// (its paint, patches and verge stay): shared by the route and the roads
// that branch off, so that both wear the same surface. p in metres (along
// the road: a multiple of 48 m repeats seamlessly), gx / gy its gradients.
export const roadPhotoHead = () => `
uniform sampler2D uPhPack; // x: asphalt, y: gravel
// roadLook reads the photographs with the screen's own gradients (outside
// any branch), roadLookG with given ones (inside a branch)
${level.two ? `// (the second look, turned a quarter and smaller, hides the repetition)
vec2 roadLook(vec2 p) { return (texture2D(uPhPack, p / 2.4).xy + texture2D(uPhPack, vec2(p.y, -p.x) / 1.92 + 0.37).xy) * 0.5; }
vec2 roadLookG(vec2 p, vec2 gx, vec2 gy) {
  return (textureGrad(uPhPack, p / 2.4, gx / 2.4, gy / 2.4).xy + textureGrad(uPhPack, vec2(p.y, -p.x) / 1.92 + 0.37, vec2(gx.y, -gx.x) / 1.92, vec2(gy.y, -gy.x) / 1.92).xy) * 0.5;
}` : `vec2 roadLook(vec2 p) { return texture2D(uPhPack, p / 2.4).xy; }
vec2 roadLookG(vec2 p, vec2 gx, vec2 gy) { return textureGrad(uPhPack, p / 2.4, gx / 2.4, gy / 2.4).xy; }`}
// look: read by one of the above; xa: metres from the middle of the road;
// hw: its half width; rural: a gravel verge
float roadPhoto(vec2 look, float xa, float hw, float rural, float asphaltAll) {
  // (the average of two looks is flatter than the photo: restore it)
  vec2 d = max(1.0 + (look * ${PACK_GAIN.toFixed(1)} - 1.0) * ${level.two ? '1.35' : '1.0'}, vec2(0.2));
  float onAs = max(1.0 - smoothstep(hw - 0.05, hw + 0.12, xa), asphaltAll);
  return mix(mix(1.0, d.y, 0.6 * rural), mix(1.0, d.x, 0.75), onAs);
}
`;
export function roadPhotoUniforms() {
  return { uPhPack: { value: detailPack(['asphalt_02', 'gravel_floor_02']) } };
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
  Promise.all(two.map(async ([names, ch], k) => {
    const d = await detailPack(names).userData.ready;
    if (!d) return;
    const L = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const o = (j * 2 * size + i * 2) * 4 + ch;
      L[j * n + i] = ((d[o] + d[o + 4] + d[o + size * 4] + d[o + size * 4 + 4]) * PACK_GAIN) / 1020;
    }
    for (let j = 0; j < n; j++) {
      const a = ((j + n - 1) % n) * n, b = j * n, c = ((j + 1) % n) * n;
      for (let i = 0; i < n; i++) {
        const l = (i + n - 1) % n, r = (i + 1) % n;
        const du = L[a + r] + 2 * L[b + r] + L[c + r] - L[a + l] - 2 * L[b + l] - L[c + l], dv = L[c + l] + 2 * L[c + i] + L[c + r] - L[a + l] - 2 * L[a + i] - L[a + r];
        // (a quarter of the light over one point: as steep as it can say)
        out[(b + i) * 4 + k * 2] = Math.max(0, Math.min(255, 128 + du * 64));
        out[(b + i) * 4 + k * 2 + 1] = Math.max(0, Math.min(255, 128 + dv * 64));
      }
    }
  })).then(() => {
    t.dispose();
    t.image = { data: out, width: n, height: n };
    t.needsUpdate = true;
  });
  return t;
}
