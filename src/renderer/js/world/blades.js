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
// Blade by blade close to the camera; further on whole tufts, each a small
// painted picture (grass.js): they hide the ground behind one another, as
// grass does when it is seen from the road.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow, windGLSL, WEATHER } from './weather.js';
import { SUN_DIR } from './light.js';
import { CAPTURE } from './ground.js';
import { tuftAtlas, TUFTS, TUFT_GAIN } from './grass.js';
import { atOnce } from './slices.js';

export const LAYER_GROUND = 3; // what lies on the ground: the terrain, the road, the pavements

// ------------------------------------------------ the ground from above ---
const UP = 200; // the camera hangs that much above the ground (m)
class GroundMap {
  constructor(size, res, step) {
    Object.assign(this, { size, res, step });
    this.rt = new THREE.WebGLRenderTarget(res, res, {
      type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
      depthTexture: new THREE.DepthTexture(res, res, THREE.FloatType),
    });
    const h = size / 2;
    this.cam = new THREE.OrthographicCamera(-h, h, h, -h, 1, UP * 2);
    this.cam.rotation.x = -Math.PI / 2; // (north up)
    this.cam.layers.set(LAYER_GROUND);
    this.at = null;
    this.version = -1;
    this.uniforms = { map: { value: this.rt.texture }, z: { value: this.rt.depthTexture }, box: { value: new THREE.Vector4() }, y: { value: new THREE.Vector2() } };
  }

  stale(x, z, version) {
    return !this.at || version !== this.version || Math.hypot(x - this.at.x, z - this.at.z) > this.step;
  }

  draw(renderer, scene, x, y, z, version) {
    const px = this.size / this.res, cam = this.cam;
    // (by whole pixels: the picture does not swim under the blades)
    x = Math.round(x / px) * px;
    z = Math.round(z / px) * px;
    cam.position.set(x, y + UP, z);
    cam.updateMatrixWorld();
    const old = { rt: renderer.getRenderTarget(), auto: renderer.shadowMap.autoUpdate, bg: scene.background, a: renderer.getClearAlpha(), c: renderer.getClearColor(new THREE.Color()) };
    renderer.shadowMap.autoUpdate = false;
    scene.background = null;
    renderer.setClearColor(0, 0);
    CAPTURE.value = 1;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, cam);
    CAPTURE.value = 0;
    renderer.setRenderTarget(old.rt);
    renderer.setClearColor(old.c, old.a);
    scene.background = old.bg;
    renderer.shadowMap.autoUpdate = old.auto;
    // its depth, read back as a height: a + b * depth
    const P = cam.projectionMatrix.elements, rev = !!cam.reversedDepth, d = (e) => {
      const n = P[10] * -e + P[14];
      return rev ? n : n * 0.5 + 0.5;
    };
    const d0 = d(100), d1 = d(300), b = 200 / (d0 - d1);
    this.at = { x, y, z, a: y + UP - 100 - b * d0, b };
    this.version = version;
  }

  dispose() {
    this.rt.depthTexture.dispose();
    this.rt.dispose();
  }
}

// ------------------------------------------------------------ the blades ---
// Rings around the camera: up to `far` metres (from the one before, or `from`),
// patches of `size` m with so many blades a square metre, `rows` pieces each,
// so wide (m); or so many `tufts`, so many times as large as they are painted.
const RINGS = {
  high: [
    { far: 8, size: 2, per: 520, rows: 3, wide: 0.0023 },
    { far: 22, size: 5, per: 150, rows: 2, wide: 0.0044 },
    { from: 3, far: 15, size: 4, tufts: 10, wide: 0.9 },
    { far: 36, size: 8, tufts: 9, wide: 1.15 },
    { far: 85, size: 18, tufts: 2.1, wide: 1.8 },
    { far: 200, size: 36, tufts: 0.34, wide: 3.2 },
  ],
  medium: [
    { far: 6, size: 2, per: 300, rows: 3, wide: 0.003 },
    { far: 17, size: 5, per: 70, rows: 2, wide: 0.006 },
    { from: 2.5, far: 13, size: 4, tufts: 14, wide: 0.9 },
    { far: 32, size: 8, tufts: 9, wide: 1.15 },
    { far: 75, size: 16, tufts: 2.1, wide: 1.8 },
    { far: 165, size: 34, tufts: 0.34, wide: 3.2 },
  ],
  low: [
    { far: 4.5, size: 1.5, per: 110, rows: 2, wide: 0.0046 },
    { from: 0, far: 9, size: 3, tufts: 24, wide: 0.9 },
    { far: 24, size: 6, tufts: 10, wide: 1.2 },
    { far: 64, size: 14, tufts: 2.2, wide: 1.8 },
    { far: 150, size: 30, tufts: 0.34, wide: 3.2 },
  ],
};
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

