// Real trees: detailed meshes close to the camera, lighter ones up to about
// 80 m, and pictures of those same trees beyond. The assets are made by
// tools/blender/trees (see assets/models/trees/CREDITS.txt).
//
//   await preloadTrees();                       once, before the world is built
//   const set = makeTreeSet({ antialias });     geometries and materials
//   const near = new NearTrees(set);            scene.add(near.group)
//   near.addTile(key, trees);                   for each tile with trees (packTrees)
//   near.update(camera);                        once per frame
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { withWind, withCloudShadow } from './weather.js';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';
import { TREE, kindOf, tintOf, outlines, POOL_GLSL } from './treepool.js';
import { pack } from './packed.js';

const DIR = 'assets/models/trees/';
// The plants, by the number of their kind. `group`:
// conifer, broadleaf or shrub.
const KINDS = [
  { name: 'spruce', group: 'conifer' },
  { name: 'pine', group: 'conifer' },
  { name: 'oak', group: 'broadleaf' },
  { name: 'birch', group: 'broadleaf' },
  { name: 'hornbeam', group: 'shrub' },
  { name: 'box', group: 'shrub' },
];

// Loaded once and kept: every ride uses the same assets.
let LIB = null;
let loading = null;

function texture(file, { srgb = false, format = THREE.RGBAFormat, repeat = false, anisotropy = 4 } = {}) {
  return new THREE.TextureLoader().loadAsync(DIR + file).then((t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.format = format;
    t.anisotropy = anisotropy;
    if (repeat) t.wrapT = THREE.RepeatWrapping;
    t.name = 'trees/' + file;
    return pack(t, format === THREE.RGFormat ? 'pair' : file.endsWith('.webp') ? 'both' : srgb ? 'colour' : 'normal');
  });
}

// Resolves to true when the trees are ready, to false if a file is missing
// (the caller then keeps its painted trees).
export function preloadTrees() {
  loading ??= (async () => {
    // (3 MB: a file of its own, see build-renderer.mjs)
    const glb = (await import('../../../../assets/models/trees/trees.glb')).default, buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    const [gltf, cards, cardsN, bark, barkN, far, farN, farSun] = await Promise.all([
      new GLTFLoader().parseAsync(buf, ''),
      texture('cards_col.webp', { srgb: true, anisotropy: 4 }),
      texture('cards_nrm.jpg', { anisotropy: 2 }),
      texture('bark_col.jpg', { srgb: true, repeat: true, anisotropy: 8 }),
      texture('bark_nrm.jpg', { format: THREE.RGFormat, repeat: true, anisotropy: 4 }),
      texture('far_col.webp', { srgb: true, anisotropy: 2 }),
      texture('far_nrm.jpg', { format: THREE.RGFormat, anisotropy: 1 }),
      texture('far_sun.webp', { anisotropy: 1 }),
    ]);
    const geos = {};
    const info = {};
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      geos[o.name] = o.geometry;
      info[o.name] = o.userData;
    });
    KINDS.forEach((k, i) => {
      if (k.group === 'shrub') return;
      for (const [lod, n] of [[0, 28], [1, 14]]) geos[k.name + '_' + lod] = withRoots(geos[k.name + '_' + lod], n, i);
    });
    LIB = { geos, info, cards, cardsN, bark, barkN, far, farN, farSun };
    return true;
  })().catch((e) => {
    console.warn('Trees not loaded:', e && e.message);
    loading = null;
    return false;
  });
  return loading;
}

