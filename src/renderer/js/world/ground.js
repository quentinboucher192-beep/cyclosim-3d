// The ground: real matter, photographed (grass, dead leaves, needles, soil,
// gravel, scree, rock, pebbles, asphalt), each with its colour, its relief and
// its height, mixed as they are outdoors. The aerial photo only says what lies
// there and gives the large variations of colour; the layers give what the eye
// sees from the saddle. Where two of them meet the higher one shows: stones
// stand out of the soil, grass comes through the gravel. No straight cut.
//
// A tile near the road also has a "cover" map: how far the asphalt is, and
// what lies under the trees and the bushes (litter, bare soil at their foot,
// shade).
import * as THREE from 'three';
import { TileNoise, mulberry32 } from './noise.js';
import { photoLevel, setPhotoLevel } from './photomats.js';
import { SUN_DIR } from './light.js';
import { onceSent } from './sent.js';

// size: metres (it divides a tile of 250 m, and 50 m: the second look, turned
// by the angle of the 3-4-5 triangle, repeats at the edges of the tiles too).
// mean: of the picture (linear). gain: its brightness outdoors. ref: the light
// of such a ground in the aerial photos. like: how much it follows the light
// and the hue of the photo. bump: strength of its relief.
const LAYERS = {
  GRASS: { file: 'forrest_ground_01', size: 2, mean: [0.3041, 0.2566, 0.1296], gain: 0.4, ref: 0.13, like: [0.7, 0.95], bump: 1 },
  DRY: { file: 'leafy_grass', size: 2, mean: [0.3248, 0.2395, 0.1087], gain: 0.72, ref: 0.22, like: [0.7, 0.75], bump: 1 },
  SPROUT: { file: 'brown_mud_leaves_01', size: 1.25, mean: [0.1445, 0.1049, 0.0396], gain: 0.95, ref: 0.16, like: [0.5, 0.25], bump: 1.1 },
  LEAVES: { file: 'forest_leaves_03', size: 2.5, mean: [0.0792, 0.0523, 0.021], gain: 1.15, ref: 0.05, like: [0.15, 0.1], bump: 1.1 },
  NEEDLES: { file: 'forest_leaves_04', size: 1.5625, mean: [0.2608, 0.1421, 0.0648], gain: 0.5, ref: 0.05, like: [0.15, 0.1], bump: 0.9 },
  SOIL: { file: 'dry_mud_field_001', size: 3.125, mean: [0.1408, 0.1068, 0.0662], gain: 1.15, ref: 0.21, like: [0.6, 0.7], bump: 1.1 },
  GRAVEL: { file: 'rocky_trail', size: 2, mean: [0.307, 0.2316, 0.158], gain: 0.72, ref: 0.24, like: [0.4, 0.5], bump: 1 },
  SCREE: { file: 'rocks_ground_09', size: 3.125, mean: [0.2425, 0.2088, 0.1774], gain: 0.95, ref: 0.26, like: [0.6, 0.6], bump: 1.8 },
  ROCK: { file: 'rock_face_03', size: 2.5, mean: [0.2346, 0.1469, 0.0845], gain: 1, ref: 0.22, like: [0.5, 0.85], bump: 1.8 },
  CLIFF: { file: 'aerial_rocks_02', size: 50, mean: [0.1764, 0.1249, 0.054], gain: 1.05, ref: 0.22, like: [0.6, 0.7], bump: 1.3 },
  PEBBLES: { file: 'river_small_rocks', size: 3.125, mean: [0.2011, 0.1593, 0.1132], gain: 0.95, ref: 0.25, like: [0.3, 0.3], bump: 1.2 },
  ASPHALT: { file: 'asphalt_02', size: 3.125, mean: [0.1129, 0.1106, 0.099], gain: 0.9, ref: 0.15, like: [0.35, 0.2], bump: 0.7 },
};
const NAMES = Object.keys(LAYERS);
export const layerOf = (n) => NAMES.indexOf(n);
const layer = layerOf;