// Tufts: one upright picture each, by families of the same kind.
function tuftGeometry({ size, tufts }, seed) {
  const n = Math.round(tufts * size * size), rnd = mulberry32(seed), pos = new Float32Array(n * 12), root = new Float32Array(n * 16), more = new Float32Array(n * 16), idx = [];
  let cx = 0, cz = 0, kin = 0, left = 0;
  for (let k = 0; k < n; k++) {
    if (left-- <= 0) {
      cx = rnd();
      cz = rnd();
      kin = rnd();
      left = 1 + Math.floor(rnd() * 5);
    }
    const a = rnd() * 6.2832, r = (0.9 * Math.sqrt(rnd() / tufts)) / size;
    const at = [(cx + Math.cos(a) * r + 1) % 1, (cz + Math.sin(a) * r + 1) % 1, rnd() * 6.2832, (k + rnd()) / n], m = [rnd(), rnd(), rnd(), kin];
    for (let v = 0; v < 4; v++) {
      pos.set([v & 1 ? 1 : -1, v >> 1, 0], (k * 4 + v) * 3);
      root.set(at, (k * 4 + v) * 4);
      more.set(m, (k * 4 + v) * 4);
    }
    idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3);
  }
  // (which ones stay where few grow: never those of one family together)
  for (let k = n - 1; k > 0; k--) {
    const j = Math.floor(rnd() * (k + 1)), t = root[k * 16 + 3], u = root[j * 16 + 3];
    for (let v = 0; v < 4; v++) {
      root[(k * 4 + v) * 4 + 3] = u;
      root[(j * 4 + v) * 4 + 3] = t;
    }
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
uniform vec3 uRing; // from, to (m), all gone at
uniform vec2 uBlade; // size of the patch, width
uniform vec2 uOrigin;
uniform float uWindTime;
uniform float uSoft; // how soft the colour of the ground is read
varying vec3 vBlade;
varying float vThrough;
varying vec2 vTuft;
${windGLSL}
float gmY(ivec2 p) { return uGmY.x + uGmY.y * texelFetch(uGmZ, p, 0).r; }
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
  vec3 objectNormal = vec3(0.0, 1.0, 0.0), P0 = vec3(root.x, 0.0, root.y), P1 = P0, P2 = P0, soil = vec3(0.0);
`;
const NORMAL = `${ROOT}  float d = distance(cameraPosition.xz - uOrigin, root) + (aRoot.w - 0.5) * 0.2 * uRing.x;
  if (d >= uRing.x && d < uRing.y && gu.x > 0.01 && gu.y > 0.01 && gu.x < 0.99 && gu.y < 0.99) {
    ivec2 gp = ivec2(gu * uGmBox.w);
    float pack = texelFetch(uGmMap, gp, 0).a;
    if (pack < 0.0) {
      blades = fract(-pack) / 0.98;
      tall = 0.5;
    } else {
      blades = floor(pack) / 31.0;
      tall = fract(pack) / 0.98;
    }
    // (none where nothing was drawn, or where only a few grow: the others stay)
    blades *= 1.0 - smoothstep(uRing.z * 0.5, uRing.z, d) * 0.75;
    if (aRoot.w < blades) {
      soil = textureLod(uGmMap, gu, uSoft).rgb;
      float y = gmY(gp), s = 1.0 / (uGmBox.z * uGmBox.w);
      objectNormal = normalize(vec3(gmY(gp - ivec2(2, 0)) - gmY(gp + ivec2(2, 0)), 4.0 * s, gmY(gp + ivec2(0, 2)) - gmY(gp - ivec2(0, 2))));
      // (a cut in the ground, the edge of a pavement: no slope there)
      objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, step(0.7, objectNormal.y)));
      P0.y = y - 0.012;
    }
  }
  float h2 = aMore.x * aMore.x;
  // (most of them short, a few stand out)
  float high = mix(0.055, 0.34, tall * tall * (1.6 - 0.6 * tall)) * (0.45 + 0.6 * aMore.x + 0.75 * h2 * h2 * h2) * (0.55 + 0.45 * smoothstep(aRoot.w, aRoot.w + 0.35, blades)) * (1.0 - 0.9 * smoothstep(uRing.z * 0.78, uRing.z, d));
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
  vBlade = mix(soil * mix(1.0, 0.72, deep), leaf * (1.0 + 0.45 * bt), smoothstep(0.0, 0.5, bt));
  vThrough = bt * (0.35 + 0.65 * aMore.x);
