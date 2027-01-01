// The animals of the meadows: cows and sheep behind the edge of the fields, marmots
// near their burrows high up, birds of prey over the mountains. All of our own design,
// modelled in tools/blender/animals: each one is a single closed skin that bends over
// its bones, at three or four levels.
//
//   await preloadAnimals();                       once, before the world is built
//   const all = new Animals(scene, { field, shadows, quality });
//   all.addTile(tile, { pixels, P, trunks, photo });   removeTile(tile)
//   all.update(dt, time, rider);                  once per picture: what they do
//   all.show(camera);                             before the landscape is drawn from there
//
// Where they are is drawn from the place itself: the same meadow always has the same
// herd. Nothing here ever reaches the ride nor the trainer: they are only looked at.
//
// All of them are ONE object: its points say which point of which shape they are, and
// of which animal (a list written again when another one comes in sight or gets
// closer). The shapes lie in a texture that never changes; another one holds, for each
// animal in sight, where its bones are and the colours of its coat.
import * as THREE from 'three';
import { patch, casting } from './warmup.js';
import { withCloudShadow } from './weather.js';
import { SUN_DIR } from './light.js';
import { DAY } from './day.js';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';
import { forestScore } from './geodata.js';
import { drawnGround } from './pavement.js';
import { mulberry32 } from './noise.js';

// ------------------------------------------------------------- the shapes ---
const WIDE = 1024; // (points: two texels each)
const LOW = 2.5; // (m) what is added to each measure, to have no sign
let LIB = null, loading = null, wanted = () => true, alive = 0;

// (the choice of the rider, asked for at each start of a 3D)
export const askAnimals = (f) => (wanted = f);
export const haveAnimals = () => !!LIB;

export function preloadAnimals() {
  if (!wanted()) return alive || (LIB = loading = null), Promise.resolve(false);
  loading ??= (async () => {
    const glb = (await import('../../../../assets/models/animals/animals.glb')).default; // (a file of its own, see build-renderer.mjs)
    LIB = await read(glb);
    return true;
  })().catch((e) => {
    console.warn('Animals not loaded:', e && e.message);
    loading = null;
    return false;
  });
  return loading;
}

// (see tools/blender/animals/export.py: each list as the steps from one number to the next)
async function read(glb) {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), h = v.getUint32(12, true), { extras: { unit, size, shapes }, buffers } = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + h)));
  const packed = glb.subarray(28 + h, 28 + h + buffers[0].byteLength), raw = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  let o = 0;
  const list = (Type, n, width) => {
    const s = new Type(raw.slice(o, (o += n * width * Type.BYTES_PER_ELEMENT))), out = new Type(n * width);
    for (let k = 0; k < width; k++) for (let i = 0, a = 0; i < n; i++) out[i * width + k] = a += s[k * n + i];
    return out;
  };
  const total = shapes.reduce((s, K) => s + K.levels.reduce((a, l) => a + l.n, 0), 0);
  const T = new Uint32Array(WIDE * Math.ceil((total * 2) / WIDE) * 4);
  let first = 0;
  const kinds = {};
  for (const K of shapes) {
    K.levels = K.levels.map(({ n, t }) => {
      const p = list(Int16Array, n, 3), I = list(Int16Array, t, 3), nor = list(Uint8Array, n, 2), m = list(Uint8Array, n, 9), b = list(Uint8Array, n, 3), w = list(Uint8Array, n, 2);
      for (let i = 0; i < n; i++) {
        const at = (first + i) * 8, [x, y, z] = [0, 1, 2].map((k) => Math.round((p[i * 3 + k] / unit + LOW) * 12000)), M = i * 9;
        T[at] = (x | (y << 16)) >>> 0;
        T[at + 1] = (z | (nor[i * 2] << 16) | (nor[i * 2 + 1] << 24)) >>> 0;
        T[at + 2] = (m[M] | (m[M + 1] << 8) | (m[M + 2] << 16) | (m[M + 3] << 24)) >>> 0; // (a colour of its own, how much is coat)
        T[at + 3] = (m[M + 4] | (m[M + 5] << 8) | (m[M + 6] << 16) | (m[M + 7] << 24)) >>> 0; // (open to the sky, dark points, pale places, patches)
        T[at + 4] = (m[M + 8] | (b[i * 3] << 8) | (b[i * 3 + 1] << 16) | (b[i * 3 + 2] << 24)) >>> 0; // (other patches, or wool; three bones)
        T[at + 5] = w[i * 2] | (w[i * 2 + 1] << 8);
      }
      const L = { first, n, I };
      first += n;
      return L;
    });
    kinds[K.name] = K;
  }
  // the hair, the wool, soft blotches
  const px = new Uint8Array(size * size * 4).fill(255), d = new Uint8Array(raw, o, size * size * 3);
  for (let c = 0; c < 3; c++) for (let j = 0; j < size; j++) for (let i = 0, a = 0; i < size; i++) px[(j * size + i) * 4 + c] = a = (a + d[(c * size + j) * size + i]) & 255;
  return { kinds, points: T, px, size };
}

// ----------------------------------------------------------- the material ---
// The places in the row of an animal: its bones (three texels each), then these.
const BONES = 21, COAT = BONES * 3, SPOT = COAT + 5, ROW = SPOT + 5;
const HEAD = `
uniform highp usampler2D uShape;
uniform highp sampler2D uPose;
uniform vec2 uAway;
vec4 ofRow(int k) { return texelFetch(uPose, ivec2(k, int(position.y)), 0); }
uvec4 beastA, beastB;
vec4 four(uint v) { return vec4(v & 255u, (v >> 8u) & 255u, (v >> 16u) & 255u, v >> 24u) / 255.0; }
void beast(float into, out vec3 rest, out vec3 at, out vec3 nor) {
  int id = int(position.x) * 2;
  ivec2 c = ivec2(id & ${WIDE - 1}, id >> ${Math.log2(WIDE)});
  beastA = texelFetch(uShape, c, 0);
  beastB = texelFetch(uShape, c + ivec2(1, 0), 0);
  rest = vec3(beastA.x & 65535u, beastA.x >> 16u, beastA.y & 65535u) / 12000.0 - ${LOW.toFixed(1)};
  vec3 n = vec3(vec2((beastA.y >> 16u) & 255u, beastA.y >> 24u) / 127.5 - 1.0, 0.0);
  n.z = 1.0 - abs(n.x) - abs(n.y);
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  n = normalize(n);
  int a = int((beastB.x >> 8u) & 255u) * 3, b = int((beastB.x >> 16u) & 255u) * 3, d = int(beastB.x >> 24u) * 3;
  vec2 w = vec2(beastB.y & 255u, beastB.y >> 8u) / 255.0;
  float v = max(0.0, 1.0 - w.x - w.y);
  vec4 r0 = ofRow(a) * w.x + ofRow(b) * w.y + ofRow(d) * v, r1 = ofRow(a + 1) * w.x + ofRow(b + 1) * w.y + ofRow(d + 1) * v, r2 = ofRow(a + 2) * w.x + ofRow(b + 2) * w.y + ofRow(d + 2) * v;
  vec4 p = vec4(rest + n * into, 1.0);
  at = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
  nor = vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n));
}
`;
const swap = (s, pairs) => {
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error('animals: no ' + a);
    s = s.replace(a, b);
  }
  return s;
};

