// The bike: an aero road bike modelled in Blender (tools/blender/bike), in
// the frame of rider.js (+Z forward, +Y up, -X = drive side, metres, origin
// on the ground). Two draw calls: all that is solid, then the veils of the fast
// wheels. A single shader for all its materials and all its moving parts: every
// vertex carries the number of its material, the one of its part (a table says
// where each of them is) and the ambient occlusion baked in Blender.
//
//   await preloadBike();            // once, before the first `new Bike3D`
//   const bike = new Bike3D({ color: '#b5121b' });
//   bike.setEnvironment(envMap, 0.9);
//   bike.update(dt, { speed, cadence, crankAngle, wheelAngle, steer });
//
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { pack } from './packed.js';

const TAU = Math.PI * 2;
const R = 0.336; // wheel radius, from the axle to the road
const DIR = 'assets/models/bike/';
const ATLAS = [2048, 1024]; // pixels of atlas.webp
const COGS = [30, 27, 24, 21, 19, 17, 16, 15, 14, 13, 12, 11]; // teeth, as in tools/blender/bike/common.py

// colour (linear), roughness | metalness, varnish, its roughness, sheen of
// the bare material | streaks, dried drops, scratches, relief (mm)
// (the blacks are told apart by their grey and by their gloss: dusty tyres,
// lacquered rims, silky bar and post, soft tape)
const LOOK = {
  paint: [[1, 1, 1], 0.4, 0.5, 1, 0.03, 0.15, 0.05, 0.08, 0, 0],
  decal: [[1, 1, 1], 0.4, 0.5, 1, 0.03, 0.15, 0.05, 0.08, 0, 0],
  carbon: [[0.0125, 0.0127, 0.0135], 0.45, 0.0, 1, 0.07, 0.3, 0.12, 0.08, 0, 0],
  satin: [[0.0165, 0.0168, 0.0178], 0.46, 0.0, 0.45, 0.3, 0.6, 0.14, 0.06, 0, 0],
  rim: [[0.0098, 0.01, 0.0108], 0.5, 0.0, 1, 0.085, 0.3, 0.1, 0.1, 0, 0],
  tyre: [[0.042, 0.0412, 0.04], 0.93, 0.0, 0, 0.5, 0.5, 0.1, 0.18, 0, 0.5],
  rubber: [[0.026, 0.026, 0.027], 0.7, 0.0, 0, 0.5, 0.8, 0.1, 0.1, 0, 0],
  tape: [[0.0225, 0.0225, 0.0235], 0.8, 0.0, 0, 0.5, 0.6, 0.12, 0.08, 0, 0.5],
  hood: [[0.016, 0.016, 0.017], 0.56, 0.0, 0, 0.5, 0.9, 0.14, 0.05, 0, 0.1],
  saddle: [[0.0145, 0.0145, 0.0155], 0.44, 0.0, 0, 0.5, 1, 0.12, 0.05, 0, 0.14],
  metal: [[0.52, 0.52, 0.53], 0.27, 1.0, 0, 0.5, 1, 0.16, 0.12, 0.2, 0],
  turned: [[0.5, 0.5, 0.51], 0.3, 1.0, 0, 0.5, 1, 0.16, 0.1, 0.25, 0],
  cog: [[0.44, 0.44, 0.445], 0.33, 1.0, 0, 0.5, 1, 0.2, 0.16, 0.2, 0],
  chain: [[0.4, 0.4, 0.395], 0.38, 1.0, 0, 0.5, 1, 0.2, 0.15, 0.1, 0],
  darkmetal: [[0.044, 0.0445, 0.048], 0.36, 0.6, 0, 0.5, 1, 0.2, 0.12, 0.1, 0],
  plastic: [[0.0195, 0.0195, 0.0208], 0.5, 0.0, 0, 0.5, 0.95, 0.16, 0.1, 0, 0],
  bottle: [[0.66, 0.68, 0.69], 0.4, 0.0, 0, 0.5, 0.9, 0.14, 0.1, 0, 0],
  cap: [[0.022, 0.022, 0.024], 0.45, 0.0, 0, 0.5, 0.95, 0.12, 0.1, 0, 0],
  screen: [[1, 1, 1], 0.45, 0.0, 1, 0.05, 0.3, 0.02, 0.05, 0, 0],
  steel: [[0.27, 0.27, 0.272], 0.42, 1.0, 0, 0.5, 1, 0.3, 0.2, 0.2, 0],
};
const NAMES = Object.keys(LOOK);
const ID = Object.fromEntries(NAMES.map((n, i) => [n, i]));
// what turns in a lathe shines in fans; the chain is oily; shoes scratch the
// plates of the pedals
const MATERIAL_OF = (node, name) => {
  if (name === 'metal') {
    if (node === 'chain_link') return 'chain';
    if (node === 'cassette') return 'cog';
    if (/^(wheel|crank|jockey)/.test(node)) return 'turned';
    if (/^pedal/.test(node)) return 'steel';
  }
  return name in ID ? name : 'plastic';
};

// What moves against the rest, in the order of the table of their places; after
// them come the links of the chain, one by one.
const PARTS = ['frame', 'steer', 'crank', 'pedal_right', 'pedal_left', 'cassette', 'jockey_up', 'jockey_low', 'wheel_rear', 'wheel_front'];
const [FRAME, STEER, CRANK, PEDAL, , CASSETTE, JOCKEY, , WHEEL] = PARTS.keys();
const LINK = PARTS.length;
const BACK = 128; // (added to the number of a part: the back of a single sheet)
// In what order its triangles are, in each of its lighter versions: what the
// blur of a fast wheel replaces, then what a bike far away can do without, and
// the chain last (it casts no shadow: at 8 mm, finer than the pixels of the
// game's shadow map, it would only flicker).
const FADES = 0, MAIN = 1, PEDALS = 2, SMALL = 3, CHAIN = 4;
const GROUP = { pedal_right: PEDALS, pedal_left: PEDALS, cassette: SMALL, jockey_up: SMALL, jockey_low: SMALL, chain_link: CHAIN };

let loading = null; // promise of the kit
let kit = null; // { at: {name: where its axle is}, geometry, data, textures }

export function preloadBike() {
  if (!loading) {
    loading = load().then(
      (k) => (kit = k),
      (e) => {
        loading = null; // (another try stays possible)
        throw e;
      },
    );
  }
  return loading.then(() => undefined);
}

async function load() {
  const glb = (await import('../../../../assets/models/bike/bike.glb')).default; // (a file of its own, see build-renderer.mjs)
  const buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  const tl = new THREE.TextureLoader();
  const [gltf, atlas, detail, bump] = await Promise.all([
    new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no)),
    ...['atlas.webp', 'detail.jpg', 'bump.jpg'].map((f) => tl.loadAsync(DIR + f)),
  ]);
  for (const t of [detail, bump]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  for (const t of [atlas, detail, bump]) {
    t.anisotropy = 8;
    t.flipY = false;
  }
  const data = gltf.scene.userData, at = Object.fromEntries(gltf.scene.children.map((o) => [o.name, o.position.clone()]));
  return { at, data, geometry: await merge(gltf.scene, gltf.parser, data.chain.links), textures: { atlas, detail, bump } };
}

