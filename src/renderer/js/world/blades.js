// Grass, blade by blade, wherever the ground says it grows (ground.js): on the
// verge, in the meadows, between the stones, up to the crumbled edge of the
// asphalt. It is no carpet of tufts laid on the ground: each blade is rooted
// in what the ground shows there, takes its colour, and there are fewer and
// shorter ones toward the gravel, the bare soil and the shade of the trees.
//
// How: the ground around the camera is drawn from above, now and then, in a
// small picture (its colour, how much grass grows and how tall, and in its
// depth how high it lies); the blades, the same few patches of them drawn
// again and again around the camera, read that picture at their root.
//
// Blade by blade close to the camera; further on strips of grass a metre wide
// and more, each a picture (plants.js), thick at the foot and ragged on top:
// they hide the ground behind one another, as grass does when it is seen from
// the road. The crops of the fields (crops.js) are such strips too, in rows.
import * as THREE from 'three';
import { atOnce } from './slices.js';
import { mulberry32 } from './noise.js';
import { withCloudShadow, windGLSL, WEATHER } from './weather.js';
import { CAPTURE, BLOOM_GLSL, PETAL_GLSL, VALLEY_GLSL, LUSH_GLSL } from './ground.js';
import { plantAtlas, PLANTS, PLANT_GAIN } from './plants.js';
import { CROPS, WAYS } from './crops.js';
import { GroundBands } from './groundbands.js';
import { seasoned } from './season.js';

export const LAYER_GROUND = 3; // what lies on the ground: the terrain, the road, the pavements

// ------------------------------------------------ the ground from above ---
const UP = 200; // the camera hangs that much above the ground (m)
class GroundMap {
  constructor(size, res, step) {
    Object.assign(this, { size, res, step });
    this.rt = this.target();
    this.bands = new GroundBands(this); // (while one rides: a piece at a time)
    const h = size / 2;
    this.cam = new THREE.OrthographicCamera(-h, h, h, -h, 1, UP * 2);
    this.cam.rotation.x = -Math.PI / 2; // (north up)
    this.cam.layers.set(LAYER_GROUND);
    this.at = null;
    this.version = -1;
    this.uniforms = { map: { value: this.rt.texture }, z: { value: this.rt.depthTexture }, box: { value: new THREE.Vector4() }, y: { value: new THREE.Vector2() } };
  }

  target() {
    const { res } = this;
    return new THREE.WebGLRenderTarget(res, res, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
      depthTexture: new THREE.DepthTexture(res, res, THREE.FloatType),
    });
  }

  stale(x, z, version) {
    return !this.at || version !== this.version || Math.hypot(x - this.at.x, z - this.at.z) > this.step;
  }

  // The same a little at a time: true, as long as it is not whole.
  slowly(renderer, scene, x, y, z, version, tiles) {
    const { bands, at } = this, far = Math.hypot(x - at.x, z - at.z);
    if (far > this.size * 0.4) return false; // (elsewhere: at once)
    if (!bands.job && (far > this.step * 0.6 || !bands.same(version, tiles))) bands.begin(renderer, x, y, z, version, tiles);
    return true;
  }

  draw(renderer, scene, x, y, z, version) {
    this.bands.job = null;
    const at = this.place(x, y, z);
    this.shoot(renderer, scene, this.rt, at, [0, 0, this.res, this.res]);
    this.use(this.rt, this.place(x, y, z), version);
  }

  use(rt, at, version) {
    this.rt = rt;
    this.uniforms.map.value = rt.texture;
    this.uniforms.z.value = rt.depthTexture;
    this.at = at;
    this.version = version;
  }

  // One piece of it: [x, y, w, h], in pixels.
  shoot(renderer, scene, rt, at, [px, py, pw, ph]) {
    const cam = this.cam, h = this.size / 2, k = this.size / this.res;
    Object.assign(cam, { left: px * k - h, right: (px + pw) * k - h, bottom: py * k - h, top: (py + ph) * k - h });
    cam.updateProjectionMatrix();
    cam.position.set(at.x, at.y + UP, at.z);
    cam.updateMatrixWorld();
    rt.viewport.set(px, py, pw, ph);
    rt.scissor.set(px, py, pw, ph);
    rt.scissorTest = true;
    const old = { rt: renderer.getRenderTarget(), auto: renderer.shadowMap.autoUpdate, bg: scene.background, a: renderer.getClearAlpha(), c: renderer.getClearColor(new THREE.Color()) };
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    renderer.setClearColor(0, 0);
    CAPTURE.value = 1;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    CAPTURE.value = 0;
    renderer.setRenderTarget(old.rt);
    renderer.setClearColor(old.c, old.a);
    scene.background = old.bg;
    renderer.shadowMap.autoUpdate = old.auto;
  }

  // Seen from there, by whole pixels: the picture does not swim under the blades.
  place(x, y, z) {
    const px = this.size / this.res, cam = this.cam;
    x = Math.round(x / px) * px;
    z = Math.round(z / px) * px;
    // its depth, read back as a height: a + b * depth
    const P = cam.projectionMatrix.elements, rev = !!cam.reversedDepth, d = (e) => {
      const n = P[10] * -e + P[14];
      return rev ? n : n * 0.5 + 0.5;
    };
    const d0 = d(100), d1 = d(300), b = 200 / (d0 - d1);
    return { x, y, z, a: y + UP - 100 - b * d0, b };
  }

  dispose() {
    this.bands.dispose();
    this.rt.depthTexture.dispose();
    this.rt.dispose();
  }
}