// uWet: how wet they are; uCast: 1 where no map draws their shadow
const U = { uShape: { value: null }, uPose: { value: null }, uHair: { value: null }, uWet: { value: 0 }, uCast: { value: 0 }, uAway: { value: new THREE.Vector2() } };
export const soakAnimals = (wet) => (U.uWet.value = wet);

// Two materials, one program (as the cars have): the bodies; the soft shade under
// them, that only darkens the ground.
function material(name, how) {
  const m = new THREE.MeshLambertMaterial({ blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...how });
  m.name = name;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    const V = 'varying vec4 vCoat;\nvarying vec4 vOwn;\nvarying vec4 vPale;\nvarying vec4 vRest;\n';
    sh.vertexShader = V + swap(sh.vertexShader, [
      ['#include <common>', '#include <common>' + HEAD],
      ['#include <beginnormal_vertex>', `
  vec3 objectNormal = vec3(0.0, 1.0, 0.0), beastAt;
  if (position.z < 0.5) {
    beast(0.0, vRest.xyz, beastAt, objectNormal);
    vec4 A = ofRow(${COAT}), B = ofRow(${COAT + 1}), C = ofRow(${COAT + 2}), D = ofRow(${COAT + 3}), own = four(beastA.z), how = four(beastA.w);
    vec2 p = vec2(how.w, float(beastB.x & 255u) / 255.0) * 1.5 - 0.25;
    vRest.w = vRest.y < 0.6 * D.w || (C.w < 0.5 && vRest.x > 0.62) ? -1.0 : C.w * p.y; // (less than 0: feet, head; no snow stays there)
    vec3 soil = mix(vec3(0.50, 0.42, 0.31), vec3(1.0), smoothstep(0.0, 1.1, vRest.y / D.w + (C.w > 0.5 ? 0.4 : 0.9 * (p.y - 0.3)))) * (1.0 + (1.0 - C.w) * 0.28 * (mix(p.y, p.x, C.z) - 0.5));
    vCoat = vec4(mix(A.rgb, B.rgb, clamp(how.y * A.w, 0.0, 1.0)) * soil, how.z * B.w + (dot(p - 0.5, vec2(cos(C.z * 6.283), sin(C.z * 6.283)))) * C.x * (1.0 - 0.75 * how.z) + C.y);
    vOwn = vec4(own.rgb * own.rgb, own.a);
    vPale = vec4(D.rgb * soil, how.x);
  } else {
    // (a grid of 4 by 4 points laid on the ground)
    int k = int(position.x);
    vec4 S = ofRow(${COAT + 4}), F = ofRow(${SPOT} + (k >> 2)), M = ofRow(${SPOT + 4});
    vec2 g = vec2(float(k & 3), float(k >> 2)) / 1.5 - 1.0, q = g * S.xy, f = M.zw;
    beastAt = vec3(M.x + f.x * q.x - f.y * q.y, F[k & 3], M.y + f.y * q.x + f.x * q.y);
    vRest = vec4(g, 0.0, 0.0);
    vPale = vec4(q, S.zw);
    vCoat = vec4(dot(uAway, f), dot(uAway, vec2(-f.y, f.x)), 0.0, 0.0);
    vOwn = vec4(0.0, 0.0, 0.0, -2.0); // (tells it from a body)
  }`],
      ['#include <begin_vertex>', 'vec3 transformed = beastAt;'],
    ]);
    sh.fragmentShader = 'uniform sampler2D uHair;\nuniform float uWet;\nuniform float uCast;\n' + V + swap(sh.fragmentShader, [
      ['#include <map_fragment>', `
  if (vOwn.a > -0.5) {
    // (the hair laid on the side that a point is turned to)
    vec3 px = dFdx(vRest.xyz), py = dFdy(vRest.xyz), way = abs(cross(px, py));
    bool side = way.z > way.x && way.z > way.y, top = way.y > way.x;
    vec2 at = side ? vRest.xy : top ? vRest.xz : vRest.zy, dx = side ? px.xy : top ? px.xz : px.zy, dy = side ? py.xy : top ? py.xz : py.zy;
    float wool = clamp(vRest.w, 0.0, 1.0);
    vec2 many = wool > 0.5 ? vec2(3.0) : side || top ? vec2(1.3, 3.1) : vec2(3.1, 1.3); // (short hair lies along the body, and down in front)
    vec3 on = textureGrad(uHair, at * many, dx * many, dy * many).rgb - 0.5;
    float hair = mix(on.r, on.g, wool), edge = vCoat.a + on.b * 0.16, pale = smoothstep(-0.09, 0.09, edge + on.r * 0.3 * smoothstep(0.2, 0.05, abs(edge)));
    vec3 coat = mix(vCoat.rgb, vPale.rgb, pale) * (1.0 + hair * mix(0.8, 1.0, wool) + on.b * mix(0.3, 0.16, wool));
    diffuseColor.rgb = mix(vOwn.rgb, coat, vOwn.a) * mix(0.36, 1.0, vPale.a) * (1.0 - uWet * mix(0.38, 0.24, wool));
  } else diffuseColor.rgb = vec3(1.0);`],
      ['#include <opaque_fragment>', `
  float beastSky = dot(reflectedLight.indirectDiffuse, vec3(0.33)), beastSun = dot(reflectedLight.directDiffuse, vec3(0.33));
  #include <opaque_fragment>
  gl_FragColor.a = vOwn.a > -0.5 && vRest.w < -0.4 ? 1.08 : 1.0;`], // (see wetland.js)
      ['#include <dithering_fragment>', `#include <dithering_fragment>
  if (vOwn.a < -0.5) {
    // under the body a part of the sky is hidden; and the sun, where no map says it
    float a = max(0.0, 1.0 - dot(vRest.xy, vRest.xy)), sun = 0.0;
    a = a * a * vPale.z * beastSky / max(beastSky + beastSun, 1e-4);
    if (vPale.z > 1.5) a = 0.96 * smoothstep(1.0, 0.6, length(vRest.xy)); // (a burrow)
    else if (uCast > 0.0) {
      vec2 way = vCoat.xy, p = vPale.xy - way * vPale.w * 0.75;
      float l = max(length(way), 1e-3), u = dot(p, way) / l, v = dot(p, vec2(-way.y, way.x)) / l;
      vec2 half2 = vec2(0.52 + l * vPale.w * 0.35, 0.5) * vPale.w;
      sun = uCast * smoothstep(1.0, 0.45, length(vec2(u, v) / half2)) * beastSun / max(beastSky + beastSun, 1e-4);
      sun *= smoothstep(1.0, 0.8, max(abs(vRest.x), abs(vRest.y)));
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - (1.0 - a) * (1.0 - 0.8 * sun));
  }`],
    ]);
  };
  m.customProgramCacheKey = () => 'animals1';
  return withCloudShadow(m, 'street'); // (the light that the street gets)
}
// (what the sun sees: a little further in, no animal spots itself with its own shadow)
function shadeMaterial() {
  const m = new THREE.MeshDepthMaterial();
  m.name = 'shade of the animals';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = swap(sh.vertexShader, [
      ['#include <common>', '#include <common>' + HEAD],
      ['#include <begin_vertex>', 'vec3 beastRest, transformed, beastN;\nbeast(-0.014, beastRest, transformed, beastN);'],
    ]);
  };
  m.customProgramCacheKey = () => 'animalshade1';
  return m;
}

