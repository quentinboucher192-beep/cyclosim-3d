// The cars that stand along the road: on the car parks, on the drives of the
// houses (street.js says where). Four bodies of our own design, modelled in
// tools/blender/cars (a small one, an estate car, a tall one, a van), each at
// three levels: 6400, 1100 and 470 triangles.
//
//   await preloadCars();                        once, before the world is built
//   const cars = new Cars({ shadows, layer, low });   scene.add(cars.mesh)
//   cars.addTile(key, parkCars(list, ground));  removeTile(key)
//   cars.update(camera);                        once per picture
//   carShade(parked, cx, cz)                    what gives their shadow, for a tile
//
// All the cars of the landscape are one object. The points of each one, at the
// level that its distance asks for, are written where it stands, every wheel on
// the ground. Under it, a grid of a few points laid on the ground carries its
// soft shade: a second object, for all of them too, with the same points and the
// same program.
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { SUN_COLOR, SUN_E } from './light.js';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';

// ------------------------------------------------------------- the shapes ---
let LIB = null, loading = null;

export function preloadCars() {
  loading ??= (async () => {
    const glb = (await import('../../../../assets/models/cars/cars.glb')).default; // (a file of its own, see build-renderer.mjs)
    LIB = await read(glb);
    picture();
    return true;
  })().catch((e) => {
    console.warn('Cars not loaded:', e && e.message);
    loading = null;
    return false;
  });
  return loading;
}

// (see tools/blender/cars/export.py: half a car, each list as the steps from
// one number to the next)
async function read(glb) {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), h = v.getUint32(12, true), { extras: { unit, shapes }, buffers } = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + h)));
  // (its true length: nothing may follow what is packed)
  const packed = glb.subarray(28 + h, 28 + h + buffers[0].byteLength), raw = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  let o = 0;
  const list = (Type, n, width) => {
    const s = new Type(raw.slice(o, (o += n * width * Type.BYTES_PER_ELEMENT))), out = new Type(n * width);
    for (let k = 0; k < width; k++) for (let i = 0, a = 0; i < n; i++) out[i * width + k] = a += s[k * n + i];
    return out;
  };
  for (const K of shapes) K.levels = K.levels.map(({ n, t }) => {
    const p = list(Int16Array, n, 3), tri = list(Int16Array, t, 3), uv = list(Uint16Array, n, 2), nor = list(Int8Array, n, 3), shade = list(Uint8Array, n, 1), wheel = list(Uint8Array, n, 1);
    // (and its other half: to the left what is on the right)
    const at = new Float32Array(n * 6), N = new Int8Array(n * 6), T = new Uint16Array(n * 4), S = new Uint8Array(n * 2), W = new Uint8Array(n * 2), I = new Uint16Array(t * 6);
    for (let i = 0; i < n * 2; i++) {
      const k = i % n, left = i >= n ? -1 : 1;
      at.set([p[k * 3] / unit, p[k * 3 + 1] / unit, (left * p[k * 3 + 2]) / unit], i * 3);
      N.set([nor[k * 3], nor[k * 3 + 1], left * nor[k * 3 + 2]], i * 3);
      T.set([uv[k * 2], uv[k * 2 + 1]], i * 2);
      S[i] = shade[k];
      W[i] = wheel[k] && wheel[k] * 2 - (left > 0 ? 1 : 0); // (1, 2: in front, right and left; 3, 4: behind)
    }
    for (let i = 0; i < t; i++) {
      const [a, b, c] = [tri[i * 3], tri[i * 3 + 1], tri[i * 3 + 2]];
      I.set([a, b, c], i * 3);
      I.set([a + n, c + n, b + n], (t + i) * 3);
    }
    return { n: n * 2, at, N, T, S, W, I };
  });
  return shapes;
}