// A trunk is no pole stuck in the lawn: it widens toward the ground and its
// roots run out into it. Adds that foot (`n` points round) to the mesh of a
// tree, in the bark and with the grain of its trunk.
function withRoots(geo, n, seed) {
  const P = geo.attributes.position, T = geo.attributes._tree, U = geo.attributes.uv, I = geo.index;
  if (!P || !T || !U || !I) return geo;
  // the foot of the trunk, and the ring above it
  const foot = [];
  for (let i = 0; i < P.count; i++) if (T.getZ(i) < 0.5 && P.getY(i) < -0.6 && Math.hypot(P.getX(i), P.getZ(i)) < 0.9) foot.push(i);
  if (foot.length < 3) return geo;
  const mean = (f) => foot.reduce((a, i) => a + f(i), 0) / foot.length, set = new Set(foot);
  const cx = mean((i) => P.getX(i)), cz = mean((i) => P.getZ(i)), y0 = mean((i) => P.getY(i)), r0 = mean((i) => Math.hypot(P.getX(i) - cx, P.getZ(i) - cz));
  const ku = [], kv = [], top = [];
  for (let t = 0; t < I.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      let a = I.getX(t + e), b = I.getX(t + ((e + 1) % 3));
      if (set.has(a) && set.has(b)) {
        let d = Math.atan2(P.getZ(b) - cz, P.getX(b) - cx) - Math.atan2(P.getZ(a) - cz, P.getX(a) - cx);
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        if (Math.abs(d) > 0.05) ku.push((U.getX(b) - U.getX(a)) / d);
      } else if (set.has(a) !== set.has(b)) {
        if (set.has(b)) [a, b] = [b, a];
        if (T.getZ(b) > 0.5) continue;
        kv.push((U.getY(b) - U.getY(a)) / (P.getY(b) - P.getY(a)));
        top.push([P.getY(b), Math.hypot(P.getX(b) - cx, P.getZ(b) - cz)]);
      }
    }
  }
  if (!ku.length || !kv.length) return geo;
  const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1], du = mid(ku), dv = mid(kv);
  const y1 = mid(top.map((q) => q[0])), r1 = mid(top.map((q) => q[1])), i0 = foot[0], a0 = Math.atan2(P.getZ(i0) - cz, P.getX(i0) - cx);
  // (the tree stands 0.18 m deep: see terrain.js)
  const ys = [-0.35, 0.06, 0.16, 0.24, 0.34, 0.48, 0.66, 0.95], R = [];
  const roots = 5 + (seed % 3), ph = seed * 1.7;
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j], r = r0 + ((r1 - r0) * (y - y0)) / Math.max(0.1, y1 - y0), low = Math.exp(-Math.max(0, y - 0.1) / 0.17);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI, q = 0.5 + 0.5 * Math.cos(roots * a + ph + 0.9 * Math.sin(2 * a + ph) + 0.6 * Math.sin(3 * a));
      const k = r * (1.012 + 0.1 * low) + (0.1 + 0.34 * r) * low * (0.25 + 1.1 * q ** 1.6);
      R.push([cx + Math.cos(a) * k, y, cz + Math.sin(a) * k, a]);
    }
  }
  const N = P.count, W = n + 1, add = R.length, idx = Array.from(I.array);
  for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i < n; i++) {
    const a = N + j * W + i, b = a + W;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, at] of Object.entries(geo.attributes)) {
    const s = at.itemSize, d = new Float32Array((N + add) * s);
    for (let i = 0; i < N; i++) for (let c = 0; c < s; c++) d[i * s + c] = at.getComponent(i, c);
    R.forEach((q, i) => {
      const o = (N + i) * s;
      if (name === 'position') d.set([q[0], q[1], q[2]], o);
      else if (name === 'uv') d.set([U.getX(i0) + du * (q[3] - a0), U.getY(i0) + dv * (q[1] - P.getY(i0))], o);
      else if (name === 'normal') {
        const j = (i / W) | 0, k = i % W, p = (a, b) => R[a * W + b], v1 = p(Math.min(ys.length - 1, j + 1), k), v0 = p(Math.max(0, j - 1), k), h1 = p(j, (k + 1) % n), h0 = p(j, (k + n - 1) % n);
        const ax = v1[0] - v0[0], ay = v1[1] - v0[1], az = v1[2] - v0[2], bx = h1[0] - h0[0], by = h1[1] - h0[1], bz = h1[2] - h0[2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz) || 1;
        d.set([nx / l, ny / l, nz / l], o);
      } else for (let c = 0; c < s; c++) d[o + c] = name === '_morph' ? 0 : at.getComponent(i0, c);
    });
    g.setAttribute(name, new THREE.BufferAttribute(d, s));
  }
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  g.userData = geo.userData;
  g.name = geo.name;
  return g;
}