// -------------------------------------------------------------- the coats ---
// a, b: the coat, its dark points (how much of them); pale: the pale places. K: how
// much is pale where it may be, by patches, at all. (linear colours)
const COATS = {
  fawn: { a: [0.265, 0.150, 0.076], b: [0.035, 0.024, 0.017], k: 0.95, pale: [0.42, 0.29, 0.17], K: [0.35, 0.3, -0.42], of: 0.16 },
  mahogany: { a: [0.112, 0.048, 0.030], b: [0.040, 0.016, 0.011], k: 0.6, pale: [0.47, 0.43, 0.36], K: [1.5, 1.5, -0.8], of: 0.2 },
  red: { a: [0.138, 0.066, 0.042], b: [0.26, 0.15, 0.11], k: 0.4, pale: [0.47, 0.43, 0.36], K: [1.5, 2.6, -0.4], of: 0.22 },
  blond: { a: [0.46, 0.315, 0.18], b: [0.36, 0.215, 0.14], k: 0.5, pale: [0.56, 0.45, 0.31], K: [0.5, 0.4, -0.4], of: 0.12 },
  black: { a: [0.019, 0.016, 0.0145], b: [0.012, 0.010, 0.009], k: 0.5, pale: [0.47, 0.44, 0.38], K: [1.3, 2.6, -0.3], of: 0.15 },
  // sheep: a, the wool; b, the short hair of the head and the legs
  white: { a: [0.50, 0.435, 0.33], b: [0.52, 0.45, 0.365], k: 1, pale: [0.33, 0.22, 0.175], K: [1, 0, -0.5], of: 0.14 },
  darkface: { a: [0.47, 0.405, 0.30], b: [0.032, 0.025, 0.020], k: 1, pale: [0.05, 0.04, 0.034], K: [1, 0, -0.5], of: 0.14 },
  brown: { a: [0.088, 0.057, 0.038], b: [0.036, 0.024, 0.017], k: 1, pale: [0.03, 0.02, 0.016], K: [1, 0, -0.5], of: 0.2 },
  marmot: { a: [0.098, 0.066, 0.041], b: [0.030, 0.023, 0.018], k: 0.8, pale: [0.225, 0.150, 0.088], K: [1.1, 0.4, -0.62], of: 0.18 },
};
const COWS = [['fawn', 30], ['mahogany', 28], ['red', 30], ['blond', 7], ['black', 5]], SHEEP = [['white', 76], ['darkface', 24]];
const pick = (list, r) => {
  let k = r * list.reduce((s, e) => s + e[1], 0);
  for (const [v, w] of list) if ((k -= w) < 0) return v;
  return list[0][0];
};

// ------------------------------------------------------ what each kind does ---
// graze, up: how the neck, the nape and the head turn (radians up) to graze, to look around;
// stride (m), its time (s); soil: how high the earth of the meadow stains them; spot: half the length and the width of the shade, how dark
const deg = Math.PI / 180;
const KINDS = {
  cow: { room: 2.7, turn: [3.2, 4.6], graze: [-45, -34, 34], up: [13, 6, -9], walk: [-8, -4, 0], stride: 0.62, pace: 2.1, spot: [1.35, 0.72, 0.62], high: 0.95, near: 1, chew: 1.05, soil: 0.9, herd: [4, 9], lies: 'cowlie' },
  sheep: { room: 1.25, turn: [1.8, 2.6], graze: [-45, -34, 34], up: [14, 6, -8], walk: [-14, -6, 4], stride: 0.42, pace: 1.35, spot: [0.72, 0.42, 0.62], high: 0.5, near: 0.62, chew: 1.5, soil: 0.34, herd: [8, 17], lies: 'sheeplie' },
  // (it watches on its hind feet, feeds on its four, and is gone when one comes near)
  marmot: { spot: [0.17, 0.15, 2], high: 0.3, near: 0.36, small: true, seen: 150, soil: 0.02 },
};

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const chance = (a, b) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ----------------------------------------------------- where the herds are ---
const FROM_ROAD = { cow: 15, sheep: 8 }; // (m) from the middle of the route, at least

// How far the route is (the map of distances alone is too coarse near it).
const fromRoute = (f, x, z) => {
  const d = f.routeDistance(x, z), q = d < 400 ? f.roadQuery(x, z, 150) : null;
  return q ? q.d : Math.max(d, 150);
};

// Is there a meadow here, open and gentle enough? r: that far around.
function meadowAt(f, t, S, look, x, z, r, most = 0.3) {
  const { pixels, P } = look;
  let green = 0, all = 0;
  for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
    const u = x + (a * r) / 2 - t.x0, v = z + (b * r) / 2 - t.z0;
    if (u < 1 || v < 1 || u >= S - 1 || v >= S - 1) return false;
    if (t.bmask && t.bmask[(v | 0) * S + (u | 0)]) return false;
    if (!pixels) continue;
    const i = Math.min(P - 1, ((u / S) * P) | 0), j = Math.min(P - 1, ((v / S) * P) | 0), o = (j * P + i) * 4, R = pixels[o], G = pixels[o + 1], B = pixels[o + 2];
    if (forestScore(pixels, P, i, j, Math.max(1, Math.round((1.5 * P) / S))) > 0.3) return false;
    all++;
    if (G > B * 1.1 && G > R * 0.88 && G > 50) green++;
  }
  if (all && green < all * 0.7) return false;
  const h = f.height(x, z), e = r * 0.7, steep = Math.max(Math.abs(f.height(x + e, z) - h), Math.abs(f.height(x - e, z) - h), Math.abs(f.height(x, z + e) - h), Math.abs(f.height(x, z - e) - h)) / e;
  return steep < most;
}
const holds = (pts, x, z) => {
  let c = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) if (pts[i + 1] > z !== pts[j + 1] > z && x < ((pts[j] - pts[i]) * (z - pts[i + 1])) / (pts[j + 1] - pts[i + 1]) + pts[i]) c = !c;
  return c;
};

// The herd of a tile, if it has one (a job): the animals.
export function* herdOf(t, f, S, look, much) {
  if (!LIB || t.dRoad > 190) return [];
  const list = yield* cattleOf(t, f, S, look, much);
  return list.concat(yield* marmotsOf(t, f, S, look, list));
}