// ------------------------------------------------------------ the picture ---
// What is where on their skin (tools/blender/cars/skin.py): red, how light the
// paint is; green, glass (with red: a red lens); blue, the light of all the
// rest (its square root). The paint itself comes with each car.
let PICTURE = null;
function picture() {
  if (PICTURE) return PICTURE;
  const t = (PICTURE = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1));
  t.needsUpdate = true;
  t.name = 'cars';
  new THREE.TextureLoader().loadAsync('assets/models/cars/cars.webp').then((n) => {
    t.dispose(); // (another size: the texture is created again)
    t.isDataTexture = false;
    t.source = n.source;
    t.flipY = false;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }).catch((e) => console.warn('cars picture', e && e.message));
  return t;
}

// ----------------------------------------------------------- the material ---
const V3 = (r, g, b) => `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
const change = (s, pairs) => {
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error('cars: no ' + a);
    s = s.replace(a, b);
  }
  return s;
};

// Two materials, one program: the bodies; the shade under them, that only darkens
// the ground. (It writes no depth: the darkness of the corners, drawn after the
// depth, would see a step around it.)
let BODY = null, UNDER = null;
const MODE = { value: -1 }, LAST = new THREE.Vector3(1e9, 0, 0);
export const carMaterial = () => (BODY ??= material('cars', {}));
const underMaterial = () => (UNDER ??= material('under the cars', { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
function material(name, how) {
  const m = new THREE.MeshLambertMaterial({ blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...how });
  m.name = name;
  const U = { uCar: { value: picture() }, uMode: MODE };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    // (aDark: the shade on the ground, 0 to 1; under 0: the car)
    sh.vertexShader = 'attribute vec4 aTint;\nattribute float aDark;\nvarying vec4 vTint;\nvarying vec2 vCar;\nvarying float vDark;\n' + change(sh.vertexShader, [
      ['#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint;\nvCar = uv;\nvDark = aDark;'],
    ]);
    sh.fragmentShader = 'uniform float uMode;\nuniform sampler2D uCar;\nvarying vec4 vTint;\nvarying vec2 vCar;\nvarying float vDark;\n' + change(sh.fragmentShader, [
      ['#include <map_fragment>', `
  vec4 on = texture2D(uCar, vCar);
  // (what is not painted: rubber and dust are warm, metal is not; the red of a
  // lamp that is off is dark)
  diffuseColor.rgb = (vTint.rgb * vTint.rgb * (on.r * (1.0 - on.g)) + ${V3(0.2, 0.012, 0.01)} * (on.r * on.g) + mix(${V3(1, 0.965, 0.91)}, ${V3(0.95, 0.975, 1)}, smoothstep(0.35, 0.55, on.b)) * (on.b * on.b)) * vTint.a;
  if (vDark > -0.5) diffuseColor.rgb = vec3(1.0);`],
      ['#include <opaque_fragment>', `
  float carSky = dot(reflectedLight.indirectDiffuse, vec3(0.33)), carSun = dot(reflectedLight.directDiffuse, vec3(0.33));
  #ifdef USE_FOG
  if (vDark < -0.5) {
    // the sky in the paint and in the panes: what the eye would see that way
    vec3 V = inverseTransformDirection(normalize(vViewPosition), viewMatrix), N = inverseTransformDirection(normal, viewMatrix), R = reflect(-V, N);
    // (not quite edge on: at the outline the normals say nothing any more)
    float facing = clamp(dot(N, V), 0.12, 1.0), k = 1.0 - facing, k2 = k * k, gloss = min(on.r + on.g, 1.0);
    float much = gloss * (mix(0.055, 0.085, on.g * (1.0 - min(on.r * 8.0, 1.0))) + 0.9 * k2 * k2 * k);
    // the hills and the trees around, the ground: darker close to the car
    // (round a corner it turns fast: without the ripples that a pixel cannot hold)
    vec3 calm = clamp(1.5 - (fwidth(R.x) + fwidth(R.z)) / max(length(R.xz), 0.05) * vec3(3.0, 11.0, 29.0), 0.0, 1.0);
    float way = atan(R.z, R.x), edge = 0.085 + dot(calm, vec3(0.04, 0.018, 0.009) * sin(way * vec3(3.0, 11.0, 29.0) + vec3(0.6, 1.7, 0.0))), soft = 0.012 + fwidth(R.y);
    vec3 land = mix(${V3(0.045, 0.043, 0.04)}, ${V3(0.15, 0.145, 0.125)}, smoothstep(-0.75, -0.12, R.y));
    land = mix(land, ${V3(0.055, 0.075, 0.04)}, smoothstep(-0.05, 0.0, R.y));
    vec3 seen = mix(land, skyColor(vec3(R.x, max(R.y, 0.0), R.z)), smoothstep(edge - soft, edge + soft, R.y));
    // the sun, where no shadow lies: a star, and a glow around it
    float sun = max(dot(R, SUN_AT), 0.0), lit = clamp(carSun * 3.0 / max(dot(diffuseColor.rgb, ${V3(SUN_COLOR.r * SUN_E / Math.PI, SUN_COLOR.g * SUN_E / Math.PI, SUN_COLOR.b * SUN_E / Math.PI)}) * max(dot(N, SUN_AT), 0.02), 1e-5), 0.0, 1.0);
    float fine = 1400.0 / (1.0 + 0.012 * vFogDepth * vFogDepth);
    seen += lit * ${V3(1, 0.9, 0.76)} * (pow(sun, fine) * (4.0 + 0.05 * fine) + 0.9 * pow(sun, 60.0));
    // (kept within bounds: one bad point would spread over the picture with the glow)
    outgoingLight = clamp(outgoingLight * (1.0 - much) + seen * much * mix(0.35, 1.0, vTint.a), 0.0, 64.0);
  }
  #endif
  #include <opaque_fragment>
  gl_FragColor.a = 1.0;
  if (vDark < -0.5 && uMode > 0.5) {
    vec3 V = inverseTransformDirection(normalize(vViewPosition), viewMatrix), N = inverseTransformDirection(normal, viewMatrix), R = reflect(-V, N);
    if (uMode < 1.5) gl_FragColor.rgb = reflectedLight.indirectDiffuse + reflectedLight.directDiffuse;
    else if (uMode < 2.5) gl_FragColor.rgb = reflectedLight.indirectDiffuse;
    else if (uMode < 3.5) gl_FragColor.rgb = reflectedLight.directDiffuse;
    else if (uMode < 4.5) gl_FragColor.rgb = skyColor(vec3(R.x, max(R.y, 0.0), R.z)) * 0.6;
    else if (uMode < 5.5) gl_FragColor.rgb = vec3(R.y * 0.5 + 0.5);
    else gl_FragColor.rgb = vTint.rgb * vTint.a * 0.5;
  }`],
      ['#include <dithering_fragment>', `#include <dithering_fragment>
  if (vDark > -0.5) {
    // (outside the car it only hides a part of the sky, not the sun)
    float a = clamp(vDark, 0.0, 1.0);
    a *= a * (3.0 - 2.0 * a);
    gl_FragColor = vec4(0.0, 0.0, 0.0, a * mix(carSky / max(carSky + carSun, 1e-4), 1.0, smoothstep(0.35, 0.7, a)));
  }`],
    ]);
  };
  m.customProgramCacheKey = () => 'cars1';
  return withCloudShadow(m, 'street'); // (the light that the street gets)
}
export function disposeCars() {
  for (const m of [BODY, UNDER, PICTURE]) if (m) m.dispose();
  BODY = UNDER = PICTURE = null;
}

// -------------------------------------------------------- where they stand ---
// Colours as on a car park: half of them white or grey, then black and dark
// blue; few others. [share, colour (linear)]
const PAINT = [
  [14, [0.7, 0.7, 0.685]], [10, [0.6, 0.6, 0.585]], [12, [0.43, 0.445, 0.46]], [13, [0.2, 0.21, 0.22]], [12, [0.075, 0.08, 0.088]], [14, [0.016, 0.017, 0.019]],
  [11, [0.017, 0.035, 0.1]], [4, [0.27, 0.017, 0.014]], [2, [0.13, 0.22, 0.3]], [4, [0.36, 0.32, 0.25]], [4, [0.025, 0.06, 0.05]],
];
const PLAIN = [[60, [0.68, 0.68, 0.665]], [14, [0.43, 0.445, 0.46]], [14, [0.15, 0.158, 0.168]], [12, [0.03, 0.055, 0.12]]]; // (vans)
const draw = (list, c) => {
  let k = c * list.reduce((s, e) => s + e[0], 0);
  for (const [w, v] of list) if ((k -= w) < 0) return v;
  return list[0][1];
};
// the points of the shade: beyond the bumpers and the sides it is gone
const LONG = 7, WIDE = 5, LAID = LONG * WIDE, LAID_TRI = (LONG - 1) * (WIDE - 1) * 6;
const DARK = [0, 0.74, 0.92, 0.95, 0.92, 0.74, 0], ACROSS = [0, 0.94, 1, 0.94, 0];
const GRID = new Uint8Array(LAID_TRI);
for (let i = 0, o = 0; i < LONG - 1; i++) for (let j = 0; j < WIDE - 1; j++) {
  const a = i * WIDE + j, b = a + WIDE, turn = i < (LONG - 1) / 2 === j < (WIDE - 1) / 2; // (its corners are cut)
  GRID.set(turn ? [a, a + 1, b, a + 1, b + 1, b] : [a, a + 1, b + 1, a, b + 1, b], o);
  o += 6;
}

// list: { x, z, dx, dz: where the nose points, n, c: 0..1 which car, which
// paint }; ground(x, z): its height
export function parkCars(list, ground) {
  if (!LIB) return [];
  return list.map(({ x, z, dx, dz, n, c }) => {
    const kind = n < 0.44 ? 0 : n < 0.66 ? 1 : n < 0.87 ? 2 : 3, K = LIB[kind], [e0, e1] = K.axles, b = K.wide - 0.12;
    // the plane under its four wheels
    const g = [[e0, b], [e0, -b], [e1, b], [e1, -b]].map(([a, s]) => ground(x + dx * a - dz * s, z + dz * a + dx * s));
    const up = (g[0] + g[1] - g[2] - g[3]) / (2 * (e0 - e1)), roll = (g[0] + g[2] - g[1] - g[3]) / (4 * b), y = (g[0] + g[1] + g[2] + g[3]) / 4 - (up * (e0 + e1)) / 2;
    const F = new THREE.Vector3(dx, up, dz).normalize(), U = new THREE.Vector3(-dz, roll, dx).cross(F).normalize(), R = new THREE.Vector3().crossVectors(F, U);
    // (each wheel goes up or down to its own ground)
    const lift = [0, ...[[e0, b], [e0, -b], [e1, b], [e1, -b]].map(([a, s]) => {
      const px = x + F.x * a + R.x * s, pz = z + F.z * a + R.z * s;
      return Math.max(-0.1, Math.min(0.1, ground(px, pz) - (y + F.y * a + R.y * s)));
    })];
    const laid = new Float32Array(LAID * 3), H = K.long, W = K.wide;
    [-H - 0.24, -H + 0.24, e1, 0, e0, H - 0.24, H + 0.24].forEach((a, i) => [-W - 0.26, -W + 0.12, 0, W - 0.12, W + 0.26].forEach((s, j) => {
      const px = x + dx * a - dz * s, pz = z + dz * a + dx * s;
      laid.set([px, ground(px, pz) + 0.012, pz], (i * WIDE + j) * 3);
    }));
    return { x, y, z, kind, F, U, R, lift, laid, tint: draw(kind === 3 ? PLAIN : PAINT, c).map((v) => Math.round(Math.sqrt(v) * 255)), level: -1, slot: -1, want: 0, d: 0 };
  });
}

// What gives the shadow of the cars of a tile (its middle: cx, cz): coarse, and
// closed below. Only the shadow maps see it.
const IN = 0.03 / 127;
export function carShade(parked, cx, cz, material) {
  if (!parked.length) return null;
  const P = [], I = [];
  for (const q of parked) {
    const K = LIB[q.kind], { at, N, W, I: tri, n } = K.levels[2], o = P.length / 3, put = (a, h, s) => P.push(q.x - cx + q.F.x * a + q.U.x * h + q.R.x * s, q.y + q.F.y * a + q.U.y * h + q.R.y * s, q.z - cz + q.F.z * a + q.U.z * h + q.R.z * s);
    // (all of it a little further in than what is drawn: a car does not spot
    // itself with its own shadow)
    for (let i = 0; i < n * 3; i += 3) {
      if (W[i / 3]) put(at[i], at[i + 1] + q.lift[W[i / 3]], at[i + 2] * 0.93);
      else put(at[i] - N[i] * IN, at[i + 1] - N[i + 1] * IN, at[i + 2] - N[i + 2] * IN);
    }
    for (const i of tri) I.push(o + i);
    // (as wide as the sills: no light comes through between them and the floor)
    const l = K.long - 0.03, w = K.wide - 0.015, k = 0.24;
    for (const [a, s] of [[l, w - k], [l - k, w], [k - l, w], [-l, w - k], [-l, k - w], [k - l, -w], [l - k, -w], [l, k - w]]) put(a, K.low - 0.01, s);
    for (let i = 1; i < 7; i++) I.push(o + n, o + n + i, o + n + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, material);
  m.name = 'shade of the cars';
  m.castShadow = true;
  m.layers.set(LAYER_SHADE);
  m.layers.enable(LAYER_SHADE_FAR);
  return m;
}

// --------------------------------------------------------------- all of them ---
const REACH = 480, HOME = 700; // (m) none is drawn beyond; the middle of the object may be so far from the eye
const MOVE = 1.5, TURN = 0.16; // so much, and what is drawn is chosen again

export class Cars {
  constructor({ shadows = false, layer = 0, low = false } = {}) {
    this.tiles = new Map();
    this.near = low ? 8 : 24; // (m) where the finest shape ends, then the middle one
    this.mid = low ? 50 : 75;
    this.rooms = low ? [2, 14, 64] : [6, 26, 64]; // for how many cars of each level there is room
    this.fresh = false;
    this.at = null;
    // (right after the ground, which is at 2: the shade lies on it)
    const [mesh, under] = [[carMaterial(), 2.5], [underMaterial(), 2.4]].map(([m, order]) => {
      const o = new THREE.Mesh(new THREE.BufferGeometry(), m);
      o.name = m.name;
      o.frustumCulled = false;
      o.receiveShadow = shadows;
      o.renderOrder = order;
      o.layers.set(layer);
      return o;
    });
    this.mesh = mesh;
    this.under = under;
    mesh.visible = false;
    mesh.add(under);
  }

  addTile(key, parked) {
    if (!parked.length) return;
    this.tiles.set(key, parked);
    this.fresh = true;
  }

  removeTile(key) {
    const list = this.tiles.get(key);
    if (!list) return;
    this.tiles.delete(key);
    for (const q of list) this._free(q);
    this.fresh = true;
  }

  _free(q) {
    if (q.level >= 0) this.empty[q.level].push(q.slot);
    q.level = q.slot = -1;
  }

  // Room for so many cars of each level: the points of a level together. Later
  // on, more room for the far ones: what is written stays.
  _room() {
    const old = this.lists && this.lists.map((b) => b.array);
    const big = [0, 1, 2].map((l) => Math.max(...LIB.map((K) => K.levels[l].n)) + LAID), corners = [0, 1, 2].map((l) => Math.max(...LIB.map((K) => K.levels[l].I.length)));
    const n = this.rooms.reduce((s, r, l) => s + r * big[l], 0), g = this.mesh.geometry, h = this.under.geometry;
    this.first = [0, this.rooms[0] * big[0], this.rooms[0] * big[0] + this.rooms[1] * big[1]];
    this.big = big;
    if (old) for (let i = this.rooms[2] - 1; i >= this.held; i--) this.empty[2].push(i);
    else this.empty = this.rooms.map((r) => Array.from({ length: r }, (_, i) => r - 1 - i));
    this.held = this.rooms[2];
    this.mark = NaN; // (no triangles yet)
    g.dispose();
    h.dispose();
    const add = (name, a, width, unit = false) => g.setAttribute(name, new THREE.BufferAttribute(a, width, unit).setUsage(THREE.DynamicDrawUsage)), way = new THREE.InterleavedBuffer(new Int8Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    add('position', new Float32Array(n * 3), 3);
    add('uv', new Uint16Array(n * 2), 2, true);
    add('aTint', new Uint8Array(n * 4), 4, true);
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(way, 3, 0, true));
    g.setAttribute('aDark', new THREE.InterleavedBufferAttribute(way, 1, 3, true));
    for (const k in g.attributes) h.setAttribute(k, g.attributes[k]);
    for (const [o, size] of [[g, this.rooms.reduce((s, r, l) => s + r * corners[l], 0)], [h, this.rooms.reduce((s, r) => s + r, 0) * LAID_TRI]]) {
      o.setIndex(new THREE.BufferAttribute(new Uint32Array(size), 1).setUsage(THREE.DynamicDrawUsage));
      o.setDrawRange(0, 0);
    }
    this.lists = [g.attributes.position, g.attributes.uv, g.attributes.aTint, way];
    if (old) this.lists.forEach((b, i) => b.array.set(old[i]));
  }

  // The middle of them all goes to another place: its points stay where they are.
  _move(x, y, z) {
    const p = this.mesh.position, dx = x - p.x, dy = y - p.y, dz = z - p.z, P = this.lists[0], a = P.array;
    p.set(x, y, z);
    this.mesh.updateMatrixWorld();
    for (const list of this.tiles.values()) for (const q of list) {
      if (q.level < 0) continue;
      const o = (this.first[q.level] + q.slot * this.big[q.level]) * 3, n = (LIB[q.kind].levels[q.level].n + LAID) * 3;
      for (let i = o; i < o + n; i += 3) {
        a[i] -= dx;
        a[i + 1] -= dy;
        a[i + 2] -= dz;
      }
      P.addUpdateRange(o, n);
    }
    P.needsUpdate = true;
  }

  // The points of a car, at a level.
  _write(q, l) {
    if (!this.empty[l].length) return false;
    this._free(q);
    q.level = l;
    q.slot = this.empty[l].pop();
    const { at, N, T, S, W, n } = LIB[q.kind].levels[l], o = this.first[l] + q.slot * this.big[l], [P, uv, C, way] = this.lists.map((b) => b.array), { F, U, R, lift, laid, tint } = q, { x: ox, y: oy, z: oz } = this.mesh.position;
    const x = q.x - ox, y = q.y - oy, z = q.z - oz;
    for (let i = 0; i < n; i++) {
      const a = at[i * 3], h = at[i * 3 + 1] + lift[W[i]], s = at[i * 3 + 2], u = N[i * 3], v = N[i * 3 + 1], w = N[i * 3 + 2], k = o + i;
      P[k * 3] = x + F.x * a + U.x * h + R.x * s;
      P[k * 3 + 1] = y + F.y * a + U.y * h + R.y * s;
      P[k * 3 + 2] = z + F.z * a + U.z * h + R.z * s;
      way[k * 4] = F.x * u + U.x * v + R.x * w;
      way[k * 4 + 1] = F.y * u + U.y * v + R.y * w;
      way[k * 4 + 2] = F.z * u + U.z * v + R.z * w;
      way[k * 4 + 3] = -127;
      uv[k * 2] = T[i * 2];
      uv[k * 2 + 1] = T[i * 2 + 1];
      C[k * 4] = tint[0];
      C[k * 4 + 1] = tint[1];
      C[k * 4 + 2] = tint[2];
      C[k * 4 + 3] = S[i];
    }
    for (let i = 0; i < LAID; i++) {
      const k = o + n + i;
      P[k * 3] = laid[i * 3] - ox;
      P[k * 3 + 1] = laid[i * 3 + 1] - oy;
      P[k * 3 + 2] = laid[i * 3 + 2] - oz;
      way[k * 4] = way[k * 4 + 2] = 0;
      way[k * 4 + 1] = 127;
      way[k * 4 + 3] = 127 * DARK[Math.floor(i / WIDE)] * ACROSS[i % WIDE];
    }
    this.lists.forEach((b, i) => {
      const w = [3, 2, 4, 4][i];
      b.addUpdateRange(o * w, (n + LAID) * w);
      b.needsUpdate = true;
    });
    return true;
  }

  // Once per picture, when the camera is in its place. all: nothing is put off.
  update(camera, all = false) {
    if (!LIB || (!this.tiles.size && !this.mesh.visible)) return;
    camera.updateMatrixWorld();
    if (LAST.distanceTo(camera.position) > 0.004) {
      LAST.copy(camera.position);
      MODE.value = (MODE.value + 1) % 7;
    }
    const e = camera.matrixWorld.elements, x = e[12], y = e[13], z = e[14], A = this.at;
    if (!this.fresh && !all && A && Math.hypot(x - A.x, y - A.y, z - A.z) < MOVE && e[8] * A.bx + e[9] * A.by + e[10] * A.bz > Math.cos(TURN)) return;
    this.at = { x, y, z, bx: e[8], by: e[9], bz: e[10] };
    this.fresh = false;
    if (!this.empty) this._room();
    const p = this.mesh.position;
    // (its middle moves with the eye: no point is far from it)
    if (!this.placed || Math.hypot(x - p.x, z - p.z) > HOME) this._move(Math.round(x), Math.round(y), Math.round(z));
    if (!this.placed) this.placed = all = true;
    // ---- those that may be seen, the nearest first
    const list = [], wide = 1 / camera.projectionMatrix.elements[0], ahead = MOVE + 4;
    for (const tile of this.tiles.values()) for (const q of tile) {
      const X = q.x - x, Y = q.y - y, Z = q.z - z;
      q.d = Math.hypot(X, Y, Z);
      if (q.d > REACH) {
        if (q.level >= 0) this._free(q);
        continue;
      }
      const deep = -(e[8] * X + e[9] * Y + e[10] * Z), side = Math.abs(e[0] * X + e[1] * Y + e[2] * Z);
      q.seen = q.d < 7 || (deep > -ahead && side < Math.max(0, deep) * (wide + TURN * (1 + wide * wide) * 1.3) + ahead);
      list.push(q);
    }
    list.sort((a, b) => a.d - b.d);
    // ---- the level of each; few are written in one picture
    const left = this.rooms.slice();
    for (const q of list) {
      let l = q.d < this.near * (q.level === 0 ? 1.15 : 1) ? 0 : q.d < this.mid * (q.level === 1 ? 1.1 : 1) ? 1 : 2;
      if (!q.seen && l < 2) l = q.level >= 0 ? q.level : 2;
      while (l < 2 && !left[l]) l++;
      left[l]--;
      q.want = l;
    }
    if (left[2] < 0) {
      this.rooms[2] = Math.ceil((this.rooms[2] - left[2]) * 1.4);
      this._room();
    }
    let work = all ? Infinity : 4, mark = 0;
    for (const q of list) {
      if (q.level === q.want) continue;
      const cost = [4, 1, 0.3][q.want];
      if (work < cost && q.level >= 0) {
        this.fresh = true; // (the next one)
        continue;
      }
      if (this._write(q, q.want)) {
        work -= cost;
        mark = NaN; // (another shape in this place)
      } else this.fresh = true;
    }
    // (the same ones as before: their triangles are there already)
    for (const q of list) if (q.seen && q.level >= 0) mark += Math.imul(q.slot * 3 + q.level + 1, 0x9e3779b1) >>> 0;
    if (mark === this.mark) return;
    this.mark = mark;
    // ---- their triangles, and those of the shades
    const both = [this.mesh.geometry, this.under.geometry], [to, laid] = both.map((g) => g.index.array);
    let o = 0, u = 0;
    for (const q of list) {
      if (!q.seen || q.level < 0) continue;
      const { I, n } = LIB[q.kind].levels[q.level], a = this.first[q.level] + q.slot * this.big[q.level];
      for (let i = 0; i < I.length; i++) to[o++] = a + I[i];
      for (let i = 0; i < LAID_TRI; i++) laid[u++] = a + n + GRID[i];
    }
    both.forEach((g, i) => {
      const count = i ? u : o;
      g.index.clearUpdateRanges();
      g.index.addUpdateRange(0, count);
      g.index.needsUpdate = count > 0;
      g.setDrawRange(0, count);
    });
    this.mesh.visible = o > 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.under.geometry.dispose();
    this.tiles.clear();
    disposeCars();
  }
}