`;

// A tuft: its root and what grows there choose which one, how large it is.
const V2 = (l, k) => l.map((t) => t[k].toFixed(3)).join(', ');
const TUFT = `${ROOT}
  const float TW[8] = float[8](${V2(TUFTS, 'w')});
  const float TH[8] = float[8](${V2(TUFTS, 'h')});
  // (their own hue, beside the one of the ground)
  const vec3 TC[8] = vec3[8](vec3(0.8, 1.12, 0.3), vec3(0.78, 1.12, 0.28), vec3(0.92, 1.07, 0.36), vec3(1.16, 1.02, 0.4), vec3(0.68, 1.16, 0.26), vec3(0.66, 1.17, 0.3), vec3(0.74, 1.13, 0.3), vec3(1.5, 0.92, 0.42));
  float d = distance(cameraPosition.xz - uOrigin, root) + (aMore.x - 0.5) * 0.3 * uRing.x, high = 0.0, broad = 0.0, deep = 1.0, leaves0 = 0.0;
  int kind = 0;
  if (d >= uRing.x && d < uRing.y && gu.x > 0.01 && gu.y > 0.01 && gu.x < 0.99 && gu.y < 0.99) {
    ivec2 gp = ivec2(gu * uGmBox.w);
    float pack = texelFetch(uGmMap, gp, 0).a, leaves = 0.0;
    if (pack < 0.0) {
      leaves0 = leaves = floor(-pack) / 31.0;
      blades = fract(-pack) / 0.98;
      tall = 0.35;
    } else {
      blades = floor(pack) / 31.0;
      tall = fract(pack) / 0.98;
    }
    float there = max(blades, leaves * mix(0.6, 0.95, smoothstep(12.0, 30.0, d))) * (1.0 - 0.6 * smoothstep(uRing.z * 0.45, uRing.z, d));
    if (aRoot.w < there) {
      soil = textureLod(uGmMap, gu, uSoft).rgb;
      float y = gmY(gp), s = 1.0 / (uGmBox.z * uGmBox.w), f = aMore.w;
      objectNormal = normalize(vec3(gmY(gp - ivec2(2, 0)) - gmY(gp + ivec2(2, 0)), 4.0 * s, gmY(gp + ivec2(0, 2)) - gmY(gp - ivec2(0, 2))));
      objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, step(0.7, objectNormal.y)));
      P0.y = y - 0.015;
      // (plants of a kind grow together)
      vec2 wr = root + uOrigin;
      float grove = sin(wr.x * 0.31 + 2.1 * sin(wr.y * 0.17)) * sin(wr.y * 0.27 + 1.7 * sin(wr.x * 0.13));
      f = clamp(f + 0.22 * grove, 0.0, 0.999);
      if (leaves > blades) kind = grove > 0.22 ? (f < 0.72 ? 6 : 5) : f < 0.56 ? 7 : f < 0.62 ? 6 : 5;
      else if (tall < 0.32) kind = f < 0.62 ? 0 : f < 0.8 ? 5 : f < 0.93 ? 1 : 4;
      else if (tall < 0.62) kind = f < 0.24 ? 0 : f < 0.66 ? 1 : f < 0.78 ? 3 : f < 0.9 ? 4 : 5;
      else kind = f < 0.46 ? 1 : f < 0.78 ? 2 : f < 0.92 ? 3 : 4;
      if (kind == 0 && soil.r > soil.g && aMore.z < 0.62) kind = 3;
      if (kind == 2 && uRing.y > 30.0) kind = 1; // (ears: too thin out there)
      float size = (0.72 + 0.62 * aMore.x) * mix(uRing.x > 20.0 ? 0.84 : 0.66, 1.18, tall) * (0.62 + 0.38 * smoothstep(aRoot.w, aRoot.w + 0.3, there)) * (1.0 - smoothstep(uRing.z * 0.8, uRing.z, d));
      high = TH[kind] * size * sqrt(uBlade.y);
      // (short ones are narrow too: never flat strips)
      broad = 0.5 * TW[kind] * (0.8 + 0.4 * aMore.y) * uBlade.y * min(1.0, 0.2 + 0.75 * size) * (TH[kind] < 0.2 ? 0.68 : 1.0) * smoothstep(0.0, 0.2, size);
      // (it leans over the asphalt, it does not stand on it: back from where
      // nothing grows, by most of its own width)
      if (uRing.x < 30.0) {
        float back = 0.8 * broad;
        int r = int(back * uGmBox.z * uGmBox.w + 0.5);
        vec4 bare = step(abs(vec4(texelFetch(uGmMap, gp + ivec2(r, 0), 0).a, texelFetch(uGmMap, gp - ivec2(r, 0), 0).a, texelFetch(uGmMap, gp + ivec2(0, r), 0).a, texelFetch(uGmMap, gp - ivec2(0, r), 0).a)), vec4(0.999));
        vec2 push = vec2(bare.y - bare.x, bare.z - bare.w);
        push *= back / max(1.0, length(push));
        P0 += vec3(push.x, -dot(objectNormal.xz, push) / objectNormal.y, push.y);
        // (its colour: the ground's there, not the grey of the asphalt)
        if (bare.x + bare.y + bare.z + bare.w > 0.0) soil = textureLod(uGmMap, gu + vec2(push.x, -push.y) * (1.6 * uGmBox.z), uSoft).rgb;
      }
      // (in the woods and on bare soil: dark leaves)
      deep = leaves > blades ? (kind == 6 ? 0.95 : 0.74) : mix(0.72, 1.0, smoothstep(0.15, 0.6, there));
    }
  }
  // --- how it stands: upright, half turned to the eye, bent by the wind
  vec2 w0 = root + uOrigin;
  float gust = windGust(w0), bt = position.y;
  vec2 sway = windSway(w0 + aMore.xy * 3.0, gust, 2.3) * 0.3, tip = (vec2(cos(lean), sin(lean)) * 0.16 + WIND_DIR * sway.x + vec2(-WIND_DIR.y, WIND_DIR.x) * sway.y) * high;
  vec3 right = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]), flat3 = vec3(cos(lean), 0.0, sin(lean));
  flat3 = normalize(flat3 + right * (dot(flat3, right) < 0.0 ? -0.75 : 0.75));
  // (its foot follows the slope)
  vec3 bp = P0 + flat3 * (position.x * broad);
  bp.y += -dot(objectNormal.xz, flat3.xz) / max(objectNormal.y, 0.5) * position.x * broad + high * bt;
  bp.xz += tip * bt;
  vTuft = (vec2(float(kind & 1), float(kind >> 1)) + vec2(0.5 + position.x * (aMore.z > 0.5 ? 0.49 : -0.49), 0.996 - 0.99 * bt)) / vec2(2.0, 4.0);
  // --- its colour: the ground's, and its own green
  // (green leaves are dark: on pale, dry ground they are darker than it is; far
  // away only their light and shade are seen, no more their own hue)
  float sl = dot(soil, vec3(0.2126, 0.7152, 0.0722)), out1 = smoothstep(14.0, 60.0, d);
  float pale = smoothstep(0.72, 0.98, soil.r / max(soil.g, 1e-3)), straw = step(aMore.z, 0.62) * smoothstep(0.85, 1.05, soil.r / max(soil.g, 1e-3)) * step(leaves0, 0.0);
  float sg = sl * (1.0 - 0.42 * smoothstep(0.07, 0.26, sl) * pale);
  vec3 leaf = mix(soil * (sg / max(sl, 1e-3)), TC[kind] * sg, kind == 7 ? 0.35 : kind == 6 ? 0.88 : 0.42 + 0.2 * blades);
  leaf *= mix(vec3(0.76, 0.86, 0.78), vec3(1.14, 1.03, 0.94), aMore.y) * (0.88 + 0.3 * aMore.z);
  // (in a dry field most of them are dry too)
  leaf = mix(leaf * deep, soil * vec3(1.02, 0.98, 0.84) * (0.86 + 0.36 * aMore.x), 0.8 * straw);
  vBlade = mix(leaf, soil * 0.97, (0.5 + 0.35 * pale) * out1);
  vThrough = bt;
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
      objectNormal = normalize(vec3(gmY(gp - ivec2(2, 0)) - gmY(gp + ivec2(2, 0)), 4.0 * s, gmY(gp + ivec2(0, 2)) - gmY(gp - ivec2(0, 2))));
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
  vec3 tone = aMore.y < 0.45 ? vec3(1.15, 1.02, 0.85) : aMore.y < 0.8 ? vec3(1.35, 0.95, 0.6) : vec3(1.2, 1.15, 0.6);
  vBlade = soil * tone * mix(0.6, 2.1, aMore.z * aMore.z);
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
    const last = this.rings[this.rings.length - 1].far;
    // (what lies ahead: their middle is in front of the camera, as wide as its
    // view. The far one: a pixel is as wide as the clumps out there)
    const wide = (far, step) => 2 * (0.8 * far + step), near = Math.max(...this.rings.map((r) => (r.far > 24 ? 0 : r.far)));
    this.maps = [new GroundMap(wide(near, 5), 512, 5), new GroundMap(wide(last, 12), quality === 'high' ? 1024 : 512, 12)];
    this.maps[0].ahead = 0.42 * near;
    this.maps[1].ahead = 0.42 * last;
    this.group = new THREE.Group();
    this.version = 0;
    this._f = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Sphere();
    this._near = new Float32Array(512);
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
      const mesh = new THREE.Mesh(shapes[k], r.tufts ? this._material(r, from, last, map, TUFT, 'tufts1') : this._material(r, from, last, map));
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
    const tuft = body === TUFT, smooth = tuft && this.smooth, m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...(smooth && KEEP_ALPHA) });
    const u = (m.userData.uniforms = {
      uGmMap: map.uniforms.map, uGmZ: map.uniforms.z, uGmBox: { value: new THREE.Vector4() }, uGmY: { value: new THREE.Vector2() },
      uRing: { value: new THREE.Vector3(from, ring.far, last) }, uBlade: { value: new THREE.Vector2(ring.size, ring.wide) }, uOrigin: { value: new THREE.Vector2() }, uSoft: { value: map === this.maps[0] ? 2 : 0.6 }, uWindTime: WEATHER.uWindTime,
    });
    if (tuft) u.uTufts = { value: tuftAtlas() };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = VERT + sh.vertexShader.replace('#include <beginnormal_vertex>', body).replace('#include <begin_vertex>', 'vec3 transformed = bp;');
      sh.fragmentShader = 'varying vec3 vBlade;\nvarying float vThrough;\n' + (tuft ? 'varying vec2 vTuft;\nuniform sampler2D uTufts;\n' : '') + sh.fragmentShader
        .replace('#include <color_fragment>', tuft ? `vec4 tuft = texture2D(uTufts, vTuft);
  ${smooth ? 'float cover = clamp((tuft.a - 0.5) / max(fwidth(tuft.a), 1e-3) + 0.5, 0.0, 1.0);\n  if (cover <= 0.0) discard;' : 'if (tuft.a < 0.5) discard;'}
  // (its foot melts into the shade of the ground)
  diffuseColor.rgb = vBlade * mix(vec3(0.5), tuft.rgb * ${TUFT_GAIN.toFixed(1)}, smoothstep(0.0, 0.4, vThrough));` : 'diffuseColor.rgb = vBlade;')
        .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
        // (against the sun, light shines through them)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  float gl = pow(clamp(dot(-geometryViewDir, normalize((viewMatrix * vec4(${SUN_DIR.x.toFixed(4)}, ${(SUN_DIR.y * 0.6).toFixed(4)}, ${SUN_DIR.z.toFixed(4)}, 0.0)).xyz)), 0.0, 1.0), 4.0);
  reflectedLight.directDiffuse *= 1.0 + 1.3 * gl * vThrough * vec3(1.0, 1.1, 0.5);`)
        // (they shade one another: see pipeline.js)
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = ' + (smooth ? 'cover;' : '0.95;'));
    };
    m.customProgramCacheKey = () => key + (smooth ? 's' : '');
    return withCloudShadow(m, 'blade');
  }

  // Only a share k of the blades, a little wider (the graphics card is too slow).
  thin(k) {
    for (const { mesh, wide } of this.list) {
      const g = mesh.geometry;
      g.setDrawRange(0, k < 1 ? Math.floor((g.index.count * k) / 90) * 90 : Infinity); // (whole blades)
      if (wide) mesh.material.userData.uniforms.uBlade.value.y = wide / Math.sqrt(k);
    }
  }

  // Before the picture: the ground from above if the camera has moved on, and
  // the patches in its view.
  update(renderer, camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements, x = e[12], z = e[14], fx = -e[8], fz = -e[10], fl = Math.hypot(fx, fz) || 1;
    const ground = this.heightAt(x, z), up = e[13] - ground;
    this.group.visible = up < 60;
    if (up >= 60) return;
    let drawn = 0;
    for (const m of this.maps) {
      const cx = x + (fx / fl) * m.ahead, cz = z + (fz / fl) * m.ahead;
      if (!m.stale(cx, cz, this.version) || (drawn && m.at)) continue;
      m.draw(renderer, this.scene, cx, this.heightAt(cx, cz), cz, this.version);
      drawn++;
    }
    this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._f.setFromProjectionMatrix(this._m, camera.coordinateSystem, camera.reversedDepth);
    const near = this._near, ox = Math.floor(x / 48) * 48, oz = Math.floor(z / 48) * 48, oy = Math.floor(ground);
    for (const r of this.list) {
      const { mesh, size, far, from, map } = r, at = mesh.geometry.attributes.aPatch, u = mesh.material.userData.uniforms, S = this._s;
      let n = 0;
      const reach = Math.sqrt(Math.max(0, far * far)), a0 = Math.floor((x - reach) / size), a1 = Math.floor((x + reach) / size), b0 = Math.floor((z - reach) / size), b1 = Math.floor((z + reach) / size);
      for (let b = b0; b <= b1; b++) {
        for (let a = a0; a <= a1; a++) {
          const X = a * size, Z = b * size;
          // (the nearest and the farthest point of the patch)
          const nx = Math.max(0, X - x, x - X - size), nz = Math.max(0, Z - z, z - Z - size), gx = Math.max(Math.abs(X - x), Math.abs(X + size - x)), gz = Math.max(Math.abs(Z - z), Math.abs(Z + size - z));
          if (nx * nx + nz * nz > far * far || Math.hypot(gx, gz) < from * 0.88) continue;
          S.center.set(X + size / 2, this.heightAt(X + size / 2, Z + size / 2), Z + size / 2);
          S.radius = size * 0.71 + 0.8;
          if (!this._f.intersectsSphere(S) || n >= 512) continue;
          // (the nearest first: they hide the others)
          const dd = nx * nx + nz * nz, A = at.array;
          let k = n++;
          for (; k > 0 && near[k - 1] > dd; k--) {
            near[k] = near[k - 1];
            A.copyWithin(k * 3, k * 3 - 3, k * 3);
          }
          near[k] = dd;
          at.setXYZ(k, X - ox, Z - oz, (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 5 & 7);
        }
      }
      at.clearUpdateRanges();
      at.addUpdateRange(0, n * 3);
      at.needsUpdate = true;
      mesh.geometry.instanceCount = n;
      mesh.visible = n > 0;
      mesh.position.set(ox, oy, oz);
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
      u.uOrigin.value.set(ox, oz);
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