// Marmots, high up: a few burrows close to each other in the short grass.
function* marmotsOf(t, f, S, look, others) {
  const h = f.height(t.cx, t.cz);
  if (h < 1450 || h > 2900) return [];
  const rnd = mulberry32((t.i * 19349663) ^ (t.j * 83492791) ^ 0x1b873593);
  if (rnd() > 0.4) return [];
  const roads = f.roads, clear = (x, z, d) => fromRoute(f, x, z) > d && (!roads || roads.edgeAt(x, z, 60) > 3) && !(t.sown && t.sown(x, z)) && awayFromTrees(t, look, x, z, 3.5);
  for (let k = 0; k < 24; k++) {
    const x = t.x0 + 16 + rnd() * (S - 32), z = t.z0 + 16 + rnd() * (S - 32), d = fromRoute(f, x, z), list = [], many = 2 + Math.floor(rnd() * 3);
    if (k % 6 === 5) yield;
    if (d < 12 || d > 42 || !clear(x, z, 12) || !meadowAt(f, t, S, look, x, z, 4, 0.45) || others.some((q) => Math.hypot(q.x - x, q.z - z) < 25)) continue;
    for (let n = 0; n < many * 5 && list.length < many; n++) {
      const a = rnd() * Math.PI * 2, r = 8 * Math.sqrt(rnd()), hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r, b = rnd() * Math.PI * 2, l = 0.35 + 3 * rnd() * rnd(), seed = rnd(), tone = rnd(), size = 0.92 + 0.16 * rnd(), shy = 13 + 13 * rnd();
      if (list.some((q) => Math.hypot(q.hole.x - hx, q.hole.z - hz) < 2.2) || !clear(hx, hz, 9) || !meadowAt(f, t, S, look, hx, hz, 3, 0.5)) continue;
      const px = hx + Math.cos(b) * l, pz = hz + Math.sin(b) * l;
      list.push({ kind: 'marmot', shape: 'marmot', K: KINDS.marmot, lie: false, x: px, z: pz, hole: { x: hx, z: hz }, shy, dir: b, turn: 0, T: 30, seed, size, coat: 'marmot', tone, row: -1, level: -1, up: 0, yaw: 0, mode: 0, at: 0, s: NaN });
    }
    return list;
  }
  return [];
}
// (no more than so many trunks within m metres)
const awayFromTrees = (t, look, x, z, m, most = 0) => {
  const trunks = look.trunks || [], step = look.step || 6;
  for (let k = 0; k < trunks.length; k += step) if ((trunks[k] + t.cx - x) ** 2 + (trunks[k + 2] + t.cz - z) ** 2 < m * m && --most < 0) return false;
  return true;
};

function* cattleOf(t, f, S, look, much) {
  const rnd = mulberry32((t.i * 83492791) ^ (t.j * 29986577) ^ 0x3c6ef372), lucky = rnd();
  // (the high pastures are wide: some of them stay empty)
  if (lucky > (f.height(t.cx, t.cz) > 1300 ? 0.55 : 0.95) * much) return [];
  const geo = f.geo, roads = f.roads, far = (x, z, m, most) => awayFromTrees(t, look, x, z, m, most);
  const clear = (x, z, own, side) => fromRoute(f, x, z) > own && (!roads || roads.edgeAt(x, z, 60) > side) && !(t.sown && t.sown(x, z)) && !(look.sown && look.sown(x, z));
  const parcels = ((geo && geo.parcels) || []).filter((p) => p.box && p.box[0] < t.x0 + S && p.box[2] > t.x0 && p.box[1] < t.z0 + S && p.box[3] > t.z0);
  let best = null;
  for (let k = 0; k < 60; k++) {
    const x = t.x0 + 30 + rnd() * (S - 60), z = t.z0 + 30 + rnd() * (S - 60), r = rnd();
    if (k % 6 === 5) yield;
    const d = fromRoute(f, x, z);
    if (d < 20 || d > 130 || !clear(x, z, 20, 9)) continue;
    if ((t.houses || []).some(([pts]) => (pts[0] - x) ** 2 + (pts[1] - z) ** 2 < 32 * 32)) continue;
    if (!far(x, z, 4.5) || !far(x, z, 20, 3) || !meadowAt(f, t, S, look, x, z, 8)) continue; // (nor in a wood)
    // (rather in a meadow that is known to be one, and not too far from the road)
    const p = parcels.find((q) => !q.sows && (q.crop === 'g' || q.crop === 'p') && holds(q.pts, x, z)), good = (p ? 1 : 0) - Math.abs(d - 38) / 90 + 0.3 * r;
    if (!best || good > best.good) best = { x, z, good, p };
  }
  if (!best || (parcels.length && !best.p && rnd() > 0.6)) return [];
  const { x: cx, z: cz } = best, h = f.height(cx, cz), kind = rnd() < (h > 1400 ? 0.45 : 0.3) ? 'sheep' : 'cow', K = KINDS[kind];
  const many = Math.round(K.herd[0] + rnd() * (K.herd[1] - K.herd[0])), wide = K.room * 1.9 * Math.sqrt(many), R = K.turn[0] + rnd() * (K.turn[1] - K.turn[0]), spin = rnd() < 0.5 ? -R : R, T = 38 + 26 * rnd(), way = rnd() * Math.PI * 2, rest = rnd() < 0.3 ? 0.6 : 0.16;
  const breed = pick(kind === 'cow' ? COWS : SHEEP, rnd()), list = [];
  for (let k = 0; k < many * 7 && list.length < many; k++) {
    if (k % 8 === 7) yield;
    const a = rnd() * Math.PI * 2, r = wide * Math.sqrt(rnd()), x = cx + Math.cos(a) * r * 1.35, z = cz + Math.sin(a) * r * 0.85, lie = rnd() < rest, seed = rnd(), dir = way + (rnd() + rnd() - 1) * 1.5, tone = rnd(), size = rnd(), odd = rnd(), turn = lie ? 0 : R;
    // (they all go round, on circles of one size, as fast: none ever comes into another)
    if (list.some((q) => Math.hypot(q.x - x, q.z - z) < K.room + (lie && q.lie ? 0 : 0.5) + R * (lie || q.lie ? (lie && q.lie ? 0 : 1) : Math.abs(2 * Math.sin((q.dir - dir) / 2))))) continue;
    if (!clear(x, z, FROM_ROAD[kind] + turn, 4 + turn) || !meadowAt(f, t, S, look, x, z, turn + 1.5)) continue;
    // (the trees are not the same ones in each quality: one that would stand under them leaves its place empty, and the others stay where they are)
    const free = far(x, z, turn + 4) && far(x, z, 13, 2);
    const coat = kind === 'cow' ? (odd < 0.1 ? pick(COWS, odd * 10) : breed) : odd < 0.035 ? 'brown' : breed;
    // (it goes round a small circle, a few steps at a time)
    list.push({ kind, free, shape: lie ? K.lies : kind, K, lie, x, z, turn: spin, T, dir, seed, size: 0.9 + 0.16 * size, coat, tone, row: -1, level: -1, up: 0, yaw: 0, calm: 0, s: NaN, far: 0 });
  }
  // (low quality: some of the same animals, at the same places)
  const herd = (look.few ? list.slice(0, Math.max(3, Math.round(list.length * 0.6))) : list).filter((q) => q.free);
  return herd.length > 2 ? herd : [];
}