// The whole bike in one geometry, each part around its own axle, and its lighter
// versions: the same vertices, fewer triangles (tools/models/lighter.mjs), one
// list after the other.
// geometry.userData.levels: [{ start, ends: where each group ends }, …]
async function merge(scene, parser, links) {
  const all = [], at = new THREE.Matrix4();
  scene.updateMatrixWorld(true);
  for (const node of scene.children) {
    const { name } = node, chain = name === 'chain_link';
    at.copy(node.matrixWorld).invert();
    node.traverse((o) => {
      if (!o.isMesh) return;
      // (single sheets, seen from both sides: the links are open inside and the
      // cogs have no back)
      all.push({ g: o.geometry, m: at.clone().multiply(o.matrixWorld), id: ID[MATERIAL_OF(name, o.material.name)], part: chain ? LINK : PARTS.indexOf(name), group: GROUP[name] ?? MAIN, wheel: name.startsWith('wheel'), times: chain ? links : 1, sides: chain || name === 'cassette' ? 2 : 1 });
    });
  }
  for (const p of all) {
    p.lists = await Promise.all([p.g.index, ...(p.g.userData.lods || []).map((i) => parser.getDependency('accessor', i))]);
    p.n = p.g.attributes.position.count;
  }
  const count = all.reduce((s, p) => s + p.n * p.times * p.sides, 0);
  const position = new Float32Array(count * 3), normal = new Int16Array(count * 4), uv = new Float32Array(count * 2), info = new Uint8Array(count * 4);
  const v = new THREE.Vector3();
  let k = 0;
  for (const p of all) {
    const { position: at, normal: n, uv: t, color: c } = p.g.attributes, { uvRange } = p.g.userData;
    p.k = k;
    for (let i = 0; i < p.n; i++, k++) {
      v.fromBufferAttribute(at, i).applyMatrix4(p.m).toArray(position, k * 3);
      v.fromBufferAttribute(n, i).normalize().multiplyScalar(32767).round().toArray(normal, k * 4);
      uv[k * 2] = t.getX(i) * uvRange;
      uv[k * 2 + 1] = t.getY(i) * uvRange;
      info[k * 4] = Math.round(c.getX(i) * 255);
      info[k * 4 + 1] = Math.round(c.getW(i) * 255);
      info[k * 4 + 2] = p.id;
      info[k * 4 + 3] = p.part;
    }
    for (let j = 1; j < p.times * p.sides; j++, k += p.n) {
      for (const [a, m] of [[position, 3], [normal, 4], [uv, 2], [info, 4]]) a.copyWithin(k * m, p.k * m, (p.k + p.n) * m);
      const part = p.part + Math.floor(j / p.sides) + (j % p.sides ? BACK : 0);
      for (let i = 0; i < p.n; i++) info[(k + i) * 4 + 3] = part;
    }
    p.fades = p.wheel && Uint8Array.from({ length: p.n }, (_, i) => +(c.getW(i) > 0.02));
  }
  // (how many indices of each group there are, then the lists)
  const group = (p, a) => (p.fades && p.fades[a] ? FADES : p.group);
  let start = 0;
  const levels = all[0].lists.map((_, l) => {
    const n = [0, 0, 0, 0, 0];
    for (const p of all) {
      const ix = p.lists[l];
      if (!p.fades) n[p.group] += ix.count * p.times * p.sides;
      else for (let i = 0; i < ix.count; i += 3) n[group(p, ix.getX(i))] += 3;
    }
    const from = start, ends = n.map((x) => (start += x));
    return { start: from, ends };
  });
  const index = new Uint32Array(start);
  levels.forEach(({ start, ends }, l) => {
    const to = [start, ...ends];
    for (const p of all) {
      const ix = p.lists[l];
      for (let j = 0; j < p.times * p.sides; j++) {
        const k = p.k + j * p.n, turned = j % p.sides;
        for (let i = 0; i < ix.count; i += 3) {
          const a = ix.getX(i), g = group(p, a), o = to[g];
          to[g] = o + 3;
          index[o] = k + a;
          index[o + 1] = k + ix.getX(i + 1 + turned);
          index[o + 2] = k + ix.getX(i + 2 - turned);
        }
      }
    }
  });
  for (const p of all) p.g.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4, true));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.userData = { levels };
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0.09), 1.05); // (once its parts are in their places)
  return geo;
}

// The same numbers, on the graphics card of another landscape (one that goes away
// takes its own ones with it). names: of what is needed, or all of it.
function own(g, names = Object.keys(g.attributes)) {
  const o = new THREE.BufferGeometry();
  for (const k of names) o.setAttribute(k, new THREE.BufferAttribute(g.attributes[k].array, g.attributes[k].itemSize, g.attributes[k].normalized));
  o.setIndex(new THREE.BufferAttribute(g.index.array, 1));
  o.userData = g.userData;
  o.boundingSphere = g.boundingSphere;
  return o;
}

// ------------------------------------------------------------------- shader
// Where the part of this vertex is, in the frame of the bike: bikeTurn and
// bikeMove. (Every value that a triangle needs whole is the same at its three
// corners, and rounded where it is read: a flat one costs a stage more on
// the cards of Windows.)
const PART = `
attribute vec4 aInfo; // how open it is to the light, a second value, its material, its part (all of them over 255)
uniform highp mat4 uParts[${PARTS.length}];
`;
const PLACE = `
float bikePart = floor(aInfo.w * 255.0 + 0.5), bikeBack = step(${BACK}.0, bikePart);
bikePart -= ${BACK}.0 * bikeBack;
mat3 bikeTurn;
vec3 bikeMove;
`;
const VERT_HEAD = PART + `
uniform vec4 uLinks[LINKS]; // of the chain: y, z, and which way they lie
uniform float uChainX;
uniform vec3 uDown; // of a wheel: which way the road is (y, z), and how far
varying vec3 vObj;
varying vec3 vNObj;
varying vec2 vBikeUv;
varying vec2 vInfo;
varying vec3 vIds; // material, part, 1: the back of a sheet
`;

const VERT_NORMAL = PLACE + `
vIds = vec3(aInfo.z * 255.0, bikePart, bikeBack);
vInfo = aInfo.xy;
if (bikePart < ${LINK - 0.5}) {
  mat4 m = uParts[int(bikePart)];
  bikeTurn = mat3(m);
  bikeMove = m[3].xyz;
  objectNormal = bikeTurn * objectNormal;
} else {
  // (outer and inner links alternate: the same shape, narrower; the inner ones
  // sit between the outer ones)
  int i = int(bikePart) - ${LINK};
  vec4 q = uLinks[i];
  float thin = 1.0;
  if ((i & 1) == 1) {
    thin = 0.62;
    vInfo = vec2(vInfo.x * 0.75, 1.0);
  }
  bikeTurn = mat3(thin, 0.0, 0.0, 0.0, q.z, -q.w, 0.0, q.w, q.z);
  bikeMove = vec3(uChainX, q.xy);
  objectNormal = bikeTurn * vec3(objectNormal.x / (thin * thin), objectNormal.yz);
}
`;

const VERT_BODY = `
vBikeUv = uv;
vNObj = normal;
vObj = position;
if (bikePart > ${WHEEL - 0.5} && bikePart < ${LINK - 0.5}) {
  // the tyre gives way under the rider: a flat of 6 cm, and bulging sides
  float bikeSink = dot(transformed.yz, uDown.xy) - uDown.z;
  if (bikeSink > 0.0) {
    transformed.yz -= uDown.xy * bikeSink;
    transformed.x *= 1.0 + 40.0 * bikeSink;
  }
}
transformed = bikeTurn * transformed + bikeMove;
`;

// How long a mark passes over a point while the shutter is open: marks of
// this width come by every period, the shutter lets the wheel turn by arc.
const SMEAR = `
float bikeSmear(float x, float period, float width, float arc) {
  vec2 e = (x + 0.5 * width + vec2(0.5, -0.5) * arc) / period;
  vec2 c = floor(e) * width + min(fract(e) * period, width);
  return (c.x - c.y) / arc;
}
`;

// What the varnish and the metals reflect besides the sky of the environment
// map and of the hemisphere light: the grey road under the bike instead of
// grass, and along the horizon the dark line of a landscape. Its crest is a
// slow swell that slides past as the bike moves on: a varnish shows every
// notch of it, and the horizon of the map alone would turn it to milk.
const FRAG_SCENERY = `
uniform vec4 uRide; // forward (x, z), distance travelled (m), how much of it
vec3 bikeRoad(vec3 c, float y) {
  return mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.99, 0.97, 0.95), 0.92 * smoothstep(0.14, -0.08, y));
}
vec3 bikeScenery(vec3 c, vec3 d, float rough) {
  float flatLen = max(length(d.xz), 1e-3), el = d.y / flatLen;
  vec2 h = d.xz / flatLen;
  float side = abs(h.x * uRide.y - h.y * uRide.x);
  float s = dot(h, uRide.xy) * 13.0 / max(side, 0.25) + uRide.z;
  float top = 0.10 + side * (0.06 + 0.04 * sin(s * 0.21) + 0.02 * sin(s * 0.53 + 1.7));
  float soft = 0.12 + 0.6 * rough;
  // (the colours of envmap.js, which the land replaces)
  vec3 was = d.y > 0.0 ? mix(vec3(0.687, 0.791, 0.888), vec3(0.109, 0.275, 0.673), pow(d.y, 0.55)) : mix(vec3(0.687, 0.791, 0.888), vec3(0.105, 0.120, 0.065), min(-4.0 * d.y, 1.0));
  vec3 land = mix(vec3(0.150, 0.165, 0.150), vec3(0.120, 0.118, 0.115), smoothstep(0.03 + soft, -0.03 - soft, el));
  // (as bright as the map says for this light, but in its own colour)
  const vec3 lum = vec3(0.2126, 0.7152, 0.0722);
  return mix(c, land * dot(c, lum) / dot(was, lum), uRide.w * smoothstep(top + soft, top - soft, el));
}
`;