// ----------------------------------------------------------- the pictures ---
// Two arrays of textures (colour + height, relief), and one of soft noises:
// one reading each for every layer. Decoded before each ride, and given back
// once the graphics card has them.
const sets = new Map();
let noise = null;

// While the ground is drawn from above for the grass (blades.js): its colour
// and what grows there, without the light. And whether there is such grass.
export const CAPTURE = { value: 0 }, BLADES = { value: 0 };

function noiseTexture() {
  if (noise) return noise;
  const N = 256, d = new Uint8Array(N * N * 4), rnd = mulberry32(77);
  const f = [new TileNoise(31, 8, 5), new TileNoise(32, 8, 4), new TileNoise(33, 8, 4)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 4;
    for (let k = 0; k < 3; k++) d[o + k] = Math.max(0, Math.min(255, 127.5 + 127.5 * f[k].fbm(i / N, j / N)));
    d[o + 3] = rnd() * 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (noise = t);
}

const srgb8 = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

function pictures() {
  const S = photoLevel().ground;
  if (sets.has(S)) return sets.get(S);
  const n = NAMES.length, one = (depth, px) => {
    const t = new THREE.DataArrayTexture(px, 1, 1, depth);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    return t;
  };
  // (until they are decoded: plain means)
  const c1 = new Uint8Array(n * 4), n1 = new Uint8Array(n * 2).fill(128);
  NAMES.forEach((k, i) => c1.set([...LAYERS[k].mean.map(srgb8), 128], i * 4));
  const col = one(n, c1), nrm = one(n, n1);
  col.format = THREE.RGBAFormat;
  col.colorSpace = THREE.SRGBColorSpace;
  nrm.format = THREE.RGFormat;
  col.needsUpdate = nrm.needsUpdate = true;
  const set = { col, nrm, ready: null };
  sets.set(S, set);
  set.ready = (async () => {
    const C = new Uint8Array(S * S * 4 * n), N = new Uint8Array(S * S * 2 * n), il = new THREE.ImageLoader();
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true });
    const px = (im) => {
      g.drawImage(im, 0, 0, S, S);
      return g.getImageData(0, 0, S, S).data;
    };
    await Promise.all(NAMES.map(async (k, l) => {
      const f = 'assets/materials/ground/' + LAYERS[k].file, [a, b] = await Promise.all([il.loadAsync(f + '_c.jpg'), il.loadAsync(f + '_n.jpg')]);
      const o4 = l * S * S * 4, o2 = l * S * S * 2;
      C.set(px(a), o4);
      const q = px(b);
      for (let i = 0; i < S * S; i++) {
        C[o4 + i * 4 + 3] = q[i * 4 + 2]; // (height)
        N[o2 + i * 2] = q[i * 4];
        N[o2 + i * 2 + 1] = q[i * 4 + 1];
      }
    }));
    for (const [t, data] of [[col, C], [nrm, N]]) {
      t.dispose(); // (another size: it is created again)
      t.image = { data, width: S, height: S, depth: n };
      t.anisotropy = photoLevel().aniso;
      t.needsUpdate = true;
      onceSent(t, () => (set.sent = true));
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
}

// Before the world is built: the pictures of the ground, decoded.
export function preloadGround(quality) {
  setPhotoLevel(quality);
  return pictures().ready;
}

export function groundUniforms(cover = null) {
  const p = pictures();
  for (const t of [p.col, p.nrm]) t.anisotropy = photoLevel().aniso;
  return { uGC: { value: p.col }, uGN: { value: p.nrm }, uNz: { value: noiseTexture() }, uCover: { value: cover || noCover() }, uCapture: CAPTURE, uBlades: BLADES };
}

// -------------------------------------------------------------- the cover ---
// RGBA over a tile: R litter, G bare soil at the foot of a plant, B distance
// to the edge of the route's asphalt (-2 to 14 m), A shade under a low crown.
const E0 = -2, E1 = 14;
let blank = null;
const noCover = () => {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([0, 0, 255, 0]), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
};

export class Cover {
  constructor(x0, z0, S, C) {
    Object.assign(this, { x0, z0, S, C });
    this.d = new Uint8Array(C * C * 4);
    for (let i = 2; i < this.d.length; i += 4) this.d[i] = 255;
    this.tex = new THREE.DataTexture(this.d, C, C);
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = true;
    this.tex.needsUpdate = true;
  }

  // (texel centres: the first and the last lie half a texel inside the tile)
  _box(x, z, r) {
    const k = this.C / this.S, a = (x - this.x0) * k - 0.5, b = (z - this.z0) * k - 0.5, q = r * k, C1 = this.C - 1;
    const u0 = Math.max(0, Math.ceil(a - q)), u1 = Math.min(C1, Math.floor(a + q)), v0 = Math.max(0, Math.ceil(b - q)), v1 = Math.min(C1, Math.floor(b + q));
    return { a, b, u0, u1, v0, v1, k };
  }

  route(route, half) {
    const { x0, z0, S, C, d } = this, m = half + E1, k = S / C;
    const { x: X, z: Z } = route;
    for (let i = 0; i + 1 < route.n; i++) {
      const ax = X[i], az = Z[i], bx = X[i + 1], bz = Z[i + 1];
      if (Math.max(ax, bx) < x0 - m || Math.min(ax, bx) > x0 + S + m || Math.max(az, bz) < z0 - m || Math.min(az, bz) > z0 + S + m) continue;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1e-9;
      const u0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - x0) / k)), u1 = Math.min(C - 1, Math.ceil((Math.max(ax, bx) + m - x0) / k));
      const v0 = Math.max(0, Math.floor((Math.min(az, bz) - m - z0) / k)), v1 = Math.min(C - 1, Math.ceil((Math.max(az, bz) + m - z0) / k));
      for (let v = v0; v <= v1; v++) {
        const z = z0 + (v + 0.5) * k;
        for (let u = u0; u <= u1; u++) {
          const x = x0 + (u + 0.5) * k;
          let t = ((x - ax) * vx + (z - az) * vz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const e = Math.hypot(ax + vx * t - x, az + vz * t - z) - half;
          const q = Math.max(0, Math.min(255, Math.round(((e - E0) / (E1 - E0)) * 255))), o = (v * C + u) * 4 + 2;
          if (q < d[o]) d[o] = q;
        }
      }
    }
  }

  // what lies round a plant: litter out to the edge of its crown, bare soil
  // at its foot, shade
  plant(x, z, { crown, litter = 1, foot = 1, soil = 1, shade = 0 }) {
    const R = crown * 1.2, { a, b, u0, u1, v0, v1, k } = this._box(x, z, Math.max(R, foot)), { d, C } = this;
    for (let v = v0; v <= v1; v++) {
      for (let u = u0; u <= u1; u++) {
        const r = Math.hypot(u - a, v - b) / k, o = (v * C + u) * 4;
        const f = Math.min(1, Math.max(0, (R - r) / (R * 0.6))), l = 255 * litter * f, g = 255 * soil * Math.min(1, Math.max(0, (foot - r) / (foot * 0.75))), s = 255 * shade * Math.min(1, Math.max(0, (crown * 1.05 - r) / (crown * 0.55)));
        if (l > d[o]) d[o] = l;
        if (g > d[o + 1]) d[o + 1] = g;
        if (s > d[o + 3]) d[o + 3] = s;
      }
    }
  }

  // Everything is painted: sent once more, then given back.
  done() {
    this.tex.needsUpdate = true;
    onceSent(this.tex);
    this.d = null;
  }

  dispose() {
    this.tex.dispose();
  }
}

