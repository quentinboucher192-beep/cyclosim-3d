// The walls, the roofs and the joinery of the houses. Two arrays of pictures
// for all of them: 24 scanned materials (plasters, stones, brick, wood, tiles,
// slates...) and 6 sheets of windows, doors and shutters modelled and rendered
// once (scripts/walls). In both, ONE look gives the colour and the relief: two
// numbers say the colour (along the two main directions of the colours of that
// material), the two others the slope of the surface.
// One program draws every front of a landscape: what a wall is made of, which
// windows it has, their shutters, its door, its age come with its corners
// (houselook.js chooses them).
import * as THREE from 'three';
import { feetColours } from './footing.js';
import { onceSent } from './sent.js';
import { pack } from './packed.js';
import { photoLevel, cache } from './photomats.js';
import { SUN_COLOR, shadeLeft } from './light.js';
import { LAYERS, PIECES, SHEETS } from './wallkit.js';
import { beside, canBeside } from './beside.js';

const NAMES = Object.keys(LAYERS);
export const layerOf = (name) => NAMES.indexOf(name);
const WEAR = layerOf('usure');
export const PLAIN = 31; // (no picture: the colour alone)

// ---- what fills an opening: how high its foot is above the floor (m), then
// 1: it has panes, 2: it may have shutters, 4: down to the floor, 8: an arch
const THINGS = {
  wood32: [0.8, 3], french: [0.04, 7], small: [1.36, 1], farm: [1.12, 3], chalet: [1.08, 3], tall: [0.58, 3], wide1: [1.36, 1], pvc: [0.9, 3],
  pvcdoor: [0.04, 5], pvcsmall: [1.42, 1], pvctall: [0.52, 3], pvcbars: [0.9, 3], chaletdoor: [0.04, 7], patio: [0.04, 5], alu: [0.95, 1], shed: [2.3, 1],
  sky: [0, 1], grille: [0.02, 5], panelled: [0.02, 5], boards: [0.02, 4], modern: [0.02, 4], sections: [0.02, 4], barn: [0.02, 4], garagew: [0.02, 4], tilt: [0.02, 4],
  meter: [0.6, 0], vent: [0.35, 0], letter: [1.05, 0], roll: [0, 0], leaded: [3.4, 9], blank: [0, 0], none: [0, 0],
};
const LEAVES = ['louvre', 'zed', 'bars', 'half', 'fold', 'plain'];
const THING_NAMES = [...Object.keys(THINGS), ...LEAVES, ...LEAVES.map((n) => n + 'T')];
export const thing = (name) => THING_NAMES.indexOf(name);
const NONE = thing('none'), LEAF = thing('louvre');
const SIZES = THING_NAMES.map((n) => {
  const p = PIECES[n] || PIECES.meter, t = THINGS[n] || [0, 0];
  return n === 'leaded' ? { w: 1.15, h: 3.2, y: t[0], f: t[1], s: 0, r: [0, 0, 0, 0] } : { w: p[5], h: p[6], y: t[0], f: t[1], s: p[0], r: p.slice(1, 5) };
});

// ---- paints and woods (linear light)
const PAINTS = {
  one: [1, 1, 1], white: [0.72, 0.72, 0.7], ivory: [0.62, 0.58, 0.48], pearl: [0.44, 0.45, 0.44], grey: [0.24, 0.25, 0.255], anthracite: [0.052, 0.057, 0.064],
  green: [0.036, 0.072, 0.05], sage: [0.2, 0.25, 0.18], slate: [0.16, 0.21, 0.24], bordeaux: [0.115, 0.03, 0.028], umber: [0.062, 0.036, 0.022], walnut: [0.13, 0.072, 0.04],
  honey: [0.33, 0.185, 0.085], silver: [0.27, 0.25, 0.225], taupe: [0.25, 0.215, 0.18], sand: [0.45, 0.375, 0.28], oxide: [0.19, 0.065, 0.043], blue: [0.13, 0.19, 0.265],
  iron: [0.028, 0.029, 0.031], cement: [0.32, 0.315, 0.3], pale: [0.46, 0.45, 0.42], stone: [0.95, 0.93, 0.9], larch: [0.25, 0.158, 0.09], tar: [0.05, 0.034, 0.024],
  cream: [0.56, 0.5, 0.39], warm: [1.12, 1.02, 0.9], cold: [0.86, 0.9, 0.95], darker: [0.72, 0.7, 0.68], lead: [0.2, 0.21, 0.22], moss: [0.13, 0.14, 0.075], ochre: [0.47, 0.35, 0.21], rose: [0.5, 0.37, 0.29],
};
const PAINT_NAMES = Object.keys(PAINTS);
export const paint = (name) => PAINT_NAMES.indexOf(name);
export const paintRGB = (name) => PAINTS[name];

// ------------------------------------------------------------- pictures ---
// Grey sheets of four pictures (one for each channel) into an array. Until
// they are there, and for one that would not load: the plain middle colour.
const kept = new Map();
function pictures(key, files, size, repeat) {
  if (kept.has(key)) return kept.get(key);
  const n = files.length, t = new THREE.DataArrayTexture(new Uint8Array(4 * n).fill(128), 1, 1, n);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = photoLevel().aniso;
  t.needsUpdate = true;
  kept.set(key, t);
  cache.set(key, t); // (a film waits for them with the other photographs)
  const M = THREE.DefaultLoadingManager; // (still loading, for whoever waits, until they are all in their array)
  M.itemStart(key);
  t.userData.ready = fill(t, files, size).catch((e) => console.warn('wall pictures', e && e.message)).finally(() => M.itemEnd(key));
  return t;
}
// (the page takes its turn between two pieces of work)
const turn = () => new Promise((r) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => (c.port1.close(), r());
  c.port2.postMessage(0);
});
// One picture, decoded beside the page (or by it, where that is not possible).
const fileOf = (f) => `assets/materials/walls/${f}.webp`;
async function picture(f, blob) {
  try {
    return await createImageBitmap(await blob, { colorSpaceConversion: 'none' });
  } catch {
    return new THREE.ImageLoader().loadAsync(fileOf(f)).catch((e) => (console.warn('wall picture', f, e && e.message), null));
  }
}
const BAND = 128, AHEAD = 3; // (rows read at once: a millisecond or two; pictures decoded before their turn: 9 to 16 MB each)
// These pictures one after the other in an array. page: it is the page that does it, a
// little at a time; elsewhere, all in one go (it fails when one of them cannot be read).
export async function layers(blobs, size, open = async (k) => createImageBitmap(blobs[k], { colorSpaceConversion: 'none' }), page = false) {
  const n = blobs.length, out = new Uint8Array(size * size * 4 * n), c = page ? document.createElement('canvas') : new OffscreenCanvas(size, size), next = [];
  if (page) c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  let until = 0;
  for (let k = 0; k < n; k++) {
    for (let j = k; j < Math.min(n, k + AHEAD); j++) next[j] ||= open(j);
    const im = await next[k];
    next[k] = blobs[k] = null;
    const h = im ? im.width >> 1 : 0, at = size * size * 4 * k;
    if (!im) {
      out.fill(128, at, at + size * size * 4);
      continue;
    }
    for (let ch = 0; ch < 4; ch++) for (let top = 0; top < size; top += BAND) {
      const a = page ? performance.now() : 0;
      if (page && a > until) {
        // (while a landscape is being built the page holds its turns for long: then longer pieces too)
        await turn();
        const b = performance.now();
        until = b + Math.min(24, Math.max(2, 0.3 * (b - a)));
      }
      g.save();
      g.beginPath();
      g.rect(0, top, size, BAND);
      g.clip();
      g.drawImage(im, (ch & 1) * h, (ch >> 1) * h, h, h, 0, 0, size, size);
      g.restore();
      const d = g.getImageData(0, top, size, BAND).data;
      // (the first row of a picture is its top, the first of a texture its foot)
      for (let y = 0; y < BAND; y++) for (let i = y * size * 4, o = at + (size - 1 - top - y) * size * 4 + ch, e = i + size * 4; i < e; i += 4, o += 4) out[o] = d[i];
    }
    if (im.close) im.close();
  }
  return out;
}
async function fill(t, files, size) {
  const blobs = files.map((f) => fetch(fileOf(f)).then((r) => r.blob()).catch(() => null)), n = files.length;
  // (on a thread beside the page when there is one)
  const out = (canBeside() && (await beside('walls', { blobs: await Promise.all(blobs), size }))) || (await layers(blobs, size, (k) => picture(files[k], blobs[k]), true));
  t.dispose(); // (another size: the texture is created again)
  t.image = { data: out, width: size, height: size, depth: n };
  t.needsUpdate = true;
  pack(onceSent(t), 'normal'); // (how light it is goes its own way: the grain of a plaster stays)
}
const wallPictures = () => pictures('walls ' + photoLevel().walls, NAMES, photoLevel().walls, true);
const piecePictures = () => pictures('pieces', 'abcdefgh'.slice(0, SHEETS).split('').map((s) => 'pieces-' + s), 1024, false);

/** What the panes mirror: the houses across the street, 64 m of them, 16 m
 * high (nothing: the sky). Rendered from these very houses (scripts/walls). */
export function rowTex() {
  if (kept.has('row')) return kept.get('row');
  const t = new THREE.TextureLoader().load('assets/materials/walls/row.webp');
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  kept.set('row', t);
  cache.set('row', t);
  return pack(t);
}