const FRAG_HEAD = `
uniform sampler2D uAtlas;
uniform sampler2D uDetail;
uniform sampler2D uBump;
uniform sampler2D uScreen;
uniform vec3 uPaint;
uniform vec3 uShade;
uniform vec3 uInk;
uniform vec3 uAccent;
uniform vec4 uMatA[${NAMES.length}];
uniform vec4 uMatB[${NAMES.length}];
uniform vec4 uMatC[${NAMES.length}];
uniform float uArc; // how far a wheel turns while the shutter is open
uniform vec3 uSplit[2];
uniform vec3 uSplitN;
uniform mat3 normalMatrix;
uniform highp mat4 uParts[${PARTS.length}];
varying vec3 vObj;
varying vec3 vNObj;
varying vec2 vBikeUv;
varying vec2 vInfo;
varying vec3 vIds;
float bikeAo, bikeCoat, bikeCoatRough, bikeSpec;
vec3 bikeEnvNormal; // what the environment sees of brushed metal
${SMEAR}
vec3 bikeHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// How bright the strands of a 2/2 twill are, tows 1.8 mm wide. All of them
// are the same black: one family shines while the other lies across the light,
// and they swap as the surface turns. ex, ey: the plane of p in view space.
float bikeWeave(vec2 p, vec3 ex, vec3 ey, vec3 n, vec3 V, vec3 H) {
  p = mat2(0.7071, 0.7071, -0.7071, 0.7071) * p / 0.0018;
  vec2 i = floor(p), f = p - i - 0.5;
  float m = mod(i.x - i.y, 4.0), odd = mod(m, 2.0) < 1.0 ? -0.5 : 0.5;
  bool warp = m < 2.0;
  float along = warp ? f.y - odd : f.x + odd, across = warp ? f.x : f.y;
  vec3 T = warp ? ex + ey : ex - ey;
  T = normalize(T - n * dot(T, n)) - n * along * 0.35; // it dives under its neighbours
  T = normalize(T);
  float a = dot(T, H), b = dot(T, V);
  float shine = 0.75 * exp(-14.0 * a * a) + 0.35 * exp(-5.0 * b * b);
  return shine * (1.0 - 0.75 * smoothstep(0.26, 0.5, abs(across))) * (1.0 - 0.6 * smoothstep(0.7, 1.0, abs(along)));
}
// The atlas holds soft ramps around its letters: cut them at the middle, as
// sharp as the pixels allow (from afar what is left is the ink a pixel sees).
vec3 bikeInk(vec2 at, vec2 dx, vec2 dy) {
  vec2 texels = vec2(${ATLAS.join('.0, ')}.0);
  float w = clamp(max(length(dx * texels), length(dy * texels)) / 12.0, 0.03, 0.5);
  return clamp((textureGrad(uAtlas, at, dx, dy).rgb - 0.5 + w) / (2.0 * w), 0.0, 1.0);
}
// The name on a rim, once on each side, read around the wheel.
vec3 bikeLabel(float a, float down, vec2 dx, vec2 dy) {
  a -= 6.2831853 * floor(a / 6.2831853 + 0.5);
  float u = a * 0.292 / 0.35;
  if (abs(u) > 0.494 || abs(down - 0.5) > 0.47) return vec3(0.0); // (short of what lies next to it in the atlas)
  return bikeInk(vec2(u + 0.5, (160.0 + 96.0 * down) / 512.0) * 0.5, dx, dy);
}
// Raised ribs on both flanks of a hood, under the palm and the fingers.
float bikeGrip(vec3 p) {
  vec2 q = mat2(0.965, -0.262, 0.262, 0.965) * (p.zy - vec2(0.2020, 0.0530)); // along the hood, across it
  float edge = 1.0 - pow(abs(q.x) / 0.0270, 3.0) - pow(abs(q.y) / 0.0105, 3.0);
  float rib = abs(fract((q.x + abs(q.y) * 0.55) / 0.0027) - 0.5) * 2.0;
  return smoothstep(0.0, 0.25, edge) * smoothstep(0.25, 0.75, rib);
}
// (Mikkelsen) normal bent by a height given at three neighbouring points
vec3 bikeBend(vec3 n, vec3 h) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * ((h.y - h.x) * r1 + (h.z - h.x) * r2);
  return normalize(abs(det) * n - g);
}
// A pixel of a thin tube sees many angles at once: its highlight is as wide
// as they are (Tokuyoshi and Kaplanyan). Without this a varnish sparkles, or
// its highlight falls between the pixels and the paint looks like clay.
float bikeWide(float rough, vec3 n) {
  vec3 a = dFdx(n), b = dFdy(n);
  float r = rough * rough;
  return pow(min(r * r + min(0.5 * (dot(a, a) + dot(b, b)), 0.2), 1.0), 0.25);
}
`;