// --------------------------------------------------------------- the bones ---
// (matrices of 3 rows of 4, one after the other in the row of the animal)
const B = new Float32Array(BONES * 12), Z = new Float32Array(12), AT = {};
const put = (o, a, b, c, d, e, f, g, h, i, x, y, z) => {
  Z[0] = a; Z[1] = b; Z[2] = c; Z[4] = d; Z[5] = e; Z[6] = f; Z[8] = g; Z[9] = h; Z[10] = i;
  Z[3] = x; Z[7] = y; Z[11] = z;
  B.set(Z, o * 12);
};
// bone n = bone m x (turned about a place: up (pitch), aside (yaw), over (roll))
function turn(n, m, p, sign, pitch, yaw, roll) {
  const c = Math.cos(pitch), s = Math.sin(pitch), C = Math.cos(yaw), S = Math.sin(yaw), k = Math.cos(roll), l = Math.sin(roll);
  // Ry(yaw) Rz(pitch) Rx(roll)
  const a = C * c, b = -C * s * k + S * l, d = C * s * l + S * k, e = s, f = c * k, g = -c * l, h = -S * c, i = S * s * k + C * l, j = -S * s * l + C * k;
  const [x, y, z0] = p, z = z0 * sign, X = x - (a * x + b * y + d * z), Y = y - (e * x + f * y + g * z), W = z - (h * x + i * y + j * z), M = m * 12, N = n * 12;
  for (let r = 0; r < 3; r++) {
    const q = M + r * 4, u = B[q], v = B[q + 1], w = B[q + 2], t = B[q + 3];
    B[N + r * 4] = u * a + v * e + w * h;
    B[N + r * 4 + 1] = u * b + v * f + w * i;
    B[N + r * 4 + 2] = u * d + v * g + w * j;
    B[N + r * 4 + 3] = u * X + v * Y + w * W + t;
  }
}
// bone n = bone m x (turned by a in its own plane about p, then p set down at q)
function set(n, m, p, sign, a, qx, qy, dz) {
  const c = Math.cos(a), s = Math.sin(a), X = qx - (c * p[0] - s * p[1]), Y = qy - (s * p[0] + c * p[1]), M = m * 12, N = n * 12;
  for (let r = 0; r < 3; r++) {
    const q = M + r * 4, u = B[q], v = B[q + 1], w = B[q + 2], t = B[q + 3];
    B[N + r * 4] = u * c + v * s;
    B[N + r * 4 + 1] = -u * s + v * c;
    B[N + r * 4 + 2] = w;
    B[N + r * 4 + 3] = u * X + v * Y + w * dz * sign + t;
  }
}
// A leg whose foot goes to its place (x, y further than at rest).
function leg(o, H, K, F, sign, bend, dx, dy, tip) {
  const l1 = Math.hypot(K[0] - H[0], K[1] - H[1]), l2 = Math.hypot(F[0] - K[0], F[1] - K[1]), E = [F[0] + dx - H[0], F[1] + dy - H[1]];
  // (a fore leg that carries stands straight, were its foot a little deeper in the grass)
  const l = Math.hypot(E[0], E[1]), more = bend > 0 && !tip ? Math.max(1, Math.min(1 + 0.07 / l, Math.hypot(F[0] - H[0], F[1] - H[1]) / l)) : 1, X = E[0] * more, Y = E[1] * more, tx = H[0] + X, ty = H[1] + Y;
  const d = Math.min(Math.hypot(X, Y), l1 + l2 - 1e-4), a = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))) * bend, way = Math.atan2(Y, X) + a;
  const kx = H[0] + Math.cos(way) * l1, ky = H[1] + Math.sin(way) * l1;
  set(o, 0, H, sign, way - Math.atan2(K[1] - H[1], K[0] - H[0]), H[0], H[1], 0);
  const low = Math.atan2(ty - ky, tx - kx);
  set(o + 1, 0, F, sign, low - Math.atan2(F[1] - K[1], F[0] - K[0]), tx, ty, 0);
  set(o + 2, 0, F, sign, tip, tx, ty, 0);
}

// ------------------------------------------------------------- all of them ---
const REACH = { low: 230, medium: 380, high: 440 }, HOME = 400;
const ENDS = { low: [0, 26, 70], medium: [20, 48, 120], high: [26, 60, 140] }; // (m) where each level ends, for a cow
const MOST = { low: 24, medium: 48, high: 64 }; // that many in sight
const GRID = [];
for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) GRID.push(j * 4 + i, j * 4 + i + 1, j * 4 + i + 4, j * 4 + i + 1, j * 4 + i + 5, j * 4 + i + 4);