// ------------------------------------------------------------- shaders ---
// The area where trees are meshes, shared by all the materials (uNear): x,
// z, radius of the detailed meshes, radius of all the meshes. Before the
// first radius a detailed mesh turns into the light one (its cards shrink or
// grow), so that the change cannot be seen; before the second one, the
// picture of the tree appears over the light mesh, then the mesh goes.
const NEAR_GLSL = /* glsl */ `
uniform vec4 uNear;
uniform vec2 uNearFade;
varying float vKeep;
vec3 treePos;
float treeDistance() {
  return distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz, uNear.xy);
}
// No two trees alike: each one leans, bends, widens and stretches a little in
// its own way (its places move with their height only, so that the few points
// of a picture follow the mesh exactly). The random number comes from the
// scale of the instance, the same for the mesh and the picture of a tree.
void treeShape(inout vec3 p) {
  float r = fract(length(instanceMatrix[1].xyz) * 91.7);
  float s = fract(r * 7.13);
  float h = max(p.y, 0.0);
  p.xz *= 1.0 + 0.24 * (s - 0.5);
  p.x += h * ((r - 0.5) * 0.05 + 0.018 * sin(h * 0.25 + s * 6.283));
  p.y += h * 0.024 * sin(h * 0.31 + r * 6.283);
}
`;
const DITHER_GLSL = /* glsl */ `
varying float vKeep; // share of the tree that is shown
float tSoft;         // 1 where the pixels are larger than those of the texture
float treeDither(vec2 p) { return fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715)))); }
// While a tree changes from its mesh to its picture, or comes, it does so by
// patches of leaves, always the same ones: dots would shimmer in the crown.
float tPart;         // from 0 to 1: which patches go first (1)
float treeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float treePatch(vec2 uv) { // in a picture: patches of 14 pixels of it
  vec2 p = uv * vec2(182.9, 73.1), i = floor(p), f = p - i;
  f *= f * (3.0 - 2.0 * f);
  return smoothstep(0.1, 0.9, mix(mix(treeHash(i), treeHash(i + vec2(1.0, 0.0)), f.x), mix(treeHash(i + vec2(0.0, 1.0)), treeHash(i + 1.0), f.x), f.y));
}
// Far leaves are smaller than a pixel: which pixels show them is drawn by lot,
// always the same way for the same place of a branch. It goes with the tree.
float tGrain;
float treeGrain(vec2 at, vec2 dx, vec2 dy, float own) { // in pixels of the texture
  vec2 k = exp2(floor(0.5 * log2(max(vec2(dx.x * dx.x + dy.x * dy.x, dx.y * dx.y + dy.y * dy.y), 1.0)) + 0.5));
  return treeHash(floor(at / k) + own);
}
float treeShown() { return vKeep < 1.0 ? smoothstep(-0.08, 0.08, vKeep * 1.16 - 0.08 - tPart) : 1.0; }
`;
// Light on foliage: soft on the side of the sun, and through the leaves on
// the other side (much more when looking toward the sun).
const LIGHT_GLSL = /* glsl */ `
varying vec3 vViewPosition;
float tLeaf;    // 1 = foliage, 0 = wood
float tSky;     // light of the sky that is left here
float tOpen;    // 1 at the outside of the crown, 0 deep inside
vec4 tSun;      // pictures: share of the sun seen (/ 1.5), for the sun on the right, in front, on the left, behind
vec3 tRight, tBack;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  vec3 L = directLight.direction;
  float nl = dot(geometryNormal, L);
  float w = 0.30 * tLeaf;
  float seen = 1.0;
#ifdef TREE_PICTURE
  vec2 h = vec2(dot(L, tRight), dot(L, tBack));
  h /= max(length(h), 1e-3);
  vec2 a = max(h, 0.0), b = max(-h, 0.0);
  seen = 1.5 * dot(tSun, vec4(a.x * a.x, a.y * a.y, b.x * b.x, b.y * b.y));
#endif
  vec3 sun = directLight.color * seen;
  reflectedLight.directDiffuse += sun * saturate((nl + w) / (1.0 + w)) * BRDF_Lambert(material.diffuseColor);
  float toward = saturate(-dot(geometryViewDir, L));
  float thru = tLeaf * (0.12 + 0.45 * saturate(-nl) + 0.75 * toward * toward * toward);
  reflectedLight.directDiffuse += sun * thru * BRDF_Lambert(material.diffuseColor * vec3(1.35, 1.30, 0.45));
  // leaves are waxy: a weak, broad reflection of the sun
  float gloss = saturate(dot(geometryNormal, normalize(L + geometryViewDir)));
  gloss *= gloss; gloss *= gloss;
  reflectedLight.directDiffuse += sun * (0.010 * tLeaf * gloss * gloss * saturate(nl * 3.0));
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;
// Sunlight that goes from leaf to leaf reaches the shaded parts too, the
// outside of the crown much more than the inside: the shaded side of a tree
// keeps its relief.
const FILL_GLSL = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
  reflectedLight.directDiffuse += directionalLights[0].color * (tLeaf * (0.09 + 0.46 * tOpen)) * BRDF_Lambert(diffuseColor.rgb * vec3(1.15, 1.25, 0.65));
#endif
#include <lights_fragment_maps>
`;
const SKY_GLSL = '#include <aomap_fragment>\n  reflectedLight.indirectDiffuse *= tSky;\n';
// Close to the eye, a clean edge; further away, the share of the pixel that
// the leaves cover, spread on the samples of the pixel (or on the pixels, when
// the pictures complete one another): fine needles stay fine, and a crown
// keeps its density at any distance.
const EDGE_GLSL = /* glsl */ `
  { float a = diffuseColor.a, part = treeShown();
    float sharp = clamp((a - tCut) / max(fwidth(a), 1e-3) + 0.5, 0.0, 1.0), all = mix(sharp, min(1.0, a * 1.12), tSoft) * part;
    if (uFine.w > 0.5) { if (all <= mix(0.5, tGrain, tSoft)) discard; }
#ifdef ALPHA_TO_COVERAGE
    else if (all < 0.1) discard;
    diffuseColor.a = all; }
#else
    else if (a < tCut || part < 0.5) discard; }
#endif
`;

// The alpha of the shader only chooses the samples of a pixel (alpha to
// coverage). It must not reach the canvas: where it is under 1 the page would
// shine through, a light line round every leaf.
const KEEP_ALPHA = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