const id = (n) => `${ID[n]}.0`;
const FRAG_BODY = `
{
  float mat = floor(vIds.x + 0.5), part = floor(vIds.y + 0.5);
  int bikeId = int(mat);
  vec4 matA = uMatA[bikeId], matB = uMatB[bikeId], matC = uMatC[bikeId];
  float spun = part > ${WHEEL - 0.5} && part < ${LINK - 0.5} ? uArc : 0.0; // (of a wheel)
  mat3 axes = normalMatrix * mat3(uParts[int(min(part, ${LINK - 1}.0))]);
  vec3 P = vObj, No = normalize(vNObj), Na = abs(No);
  vec3 V = normalize(vViewPosition), H = V;
#if NUM_DIR_LIGHTS > 0
  H = normalize(directionalLights[0].direction + V);
#endif
  float px = length(fwidth(P)); // metres per pixel
  vec3 base = matA.rgb;
  float rough = matA.a;
  metalnessFactor = matB.x;
  bikeCoat = matB.y;
  bikeCoatRough = matB.z;
  bikeSpec = matB.w;
  bikeAo = vInfo.x;
  bool isRim = mat == ${id('rim')}, isTyre = mat == ${id('tyre')};
  // --- wear: photographs projected from the side and from above (what turns
  // too fast to be seen melts into its mean)
  vec3 wear = mix(texture2D(uDetail, P.zx * 3.3).rgb, texture2D(uDetail, P.zy * 3.3).rgb, smoothstep(0.3, 0.7, Na.x));
  float still = 1.0 - smoothstep(0.01, 0.08, spun);
  bool isCog = mat == ${id('cog')};
  wear = mix(vec3(0.3, 0.1, 0.25), wear, isCog ? 0.35 : still);
  // --- printed matter
  vec2 atx = clamp(dFdx(vBikeUv), -0.02, 0.02), aty = clamp(dFdy(vBikeUv), -0.02, 0.02);
  vec3 print = vec3(0.0);
  if (isRim) {
    float rad = length(P.yz), a = (atan(P.z, P.y) - 1.5707963) * (P.x < 0.0 ? 1.0 : -1.0), down = (0.3085 - rad) / 0.0328;
    if (abs(P.x) > 0.0035) {
      // (the angle has a seam, half a turn away from the name: work out how
      // it changes from the place itself)
      vec2 t = vec2(-P.z, P.y) / (rad * rad) * (P.x < 0.0 ? 1.0 : -1.0), o = P.yz / rad;
      vec2 k = vec2(0.292 / 0.35 * 0.5, -96.0 / 1024.0 / 0.0328);
      vec2 dx = vec2(dot(t, dFdx(P.yz)), dot(o, dFdx(P.yz))) * k, dy = vec2(dot(t, dFdy(P.yz)), dot(o, dFdy(P.yz))) * k;
      if (spun < 0.002) print = bikeLabel(a, down, dx, dy);
      else {
        // smeared over the arc it turns while the shutter is open; once the
        // letters are gone, the pale band that the eye keeps of them
        if (spun < 0.14) {
          vec2 wide = dx + vec2(sign(dx.x + 1e-9) * spun * 0.05, 0.0);
          for (int i = 0; i < 8; i++) print += bikeLabel(a + spun * (float(i) * 0.125 - 0.4375), down, wide, dy) * 0.125;
        }
        float arc = mix(spun, 6.2831853, smoothstep(0.10, 0.42, spun));
        vec3 mean = vec3(0.27, 0.035, 0.0) * smoothstep(0.02, 0.24, down) * smoothstep(0.98, 0.76, down);
        print = mix(print, mean * bikeSmear(a, 6.2831853, 1.19, arc), smoothstep(0.05, 0.14, spun));
      }
    }
  } else if (!isTyre) print = bikeInk(vBikeUv, atx, aty);
  // paint in front of the line, carbon behind (the fork has a line of its own)
  float split = dot(P - uSplit[vInfo.y > 0.5 ? 1 : 0], uSplitN), splitW = max(fwidth(split) * 0.7, 1e-5);
  // --- relief: where to read it, and how high it is
  vec2 wp = Na.x > max(Na.y, Na.z) ? P.zy : (Na.y > Na.z ? P.zx : P.xy), bu = wp / 0.045;
  vec3 pick = vec3(0.0, 0.0, 1.0);
  if (mat == ${id('tape')}) { bu = vBikeUv; pick = vec3(1.0, 0.0, 0.0); }
  else if (isTyre) { bu = vBikeUv; pick = vec3(0.0, 1.0, 0.0); }
  vec2 bx = dFdx(bu), by = dFdy(bu);

  bool painted = mat == ${id('paint')} || mat == ${id('decal')};
  float carbonK = mat == ${id('carbon')} ? 1.0 : 0.0;
  if (painted) carbonK = smoothstep(-splitW, splitW, split);

  if (painted) {
    // flakes under the varnish: tiny round mirrors, each at its own angle,
    // that melt together well before they get as small as the pixels
    float fk = 1.0 - smoothstep(0.12, 0.42, px * 2800.0);
    vec3 q = P * 2800.0, cell = floor(q), fl = bikeHash(cell + 7.0);
    float spark = fk > 0.0 ? smoothstep(0.42, 0.24, length(q - cell - 0.3 - 0.4 * fl)) * fk : 0.0;
    vec3 tilt = bikeHash(cell + 19.0) - 0.5;
    // metallic: brightest where one looks straight at them, deeper aside
    float facing = saturate(dot(normal, V));
    vec3 c = mix(uShade, uPaint, facing) * (1.0 + 0.5 * spark * (fl.x - 0.35));
    float stripe = smoothstep(-0.0095 - splitW, -0.0095 + splitW, split) * smoothstep(-0.0060 + splitW, -0.0060 - splitW, split);
    float inkK = mat == ${id('paint')} ? print.r : 0.0;
    float k = max(stripe, inkK) * (1.0 - carbonK);
    c = mix(c, uInk, k);
    metalnessFactor = mix(metalnessFactor, 0.0, k);
    bikeSpec = mix(bikeSpec, 0.3, k);
    float inlay = mat == ${id('decal')} ? print.r : 0.0; // the badge: plain metal, no flakes
    c = mix(c, vec3(0.72, 0.72, 0.74), inlay);
    metalnessFactor = mix(metalnessFactor, 1.0, inlay);
    rough = mix(rough, 0.24, inlay);
    normal = normalize(normal + axes * tilt * 0.45 * spark * (1.0 - max(k, inlay)) * (1.0 - carbonK));
    base = c;
  }
  if (carbonK > 0.0) {
    // (seen from three sides, each fading into the next)
    float weaveK = 1.0 - smoothstep(0.12, 0.36, px / 0.0018), b = 0.16;
    if (weaveK > 0.0) {
      vec3 w = Na * Na * Na;
      w *= w;
      w /= w.x + w.y + w.z;
      vec3 X = axes[0], Y = axes[1], Z = axes[2];
      float s = 0.0;
      if (w.x > 0.02) s += w.x * bikeWeave(P.zy, Z, Y, normal, V, H);
      if (w.y > 0.02) s += w.y * bikeWeave(P.zx, Z, X, normal, V, H);
      if (w.z > 0.02) s += w.z * bikeWeave(P.xy, X, Y, normal, V, H);
      b = mix(b, s, weaveK);
    }
    base = mix(base, vec3(0.0095, 0.0097, 0.0104) + vec3(0.05, 0.051, 0.054) * b, carbonK);
    rough = mix(rough, 0.45, carbonK);
    metalnessFactor = mix(metalnessFactor, 0.0, carbonK);
    bikeCoatRough = mix(bikeCoatRough, 0.07, carbonK);
    bikeSpec = mix(bikeSpec, 0.3, carbonK);
  }
  if (isRim) {
    // unidirectional: faint streaks around the rim, under the same lacquer
    base *= 0.75 + 0.8 * wear.r;
    base = mix(base, vec3(0.62, 0.62, 0.63), print.r);
    base = mix(base, uAccent, print.g);
  }
  if (mat == ${id('saddle')}) base = mix(base, vec3(0.4), print.r * 0.9);
  // --- relief of tape, tread, leather
  if (matC.w > 0.0) {
    vec3 h = vec3(dot(textureGrad(uBump, bu, bx, by).rgb, pick), dot(textureGrad(uBump, bu + bx, bx, by).rgb, pick), dot(textureGrad(uBump, bu + by, bx, by).rgb, pick));
    vec3 rise = h * matC.w * 0.001;
    if (mat == ${id('hood')} && Na.x > 0.45) {
      float k = smoothstep(0.45, 0.75, Na.x) * (1.0 - smoothstep(0.0006, 0.0014, px));
      vec3 g = vec3(bikeGrip(P), bikeGrip(P + dFdx(P)), bikeGrip(P + dFdy(P))) * k;
      rise += g * 0.00032;
      h.x += (g.x - 0.4) * 0.3 * smoothstep(0.0, 0.2, max(g.x, max(g.y, g.z)));
    }
    if (isTyre) { h = mix(vec3(0.62), h, still); rise *= still; }
    normal = bikeBend(normal, rise);
    base *= 0.72 + 0.5 * h.x;
    rough += (0.5 - h.x) * 0.1;
  }
  if (mat == ${id('tape')}) {
    // each turn lies on the edge of the one before
    float v = fract(vBikeUv.y);
    bikeAo *= 1.0 - 0.5 * exp(-pow((v - 0.13) / 0.06, 2.0));
  }
  if (isTyre) {
    // grey with dust where it meets the road, darker on the casing
    float s = abs(vBikeUv.y - 0.5) * 2.0;
    base = mix(base * 0.72, vec3(0.074, 0.071, 0.066), smoothstep(0.46, 0.12, s) * (0.6 + 0.6 * wear.r));
  }
  if (mat == ${id('turned')} || mat == ${id('cog')} || mat == ${id('chain')} || mat == ${id('metal')} || mat == ${id('steel')}) {
    rough += (wear.b - 0.25) * matC.z;
    base *= 1.0 - 0.18 * wear.r;
  }
  if (mat == ${id('chain')} && Na.x > 0.7) {
    // the ends of the pins, flush with the outer plates, in a ring of old oil
    vec2 q = P.yz - vec2(0.0, P.z > 0.00635 ? 0.0127 : 0.0);
    float d = length(q), w = max(fwidth(d), 1e-5), k = (1.0 - vInfo.y) * (1.0 - smoothstep(0.0005, 0.0016, px));
    float head = smoothstep(0.00165 + w, 0.00165 - w, d);
    base *= 1.0 + k * (0.3 * head - 0.62 * (1.0 - head) * smoothstep(0.0025, 0.0018, d));
    // the plates are pressed: their waist lies a little lower
    base *= 1.0 - 0.14 * k * smoothstep(0.0036, 0.0063, d);
  }
  bikeEnvNormal = normal;
  if ((isCog || mat == ${id('turned')}) && Na.x > 0.5) {
    // turned on a lathe: the sun spreads into two fans
    float rad = length(P.yz);
    vec3 T = normalize(axes * vec3(0.0, -P.z, P.y));
    if (isCog) {
      // pockets pressed into some of the teeth lift the chain to the next
      // cog: slanted, and only near the root of the teeth
      const float cogs[12] = float[12](${COGS.map((n) => n + '.0').join(', ')});
      int k = clamp(int((-0.0266 - P.x) / 0.00356 + 0.5), 0, 11);
      float n = cogs[k], t = (atan(P.z, P.y) - vBikeUv.x) / 6.2831853 * n, i = mod(floor(t), n);
      float lift = mod(i * 2.0 + float(k), floor(n * 0.25 + 1.5)) < 1.5 ? 1.0 : 0.0;
      vec2 q = vec2(fract(t) - 0.5, (rad - 0.0127 / (2.0 * sin(3.1415927 / n))) / 0.0127) - vec2(0.05, -0.36);
      q = mat2(0.86, -0.51, 0.51, 0.86) * q;
      float d = length(max(abs(q) - vec2(0.32, 0.05), 0.0)) - 0.10;
      float e = max(fwidth(d), 0.02), pit = lift * smoothstep(e, -e, d) * (1.0 - smoothstep(0.0005, 0.0014, px));
      vec3 O = normalize(axes * vec3(0.0, P.y, P.z));
      normal = normalize(normal + (O * 0.07 + T * 0.05) * pit);
      base *= (1.0 - 0.16 * pit) * (1.0 - 0.35 * lift * smoothstep(0.05, 0.0, abs(d)) * (1.0 - smoothstep(0.0004, 0.0010, px)));
    }
    float ring = texture2D(uDetail, vec2(0.13, rad * 21.0)).b - 0.3;
    vec3 grain = axes * vec3(0.0, P.y, P.z) / max(rad, 1e-3) * ring * 0.06;
    bikeEnvNormal = normalize(mix(normal, normalize(V - T * dot(V, T)), 0.22) + grain);
    normal = normalize(mix(normal, normalize(H - T * dot(H, T)), 0.5 * smoothstep(0.0, 0.3, dot(H, normal))) + grain);
    if (isCog) {
      // in the shade of the next cog, 3.6 mm in front of it
      if (No.x < -0.5) bikeAo *= vIds.z < 0.5 ? mix(0.55, 1.0, smoothstep(-0.0040, 0.0048, rad - vInfo.y * 0.1)) : 0.6;
      // each cog came out of its own bath; oil and dust at the bottom
      base *= 0.88 + 0.24 * fract(sin(floor(P.x / 0.00356 + 0.5) * 78.233) * 43758.5453);
      base *= mix(vec3(0.55, 0.53, 0.50), vec3(1.0), smoothstep(0.15, 0.6, bikeAo));
      rough = mix(0.5, rough, smoothstep(0.15, 0.6, bikeAo));
    }
  }
  if (mat == ${id('bottle')}) {
    base = mix(base, uAccent, print.g);
    base = mix(base, vec3(0.012), print.b);
    base = mix(base, vec3(0.8), print.r);
  }
  if (mat == ${id('screen')}) {
    base = pow(textureGrad(uScreen, vBikeUv, dFdx(vBikeUv), dFdy(vBikeUv)).rgb, vec3(2.2));
    totalEmissiveRadiance += base * 0.16;
  }
  // --- wear over everything: fingers, water, dust
  rough = clamp(rough + (wear.r - 0.3) * matC.x, 0.05, 1.0);
  bikeCoatRough = clamp(bikeCoatRough + (wear.r * 0.35 + wear.g) * 0.05, 0.03, 1.0);
  float dust = clamp(wear.g * matC.y * (1.0 - 0.6 * metalnessFactor) + (1.0 - bikeAo) * matC.y * 0.25, 0.0, 0.5);
  base = mix(base, vec3(0.13, 0.12, 0.105), dust * 0.5);
  diffuseColor.rgb = base;
  roughnessFactor = mix(rough, 0.85, dust * 0.4);
}
`;