// -------------------------------------------------------------- the shader ---
const V3 = (a) => `vec3(${a.map((v) => v.toFixed(4)).join(', ')})`;
const F = (v) => v.toFixed(4);
// (a call for one layer; `wall`: projected on the side it faces)
const add = (n, w, wall = false, size = 0) => {
  const L = LAYERS[n];
  return `gdAdd(${layer(n)}.0, ${F(size || L.size)}, ${V3(L.mean)}, ${F(L.ref)}, ${F(L.gain)}, vec2(${F(L.like[0])}, ${F(L.like[1])}), ${F(L.bump)}, ${w}, ${wall});`;
};

// Goes before main(). Needs the varyings vTileXZ (place in the tile, m),
// vWorldXZ, vWorldY, vViewDist, vNat (normal of the terrain, in the world).
export const groundHead = (near) => `
${near ? '#define GROUND_NEAR' : ''}
uniform mediump sampler2DArray uGC;
uniform mediump sampler2DArray uGN;
uniform sampler2D uNz;
uniform sampler2D uCover;
uniform float uCapture;
uniform float uBlades;
const vec3 GD_LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec3 GD_SUN = ${V3([SUN_DIR.x, SUN_DIR.y, SUN_DIR.z])};
vec3 reliefN = vec3(0.0);  // the light on the relief: how the normal turns
float gdSun = 1.0;         // sun that reaches the bottom of the relief
float gdSky = 1.0;         // light of the sky there
float gdBlades = 0.0;      // how much grass grows here, and how tall (0 to 1)
float gdTall = 0.0;
float gdLitter = 0.0;      // dead leaves
vec4 n0 = vec4(0.5), n1 = vec4(0.5), n2 = vec4(0.5); // soft noises
vec3 gP, gPx, gPy, gdMacro, gSumC = vec3(0.0), gSumN = vec3(0.0), gT0, gB0;
float gdL, gdFine, gSumH = 0.0, gSum = 0.0, gBest = 0.0, gBestH = 0.5, gS0 = 1.0;
vec4 gBestU = vec4(0.0);
bool gTwo = false;
int gAxis = 1;
void gdAdd(float l, float size, vec3 mean, float ref, float gain, vec2 like, float bump, float w, bool wall) {
  if (w < 0.02) return;
  vec3 hue = clamp((gdMacro / gdL) * (dot(mean, GD_LUMA) / mean), 0.5, 1.9);
  vec3 tint = (gain * pow(clamp(gdL / ref, 0.3, 2.4), like.x)) * mix(vec3(1.0), hue, like.y);
#ifdef GROUND_NEAR
  vec3 T = vec3(1.0, 0.0, 0.0), B = vec3(0.0, 0.0, 1.0);
  if (wall && gAxis == 0) { T = vec3(0.0, 0.0, 1.0); B = vec3(0.0, 1.0, 0.0); }
  if (wall && gAxis == 2) { B = vec3(0.0, 1.0, 0.0); }
  if (gTwo) { vec3 t = 0.8 * T - 0.6 * B; B = 0.6 * T + 0.8 * B; T = t; }
  vec2 dx = vec2(dot(gPx, T), dot(gPx, B)) / size, dy = vec2(dot(gPy, T), dot(gPy, B)) / size;
  vec3 u = vec3(vec2(dot(gP, T), dot(gP, B)) / size + (gTwo ? 0.37 : 0.0), l);
  vec4 c = textureGrad(uGC, u, dx, dy);
  // the higher one shows
  float a = w * w * exp2(8.0 * (c.a - 0.5));
  gSumC += a * c.rgb * tint;
  if (gdFine > 0.0 && w > 0.08) {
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
}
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
    gdMacro = max(c, vec3(0.004));
  }
`;