// Vertex shader of the meshes. `shadow`: the light meshes cast the shadows
// of all the near trees.
function meshVertex(src, lod, shadow) {
  return (
    'attribute vec4 _tree;\nvarying vec4 vTree;\nvarying float vFoot;\n' +
    (lod ? '' : 'attribute vec3 _morph;\n') +
    NEAR_GLSL +
    src
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vTree = _tree;
  vFoot = position.y;
  { float d = treeDistance();
    vKeep = 1.0 - smoothstep(uNear.w - 0.5 * uNearFade.y, uNear.w, d);
    treePos = position;
    ${lod ? '' : 'treePos += _morph * (4.0 * smoothstep(uNear.z - uNearFade.x, uNear.z, d));'}
    treeShape(treePos);
    // the ends of the branches give way to the gust and come back, along the
    // wind and a little down; the movement goes through the crown with the
    // wind (never each branch its own way)
    vec3 tw = (modelMatrix * (instanceMatrix * vec4(treePos, 1.0))).xyz;
    float g = windGust(tw.xz);
    float ph = dot(tw.xz, WIND_DIR) * 0.55 + tw.y * 0.12 + _tree.w * 1.6;
    float sw = sin(uWindTime * 1.9 - ph) * 0.65 + sin(uWindTime * 1.17 - ph * 0.7 + _tree.w * 3.0) * 0.35;
    float push = (0.25 + 0.75 * g) * (0.45 + 0.55 * sw);
    vec3 wd = transpose(mat3(instanceMatrix)) * vec3(WIND_DIR.x, 0.0, WIND_DIR.y);
    treePos += (wd / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz) - vec3(0.0, 0.35, 0.0)) * (push * _tree.y * 0.05); }`)
      .replace('#include <begin_vertex>', '#define position treePos\n#include <begin_vertex>\n#undef position')
      // The sun gets a little way into the foliage before it is stopped: the
      // shadow is read a bit closer to the sun (the third row of the shadow
      // matrix points away from it).
      .replace('#include <shadowmap_vertex>', `#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  worldPosition.xyz -= normalize(vec3(directionalShadowMatrix[0][0][2], directionalShadowMatrix[0][1][2], directionalShadowMatrix[0][2][2])) * (step(0.5, _tree.z) * min(0.40, 0.12 + 0.10 * position.y));
#endif
#include <shadowmap_vertex>`)
  );
}

// Colour, normal and coverage of the meshes: foliage cards, or bark that
// repeats round the trunk and along it.
const MESH_MAP = /* glsl */ `
  vec3 tTilt = vec3(0.5, 0.5, 1.0);
  float tCut = 0.5;
  vec2 tdx = dFdx(vMapUv), tdy = dFdy(vMapUv);
  vec3 tpx = -dFdx(vViewPosition), tpy = -dFdy(vViewPosition);
  tLeaf = step(0.5, vTree.z);
  tSoft = 0.0;
  tPart = tLeaf > 0.5 ? vTree.w : 0.5;
  if (tLeaf > 0.5) {
    vec4 c = textureGrad(map, vMapUv, tdx, tdy);
    // the size of the pixel in the picture, as the sampler sees it (it takes
    // up to 4 samples along the longer side)
    float tl = sqrt(max(dot(tdx, tdx), dot(tdy, tdy)));
    float ts = abs(tdx.x * tdy.y - tdx.y * tdy.x) / max(tl, 1e-9);
    tSoft = smoothstep(0.8, 2.2, max(ts, tl * 0.25) * 2048.0);
    tGrain = treeGrain(vMapUv * 2048.0, tdx * 2048.0, tdy * 2048.0, floor(vTree.w * 255.0));
    tTilt = textureGrad(uCardsN, vMapUv, tdx, tdy).xyz;
    // a card seen edge-on goes instead of drawing leaves pressed into lines,
    // each one at its own angle (sooner where other cards show the same branch
    // from another side)
    float edge = abs(dot(normalize(cross(tpx, tpy)), normalize(vViewPosition)));
    c.a *= smoothstep(0.0, 0.06, edge - mix(0.15, 0.33, fract(vTree.w * 7.3)) - (1.0 - vTree.z));
    // a slightly different colour for each spray, lighter and warmer outside
    float r = vTree.w - 0.5;
    c.rgb *= (1.0 + r * vec3(0.30, 0.20, 0.10)) * mix(vec3(0.74, 0.79, 0.86), vec3(1.10, 1.07, 0.99), vTree.x);
    diffuseColor *= c;
  } else {
    float col = floor(vTree.z * 255.0 + 0.5);
    vec2 b = vMapUv * 8.0;
    vec2 k = vec2(2.0, 8.0);
    float inset = clamp(0.5 * exp2(0.5 * log2(max(dot(tdx * k * 1024.0, tdx * k * 1024.0), dot(tdy * k * 1024.0, tdy * k * 1024.0)) + 1.0)) / 256.0, 0.002, 0.25);
    vec2 uv = vec2((col + clamp(fract(b.x), inset, 1.0 - inset)) * 0.25, b.y);
    vec3 c = textureGrad(uBark, uv, tdx * k, tdy * k).rgb;
    tTilt.xy = textureGrad(uBarkN, uv, tdx * k, tdy * k).rg;
    // young wood: orange for the pine (greyer at its foot), plain brown for
    // the others
    c = col == 1.0 ? c * mix(vec3(1.80, 1.34, 0.92), vec3(0.93, 1.03, 1.05), vTree.w) : mix(vec3(0.095, 0.068, 0.052), c, vTree.w);
    // damp near the ground: soil and moss climb on the foot of the trunk
    float low = 1.0 - smoothstep(0.16, 0.75, vFoot + (c.g - 0.15) * 0.8);
    c = mix(c, vec3(0.05, 0.052, 0.024) + c * vec3(0.32, 0.34, 0.22), low * 0.85);
    c *= 0.55 + 0.45 * smoothstep(0.12, 0.34, vFoot);
    diffuseColor.rgb *= c;
    diffuseColor.a = 1.0;
  }
`;
const MESH_NORMAL = /* glsl */ `
  // bent normal of the crown, tilted by the leaves (or by the bark): the
  // axes of the picture on the surface come from the derivatives
  vec3 normal = normalize(vNormal);
  { float det = tdx.x * tdy.y - tdx.y * tdy.x;
    float s = det < 0.0 ? -1.0 : 1.0;
    vec3 T = normalize((tpx * tdy.y - tpy * tdx.y) * s + 1e-7);
    vec3 B = normalize((tpy * tdx.x - tpx * tdy.x) * s + 1e-7);
    normal = normalize(normal * mix(1.0, 0.62, tLeaf) + (T * (tTilt.x * 2.0 - 1.0) + B * (tTilt.y * 2.0 - 1.0)) * mix(1.0, 0.75, tLeaf)); }
  tLeaf *= tTilt.z;
  tOpen = vTree.x;
  tSky = mix(mix(0.46, 0.64, tLeaf), 1.0, tOpen);
  vec3 nonPerturbedNormal = normal;
`;