const SOFT = { taille: 0.6, moellon: 0.66, pierre: 0.85, calcaire: 0.8, beton: 0.55, lisse: 1.2, crepi: 1.25, tyrol: 1.2 }, RELIEF = { ancien: 0.45, pise: 0.7, beton: 0.7, moellon: 0.85, lisse: 1.8, crepi: 1.7, tyrol: 1.4 };
// (the stones of the scans were taken in a warm light)
const COOL = { pierre: 1, moellon: 1, calcaire: 1, taille: 0.6 };
/** The mean colour of a material (its square root). */
export const meanOf = (n) => LAYERS[n].mean.map((v, i) => v * (1 + (COOL[n] || 0) * [-0.035, 0, 0.06][i]));
const V4 = (a) => new THREE.Vector4(...a), V3 = (a) => new THREE.Vector3(...a);
let shared = null;
function looks() {
  if (shared) return shared;
  const L = NAMES.map((n) => LAYERS[n]);
  return (shared = {
    uWlM: { value: NAMES.map((n) => V4([1 / LAYERS[n].m[0], 1 / LAYERS[n].m[1], LAYERS[n].shift ? 1 : 0, RELIEF[n] || 1])) },
    uWlO: { value: NAMES.map((n) => V3(meanOf(n))) },
    // (stones laid in the same mortar: less light and dark than in the scans)
    uWlA: { value: NAMES.map((n) => V3(LAYERS[n].a.map((v) => v * (SOFT[n] || 1)))) },
    uWlB: { value: L.map((l) => V3(l.b)) },
    uWlR: { value: SIZES.map((s) => V4(s.r)) },
    uWlQ: { value: SIZES.map((s) => V4([s.w, s.h, s.y, s.s])) },
    uWlC: { value: PAINT_NAMES.map((n) => V3(PAINTS[n])) },
  });
}
const LOOK_GLSL = `
uniform highp sampler2DArray uWlT; // the materials
uniform vec4 uWlM[${NAMES.length}]; // 1 / the metres of its picture, along and up; it may jump; how much of its relief
uniform vec3 uWlO[${NAMES.length}], uWlA[${NAMES.length}], uWlB[${NAMES.length}]; // its colours
vec2 fcGX = vec2(0.0), fcGY = vec2(0.0); // screen gradients, in metres (taken once, out of the branches)
vec3 wlN = vec3(0.0, 0.0, 1.0);
float wlK = 0.5; // (how light the picture is there: the joints are dark)
// a material at p (metres): its colour, and its relief in wlN
vec3 wlTile(int l, vec2 p, vec2 gx, vec2 gy) {
  vec2 m = uWlM[l].xy;
  vec4 t = textureGrad(uWlT, vec3(p * m, float(l)), gx * m, gy * m);
  vec2 q = t.xy * 2.0 - 1.0, n = (t.zw * 2.0 - 1.0) * uWlM[l].w;
  vec3 g = max(uWlO[l] + uWlA[l] * q.x + uWlB[l] * q.y, vec3(0.02));
  wlN = vec3(n, sqrt(max(1.0 - dot(n, n), 0.06)));
  wlK = t.x;
  return g * g;
}
// (a grain that changes at each picture: two places melt into one another)
float wlGrain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFine.z, vec2(0.06711056, 0.00583715)))); }
`;

// ---------------------------------------------------------------- walls ---
// The numbers of a wall, packed by houselook.js (five bits each):
//   aWal.x: material, second material, shutters (3), their paint, the frames'
//   aWal.y: windows below, above, down to the floor, small ones, surround (3)
//   aWal.z: bay of the door, door, bay of the garage, garage, stones at the
//           corners (1), plaster coming off (1), a box for the meter (1)
//   aWal.w: paint of the door, of the garage, tint of the second material,
//           share of the windows left out (4), of the shutters closed (4)
//   aWaB: height of the second material (below it; negative: above), width of
//         a bay, length of the wall, age (+ 2 x its balconies, + 16 x how far
//         the roof goes beyond it (0.1 m), + 256 x the slope of its gable (0.05))
//   aGnd: the ground at both ends, the middle of the gable, its opening, and
//     what runs on around the house: see along() in buildings.js
const VERT_HEAD = `attribute vec4 aBld;
attribute vec4 aWal;
attribute vec4 aWaB;
attribute vec4 aGnd;
flat varying vec4 vBld;
flat varying vec4 vWal;
flat varying vec4 vWaB;
flat varying vec4 vGnd;
varying vec2 vFUv;
`;

// (what the panes read too: rooms.js)
const HEAD = `flat varying vec4 vBld;
varying vec2 vFUv;
vec4 uFStyle = vec4(3.0); // z, w: the width of a bay, the height of a floor
float fcFW = 0.0; // how many metres of wall a point of the picture covers
// (a hash without sin: stable for the large window ids)
float fcHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fcHash(i), fcHash(i + vec2(1.0, 0.0)), f.x), mix(fcHash(i + vec2(0.0, 1.0)), fcHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 fcLin(vec3 c) { return pow(c, vec3(2.2)); }
// (windowHash() below: the same number for the same window)
float fcWh(ivec2 c, int key, int b) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(key) * 1103515245u + uint(b) * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  h = (h ^ (h >> 15)) * 2654435761u;
  return float((h ^ (h >> 16)) & 65535u) / 65536.0;
}
`;