// At the edge of a thin tube one pixel sees every angle up to the grazing
// one, where varnish is a mirror: without this the outlines would be dotted
// with white and would flicker.
const FRAG_EDGE = `
{
  vec3 V = normalize(vViewPosition);
  float nv = dot(clearcoatNormal, V), w = min(fwidth(nv) * 0.8, 0.45);
  clearcoatNormal = normalize(clearcoatNormal + V * max(w - nv, 0.0));
  normal = normalize(normal + V * max(w - dot(normal, V), 0.0));
  bikeEnvNormal = normalize(bikeEnvNormal + V * max(w - dot(bikeEnvNormal, V), 0.0));
}
`;

const FRAG_MATERIAL = `
material.roughness = bikeWide(max(roughnessFactor, 0.06), normal);
material.clearcoat = bikeCoat;
material.clearcoatRoughness = bikeWide(max(bikeCoatRough, 0.045), clearcoatNormal);
// (a tube as a whole never mirrors like the very edge of one)
material.clearcoatF90 = 0.5;
material.specularColor = vec3(0.04 * bikeSpec);
material.specularColorBlended = mix(material.specularColor, diffuseColor.rgb, metalnessFactor);
material.specularF90 = mix(bikeSpec * 0.6, 1.0, metalnessFactor);
`;

// (what <aomap_fragment> does, with the occlusion of the vertices)
const FRAG_AO = `
reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(bikeAo, material.diffuseContribution);
clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), bikeAo, material.clearcoatRoughness);
reflectedLight.indirectSpecular *= computeMultiBounceOcclusion(computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), bikeAo, material.roughness), material.specularColorBlended);
// corners are darker in the sun as well: light bounces less there
reflectedLight.directDiffuse *= 0.6 + 0.4 * bikeAo;
reflectedLight.directSpecular *= smoothstep(0.0, 0.55, bikeAo);
`;

const FRAG_LIGHT = `
{
  mat3 view = mat3(viewMatrix); // (vector * view: from the camera to the world)
  vec3 ray = -geometryViewDir;
  irradiance = bikeRoad(irradiance, (geometryNormal * view).y);
  radiance = bikeScenery(radiance, reflect(ray, geometryNormal) * view, material.roughness);
#ifdef USE_CLEARCOAT
  clearcoatRadiance = bikeScenery(clearcoatRadiance, reflect(ray, geometryClearcoatNormal) * view, material.clearcoatRoughness);
  // (a deep blue mirrored by the varnish of a red bike makes it look like
  // wine: the eye corrects that, a picture does not)
  clearcoatRadiance = mix(clearcoatRadiance, vec3(dot(clearcoatRadiance, vec3(0.2126, 0.7152, 0.0722))), 0.55);
#endif
}
`;

// An app that draws the rider apart from the landscape, at a pace of his own,
// gives him a shadow map of his own as well (see apart()). The alpha of his
// picture then says where he is, not what share of his light is the sun's.
const OWN_VERT_HEAD = `
uniform mat4 uOwnM;
varying vec3 vOwn;
`;
const OWN_VERT_BODY = `
{
  vec4 q = uOwnM * modelMatrix * vec4(transformed + bikeTurn * normal * 0.012, 1.0); // (two of its pixels: no speckles)
  vOwn = q.xyz / q.w;
}
`;
const OWN_HEAD = `
uniform highp sampler2DShadow uOwnMap;
uniform float uOwn;
varying vec3 vOwn;
float bikeOwn() {
  if (uOwn < 0.5) return 1.0;
  float s = 0.0;
  for (int i = 0; i < 4; i++) s += textureGrad(uOwnMap, vec3(vOwn.xy + (vec2(i & 1, i >> 1) - 0.5) * 0.0032, vOwn.z + 0.001), vec2(0.0), vec2(0.0));
  return s * 0.25;
}
`;
const landAt = (land) => `
{
  ${land.at('(modelMatrix * vec4(transformed, 1.0)).xyz')}
}
`;
const OWN_LAMP = 'getDirectionalLightInfo( directionalLight, directLight );';

// land: what the landscape lets through of the sun and of the sky (see rider.js).
function bikeMaterial(uniforms, land = null) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 });
  m.defines.LINKS = uniforms.uLinks.value.length / 4;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, land && land.uniforms);
    sh.vertexShader = VERT_HEAD + OWN_VERT_HEAD + sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + (land ? land.vertex : ''))
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>' + VERT_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + VERT_BODY)
      .replace('#include <project_vertex>', '#include <project_vertex>' + OWN_VERT_BODY + (land ? landAt(land) : ''));
    const put = (after, code) => (sh.fragmentShader = sh.fragmentShader.replace(after, after + '\n' + code));
    put('#include <normal_fragment_begin>', 'if (vIds.z > 0.5) nonPerturbedNormal = normal = -normal;');
    put('#include <normal_fragment_maps>', FRAG_BODY);
    put('#include <clearcoat_normal_fragment_maps>', FRAG_EDGE);
    put('#include <lights_physical_fragment>', FRAG_MATERIAL);
    put('#include <lights_fragment_begin>', 'geometryNormal = bikeEnvNormal;'); // (the lamps are done)
    put('#include <lights_fragment_maps>', FRAG_LIGHT);
    put('#include <aomap_fragment>', FRAG_AO + (land ? land.end + 'clearcoatSpecularIndirect *= uRiderSky;\n' : ''));
    put('#include <envmap_physical_pars_fragment>', FRAG_SCENERY + FRAG_HEAD + OWN_HEAD + (land ? land.fragment : ''));
    put('#include <opaque_fragment>', 'if (uOwn > 0.5) gl_FragColor.a = 1.0;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', `float bikeSun = bikeOwn() * ${land ? land.value : '1.0'};\n` + THREE.ShaderChunk.lights_fragment_begin.replace(OWN_LAMP, OWN_LAMP + '\n    directLight.color *= bikeSun;'));
  };
  m.customProgramCacheKey = () => 'bike3d' + (land ? '-land' + land.key : '');
  return m;
}