// ------------------------------------------------------------ the blades ---
// Rings around the camera: up to `far` metres (from the one before, or `from`),
// patches of `size` m with so many blades a square metre, `rows` pieces each,
// so wide (m); or so many `tufts`, strips so wide (m), `big` times as large as
// they grow.
const RINGS = {
  high: [
    { far: 8, size: 2, per: 520, rows: 3, wide: 0.0023 },
    { far: 22, size: 5, per: 150, rows: 2, wide: 0.0044 },
    { from: 1.5, far: 12, size: 3, tufts: 22, wide: 0.42, big: 1.02 },
    { far: 32, size: 6, tufts: 9, wide: 0.66, big: 1.1 },
    { far: 84, size: 14, tufts: 2.6, wide: 1.1, big: 1.3 },
    { far: 200, size: 30, tufts: 0.5, wide: 2.8, big: 1.8 },
  ],
  medium: [
    { far: 6, size: 2, per: 300, rows: 3, wide: 0.003 },
    { far: 15, size: 5, per: 60, rows: 2, wide: 0.006 },
    { from: 1, far: 11, size: 3, tufts: 22, wide: 0.42, big: 1.02 },
    { far: 28, size: 6, tufts: 8.5, wide: 0.66, big: 1.12 },
    { far: 72, size: 14, tufts: 2.3, wide: 1.15, big: 1.35 },
    { far: 170, size: 30, tufts: 0.45, wide: 3, big: 1.9 },
  ],
  low: [
    { far: 4.5, size: 1.5, per: 110, rows: 2, wide: 0.0046 },
    { from: 0, far: 9, size: 3, tufts: 22, wide: 0.42, big: 1.05 },
    { far: 24, size: 6, tufts: 8, wide: 0.66, big: 1.15 },
    { far: 64, size: 14, tufts: 2, wide: 1.25, big: 1.45 },
    { far: 150, size: 30, tufts: 0.42, wide: 3.2, big: 2 },
  ],
};
// (in medium, from 11 to 72 m: short tufts of the same height, all as wide as five times that, lay there
// like scales, in rows. As many of them, but each its own height and width; the tall ones have that already;
// not where snow lies, the meadow sinks into it then: they would come through)
const ODD_HERE = ['float tus1 = 0.0;', 'float odd1 = 0.0;\n  float tus1 = 0.0;'];
const ODD_SIZE = [
  'float size = (0.8 + 0.42 * aMore.x)',
  `odd1 = uRing.x > 8.0 && uRing.x < 30.0 && leaves <= blades ? uOdd : 0.0;
        float odd = odd1 * (1.0 - smoothstep(0.3, 0.55, tall));
        float size = mix(0.8 + 0.42 * aMore.x, 0.68 + 1.35 * aMore.x * aMore.x * aMore.x, odd)`,
];
const ODD_WIDTH = ['broad = 0.5 * uBlade.y * (0.8 + 0.4 * aMore.y)', 'broad = 0.5 * uBlade.y * (0.8 + 0.4 * aMore.y) * mix(1.0, mix(1.35, 0.6, aMore.x), odd)'];
// (half a metre at most, or as large as the largest there were: a grass of a metre was a pale bush)
const ODD_MOST = ['mag = size * uBlade.z;', 'if (odd > 0.0) size = min(size, max(2.0, 0.5 / (TS[kind].y * uBlade.z)));\n        mag = size * uBlade.z;'];
// (a low one stands in the shade of the others, a high one in the sun: as light as before on the whole)
const ODD_LIGHT = [
  '* (0.86 + 0.28 * aMore.z);',
  `* (0.86 + 0.28 * aMore.z);
  if (!fern1) vBlade *= mix(1.0, 0.645 + aMore.x * aMore.x * (1.0 - 0.35 * max(tus1, 0.0)), odd1 * (1.0 - smoothstep(35.0, 72.0, d)));`,
];
// (their soft edges are left to the samples of a pixel; the alpha of the
// picture says something else, see pipeline.js: it is not written)
const KEEP_ALPHA = { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

function patchGeometry(ring, seed) {
  const { size, per, rows } = ring, n = Math.round(per * size * size), rnd = mulberry32(seed);
  const V = rows * 2 + 1, pos = new Float32Array(n * V * 3), root = new Float32Array(n * V * 4), more = new Float32Array(n * V * 4), idx = [];
  // they grow in small clumps, fanning out from their middle
  let cx = 0, cz = 0, left = 0;
  for (let k = 0; k < n; k++) {
    if (left-- <= 0) {
      cx = rnd();
      cz = rnd();
      left = 2 + Math.floor(rnd() * 9);
    }
    const a = rnd() * 6.2832, r = (0.05 * Math.sqrt(rnd()) * (rows > 1 ? 1 : 2.5)) / size;
    const x = (cx + Math.cos(a) * r + 1) % 1, z = (cz + Math.sin(a) * r + 1) % 1;
    const lean = a + (rnd() - 0.5) * 1.6, keep = rnd(), h = rnd(), w = rnd(), c = rnd(), any = rnd();
    for (let v = 0; v < V; v++) {
      const o = k * V + v, t = Math.floor(v / 2) / rows;
      pos.set([v === V - 1 ? 0 : v % 2 ? 1 : -1, t, 0], o * 3);
      root.set([x, z, lean, keep], o * 4);
      more.set([h, w, c, any], o * 4);
    }
    const b = k * V;
    for (let q = 0; q < rows; q++) {
      const s = b + q * 2;
      if (q < rows - 1) idx.push(s, s + 1, s + 2, s + 2, s + 1, s + 3);
      else idx.push(s, s + 1, s + 2);
    }
  }
  return patches(pos, root, more, idx);
}

// Tufts: one upright strip each, one to a cell of a grid (m x m of them in a
// patch), so that no ground is left bare between them by chance.
const across = ({ size, tufts }) => Math.round(Math.sqrt(tufts) * size);
function tuftGeometry(ring, seed) {
  const m = across(ring), n = m * m, rnd = mulberry32(seed), pos = new Float32Array(n * 12), root = new Float32Array(n * 16), more = new Float32Array(n * 16), idx = [];
  const mix = (l) => {
    for (let k = l.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1)), t = l[k];
      l[k] = l[j];
      l[j] = t;
    }
    return l;
  };
  // (in any order: the first ones alone are still everywhere, see thin();
  // another order says which ones stay where few grow)
  const cells = mix(Array.from({ length: n }, (_, k) => k)), rank = mix(Array.from({ length: n }, (_, k) => k));
  for (let k = 0; k < n; k++) {
    const c = cells[k], at = [((c % m) + 0.08 + 0.84 * rnd()) / m, (Math.floor(c / m) + 0.08 + 0.84 * rnd()) / m, rnd() * 6.2832, (rank[k] + rnd()) / n], q = [rnd(), rnd(), rnd(), rnd()];
    for (let v = 0; v < 4; v++) {
      pos.set([v & 1 ? 1 : -1, v >> 1, 0], (k * 4 + v) * 3);
      root.set(at, (k * 4 + v) * 4);
      more.set(q, (k * 4 + v) * 4);
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3);
  }
  return patches(pos, root, more, idx);
}

function patches(pos, root, more, idx) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  // (three.js lights a geometry without normals by the flat side of each
  // triangle: black blades. The shader has the real ones, of the ground)
  g.setAttribute('normal', g.attributes.position);
  g.setAttribute('aRoot', new THREE.BufferAttribute(new Float32Array(root), 4));
  g.setAttribute('aMore', new THREE.BufferAttribute(new Float32Array(more), 4));
  g.setIndex(idx);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(512 * 3), 3);
  at.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPatch', at);
  g.instanceCount = 0;
  return g;
}

// Dead leaves lying on the ground: small folded lozenges, where the ground
// has a litter, and a few blown out of it.
const LEAVES = { high: { far: 17, size: 4, per: 130 }, medium: { far: 11, size: 4, per: 80 }, low: null };