// The depth of a front: what stands out of the wall and what lies in it, met
// by the ray of the eye, then by the one of the sun.
const DEPTH = `
#define FC_PART_WALL 0.0
#define FC_PART_PANE 1.0
#define FC_PART_SHUT 2.0
#define FC_PART_OUT 3.0
#define FC_PART_SIDE 4.0
uniform highp sampler2DArray uWlP; // the joinery
uniform vec4 uWlR[${SIZES.length}]; // a piece on its sheet
uniform vec4 uWlQ[${SIZES.length}]; // its size, the height of its foot, its sheet
uniform vec3 uWlC[${PAINT_NAMES.length}], uWlF[5]; // (uWlF: what lies at its foot, see footing.js)
flat varying vec4 vWal;
flat varying vec4 vWaB;
flat varying vec4 vGnd;
vec4 tO = vec4(0.0); // the opening: from, to (along, up)
vec2 tLeaf = vec2(0.0); // 1: an open leaf on this side
float tGap = 0.0, tRing = 0.0, tRec = 0.0, tDeep = 0.0, tHs = 0.0, tFade = 1.0;
vec4 tS0 = vec4(0.0), tS1 = vec4(0.0), tLe = vec4(0.0), tFr = vec4(0.0); // its open leaves, its sill, its surround
bool tAny = false, tSill = false, tArch = false;
void fcBlock(vec2 p, vec2 k, vec4 r, float h, float part, inout vec4 H, inout float best) {
  vec2 a = p - k * h, t1 = (r.xy - a) / k, t2 = (r.zw - a) / k, lo = min(t1, t2), hi = max(t1, t2);
  float en = max(max(lo.x, lo.y), 0.0), ex = min(min(hi.x, hi.y), h);
  if (en <= ex && en - h < best) {
    best = en - h;
    H = vec4(clamp(a + k * en, r.xy + 0.004, r.zw - 0.004), best, part + (en <= 0.0 ? 0.0 : lo.x > lo.y ? 8.0 : 16.0));
  }
}
bool fcHid(vec2 w, vec2 s, vec4 r, float h) {
  vec2 t1 = (r.xy - w) / s, t2 = (r.zw - w) / s, lo = min(t1, t2), hi = max(t1, t2);
  return h > 0.0 && max(max(lo.x, lo.y), 0.0) <= min(min(hi.x, hi.y), h);
}
// (how much of a point of width w, at d, lies between a and b)
float fcBand(float d, float w, float a, float b) { return clamp((min(d + 0.5 * w, b) - max(d - 0.5 * w, a)) / w, 0.0, 1.0); }
bool fcIn(vec2 p, vec4 r) { return p.x > r.x && p.y > r.y && p.x < r.z && p.y < r.w; }
bool fcOpen(vec2 a) {
  if (tArch && a.y > tO.w) { vec2 q = a - vec2(0.5 * (tO.x + tO.z), tO.w); return dot(q, q) < 0.25 * (tO.z - tO.x) * (tO.z - tO.x); }
  return fcIn(a, tO);
}
// into the opening, from its edge at the depth z0 to the pane at z1 (its
// sides go on with the wall around it)
vec4 fcInto(vec2 a, vec2 k, float z0, float z1) {
  vec2 t = ((vec2(k.x > 0.0 ? tO.z : tO.x, k.y > 0.0 ? tO.w : tO.y)) - a) / k;
  float d = z1 - z0;
  if (tArch) {
    vec2 q = a - vec2(0.5 * (tO.x + tO.z), tO.w);
    float R = 0.5 * (tO.z - tO.x), A = dot(k, k), B2 = dot(q, k), C = dot(q, q) - R * R, ta = (-B2 + sqrt(max(B2 * B2 - A * C, 0.0))) / A;
    t.y = k.y > 0.0 ? 1e3 : t.y;
    if ((a + k * ta).y > tO.w) t = vec2(1e3, ta);
  }
  float m = min(t.x, t.y);
  if (m >= d) return vec4(a + k * d, z1, FC_PART_PANE);
  vec2 q2 = a + k * m;
  if (t.x < t.y) return vec4(k.x > 0.0 ? tO.z + m : tO.x - m, q2.y, z0 + m, FC_PART_SIDE + 8.0);
  return vec4(q2.x, k.y > 0.0 ? tO.w + m : tO.y - m, z0 + m, FC_PART_SIDE + 16.0);
}
#define SHUT_H (0.045 * tFade)
#define SILL_H (0.05 * tFade)
vec4 fcTrace(vec2 p, vec2 k) {
  vec4 H = vec4(p, 0.0, FC_PART_WALL);
  if (!tAny) return H;
  float best = 1e3;
  if (tLeaf.x > 0.5) fcBlock(p, k, tS0, SHUT_H, FC_PART_SHUT, H, best);
  if (tLeaf.y > 0.5) fcBlock(p, k, tS1, SHUT_H, FC_PART_SHUT, H, best);
  if (tSill) fcBlock(p, k, tLe, SILL_H, FC_PART_OUT, H, best);
  if (best < 0.0) return H;
  vec2 a = p - k * tHs;
  if (fcOpen(a)) return fcInto(a, k, -tHs, tRec);
  if (tHs > 0.0) fcBlock(p, k, tFr, tHs, FC_PART_OUT, H, best);
  return H;
}
float fcLit(vec4 H, vec2 k, vec2 s) {
  if (!tAny) return 1.0;
  vec2 w = H.xy;
  float z = 0.0;
  if (H.z > 1e-4 || H.w == FC_PART_PANE) {
    // (out of the opening, by its edge)
    w = clamp(w, tO.xy + 1e-3, vec2(tO.z, H.y > tO.w && fcOpen(H.xy) ? 1e6 : tO.w) - 1e-3) + s * (H.z + tHs);
    if (!fcOpen(w)) return 0.0;
    z = tHs;
  } else if (H.w > 0.5) {
    if (H.w >= 8.0 || H.z < -tHs - 1e-3) return 1.0;
    z = tHs;
  } else if (tHs > 0.0 && !fcOpen(w) && fcHid(w, s, tFr, tHs)) return 0.0;
  if (tLeaf.x > 0.5 && fcHid(w, s, tS0, SHUT_H - z)) return 0.0;
  if (tLeaf.y > 0.5 && fcHid(w, s, tS1, SHUT_H - z)) return 0.0;
  if (tSill && fcHid(w, s, tLe, SILL_H - z)) return 0.0;
  return 1.0;
}
// the bars of a guard rail in front of a french window (p: in its plane)
float fcRail(vec2 p, vec2 px) {
  float y0 = tO.y + 0.1, y1 = tO.y + (tO.w - tO.y > 1.9 ? 0.98 : 0.46);
  vec2 e = clamp(vec2(min(p.x - tO.x, tO.z - p.x) / px.x, min(p.y - y0, y1 - p.y) / px.y) + 0.5, 0.0, 1.0);
  float d = abs(fract((p.x - tO.x) / 0.11) - 0.5) * 0.11, bar = clamp((0.008 - d) / px.x + 0.5, 0.0, 1.0) * min(1.0, 0.016 / px.x);
  float hz = max(clamp((0.018 - abs(p.y - y1 + 0.018)) / px.y + 0.5, 0.0, 1.0), clamp((0.012 - abs(p.y - y0 - 0.015)) / px.y + 0.5, 0.0, 1.0));
  return e.x * e.y * max(bar, hz);
}
// (how near something stands: 1 against it, less at s metres)
float fcBy(vec2 p, vec4 r, float s) { return exp(-length(max(max(r.xy - p, p - r.zw), 0.0)) / s); }
// how much of the sky is left at a point (0 to 1)
float fcSkyAt(vec4 H) {
  if (!tAny) return 1.0;
  float part = mod(H.w, 8.0);
  if (H.w < 0.5) {
    // next to what stands out
    float a = 1.0;
    if (tLeaf.x > 0.5) a *= 1.0 - 0.4 * fcBy(H.xy, tS0, 0.03);
    if (tLeaf.y > 0.5) a *= 1.0 - 0.4 * fcBy(H.xy, tS1, 0.03);
    if (tSill) a *= 1.0 - (H.y < tLe.y ? 0.5 : 0.25) * fcBy(H.xy, tLe, 0.05);
    return a;
  }
  if (H.z < 1e-4 && part != FC_PART_PANE) return H.w >= 16.0 ? 0.8 : 1.0;
  // (a pane: as deep as it is, even where the rays have stopped)
  float D = max(tRec + tHs, 1e-3), z = part == FC_PART_PANE ? tDeep + tHs : H.z + tHs;
  vec2 c = clamp(H.xy, tO.xy, vec2(tO.z, 1e6));
  float top = max(tO.w - c.y, 0.0), l = min(c.x - tO.x, tO.z - c.x), b = c.y - tO.y, over = top / sqrt(top * top + z * z + 1e-5);
  float sky = (0.3 + 0.7 * over) * (0.65 + 0.35 * l / sqrt(l * l + z * z * 0.5 + 1e-5)) * (0.8 + 0.2 * b / sqrt(b * b + z * z * 0.5 + 1e-5));
  return part == FC_PART_PANE ? sky : H.w >= 16.0 ? 1.0 - 0.45 * z / D : (1.0 - 0.45 * z / D) * (0.45 + 0.55 * over);
}
// the face of one of the cut stones of the picture, without its joints
vec2 wlStone(float id, vec2 q) {
  float i = floor(id * 7.99), r = floor(i * 0.5);
  vec2 c = r < 0.5 ? vec2(117.0, 4.0) : r < 1.5 ? vec2(27.0, 3.0) : r < 2.5 ? vec2(161.0, 2.0) : vec2(3.0, 0.0);
  return vec2((c.x + 177.5 * mod(i, 2.0)) * 0.0031667, c.y * 0.38) + 0.025 + q;
}
// a piece of joinery; f: from its lower left corner, 0 to 1, s: d f / d metres
vec4 wlPiece(int i, vec2 f, vec2 s) {
  vec4 r = uWlR[i];
  return textureGrad(uWlP, vec3(r.xy + clamp(f, 0.0, 1.0) * r.zw, uWlQ[i].w), fcGX * s * r.zw, fcGY * s * r.zw);
}
#define WL_A(v, at) ((v >> at) & 31)
// The shade the balconies throw on their wall, for the qualities without a
// shadow map. p: where; k: how much the light goes along and up for a metre out
// of the wall; deck: which balconies (the sizes: dressFront in buildings.js)
float wlDeck(vec2 p, vec2 k, int deck, float bw, float fh, float len, float eaves) {
  float D = deck == 1 || deck == 4 ? 1.1 : deck == 2 ? 1.25 : deck == 3 ? 0.55 : 1.15, wide = deck == 3 ? 0.95 : deck == 4 ? 1.35 : 99.0, lit = 1.0;
  for (int i = 0; i < 2; i++) {
    // the slab over the point, then the railing of the one it stands on
    float y = (floor(p.y / fh) + float(1 - i)) * fh;
    if (y < 1.0 || y + 2.2 > eaves) continue;
    // (how far out the light of the sun passes under the slab)
    float s = i == 0 ? max(y - 0.18 - p.y, 0.0) / max(k.y, 0.05) : D, x = p.x + k.x * min(s, D);
    float on = smoothstep(0.08, 0.12, x) * smoothstep(0.08, 0.12, len - x) * smoothstep(wide + 0.02, wide - 0.02, abs(mod(x + 0.5 * bw, 2.0 * bw) - bw));
    lit *= 1.0 - on * (i == 0 ? smoothstep(D + 0.02, D - 0.02, s) : (deck < 3 ? 0.8 : 0.3) * smoothstep(0.02, -0.02, p.y + k.y * D - y - 0.95));
  }
  return lit;
}
// How much of the sky is left on the wall under what hangs over it, h: how far
// up, D: how far out (what the street sends back is not hidden).
float wlUnder(float h, float D) { h = max(h, 0.0); return 1.0 - 0.8 * (1.0 - h / sqrt(h * h + D * D + 1e-4)); }
float wlHung(vec2 p, int deck, float bw, float fh, float len, float eaves) {
  float D = deck == 1 || deck == 4 ? 1.1 : deck == 2 ? 1.25 : deck == 3 ? 0.55 : 1.15, wide = deck == 3 ? 0.95 : deck == 4 ? 1.35 : 99.0, y = (floor(p.y / fh) + 1.0) * fh, h = y - 0.18 - p.y;
  if (y < 1.0 || y + 2.2 > eaves) return 1.0;
  float s = 0.05 + 0.4 * max(h, 0.0), on = smoothstep(-s, s, p.x - 0.1) * smoothstep(-s, s, len - p.x - 0.1) * smoothstep(wide + s, wide - s, abs(mod(p.x + 0.5 * bw, 2.0 * bw) - bw));
  return mix(1.0, wlUnder(h, D), on);
}
`;