// What lies there. ROADS: the other roads of the tile (sideroads.js gives
// rdE: metres to the edge of their asphalt, rdTrack: gravel or dirt track,
// rdMid: the strip of grass in its middle, rdIsl: a roundabout's island).
// BED: the bed of a stream (vBed). COVER: the map of the cover.
export const GROUND_GLSL = `
{
  ${TONE}
  gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  vec3 nat = normalize(vNat);
  n1 = texture2D(uNz, vWorldXZ / 50.0);
  n2 = texture2D(uNz, vWorldXZ / 410.0 + 0.4);
  #ifdef GROUND_NEAR
  gP = vec3(vTileXZ.x, vWorldY, vTileXZ.y);
  gPx = dFdx(gP);
  gPy = dFdy(gP);
  gdFine = 1.0 - smoothstep(70.0, 160.0, vViewDist);
  n0 = texture2D(uNz, vTileXZ / 6.25);
  // (which of the two looks, which side of a rock: by patches with ragged
  // borders, so that only one picture is read)
  float rag = n0.g + (texture2D(uNz, vTileXZ / 0.78125).b - 0.5) * 0.3;
  gTwo = n1.b + (rag - 0.5) * 0.5 > 0.5;
  vec3 aw = nat * nat;
  aw *= aw;
  aw /= aw.x + aw.y + aw.z;
  float pick = clamp(rag * 1.6 - 0.3, 0.0, 0.999);
  gAxis = pick < aw.x ? 0 : pick < aw.x + aw.y ? 1 : 2;
  #else
  gdFine = 0.0;
  #endif

  // --- the photo: what is it? ---
  float mx = max(gdMacro.r, max(gdMacro.g, gdMacro.b)), mn = min(gdMacro.r, min(gdMacro.g, gdMacro.b));
  float gr = gdMacro.g / max(gdMacro.r, 1e-3);
  float grey = 1.0 - smoothstep(0.17, 0.38, (mx - mn) / mx);
  float green = smoothstep(0.88, 1.06, gr) * (1.0 - grey);
  float earth = (1.0 - smoothstep(0.66, 0.84, gr)) * (1.0 - grey);
  float straw = max(1.0 - grey - green - earth, 0.0);
  float litter = (1.0 - smoothstep(0.018, 0.055, gdL)) * 0.85, foot = 0.0, shade = 0.0, e = 99.0;
  #ifdef COVER
  {
    vec4 cv = texture2D(uCover, vTileXZ / 250.0 + 0.5);
    litter = max(litter * 0.7, cv.r);
    {
      vec4 q0 = texture2D(uNz, vWorldXZ / 6.25), q1 = texture2D(uNz, vWorldXZ / 1.6);
      litter = clamp(litter + ((q0.r - 0.5) * 1.7 + (q1.g - 0.5) * 1.1 + (n1.b - 0.5) * 0.9) * smoothstep(0.0, 0.35, litter) * (1.0 - 0.75 * litter), 0.0, 1.0);
    }
    foot = cv.g;
    e = cv.b > 0.996 ? 99.0 : cv.b * ${F(E1 - E0)} + ${F(E0)};
    shade = cv.a;
  }
  #endif
  float rural = 1.0 - paved;
  #ifdef ROADS
  if (uTownRoads > 0.5) rural = 0.0;
  if (rdAsphalt) e = min(e, rdE);
  #endif

  // --- the side of the road: the photo shows the real asphalt there, often
  // wider than ours: grass, with gaps of soil, takes its place ---
  float side = rural * (1.0 - smoothstep(2.0, 5.0, e + (n1.r - 0.5) * 3.0));
  float bare0 = side * max(grey, earth * 0.7);
  vec3 vergeC = mix(vec3(0.112, 0.118, 0.042), vec3(0.165, 0.142, 0.062), smoothstep(0.35, 0.75, n2.r)) * (0.8 + 0.5 * n1.g);
  gdMacro = mix(gdMacro, vergeC, bare0 * 0.85);
  gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  green = mix(green, 0.62 + 0.3 * n1.r, bare0);
  straw = mix(straw, 0.38 - 0.3 * n1.r, bare0);
  earth *= 1.0 - bare0;
  grey *= 1.0 - bare0;

  // --- how much of each ---
  float open = 1.0 - litter;
  float gap = smoothstep(0.52, 0.72, n1.g + (n0.g - 0.5) * 0.5);
  float wGrass = green * open, wDry = (straw + 0.35 * green * smoothstep(0.5, 0.8, n2.g + (n0.r - 0.5) * 0.4)) * open;
  float wSprout = (0.55 * gap * (green + 0.6 * straw) + 0.25 * earth * smoothstep(0.55, 0.7, n1.r)) * open;
  float wSoil = earth * open, high = smoothstep(1500.0, 2100.0, vWorldY);
  float wGravel = grey * open * (1.0 - high) * rural, wScree = grey * open * high, wPebbles = 0.0, wAsphalt = 0.0, wFine = 0.0;
  float needle = smoothstep(500.0, 1300.0, vWorldY + (n1.b - 0.5) * 1500.0);
  float wLeaves = litter * (1.0 - needle), wNeedles = litter * max(needle, 0.35 * smoothstep(0.5, 0.8, n0.r));
  wSprout += litter * 0.45 * smoothstep(0.45, 0.75, n1.r + (n0.b - 0.5) * 0.4);
  // the foot of a tree, of a bush: soil, a few leaves
  wSoil += foot * 1.1;
  wLeaves += foot * 0.6;
  wGrass *= 1.0 - foot;
  wDry *= 1.0 - foot;
  // rock, where it is too steep for anything else
  float ny = nat.y + (n1.r - 0.5) * 0.12 + (n0.r - 0.5) * 0.08;
  float wRock = max(1.0 - smoothstep(0.62, 0.78, ny), grey * (1.0 - smoothstep(0.8, 0.93, ny)));
  // the edge of the asphalt: gravel, then soil, then the grass wins
  float grow = 1.0;
  if (rural > 0.0 && e < 4.0) {
    float x = e + (n0.r - 0.5) * 0.9 + (n1.g - 0.5) * 1.5;
    float g = rural * (1.0 - smoothstep(0.12, 0.62, x)), s = rural * (1.0 - smoothstep(0.35, 1.5, x + (n0.b - 0.5) * 0.8)) * (1.0 - g);
    float k = 1.0 - max(g, s * 0.75);
    wGrass *= k;
    wDry *= k;
    wLeaves *= mix(1.0, 0.6, g);
    wRock *= smoothstep(0.5, 2.0, e);
    wGravel = wGravel * k + g * 0.9;
    wSoil = wSoil * k + s * 0.65 + g * 0.35;
    wSprout += s * 0.55 + 0.3 * (1.0 - k);
    grow = smoothstep(-0.05, 0.6, x + 0.25) * mix(1.0, 0.55, g);
  }
  #ifdef ROADS
  // tracks: gravel or earth in the ruts, grass in the middle
  if (rdTrack > 0.0) {
    float k = 1.0 - rdTrack;
    wGrass = wGrass * k + rdTrack * rdMid * 0.7;
    wDry *= k; wLeaves *= mix(1.0, k, 0.7); wNeedles *= k; wRock *= k; wSprout = wSprout * k + 0.4 * rdTrack * rdMid;
    wGravel = wGravel * k + rdTrack * rdGravel * (1.0 - 0.6 * rdMid);
    wSoil = wSoil * k + rdTrack * (1.0 - rdGravel) * (1.0 - 0.6 * rdMid);
    grow *= mix(1.0, rdMid * 0.6, rdTrack);
  }
  if (rdIsl > 0.0) {
    float k = 1.0 - rdIsl;
    wGrass = wGrass * k + rdIsl; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wRock *= k; wScree *= k;
    gdMacro = mix(gdMacro, vec3(0.09, 0.125, 0.04), rdIsl);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  #endif
  if (paved > 0.0) {
    float k = 1.0 - paved, court = smoothstep(0.54, 0.72, n1.g + (n0.r - 0.5) * 0.3) * 0.75;
    wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wLeaves *= k; wNeedles *= k; wRock *= k; wScree *= k;
    wAsphalt = paved * (1.0 - court);
    wGravel *= k;
    wFine = paved * court; // (a yard: small gravel, trodden down)
  }
  float wet = 0.0;
  #ifdef BED
  {
    float stone = smoothstep(0.0, 0.5, vBed.x), raw2 = clamp(vBed.y + (n0.r - 0.5) * 1.6 * vBed.y * (1.0 - vBed.y), 0.0, 1.0);
    wet = smoothstep(0.76, 0.95, vBed.x);
    stone = clamp(stone + (n0.g - 0.5) * 2.0 * stone * (1.0 - stone), 0.0, 1.0);
    float k = (1.0 - stone) * (1.0 - raw2), cliff = 1.0 - smoothstep(0.5, 0.78, nat.y);
    wGrass *= k; wDry *= k; wSprout *= k; wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k; wRock *= k; wAsphalt *= k;
    wPebbles += stone * (1.0 - cliff);
    wRock += max(stone, raw2) * cliff;
    wSoil += raw2 * (1.0 - cliff) * (1.0 - stone);
    grow *= k;
  }
  #endif
  {
    float k = 1.0 - wRock;
    wGrass *= k; wDry *= k; wSprout *= mix(k, 1.0, 0.3); wSoil *= k; wGravel *= k; wLeaves *= k; wNeedles *= k; wScree *= k;
  }

  // --- the matter ---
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
  ${add('ROCK', 'wRock * (0.55 + 0.45 * n1.b)', true)}
  ${add('CLIFF', 'wRock * (0.9 - 0.45 * n1.b)', true)}
  vec3 gc = gSumC / max(gSum, 1e-4);
  float soft = 1.0 - paved * 0.7;
  // large patches, lighter and darker, as the ground has at every scale
  gc *= 1.0 + soft * ((n1.r - 0.5) * 0.3 + (n2.b - 0.5) * 0.25);
  // seen from further away the small matter melts into one smooth tone:
  // larger clumps take over, each at its distance
  {
    float k1 = smoothstep(7.0, 32.0, vViewDist) * (1.0 - smoothstep(260.0, 480.0, vViewDist)), k2 = smoothstep(35.0, 130.0, vViewDist) * (1.0 - smoothstep(1100.0, 2000.0, vViewDist));
    float c1 = dot(texture(uGC, vec3(vTileXZ / 12.5, ${layer('SPROUT')}.0)).rgb, GD_LUMA) / ${F(0.2126 * LAYERS.SPROUT.mean[0] + 0.7152 * LAYERS.SPROUT.mean[1] + 0.0722 * LAYERS.SPROUT.mean[2])};
    vec4 g2 = texture(uGC, vec3(vec2(vTileXZ.y, -vTileXZ.x) / 50.0 + 0.17, ${layer('GRASS')}.0));
    float c2 = dot(g2.rgb, GD_LUMA) / ${F(0.2126 * LAYERS.GRASS.mean[0] + 0.7152 * LAYERS.GRASS.mean[1] + 0.0722 * LAYERS.GRASS.mean[2])};
    gc *= mix(1.0, clamp(c1, 0.4, 1.9), 0.6 * k1 * soft) * mix(1.0, clamp(c2, 0.45, 1.8), 0.7 * k2 * soft);
    // (drier on the hummocks, greener in the hollows)
    gc *= mix(vec3(1.0), mix(vec3(0.9, 1.05, 0.85), vec3(1.12, 0.99, 0.95), smoothstep(0.35, 0.65, g2.a)), 0.6 * soft * max(k1, k2));
  }
  #ifdef GROUND_NEAR
  reliefN = gSumN / max(gSum, 1e-4) * gdFine;
  // it goes up and down: clods and hummocks, seen from further away
  {
    float bump = soft * (1.0 - smoothstep(150.0, 260.0, vViewDist));
    vec2 b1 = texture2D(uGN, vec3(vTileXZ / 12.5, ${layer('SPROUT')}.0)).rg - 0.502, b2 = texture2D(uGN, vec3(vec2(vTileXZ.y, -vTileXZ.x) / 50.0 + 0.17, ${layer('GRASS')}.0)).rg - 0.502;
    reliefN += vec3(b1.x - b2.y, 0.0, -b1.y - b2.x) * vec3(1.0, 1.0, 1.0) * (1.1 * bump);
  }
  // the sun does not reach the bottom of the relief
  float close = 1.0 - smoothstep(12.0, 45.0, vViewDist);
  if (close > 0.0 && gSum > 0.0) {
    vec2 sd = vec2(dot(GD_SUN, gT0), dot(GD_SUN, gB0)) / gS0, dx = vec2(dot(gPx, gT0), dot(gPx, gB0)) / gS0, dy = vec2(dot(gPy, gT0), dot(gPy, gB0)) / gS0;
    float h1 = textureGrad(uGC, vec3(gBestU.xy + sd * 0.014, gBestU.z), dx, dy).a, h2 = textureGrad(uGC, vec3(gBestU.xy + sd * 0.045, gBestU.z), dx, dy).a;
    gdSun = 1.0 - close * 0.75 * smoothstep(0.02, 0.32, max(h1 - gBestH - 0.06, h2 - gBestH - 0.2));
    gdSky = mix(1.0, 0.62 + 0.38 * smoothstep(0.05, 0.55, gBestH), close);
  }
  #endif
  gdBlades = clamp(wGrass + 0.85 * wDry + 0.45 * wSprout - 0.25 * wLeaves, 0.0, 1.0);
  // (bare soil is never bare: weeds, in patches)
  gdBlades = max(gdBlades, (0.05 + 0.4 * smoothstep(0.45, 0.75, n1.g + (n0.r - 0.5) * 0.5)) * (wSoil + 0.4 * wGravel + 0.25 * litter) * (1.0 - 0.7 * foot));
  gdBlades *= grow * (1.0 - paved) * (1.0 - wet);
  // (mown near the asphalt and in the villages, left alone at the foot of the
  // trees and of the bushes)
  gdTall = mix(0.45, 1.0, green) * (0.35 + 0.75 * smoothstep(0.32, 0.72, n1.g * 0.6 + n2.r * 0.4)) * mix(0.45, 1.0, smoothstep(0.7, 3.8, e + n0.g - 0.5)) * (1.0 - 0.45 * litter);
  // (in tufts, never like a brush)
  gdTall *= 0.7 + 0.75 * smoothstep(0.42, 0.72, n0.b * 0.6 + n0.r * 0.4);
  gdLitter = (wLeaves + 0.5 * wNeedles) * (1.0 - paved) * (1.0 - wet);
  #ifdef ROADS
  if (uTownRoads > 0.5) gdTall *= 0.55;
  #endif
  gdTall = max(gdTall, 0.85 * smoothstep(0.03, 0.3, foot) * (1.0 - smoothstep(0.5, 0.95, foot)));
  gc *= (1.0 - 0.5 * shade) * (1.0 - 0.25 * foot);
  gc *= 1.0 - 0.45 * wet;
  diffuseColor.rgb = gc;
}
`;

// Last of all: seen from above, that is all there is to say (blades.js reads
// it: colour, how much grows and how tall in one number); seen from the
// road, the ground lies in the shade of its grass.
export const GROUND_OUT = `
if (uCapture > 0.5) {
  // (below zero: mostly dead leaves, and a little grass)
  float gb = clamp(gdBlades, 0.0, 1.0), gl = clamp(gdLitter, 0.0, 1.0);
  gl_FragColor = vec4(diffuseColor.rgb, gl > gb ? -floor(gl * 31.0 + 0.5) - 0.98 * gb : floor(gb * 31.0 + 0.5) + clamp(gdTall, 0.0, 1.0) * 0.98);
  return;
}
diffuseColor.rgb *= 1.0 - uBlades * 0.28 * gdBlades * smoothstep(0.1, 0.6, gdTall) * (1.0 - smoothstep(10.0, 36.0, vViewDist));
`;