function leafGeometry({ size, per }, seed) {
  const n = Math.round(per * size * size), rnd = mulberry32(seed), pos = [], root = [], more = [], idx = [];
  for (let k = 0; k < n; k++) {
    const r = [rnd(), rnd(), rnd() * 6.2832, rnd()], m = [rnd(), rnd(), rnd(), rnd()];
    // (along it, across it, how far its side is lifted)
    for (const p of [[-1, 0, 0], [0.12, -0.62, 1], [1, 0, 0], [0.12, 0.62, 1]]) {
      pos.push(...p);
      root.push(...r);
      more.push(...m);
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
  }
  return patches(pos, root, more, idx);
}

const VERT = `
attribute vec4 aRoot; // place in the patch, way it leans, which ones stay when there are fewer
attribute vec4 aMore; // height, width, colour, any
attribute vec3 aPatch; // corner of the patch, and how it is turned
uniform sampler2D uGmMap;
uniform highp sampler2D uGmZ;
uniform vec4 uGmBox; // middle of the picture, 1 / its size, its pixels
uniform vec2 uGmY;
uniform vec4 uRing; // from, to (m), all gone at, tufts across a patch
uniform vec3 uBlade; // size of the patch, width, how many times as large
uniform vec2 uOrigin;
uniform float uWindTime;
uniform float uSoft; // how soft the colour of the ground is read
uniform vec2 uUp; // how high up we are (m); the share of the tufts that is drawn
varying vec3 vBlade;
varying float vThrough;
varying float vSteep; // (in the snow, on a steep ground: how level it is there, 0 to 1; 2: nothing to say)
// (the grass that stands beside the road, see ground.js: 0.78 high. Blades thinner than a pixel go by there, close to
// the eye: from a few metres on fewer ears, less light and shade from one to the next, else it glitters as one rides)
float gmCalm(float tall, float d) { return smoothstep(0.73, 0.765, tall) * (1.0 - smoothstep(0.795, 0.83, tall)) * smoothstep(3.5, 9.0, d); }
uniform float uSunk; // (1 where the meadow stands in the snow: this grass lies under it, or its ends come through)
float gmLaid(float tall) { return tall * (1.0 - 0.75 * uSunk * smoothstep(0.7, 0.76, tall) * (1.0 - smoothstep(0.795, 0.83, tall))); }
varying vec4 vTuft; // in the picture; across the strip; how much lower its ends are (+ 1: a crop)
${windGLSL}
float gmY(ivec2 p) { return uGmY.x + uGmY.y * texelFetch(uGmZ, p, 0).r; }
// which way the ground faces there (y: its height). At a brink, as on its gentler
// side: a plant leans out over nothing otherwise, black against the sky
vec3 gmN(ivec2 p, float y, float s) {
  float a = gmY(p + ivec2(2, 0)) - y, b = y - gmY(p - ivec2(2, 0)), c = gmY(p + ivec2(0, 2)) - y, e = y - gmY(p - ivec2(0, 2));
  return normalize(vec3(abs(a) < abs(b) ? -a : -b, 2.0 * s, abs(c) < abs(e) ? c : e));
}
`;
// where the root of the blade (of the leaf) is
const ROOT = `
  // --- its root: where, on what ground
  vec2 rp = aRoot.xy - 0.5;
  float turn = floor(aPatch.z + 0.5), lean = aRoot.z;
  if (turn > 3.5) { rp.x = -rp.x; lean = 3.14159 - lean; turn -= 4.0; }
  if (turn > 1.5) { rp = -rp; lean += 3.14159; turn -= 2.0; }
  if (turn > 0.5) { rp = vec2(-rp.y, rp.x); lean += 1.5708; }
  vec2 root = aPatch.xy + (rp + 0.5) * uBlade.x;
  vec2 gu = (root - uGmBox.xy) * uGmBox.z;
  gu = vec2(gu.x + 0.5, 0.5 - gu.y);
  float tall = 0.0, blades = 0.0;
  vSteep = 2.0;
  vec3 objectNormal = vec3(0.0, 1.0, 0.0), P0 = vec3(root.x, 0.0, root.y), P1 = P0, P2 = P0, soil = vec3(0.0);
`;
const NORMAL = `${ROOT}  float d = distance(cameraPosition.xz - uOrigin, root) + (aRoot.w - 0.5) * 0.2 * uRing.x;
  if (d >= uRing.x && d < uRing.y && gu.x > 0.01 && gu.y > 0.01 && gu.x < 0.99 && gu.y < 0.99) {
    ivec2 gp = ivec2(gu * uGmBox.w);
    float pack = texelFetch(uGmMap, gp, 0).a;
    if (pack > 63.5) pack = 0.0; // (a field: see TUFT)
    if (pack < 0.0) {
      blades = fract(-pack) / 0.98;
      tall = 0.28;
    } else {
      blades = floor(pack) / 31.0;
      tall = gmLaid(fract(pack) / 0.98);
    }
    // (none where nothing was drawn, or where only a few grow: the others stay)
    blades *= 1.0 - smoothstep(uRing.z * 0.5, uRing.z, d) * 0.75;
    if (aRoot.w < blades) {
      soil = textureLod(uGmMap, gu, uSoft).rgb;
      float y = gmY(gp), s = 1.0 / (uGmBox.z * uGmBox.w);
      objectNormal = gmN(gp, y, s);
      if (uSunk > 0.0) vSteep = objectNormal.y;
      // (a cut in the ground, the edge of a pavement, the brink of a rock: no slope there)
      objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, objectNormal.y > 0.7 ? 1.0 : 0.72 * smoothstep(0.25, 0.55, objectNormal.y)));
      P0.y = y - 0.012;
    }
  }
  float h2 = aMore.x * aMore.x;
  // (most of them short, a few stand out)
  float high = mix(0.055, 0.34, tall * tall * (1.6 - 0.6 * tall)) * (0.45 + 0.6 * aMore.x + 0.75 * h2 * h2 * h2 * (1.0 - 0.7 * gmCalm(tall, d))) * (0.55 + 0.45 * smoothstep(aRoot.w, aRoot.w + 0.35, blades)) * (1.0 - 0.9 * smoothstep(uRing.z * 0.78, uRing.z, d));
  if (soil.g <= 0.0 || aRoot.w >= blades) high = 0.0;
  // --- how it stands: up, leaning, bent by the wind
  vec2 away2 = vec2(cos(lean), sin(lean)), w0 = root + uOrigin;
  float gust = windGust(w0), bend = (0.25 + 0.75 * aMore.w) * 0.75;
  vec2 sway = windSway(w0 + aMore.xy * 3.0, gust, 2.3) * 0.42, tip = away2 * bend + WIND_DIR * sway.x + vec2(-WIND_DIR.y, WIND_DIR.x) * sway.y;
  P1 = P0 + vec3(tip.x * 0.22, 0.62, tip.y * 0.22) * high;
  P2 = P0 + vec3(tip.x, 1.0 - 0.3 * min(dot(tip, tip), 1.6), tip.y) * high;
  float bt = position.y;
  vec3 bp = mix(mix(P0, P1, bt), mix(P1, P2, bt), bt);
  // its flat side, turned a little to the eye (a blade seen edge on is lost)
  vec3 right = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
  vec3 flat3 = vec3(-away2.y, 0.0, away2.x);
  flat3 = normalize(flat3 + right * (dot(flat3, right) < 0.0 ? -0.7 : 0.7));
  float broad = uBlade.y * (0.6 + 0.9 * aMore.y) * (0.6 + 0.4 * tall) * (1.0 - 0.75 * bt * bt);
  bp += flat3 * (position.x * (high > 0.0 ? broad : 0.0));
  // (the light of the ground, hardly turned by the blade: they are one)
  vec3 face = normalize(cross(flat3, mix(P1 - P0, P2 - P1, bt) + vec3(0.0, 1e-4, 0.0)));
  if (dot(face, (cameraPosition - vec3(uOrigin.x, 0.0, uOrigin.y)) - bp) < 0.0) face = -face;
  objectNormal = normalize(objectNormal + face * 0.28 + flat3 * position.x * 0.2);
  // --- its colour: the ground's at the root, then its own green, a dry one here and there
  float sl = dot(soil, vec3(0.2126, 0.7152, 0.0722));
  vec3 own = mix(vec3(0.66, 1.16, 0.3), vec3(0.95, 1.08, 0.36), aMore.z);
  if (aMore.w > 0.9) own = vec3(1.5, 1.02, 0.46);
  vec3 leaf = mix(soil, own * sl, 0.62) * (1.3 + 0.55 * aMore.z);
  float deep = blades * smoothstep(0.02, 0.2, high);
  vBlade = mix(soil * mix(1.0, 0.72, deep), leaf * (1.0 + 0.45 * bt), smoothstep(0.0, 0.5, bt) * (1.0 - 0.45 * gmCalm(tall, d)));
  vThrough = bt * (0.35 + 0.65 * aMore.x);
`;

// A tuft: its root and what grows there choose which one, how large it is. In a
// field each strip takes its place in the rows: the one place of them that lies
// in its own square of the grid (none: it is not drawn).
const LIST = Object.values(PLANTS), NUM = LIST.length;
const each = (f, type = 'vec2') => `${type}[${NUM}](${LIST.map((p) => `${type}(${f(p).map((v) => v.toFixed(5)).join(', ')})`).join(', ')})`;
const TUFT = `${ROOT}
  const vec2 LD_W[64] = ${WAYS};
  const vec2 TS[${NUM}] = ${each((p) => [p.w, p.h])}; // metres
  const vec2 TR[${NUM}] = ${each((p) => [p.y / 2048, p.r / 2048])}; // rows of the picture
  // (their own hue, beside the one of the ground)
  const vec3 TC[${NUM}] = ${each((p) => p.hue, 'vec3')};
  // (the crops: how long a strip, metres between two rows, along the row or turned to the eye, which plant)
  const vec4 CR[${CROPS.length}] = vec4[${CROPS.length}](${CROPS.map((c) => `vec4(${(c.along || 0).toFixed(2)}, ${(c.gap || 1).toFixed(2)}, ${(c.row || 0).toFixed(1)}, ${c.plant ? PLANTS[c.plant].at : 0}.0)`).join(', ')});
  float high = 0.0, broad = 0.0, deep = 1.0, tops = 0.0, last1 = 0.0, leaves0 = 0.0, there = 0.0, mag = 1.0, taper = 1.0, bends = 1.0, eye = 0.9, d = 0.0, over = 0.0;
  float sort1 = 0.0; // (which flowers)
  int kind = 0;
  ivec2 gi = ivec2(-1);
  bool field = false, turf = false;
  float tus1 = 0.0; // (grass grows in clumps, of a metre or so: 1 in the middle of one, -1 in the hollow beside it)
  vec2 way = vec2(cos(lean), sin(lean));
  if (gu.x > 0.01 && gu.y > 0.01 && gu.x < 0.99 && gu.y < 0.99) {
    ivec2 gp = ivec2(gu * uGmBox.w);
    float pack = texelFetch(uGmMap, gp, 0).a, leaves = 0.0;
    if (pack > 63.5) {
      field = true;
      int code = int(pack + 0.5) - 64;
      vec4 C = CR[min(code >> 6, ${CROPS.length - 1})];
      if (C.x > 0.0) {
        float sq = uBlade.x / uRing.w;
        way = LD_W[code & 63];
        vec2 mid = aPatch.xy + (floor((rp + 0.5) * uRing.w) + 0.5) * sq, side = vec2(-way.y, way.x);
        // (one row in two, in four... where there are too few strips for all)
        vec2 pace = C.xy * exp2(max(vec2(0.0), ceil(log2(1.25 * sq / C.xy)))), q0 = vec2(dot(mid + uOrigin, way), dot(mid + uOrigin, side)) / pace, q = q0;
        q.y = floor(q.y) + 0.5;
        q.x = floor(q.x + 0.31 * q.y) + 0.5 - 0.31 * q.y;
        q = (q - q0) * pace;
        vec2 base = root, off = way * q.x + side * q.y;
        root = mid + off;
        off = abs(off);
        gu = (root - uGmBox.xy) * uGmBox.z;
        gu = vec2(gu.x + 0.5, 0.5 - gu.y);
        gp = ivec2(gu * uGmBox.w);
        ivec2 e2 = ivec2(vec2(way.x, -way.y) * (0.46 * pace.x * uGmBox.z * uGmBox.w));
        bool a1 = texelFetch(uGmMap, gp + e2, 0).a == pack, b1 = texelFetch(uGmMap, gp - e2, 0).a == pack;
        if (max(off.x, off.y) <= 0.5 * sq && (a1 || b1)) {
          there = 1.0;
          kind = int(C.w);
          mag = 0.92 + 0.14 * aMore.x;
          broad = (kind == ${PLANTS.wheat.at} ? 0.57 : 0.52) * pace.x;
          taper = C.z > 0.5 ? 0.0 : 0.1;
          if (a1 != b1) {
            // (it goes as far as its field does, not one step less)
            last1 = a1 ? -1.0 : 1.0;
            float to1 = -0.8;
            for (int i = 1; i < 5; i++) {
              if (texelFetch(uGmMap, gp + ivec2(vec2(e2) * (last1 * (0.4 * float(i) - 1.0))), 0).a != pack) break;
              to1 += 0.4;
            }
            root += way * (last1 * 0.5 * (to1 - 1.0) * broad);
            broad *= 0.5 * (to1 + 1.0);
            // (its colour: that of the field, not of the grass beside it)
            gi = a1 ? gp + e2 : gp - e2;
            taper = kind == ${PLANTS.wheat.at} ? 0.14 : 0.5;
          }
          eye = C.z > 0.5 ? 0.36 : 2.2;
          bends = C.z > 0.5 ? 0.25 : 0.8;
          // (the border of a wheat field is no wall: thinner there, uneven, some
          // of it lower, some of it leaning out)
          if (C.z < 0.5) {
            ivec2 e3 = ivec2(vec2(side.x, -side.y) * (0.75 * uGmBox.z * uGmBox.w));
            if (a1 != b1 || texelFetch(uGmMap, gp + e3, 0).a != pack || texelFetch(uGmMap, gp - e3, 0).a != pack) {
              mag *= 0.82 + 0.24 * aMore.y;
              root += side * (0.4 * (aMore.w - 0.5));
              bends = 1.5;
              if (aRoot.w > 0.9) there = 0.0;
            }
          }
          // (wheat behind wheat: only its top is seen, over the row before it)
          vec2 to = normalize(cameraPosition.xz - uOrigin - root + 1e-4) * (1.2 * pace.x * uGmBox.z * uGmBox.w);
          if (C.z < 0.5 && texelFetch(uGmMap, gp + ivec2(vec2(to.x, -to.y)), 0).a == pack) tops = pace.y;
        } else if (C.z > 1.5 && sin(3.14159265 * (dot(base + uOrigin, side) / C.y - 0.5)) > 0.25) {
          // (grass in one alley of two)
          field = false;
          turf = true;
          root = base;
          gu = (root - uGmBox.xy) * uGmBox.z;
          gu = vec2(gu.x + 0.5, 0.5 - gu.y);
          gp = ivec2(gu * uGmBox.w);
          way = vec2(cos(lean), sin(lean));
          blades = 1.0;
          tall = 0.14;
          // (in the shade of the row beside it, as the ground: see land.js)
          float s1 = dot(base + uOrigin, side) - 0.5 * C.y + 1.1 * SUN_AT.x / SUN_AT.y * side.x + 1.1 * SUN_AT.z / SUN_AT.y * side.y;
          deep = 1.0 - 0.62 * smoothstep(0.35, 0.8, 0.5 + 0.5 * cos(6.2831853 * s1 / C.y));
        }
      }
    } else if (pack < 0.0) {
      leaves0 = leaves = floor(-pack) / 31.0;
      blades = fract(-pack) / 0.98;
      tall = 0.35;
    } else {
      blades = floor(pack) / 31.0;
      tall = gmLaid(fract(pack) / 0.98);
    }
    d = distance(cameraPosition.xz - uOrigin, root) + (aMore.x - 0.5) * 0.3 * uRing.x;
    // (a meadow has no holes: only where few grow are there some)
    if (!field) blades = smoothstep(0.0, 0.8, blades);
    if (!field) there = max(blades, leaves * mix(0.6, 0.95, smoothstep(12.0, 30.0, d))) * (1.0 - 0.5 * smoothstep(uRing.z * 0.6, uRing.z, d));
    if (d < uRing.x || d >= uRing.y || aRoot.w >= there) there = 0.0;
    // (a slow graphics card: fewer tufts, but no row of a field goes)
    if (!field && float(gl_VertexID >> 2) >= uUp.y * uRing.w * uRing.w) there = 0.0;
    if (there > 0.0) {
      soil = turf ? vec3(0.085, 0.108, 0.036) * deep : gi.x >= 0 ? texelFetch(uGmMap, gi, 0).rgb : textureLod(uGmMap, gu, field ? 0.0 : uSoft).rgb;
      float y = gmY(gp), s = 1.0 / (uGmBox.z * uGmBox.w), f = aMore.w;
      objectNormal = gmN(gp, y, s);
      if (uSunk > 0.0) vSteep = objectNormal.y;
      // (at the brink of a rock it stands on what is level behind it)
      objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, objectNormal.y > 0.7 ? 1.0 : 0.72 * smoothstep(0.25, 0.55, objectNormal.y)));
      P0 = vec3(root.x, y - 0.012 - 0.004 * uBlade.y, root.y);
      float last = 1.0 - smoothstep(uRing.z * 0.8, uRing.z, d);
      if (field) high = TS[kind].y * mag * last;
      else {
        // (plants of a kind grow together)
        vec2 wr = root + uOrigin;
        float grove = sin(wr.x * 0.31 + 2.1 * sin(wr.y * 0.17)) * sin(wr.y * 0.27 + 1.7 * sin(wr.x * 0.13));
        f = clamp(f + 0.22 * grove, 0.0, 0.999);
        tus1 = clamp(1.8 * sin(wr.x * 2.3 + 1.9 * sin(wr.y * 1.1 + 0.4)) * sin(wr.y * 2.0 + 1.7 * sin(wr.x * 0.9)), -1.0, 1.0) * (1.0 - smoothstep(35.0, 75.0, d));
        const int GRAZED = ${PLANTS.pasture.at}, MEADOW = ${PLANTS.meadow.at}, EARS = ${PLANTS.ears.at}, DRY = ${PLANTS.dry.at}, BLOOM = ${PLANTS.flowers.at}, FERN = ${PLANTS.fern.at}, FALLEN = ${PLANTS.litter.at}, HEATH = ${PLANTS.heath.at};
        vec2 bm = gdBloom(wr, 0.2 * sin(wr.x * 0.61 + 1.7 * sin(wr.y * 0.23)) * sin(wr.y * 0.53 + 1.1 * sin(wr.x * 0.31)));
        if (leaves > blades) kind = grove > 0.22 ? (f < 0.55 ? FERN : GRAZED) : f < 0.46 ? FALLEN : f < 0.54 ? FERN : GRAZED;
        else {
          kind = tall < 0.32 ? (f < 0.8 ? GRAZED : f < 0.93 ? MEADOW : f < 0.97 ? DRY : EARS) : tall < 0.62 ? (f < 0.4 ? GRAZED : f < 0.84 ? MEADOW : f < 0.92 ? DRY : EARS) : f < 0.45 ? MEADOW : f < 0.8 ? EARS : f < 0.88 ? DRY : MEADOW;
          if (kind == EARS && tall > 0.765 && tall < 0.795 && aMore.y > 0.35) kind = MEADOW;
          // (flowers: together in a few places, and one here and there; none so
          // far away that the strips are twice as large, theirs would be too)
          if (aMore.z > 0.985 - 0.5 * bm.x * (tall > 0.765 && tall < 0.795 ? 0.45 : 1.0) && tall > 0.25 && uBlade.z < 1.7 && dot(objectNormal, SUN_AT) > 0.36) {
            kind = BLOOM;
            sort1 = bm.y;
          }
          if (soil.r > soil.g && kind == GRAZED && aMore.z < 0.5) kind = DRY;
          // (the high pastures: coarse, with low bushes; most of them have no
          // flowers: 5)
          if (uUp.x + 240.0 * (aMore.z - 0.5) + 90.0 * grove > 1800.0) {
            kind = HEATH;
            sort1 = aMore.w > 0.96 - 0.6 * bm.x && uBlade.z < 1.7 ? bm.y : 5.0;
          }
        }
        // (at the brink of a rock no fern, and no long strip: half of it would stand
        // out over nothing, black against the sky)
        bool brink = false;
        if (kind == FERN || uBlade.y > 1.2) {
          float reach = max(0.7, 0.6 * uBlade.y);
          int n = int(reach / s) + 1;
          brink = y - min(min(gmY(gp + ivec2(n, 0)), gmY(gp - ivec2(n, 0))), min(gmY(gp + ivec2(0, n)), gmY(gp - ivec2(0, n)))) > 0.3 + reach;
          if (brink && kind == FERN) kind = GRAZED;
        }
        // (little grass grows between dead leaves)
        if (leaves > blades && kind == GRAZED && aMore.y > 0.4) last = 0.0;
        float size = (0.8 + 0.42 * aMore.x) * mix(uRing.x > 20.0 ? 0.8 : 0.62, 1.32, smoothstep(0.1, 0.9, tall)) * (0.62 + 0.38 * smoothstep(aRoot.w, aRoot.w + 0.3, there)) * last;
        if (kind == DRY || kind == BLOOM || kind == EARS) size *= mix(0.55, 1.0, smoothstep(0.2, 0.7, tall));
        // (what is tall already does not grow: its picture would be drawn out. The hollows are only
        // dark: lower, they would show more of the ground, that costs more to draw than the grass)
        size *= 1.0 + (1.25 - 1.15 * smoothstep(0.3, 0.62, tall)) * max(tus1, 0.0);
        mag = size * uBlade.z;
        high = TS[kind].y * mag;
        broad = 0.5 * uBlade.y * (0.8 + 0.4 * aMore.y) * smoothstep(0.0, 0.55, size);
        if (brink && uBlade.y > 1.2) {
          broad = min(broad, 0.25);
          objectNormal = vec3(0.0, 1.0, 0.0);
        }
        // (one whole fern of the two of its strip)
        if (kind == FERN) {
          mag *= 1.35;
          high *= 1.35;
          broad = 0.5 * mag;
          taper = 0.0;
          high *= 1.0 - 0.25 * uSunk; // (the snow weighs on its fronds)
        }
        // (it leans over the asphalt, it does not stand on it: back from where
        // nothing grows, by most of its own width)
        float back = 0.85 * broad;
        int r = int(back * uGmBox.z * uGmBox.w + 0.5);
        vec4 bare = step(abs(vec4(texelFetch(uGmMap, gp + ivec2(r, 0), 0).a, texelFetch(uGmMap, gp - ivec2(r, 0), 0).a, texelFetch(uGmMap, gp + ivec2(0, r), 0).a, texelFetch(uGmMap, gp - ivec2(0, r), 0).a)), vec4(0.999));
        vec2 push = vec2(bare.y - bare.x, bare.z - bare.w);
        push *= back / max(1.0, length(push));
        P0 += vec3(push.x, -dot(objectNormal.xz, push) / objectNormal.y, push.y);
        // (its colour: the ground's there, not the grey of the asphalt)
        if (!turf && bare.x + bare.y + bare.z + bare.w > 0.0) soil = textureLod(uGmMap, gu + vec2(push.x, -push.y) * (1.6 * uGmBox.z), uSoft).rgb;
        // (from some distance: the large shapes of the land, as its ground has them)
        if (!turf && leaves <= blades && d > 14.0 && uUp.x < 2200.0) {
          vec4 v2 = valleyAt(wr, vec2(0.0), vec2(0.0));
          float open2 = smoothstep(14.0, 36.0, d) * (1.0 - smoothstep(1900.0, 2200.0, uUp.x)) * (1.0 - smoothstep(1.02, 1.25, soil.r / max(soil.g, 1e-3))), flat2 = smoothstep(0.78, 0.92, objectNormal.y);
          // (none on bare soil, whose tufts would shine; its shade: the normal stays, the shadows of the trees hold to it)
          soil *= 1.0 - open2 * clamp(dot(v2.xy, SUN_AT.xz) * (0.4 + 0.6 * flat2) / max(dot(objectNormal, SUN_AT), 0.35), -0.4, 0.45);
          // (not in what is mown already)
          flat2 *= VALLEY_USE * smoothstep(0.2, 0.32, tall);
          // (the ground's picture has its rich and dry patches: how tall it grows there tells which;
          // and what is short there is a little yellower: not where the land has made it pale already)
          vec3 lush2 = mix(LUSH_DRY, LUSH_RICH, smoothstep(0.3, 0.6, tall)), land2 = mix(vec3(1.0), valleyTint(soil, v2, flat2), open2);
          soil *= valleyBoth(land2, lush2) / lush2 * mix(vec3(1.0), vec3(0.91, 0.94, 1.07), smoothstep(1.0, 1.3, land2.g) * (1.0 - smoothstep(0.2, 0.85, tall)));
        }
        // (in the woods and on bare soil: dark leaves)
        deep = leaves > blades ? (kind == FERN ? 0.95 : 0.8) : mix(0.78, 1.0, smoothstep(0.15, 0.6, there));
      }
    }
  }
  // --- how it stands: upright, turned to the eye, bent by the wind
  vec2 w0 = root + uOrigin;
  float gust = windGust(w0), bt = position.y;
  vec2 sway = windSway(w0 + aMore.xy * 3.0, gust, 2.3) * 0.3, tip = (vec2(cos(lean), sin(lean)) * 0.16 + WIND_DIR * sway.x + vec2(-WIND_DIR.y, WIND_DIR.x) * sway.y) * (high * bends);
  vec3 look = P0 - (cameraPosition - modelMatrix[3].xyz), flat3 = vec3(way.x, 0.0, way.y);
  vec3 right = normalize(vec3(-look.z, 0.0, look.x) + 1e-4);
  flat3 = normalize(flat3 + right * (dot(flat3, right) < 0.0 ? -eye : eye));
  // (seen from above it leans away from the eye: its side is seen, not its edge)
  over = clamp(-look.y / max(length(look), 0.1), 0.0, 1.0);
  if (field) {
    // (seen from well above a crop the ground shows it)
    float up1 = clamp((-look.y - high) / max(length(look), 0.1), 0.0, 1.0) * smoothstep(6.0, 13.0, length(look));
    high *= 1.0 - (kind == ${PLANTS.wheat.at} ? smoothstep(0.24, 0.42, up1) : smoothstep(0.4, 0.65, up1));
  }
  else tip += normalize(look.xz + 1e-4) * (high * 0.75 * smoothstep(0.08, 0.6, over));
  float up = bt;
  if (tops > 0.0) {
    float s = max(dot(-look, objectNormal) / max(length(look), 0.1), 0.0);
    up = mix(1.0, bt, clamp(1.7 * tops * s / sqrt(max(1.0 - s * s, 0.04)) / max(high, 0.05), 0.25, 1.0));
  }
  // (its foot follows the slope)
  // (its blades spread out from the foot)
  vec3 bp = P0 + flat3 * (position.x * broad * mix(1.0, mix(0.84, 1.2, bt), taper));
  bp.y += -dot(objectNormal.xz, flat3.xz) / max(objectNormal.y, 0.5) * position.x * broad + high * up * (1.0 - 0.3 * taper * smoothstep(0.15, 0.7, over));
  bp.xz += tip * up;
  vTuft = vec4((!field && kind == ${PLANTS.fern.at} ? floor(aMore.w * 7.0) * 0.5 + 0.25 : aMore.w * 7.0) + position.x * (aMore.z > 0.5 ? 1.0 : -1.0) * broad / (TS[kind].x * max(mag, 0.05)), TR[kind].x + TR[kind].y * (0.996 - 0.992 * up), last1 != 0.0 ? 0.5 + 0.5 * last1 * position.x : position.x, taper * TR[kind].y * (!field && (kind == ${PLANTS.flowers.at} || kind == ${PLANTS.heath.at}) ? 0.22 : 1.0) + (field ? 1.0 : 0.0) + 0.1 * sort1);
  // --- its colour: the ground's, and its own green
  // (green leaves are dark: on pale, dry ground they are darker than it is; far
  // away only their light and shade are seen, no more their own hue)
  float sl = dot(soil, vec3(0.2126, 0.7152, 0.0722)), out1 = smoothstep(14.0, 60.0, d);
  float pale = smoothstep(0.72, 0.98, soil.r / max(soil.g, 1e-3)), straw = step(aMore.z, 0.62) * smoothstep(0.85, 1.05, soil.r / max(soil.g, 1e-3)) * step(leaves0, 0.0);
  float sg = sl * (1.0 - 0.42 * smoothstep(0.07, 0.26, sl) * pale);
  vec3 leaf = mix(soil * (sg / max(sl, 1e-3)), TC[kind] * sg, leaves0 > blades ? (kind == ${PLANTS.litter.at} ? 0.35 : 0.88) : 0.42 + 0.2 * blades);
  // (a fern is green, whatever lies under it)
  bool fern1 = !field && kind == ${PLANTS.fern.at};
  if (fern1) leaf = TC[kind] * (max(sg, 0.075) * (0.62 + 0.7 * aMore.x)); // (one stands in the shade of another)
  // (last year's leaves: grey brown, and no light comes through them)
  bool dead1 = !field && kind == ${PLANTS.litter.at};
  if (dead1) leaf = vec3(1.08, 0.98, 0.84) * (sg * mix(0.6, 1.9, aMore.x * aMore.x));
  leaf *= mix(vec3(0.84, 0.92, 0.85), vec3(1.1, 1.02, 0.96), aMore.y) * (0.9 + 0.2 * aMore.z);
  // (in a dry field most of them are dry too)
  leaf = mix(leaf * deep, soil * vec3(1.02, 0.98, 0.84) * (0.86 + 0.36 * aMore.x), 0.8 * straw);
  vBlade = field ? soil * (kind == ${PLANTS.wheat.at} ? 0.74 + 0.5 * aMore.y : 0.88 + 0.24 * aMore.y) : 0.93 * mix(leaf, soil * 0.97, (0.5 + 0.35 * pale) * out1);
  float calm1 = field || leaves0 > blades ? 0.0 : gmCalm(tall, d);
  vCalm = calm1;
  // (from above they are the ground itself)
  if (!field && !fern1) vBlade = mix(vBlade, soil, 0.3 + 0.3 * smoothstep(0.2, 0.55, over) + 0.25 * calm1) * (0.86 + 0.28 * aMore.z);
  // (dark at its foot, light at its tip)
  if (!field) vBlade *= mix(vec3(1.0), mix(vec3(0.58, 0.63, 0.57), vec3(1.2, 1.17, 1.04), bt), smoothstep(0.03, 0.20, high) * (1.0 - 0.5 * calm1));
  // (the clumps are in the light, the hollows between them are not)
  if (!field) vBlade *= mix(vec3(1.0), tus1 > 0.0 ? vec3(1.3, 1.28, 1.16) : vec3(0.46, 0.56, 0.56), (1.0 - 0.5 * calm1) * abs(tus1) * (tus1 > 0.0 ? 1.0 : 1.0 - 0.85 * smoothstep(0.8, 0.98, soil.r / max(soil.g, 1e-3))));
  vThrough = dead1 ? min(up, 0.35) : up;
`;

const LEAF = `${ROOT}
  float d = distance(cameraPosition.xz - uOrigin, root), lies = 0.0;
  if (d < uRing.y && gu.x > 0.02 && gu.y > 0.02 && gu.x < 0.98 && gu.y < 0.98) {
    ivec2 gp = ivec2(gu * uGmBox.w);
    float pack = texelFetch(uGmMap, gp, 0).a;
    // (blown out of the litter: the ground a little further has some)
    ivec2 gq = gp + ivec2(vec2(cos(lean * 3.0), sin(lean * 3.0)) * (aMore.w * aMore.w * 1.9) * uGmBox.z * uGmBox.w);
    float far = texelFetch(uGmMap, gq, 0).a;
    lies = max(pack < 0.0 ? floor(-pack) / 31.0 : 0.0, far < 0.0 ? floor(-far) / 31.0 * 0.6 : 0.0);
    lies *= step(0.5, abs(pack)); // (none on the asphalt)
    if (aRoot.w < lies) {
      soil = textureLod(uGmMap, vec2(gq) / uGmBox.w, 2.0).rgb;
      float s = 1.0 / (uGmBox.z * uGmBox.w);
      objectNormal = gmN(gp, gmY(gp), s);
      if (uSunk > 0.0) vSteep = objectNormal.y;
      objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, step(0.7, objectNormal.y)));
      P0.y = gmY(gp) + 0.004 + 0.014 * aMore.w;
    }
  }
  float len = (0.018 + 0.026 * aMore.x) * (1.0 - smoothstep(uRing.y * 0.7, uRing.y, d)) * step(aRoot.w, lies - 1e-4);
  vec2 ax = vec2(cos(lean), sin(lean));
  // (it lies askew, its sides curl up or down)
  vec3 along = normalize(vec3(ax.x, (aMore.y - 0.5) * 0.9, ax.y)), across = normalize(vec3(-ax.y, (aMore.z - 0.5) * 0.8, ax.x));
  vec3 up3 = normalize(cross(across, along));
  up3 *= sign(up3.y);
  float curl = (aMore.w - 0.35) * 0.8;
  vec3 bp = P0 + (along * position.x + across * position.y + up3 * (position.z * curl)) * len;
  objectNormal = normalize(objectNormal + 0.9 * (up3 - vec3(0.0, 1.0, 0.0)) - across * (sign(position.y) * curl * 0.7));
  vec3 tone = aMore.y < 0.45 ? vec3(1.02, 1.0, 0.94) : aMore.y < 0.85 ? vec3(1.15, 0.97, 0.8) : vec3(1.08, 1.04, 0.72);
  vBlade = soil * tone * mix(0.6, 1.6, aMore.z * aMore.z);
  vThrough = 0.25;
`;

export class Meadow {
  // (slowly: the work is left to who asked for it, see `job` and slices.js)
  constructor(scene, opts) {
    this.job = this._build(scene, opts);
    if (!opts.slowly) atOnce(this.job);
  }

  *_build(scene, { quality = 'medium', shadows = false, height }) {
    this.scene = scene;
    const known = new Map();
    this.heightAt = (x, z) => {
      const k = Math.round(x) * 4e6 + Math.round(z);
      let h = known.get(k);
      if (h === undefined) {
        if (known.size > 20000) known.clear();
        known.set(k, (h = height(x, z)));
      }
      return h;
    };
    this.rings = RINGS[quality] || RINGS.medium;
    this.smooth = quality !== 'low';
    this.uneven = quality === 'medium';
    this.up = { value: new THREE.Vector2(0, 1) }; // (how high up the camera is: other plants there; see thin())
    const last = this.rings[this.rings.length - 1].far;
    // (what lies ahead: their middle is in front of the camera, as wide as its
    // view. The far one: a pixel is as wide as the clumps out there)
    const wide = (far, step) => 2 * (0.8 * far + step), near = Math.max(...this.rings.map((r) => (r.far > 24 ? 0 : r.far)));
    this.maps = [new GroundMap(wide(near, 5), 512, 5), new GroundMap(wide(last, 12), quality === 'high' ? 1024 : 512, 12)];
    this.maps[1].bands.share(this.maps[0].bands);
    this.maps[0].ahead = 0.42 * near;
    this.maps[1].ahead = 0.42 * last;
    this.group = new THREE.Group();
    this.version = 0;
    this._f = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Sphere();
    this._near = new Float32Array(512);
    this._order = new Uint16Array(512);
    this._spot = new Float32Array(512 * 3);
    const shapes = [];
    for (const [k, r] of this.rings.entries()) {
      yield;
      shapes.push(r.tufts ? tuftGeometry(r, 5 + k) : patchGeometry(r, 5 + k));
    }
    yield;
    this.list = this.rings.map((r, k) => {
      const map = this.maps[r.far > 24 ? 1 : 0];
      // (the first tufts stand among the blades)
      const from = r.from ?? (k ? this.rings[k - 1].far : 0);
      const mesh = new THREE.Mesh(shapes[k], r.tufts ? this._material(r, from, last, map, TUFT, 'tufts2') : this._material(r, from, last, map));
      mesh.frustumCulled = false;
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 1; // (before the ground: what they hide is not drawn)
      this.group.add(mesh);
      return { ...r, from, mesh, map };
    });
    const L = quality in LEAVES ? LEAVES[quality] : LEAVES.medium;
    yield;
    if (L) {
      const mesh = new THREE.Mesh(leafGeometry(L, 9), this._material({ ...L, wide: 0 }, 0, L.far, this.maps[0], LEAF, 'leaves1'));
      mesh.frustumCulled = false;
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.list.push({ ...L, from: 0, mesh, map: this.maps[0] });
    }
    scene.add(this.group);
  }

  _material(ring, from, last, map, body = NORMAL, key = 'blades3') {
    const tuft = body === TUFT, smooth = tuft && this.smooth, uneven = tuft && this.uneven, m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...(smooth && KEEP_ALPHA) });
    // (in low they stand right beside the eye, wide smooth leaves: ferns of their own size there; the other
    // qualities keep their program as it was)
    const grown = tuft && !smooth ? body.replace('mag *= 1.35;\n          high *= 1.35;', 'float grown = uRing.x > 0.0 ? 1.35 : 1.0;\n          mag *= grown;\n          high *= grown;') : uneven ? body.replace(...ODD_HERE).replace(...ODD_SIZE).replace(...ODD_WIDTH).replace(...ODD_MOST).replace(...ODD_LIGHT) : body;
    const u = (m.userData.uniforms = {
      uGmMap: map.uniforms.map, uGmZ: map.uniforms.z, uGmBox: { value: new THREE.Vector4() }, uGmY: { value: new THREE.Vector2() }, uSunk: { value: 0 },
      uRing: { value: new THREE.Vector4(from, ring.far, last, ring.tufts ? across(ring) : 0) }, uBlade: { value: new THREE.Vector3(ring.size, ring.wide, ring.big || 1) }, uOrigin: { value: new THREE.Vector2() }, uSoft: { value: map === this.maps[0] ? 2 : 0.6 }, uWindTime: WEATHER.uWindTime,
    });
    if (uneven) u.uOdd = { value: 1 };
    if (tuft) {
      u.uTufts = { value: plantAtlas() };
      u.uUp = this.up;
    }
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = (uneven ? 'uniform float uOdd; // (0 where the meadow stands in the snow)\n' : '') + VERT + (tuft ? 'varying float vCalm;\n' + BLOOM_GLSL + VALLEY_GLSL + LUSH_GLSL : '') + sh.vertexShader.replace('#include <beginnormal_vertex>', grown).replace('#include <begin_vertex>', 'vec3 transformed = bp;');
      sh.fragmentShader = 'varying vec3 vBlade;\nvarying float vThrough;\nvarying float vSteep;\n' + (tuft ? 'varying vec4 vTuft;\nvarying float vCalm;\nuniform sampler2D uTufts;\n' + PETAL_GLSL : '') + sh.fragmentShader
        .replace('#include <color_fragment>', tuft ? `float strip1 = floor(vTuft.y * 16.0);
  bool petals1 = strip1 == ${PLANTS.flowers.at}.0 || strip1 == ${PLANTS.heath.at}.0, wheat1 = strip1 == ${PLANTS.wheat.at}.0, both1 = petals1 || wheat1;
  // (vTuft.w: which flowers too, in tenths)
  float end1 = vTuft.z * vTuft.z, crop1 = step(0.9, vTuft.w), sort1 = petals1 ? floor((vTuft.w - crop1) * 10.0 + 0.5) : 0.0, low1 = vTuft.w - crop1 - 0.1 * sort1, rows1 = vTuft.y > ${(PLANTS.maize.y / 2048).toFixed(4)} ? 8.0 : 16.0;
  // (lower toward its two ends, as if it went into the ground there, and never
  // level: two or three humps; flowers hardly, their petals would be drawn out)
  float hump1 = (0.5 + 0.5 * sin(vTuft.x * 21.0 + 2.8 * sin(vTuft.x * 6.1 + 0.7))) * (0.5 + 0.5 * sin(vTuft.x * 9.0 + 1.3));
  // (one end of a strip goes down sooner than the other: no row of domes)
  end1 = low1 * (0.85 * end1 * end1 * (1.0 + 0.5 * vTuft.z * sin(vTuft.x * 3.1)) + 0.34 * hump1);
  // (its top ends below the strip above it in the picture: what stands there
  // would be a level line, one pixel high)
  vec2 dx1 = dFdx(vTuft.xy), dy1 = dFdy(vTuft.xy);
  float foot1 = max(abs(dx1.y), abs(dy1.y)), top1 = floor(vTuft.y * rows1) / rows1, y1 = vTuft.y - end1;
  vec4 tuft = texture2D(uTufts, vec2(vTuft.x, max(y1, top1 + max(0.0003, 0.5 * foot1))));
  tuft.a *= smoothstep(top1, top1 + max(0.0003, foot1), y1);
  // (wheat close to the eye: the grain of its stalks and of its ears is finer
  // than the picture)
  float near1 = wheat1 ? 1.0 - smoothstep(3.0, 10.0, length(vViewPosition)) : 0.0;
  if (near1 > 0.0) {
    float v1 = vTuft.y * 16.0 - strip1, ears1 = 1.0 - smoothstep(0.16, 0.24, v1);
    vec4 fine = textureGrad(uTufts, vec2(vTuft.x * 3.7 + 0.4, (strip1 + mix(0.35 + 0.3 * abs(fract(v1 * 3.0) * 2.0 - 1.0), 0.05 + 0.1 * abs(fract(v1 * 9.0) * 2.0 - 1.0), ears1)) / 16.0), dx1 * vec2(3.7, 1.8), dy1 * vec2(3.7, 1.8));
    float f1 = fine.g / mix(0.335, 0.55, ears1);
    tuft.rgb *= mix(1.0, f1 * f1, 0.65 * near1);
    tuft.a += (fine.a - mix(0.5, 0.66, ears1)) * 0.8 * near1;
  }
  // (the last plant of a row is not cut straight, nor are wheat and flowers)
  tuft.a *= 1.0 - (both1 ? 1.0 : step(rows1, 9.0)) * step(1e-4, low1) * step((wheat1 ? 0.96 : 0.88) + (wheat1 ? 0.3 : 1.0) * (0.07 * sin(vTuft.y * 351.0) + 0.05 * sin(vTuft.y * 880.0 + 1.0)), both1 ? abs(vTuft.z) : vTuft.z);
  // (wheat ends stalk by stalk, lower and lower where its field ends)
  if (wheat1) {
    float s1 = fract(sin(floor(vTuft.x * 210.0 + 1.2 * vThrough) * 12.9898) * 43758.5453);
    float t1 = low1 > ${((0.12 * PLANTS.wheat.r) / 2048).toFixed(5)} ? max(smoothstep(0.3, 1.0, vTuft.z), 0.75 * (1.0 - smoothstep(0.0, 0.3, vTuft.z))) : 0.75 * smoothstep(0.76, 1.0, abs(vTuft.z));
    tuft.a *= step(t1 * (0.3 + 0.7 * vThrough), 0.12 + s1);
  }
  // (nor is the foot of a clump of grass: it is round, its blades start here and
  // there)
  tuft.a *= smoothstep(-0.02, 0.02, vThrough + crop1 - step(1e-4, low1) * (0.2 * vTuft.z * vTuft.z + 0.05 + 0.04 * sin(vTuft.x * 71.0) + 0.03 * sin(vTuft.x * 163.0)));
  // (pictures that complete one another have one sample in a pixel, not several:
  // a blade that takes all it touches would be twice as wide there, and a meadow
  // of them has no more depth)
  ${smooth ? 'float cover = clamp((tuft.a - 0.5) / max(fwidth(tuft.a), 1e-3) + 0.5, 0.0, 1.0);\n  if (cover <= (uFine.w > 0.5 || vSteep < 0.9 ? 0.4999 : 0.0)) discard; // (steep, in the snow: what it says must not fade with it)' : 'if (tuft.a < 0.5) discard;'}
  vec3 own0 = tuft.rgb * ${PLANT_GAIN.toFixed(1)};
  if (crop1 < 0.5) {
    // (the smaller the picture, the less light and shade is left in it: here it
    // comes back, else a meadow is a smear from ten metres on; but no blade
    // shines alone, it would be a dot that twinkles)
    float far1 = clamp(log2(max(foot1 * 2048.0, 1.0)), 0.0, 5.0), l1 = max(dot(own0, vec3(0.3, 0.6, 0.1)), 0.05);
    own0 *= clamp(1.0 + (min(l1, 1.35) - 1.0) * (1.0 + 0.42 * far1) * (1.0 - 0.3 * vCalm), 0.3, 1.7) / l1;
    // (the high clumps are in the light, the hollows between them are not)
    own0 *= mix(1.0, mix(1.09, 0.83, hump1), 1.0 - 0.17 * max(far1 - 1.5, 0.0));
  }
  if (wheat1) {
    // (ears in the light, stalks one behind the other in the shade; from afar
    // the picture is a mean of them: what it had of light and dark comes back)
    float far2 = clamp(log2(max(foot1 * 2048.0, 1.0)), 0.0, 5.0), l2 = max(dot(own0, vec3(0.3, 0.6, 0.1)), 0.05);
    own0 *= clamp(1.0 + (l2 - 1.0) * (1.15 + 0.35 * far2), 0.35, 1.22) / l2;
    own0 *= mix(vec3(0.55, 0.53, 0.46), vec3(1.08), smoothstep(0.2, 1.02, vThrough + 0.12 * sin(vTuft.x * 47.0) + 0.1 * sin(vTuft.x * 131.0)));
  }
  // (its foot melts into the shade of the ground)
  diffuseColor.rgb = vBlade * mix(vec3(0.76), own0, max(crop1, smoothstep(0.0, 0.35, vThrough)));
  // (petals: much more vivid than any leaf, they have a colour of their own)
  if (petals1) {
    float hi1 = max(tuft.r, max(tuft.g, tuft.b)), lo1 = min(tuft.r, min(tuft.g, tuft.b));
    vec3 own1 = sort1 < 0.5 ? tuft.rgb * vec3(0.44, 0.41, 0.36) : sort1 > 4.5 ? vBlade * 0.9 : gdPetal(sort1) * (0.35 + 0.85 * hi1);
    diffuseColor.rgb = mix(diffuseColor.rgb, own1, max(smoothstep(0.3, 0.42, hi1 - lo1), smoothstep(0.74, 0.86, lo1)) * (1.0 - 0.2 * vCalm) * (sort1 > 4.5 ? 1.0 : 1.0 - 0.8 * smoothstep(12.0, 48.0, length(vViewPosition))));
  }` : 'diffuseColor.rgb = vBlade;')
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
        // (against the sun, light shines through them)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float gl = pow(clamp(dot(-geometryViewDir, normalize((viewMatrix * vec4(SUN_AT * vec3(1.0, 0.6, 1.0), 0.0)).xyz)), 0.0, 1.0), 4.0);
  reflectedLight.directDiffuse *= 1.0 + 1.3 * gl * vThrough * vec3(1.0, 1.1, 0.5);`)
        // (they shade one another: see pipeline.js)
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = ' + (smooth ? 'cover;' : '0.95;') +
          // (in the snow: does the sun come to it? The snow lies in the same light. And the snow around lights it from below)
          `\nfloat sun2 = 1.0;
if (vSteep < 1.5) {
#if NUM_DIR_LIGHTS > 0
  sun2 = clamp(dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(directionalLights[0].color * diffuseColor.rgb, vec3(0.3333)) * RECIPROCAL_PI * max(dot(normal, directionalLights[0].direction), 0.05), 1e-5), 0.0, 1.0);
#endif
  gl_FragColor.rgb += 0.3 * reflectedLight.directDiffuse + 0.6 * reflectedLight.indirectDiffuse;
}` +
          // (on a steep ground no snow lies under it: wetland.js has to know how steep. What is written there is 0.95 times this;
          // odd: in the sun)
          `\nif (vSteep < 0.9) gl_FragColor.a = (1.005 + 0.001 * (2.0 * min(floor(15.0 * max(vSteep, 0.0) + 0.5), 13.0) + step(0.5, sun2)))${smooth ? ' / 0.95' : ''};` +
          // (where snow lies: how much of the blade is bare there, in eighths, how much of the sun comes to it, in quarters)
          (body === LEAF ? '' : `\nif (vSteep >= 0.8 && vSteep < 1.5${tuft ? ` && strip1 < ${PLANTS.flowers.at + 0.5}` : ''}) gl_FragColor.a = (0.9165 + 0.001 * (8.0 * floor(3.0 * sun2 + 0.5) + floor(7.0 * ${tuft ? 'smoothstep(0.15, 0.55, vThrough) * smoothstep(0.55, 1.25, dot(tuft.rgb, vec3(0.9, 1.8, 0.3)))' : 'smoothstep(0.1, 0.35, vThrough)'} + 0.5)))${smooth ? ' / 0.95' : ''};`) +
          // (a fern is no grass: the snow lies along its fronds, as on needles, no blanket. See PINE_TELL in trees3d.js)
          (tuft ? `\nif (strip1 == ${PLANTS.fern.at}.0 && (uFine.w > 2.5 || fract(uFine.w) > 0.1)) gl_FragColor.a = (200.0 + 100.0 * sun2)${smooth ? ' / 0.95' : ''};` : ''));
    };
    m.customProgramCacheKey = () => key + (smooth ? 's' : '') + (uneven ? 'u' : '');
    return tuft ? seasoned(withCloudShadow(m, 'blade'), 'grass') : withCloudShadow(m, 'blade');
  }

  // Only a share k of the blades, a little wider (the graphics card is too slow).
  thin(k) {
    this.up.value.y = k;
    for (const { mesh, wide, tufts } of this.list) {
      const g = mesh.geometry;
      if (!tufts) g.setDrawRange(0, k < 1 ? Math.floor((g.index.count * k) / 90) * 90 : Infinity); // (whole blades)
      if (wide) mesh.material.userData.uniforms.uBlade.value.y = wide / Math.sqrt(k);
    }
  }

  // Before the picture: the ground from above if the camera has moved on, and
  // the patches in its view.
  // A piece of what is made a little at a time, if there is any (true).
  step(renderer) {
    const m = this.maps.find((o) => o.bands.job && !o.bands.job.done);
    if (m) m.bands.job.done = m.bands.step(renderer, this.scene);
    return !!m;
  }

  // tiles: a little at a time, with what has changed of the ground; null: at once
  update(renderer, camera, tiles = null) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], fl = Math.hypot(fx, fz) || 1;
    const ground = this.heightAt(x, z), up = e[13] - ground;
    this.group.visible = up < 60;
    if (up >= 60) return;
    let drawn = 0;
    for (const m of this.maps) {
      const cx = x + (fx / fl) * m.ahead, cz = z + (fz / fl) * m.ahead;
      if (m.bands.job && m.bands.job.done) m.bands.show();
      if (tiles && m.at && m.slowly(renderer, this.scene, cx, this.heightAt(cx, cz), cz, this.version, tiles)) continue;
      if (!m.stale(cx, cz, this.version) || (drawn && m.at)) continue;
      m.draw(renderer, this.scene, cx, this.heightAt(cx, cz), cz, this.version);
      drawn++;
    }
    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._f.setFromProjectionMatrix(this._m, camera.coordinateSystem, camera.reversedDepth);
    this.up.value.x = e[13];
    const near = this._near, order = this._order, spot = this._spot, ox = Math.floor(x / 48) * 48, oz = Math.floor(z / 48) * 48, oy = Math.floor(ground);
    for (const r of this.list) {
      const { mesh, size, far, from, map } = r, at = mesh.geometry.attributes.aPatch, u = mesh.material.userData.uniforms, S = this._s;
      let n = 0;
      const { tag, high, rise } = (r.known ??= { tag: new Int32Array(2048).fill(0x7fffffff), high: new Float64Array(1024), rise: new Float64Array(1024) }), over = far * far, under = (from * 0.88) ** 2;
      const reach = Math.sqrt(Math.max(0, far * far)), a0 = Math.floor((x - reach) / size), a1 = Math.floor((x + reach) / size), b0 = Math.floor((z - reach) / size), b1 = Math.floor((z + reach) / size);
      for (let b = b0; b <= b1; b++) {
        for (let a = a0; a <= a1; a++) {
          const X = a * size, Z = b * size;
          // (the nearest and the farthest point of the patch)
          const nx = Math.max(0, X - x, x - X - size), nz = Math.max(0, Z - z, z - Z - size), gx = Math.max(Math.abs(X - x), Math.abs(X + size - x)), gz = Math.max(Math.abs(Z - z), Math.abs(Z + size - z));
          const dd = nx * nx + nz * nz;
          if (dd > over || gx * gx + gz * gz < under) continue;
          // (the height there: asked once for each patch around; on a steep slope its corners stand metres above and
          // below its middle: taken for level, it was left out while a part of it was in the picture)
          const q = ((b & 31) << 5) | (a & 31);
          if (tag[q * 2] !== a || tag[q * 2 + 1] !== b) {
            tag[q * 2] = a;
            tag[q * 2 + 1] = b;
            const m = this.heightAt(X + size / 2, Z + size / 2), h0 = this.heightAt(X, Z), h1 = this.heightAt(X + size, Z), h2 = this.heightAt(X, Z + size), h3 = this.heightAt(X + size, Z + size);
            const lo = Math.min(m, h0, h1, h2, h3), hi = Math.max(m, h0, h1, h2, h3);
            high[q] = (lo + hi) / 2;
            rise[q] = (hi - lo) / 2;
          }
          S.center.set(X + size / 2, high[q], Z + size / 2);
          S.radius = Math.hypot(size * 0.71, rise[q]) + 0.8;
          if (!this._f.intersectsSphere(S) || n >= 512) continue;
          // (the nearest first: they hide the others)
          let k = n;
          for (; k > 0 && near[k - 1] > dd; k--) {
            near[k] = near[k - 1];
            order[k] = order[k - 1];
          }
          near[k] = dd;
          order[k] = n;
          spot[n * 3] = X - ox;
          spot[n * 3 + 1] = Z - oz;
          spot[n * 3 + 2] = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 5 & 7;
          n++;
        }
      }
      for (let k = 0, A = at.array; k < n; k++) for (let c = 0, o = order[k] * 3; c < 3; c++) A[k * 3 + c] = spot[o + c];
      at.clearUpdateRanges();
      at.addUpdateRange(0, n * 3);
      at.needsUpdate = true;
      mesh.geometry.instanceCount = n;
      mesh.visible = n > 0;
      mesh.position.set(ox, oy, oz);
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
      u.uOrigin.value.set(ox, oz);
      u.uSunk.value = Math.min(1, -20 * this.group.position.y); // (see _sink in downpour.js)
      if (u.uOdd) u.uOdd.value = Math.max(0, 1 + 20 * this.group.position.y); // (see _sink in downpour.js)
      u.uGmBox.value.set(map.at.x - ox, map.at.z - oz, 1 / map.size, map.res);
      u.uGmY.value.set(map.at.a - oy, map.at.b);
    }
  }

  dispose() {
    this.scene.remove(this.group);
    for (const { mesh } of this.list) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    for (const m of this.maps) m.dispose();
  }
}