function meshMaterial(lib, lod, near, antialias) {
  const m = new THREE.MeshLambertMaterial({ map: lib.cards, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.name = 'tree mesh ' + lod;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, { uCardsN: { value: lib.cardsN }, uBark: { value: lib.bark }, uBarkN: { value: lib.barkN } });
    sh.vertexShader = meshVertex(sh.vertexShader, lod, false);
    sh.fragmentShader =
      'varying vec4 vTree;\nvarying float vFoot;\nuniform sampler2D uCardsN, uBark, uBarkN;\n' +
      DITHER_GLSL +
      sh.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', LIGHT_GLSL)
        .replace('#include <map_fragment>', MESH_MAP)
        .replace('#include <color_fragment>', '#ifdef USE_COLOR\n  diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, tLeaf);\n#endif')
        .replace('#include <alphatest_fragment>', EDGE_GLSL)
        .replace('#include <normal_fragment_begin>', MESH_NORMAL)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_maps>', FILL_GLSL)
        .replace('#include <aomap_fragment>', SKY_GLSL);
  };
  m.customProgramCacheKey = () => 'tree-mesh2-' + lod;
  return withCloudShadow(withWind(m, 20, 0.34, 1.4, 'tm' + lod), 'tm' + lod);
}

// The shadows of the near trees: the light meshes, for all of them.
function meshDepth(lib, near) {
  const m = new THREE.MeshDepthMaterial({ map: lib.cards, alphaTest: 0.4, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near);
    sh.vertexShader = 'varying vec3 vTreeView;\n' + meshVertex(sh.vertexShader, 1, true).replace('#include <project_vertex>', '#include <project_vertex>\n  vTreeView = mvPosition.xyz;');
    sh.fragmentShader =
      'varying vec4 vTree;\nvarying vec3 vTreeView;\n' +
      DITHER_GLSL +
      sh.fragmentShader.replace('#include <map_fragment>', `  float tAlpha = texture2D(map, vMapUv).a;
  vec3 tFace = cross(dFdx(vTreeView), dFdy(vTreeView));
  tPart = vTree.z > 0.5 ? vTree.w : 0.5;
  if (treeShown() < 0.5) discard;
  if (vTree.z > 0.5) {
    diffuseColor.a *= tAlpha;
    // the cards that the sun sees edge-on give no shadow: they would only
    // draw a pattern on the cards that lie in the same plane
    if (abs(normalize(tFace).z) < 0.2) discard;
  }`);
  };
  m.customProgramCacheKey = () => 'tree-mesh2-depth';
  return withWind(m, 20, 0.34, 1.4, 'td');
}