const L = (n) => layerOf(n), T = (n) => thing(n), P = (n) => paint(n);
const BODY = () => `
float fcGlass = 0.0; // share of the pixel that is glass
float fcCurt = 0.0; // curtains behind it
vec3 fcGShade = vec3(1.0);
float fcWid = 0.0;
float fcMU = 0.0, fcMV = 0.0, fcGV = 0.0;
vec3 fcN = vec3(0.0, 0.0, 1.0); // the relief, in the frame of the wall
float fcSun = 1.0, fcSky = 1.0; // what the depth of the front leaves of the light
vec4 fcHole = vec4(-1e4, -1e4, 1e4, 1e4); // the opening around the pane, how far behind
float fcDeep = 0.0;
vec3 wlNw = vec3(0.0, 0.0, 1.0), wlTw = vec3(1.0, 0.0, 0.0);
{
  int c0 = int(vWal.x + 0.5), c1 = int(vWal.y + 0.5), c2 = int(vWal.z + 0.5), c3 = int(vWal.w + 0.5);
  int lA = WL_A(c0, 0), lB = WL_A(c0, 5), shut = (c0 >> 10) & 7, shCol = WL_A(c0, 13), frCol = WL_A(c0, 18), surr = (c1 >> 20) & 7;
  bool quoin = ((c2 >> 20) & 1) == 1, flaky = ((c2 >> 21) & 1) == 1, meter = ((c2 >> 22) & 1) == 1;
  float fh = vBld.x, rnd = vBld.y, eaveRel = vBld.z, split = vWaB.x, bw = max(vWaB.y, 0.1), len = max(vWaB.z, 0.1), age = mod(vWaB.w, 2.0);
  // (8: a house stands opposite, see rooms.js)
  float wkey = fract(vBld.w), balc = step(3.5, mod(vBld.w, 8.0)), gableSide = step(1.5, mod(vBld.w, 4.0));
  float mu0 = vFUv.x, mv0 = vFUv.y;
  bool holy = fh > 9.0;
  uFStyle = vec4(bw, fh, holy ? 6.0 : min(bw, 5.4), fh > 4.2 ? max(fh, 5.05) : fh); // (over 5 m: a hall, not a room)
  fcGX = dFdx(vFUv);
  fcGY = dFdy(vFUv);
  fcFW = abs(fcGX.x) + abs(fcGY.x);
  float gt = clamp(mu0 / len, 0.0, 1.0), gA = floor(vGnd.x) * 0.01, swell = (fract(vGnd.x) - 0.5) * 6.6667 * gt * (1.0 - gt), gnd = mix(gA, vGnd.y, gt) + swell;
  // ---- the wall seen from the eye and from the sun, in its own frame
  wlNw = normalize(inverseTransformDirection(vNormal, viewMatrix));
  wlTw = normalize(cross(wlNw, vec3(0.0, 1.0, 0.0)));
  vec3 Ve = (vec4(vViewPosition, 0.0) * viewMatrix).xyz, Vw = normalize(Ve);
  // (where it is in the world, in waves: they turn the corners with the wall,
  // and hardly change in the first metre beside an edge: as much dirt on both
  // its sides)
  float hl = min(4.0, 0.5 * len);
  vec2 eb = vec2(mu0, len - mu0), ed = max(1.0 - eb * eb / (hl * hl), 0.0);
  eb *= ed * ed;
  vec2 wp = cameraPosition.xz - Ve.xz + wlTw.xz * (eb.y - eb.x);
  float wa = dot(wp, vec2(1.7, 1.3)), wb = dot(wp, vec2(0.6, -0.45));
  vec3 V3 = vec3(dot(Vw, wlTw), Vw.y, max(dot(Vw, wlNw), 0.03)), S3 = vec3(dot(SUN_AT, wlTw), SUN_AT.y, max(dot(SUN_AT, wlNw), 0.03));
  vec2 kv = clamp(-V3.xy / V3.z, -9.0, 9.0), ks = clamp(S3.xy / S3.z, -9.0, 9.0);
  kv += vec2(kv.x < 0.0 ? -1e-3 : 1e-3, kv.y < 0.0 ? -1e-3 : 1e-3);
  ks += vec2(ks.x < 0.0 ? -1e-3 : 1e-3, ks.y < 0.0 ? -1e-3 : 1e-3);
  // (too far for it to be seen: flat)
  float fade = 1.0 - smoothstep(0.05, 0.13, fcFW * V3.z);
  tFade = max(fade, 0.02);
  // ---- what the years did to it (8 m): tone, streaks, patches, moss
  vec4 wr = textureGrad(uWlT, vec3(mu0 * 0.25 * fract(vGnd.z) + fract(vGnd.w), mv0 * 0.125 + rnd * 5.0, ${WEAR}.0), fcGX * 0.125, fcGY * 0.125);
  float grain = wlGrain();
  // ---- its window
  float nb = max(floor(len / bw + 0.5), 0.0);
  vec2 cell = vec2(clamp(floor(mu0 / bw), 0.0, max(nb - 1.0, 0.0)), floor(mv0 / fh));
  fcWid = cell.x * 7.13 + cell.y * 3.71 + wkey * 51.3 + rnd * 97.1;
  int key = int(wkey * 4096.0 + 0.5), bn = int(rnd * 65536.0 + 0.5);
  // (wc: the same number from the ground to the roof: what is left out, and the
  // small windows, stand mostly one above the other)
  float wh = fcWh(ivec2(cell), key, bn), wc = fcWh(ivec2(int(cell.x), 77), key, bn), h2 = fract(wh * 61.7), h3 = fract(wh * 23.3 + 0.5);
  int k = ${NONE};
  bool onBalc = balc > 0.5 && cell.y > 0.5 && (int(cell.x) & 1) == 0, door = false, garage = false;
  float blank = float((c3 >> 15) & 15) / 16.0, cx = (cell.x + 0.5) * bw, y0 = cell.y * fh;
  if (nb > 0.5) {
    door = cell.y == 0.0 && int(cell.x) == WL_A(c2, 0);
    garage = cell.y == 0.0 && int(cell.x) == WL_A(c2, 10);
    k = door ? WL_A(c2, 5) : garage ? WL_A(c2, 15) : onBalc ? WL_A(c1, 10) : wc < blank * 0.85 || wh < blank * 0.15 ? ${NONE} : wc > 0.93 || wh > 0.97 ? WL_A(c1, 15) : cell.y < 0.5 ? WL_A(c1, 0) : WL_A(c1, 5);
    if (k == ${T('patio')} && (bw < 2.85 || cell.y > 0.5)) k = ${T('pvc')};
  }
  vec2 top = floor(vGnd.zw) * 0.01;
  bool attic = top.y > 0.0 && abs(mu0 - top.x) < 0.7 && mv0 > top.y - 0.2;
  if (attic) {
    // (the small opening of a gable)
    k = WL_A(c1, 15);
    cx = top.x;
    y0 = top.y - uWlQ[k].z;
    door = garage = onBalc = false;
  }
  vec4 q0 = uWlQ[k];
  bool pane = k < ${T('boards')} && k != ${T('modern')} || k == ${T('leaded')}, low = q0.z < 0.3;
  tAny = k < ${T('meter')} || k == ${T('leaded')};
  tO = vec4(cx - 0.5 * q0.x, y0 + q0.z, cx + 0.5 * q0.x, y0 + q0.z + q0.y);
  tArch = k == ${T('leaded')};
  // (cut by the eaves or by the ground: none)
  if (tAny && (!attic && eaveRel - tO.w < (door || garage ? 0.06 : 0.2) || (!door && !garage && tO.y < max(mix(gA, vGnd.y, tO.x / len), mix(gA, vGnd.y, tO.z / len)) + (low ? -0.05 : 0.25)))) tAny = false;
  bool leaves = tAny && !door && !garage && shut > 0 && shut < 7 && q0.x < 1.28 && q0.x > 0.8 && k != ${T('wide1')} && bw > 2.0 * q0.x + 0.12, closed = false, roller = tAny && !door && !garage && shut == 7 && !tArch;
  float share = float((c3 >> 19) & 15) / 16.0;
  tGap = surr == 0 ? 0.02 : surr == 2 || surr >= 5 ? 0.16 : 0.03;
  tLeaf = vec2(0.0);
  if (leaves) {
    closed = h2 < share;
    tLeaf = closed ? vec2(0.0) : h2 < share + 0.05 ? vec2(1.0, 0.0) : vec2(1.0);
  }
  float half1 = leaves && !closed && tLeaf.y < 0.5 ? 1.0 : 0.0; // (one leaf shut)
  tSill = tAny && !low && !garage && !door;
  tRing = surr == 2 ? 0.12 : surr == 5 ? 0.07 : surr == 6 ? 0.15 : 0.0;
  tHs = tRing > 0.0 && !garage ? 0.018 * fade : 0.0;
  if (tHs == 0.0) tRing = 0.0;
  float pw = 0.5 * (tO.z - tO.x);
  tS0 = vec4(tO.x - tGap - pw, tO.y - 0.015, tO.x - tGap, tO.w + 0.015);
  tS1 = vec4(tO.z + tGap, tO.y - 0.015, tO.z + tGap + pw, tO.w + 0.015);
  tLe = vec4(tO.xy - 0.07, tO.z + 0.07, tO.y);
  tFr = vec4(tO.x - tRing, tO.y, tO.zw + tRing);
  tDeep = closed ? 0.045 : garage ? 0.12 : holy ? 0.3 : lA == ${L('tole')} ? 0.05 : 0.17 + 0.06 * fract(rnd * 7.31);
  tRec = tDeep * fade;
  float down = roller ? (h3 < 0.7 ? 0.0 : h3 < 0.8 ? 0.18 : h3 < 0.86 ? 0.42 : h3 < 0.9 ? 0.7 : h3 < 0.935 ? 1.0 : 0.1) : 0.0;
  // ---- the rays
  float wA = 0.0, wB = 0.0, cA = -1.0, cB = -1.0, litA = 0.0, litB = 0.0;
  vec4 HA = vec4(0.0), HB = vec4(0.0);
#if FC_RAYS > 1
  if (fade > 0.0) {
    for (int i = 0; i < FC_RAYS; i++) {
      vec2 o = i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
      vec4 H = fcTrace(vec2(mu0, mv0) + fcGX * o.x + fcGY * o.y, kv);
      float l = fcLit(H, kv, ks);
      if (cA < 0.0) cA = H.w;
      if (H.w == cA) { HA += H; wA += 1.0; litA += l; }
      else {
        if (cB < 0.0) cB = H.w;
        if (H.w == cB) { HB += H; wB += 1.0; litB += l; }
      }
    }
    HA /= wA;
    HB /= max(wB, 1.0);
    litA /= wA;
    litB /= max(wB, 1.0);
  } else
#endif
  {
    HA = fcTrace(vec2(mu0, mv0), fade > 0.0 ? kv : vec2(1e-3));
    litA = fade > 0.0 ? fcLit(HA, kv, ks) : 1.0;
    wA = 1.0;
  }
  vec3 colAll = vec3(0.0), nAll = vec3(0.0);
  float sunAll = 0.0, skyAll = 0.0;
  vec3 sunL = normalize(S3);
  // (the side of the sun fades, the other one stays damp)
  float south = 0.5 + 0.5 * dot(normalize(vec2(SUN_AT.x, SUN_AT.z)), wlNw.xz);
  bool up0 = split < 0.0 && -split < 1.6;
  vec2 off = vec2(rnd * 17.0, 0.0);
  // ---- what is there: one thing in most pixels, two at an edge
#if FC_RAYS > 1
  for (int pass = 0; pass < 2; pass++) {
    vec4 H = pass == 0 ? HA : HB;
    float share2 = (pass == 0 ? wA : wB) / (wA + wB);
    if (share2 <= 0.0) break;
#else
  {
    // (no loop where there is nothing to repeat: shorter to compile)
    const int pass = 0;
    const float share2 = 1.0;
    vec4 H = HA;
#endif
    float part = mod(H.w, 8.0), mu = H.x, mv = H.y;
    vec3 col = vec3(0.3);
    float glass = 0.0, dirt = 1.0;
    bool wall = part == FC_PART_WALL || part == FC_PART_SIDE || part == FC_PART_OUT;
    int piece = -1, hue = frCol;
    vec2 f = vec2(0.0), sf = vec2(1.0);
    if (part == FC_PART_SHUT) {
      // an open leaf, folded back on the wall: its inner side
      vec4 r = mu < cx ? tS0 : tS1;
      f = (H.xy - r.xy) / (r.zw - r.xy);
      sf = 1.0 / (r.zw - r.xy);
      if (mu < cx) { f.x = 1.0 - f.x; sf.x = -sf.x; }
      piece = ${LEAF} - 1 + shut + (tO.w - tO.y > 1.85 ? ${LEAVES.length} : 0);
      hue = shCol;
    } else if (part == FC_PART_PANE) {
      f = (H.xy - tO.xy) / (tO.zw - tO.xy);
      sf = 1.0 / (tO.zw - tO.xy);
      piece = k;
      if (door) hue = WL_A(c3, 0);
      if (garage) hue = WL_A(c3, 5);
      if (closed || (half1 > 0.5 && f.x > 0.5)) {
        // (shut: their outer side)
        bool mir = f.x > 0.5;
        f.x = f.x * 2.0;
        sf.x *= 2.0;
        if (mir) { f.x = 2.0 - f.x; sf.x = -sf.x; }
        piece = ${LEAF} - 1 + (shut == 2 || shut == 3 ? 6 : shut) + (tO.w - tO.y > 1.85 ? ${LEAVES.length} : 0);
        hue = shCol;
      } else if (down > 0.0 && f.y > 1.0 - down) {
        // a roller shutter
        vec2 z = uWlQ[${T('roll')}].xy, w = (H.xy - vec2(tO.x, tO.w - down * (tO.w - tO.y))) / z;
        piece = ${T('roll')};
        f = fract(w);
        sf = 1.0 / z;
        hue = shCol;
        dirt = 1.0 - 0.5 * smoothstep(0.03, 0.0, (f.y >= 0.0 ? w.y * z.y : 1.0));
      }
      if (tArch) piece = -1;
    } else if (meter && part == FC_PART_WALL && mv < 1.6 && !up0) {
      // beside the door: the box of the electricity meter, that of the letters
      float dc = (float(WL_A(c2, 0)) + 0.5) * bw;
      int bx = mu > dc ? ${T('meter')} : ${T('letter')};
      vec4 z = uWlQ[bx];
      vec2 w = (H.xy - vec2(mu > dc ? dc + 0.72 : dc - 0.72 - z.x, z.z)) / z.xy;
      if (w.x > 0.0 && w.y > 0.0 && w.x < 1.0 && w.y < 1.0) {
        piece = bx;
        f = w;
        sf = 1.0 / z.xy;
        hue = bx == ${T('meter')} ? ${P('pale')} : shCol;
      }
    }
    if (piece >= 0) {
      vec4 t = wlPiece(piece, f, sf);
      bool gl = pane && piece == k;
      float gk = gl ? clamp(1.0 - t.x / 0.62, 0.0, 1.0) : 0.0, v = clamp((t.x - 0.25) / 0.75, 0.0, 1.0);
      v = mix(v * v, 0.8, smoothstep(0.0, 0.3, gk));
      vec3 pt = uWlC[hue] * (0.86 + 0.26 * fract(rnd * 31.0 + (door ? 0.4 : garage ? 0.7 : 0.0)));
      // (the sun and the rain take the colour away)
      pt = mix(pt, vec3(dot(pt, vec3(0.3, 0.55, 0.15))) * 1.12, 0.06 + 0.3 * age * wr.x + 0.14 * south);
      // (old paint comes off by places, that of a new house does not)
      t.y -= max(t.y - 0.5, 0.0) * (1.0 - smoothstep(0.0, 0.3, wr.z + 0.9 * age - 0.95));
      vec3 what = t.y < 0.5 ? mix(vec3(0.14, 0.13, 0.12), pt, t.y * 2.0) : mix(pt, 0.25 * pt + vec3(0.185, 0.152, 0.115), t.y * 2.0 - 1.0);
      col = v * what * (0.86 + 0.28 * wr.x) * dirt;
      fcN = vec3(t.zw * 2.0 - 1.0, 0.0);
      if (sf.x < 0.0) fcN.x = -fcN.x;
      fcN.z = sqrt(max(1.0 - dot(fcN.xy, fcN.xy), 0.06));
      if (door || garage) col *= mix(vec3(0.66, 0.63, 0.58), vec3(1.0), smoothstep(0.0, 0.35, mv - y0 + 0.12 * (wr.z - 0.5)));
      if (gk > 0.0) {
        fcMU = mu;
        fcMV = mv;
        fcGV = f.y;
        glass = gk;
#ifdef FC_NETS
        float kind = fcHash(vec2(fcWid, 5.3));
        if (!door && (kind < 0.22 || (kind < 0.38 && f.y < 0.55))) {
          // net curtains behind the glass
          vec3 fab = fcLin(kind < 0.12 ? vec3(0.93, 0.92, 0.88) : vec3(0.9, 0.86, 0.78));
          float fold = 0.5 + 0.5 * sin(mu * 26.0 + sin(mv * 3.0) + fcWid);
          col = col * (1.0 - gk) + fab * (0.84 + 0.16 * mix(fold, 0.5, smoothstep(0.5, 2.0, fcFW * 26.0))) * 0.6 * gk;
          fcCurt = 1.0;
        } else
#endif
        col = col * (1.0 - gk) + 0.012 * gk;
      }
    } else if (!wall) {
      // leaded glass
      fcMU = mu;
      fcMV = mv;
      glass = 0.45; // (nearly black from outside, behind its lead and its dust)
      col = vec3(0.016);
      fcN = vec3(0.0, 0.0, 1.0);
    } else {
      // ---- masonry: which one, where in its picture, in what colour
      int l = lA;
      vec3 tint = vColor.rgb;
      vec2 p = H.xy + off, sk = vec2(0.0), sq = vec2(0.0); // (a cut stone: which one, where in it)
      vec3 lay = vec3(0.0);
      float g = mv - gnd, ee = min(mu, len - mu), dO = max(tO.x - mu, mu - tO.z), joint = 1e3, tone = 1.0, be = eaveRel + float(int(vWaB.w * 0.0625) >> 4) * 0.05 * min(mu0, len - mu0) - mv, mortar = 0.45; // (be: how far under the roof, along its slope on a gable)
      bool worn = split > 0.0 && lA <= ${L('ancien')} && lB > ${L('ancien')};
      float sp = worn ? split * (0.2 + 1.1 * wr.z) + 0.4 * (wr.x - 0.5) + 0.16 * (wr.w - 0.5) : split - swell; // (what was built is straight)
      bool up = split < 0.0 && mv > -split, foot = split > 0.0 && g < sp, side = part == FC_PART_SIDE, own = true;
      if (up || foot) {
        l = lB;
        tint = uWlC[WL_A(c3, 10)];
        if (foot && lA <= ${L('ancien')} && !worn) tint = mix(tint, vColor.rgb, 0.5);
      }
      if (part == FC_PART_OUT && mv <= tO.y + 0.002) {
        // a sill
        bool wood = lA == ${L('planchesh')} || lA == ${L('planchesv')} || up && split < 0.0;
        l = wood ? ${L('planchesh')} : ${L('lisse')};
        tint = wood ? uWlC[${P('walnut')}] : surr == 1 || surr == 6 ? vec3(0.45, 0.41, 0.34) : uWlC[${P('pale')}];
        p = vec2(mu, H.z + mv) + fcWid;
        own = false;
      } else if (tAny && surr > 0 && !garage && !(up && surr != 5)) {
        // the surround of an opening
        float dx = dO, y = mv - tO.y, dy = mv - tO.w, hgt = tO.w - tO.y;
        float row = floor(y / 0.29), odd = mod(row, 2.0);
        if (surr == 1 && mv > tO.y - 0.01 && (dy < 0.0 ? dx < 0.15 + 0.1 * odd : dy < 0.24 && dx < 0.2)) {
          // blocks one above the other, long and short in turn, and a lintel
          bool lint = dy >= 0.0;
          float th = fract(y / 0.29) * 0.29, wd = 0.15 + 0.1 * odd;
          joint = lint ? min(min(dy, 0.24 - dy), 0.2 - dx) : min(min(th, 0.29 - th), side ? 1e3 : wd - dx);
          l = ${L('taille')};
          sk = vec2(lint ? 40.0 : row + (mu < cx ? 0.0 : 20.0), fcWid);
          sq = lint ? vec2((dx + q0.x) * 0.5 / (q0.x + 0.4), dy) : vec2(mu < cx && !side ? wd - dx : dx, th);
          own = false;
        } else if ((surr == 2 || surr >= 5) && !side && mv > tO.y - 0.01 && max(dx, dy) < (surr == 2 ? 0.12 : surr == 5 ? 0.07 : 0.15)) {
          l = surr == 6 ? ${L('taille')} : ${L('lisse')};
          tint = surr == 6 ? vec3(1.0) : surr == 5 ? uWlC[${P('pale')}] : mix(vColor.rgb, vec3(0.66, 0.63, 0.57), 0.6);
          if (surr == 6) { float th = fract(y / 0.62) * 0.62; sk = vec2(floor(y / 0.62), fcWid); sq = vec2(dx + 0.1, th * 0.53); joint = dy < 0.0 ? min(th, 0.62 - th) : min(dy, 0.4); }
          own = false;
        } else if (surr == 3 && mv > tO.y - 0.01 && (dy < 0.0 ? dx < 0.13 + 0.1 * step(0.5, fract(y / 0.45)) : dy < 0.23 && dx < 0.16)) {
          // brick, those of the lintel on end
          l = ${L('brique')};
          p = dy < 0.0 ? vec2(mu, mv) : vec2(mv - tO.w + 0.02, mu);
          tint = vec3(1.0);
          own = false;
        } else if (surr == 4 && !side && dy >= 0.0 && dy < 0.19 && dx < 0.22) {
          // a beam
          l = ${L('planchesh')};
          p = vec2(mu + fcWid * 3.0, 0.012 + dy * 0.62);
          tint = uWlC[${P('silver')}] * 0.8;
          joint = min(dy, 0.19 - dy) * 0.6;
          own = false;
        }
      }
      if (own && quoin && !side && !up) {
        // the stones of the corners
        float e = ee, row = floor((mv + 40.0) / 0.31), odd = mod(row + (mu < e + 0.01 ? 0.0 : 1.0), 2.0), wd = 0.24 + 0.2 * odd;
        if (e < wd && be > 0.0) {
          float th = fract((mv + 40.0) / 0.31) * 0.31;
          joint = min(min(th, 0.31 - th), wd - e);
          l = ${L('taille')};
          sk = vec2(row + (mu < e + 0.01 ? 0.0 : 50.0), rnd * 71.0);
          sq = vec2(e, th);
          tint = vec3(0.0);
          own = false;
        }
      }
      float rim = 0.0, lime = -1.0; // (lime: where the plaster has come off, 1 beside what is left of it)
      if (own && flaky && !up && l <= ${L('ancien')} && !side) {
        // the plaster has come off near the ground, under the eaves, at the
        // corners, seldom elsewhere: the stones behind it
        float fa = 1.0 - (0.02 + 0.2 * age) * (1.6 * smoothstep(1.8, 0.1, g) + 0.35 * smoothstep(0.7, 0.0, be) + 0.2 * smoothstep(0.7, 0.0, ee)), dz = wr.z - fa;
        if (dz > 0.0) { l = lB; tint = mix(uWlC[WL_A(c3, 10)], vColor.rgb, 0.45); lime = smoothstep(0.05, 0.0, dz); rim = -0.24 * smoothstep(0.016, 0.0, dz); }
        else rim = 0.14 * smoothstep(-0.012, 0.0, dz);
      }
      if (worn && own && !side) rim += foot ? -0.45 * smoothstep(0.035, 0.0, sp - g) : 0.14 * smoothstep(-0.018, 0.0, sp - g);
      if (l == ${L('colombage')}) p = vec2(mu / bw * 3.2, mv / fh * 3.0);
      else if (l == ${L('taille')}) {
        // (each course is another one of the picture, begun at another place)
        if (own) sk = vec2(floor(H.y / 0.38), rnd * 71.0);
        float id = fcHash(sk);
        if (own) p = H.xy + vec2(id * 13.7, (floor(id * 5.0) - sk.x) * 0.38);
        else {
          p = wlStone(id, sq);
          if (surr != 6 || tint.r == 0.0) tint = vec3(0.9 + 0.16 * fract(id * 13.0));
        }
      }
      // (another place of the picture here and there: it is not seen again)
      // (with a ragged border: a mixture of both was a line of dots)
      if (uWlM[l].z > 0.5 && wr.x + (wr.w - 0.5) * 0.14 > 0.5) p += vec2(0.43, 0.71) / uWlM[l].xy;
      // ---- what lies on the ground climbs on its foot: more here, less there,
      // with a ragged edge
      float wide = sin(0.28 * wa + rnd * 40.0 + 1.7 * sin(mv * 0.7 + rnd * 17.0 + 0.6 * wb)), ends = smoothstep(0.3, 2.6, ee), lift = 0.0, bank = 0.0, blade = 0.5, high = 0.0;
      int lies = int(vBld.w * 0.0625);
      bool low1 = part == FC_PART_WALL && g < 1.4, grit = false;
      if (low1) {
        float a = 0.5 + 0.5 * sin(wa + 1.9 * sin(wb)), near = 1.0 - smoothstep(0.004, 0.014, fcFW);
        float a1 = 0.5 + 0.5 * sin(0.22 * wa + 1.6 * sin(0.27 * wb + 2.0));
        // (how high the dirt goes: over some metres, over some tens of
        // centimetres; more at the corners and under the sills; the same on
        // both sides of an edge)
        float wz = (wr.z - 0.5) * (0.2 + 0.8 * ends), wx = mix(0.5, wr.x, 0.3 + 0.7 * ends);
        high = 0.13 + 0.62 * a1 * (0.3 + 0.7 * a) + 0.34 * wz + 0.2 * (wr.w - 0.5) + 0.18 * exp(-ee / 0.5);
        if (tSill) high += 0.15 * smoothstep(0.12, -0.12, dO);
        high = clamp(high, 0.05, 0.76);
        lift = max(0.015 + 0.2 * a * a * (0.4 + 1.2 * a1) * (0.3 + 1.4 * wx) + 0.2 * wz * (0.3 + a) + 0.12 * (wr.w - 0.5) + 0.02 * (grain - 0.5), 0.006 + 0.03 * wr.w);
        // (not where people walk)
        if (door || garage) lift -= 0.2 * (1.0 - smoothstep(0.05, 0.75, dO));
        // (grass: its blades)
        if (lies == 0) { blade = mix(0.5, fcHash(vec2(floor(mu * 70.0 + g * 60.0 * (wr.x - 0.5)), rnd * 91.0)), near * ends); lift += (0.03 + 0.13 * (blade - 0.5)) * ends; }
        bank = smoothstep(0.012 + fcFW, -0.012 - fcFW, g - lift);
        // (its colour, at the edges that of the dust; its grain, from near)
        lay = mix(uWlF[4], uWlF[max(lies, 1)], ends);
        grit = bank > 0.5 && fcFW < 0.03 && lies > 0;
        if (grit) { l = ${L('gravier')}; tint = lay * 1.3; p = vec2(mu, mv) + rnd * 7.0; joint = 1e3; rim = 0.0; }
      }
      if (l == ${PLAIN}) { col = tint; fcN = vec3(0.0, 0.0, 1.0); }
      else {
        col = wlTile(l, p, fcGX, fcGY) * tint;
        fcN = wlN;
        if (l >= ${L('pierre')} && l <= ${L('moellon')}) {
          // (rough stones: from some distance their relief was only a ripple, the same all over the
          // wall. What is seen there is the tone of each stone, and the dark joint around it)
          float f9 = smoothstep(0.006, 0.022, fcFW), row9 = floor((mv + 0.05 * sin(mu * 2.3 + rnd * 9.0) + 40.0) / 0.27);
          fcN = normalize(vec3(fcN.xy * (1.0 - 0.68 * f9), fcN.z));
          float at9 = mu / 0.52 + 7.3 * fcHash(vec2(row9, rnd * 37.0)), h9 = fcHash(vec2(floor(at9 + 0.22 * sin(at9 * 2.1)), row9 + rnd * 19.0));
          col *= (1.0 + 1.1 * f9 * (wlK - 0.5)) * (1.0 + f9 * (0.36 * h9 - 0.18));
        }
      }
      if (joint < 1e2) {
        float w = max(fcFW, 0.004);
        col *= 1.0 - mortar * (1.0 - smoothstep(0.003, 0.006 + w, joint)) * min(1.0, 0.012 / w);
      }
      col *= 1.0 + rim;
      if (split > 0.0 && !worn && !side && part == FC_PART_WALL) {
        // a foot that was built stands out: light on its edge, a thin shade
        // under it, dust above; under planks or beams it lies in their shade
        float d = g - sp, w = max(fcFW, 0.006);
        if (lA <= ${L('ancien')}) {
          float lip = fcBand(d, w, -0.035, 0.0);
          col *= (1.0 + 0.3 * lip * (1.0 - 0.7 * wr.w)) * (1.0 - 0.34 * fcBand(d, w, -0.065, -0.035)) * (1.0 - 0.34 * wr.w * step(0.0, d) * exp(-max(d, 0.0) / 0.07));
          fcN = mix(fcN, vec3(0.0, 0.8, 0.6), 0.9 * lip);
        } else col *= 1.0 - 0.5 * step(d, 0.0) * exp(min(d, 0.0) / 0.1);
      }
      if (split < 0.0 && !up) col *= 1.0 - 0.4 * smoothstep(0.22, 0.0, -split - mv);
      // ---- the years: mottled, streaks under the eaves and the sills, damp
      // and splashes at the foot, some moss there
      // (over a few metres too)
      col *= 0.84 + 0.32 * wr.x + 0.05 * wide;
      if (own && l < ${L('ancien')}) {
        // (plaster: done again by places, a little paler or darker, and washed
        // by the rain)
        float m1 = wr.z + 0.3 * (wr.w - 0.5), o1 = 0.45 + 0.55 * age;
        col *= 1.0 + o1 * (0.085 * smoothstep(0.54, 0.62, m1) - 0.1 * smoothstep(0.46, 0.36, m1)) - o1 * 0.22 * smoothstep(0.35, 0.75, wr.y);
      }
      // (bare stone: greyed by the weather here, less so there)
      if (lime >= 0.0) col = mix(col, vColor.rgb * (0.5 + 0.2 * wr.w), 0.25 + 0.45 * lime);
      else if (l >= ${L('pierre')} && l <= ${L('taille')}) col = mix(col, vec3(0.8, 0.83, 0.84) * dot(col, vec3(0.3, 0.6, 0.1)), smoothstep(0.1, 1.1, 0.6 * wr.z + 0.3 + 0.35 * wide) * (0.35 + 0.5 * age));
      if (part == FC_PART_WALL) {
        float st = wr.y, old = 0.35 + 0.65 * age;
        col *= 1.0 - old * (gableSide < 0.5 ? 0.42 : 0.75) * st * smoothstep(gableSide < 0.5 ? 2.6 : 4.0, 0.0, be) - 0.16 * smoothstep(0.5, 0.0, be);
        if (own && l < ${L('ancien')} && age > 0.15) {
          // (a wide wall of plaster is never even: mended by places, each time in
          // another tone; and the line of a floor shows through it)
          vec2 q1 = vec2(mu + rnd * 23.0, mv + 0.7 * wkey) / vec2(4.6, 3.4), c1 = floor(q1);
          float h1 = fcHash(c1 + rnd * 71.0), h4 = fract(h1 * 41.7), h5 = fract(h1 * 173.3);
          vec2 e1 = abs((q1 - c1 - vec2(0.36 + 0.28 * h4, 0.34 + 0.3 * h5)) * vec2(4.6, 3.4)) - vec2(0.45 + 0.9 * h5, 0.35 + 0.6 * h4) + 0.22 * vec2(wr.x - 0.5, wr.z - 0.5) + 0.07 * (wr.w - 0.5);
          float in1 = smoothstep(0.02 + fcFW, -0.02 - fcFW, max(e1.x, e1.y)) * step(h1, 0.5);
          col *= 1.0 + old * in1 * (h5 < 0.6 ? 0.13 : -0.13) * (0.7 + 0.6 * h4);
          float f1 = abs(fract(mv / fh + 0.5) - 0.5) * fh;
          col *= 1.0 - old * 0.11 * smoothstep(0.35, 0.65, wr.x + 0.3 * wide) * smoothstep(0.035 + fcFW, 0.0, f1) * step(1.0, mv) * step(0.6, be);
        }
        if (tSill && mv < tO.y) {
          float d = tO.y - 0.07 - mv, ex = max(tO.x - 0.06 - mu, mu - tO.z - 0.06);
          col *= 1.0 - old * (0.16 + 0.7 * st) * exp(-max(d, 0.0) / 0.45) * smoothstep(0.03, -0.03, ex);
        }
        if (low1) {
          // its foot: the damp and the splashes, higher and darker to the north,
          // some moss, the dust of the ground, then the ground itself
          vec3 dirt = lay * (0.48 + 0.4 * wr.w), soil = dirt;
          if (lies == 0) soil = mix(dirt, mix(vec3(0.04, 0.047, 0.02), vec3(0.15, 0.16, 0.065), clamp(g / 0.2, 0.0, 1.0)) * (0.65 + 0.7 * blade), ends);
          float damp = 0.97 + (0.28 - 0.55 * south) * ends, q = clamp(1.0 - g / ((1.4 + 0.35 * damp) * high + 0.12), 0.0, 1.0);
          col *= mix(vec3(1.0), vec3(0.68, 0.67, 0.64), smoothstep(0.0, 0.8, q) * (0.5 + 0.4 * age));
          float gm = smoothstep(1.0 - 0.42 * age * damp * smoothstep(0.6, 0.0, g), 1.04, wr.w + 0.3 * (0.5 - wlK)) * smoothstep(0.75, 0.4, g);
          col = mix(col, vec3(0.095, 0.1, 0.055), gm * 0.62);
          // (some runs: two or three together, long or short, thinner and paler
          // at their top; hardly seen on a pale wall)
          float hr = fcHash(vec2(floor(mu * 11.0), rnd * 53.0)), rise = g / (0.12 + 0.95 * hr * hr);
          float run = smoothstep(0.6, 0.97, 0.5 + 0.5 * sin(1.07 * wa + rnd * 31.0 + 2.4 * sin(1.2 * wb))) * smoothstep(0.06 + 0.16 * rise, 0.26 + 0.16 * rise, wr.y) * (1.0 - smoothstep(0.1, 1.0, rise));
          col = mix(col, vec3(0.095, 0.088, 0.074), run * 0.5 * (1.0 - 0.5 * smoothstep(0.54, 0.66, dot(vColor.rgb, vec3(0.3, 0.6, 0.1)))));
          float up = max(g - lift, 0.0), dust = (0.4 + 0.5 * wr.w) * (1.5 - wlK) * exp(-up / (0.04 + 0.3 * high)) + 0.5 * q * q * (0.6 + 0.8 * wr.w);
          col = mix(col, dirt, min(dust, 0.9) * (1.0 - bank));
          col = mix(col, soil, grit ? 0.35 : bank);
          // (it sees half of the sky only, less and less of it down there)
          col *= 1.0 - 0.32 * exp(-max(g, 0.0) / 0.55) - 0.16 * exp(-max(g, 0.0) / 0.09);
          fcN = mix(fcN, vec3(0.0, 0.55, 0.83), 0.85 * smoothstep(0.6, 1.0, bank));
        }
      }
    }
    // the sides of what stands out or lies in: they face another way
    if (H.w >= 16.0) fcN = normalize(vec3(fcN.x * 0.3, kv.y > 0.0 ? -1.0 : 1.0, fcN.y * 0.3));
    else if (H.w >= 8.0) fcN = normalize(vec3(kv.x > 0.0 ? -1.0 : 1.0, fcN.y * 0.3, fcN.x * 0.3));
    float lit = pass == 0 ? litA : litB, sky = fcSkyAt(H);
    if (part == FC_PART_SIDE) col *= 0.92;
    colAll += share2 * col;
    nAll += share2 * fcN;
    fcGlass += share2 * glass;
    // (each thing in this pixel faces the sun its own way)
    sunAll += share2 * lit * max(dot(fcN, sunL), 0.0);
    skyAll += share2 * sky;
  }
  fcN = normalize(nAll + vec3(0.0, 0.0, 1e-4));
  if (tAny) fcHole = tArch ? vec4(tO.xyz, tO.w + 0.5 * (tO.z - tO.x)) : tO;
  fcDeep = tAny ? tDeep + tHs : 0.0;
  if (tAny && !closed && !onBalc && !door && !garage && cell.y > 0.5 && q0.z < 0.62) {
    // a guard rail in front of a window near the floor, and its shadow
    vec2 px = abs(fcGX) + abs(fcGY) + 1e-4;
    float rl = fcRail(vec2(mu0, mv0) - kv * 0.03, px);
    if (HA.z > -0.01) sunAll *= 1.0 - fcRail(HA.xy + ks * (HA.z + 0.03), px);
    colAll = mix(colAll, vec3(0.022, 0.023, 0.025), rl);
    fcGlass *= 1.0 - rl;
    sunAll = mix(sunAll, max(dot(fcN, sunL), 0.02), rl);
    skyAll = mix(skyAll, 1.0, rl);
  }
#ifndef USE_SHADOWMAP
  if (balc > 0.5) sunAll *= wlDeck(vec2(mu0, mv0), ks, int(vWaB.w * 0.5) & 7, bw, fh, len, eaveRel);
#endif
  // ---- what hangs over it: the balconies, the edge of the roof
  if (balc > 0.5) skyAll *= wlHung(vec2(mu0, mv0), int(vWaB.w * 0.5) & 7, bw, fh, len, eaveRel);
  int hung = int(vWaB.w * 0.0625);
  float out1 = float(hung & 15) * 0.1;
  if (out1 > 0.0) {
    float h = eaveRel - 0.04 + float(hung >> 4) * 0.05 * min(mu0, len - mu0) - mv0;
    skyAll *= wlUnder(h, out1);
    // (its line of shade in the sun: as far as one sees the house)
    // (not where it comes along the wall: there the roof ends before)
    sunAll *= mix(1.0, smoothstep(-0.5, 0.5, (h - out1 * ks.y) / (0.05 + fcFW)), smoothstep(0.12, 0.3, dot(SUN_AT, wlNw)));
  }
  sunAll = min(sunAll / max(dot(fcN, sunL), 0.02), 3.0);
  fcSun = sunAll;
  fcSky = skyAll;
  diffuseColor.rgb = colAll;
}
`;