// Its shape as the sun sees it, for a shadow map. (The faces the sun sees: from
// the back ones the shadow would start a tyre's width away from the tyre.)
function shadeMaterial({ uParts }) {
  const m = new THREE.MeshDepthMaterial({ shadowSide: THREE.FrontSide, colorWrite: false });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uParts = uParts;
    sh.vertexShader = PART + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = (uParts[int(mod(floor(aInfo.w * 255.0 + 0.5), ${BACK}.0))] * vec4(transformed, 1.0)).xyz;`);
  };
  m.customProgramCacheKey = () => 'bike3d-shadow';
  return m;
}

// ----------------------------------------------- blurred wheels, their feet
// Above walking pace the spokes and the brake rotor are not drawn any more:
// two cones where the spokes were and two rings do it for them. These do not
// turn, their shader works out how much of each point the spokes cover while
// the shutter is open: thin lines at first, then streaks that widen with the
// speed, and from about 25 km/h an even veil, denser towards the hub. (the
// shutter stays open from one picture to the next: nothing can strobe)
// The soft dark patches under the tyres belong to the same draw call.
// list: of both wheels, what is known of their spokes and of their rotor
function blurGeometry(list) {
  const pos = [], nor = [], par = [], patch = [], veils = [], spokes = [], track = [];
  list.forEach((l, i) => {
    const [n, hole, cross, , , , disc] = l;
    // the patches on the road come first: they are drawn at any speed
    const at = pos.length / 3;
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(x * 0.13, -R, z * 0.3);
      nor.push(0, 1, 0);
      par.push(3, 1, i);
    }
    for (const k of [0, 2, 1, 1, 2, 3]) patch.push(at + k);
    veils.push(veil(l, i, pos, nor, par));
    spokes.push(new THREE.Vector4(n / 2, hole, (cross * Math.PI) / 180, 0.2705));
    track.push(new THREE.Vector2(disc - 0.0147, disc + 0.0002));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(par, 3));
  // (twice: the front wheel over the other one, or under it)
  const [rear, front] = veils;
  g.setIndex([...patch, ...rear, ...front, ...patch, ...front, ...rear]);
  g.userData = { patch: patch.length, all: g.index.count / 2 };
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.34, 0.09), 0.9); // (once they are in their places)
  return { geometry: g, spokes, track };
}
// The cones and the rings of the wheel number i: more points, their triangles.
function veil([, , , fl0, fl1, rotor, disc], i, pos, nor, par) {
  const idx = [], rows = [
    // radius, x of both ends; kind: 0 spokes, 1 rotor arms, 2 rotor track
    // (the cones have few sides and end inside the rim)
    [0.0215, fl0, 0.27, -0.0022, 0, -1],
    [0.0215, fl1, 0.27, 0.0022, 0, 1],
    [0.021, rotor, disc - 0.0145, rotor, 1, 1],
    [disc - 0.0147, rotor + 0.0011, disc + 0.0002, rotor + 0.0011, 2, 1],
    [disc - 0.0147, rotor - 0.0011, disc + 0.0002, rotor - 0.0011, 2, -1],
  ];
  for (const [r0, x0, r1, x1, kind, s] of rows) {
    const seg = kind === 2 ? 48 : 24;
    const l = Math.hypot(r1 - r0, x1 - x0);
    const nx = (s * (r1 - r0)) / l, nr = (-s * (x1 - x0)) / l;
    const at = pos.length / 3;
    for (const [r, x] of [[r0, x0], [r1, x1]]) {
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * TAU;
        pos.push(x, Math.cos(a) * r, Math.sin(a) * r);
        nor.push(nx, Math.cos(a) * nr, Math.sin(a) * nr);
        par.push(kind, s, i);
      }
    }
    for (let p = at; p < at + seg; p++) {
      const q = p + seg + 1;
      if (s > 0) idx.push(p, q, p + 1, p + 1, q, q + 1);
      else idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  return idx;
}

const VEIL_VERT_HEAD = `
attribute vec3 aKind;
uniform highp mat4 uHubs[2]; // where the two wheels are
varying vec3 vKind; // what it is, which side, which wheel
varying vec3 vObj;
`;

const VEIL_VERT_NORMAL = `
mat4 veilHub = uHubs[int(aKind.z + 0.5)];
objectNormal = mat3(veilHub) * objectNormal;
`;
const VEIL_VERT_BODY = `
vKind = aKind;
vObj = position;
if (aKind.x > 2.5) {
  // the patch lies on the road, however far the bike leans over it
  vec2 up = normalize(vec2(modelMatrix[0].y, modelMatrix[1].y));
  transformed.xy = vec2(0.0, -${R.toFixed(3)}) + vec2(up.y, -up.x) * position.x + up * 0.003;
}
transformed = (veilHub * vec4(transformed, 1.0)).xyz;
`;

const VEIL_HEAD = `
varying vec3 vKind;
varying vec3 vObj;
uniform mat3 normalMatrix;
uniform highp mat4 uHubs[2];
uniform vec4 uSpokes[2]; // per flange, radius of the holes, crossing, radius of the rim
uniform vec2 uTurn; // angle of the wheels, and how far they turn while the shutter is open
uniform vec2 uTrack[2]; // radii of the track of the rotor
uniform float uOwn;
float veilK; // how much spokes hide one another, seen from here
${SMEAR}
// The eye keeps an image for a twentieth of a second: from 25 km/h on it sees
// an even veil, where one picture alone still holds a star of rays. A shutter
// open for exactly the way from one spoke to the next leaves none.
float veilArc(float period, float fine, float even) {
  return mix(max(uTurn.y, fine), period * ceil(max(fine / period, 1.0)), even);
}
`;

const VEIL_BODY = `
int wheel = int(vKind.z + 0.5);
vec4 spokes = uSpokes[wheel];
vec2 track = uTrack[wheel];
float r = length(vObj.yz), th = atan(vObj.z, vObj.y);
float fine = 1.3 * length(fwidth(vObj.yz)) / max(r, 0.01); // (no line is finer than the pixels)
float even = smoothstep(0.1, 0.35, uTurn.y);
float cover = 0.0;
veilK = 0.0;
diffuseColor.rgb = vec3(0.03, 0.031, 0.034);
if (vKind.x < 0.5) {
  // the spokes are straight lines from the holes of the hub to the rim
  float R1 = spokes.w, r0 = spokes.y, cr = spokes.z;
  float d0 = r0 * R1 * sin(cr) / sqrt(r0 * r0 + R1 * R1 - 2.0 * r0 * R1 * cos(cr));
  float turn = acos(min(d0 / R1, 1.0)) - acos(min(d0 / max(r, d0 + 1e-4), 1.0));
  float period = 12.5663706 / spokes.x, w = 0.0024 / r, arc = veilArc(period, fine, even);
  float lead = turn - (vKind.y > 0.0 ? period * 0.25 : 0.0), trail = -turn - (vKind.y > 0.0 ? period * 0.75 : period * 0.5);
  vec2 c = vec2(bikeSmear(th - uTurn.x + lead, period, w, arc), bikeSmear(th - uTurn.x + trail, period, w, arc));
  // (the eye keeps more of a blade that flashes past than a camera does)
  c = 1.0 - pow(1.0 - min(c, 0.98), vec2(1.0 + 1.1 * smoothstep(0.02, 0.15, arc)));
  cover = 1.0 - (1.0 - c.x) * (1.0 - c.y);
  veilK = 1.0;
} else if (vKind.x < 1.5) {
  // the six swept arms of the rotor
  float bend = 0.34 * pow(clamp((r - 0.0205) / (track.x - 0.0187), 0.0, 1.2), 1.15);
  cover = bikeSmear(th - uTurn.x - bend, 1.0471976, 2.0 * mix(0.0062, 0.0036, smoothstep(0.022, 0.036, r)) / r, veilArc(1.0471976, fine, even));
} else if (vKind.x < 2.5) {
  // its slots leave a ring of light grey
  float t = clamp((r - track.x) / (track.y - track.x), 0.0, 1.0);
  cover = 0.62 - 0.20 * smoothstep(0.18, 0.32, t) * smoothstep(0.82, 0.68, t);
  diffuseColor.rgb = vec3(0.40, 0.40, 0.41);
} else {
  // where the tyre meets the road neither the sun nor the sky get in
  vec2 q = vObj.xz * vObj.xz;
  cover = 1.0 - (1.0 - 0.8 * exp(-q.x * 2400.0 - q.y * 420.0)) * (1.0 - 0.42 * exp(-q.x * 380.0 - q.y * 62.0));
  diffuseColor.rgb = vec3(0.0);
}
diffuseColor.a = cover;
`;

const VEIL_NORMAL = `
{
  vec3 V = normalize(vViewPosition), H = V;
#if NUM_DIR_LIGHTS > 0
  H = normalize(directionalLights[0].direction + V);
#endif
  if (veilK > 0.5) {
    // seen at an angle, more spokes hide the same background, but blades of
    // 2.4 by 0.9 mm also turn their thin edge to the eye
    float c = clamp(abs(dot(normal, V)), 0.1, 1.0);
    diffuseColor.a = 1.0 - pow(1.0 - min(diffuseColor.a, 0.98), sqrt(1.0 + 0.14 * (1.0 / (c * c) - 1.0)));
    // blades shine where they lie across the light: one soft bow tie
    vec3 T = normalize(normalMatrix * mat3(uHubs[wheel]) * vec3(0.0, vObj.y, vObj.z));
    float s = dot(T, H);
    diffuseColor.rgb += 0.055 * exp(-9.0 * s * s);
  } else if (vKind.x > 1.5 && vKind.x < 2.5) {
    // the fans of a turned disc stay where they are while it spins
    vec3 T = normalize(normalMatrix * mat3(uHubs[wheel]) * vec3(0.0, -vObj.z, vObj.y));
    float s = dot(T, H);
    diffuseColor.rgb *= 0.75 + 0.9 * exp(-18.0 * s * s);
  }
}
`;

// (drawn apart, the rider is laid over the landscape as the screen shows it,
// where half the light is not half as bright: dark veils cover less there)
const VEIL_ALPHA = `
if (uOwn > 0.5 && (vKind.x < 1.5 || vKind.x > 2.5)) gl_FragColor.a = 1.0 - pow(1.0 - gl_FragColor.a, 0.4545);
`;

function blurMaterial(uniforms, land = null) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, land && land.uniforms);
    sh.vertexShader = VEIL_VERT_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>' + VEIL_VERT_NORMAL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>' + VEIL_VERT_BODY);
    if (land) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + land.vertex).replace('#include <project_vertex>', '#include <project_vertex>' + landAt(land));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + land.fragment)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(OWN_LAMP, OWN_LAMP + `\n    directLight.color *= ${land.value};`))
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= uRiderSky;\n#include <aomap_fragment>');
    }
    sh.fragmentShader = VEIL_HEAD + sh.fragmentShader
      .replace('#include <map_fragment>', VEIL_BODY)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + VEIL_NORMAL)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n' + VEIL_ALPHA);
  };
  m.customProgramCacheKey = () => 'bike3d-blur' + (land ? '-land' + land.key : '');
  return m;
}

// ------------------------------------------------------- computer on the bar
const SCREEN = [160, 240];
const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };

function figures(g, text, x, y, w, h, t) {
  const at = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] };
  g.lineWidth = t;
  g.beginPath();
  for (const c of text) {
    if (c === '.' || c === ':') {
      for (const k of c === '.' ? [1] : [0.3, 0.7]) g.rect(x - w * 0.12 - t * 0.1, y + h * k - t * 0.1, t * 0.2, t * 0.2);
      x += w * 0.36;
      continue;
    }
    for (const s of SEGMENTS[c] || '') {
      const [x0, y0, x1, y1] = at[s], flat = y0 === y1 ? t * 0.5 : 0, tall = flat ? 0 : t * 0.5;
      g.moveTo(x + x0 * w + flat, y + y0 * h + tall);
      g.lineTo(x + x1 * w - flat, y + y1 * h - tall);
    }
    x += w + t * 1.7;
  }
  g.stroke();
}

// Speed, power, heart rate, cadence and distance of the ride, drawn anew when
// one of them has changed, at most twice a second.
class Screen {
  constructor() {
    this.canvas = document.createElement('canvas');
    [this.canvas.width, this.canvas.height] = SCREEN;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.anisotropy = 8;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.age = 1;
    this.shown = '';
    this.distance = 0;
  }

  update(dt, speed, { cadence = 0, power, heart, distance } = {}) {
    this.distance = distance ?? this.distance + speed * dt;
    this.age += dt;
    if (this.shown && this.age < 0.5) return;
    this.age = 0;
    const n = (x) => (x > 0 ? String(Math.round(x)) : '--');
    const show = [(speed * 3.6).toFixed(1), n(power), n(heart), n(cadence), (this.distance / 1000).toFixed(1)];
    if (show.join() === this.shown) return;
    this.shown = show.join();
    this.draw(show);
  }

  draw([speed, power, heart, cadence, km]) {
    const { g } = this, [W, H] = SCREEN;
    g.fillStyle = '#bcc5b6';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#17191a';
    g.fillRect(0, 0, W, 16);
    g.strokeStyle = g.fillStyle;
    const centre = (text, w, t) => ([...text].reduce((s, c) => s + (c === '.' ? w * 0.36 : w + t * 1.7), 0) - t * 1.7) / 2;
    figures(g, speed, 80 - centre(speed, 28, 9), 32, 28, 48, 9);
    g.fillStyle = '#7d847a';
    g.fillRect(6, 96, W - 12, 1);
    g.fillRect(6, 142, W - 12, 1);
    g.fillRect(6, 188, W - 12, 1);
    g.fillRect(80, 100, 1, 84);
    [[power, 0, 0, '#c23c22'], [heart, 1, 0, '#b21e3c'], [cadence, 0, 1, '#2260a8'], [km, 1, 1, '#26804a']].forEach(([text, i, j, flag]) => {
      g.fillStyle = flag;
      g.fillRect(6 + i * 80, 102 + j * 46, 4, 34);
      figures(g, text, 48 + i * 80 - centre(text, 11, 3.6), 109 + j * 46, 11, 20, 3.6);
    });
    // the road ahead
    g.fillStyle = '#76946f';
    g.beginPath();
    g.moveTo(6, 234);
    for (let i = 0; i <= 40; i++) g.lineTo(6 + (i * (W - 12)) / 40, 224 - 13 * Math.sin(i * 0.14 - 0.9) - 5 * Math.sin(i * 0.33));
    g.lineTo(W - 6, 234);
    g.fill();
    this.texture.needsUpdate = true;
  }
}

// -------------------------------------------------------------------- model
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class Bike3D extends THREE.Group {
  // shadeLayer: a mesh of its own casts the shadow, on this layer, for an app
  // that keeps what moves out of its wide shadow map (else there is no shadow)
  constructor({ color = '#1e2a3a', shadeLayer, land = null } = {}) {
    super();
    if (!kit) throw new Error('Bike3D: preloadBike() has not finished');
    const { at, data } = kit;
    this.name = 'bike';
    this.textures = [];
    this.level = 0; // of detail, and what is left out: see detail()
    this.less = 0;
    this.blurred = false;
    // (own copies: a WebGL renderer that goes away takes its part with it)
    const tex = {};
    for (const [k, t] of Object.entries(kit.textures)) {
      tex[k] = t.clone();
      tex[k].needsUpdate = true;
      this.textures.push(tex[k]);
    }
    this.screen = new Screen();
    this.textures.push(this.screen.texture);
    const table = (f) => Float32Array.from(NAMES.flatMap((n) => f(LOOK[n])));
    // where its parts are, in its own frame: one matrix each
    this.places = new Float32Array(16 * PARTS.length);
    this.hubs = new Float32Array(32); // and those of the wheels, which do not turn
    for (const m of [this.places, this.hubs]) for (let i = 0; i < m.length; i += 16) m[i] = m[i + 5] = m[i + 10] = m[i + 15] = 1;
    const u = (this.uniforms = {
      uMatA: { value: table((l) => [...l[0], l[1]]) },
      uMatB: { value: table((l) => [l[2], l[3], l[4], l[5]]) },
      uMatC: { value: table((l) => [l[6], l[7], l[8], l[9]]) },
      uAtlas: { value: tex.atlas },
      uDetail: { value: tex.detail },
      uBump: { value: tex.bump },
      uScreen: { value: this.screen.texture },
      uPaint: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uInk: { value: new THREE.Color() },
      uAccent: { value: new THREE.Color() },
      uRide: { value: new THREE.Vector4(0, 1, 0, 1) },
      uSplit: { value: data.split.at.map((a) => new THREE.Vector3(...a)) },
      uSplitN: { value: new THREE.Vector3(...data.split.normal) },
      uParts: { value: this.places },
      uLinks: { value: new Float32Array(4 * data.chain.links) },
      uChainX: { value: data.chain.x },
      uArc: { value: 0 },
      uDown: { value: new THREE.Vector3(-1, 0, R) },
      uOwn: { value: 0 },
      uOwnMap: { value: null },
      uOwnM: { value: new THREE.Matrix4() },
    });
    this.solid = new THREE.Mesh(own(kit.geometry), bikeMaterial(u, land));
    this.solid.name = 'solid';
    this.solid.receiveShadow = true;
    this.add(this.solid);
    if (shadeLayer !== undefined) {
      const { attributes: a, index, userData, boundingSphere } = this.solid.geometry, g = new THREE.BufferGeometry(), m = shadeMaterial(u);
      g.setAttribute('position', a.position).setAttribute('aInfo', a.aInfo).setIndex(index);
      Object.assign(g, { userData, boundingSphere });
      this.caster = new THREE.Mesh(g, m);
      this.caster.customDepthMaterial = m;
      this.caster.castShadow = true;
      this.caster.layers.set(shadeLayer);
      this.add(this.caster);
    }

    // veils of the blurred wheels: they do not turn, their shader does
    const { geometry, spokes, track } = blurGeometry([data.spokes.rear, data.spokes.front]);
    const turning = (this.turning = { value: new THREE.Vector2(0, 0) });
    this.veils = new THREE.Mesh(geometry, blurMaterial({ uOwn: u.uOwn, uTurn: turning, uSpokes: { value: spokes }, uTrack: { value: track }, uHubs: { value: this.hubs } }, land));
    this.veils.name = 'veils';
    this.veils.receiveShadow = true;
    this.veils.renderOrder = 2;
    this.add(this.veils);
    // (the wheel that is further from the eye comes first)
    this.veils.onBeforeRender = (r, scene, { matrixWorld: { elements: c } }) => {
      const e = this.matrixWorld.elements, { patch, all } = geometry.userData;
      geometry.setDrawRange(e[8] * c[8] + e[9] * c[9] + e[10] * c[10] < 0 ? all : 0, this.blurred ? all : patch);
    };

    // the direction of travel, for the scenery in the reflections
    this.solid.onBeforeRender = () => {
      const e = this.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1;
      u.uRide.value.x = e[8] / l;
      u.uRide.value.y = e[10] / l;
    };
    this.at = at;
    this.chain = data.chain;
    this.steerAxis = new THREE.Vector3(...data.steerAxis);
    this.steer = null;
    this.crankAngle = 0;
    this.wheelAngle = 0;
    this.shutter = 1 / 60;
    this._chainAt = null;
    this.setColor(color);
    this.detail(0);
    this.update(0, {});
  }

  // How much is drawn of the shape: 0 all of it, 1 to 3 fewer and fewer
  // triangles, for a bike that is small on the screen (its shadow, which has
  // few points, is never cast by more than the second). less: 1 without the
  // chain, the cassette and the jockey wheels, 2 without the pedals either.
  detail(level, less = this.less) {
    this.level = level;
    this.less = less;
    if (!less && this._chainAt !== this.crankAngle) this._links(this.crankAngle);
    const { levels } = this.solid.geometry.userData;
    const show = (g, l, last) => {
      const { start, ends } = levels[Math.min(levels.length - 1, l)], from = this.blurred ? ends[FADES] : start;
      g.setDrawRange(from, ends[last] - from);
    };
    show(this.solid.geometry, level, less ? (less > 1 ? MAIN : PEDALS) : CHAIN);
    if (this.caster) show(this.caster.geometry, Math.max(2, level), SMALL);
  }

  // The colour of the paint; the inks follow (white on dark paints).
  setColor(c) {
    const { uPaint, uShade, uInk, uAccent } = this.uniforms;
    const p = uPaint.value.set(c), s = uShade.value.copy(p);
    const lum = 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b;
    uInk.value.setRGB(...(lum > 0.32 ? [0.012, 0.012, 0.014] : [0.8, 0.8, 0.8]));
    // the accent of rims and bottles: the same hue, never too dark; a plain
    // grey for white and black bikes (white letters lie on it)
    // (darker than the swatch: neither has the varnish that calms the paint)
    const hsl = p.getHSL({}), k = smooth(0.12, 0.45, hsl.s);
    uAccent.value.setHSL(hsl.h, hsl.s, Math.min(lerp(0.2, 0.6, k), Math.max(lerp(0.2, 0.4, k), hsl.l))).multiplyScalar(lerp(1, 0.62, k));
    // A metallic paint is lighter than its shade where it faces the light. A
    // dark one shows its hue there: a navy that stayed as dark as its swatch
    // would be a grey bike under the reflections of the sky.
    const max = Math.max(p.r, p.g, p.b, 1e-4), min = Math.min(p.r, p.g, p.b), sat = 1 - min / max;
    const up = Math.max(max, 0.02 + 0.155 * sat), dark = smooth(0.16, 0.03, max);
    const deep = (x) => up * Math.pow(Math.max(x, 1e-5) / max, 1 + 0.22 * dark);
    // (and white is not as white as paper: the varnish needs room above it)
    const top = 0.8 / Math.max(0.8, up);
    p.setRGB(deep(p.r) * top, deep(p.g) * top, deep(p.b) * top);
    s.setRGB(...[p.r, p.g, p.b].map((x) => x * lerp(0.62, 0.86, lum) * Math.pow(x / (up * top) + 1e-6, 0.12)));
  }

  setEnvironment(tex, intensity = 0.9) {
    const m = this.solid.material;
    m.envMap = tex;
    m.envMapIntensity = intensity;
    m.needsUpdate = true;
  }

  // Drawn apart from the landscape, with a shadow map of the rider's own
  // ({ map, matrix }: world to map), or with the landscape (null).
  apart(o) {
    const { uOwn, uOwnMap, uOwnM } = this.uniforms;
    uOwn.value = o ? 1 : 0;
    uOwnMap.value = o ? o.map : null;
    if (o) uOwnM.value = o.matrix;
  }

  // speed (m/s) blurs the wheels; the angles may be left out (they are then
  // worked out from speed and cadence). steer: angle of the bar, positive
  // to the left. toe: pitch of the [right, left] pedal, else a usual one.
  // power, heart, distance (m): for the computer, if they are known.
  update(dt, { speed = 0, cadence = 0, crankAngle, wheelAngle, steer = 0, toe, power, heart, distance } = {}) {
    this.crankAngle = crankAngle ?? this.crankAngle + (cadence / 60) * TAU * dt;
    this.wheelAngle = wheelAngle ?? this.wheelAngle + (speed / R) * dt;
    const phi = this.crankAngle, { at, chain: c } = this, bb = at.crank, long = at.pedal_right.y - bb.y;
    this._turn(CRANK, phi, bb.x, bb.y, bb.z);
    for (const i of [0, 1]) {
      const a = phi + i * Math.PI;
      this._turn(PEDAL + i, toe ? toe[i] : 0.1745 - 0.1745 * Math.cos(a - 0.5236), (i ? at.pedal_left : at.pedal_right).x, bb.y + Math.cos(a) * long, bb.z + Math.sin(a) * long);
    }
    const turn = this.wheelAngle % TAU;
    this._turn(WHEEL, turn, ...at.wheel_rear);
    this._turn(WHEEL + 1, turn, ...at.wheel_front);
    this.uniforms.uDown.value.set(-Math.cos(turn), Math.sin(turn), R);
    this._bar(steer);
    this.uniforms.uRide.value.z = (this.wheelAngle * R) % 4096;
    this._blur(Math.abs(speed), turn, dt);
    this.screen.update(dt, Math.abs(speed), { cadence, power, heart, distance });
    // the chain drives everything it touches, and stops when coasting
    this._turn(CASSETTE, ((phi * c.ring) / c.cog) % TAU, ...at.cassette);
    this._turn(JOCKEY, -((phi * c.ring) / c.jockey) % TAU, ...at.jockey_up);
    this._turn(JOCKEY + 1, ((phi * c.ring) / c.jockey) % TAU, ...at.jockey_low);
    if (phi !== this._chainAt && !this.less) this._links(phi);
  }

  // The part i, turned by a around its axle, which is there.
  _turn(i, a, x, y, z) {
    const m = this.places, o = i * 16, c = Math.cos(a), s = Math.sin(a);
    m[o] = 1;
    m[o + 1] = m[o + 2] = m[o + 4] = m[o + 8] = 0;
    m[o + 5] = m[o + 10] = c;
    m[o + 6] = s;
    m[o + 9] = -s;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
  }

  // The bar, and all that it turns.
  _bar(steer) {
    const { at } = this;
    if (steer !== this.steer) {
      this.steer = steer;
      const m = (this.turned = new THREE.Matrix4().makeRotationAxis(this.steerAxis, steer)), o = at.steer;
      m.setPosition(o.clone().sub(o.clone().applyMatrix4(m)));
      m.clone().multiply(new THREE.Matrix4().setPosition(o)).toArray(this.places, STEER * 16);
      m.clone().multiply(new THREE.Matrix4().setPosition(at.wheel_front)).toArray(this.hubs, 16);
      new THREE.Matrix4().setPosition(at.wheel_rear).toArray(this.hubs, 0);
    }
    if (steer) new THREE.Matrix4().fromArray(this.places, (WHEEL + 1) * 16).premultiply(this.turned).toArray(this.places, (WHEEL + 1) * 16);
  }

  // One exposure for everything that turns with the wheels, as long as a
  // picture stays on the screen.
  _blur(speed, turn, dt) {
    if (dt > 0) this.shutter += (clamp(dt, 1 / 60, 1 / 24) - this.shutter) * 0.1;
    const arc = (speed / R) * this.shutter;
    this.uniforms.uArc.value = arc;
    this.turning.value.set(turn, arc);
    // (at 5 km/h a spoke moves by less than its own shadow between two
    // pictures: nobody sees the lines take over from the blades)
    const blurred = this.blurred;
    this.blurred = speed > (blurred ? 1.15 : 1.4);
    if (blurred !== this.blurred) this.detail(this.level);
  }

  // Walk the links along the path of the chain (see drivetrain.py).
  _links(phi) {
    this._chainAt = phi;
    const { links, pitch, path, ring } = this.chain;
    // pins, from the first one after the start of the path. (counted in whole
    // links and what is left of one: a level crank is a whole number of teeth,
    // where any other way of rounding can throw the chain off its path)
    const pins = this._pins || (this._pins = new Float32Array(links * 2 + 2));
    const t = ((((phi / TAU) * ring) % links) + links) % links;
    const n = Math.floor(t), first = (links - n) % links, s = (t - n) * pitch;
    let seg = 0, start = 0;
    for (let k = 0; k < links; k++) {
      let d = s + k * pitch;
      while (seg < path.length - 1 && d > start + path[seg][path[seg].length - 1]) start += path[seg++][path[seg - 1].length - 1];
      d -= start;
      const g = path[seg];
      if (g.length === 6) {
        const a = g[3] + (g[4] * d) / g[2];
        pins[k * 2] = g[0] + g[2] * Math.cos(a);
        pins[k * 2 + 1] = g[1] + g[2] * Math.sin(a);
      } else {
        const t = d / g[4];
        pins[k * 2] = g[0] + (g[2] - g[0]) * t;
        pins[k * 2 + 1] = g[1] + (g[3] - g[1]) * t;
      }
    }
    pins[links * 2] = pins[0]; // (the last link closes the loop)
    pins[links * 2 + 1] = pins[1];
    const at = this.uniforms.uLinks.value;
    for (let k = 0; k < links; k++) {
      const o = ((first + k) % links) * 4, z = pins[k * 2], y = pins[k * 2 + 1];
      const dz = pins[k * 2 + 2] - z, dy = pins[k * 2 + 3] - y, l = Math.hypot(dz, dy) || 1;
      at[o] = y;
      at[o + 1] = z;
      at[o + 2] = dz / l;
      at[o + 3] = dy / l;
    }
  }

  dispose() {
    for (const o of this.children) {
      o.geometry.dispose();
      o.material.dispose();
    }
    for (const t of this.textures) t.dispose();
  }
}