export class Animals {
  constructor(scene, { field, shadows = false, quality = 'medium', layer = 0 } = {}) {
    alive++;
    this.scene = scene;
    this.field = field;
    this.ground = drawnGround(field);
    this.quality = quality;
    this.reach = REACH[quality] || REACH.medium;
    this.ends = ENDS[quality] || ENDS.medium;
    this.most = MOST[quality] || MOST.medium;
    this.tiles = new Map();
    this.shown = [];
    this.group = new THREE.Group();
    this.group.name = 'animals';
    this.sign = '';
    this.time = 0;
    this.dt = 0;
    this.rider = { x: 0, z: 0 };
    const { points, px, size } = LIB, T = (this.textures = [new THREE.DataTexture(points, WIDE, points.length / 4 / WIDE, THREE.RGBAIntegerFormat, THREE.UnsignedIntType), new THREE.DataTexture(px, size, size), new THREE.DataTexture(new Float32Array(ROW * this.most * 4), ROW, this.most, THREE.RGBAFormat, THREE.FloatType)]);
    T[0].internalFormat = 'RGBA32UI';
    T[1].wrapS = T[1].wrapT = THREE.RepeatWrapping;
    T[1].generateMipmaps = true;
    T[1].minFilter = THREE.LinearMipmapLinearFilter;
    T[1].magFilter = THREE.LinearFilter;
    T[1].anisotropy = 2;
    ['shapes of the animals', 'hair of the animals', 'bones of the animals'].forEach((n, i) => ((T[i].name = n), (T[i].needsUpdate = true)));
    this.cast = shadows ? 0 : 1;
    this._mine();
    this.bones = T[2];
    const make = (m, order, name) => {
      const g = new THREE.BufferGeometry(), none = new THREE.BufferAttribute(new Uint16Array(12), 4);
      // (nothing yet, but with all that it will have: its program is asked for before the start, and must be the right one)
      g.setAttribute('position', none);
      g.setAttribute('normal', none);
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(3), 1));
      const o = new THREE.Mesh(g, m);
      o.name = name;
      o.frustumCulled = false;
      o.renderOrder = order;
      o.visible = false;
      o.layers.set(layer);
      o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      this.group.add(o);
      return o;
    };
    this.body = make(material('animals', { blendDst: THREE.ZeroFactor }), 2.5, 'animals');
    this.under = make(material('under the animals', { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), 2.4, 'shade under the animals');
    this.body.receiveShadow = this.under.receiveShadow = shadows;
    if (shadows) {
      // (coarser ones, that only the maps of the shadows see)
      const m = (this.caster = make(new THREE.MeshBasicMaterial(), 0, 'shade of the animals'));
      m.customDepthMaterial = shadeMaterial();
      m.castShadow = true;
      m.layers.set(LAYER_SHADE);
      m.layers.enable(LAYER_SHADE_FAR);
    }
    scene.add(this.group);
  }

  // What the graphics card must have before the start, herd in sight or not (see warmup.js).
  samples() {
    return this.caster ? [casting(patch(this.body.material, this.caster.customDepthMaterial))] : [];
  }

  // Another ride: nobody has come by yet.
  begin() {
    this.time = this.dt = 0;
    this.placed = false;
    this.shown = [];
    this.sign = '';
    for (const list of this.tiles.values()) for (const q of list) Object.assign(q, { row: -1, level: -1, up: 0, yaw: 0, s: NaN, wait: 0, late: 0 }, q.K.small && { shape: 'marmot', mode: 0, at: 0 });
  }

  addTile(t, list) {
    this.removeTile(t);
    if (list.length) this.tiles.set(t, list);
    for (const q of list) q.lift = t.lift || null;
  }

  removeTile(t) {
    this.tiles.delete(t);
  }

  height(q, x, z) {
    const up = q.lift ? q.lift(x, z) : 0;
    return up ? this.field.height(x, z) + up : this.ground(x, z);
  }

  // What time it is for them, and where the rider is. (dt: since the last picture)
  update(dt, time, rider) {
    this.time = time;
    this.dt = Math.min(1, this.dt + dt);
    this.rider.x = rider.x;
    this.rider.z = rider.z;
  }

  // Those that the camera sees, each at its level, as they stand now.
  show(camera) {
    if (!this.tiles.size && !this.body.visible) return;
    camera.updateMatrixWorld();
    this._mine();
    const e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14], wide = 1 / camera.projectionMatrix.elements[0], dt = this.dt;
    this.dt = 0;
    const o = this.group.position;
    let moved = false;
    if (!this.placed || Math.hypot(x - o.x, z - o.z) > HOME) {
      o.set(Math.round(x), Math.round(y), Math.round(z));
      this.group.updateMatrixWorld(true);
      this.placed = moved = true;
    }
    const list = [];
    for (const tile of this.tiles.values()) for (const q of tile) {
      const X = q.x - x, Z = q.z - z, d = Math.hypot(X, Z);
      if (d > (q.K.seen || this.reach)) continue;
      const deep = -(e[8] * X + e[10] * Z), side = Math.abs(e[0] * X + e[2] * Z);
      if (d > 14 && (deep < -8 || side > Math.max(0, deep) * wide * 1.15 + 9)) continue;
      q.d = d;
      list.push(q);
    }
    list.sort((a, b) => a.d - b.d);
    if (list.length > this.most) list.length = this.most;
    // ---- a row for each
    const free = [], had = new Set(list);
    for (const q of this.shown) if (!had.has(q)) q.row = -1;
    const used = new Set(list.map((q) => q.row));
    for (let r = 0; r < this.most; r++) if (!used.has(r)) free.push(r);
    let sign = '';
    for (const q of list) {
      const L = LIB.kinds[q.shape].levels, k = q.d / q.K.near;
      let l = 0;
      while (l < 3 && k > this.ends[l] * (q.level === l ? 1.08 : 1)) l++;
      const fresh = q.row < 0;
      if (fresh) q.row = free.shift();
      q.level = Math.min(l, L.length - 1);
      // (far away they stand still for a few pictures)
      q.wait = (q.wait || 0) - 1;
      q.late = (q.late || 0) + dt;
      if (!fresh && !moved && q.wait > 0 && q.late < 1) continue;
      q.wait = q.d < 60 ? 0 : q.d < 140 ? 2 : 6;
      this._pose(q, fresh ? 0 : q.late, fresh, moved);
      q.late = 0;
    }
    this.shown = list;
    for (const q of list) sign += q.row + ':' + q.level + q.shape + ',';
    if (sign !== this.sign) this._list(list);
    this.sign = sign;
    U.uAway.value.set(-SUN_DIR.x, -SUN_DIR.z).multiplyScalar(1 / Math.max(0.35, SUN_DIR.y));
    this.body.visible = this.under.visible = list.length > 0;
    if (this.caster) this.caster.visible = list.length > 0;
  }

  // The points and the triangles of those in sight.
  _list(list) {
    for (const [mesh, pass] of [[this.body, 0], [this.under, 1], [this.caster, 2]]) {
      if (!mesh) continue;
      let n = 0, c = 0;
      const part = list.map((q) => {
        const L = LIB.kinds[q.shape].levels, l = pass === 2 ? L[Math.min(L.length - 1, Math.max(2, q.level))] : L[q.level];
        n += pass === 1 ? 16 : l.n;
        c += pass === 1 ? 54 : l.I.length;
        return l;
      });
      const g = mesh.geometry;
      let P = g.attributes.position, I = g.index;
      if (!P || P.count < n || I.count < c) {
        g.dispose();
        P = new THREE.BufferAttribute(new Uint16Array(Math.ceil(n * 1.3 + 200) * 4), 4).setUsage(THREE.DynamicDrawUsage);
        I = new THREE.BufferAttribute(new Uint32Array(Math.ceil(c * 1.3 + 600)), 1).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('position', P);
        g.setAttribute('normal', P); // (never read, but without one the light is drawn facet by facet)
        g.setIndex(I);
      }
      const p = P.array, t = I.array;
      let a = 0, b = 0;
      list.forEach((q, i) => {
        const l = part[i], first = pass === 1 ? 0 : l.first, many = pass === 1 ? 16 : l.n, T = pass === 1 ? GRID : l.I, from = a;
        for (let k = 0; k < many; k++, a++) {
          p[a * 4] = first + k;
          p[a * 4 + 1] = q.row;
          p[a * 4 + 2] = pass === 1 ? 1 : 0;
        }
        for (let k = 0; k < T.length; k++) t[b++] = from + T[k];
      });
      P.clearUpdateRanges();
      P.addUpdateRange(0, n * 4);
      I.clearUpdateRanges();
      I.addUpdateRange(0, c);
      P.needsUpdate = I.needsUpdate = true;
      g.setDrawRange(0, c);
    }
  }

  // How an animal stands now: its bones, in its row.
  _pose(q, dt, fresh, moved) {
    if (q.K.small) return this._small(q, dt, fresh, moved);
    const { K, seed } = q, kind = LIB.kinds[q.kind], J = kind.bones, T = q.T, c = this.time / T + seed, k = Math.floor(c), u = (c - k) * T, o = this.group.position, size = q.size, D = this.bones.image.data, at = q.row * ROW * 4;
    // ---- a few steps, once in a while
    let phase = 0, s = 0, going = 0;
    if (!q.lie) {
      const many = 2, t0 = T * 0.7, w = Math.max(0, Math.min(1, (u - t0) / (many * K.pace)));
      // (it never stops twice on its feet in the same way)
      const from = chance(k % 4096, seed + 3), to = chance((k + 1) % 4096, seed + 3);
      s = (k % 4096) * many + from + (many + to - from) * (w * w * (3 - 2 * w));
      phase = s - Math.floor(s);
      going = w > 0 && w < 1 ? Math.sin(w * Math.PI) : 0;
    }
    const L = K.stride, R = q.turn, a = q.dir + (s * L) / R, x = q.x + (q.lie ? 0 : Math.sin(a) * R), z = q.z - (q.lie ? 0 : Math.cos(a) * R); // (heading: a)
    const cx = Math.cos(a), cz = Math.sin(a);
    if (fresh || moved || q.s !== s) {
      // ---- the ground under it
      q.s = s;
      const E = J.arm[0], F = J.thigh[0], fore = E[0] * size, hind = J.toe[0][0] * size, b = E[2] * size, H = (p, r) => this.height(q, x + cx * p - cz * r, z + cz * p + cx * r);
      const g = q.lie ? [H(fore, b * 1.4), H(fore, -b * 1.4), H(hind * 0.8, b * 1.4), H(hind * 0.8, -b * 1.4)] : [H(fore, b), H(fore, -b), H(hind, b), H(hind, -b)];
      const back = q.lie ? hind * 0.8 : hind, up = (g[0] + g[1] - g[2] - g[3]) / (2 * (fore - back)), side = (g[0] + g[2] - g[1] - g[3]) / (4 * b * (q.lie ? 1.4 : 1));
      q.feet = g;
      q.pitch = Math.atan(up) * (q.lie ? 1 : 0.94);
      q.roll = Math.atan(side) * (q.lie ? 1 : 0.25);
      q.y = (g[0] + g[1] + g[2] + g[3]) / 4 - (up * (fore + back)) / 2;
      q.hx = x;
      q.hz = z;
      q.a = a;
      // the shade on the ground: 16 heights
      const [l, w] = K.spot, far = U.uCast.value ? K.high * 1.6 : 0, hl = l * size + far, hw = w * size + far;
      for (let i = 0; i < 16; i++) D[at + SPOT * 4 + i] = H(((i & 3) / 1.5 - 1) * hl, ((i >> 2) / 1.5 - 1) * hw) + 0.015 - o.y;
      D.set([hl, hw, K.spot[2] * (q.lie ? 1.3 : 1), K.high * size], at + (COAT + 4) * 4);
      D.set([x - o.x, z - o.z, cx, cz], at + (SPOT + 4) * 4);
    }
    if (fresh) this._coat(q, at);
    // ---- where it looks: the ground, around, the rider
    const rx = this.rider.x - x, rz = this.rider.z - z, rd = Math.hypot(rx, rz), curious = chance(seed, 11) < (q.lie ? 0.6 : 0.3) ? smooth(30 + 30 * chance(seed, 12), 24, rd) : 0;
    const looks = chance(k, seed) < 0.3 ? smooth(T * 0.12, T * 0.12 + 1.5, u) * smooth(T * 0.42, T * 0.42 - 1.8, u) : 0, idle = q.lie ? 1 : looks, up = Math.max(idle, curious);
    let to = Math.atan2(rz, rx) - a;
    to -= Math.round(to / (2 * Math.PI)) * 2 * Math.PI;
    to = Math.max(-1.25, Math.min(1.25, to)) * (Math.abs(to) > 2.6 ? 0.4 : 1);
    const around = 0.55 * Math.sin(this.time * 0.13 + seed * 60) * Math.sin(this.time * 0.041 + seed * 21), yaw = curious * to + (1 - curious) * (up > 0.2 ? around : 0.16 * Math.sin(this.time * 0.35 + seed * 40));
    const f = fresh ? 1 : 1 - Math.exp(-dt * 1.7);
    q.up += (up - q.up) * f;
    q.yaw += (yaw - q.yaw) * f;
    const t = this.time + seed * 50, U1 = q.up, G = 1 - U1;
    // ---- the body
    const cp = Math.cos(q.pitch), sp = Math.sin(q.pitch), cr = Math.cos(q.roll), sr = Math.sin(q.roll), breathe = 1 + 0.006 * Math.sin(t * 2.1);
    // (x: forward; z: to the right)
    const X = [cx * cp, sp, cz * cp], Rr = [-cz, 0, cx], Y = [-cx * sp, cp, -cz * sp];
    const yy = Y.map((v, i) => (v * cr - Rr[i] * sr) * size), zz = Y.map((v, i) => (v * sr + Rr[i] * cr) * size * breathe * (0.94 + 0.12 * chance(seed, 15)));
    const bob = going * 0.012 * Math.cos(phase * 4 * Math.PI) * size, down = q.lie ? LIB.kinds[q.shape].down * size : 0;
    put(0, X[0] * size, yy[0], zz[0], X[1] * size, yy[1], zz[1], X[2] * size, yy[2], zz[2], q.hx - o.x, q.y - o.y + bob, q.hz - o.z);
    // (lying: its bones are those of the one that stands, lower)
    const N = (name) => J[name][0], low = (p) => (q.lie ? [p[0], p[1] - LIB.kinds[q.shape].down, p[2]] : p);
    // ---- the neck and the head
    const rest = q.lie ? [6, 3, -4] : K.up, mix = (i) => ((K.graze[i] + (chance(seed, 20 + i) - 0.5) * 9) * G * (1 - going * 0.5) + rest[i] * U1 + K.walk[i] * going * 0.5 * G) * deg;
    const tear = G * (1 - going) * 0.05 * Math.sin(t * 2.3) * smooth(-0.2, 0.6, Math.sin(t * 0.31)), nod = going * 0.035 * Math.sin(phase * 4 * Math.PI);
    turn(1, 0, low(N('neck')), 1, mix(0) + nod, -q.yaw * 0.32, 0);
    turn(2, 1, low(N('nape')), 1, mix(1) + tear, -q.yaw * 0.34, 0);
    turn(3, 2, low(N('head')), 1, mix(2) - tear, -q.yaw * 0.34 * (G > 0.5 ? 0.4 : 1), 0.05 * Math.sin(t * 0.7));
    const chews = (q.lie || U1 > 0.5) && curious < 0.6 ? 1 : 0.25 * G, m = Math.sin(t * 2 * Math.PI * K.chew);
    turn(4, 3, low(N('jaw')), 1, -0.055 * chews * (0.5 + 0.5 * m), 0.035 * chews * Math.sin(t * 2 * Math.PI * K.chew + 1.2), 0);
    // ---- the tail, the ears
    const flies = smooth(0.1, 0.8, Math.sin(t * 0.23 + 2)), sway = 0.05 * Math.sin(t * 0.9) + flies * 0.24 * Math.sin(t * 2.4);
    turn(5, 0, low(N('tail')), 1, 0, 0, sway * (q.lie ? 0.1 : 0.45));
    turn(6, 5, low(N('switch')), 1, 0, 0, (flies * 0.4 * Math.sin(t * 2.4 - 0.9) + sway * 0.4) * (q.lie ? 0.1 : 1));
    for (const [n, w] of [[7, 1], [8, -1]]) {
      const twitch = smooth(0.93, 0.99, Math.sin(t * 0.9 + w * 1.3 + seed * 9)) * Math.sin(t * 17);
      turn(n, 3, low(N('ear')), w, 0, w * (0.12 * U1 - 0.18 * G + 0.35 * twitch), w * (0.1 * Math.sin(t * 0.37 + w)));
    }
    // ---- the legs: each foot stays where it was set down
    if (!q.lie) {
      const ci = 1 / Math.cos(q.pitch);
      [[9, 'arm', 'knee', 'foot', 1, 0.5], [12, 'arm', 'knee', 'foot', -1, 0], [15, 'thigh', 'hock', 'toe', 1, 0.25], [18, 'thigh', 'hock', 'toe', -1, 0.75]].forEach(([n, h, kn, ft, w, off], i) => {
        const H = N(h), E = N(kn), F = N(ft), p = (phase + off) % 1, swing = 0.25;
        const fx = (p < swing ? -0.375 + 0.75 * smooth(0, 1, p / swing) : 0.375 - ((p - swing) / (1 - swing)) * 0.75) * K.stride / size, lift = p < swing && going ? Math.sin((p / swing) * Math.PI) * (0.10 + 0.02 * w) * K.stride : 0;
        // (its own ground, against the plane that the body stands on)
        const px = F[0] * size, plane = q.y + px * Math.tan(q.pitch), dy = Math.max(-0.12, Math.min(0.12, (q.feet[i] - plane) * ci)) / size;
        leg(n, H, E, F, w, i < 2 ? 1 : -1, fx, dy + lift, lift ? -0.5 * (lift / K.stride) * 4 : 0);
      });
    } else for (let n = 9; n < BONES; n++) B.copyWithin(n * 12, 0, 12);
    D.set(B, at);
    this.bones.needsUpdate = true;
  }

  // (a film is drawn while the replay waits: each world gives its own pictures before it is drawn)
  _mine() {
    [U.uShape.value, U.uHair.value, U.uPose.value] = this.textures;
    U.uCast.value = this.cast;
  }

  _coat(q, at) {
    const C = COATS[q.coat], { seed } = q, v = 1 + (q.tone - 0.5) * 2 * C.of, warm = 1 + (chance(seed, 3) - 0.5) * 0.12;
    this.bones.image.data.set([C.a[0] * v * warm, C.a[1] * v, (C.a[2] * v) / warm, C.k, C.b[0] * v, C.b[1] * v, C.b[2] * v, C.K[0], C.K[1], C.K[2] + (chance(seed, 5) - 0.5) * 0.5 * Math.min(1, C.K[1]), chance(seed, 7), q.kind === 'sheep' ? 1 : 0, ...C.pale, q.K.soil], at + COAT * 4);
  }

  // A marmot. mode: 0 out, 1 runs in, 2 gone, 3 comes out; at: since when (s)
  _small(q, dt, fresh, moved) {
    const o = this.group.position, D = this.bones.image.data, at = q.row * ROW * 4, { hole, seed, size } = q, t = this.time + seed * 50, rd = Math.hypot(this.rider.x - hole.x, this.rider.z - hole.z), way = Math.atan2(hole.z - q.z, hole.x - q.x), l = Math.hypot(hole.x - q.x, hole.z - q.z), RUN = 2.6;
    q.at += dt;
    const go = (m) => ((q.mode = m), (q.at = 0));
    if (fresh && q.mode === 1) go(2);
    if (DAY.lamps > 0.6 || DAY.sky === 'snow') go(2); // (they sleep at night, and under the snow)
    else if (q.mode === 0 && rd < q.shy) go(1);
    else if (q.mode === 1 && q.at > l / RUN + 0.45) go(2);
    else if (q.mode === 2 && rd > 60 && q.at > 6) go(3);
    else if (q.mode === 3 && q.at > 1.4) go(0);
    if (fresh || moved) {
      this._coat(q, at);
      const [hl, hw] = q.K.spot;
      for (let i = 0; i < 16; i++) D[at + SPOT * 4 + i] = this.height(q, hole.x + ((i & 3) / 1.5 - 1) * hl, hole.z + ((i >> 2) / 1.5 - 1) * hw) + 0.02 - o.y;
      D.set([hl, hw, 2, 0], at + (COAT + 4) * 4);
      D.set([hole.x - o.x, hole.z - o.z, 1, 0], at + (SPOT + 4) * 4);
    }
    // (on its hind feet most of the time, longer when somebody comes)
    const k = Math.floor(t / 17), feeds = q.mode === 0 && rd > q.shy * 2.2 && chance(k, seed) < 0.45, low = q.mode === 1 || feeds;
    q.shape = low ? 'marmotlie' : 'marmot';
    let x = q.x, z = q.z, a = q.dir, sink = 0;
    if (q.mode === 1) {
      const u = Math.min(1, (q.at * RUN) / l);
      x += (hole.x - q.x) * u;
      z += (hole.z - q.z) * u;
      a = way;
      sink = -0.34 * smooth(l / RUN, l / RUN + 0.4, q.at);
    } else if (q.mode >= 2) {
      x = hole.x;
      z = hole.z;
      sink = q.mode === 2 ? -9 : -0.5 * (1 - smooth(0, 1.3, q.at));
    } else if (feeds) a += 0.9 * Math.sin(t * 0.05) + chance(k, seed + 1) * 6;
    q.hx = x;
    q.hz = z;
    q.a = a;
    const J = LIB.kinds[q.shape].bones, c = Math.cos(a), s = Math.sin(a), g = this.height(q, x, z), slope = low ? Math.atan((this.height(q, x + c * 0.2, z + s * 0.2) - this.height(q, x - c * 0.2, z - s * 0.2)) / 0.4) : 0, run = q.mode === 1 ? 1 : 0, beat = t * 2 * Math.PI * 3.6;
    const p = slope + run * (0.16 * Math.sin(beat) + sink * 2.4), cp = Math.cos(p) * size, sp = Math.sin(p) * size;
    put(0, c * cp, -c * sp, -s * size, sp, cp, 0, s * cp, -s * sp, c * size, x - o.x, g + sink + run * 0.025 * Math.abs(Math.cos(beat)) - o.y, z - o.z);
    let to = Math.atan2(this.rider.z - z, this.rider.x - x) - a;
    to -= Math.round(to / (2 * Math.PI)) * 2 * Math.PI;
    // (it looks one way, then another, in small quick turns)
    const n = Math.floor(t / 2.3), look = low ? 0 : rd < 45 ? Math.max(-1.3, Math.min(1.3, to)) : (chance(n, seed) - 0.5) * 2, f = fresh ? 1 : 1 - Math.exp(-dt * 9);
    q.yaw += (look - q.yaw) * f;
    const down = feeds ? -0.34 + 0.05 * Math.sin(t * 5) : 0;
    turn(1, 0, J.neck[0], 1, down, -q.yaw * 0.25, 0);
    turn(2, 1, J.nape[0], 1, down * 0.6, -q.yaw * 0.3, 0);
    turn(3, 2, J.head[0], 1, down * 0.3 + 0.03 * Math.sin(t * 1.3), -q.yaw * 0.45, 0);
    for (let i = 4; i < BONES; i++) B.copyWithin(i * 12, 0, 12);
    if (low) {
      const w = run * 0.75;
      for (const [i, name, sign, ph] of [[9, 'arm', 1, 0], [12, 'arm', -1, 0.5], [15, 'thigh', 1, 2.6], [18, 'thigh', -1, 3.1]]) turn(i, 0, J[name][0], sign, w * Math.sin(beat + ph), 0, 0);
      turn(5, 0, J.tail[0], 1, run * 0.3 * Math.sin(beat + 1), 0.2 * Math.sin(t * 0.8), 0);
    }
    D.set(B, at);
    this.bones.needsUpdate = true;
  }

  dispose() {
    alive--;
    this.scene.remove(this.group);
    for (const m of [this.body, this.under, this.caster]) {
      if (!m) continue;
      m.geometry.dispose();
      m.material.dispose();
      if (m.customDepthMaterial) m.customDepthMaterial.dispose();
    }
    for (const t of this.textures) t.dispose();
    this.tiles.clear();
    this.shown = [];
  }
}