// Half of what a wall sees in the shade is not the sky but the street and the
// houses opposite, which are warm: the colour of that light (green: 1), and
// what is missing for it in the light of the sky, whatever it is (light.js).
const STREET = [0.97, 0.985, 1.09];
function streetLight() {
  const left = shadeLeft(1, new THREE.Color()), sky = ['r', 'g', 'b'].map((q) => (SUN_COLOR[q] * left[q]) / (1 - left[q]));
  return `vec3(${STREET.map((v, i) => ((v * sky[1]) / sky[i]).toFixed(3)).join(', ')})`;
}
// (a wall that turns its back on the sun: no stone, no side of a window that
// would face it is lit)
const light = () => `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= fcSun * smoothstep(0.0, 0.06, dot(SUN_AT, wlNw));
  reflectedLight.indirectDiffuse *= ${streetLight()};
  {
    // (what faces down is lit by the street, and a street is grey)
    float down = clamp(-inverseTransformDirection(normal, viewMatrix).y, 0.0, 1.0);
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.55, 0.15))) * (0.4 + 0.6 * diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)), 1e-3)), 0.8 * down) * fcSky;
  }`;

/** The one material of all the fronts but the shops. pars (before main) and
 * glass (at the end): the parts that light the panes and show the rooms,
 * uniforms: what they read. (Curtains: drawn here if the glass asks for them.) */