// The pictures: one upright quad that turns to the camera (to the sun, in
// the shadow pass) about its trunk, leaning back a little when it is seen
// from above. In the area of the meshes it shrinks to nothing.
// A crown is deep as well as wide: seen from below or from above, on a slope,
// it looks taller than from its own height. `warp` (follow() in impostor.py)
// moves the points of the quad so that it keeps the outline of the mesh.
function pictureVertex(src, shadow, outline) {
  return (
    POOL_GLSL(outline.count, KINDS.length) +
    'varying vec3 vFarR, vFarU, vFarB;\n' +
    NEAR_GLSL +
    src
      .replace('#include <uv_vertex>', `treeInstance();
  #include <uv_vertex>
  vMapUv = uOutline[treePoint].zw;
  { vKeep = smoothstep(uNear.w - uNearFade.y, uNear.w - 0.5 * uNearFade.y, treeDistance());
    vec3 ip = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
    vec3 to = ${shadow ? 'vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])' : 'cameraPosition - ip - vec3(0.0, 4.0, 0.0)'};
    float flat2 = max(length(to.xz), 1e-3);
    vec3 back = vec3(to.x / flat2, 0.0, to.z / flat2);
    vec3 right = vec3(back.z, 0.0, -back.x);
    // half the trees show their picture mirrored
    float mirror = instanceMatrix[0].x < 0.0 ? -1.0 : 1.0;
    vec3 p = vec3(uOutline[treePoint].xy, 0.0);
    vec2 warp = uWarp[treePoint];
    treeShape(p);
    p.x *= mirror;
    // the axes of the picture, in the frame of the instance
    mat3 im = mat3(instanceMatrix);
    float sx = length(im[0]), sy = length(im[1]);
    // tangent of the angle under which this point is seen, + = from above
    float t = clamp(${shadow ? 'to.y' : '(cameraPosition.y - ip.y - p.y * sy)'} / flat2, -1.5, 1.5) * sx / sy;
    p.y += warp.x * (sqrt(1.0 + 1.5 * t * t) - 1.0) + warp.y * t;
    float angle = atan(to.y, flat2);
    float tilt = ${shadow ? '0.0' : '0.55 * clamp(angle - 0.12, 0.0, 1.2)'};
    p.y *= cos(angle) / cos(angle - tilt); // it leans, but does not look taller
    vec3 up = vec3(0.0, cos(tilt), 0.0) - back * sin(tilt);
    mat3 toLocal = transpose(mat3(im[0] / sx, im[1] / sy, im[2] / sx));
    vec3 off = toLocal * (right * (p.x * sx) + up * (p.y * sy));
    treePos = vec3(off.x / sx, off.y / sy, off.z / sx);
    vFarR = (viewMatrix * vec4(right * mirror, 0.0)).xyz;
    vFarU = (viewMatrix * vec4(up, 0.0)).xyz;
    vFarB = (viewMatrix * vec4(back, 0.0)).xyz; }`)
      .replace('#include <begin_vertex>', '#define position treePos\n#include <begin_vertex>\n#undef position')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  if (vKeep <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);')
  );
}