export function makeWallMaterial(withCloudShadow, { pars = '', glass, uniforms }) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const u = { ...looks(), uWlT: { value: wallPictures() }, uWlP: { value: piecePictures() }, uWlF: { value: feetColours() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, u);
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vBld = aBld;\n  vWal = aWal;\n  vWaB = aWaB;\n  vGnd = aGnd;\n  vFUv = uv;');
    sh.fragmentShader = `#define FC_RAYS ${photoLevel().rays}\n` + (glass.includes('fcCurt') ? '#define FC_NETS\n' : '') + LOOK_GLSL + HEAD + DEPTH +
      sh.fragmentShader
        .replace('void main() {', pars + 'void main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + BODY())
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mat3(viewMatrix) * (wlTw * fcN.x + vec3(0.0, fcN.y, 0.0) + wlNw * fcN.z));')
        .replace('#include <lights_fragment_end>', light())
        .replace('#include <opaque_fragment>', glass + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'walls-1';
  return withCloudShadow(mat, 'w0');
}

// ---------------------------------------------------------------- roofs ---
// aRoof: the material (31: none, the colour alone), the random of the house,
// how much moss, 1 for a ridge (its tiles one after the other).
const ROOF_BODY = `
vec3 rfN = vec3(0.0, 0.0, 1.0);
{
  fcGX = dFdx(vRUv);
  fcGY = dFdy(vRUv);
  float fw = abs(fcGX.x) + abs(fcGY.x) + abs(fcGX.y) + abs(fcGY.y);
  int l = int(vRoof.x + 0.5);
  vec4 wr = textureGrad(uWlT, vec3(vRUv.yx * vec2(1.0, -1.0) * 0.11 + vRoof.y * vec2(7.0, 5.0), ${WEAR}.0), fcGX.yx * 0.11, fcGY.yx * 0.11);
  vec3 col = diffuseColor.rgb;
  if (l < ${PLAIN}) {
    vec2 p = vec2(vRUv.x + vRoof.y * 13.0, -vRUv.y);
    if (uWlM[l].z > 0.5 && wr.x + (wlGrain() - 0.5) * 0.05 > 0.5) p += vec2(0.43, 0.71) / uWlM[l].xy;
    col *= wlTile(l, p, fcGX * vec2(1.0, -1.0), fcGY * vec2(1.0, -1.0));
    rfN = vec3(wlN.x, -wlN.y, wlN.z);
    // some tiles changed, some darker than others
    float old = vRoof.z;
    col *= 0.76 + 0.48 * wr.x;
    // (moss begins in the joints and on the edges of the tiles)
    float ms = smoothstep(1.0 - 0.6 * old, 1.12 - 0.3 * old, wr.w + 0.55 * (0.5 - wlK)) * 0.7;
    col = mix(col, vec3(0.105, 0.108, 0.058) * (0.55 + 0.9 * wlK), ms);
    float li = smoothstep(0.93 - 0.1 * old, 0.97, wr.z) * 0.4 * old;
    col = mix(col, vec3(0.3, 0.29, 0.24), li);
    col *= 1.0 - 0.3 * old * wr.y;
  } else {
    col *= 0.86 + 0.28 * wr.x;
    if (vRoof.w > 1.5) {
      // a window in the slope: its frame, the sky in its pane
      vec2 e = min(vRUv, 1.0 - vRUv) * vec2(0.78, 1.12);
      col = mix(vec3(0.075, 0.077, 0.08), mix(vec3(0.17, 0.215, 0.26), vec3(0.08, 0.1, 0.12), vRUv.y), smoothstep(0.055, 0.065, min(e.x, e.y)));
    } else if (vRoof.w > 0.5) {
      // the tiles of the ridge
      float t = fract(vRUv.x / 0.38);
      col *= (0.8 + 0.4 * wr.z) * (1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.05 + fw, min(t, 1.0 - t))) * min(1.0, 0.05 / fw)) * (0.86 + 0.18 * t);
    }
  }
  diffuseColor.rgb = col;
}`;
const ROOF_NORMAL = `{
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * fcGX.x + q0p * fcGY.x, B = q1p * fcGX.y + q0p * fcGY.y;
  float dt = max(dot(T, T), dot(B, B)), sc = dt > 0.0 ? faceDirection * inversesqrt(dt) : 0.0;
  vec3 nn = T * (rfN.x * sc) + B * (rfN.y * sc) + normal * rfN.z;
  float nl = dot(nn, nn);
  if (nl > 1e-6 && nl < 1e6) normal = nn * inversesqrt(nl);
}`;
export function makeRoofMaterial(withCloudShadow) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const { uWlM, uWlO, uWlA, uWlB } = looks(), u = { uWlM, uWlO, uWlA, uWlB, uWlT: { value: wallPictures() } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'attribute vec4 aRoof;\nflat varying vec4 vRoof;\nvarying vec2 vRUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vRoof = aRoof;\n  vRUv = uv;');
    sh.fragmentShader = 'flat varying vec4 vRoof;\nvarying vec2 vRUv;\n' + LOOK_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + ROOF_BODY)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + ROOF_NORMAL);
  };
  mat.customProgramCacheKey = () => 'roofs-1';
  return withCloudShadow(mat, 'r');
}

/** Gives the pictures back (they are loaded again for the next landscape). */
export function forgetWalls() {
  for (const [k, t] of kept) {
    t.dispose();
    cache.delete(k);
  }
  kept.clear();
}

// ------------------------------------------------- the same choices here ---
const fract = (x) => x - Math.floor(x);
// The number the shader gives to a window: under some value it is left out,
// under another its shutters are closed. c, f: its column and its floor; key
// and b: the numbers of the wall (out of 4096) and of the building (65536).
function windowHash(c, f, key, b) {
  let h = (Math.imul(c, 374761393) + Math.imul(f, 668265263) + Math.imul(key, 1103515245) + Math.imul(b, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2654435761);
  return ((h ^ (h >>> 16)) & 65535) / 65536;
}
/** What the shader draws in the bay c of the floor f: null, or its opening
 * [x0, y0, x1, y1] (from the start of the wall and from the ground floor),
 * down to the floor or not, its shutters closed or not. */
export function opening(w, c, f) {
  const h = windowHash(c, f, w.key, w.bNum), col = windowHash(c, 77, w.key, w.bNum), left = (w.held && f < (w.held[c] || 0) ? w.was : w.blank) / 16, k0 = w.look;
  if (f === 0 && (c === w.door || c === w.garage)) return null;
  const bal = w.balc && f > 0 && (c & 1) === 0;
  let k = bal ? k0.floorDoor : col < left * 0.85 || h < left * 0.15 ? NONE : col > 0.93 || h > 0.97 ? k0.smallOne : f < 1 ? k0.main : k0.above;
  if (k === thing('patio') && (w.bw < 2.85 || f > 0)) k = thing('pvc');
  if (k === NONE) return null;
  const s = SIZES[k], cx = (c + 0.5) * w.bw, y0 = f * w.fh + s.y;
  if (w.eaveRel - y0 - s.h < 0.2) return null;
  if (y0 < Math.max(w.g0, w.g1) + (s.y < 0.3 ? -0.05 : 0.25)) return null;
  const leaves = k0.shut > 0 && k0.shut < 7 && s.w < 1.28 && s.w > 0.8 && w.bw > 2 * s.w + 0.12;
  return { x0: cx - s.w / 2, x1: cx + s.w / 2, y0, y1: y0 + s.h, low: s.y < 0.3, sill: s.y >= 0.3, bal, closed: leaves && fract(h * 61.7) < w.closed / 16 + 0.05 };
}
export const sizeOf = (k) => SIZES[k];