function pictureMaterial(lib, near, antialias, outline) {
  const m = new THREE.MeshLambertMaterial({ map: lib.far, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.name = 'tree picture';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, outline.uniforms, { uFarN: { value: lib.farN }, uFarSun: { value: lib.farSun } });
    sh.vertexShader = pictureVertex(sh.vertexShader, false, outline);
    sh.fragmentShader =
      '#define TREE_PICTURE\nvarying vec3 vFarR, vFarU, vFarB, vTreeTint;\nuniform sampler2D uFarN, uFarSun;\n' +
      DITHER_GLSL +
      sh.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', LIGHT_GLSL)
        // (the wind replaces map_fragment to make the leaves tremble)
        .replace('#include <map_fragment>', `  float tCut = 0.5;
  tPart = vKeep < 1.0 ? treePatch(vMapUv) : 0.0;
  #include <map_fragment>
  { vec2 a = dFdx(vMapUv) * vec2(2560.0, 1024.0), b = dFdy(vMapUv) * vec2(2560.0, 1024.0);
    tSoft = smoothstep(0.8, 2.2, sqrt(max(dot(a, a), dot(b, b))));
    tGrain = treeGrain(vMapUv * vec2(2560.0, 1024.0), a, b, 0.0); }
  tLeaf = smoothstep(0.0, 0.25, (diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) / max(diffuseColor.g, 1e-3) + 0.05);`)
        .replace('#include <color_fragment>', '  diffuseColor.rgb *= mix(vec3(1.0), vTreeTint, tLeaf);')
        .replace('#include <alphatest_fragment>', EDGE_GLSL)
        .replace('#include <normal_fragment_begin>', `  tRight = normalize(vFarR);
  tBack = normalize(vFarB);
  tSun = texture2D(uFarSun, vMapUv);
  tOpen = 0.85 * smoothstep(0.0, 0.85, dot(tSun, vec4(0.375)));
  tSky = 0.56 + 0.52 * tOpen;
  vec2 tn = texture2D(uFarN, vMapUv).rg * 2.0 - 1.0;
  vec3 normal = normalize(tRight * tn.x + normalize(vFarU) * tn.y + tBack * sqrt(max(0.03, 1.0 - dot(tn, tn))));
  vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_maps>', FILL_GLSL)
        .replace('#include <aomap_fragment>', SKY_GLSL);
  };
  m.customProgramCacheKey = () => 'tree-pictures2';
  return withCloudShadow(withWind(m, 20, 0.34, 1.4, 'tp', { flutter: 0.0006, flutterAspect: 3 }), 'tp');
}

function pictureDepth(lib, near, outline) {
  const m = new THREE.MeshDepthMaterial({ map: lib.far, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, outline.uniforms);
    sh.vertexShader = pictureVertex(sh.vertexShader, true, outline);
    sh.fragmentShader = DITHER_GLSL + sh.fragmentShader.replace('#include <map_fragment>', '  tPart = vKeep < 1.0 ? treePatch(vMapUv) : 0.0;\n  if (treeShown() < 0.5) discard;\n  #include <map_fragment>');
  };
  m.customProgramCacheKey = () => 'tree-pictures2-depth';
  return withWind(m, 20, 0.34, 1.4, 'tpd');
}

// ------------------------------------------------------------- the set ---
// Everything terrain.js needs in place of makeTrees(), or null when the
// assets are not loaded (keep the painted trees then).
//   kinds[k]   { name, group, width, height, ref: mean colour (sRGB) of its
//              foliage in the picture, for the tint from the photo }
//   geos[k]    geometry of the distant picture of kind k; outline: all of them
//   material   and depth (customDepthMaterial): for all the pictures (treepool.js)
//   fine[k], light[k], fineMaterial, lightMaterial, meshDepth: near meshes
//   near, nearShade: the area of the meshes, and that of their shadows
export function makeTreeSet({ antialias = true } = {}) {
  if (!LIB) return null;
  const zone = () => ({ uNear: { value: new THREE.Vector4(0, 0, -1, -1) }, uNearFade: { value: new THREE.Vector2(5, 9) } });
  // the shadows have their own, smaller area: further away the pictures cast
  // them, for the price of two dozen points
  const near = zone(), nearShade = zone();
  const kinds = KINDS.map((k) => ({ ...LIB.info[k.name + '_far'], ...k })), geos = kinds.map((k) => LIB.geos[k.name + '_far']), outline = outlines(geos);
  return {
    kinds,
    near,
    nearShade,
    geos,
    outline,
    material: pictureMaterial(LIB, near, antialias, outline),
    depth: pictureDepth(LIB, nearShade, outline),
    fine: kinds.map((k) => LIB.geos[k.name + '_0']),
    light: kinds.map((k) => LIB.geos[k.name + '_1']),
    fineMaterial: meshMaterial(LIB, 0, near, antialias),
    lightMaterial: meshMaterial(LIB, 1, near, antialias),
    meshDepth: meshDepth(LIB, nearShade),
    // the geometries and the textures stay (LIB), for the next ride
    dispose() {
      for (const m of [this.material, this.depth, this.fineMaterial, this.lightMaterial, this.meshDepth]) m.dispose();
    },
  };
}

// ---------------------------------------------------------- near trees ---
// Draws the closest trees as meshes, for a given number of triangles: the
// radii follow the number of trees in view (in a dense forest they shrink).
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const TINT = new THREE.Color();
const F = new THREE.Frustum();
const B = new THREE.Sphere();

export class NearTrees {
  // triangles: of all the meshes in view, at most; r0, r1: distances of the
  // detailed and of the light meshes when the budget allows them; shade: how
  // many trees cast the shadow of their mesh, up to `rs` metres; ahead: the
  // centre of the area is this far in front of the camera; layer: the layer
  // of the scene they are drawn in (the one of the pictures)
  constructor(set, { shadows = true, triangles = 320000, r0 = 25, r1 = 80, shade = 80, rs = 45, ahead = 7, layer = 0 } = {}) {
    Object.assign(this, { set, shadows, triangles, shade, r: [r0, r1, rs], ahead });
    this.group = new THREE.Group();
    this.group.name = 'near trees';
    this.tiles = new Map();
    this.radius = [r0, r1, rs];
    this.all = { triangles, shade, r: [r0, r1, rs] };
    this.frame = 1; // (a tree not seen yet has `last` 0)
    this.found = [];
    this.pool = []; // the entries of `found`, used again at each frame
    this.time = 0;
    // three draws per kind at most: the detailed meshes and the light ones,
    // and, for the shadow maps only, the light meshes of all the trees around
    this.tris = [set.fine, set.light].map((l) => l.map((g) => g.index.count / 3));
    const mesh = (k, i, lod, cap) => {
      const m = new THREE.InstancedMesh(lod ? set.light[i] : set.fine[i], lod ? set.lightMaterial : set.fineMaterial, cap);
      m.name = `${k.name} ${lod}`;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.layers.set(layer);
      m.count = 0;
      m.visible = false;
      m.userData.n = 0;
      this.group.add(m);
      return m;
    };
    // (twice the budget: the radii take a moment to follow a turn of the head)
    const cap = (lod) => (k, i) => mesh(k, i, lod, Math.ceil((2 * triangles) / this.tris[lod][i]) + 8);
    this.meshes = [set.kinds.map(cap(0)), set.kinds.map(cap(1))];
    for (const m of this.meshes.flat()) m.receiveShadow = shadows;
    this.shades = !shadows ? [] : set.kinds.map((k, i) => {
      const m = mesh(k, i, 1, shade * 2 + 8);
      m.name = k.name + ' shadow';
      m.castShadow = true;
      m.customDepthMaterial = set.meshDepth;
      m.layers.set(LAYER_SHADE);
      m.layers.enable(LAYER_SHADE_FAR);
      return m;
    });
  }

  // The trees of a tile (the very ones of its pictures: see treepool.js).
  addTile(key, { cx, cz, n, data, cells, r }) {
    const t = { cx, cz, data, cells, r, yaw: new Float32Array(n), last: new Uint32Array(n) };
    this.tiles.set(key, t);
  }

  removeTile(key) {
    this.tiles.delete(key);
  }

  // Only a share k of them (the graphics card is too slow).
  thin(k) {
    const { triangles, shade, r } = this.all;
    this.triangles = triangles * k;
    this.shade = Math.round(shade * k);
    this.r = r.map((d) => d * (0.3 + 0.7 * k));
  }

  // Once per frame, after the camera has moved and before the scene (or its
  // mirror in a lake) is drawn.
  update(camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    let dx = -e[8], dz = -e[10];
    const dl = Math.hypot(dx, dz);
    // in front of the camera; under it when it looks down
    dx *= this.ahead / Math.max(dl, 0.35);
    dz *= this.ahead / Math.max(dl, 0.35);
    const fx = e[12] + dx, fz = e[14] + dz;
    F.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { found, pool } = this;
    found.length = 0;
    const R = this.r[1] + 2;
    this.frame++;
    for (const t of this.tiles.values()) {
      const x = fx - t.cx, z = fz - t.cz, T = t.data;
      if (Math.abs(x) > R + 4 * t.r || Math.abs(z) > R + 4 * t.r) continue;
      for (const c of t.cells) {
        if (Math.hypot(c.x - fx, c.z - fz) > R + t.r) continue;
        for (let i = c.a; i < c.b; i++) {
          const o = i * TREE, d2 = (T[o] - x) ** 2 + (T[o + 2] - z) ** 2;
          if (d2 > R * R) continue;
          const f = (pool[found.length] ??= { m: new THREE.Matrix4() });
          f.d = Math.sqrt(d2);
          f.t = t;
          f.i = i;
          f.k = kindOf(T[o + 5]);
          const { width, height } = this.set.kinds[f.k], h = T[o + 4] * height;
          B.center.set(T[o] + t.cx, T[o + 1] + h * 0.5, T[o + 2] + t.cz);
          B.radius = Math.max(Math.abs(T[o + 3]) * width, h) * 0.62;
          f.seen = F.intersectsSphere(B);
          found.push(f);
        }
      }
    }
    found.sort((a, b) => a.d - b.d);

    // how far the budget goes: at most two thirds of it for the detailed ones
    const want = [...this.r];
    if (found.length > this.shade) want[2] = Math.min(want[2], found[this.shade].d);
    let sum = 0;
    for (const f of found) {
      if (!f.seen) continue;
      const k = f.k;
      if (f.d < want[0] && sum + this.tris[0][k] > this.triangles * 0.67) want[0] = f.d;
      sum += this.tris[f.d < want[0] ? 0 : 1][k];
      if (sum > this.triangles) {
        want[1] = Math.min(want[1], f.d);
        break;
      }
    }
    // the radii move smoothly, faster to shrink than to grow; at once when the
    // view jumps to another place
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, now - this.time));
    const u = this.set.near.uNear.value;
    const jump = this.time === 0 || Math.hypot(u.x - fx, u.y - fz) > 30;
    this.time = now;
    this.radius.forEach((r, l) => {
      this.radius[l] = jump ? want[l] : r + Math.max(-14 * dt, Math.min(5 * dt, want[l] - r));
    });
    const [r0, r1, rs] = this.radius;
    // wide transitions, but the two zones must not meet
    const zone = (z, a, b) => {
      z.uNear.value.set(fx, fz, a, b);
      z.uNearFade.value.set(Math.min(9, a * 0.5), Math.min(14, Math.max(1, (b - a) * 0.6)));
    };
    zone(this.set.near, Math.min(r0, r1), r1);
    if (this.shadows) zone(this.set.nearShade, rs * 0.4, rs);

    const [fine, light] = this.meshes;
    const all = [...fine, ...light, ...this.shades];
    for (const m of all) m.userData.n = 0;
    for (const f of found) {
      const mesh = f.seen && f.d < r1, shade = this.shadows && f.d < rs;
      if (!mesh && !shade) continue;
      const { t, i, k } = f, T = t.data, o = i * TREE;
      // a tree appears with the side that its picture shows turned to the
      // camera, and keeps that angle for as long as it is a mesh
      if (t.last[i] !== this.frame - 1) t.yaw[i] = Math.atan2(e[12] - t.cx - T[o], e[14] - t.cz - T[o + 2]);
      t.last[i] = this.frame;
      // (mirrored like its picture: see pictureVertex)
      P.set(T[o] + t.cx - fx, T[o + 1], T[o + 2] + t.cz - fz);
      S.set(T[o + 3], T[o + 4], Math.abs(T[o + 3]));
      f.m.compose(P, Q.setFromAxisAngle(Y, t.yaw[i]), S);
      if (mesh) this._put(f.d < r0 ? fine[k] : light[k], f);
      if (shade) this._put(this.shades[k], f);
    }
    // instances are placed around the centre: no loss of precision far away
    this.group.position.set(fx, 0, fz);
    this.group.updateMatrixWorld(true);
    for (const m of all) {
      const c = m.userData.n;
      m.count = c;
      m.visible = c > 0;
      if (!c) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, c * 16);
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.clearUpdateRanges();
      m.instanceColor.addUpdateRange(0, c * 3);
      m.instanceColor.needsUpdate = true;
    }
  }

  _put(mesh, f) {
    const n = mesh.userData.n;
    if (n >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(n, f.m);
    mesh.setColorAt(n, tintOf(f.t.data[f.i * TREE + 5], TINT));
    mesh.userData.n++;
  }

  dispose() {
    for (const m of [...this.meshes.flat(), ...this.shades]) m.dispose();
    this.group.clear();
    this.tiles.clear();
  }
}
