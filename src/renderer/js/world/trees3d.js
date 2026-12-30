// Real trees: detailed meshes close to the camera, lighter ones further on,
// and pictures of those same trees beyond. The assets are made by
// tools/blender/trees (see assets/models/trees/CREDITS.txt).
//
//   await preloadTrees();                       once, before the world is built
//   const set = makeTreeSet({ antialias });     geometries and materials
//   const near = new NearTrees(set, { quality, shadows });  scene.add(near.group)
//   near.addTile(key, trees);                   for each tile with trees (packTrees)
//   near.update(camera);                        once per frame; true: the pictures
//                                               must be sent again (see _turn)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { withWind, withCloudShadow, FINE } from './weather.js';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';
import { TREE, kindOf, tintOf, outlines, POOL_GLSL } from './treepool.js';
import { pack } from './packed.js';
import { seasoned } from './season.js';

const DIR = 'assets/models/trees/';
// The plants, by the number of their kind. `group`:
// conifer, broadleaf or shrub.
const PLANTS = [
  { name: 'spruce', group: 'conifer' },
  { name: 'pine', group: 'conifer' },
  { name: 'oak', group: 'broadleaf' },
  { name: 'birch', group: 'broadleaf' },
  { name: 'hornbeam', group: 'shrub' },
  { name: 'box', group: 'shrub' },
];
// Each of them twice: as its picture shows it, then from its right side (`side`),
// the same mesh a quarter turn further: another tree, near and far, and nothing
// more to draw. (treepool.js has room for 16 kinds.)
export const SIDES = PLANTS.length;
const KINDS = [0, 1].flatMap((side) => PLANTS.map((k) => ({ ...k, side, far: k.name + (side ? '2' : '') + '_far' })));

// The triangles of a near tree, from its front to its back: what is in front
// hides the rest. (It turns its z to the camera, or its x for the picture of its
// right side: see NearTrees. Between the two.)
function frontFirst(g) {
  const P = g.attributes.position, I = g.index.array, n = I.length / 3, key = new Float32Array(n), out = new I.constructor(I.length);
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) key[t] -= P.getX(I[t * 3 + c]) + P.getZ(I[t * 3 + c]);
  Uint32Array.from({ length: n }, (_, t) => t).sort((a, b) => key[a] - key[b]).forEach((t, k) => out.set(I.subarray(t * 3, t * 3 + 3), k * 3));
  g.setIndex(new THREE.BufferAttribute(out, 1));
}

// Loaded once and kept: every ride uses the same assets.
let LIB = null;
let loading = null;

function texture(file, { srgb = false, format = THREE.RGBAFormat, repeat = false, anisotropy = 4, how = null } = {}) {
  return new THREE.TextureLoader().loadAsync(DIR + file).then((t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.format = format;
    t.anisotropy = anisotropy;
    if (repeat) t.wrapT = THREE.RepeatWrapping;
    t.name = 'trees/' + file;
    return how ? pack(t, how) : t;
  });
}

// Resolves to true when the trees are ready, to false if a file is missing
// (the caller then keeps its painted trees).
export function preloadTrees() {
  loading ??= (async () => {
    // (2 MB: a file of its own, see build-renderer.mjs)
    const glb = (await import('../../../../assets/models/trees/trees.glb')).default, buf = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
    const [gltf, cards, cardsN, bark, barkN, far, farN, farSun] = await Promise.all([
      new GLTFLoader().parseAsync(buf, ''),
      texture('cards_col.webp', { srgb: true, anisotropy: 2, how: 'both' }),
      texture('cards_nrm.jpg', { anisotropy: 1, how: 'normal' }),
      texture('bark_col.jpg', { srgb: true, repeat: true, anisotropy: 4, how: 'colour' }),
      texture('bark_nrm.jpg', { format: THREE.RGFormat, repeat: true, anisotropy: 2, how: 'pair' }),
      texture('far_col.webp', { srgb: true, anisotropy: 1, how: 'both' }),
      texture('far_nrm.jpg', { format: THREE.RGFormat, anisotropy: 1, how: 'pair' }),
      texture('far_sun.webp', { anisotropy: 1 }),
    ]);
    const geos = {};
    const info = {};
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      geos[o.name] = o.geometry;
      info[o.name] = o.userData;
    });
    for (const k of PLANTS) for (const l of ['_0', '_1']) if (geos[k.name + l]) frontFirst(geos[k.name + l]);
    // (the needles of a pine have a mark of their own, a hair under that of the others: see treePine)
    for (const g of [geos.pine_0, geos.pine_1]) for (let T = g.attributes._tree, i = 0; i < T.count; i++) if (T.getZ(i) > 0.5) T.setZ(i, T.getZ(i) * 0.9805);
    LIB = { geos, info, cards, cardsN, bark, barkN, far, farN, farSun };
    return true;
  })().catch((e) => {
    console.warn('Trees not loaded:', e && e.message);
    loading = null;
    return false;
  });
  return loading;
}

// (its textures, for the leaves of the seasons: seasontrees.js)
export const treeLib = () => LIB;

// ------------------------------------------------------------- shaders ---
// The area where trees are meshes, shared by all the materials (uNear): x,
// z, radius of the detailed meshes, radius of all the meshes. Just before the
// first radius both meshes of a tree are drawn: the leaves of the light one
// come one after the other, then those of the detailed one go, each leaf at
// its own moment and never half transparent. Before the second radius the
// picture of the tree appears over the light mesh, then the mesh goes.
// (of a pine: where its meshes end, a share of where the others do, and where its picture is gone, a share of that;
// in the snow like the others: its picture has no branches for the snow to lie on)
const PINE = { end: 0.62, gone: 0.26 };
const NEAR_GLSL = /* glsl */ `
uniform vec4 uNear;
uniform vec2 uNearFade;
uniform vec2 uPine;
varying float vShow; // share of the tree that is shown
vec3 treePos;
float treeLean;
float treeThin; // share of its leaves that a tree does not have
float treeOut; // metres to go toward the sun to be out of the crown
// (where the meshes end, and over how many metres. A pine, whose cards look like the
// leaves of a maple at that distance, gives way to its picture sooner: treePine)
vec2 nearEnd;
// (pixels of the screen, 1009 high, for one of the picture of a pine, in the middle of its crown: beyond one it is soft.
// It was taken from the side: a crown that does not stand above the eye keeps its meshes for as long as the other trees)
float pineSize() {
  float tall = length(instanceMatrix[1].xyz);
  vec4 at = modelMatrix * vec4(instanceMatrix[3].xyz + vec3(0.0, 12.0 * tall, 0.0), 1.0);
  tall *= 1.5 - 0.5 * smoothstep(0.1, 0.3, (at.y - cameraPosition.y) / max(distance(at.xz, cameraPosition.xz), 1.0));
  at = viewMatrix * at;
  return 9.5 * projectionMatrix[1][1] * tall / max(-at.z, 1.0) * uPine.x * ${(1 / PINE.end).toFixed(3)};
}
float treeDistance() {
  return distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz, uNear.xy);
}
// 1 where a mesh and its picture are both there: the mesh has the shape of the
// picture; 0 near the camera, where it has its own.
float treeFlat() {
  float gone = nearEnd.x - nearEnd.y;
  return smoothstep(0.2 * gone, gone, treeDistance());
}
// No two trees alike: each one leans, bends, widens and stretches a little in
// its own way (its places move with their height only, so that the few points
// of a picture follow the mesh exactly). The random number comes from the
// scale of the instance, the same for the mesh and the picture of a tree.
void treeShape(inout vec3 p) {
  float r = fract(length(instanceMatrix[1].xyz) * 91.7);
  float s = fract(r * 7.13);
  // (much broader than high: it has grown alone, in the open, see terrain.js)
  float alone = 1.0 - smoothstep(0.75, 0.8, length(instanceMatrix[1].xyz) / length(instanceMatrix[0].xyz));
  if (alone > 0.0) {
    // its crown comes further down (its trunk is shorter), about as high for its
    // width as in its photograph, on a thick foot. By the height only, and
    // straight between two rows of its outline: a picture has 16 points, and
    // whatever moves them each in its own way smears the leaves between them
    #ifdef TREE_PICTURE
    float stem = 1.0; // (its points are all outside of the trunk, and carry it with them)
    #else
    float stem = 1.0 - smoothstep(0.5, 1.3, length(p.xz));
    #endif
    p.xz *= 1.0 + alone * (0.05 + 0.4 * stem * (1.0 - smoothstep(1.5, 5.0, p.y)));
    p.y = (p.y - alone * 1.7 * clamp(p.y / 5.2, 0.0, 1.0)) * (1.0 + 0.3 * alone);
  }
  #ifndef TREE_PICTURE
  // (its branches are not in tiers all round: on one side they hang lower and
  // reach further than on the other, in another way at each height; gently, or
  // the bunches of leaves would lean; little by little, once the picture has gone)
  float out1 = length(p.xz);
  if (out1 > 0.5) {
    vec2 c = p.xz / out1, a = vec2(0.55, 0.6) * p.y + vec2(40.0, 57.0) * s;
    float k = smoothstep(0.5, 2.5, out1) * (1.0 - treeFlat());
    p.y += 0.1 * k * min(out1, 4.0) * (2.0 * c.x * c.y * cos(a.x) + (c.x * c.x - c.y * c.y) * sin(a.x));
    p.xz += c * (0.13 * k * min(out1, 3.0) * (c.x * cos(a.y) + c.y * sin(a.y)));
  }
  #endif
  float h = max(p.y, 0.0);
  // (slender or broad; wider at its foot or toward its top; some have fewer leaves)
  p.xz *= 1.0 + 0.30 * (s - 0.5) + 0.28 * (fract(r * 23.7) - 0.5) * (h - 5.0) / (h + 8.0);
  treeThin = 0.22 * (1.0 - 0.8 * alone) * smoothstep(0.5, 1.0, fract(r * 41.3));
  // (along both axes: it is seen on the picture of each of its sides)
  treeLean = h * ((r - 0.5) * 0.045 + 0.016 * sin(h * 0.25 + s * 6.283));
  p.xz += treeLean;
  p.y += h * 0.024 * sin(h * 0.31 + r * 6.283);
}
// Light comes from above: the lowest leaves (y: metres over the ground) get less
// of it, and the foot of a wood is dark.
float treeFoot(float y) { return mix(0.62, 1.0, smoothstep(-1.0, 9.0, y)); }
`;
// How the sun gets to a tree. Through its own crown: measured once for all in
// grow.py for a sun on its right, in front, on its left and behind it, so that
// a tree shades itself in the same way near and far, with or without shadow
// maps, and without the straight lines that the shadow of a flat card draws.
// The shade of the other trees, of the houses and of the relief is read in the
// shadow maps, once per point, a little before the light enters the crown: its
// own shadow must not count twice.
const SUN_GLSL = /* glsl */ `
#include <shadowmap_pars_vertex>
#if NUM_DIR_LIGHTS > 0
struct DirectionalLight { vec3 direction; vec3 color; };
uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
#endif
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
#endif
vec3 treeSun() {
#if NUM_DIR_LIGHTS > 0
  return normalize(transpose(mat3(viewMatrix)) * directionalLights[ 0 ].direction);
#else
  return vec3(0.0, 1.0, 0.0);
#endif
}
vec4 treeSides(vec3 sun, vec3 right, vec3 back) {
  vec2 h = vec2(dot(sun, right), dot(sun, back));
  h /= max(length(h), 1e-3);
  vec2 a = max(h, 0.0), b = max(-h, 0.0);
  return vec4(a * a, b * b);
}
float treeShade(vec3 p) {
  float lit = 1.0;
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && NUM_DIR_LIGHT_SHADOWS > 0
  float found = 0.0;
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
    if (found < 0.5) {
      vec4 q = directionalShadowMatrix[ i ] * vec4(p, 1.0);
      vec3 c = q.xyz / q.w;
      float e = min(min(c.x, 1.0 - c.x), min(c.y, 1.0 - c.y));
      if (e > 0.02 && c.z > 0.0 && c.z < 1.0) {
        found = 1.0;
        // (the last map fades out at its edge)
        float k = UNROLLED_LOOP_INDEX == NUM_DIR_LIGHT_SHADOWS - 1 ? smoothstep(0.02, 0.12, e) : 1.0;
        lit = 1.0 - k * directionalLightShadows[ i ].shadowIntensity * (1.0 - texture(directionalShadowMap[ i ], c));
      }
    }
  }
  #pragma unroll_loop_end
#endif
  return lit;
}
`;
const DITHER_GLSL = /* glsl */ `
varying float vShow;
uniform float uSamples; // how many samples a pixel has (see eachPass)
uniform float uLens; // 1 = the camera flies among the crowns
#define tFine uFine // (see weather.js)
// (several samples in a pixel can show finer things than one: the leaves are
// read half a step finer, or a branch would look like a pale film)
#define tFiner (uSamples > 1.5 ? 0.7 : tFine.x)
#define tLeaves(s, p) texture(s, p, uSamples > 1.5 ? -0.5 : tFine.y)
#define treeGrain treeDither(gl_FragCoord.xy + tFine.z)
float tShow = 1.0; // the same for one leaf
float tSoft;       // 1 where the pixels are larger than those of the texture
float tWidth;      // of a pixel, in alpha
float tDense;      // how much the leaves of a pixel count (see EDGE_GLSL)
float treeDither(vec2 p) { return fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715)))); }
`;
// Light on foliage: soft on the side of the sun, and through the leaves on
// the other side (much more when looking toward the sun). (raster.py has the
// same numbers: lit() and skylit().)
const LIGHT_GLSL = /* glsl */ `
varying vec3 vViewPosition;
float tLeaf;    // 1 = foliage, 0 = wood
float tThin;    // how much light a leaf lets through
float tSky;     // light of the sky that is left here
float tOpen;    // 1 at the outside of the crown, 0 deep inside
float tSeen;    // share of the sun that gets here
float tShade;   // the part of it that the other trees leave
float tHollow = 1.0; // little of the sky between two boughs
float tReal;    // how much of the shadow map is read here
float tBake;    // the sun without it
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
// (a needle, of a bluish green, not much)
float leafThin(vec3 c) { return 1.0 - 0.55 * smoothstep(0.34, 0.40, c.b / max(c.g, 1e-3)); }
// (needles: a little lighter in the shade than those that were photographed,
// of a warmer green in the sun)
// (leaves: in full sun deeper and less yellow than on the light table)
vec3 leafTone(float thin, float seen) { return mix(mix(vec3(1.0), vec3(0.81, 0.86, 1.08), seen), mix(vec3(1.12, 1.11, 1.04), vec3(1.03, 1.05, 0.84), seen), (1.0 - thin) / 0.55); }
// Whole branches are in the sun, others in the shade: more so than a mean says.
float leafSeen(float s) { return clamp(s * (0.62 + 0.62 * s), 0.0, 1.0); }
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  vec3 L = directLight.direction;
  float nl = dot(geometryNormal, L);
  float w = 0.30 * tLeaf;
  vec3 sun = directLight.color * tSeen;
  float toward = saturate(-dot(geometryViewDir, L));
  float thru = tLeaf * tThin * (0.156 + 0.585 * saturate(-nl) + 1.365 * toward * toward * toward);
  // (a leaf in the sun is deeper than it was photographed)
  reflectedLight.directDiffuse += sun * (saturate((nl + w) / (1.0 + w)) * (1.0 - 0.17 * tLeaf) + thru * mix(vec3(1.35, 1.30, 0.45), vec3(0.55, 0.52, 0.2), dySun.w)) * BRDF_Lambert(material.diffuseColor);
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
  reflectedLight.directDiffuse += directionalLights[0].color * (tLeaf * (0.02 + 0.38 * tOpen) * (0.4 + 0.6 * tShade)) * BRDF_Lambert(diffuseColor.rgb * vec3(1.15, 1.25, 0.65));
#endif
#include <lights_fragment_maps>
`;
// In rain the veil in front of a crown took nearly half of its relief: it was one flat dark shape. Its
// leaves get as much light as before on the whole, but the ends of the boughs, wet, that see all of
// the sky, more of it, and its heart little. (dySkyK.w: it rains, by day, see day.js)
const SKY_GLSL = '#include <aomap_fragment>\n  reflectedLight.indirectDiffuse *= mix(tSky, 0.1 + 1.95 * tOpen * tOpen, dySkyK.w * tLeaf);\n';
// Close to the eye, a clean edge; further away, the share of the pixel that
// the leaves cover, spread on the samples of the pixel: fine needles stay
// fine, and a crown keeps its density at any distance. Without samples (low
// quality, a graphics card that is too slow, or pictures that are put
// together: FINE) the threshold changes from place to place there, tied to the
// texture: the grain goes with the leaves instead of staying on the screen,
// and it is the same in the next picture, that must agree with this one. A
// picture that stands alone has less of it (it would show as a hatching).
// tDense: the samples of a pixel are always taken in the same order, so that
// two half covered leaves, one behind the other, cover half of it and not three
// quarters. The meshes, where that happens, count more than the picture, where
// the leaves are together already.
const EDGE_GLSL = /* glsl */ `
  if (tShow <= 0.0) discard;
#ifdef ALPHA_TO_COVERAGE
  if (uSamples > 1.5) {
    float part = mix(clamp((diffuseColor.a - tCut) / max(tWidth, 1e-3) + 0.5, 0.0, 1.0), min(1.0, diffuseColor.a * tDense), tSoft) * tShow;
    // (a little noise gives more steps while a tree appears or goes)
    if (tShow < 1.0) part += (treeGrain - 0.5) * 0.2;
    if (part < 0.1) discard;
    diffuseColor.a = part < 0.999 ? part : 1.5;
  } else
#endif
  { vec2 g = floor(vMapUv * tTexels / exp2(max(0.0, floor(log2(max(tPixel, 1e-3)) + 0.5))));
    float h = 0.5 + (fract(52.9829189 * fract(dot(g, vec2(0.06711056, 0.00583715)))) - 0.5) * 0.25;
    if (diffuseColor.a * mix(1.0, tShow, tSoft) < mix(tCut, (0.18 + 0.58 * h) / tDense, tSoft) || (tShow < 1.0 && h >= tShow)) discard;
    diffuseColor.a = 1.5; }
`;

// The alpha of the shader only chooses the samples of a pixel (alpha to
// coverage). What reaches the picture is added to what is there, and more
// than 1 for a whole leaf: under 1 the page would shine through, a light line
// round every leaf, and over 1 tells pipeline.js that the trees carry the
// shade of their own leaves already.
const KEEP_ALPHA = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
};

// The samples of the picture that is being drawn: none in the mirror of a
// lake, nor when pipeline.js spares the graphics card. Nothing to add up
// there: no blending either.
let canvas = null; // samples of the canvas itself
let drawn = 0; // height of the last picture, in pixels (the largest one: not the mirror of a lake)
function eachPass(m, near) {
  m.onBeforeRender = (renderer) => {
    const t = renderer.getRenderTarget(), n = t ? t.samples : (canvas ??= renderer.getContextAttributes().antialias ? 4 : 0);
    near.uSamples.value = n;
    drawn = Math.max(drawn, (t ? t.height : renderer.domElement.height) / FINE.value.x);
    if (m.alphaToCoverage) m.blending = n > 1 ? THREE.CustomBlending : THREE.NoBlending;
  };
  return m;
}

// Vertex shader of the meshes. The light meshes cast the shadows of all the
// near trees (`shadow`).
function meshVertex(src, shadow) {
  const s =
    `attribute vec4 _tree${shadow ? '' : ', _sun, _out'};\nvarying vec4 vTree;\nuniform float uDetail;\n` +
    NEAR_GLSL +
    (shadow ? '' : 'varying vec3 vLit; // share of the sun, through the crown and between the others; is this bough in front?\n') +
    src
      .replace('#include <uv_vertex>', `#include <uv_vertex>
  vTree = _tree;
  nearEnd = vec2(uNear.w, uNearFade.y);
  ${shadow ? '' : 'float needles = uPine.x < 0.99 && abs(abs(_tree.z - 0.882) - 0.098) < 0.005 ? smoothstep(0.52, 0.72, pineSize()) : 1.0;'}
  { float d = treeDistance();
    treePos = position;
    vTree.y = position.y; // (the fragments need the height)
    float go = smoothstep(uNear.z - uNearFade.x, uNear.z, d);
    // (the wood in one go, behind the leaves of both: their two outlines are
    // the same within a pixel or two, a mixture of both would be dotted)
    float wood = step(_tree.z, 0.5), then = step(0.5, go);
    vShow = uDetail > 0.5
      ? 1.0 - mix(smoothstep(0.4, 1.0, go), then, wood)
      : min(mix(smoothstep(0.0, 0.6, go), then, wood), mix(1.0 - smoothstep(nearEnd.x - 0.5 * nearEnd.y, nearEnd.x, d), step(d, nearEnd.x - 0.3 * nearEnd.y), wood));
    ${shadow ? '' : 'vShow = min(vShow, needles);'}
    treeShape(treePos);
    ${shadow ? '' : `// A picture is taken from far away: the branches in front are not larger
    // in it than those behind, and it turns with the camera. So does the mesh as
    // long as it is there (not across its own side), then it takes its depth. (Only
    // where the pictures come close: beyond 45 m the difference is small.)
    float even = treeFlat() * (1.0 - smoothstep(25.0, 45.0, nearEnd.x));
    if (even > 0.0) {
      mat3 own = mat3(instanceMatrix);
      vec3 off = own * treePos, eye = cameraPosition - (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
      float away = max(length(eye.xz), 1e-3), sx = dot(own[0], own[0]), sz = dot(own[2], own[2]);
      // (the axis that its picture was taken along: see TURNED)
      vec2 back = eye.xz / away, face = sz > sx * 1.0004 ? own[0].xz / sqrt(sx) : own[2].xz / sqrt(sz);
      float along = dot(face, back);
      if (along < 0.0) face = -face;
      float x = dot(off.xz, vec2(face.y, -face.x)), z = dot(off.xz, face);
      off.xz = mix(off.xz, vec2(back.y, -back.x) * (x * clamp(1.0 - z / length(eye), 0.5, 1.5)) + back * z, even * smoothstep(0.5, 0.8, abs(along)));
      treePos = transpose(own) * off / vec3(sx, dot(own[1], own[1]), sz);
    }
`}    // (whole cards are missing, none by halves: that would be dotted)
    vShow *= max(step(_tree.w, 1.0 - treeThin), wood);
    // the ends of the branches give way to the gust and come back, along the
    // wind and a little down; the movement goes through the crown with the
    // wind (never each branch its own way)
    vec3 tw = (modelMatrix * (instanceMatrix * vec4(treePos, 1.0))).xyz;
    float g = windGust(tw.xz);
    float ph = dot(tw.xz, WIND_DIR) * 0.55 + tw.y * 0.12 + _tree.w * 1.6;
    float sw = sin(uWindTime * 1.9 - ph) * 0.65 + sin(uWindTime * 1.17 - ph * 0.7 + _tree.w * 3.0) * 0.35;
    float push = (0.25 + 0.75 * g) * (0.45 + 0.55 * sw);
    vec3 wd = transpose(mat3(instanceMatrix)) * vec3(WIND_DIR.x, 0.0, WIND_DIR.y);
    treePos += (wd / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz) - vec3(0.0, 0.35, 0.0)) * (push * _tree.y * 0.05);
    // (what is not shown has no surface: no pixel is worked out for nothing)
    if (vShow <= 0.0) treePos = vec3(0.0);
    ${shadow ? '' : `vec3 sun = treeSun();
    mat3 im = mat3(modelMatrix) * mat3(instanceMatrix);
    vec4 k = treeSides(sun, normalize(im[0]), normalize(im[2]));
    treeOut = dot(_out, k) * 19.0 * length(im[1]) + 1.0;
    float foot = treeFoot(position.y * length(im[1]));
    vTree.x *= foot;
    // (close by, a crown is not one even mass of leaves: boughs two metres
    // wide come forward, with hollows between them, darker below)
    vec3 bough = position * vec3(1.35, 1.8, 1.35) + 40.0 * fract(length(instanceMatrix[1].xyz) * 91.7);
    float mass = sin(bough.x + 1.6 * sin(0.7 * bough.y)) + sin(bough.z + 1.6 * sin(0.6 * bough.x)) + sin(bough.y + 1.2 * sin(0.8 * bough.z));
    // (against the sun, the light comes through the hollows too: they were black there)
    vec2 eye1 = tw.xz - cameraPosition.xz;
    float back1 = 0.8 * smoothstep(0.0, 0.85, dot(eye1, sun.xz) / max(length(eye1) * length(sun.xz), 1e-3));
    vLit = vec3(dot(_sun, k), treeShade(tw + sun * treeOut) * foot, mix(mix(smoothstep(-0.9, 0.5, mass), 0.7, smoothstep(nearEnd.x - nearEnd.y, nearEnd.x - 0.4 * nearEnd.y, treeDistance())), 0.8, back1));`} }`)
      .replace('#include <begin_vertex>', '#define position treePos\n#include <begin_vertex>\n#undef position');
  return shadow ? s : s.replace('#include <shadowmap_pars_vertex>', SUN_GLSL);
}

// Colour, normal and coverage of the meshes: foliage cards, or bark that
// repeats round the trunk and along it. (The two pictures of the cards are
// read before any branch, the bark with explicit gradients: the compilers of
// Windows want it so, and it is the fastest way for a small graphics card.)
const MESH_MAP = /* glsl */ `
  float tCut = 0.5, tPixel = 0.0, tWood = 0.0;
  const vec2 tTexels = vec2(2048.0);
  vec4 tCard = tLeaves(map, vMapUv);
  // (needles are thin: close to the eye their picture, too coarse for them, keeps
  // the middle of each one only)
  { float a = 0.58 * smoothstep(0.34, 0.40, tCard.b / max(tCard.g, 1e-3)) * step(0.5, vTree.z) * (1.0 - smoothstep(45.0, 105.0, length(vViewPosition)));
    tCard.a = max(0.0, (tCard.a - a) / (1.0 - a)); }
  tWidth = fwidth(tCard.a);
  vec2 tdx = dFdx(vMapUv), tdy = dFdy(vMapUv);
  vec3 tpx = -dFdx(vViewPosition), tpy = -dFdy(vViewPosition);
  tLeaf = step(0.5, vTree.z);
  tThin = leafThin(tCard.rgb);
  if (tLeaf > 0.5 && tCard.a < 0.1) discard;
  // (after it: half of what a crown covers is holes)
  vec3 tTilt = tLeaves(uCardsN, vMapUv).yzx;
  float tFar = length(vViewPosition);
  // Nothing in the lens. From the air, nothing either between the camera and
  // the rider, in the middle of the picture: a crown opens when it comes
  // there (card by card: an even fade would leave single leaves in the air;
  // the branches after all their leaves, or whole sprays would hang there).
  float tTurn = mix(-0.25, vTree.w, tLeaf), tClear = mix(1.5, 5.0 + 1.8 * tTurn, uLens), tRing = 1.1 + tTurn;
  tClear = smoothstep(tClear, tClear + 0.8, tFar) * mix(1.0, max(smoothstep(tRing, tRing + 0.4, length(vViewPosition.xy)), smoothstep(19.0, 24.0, tFar)), uLens);
  tSoft = 0.0;
  tDense = uDetail > 0.5 ? 1.12 : 1.22;
  tReal = 0.0;
  tShade = clamp(vLit.y, 0.0, 1.0);
  tSeen = leafSeen(clamp(vLit.x, 0.0, 1.0));
  if (tLeaf > 0.5) {
    // the size of the pixel in the picture, as the sampler sees it (it takes
    // up to 2 samples along the longer side)
    float tl = sqrt(max(dot(tdx, tdx), dot(tdy, tdy)));
    tPixel = max(abs(tdx.x * tdy.y - tdx.y * tdy.x) / max(tl, 1e-9), tl * 0.5) * 2048.0 * tFiner;
    tSoft = smoothstep(0.8, 2.2, tPixel);
    // Every leaf has a number, from 0 to 1. Those of a card seen edge-on go
    // one after the other instead of being pressed into lines, sooner on the
    // pieces of crown (0.8), and on the curtains of twigs under the branches
    // of a spruce (0.9), which look like feathers from their end. Those that
    // would be in the lens are not there. Each card does so within a few
    // degrees, at an angle of its own, and while a mesh gives way to the other
    // one it has its own short moment: hardly any card is ever half there.
    // (grow.py and raster.py count with the mean of all these angles.) The
    // red of the picture is 0 for a twig and 0.35 to 1 for the leaves: the
    // higher, the longer a leaf stays, so that the points between a leaf and
    // its twig, which are of both, go before either of them and draw no outline
    // in the air. (Where a pixel has several leaves, it has some of their
    // twigs too.)
    float n = tTilt.z < 0.33 ? 0.9 : clamp((1.0 - 0.1 * tSoft - tTilt.z) / 0.65, 0.0, 1.0);
    float edge = abs(dot(normalize(cross(tpx, tpy)), vViewPosition)) / tFar;
    vec3 turn = vTree.z > 0.95 || vTree.z < 0.75 ? vec3(0.155, 0.165, 0.06) : vTree.z < 0.85 ? vec3(0.19, 0.20, 0.08) : vec3(0.30, 0.24, 0.08);
    float side = turn.x + turn.y * vTree.w;
    float show = clamp((vShow * 1.2 - vTree.w) * 5.0, 0.0, 1.0) * smoothstep(side, side + turn.z, edge) * tClear;
    float blur = 0.01 + (uSamples > 1.5 ? 0.19 : 0.08 + 0.11 * min(tFine.w, 1.0)) * tSoft;
    tShow = smoothstep(n - blur, n + blur, show * (1.0 + 2.0 * blur) - blur);
    // a leaf is in the sun or in the shade: small irregular spots, in place of
    // the even half-light that far away they add up to (not on the pieces of
    // crown, deep in the shade and with many small leaves)
    // (a whole bough is in the sun, or in the shade of the one above it: masses.py
    // says which. The number of the leaf only frays the line between the two)
    tSeen = mix(smoothstep(0.2, 0.6, tSeen - 0.2 * n), mix(tSeen, smoothstep(0.1, 0.9, tSeen), 0.8), max(tSoft, step(abs(vTree.z - 0.8), 0.04))) * tShade;
    // (the needles have their own shelves)
    float bough = mix(1.0, vLit.z, smoothstep(0.5, 0.7, tThin));
    tSeen *= mix(0.16, 1.15, bough);
    tHollow = mix(mix(1.0, 0.45, tShade), 1.0, bough); // (in the shade of the other trees the sky lights them all)
    // a slightly different colour for each spray, lighter and warmer outside,
    // and dark between two boughs (not among needles: they are dark already)
    float green = clamp(2.0 * tThin - 1.0, 0.0, 1.0);
    diffuseColor.rgb *= tCard.rgb * mix(vec3(0.60, 0.72, 0.78), leafTone(tThin, tSeen), smoothstep(-0.02, 0.10, (tCard.g - tCard.r) / max(tCard.g, 1e-3))) * (1.0 + (vTree.w - 0.5) * vec3(0.30, 0.20, 0.10)) * mix(mix(vec3(0.53, 0.59, 0.67), vec3(0.29, 0.325, 0.37), green), mix(vec3(1.15, 1.12, 1.04), vec3(1.24, 1.21, 1.12), green), vTree.x) * mix(mix(0.96, 0.42, tShade), mix(1.06, 1.2, tShade), bough);
    diffuseColor.a = tCard.a;
  } else {
    float dither = treeGrain;
    tShow = step(uDetail > 0.5 ? 1.0 - dither : dither, vShow * 1.002 - 0.001) * step(0.5, tClear);
    tBake = tSeen * tShade;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    // the bark close to the eye takes the real shadows of the leaves
    tReal = 1.0 - smoothstep(16.0, 26.0, tFar);
#endif
    tSeen = tReal > 0.0 ? 1.0 : tBake;
    float col = floor(vTree.z * 255.0 + 0.5);
    vec2 b = vMapUv * 8.0;
    vec2 k = vec2(2.0, 8.0);
    float inset = clamp(0.5 * exp2(0.5 * log2(max(dot(tdx * k * 1024.0, tdx * k * 1024.0), dot(tdy * k * 1024.0, tdy * k * 1024.0)) + 1.0)) / 256.0, 0.002, 0.25);
    vec2 uv = vec2((col + clamp(fract(b.x), inset, 1.0 - inset)) * 0.25, b.y);
    vec3 c = textureGrad(uBark, uv, tdx * k, tdy * k).rgb;
    tTilt.xy = textureGrad(uBarkN, uv, tdx * k, tdy * k).rg;
    // (the smaller its picture, the less of its light and dark is left: a birch was a white
    // strip. Here it comes back, its scars and its cracks darker than the rest)
    { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) / (col == 3.0 ? 0.458 : col == 2.0 ? 0.154 : 0.124), k1 = smoothstep(2.0, 9.0, tFar);
      c *= clamp(pow(max(l, 0.05), col == 3.0 ? 1.0 + 1.6 * k1 : 0.35 + 0.45 * k1), 0.25, 1.35);
      if (col == 3.0) {
        // (black where a branch was, pale and grey in turn between them; it grows rough from its foot on)
        float ring = b.y * 5.0 + 0.6 * sin(b.y * 7.3), at = fract(ring), n = fract(sin(floor(ring) * 12.9898) * 43758.5453);
        float round1 = abs(fract(b.x + n) - 0.5) * 2.0;
        c *= 1.0 - 0.72 * smoothstep(0.34 + 0.3 * n, 0.0, length(vec2((1.0 - round1) * 1.0, (at - 0.5) * 2.2 + 0.5 * (1.0 - round1))));
        c *= mix(vec3(0.72, 0.74, 0.74), vec3(1.02, 1.0, 0.96), 0.5 + 0.5 * sin(b.y * 11.0 + 2.0 * sin(b.y * 4.1) + 1.2 * sin(b.x * 6.283)));
      }
    }
    // young wood: red brown for the pine (greyer at its foot), plain brown for
    // the others
    c = col == 1.0 ? c * mix(vec3(1.02, 0.90, 0.80), vec3(0.80, 1.00, 1.10), vTree.w) : mix(vec3(0.095, 0.068, 0.052), c, vTree.w);
    // the trunk of a spruce goes up among its needles: from some distance, no
    // line through the tree
    if (col == 0.0) {
      tWood = smoothstep(1.5, 4.0, vTree.y) * smoothstep(9.0, 20.0, tFar);
      c = mix(c, vec3(0.022, 0.037, 0.022), tWood);
      tThin = 0.45;
    }
    // the foot of the trunk: damp, with moss; the white of the birch gives way
    // to the rough, dark bark of an old trunk, first in cracks, then all over
    if (vTree.y < 1.6) {
      float low = vTree.y + 0.10 * sin(b.x * 12.566 + 0.7) + 0.07 * sin(b.x * 31.416 + b.y * 18.850);
      if (col == 3.0) {
        uv.x -= 0.25;
        vec3 o = textureGrad(uBark, uv, tdx * k, tdy * k).rgb;
        float old = smoothstep(-0.12, 0.12, 0.5 - 0.44 * low + (0.15 - o.g) * 2.2);
        c = mix(c, o * 0.62, old);
        tTilt.xy = mix(tTilt.xy, textureGrad(uBarkN, uv, tdx * k, tdy * k).rg, old);
      } else c *= mix(vec3(0.52, 0.64, 0.34), vec3(1.0), smoothstep(0.05, 0.85, low));
    }
    diffuseColor.rgb *= c;
    diffuseColor.a = 1.0;
  }
`;
const MESH_NORMAL = /* glsl */ `
  // bent normal of the crown, tilted by the leaves (or by the bark): the
  // axes of the picture on the surface come from the derivatives
  vec3 normal = normalize(vNormal + 1e-5);
  { float det = tdx.x * tdy.y - tdx.y * tdy.x;
    float s = det < 0.0 ? -1.0 : 1.0;
    vec3 T = normalize((tpx * tdy.y - tpy * tdx.y) * s + 1e-7);
    vec3 B = normalize((tpy * tdx.x - tpx * tdy.x) * s + 1e-7);
    normal = normalize(normal * mix(1.0, 0.62, tLeaf) + (T * (tTilt.x * 2.0 - 1.0) + B * (tTilt.y * 2.0 - 1.0)) * mix(1.0, 0.55, tLeaf)); }
  // (the trunk of a spruce is lit as its needles are, the same all round)
  normal = normalize(mix(normal, vec3(0.0, 0.35, 0.94), tWood));
  // (a leaf is green: the wood of the twigs is not lit from behind)
  tLeaf = max(tWood, tLeaf * smoothstep(0.1, 0.3, tTilt.z) * smoothstep(-0.02, 0.18, (tCard.g - tCard.r) / max(tCard.g, 1e-3)));
  // (at the edge of a triangle a value may come a little under 0, and one
  // pixel that is not a number would make a black hole of the glow)
  tOpen = max(vTree.x * tHollow, 0.5 * tWood);
  tOpen *= sqrt(tOpen);
  tSky = mix(mix(0.24, 0.33, tLeaf), 1.0, tOpen);
  vec3 nonPerturbedNormal = normal;
`;
// The leaves do not read the shadow maps themselves: what they give one
// another is in tSeen. The bark reads them close to the eye only, and goes from
// there to tBake. The two maps (see shadows.js) are of one sun: it is worked
// out once here, not once for each map.
const LOOP = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
const mapAt = (i) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`;
const ONE_SUN = /* glsl */ `#if defined( RE_Direct ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHTS == 2 && NUM_DIR_LIGHT_SHADOWS == 2
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  if ( tReal > 0.0 && directLight.visible && receiveShadow ) {
    vec3 csmP = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
    float csmW0 = smoothstep( 0.0, 0.1, min( min( csmP.x, 1.0 - csmP.x ), min( csmP.y, 1.0 - csmP.y ) ) ) * step( csmP.z, 1.0 ), lit = 0.0;
    if ( csmW0 > 0.0 ) lit += csmW0 * ${mapAt(0)};
    if ( csmW0 < 1.0 ) lit += ( 1.0 - csmW0 ) * ${mapAt(1)};
    directLight.color *= mix( tBake, lit, tReal );
  }
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#el${LOOP.slice(1)}`;
const onlyBark = () =>
  THREE.ShaderChunk.lights_fragment_begin
    .replaceAll('directLight.visible && receiveShadow', 'directLight.visible && receiveShadow && tReal > 0.0')
    .replace(/\? (getShadow\( directionalShadowMap\[ i \][^;]*\)) : 1\.0;/g, '? mix(tBake, $1, tReal) : 1.0;')
    .replace(LOOP, ONE_SUN);

function meshMaterial(lib, detail, near, antialias) {
  const m = new THREE.MeshLambertMaterial({ map: lib.cards, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.name = detail ? 'tree mesh, detailed' : 'tree mesh, light';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, { uCardsN: { value: lib.cardsN }, uBark: { value: lib.bark }, uBarkN: { value: lib.barkN }, uDetail: { value: detail } });
    sh.vertexShader = meshVertex(sh.vertexShader, false);
    sh.fragmentShader =
      'varying vec4 vTree;\nvarying vec3 vLit;\nuniform sampler2D uCardsN, uBark, uBarkN;\nuniform float uDetail;\n' +
      DITHER_GLSL +
      sh.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', LIGHT_GLSL)
        .replace('#include <map_fragment>', MESH_MAP)
        .replace('#include <color_fragment>', '#ifdef USE_COLOR\n  diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, tLeaf);\n#endif')
        .replace('#include <alphatest_fragment>', EDGE_GLSL)
        .replace('#include <normal_fragment_begin>', MESH_NORMAL)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_begin>', onlyBark)
        .replace('#include <lights_fragment_maps>', FILL_GLSL)
        .replace('#include <aomap_fragment>', SKY_GLSL);
  };
  m.customProgramCacheKey = () => 'tree-mesh4y'; // (one program for both)
  return seasoned(withCloudShadow(withWind(eachPass(m, near), 20, 0.34, 1.4, 'tm0'), 'tm0'), 'mesh');
}

// The shadows of the near trees: the light meshes, for all of them.
function meshDepth(lib, near) {
  const m = new THREE.MeshDepthMaterial({ map: lib.cards, alphaTest: 0.4, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, { uDetail: { value: 0 } });
    sh.vertexShader = 'varying vec3 vTreeView;\n' + meshVertex(sh.vertexShader, true).replace('#include <project_vertex>', '#include <project_vertex>\n  vTreeView = mvPosition.xyz;');
    sh.fragmentShader =
      'varying vec4 vTree;\nvarying vec3 vTreeView;\n' +
      DITHER_GLSL +
      sh.fragmentShader.replace('#include <map_fragment>', `  float tAlpha = texture2D(map, vMapUv).a;
  vec3 tFace = cross(dFdx(vTreeView), dFdy(vTreeView));
  if (treeDither(gl_FragCoord.xy) >= vShow) discard;
  if (vTree.z > 0.5) {
    diffuseColor.a *= tAlpha;
    // the cards that the sun sees edge-on give no shadow: they would only
    // draw lines
    if (abs(normalize(tFace).z) < 0.2) discard;
  }`);
  };
  m.customProgramCacheKey = () => 'tree-mesh4-depthd';
  return withWind(m, 20, 0.34, 1.4, 'td');
}

// The pictures: one upright strip that turns to the camera (to the sun, in
// the shadow pass) about its trunk, leaning back a little when it is seen
// from above. In the area of the meshes it shrinks to nothing.
// A crown is deep as well as wide: seen from below or from above, on a slope,
// it looks taller than from its own height. `warp` (follow() in impostor.py)
// moves the points of the strip so that it keeps the outline of the mesh.
// The points come from the lists of treepool.js, and from this one: metres of
// crown in front of each point, how open to the sky it is (a part for all, and
// one that goes with the sun of the place), and AFAR.
// AFAR: from a distance the crowns stand together: the foot of each one is in
// the shade of the others and of its own top, while a spruce shows the lit ends
// of its shelves. The light that is taken from its top and from its lowest
// leaves (under 0: given).
const AFAR = { spruce: [-0.1, -0.1], pine: [0, 0.25], oak: [0.12, 0.45], birch: [0.08, 0.45], hornbeam: [0.1, 0.45], box: [0.05, 0.4] };
// The conifers are deeper than the photographs of their twigs, near and far.
const NEEDLES = [0.82, 0.85, 0.68];
// Which way the leaves of a picture face, as a whole (measured on far_nrm.jpg):
// to the right by [0] for each metre and [1], up by [2] for each metre and [3].
// A crown of a few dozen pixels shows no more than that.
const ROUND = [
  [0.335, -0.06, 0.059, -0.02], [0.221, -0.08, 0.059, -0.08], [0.083, -0.01, 0.045, 0.16], [0.236, -0.1, 0.071, -0.04], [0.41, 0.02, 0.254, 0.15], [0.642, 0.03, 0.458, 0.22],
  [0.334, 0.19, 0.058, -0.01], [0.207, 0.01, 0.059, -0.09], [0.09, -0.02, 0.044, 0.17], [0.241, -0.03, 0.074, -0.08], [0.444, 0.12, 0.242, 0.17], [0.695, 0.05, 0.4, 0.29],
];
function depths(geos, kinds) {
  const n = geos[0].attributes.position.count, deep = new Float32Array(geos.length * n * 4);
  geos.forEach(({ attributes: { position: P, _warp: W } }, k) => {
    const { name, low, height } = kinds[k], [top, foot] = AFAR[name];
    for (let i = 0; i < n; i++) {
      const up = THREE.MathUtils.smoothstep((P.getY(i) - low) / (height - low), 0, 0.85);
      deep.set([P.getZ(i), W.getZ(i), W.getW(i), foot + (top - foot) * up], (k * n + i) * 4);
    }
  });
  return { uDeep: { value: deep } };
}
function pictureVertex(src, shadow, outline) {
  const s =
    POOL_GLSL(outline.count, KINDS.length) +
    (shadow ? '' : `uniform vec4 uDeep[${outline.count * KINDS.length}];\n`) +
    'varying vec3 vFarR, vFarU, vFarB;\n' +
    (shadow ? '' : 'varying vec4 vSides, vFarSky;\nvarying vec3 vThin;\nvarying float vPine;\n') +
    '#define TREE_PICTURE\n' +
    NEAR_GLSL +
    src
      .replace('#include <uv_vertex>', `treeInstance();
  #include <uv_vertex>
  vMapUv = uOutline[treePoint].zw;
  nearEnd = vec2(uNear.w, uNearFade.y);
  ${shadow ? '' : `vPine = 0.0;
  if (uPine.x < 0.99 && treePoint / ${outline.count} % ${SIDES} == 1) vPine = 1.0;`}
  { vShow = smoothstep(nearEnd.x - nearEnd.y, nearEnd.x - 0.5 * nearEnd.y, treeDistance());
    ${shadow ? '' : 'if (vPine > 0.5) vShow = clamp((0.95 - pineSize()) / 0.23, 0.0, 1.0);'}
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
    // (seen from its right side, it leans the other way)
    if (treePoint >= ${SIDES * outline.count}) p.x -= 2.0 * treeLean;
    ${shadow ? '' : `// (one picture for a whole hillside: from afar each point of each tree
    // goes a little its own way, and has its own share of the light)
    float afar = smoothstep(70.0, 240.0, treeDistance());
    float own = fract(length(instanceMatrix[1].xyz) * 91.7 * (1.0 + 0.37 * float(treePoint))) - 0.5;
    p.x += 0.24 * afar * own * clamp(p.x, -4.0, 4.0);`}
    p.x *= mirror;
    // the axes of the picture, in the frame of the instance
    mat3 im = mat3(instanceMatrix);
    float sx = length(im[0]), sy = length(im[1]);
    // tangent of the angle under which this point is seen, + = from above
    float t = clamp(${shadow ? 'to.y' : '(cameraPosition.y - ip.y - p.y * sy)'} / flat2, -1.5, 1.5) * sx / sy;
    p.y += warp.x * (sqrt(1.0 + 1.5 * t * t) - 1.0) + warp.y * t;
    float tilt = ${shadow ? '0.0' : '0.55 * clamp(atan(to.y, flat2) - 0.12, 0.0, 1.2)'};
    vec3 up = vec3(0.0, cos(tilt), 0.0) - back * sin(tilt);
    vec3 off = right * (p.x * sx) + vec3(0.0, p.y * sy, 0.0);
    ${shadow ? '' : `// it leans back along the lines of sight: only its depth changes
    vec3 eye = cameraPosition - ip, n = back * cos(tilt) + vec3(0.0, sin(tilt), 0.0);
    off = eye + (off - eye) * (dot(eye, n) / dot(eye - off, n));
    vec3 sun = treeSun();
    vSides = treeSides(sun, right * mirror, back) * 1.5;
    treeOut = uDeep[treePoint].x * sx + 1.0;
    // (AFAR; and leaves are greener there: the light went through several)
    vFarSky = vec4(uDeep[treePoint].yz, treeShade(ip + off + sun * treeOut), (1.0 - afar * uDeep[treePoint].w) * mix(treeFoot(p.y * sy), 1.0, afar) * (1.0 + 0.6 * afar * own));
    const vec4 ROUND[${ROUND.length}] = vec4[](${ROUND.map((v) => `vec4(${v.map((x) => x.toFixed(3))})`)});
    vec4 round1 = ROUND[treePoint / ${outline.count}];
    vThin = vec3(2.0 * treeThin, round1.xz * uOutline[treePoint].xy + round1.yw);
    vTreeTint *= treePoint % ${SIDES * outline.count} < ${PLANTS.filter((k) => k.group === 'conifer').length * outline.count} ? vec3(${NEEDLES}) : mix(vec3(1.0), vec3(0.95, 1.02, 0.88), afar);
    // (near, a pine is as light as its meshes, whose needles are lighter in the shade, and the sky shows between its tufts)
    if (vPine > 0.5) { float by = (1.0 - smoothstep(uNear.w * uPine.x, uNear.w, treeDistance())) * min(1.0, (1.0 - uPine.x) * ${(1 / (1 - PINE.end)).toFixed(3)}); vPine += by; vThin.x += 2.0 * by; }`}
    off = transpose(mat3(im[0] / sx, im[1] / sy, im[2] / sx)) * off;
    treePos = vec3(off.x / sx, off.y / sy, off.z / sx);
    vFarR = (viewMatrix * vec4(right * mirror, 0.0)).xyz;
    vFarU = (viewMatrix * vec4(up, 0.0)).xyz;
    vFarB = (viewMatrix * vec4(back, 0.0)).xyz; }`)
      .replace('#include <begin_vertex>', '#define position treePos\n#include <begin_vertex>\n#undef position')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  if (vShow <= 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
  return shadow ? s : s.replace('#include <shadowmap_pars_vertex>', SUN_GLSL);
}

function pictureMaterial(lib, near, antialias, outline) {
  const m = new THREE.MeshLambertMaterial({ map: lib.far, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.name = 'tree picture';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, outline.uniforms, { uFarN: { value: lib.farN }, uFarSun: { value: lib.farSun } });
    sh.vertexShader = pictureVertex(sh.vertexShader, false, outline);
    sh.fragmentShader =
      'varying vec3 vFarR, vFarU, vFarB, vTreeTint;\nvarying vec4 vSides, vFarSky;\nvarying vec3 vThin;\nvarying float vPine;\nuniform sampler2D uFarN, uFarSun;\n' +
      DITHER_GLSL +
      sh.fragmentShader
        .replace('#include <lights_lambert_pars_fragment>', LIGHT_GLSL)
        // (the wind replaces map_fragment to make the leaves tremble)
        .replace('#include <map_fragment>', `  float tCut = 0.5, tPixel;
  const vec2 tTexels = vec2(3072.0, 2048.0);
  #include <map_fragment>
  // (fewer leaves: the gaps between them are wider)
  diffuseColor.a = max(0.0, diffuseColor.a - vThin.x * (1.0 - diffuseColor.a));
  tWidth = fwidth(diffuseColor.a);
  { vec2 a = dFdx(vMapUv) * tTexels, b = dFdy(vMapUv) * tTexels;
    tPixel = sqrt(max(dot(a, a), dot(b, b))) * tFine.x;
    tSoft = smoothstep(0.8, 2.2, tPixel); }
  tDense = 1.0;
  // (a whole tree: 1 at its corners, a hair less in some pixels between them)
  tShow = vShow > 0.999 ? 1.0 : vShow;
  // (a pine goes tuft by tuft, a hand to a foot wide and frayed, over all of the way; each one is there or not)
  if (vPine > 0.5 && tShow < 1.0) {
    vec2 at = vMapUv * tTexels / 13.0, i = floor(at), f = at - i;
    f = f * f * (3.0 - 2.0 * f);
    float n = mix(mix(treeDither(i), treeDither(i + vec2(1.0, 0.0)), f.x), mix(treeDither(i + vec2(0.0, 1.0)), treeDither(i + 1.0), f.x), f.y);
    tShow = step(clamp(1.35 * n - 0.175, 0.0, 1.0) * 0.8 + 0.2 * treeDither(floor(vMapUv * tTexels / 2.0)), tShow);
  }
  // (below its crown, its real trunk is there: not the one of the picture)
  if (vPine > 1.35 + 0.4 * treeDither(floor(vMapUv * tTexels / 2.0)) && fract(vMapUv.y * 2.0) < 0.316) tShow = 0.0;
  tLeaf = smoothstep(0.0, 0.25, (diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) / max(diffuseColor.g, 1e-3) + 0.05);
  tThin = leafThin(diffuseColor.rgb);`)
        // (the wood of the pines is orange, and shone through a whole hillside; no other wood is so red)
        .replace('#include <color_fragment>', '  diffuseColor.rgb *= mix(mix(vec3(1.0), vec3(0.50, 0.56, 0.66), smoothstep(1.55, 1.75, diffuseColor.r / max(diffuseColor.g, 1e-3))), vTreeTint, tLeaf);')
        .replace('#include <alphatest_fragment>', EDGE_GLSL)
        .replace('#include <normal_fragment_begin>', `  vec4 tSun = texture2D(uFarSun, vMapUv);
  tReal = 0.0;
  tShade = clamp(vFarSky.z, 0.0, 1.0) * vFarSky.w;
  tSeen = leafSeen(max(dot(tSun, vSides), 0.0)) * tShade;
  diffuseColor.rgb *= mix(vec3(1.0), leafTone(tThin, tSeen), tLeaf);
  if (vPine > 1.0) diffuseColor.rgb *= 1.0 + (vPine - 1.0) * 0.6 * (1.0 - tSeen);
  tOpen = clamp((vFarSky.x + vFarSky.y * dot(tSun, vec4(0.375))) * vFarSky.w, 0.0, 1.0);
  tOpen *= sqrt(tOpen);
  tSky = mix(mix(0.24, 0.33, tLeaf), 1.0, tOpen);
  // (small in the picture, a crown is round and nothing more: nothing to read)
  vec2 tn = vThin.yz;
  if (tPixel < 7.0) tn = mix(textureLod(uFarN, vMapUv, log2(max(tPixel, 1.0))).rg * 2.0 - 1.0, tn, smoothstep(4.0, 7.0, tPixel));
  vec3 normal = normalize(normalize(vFarR) * tn.x + normalize(vFarU) * tn.y + normalize(vFarB) * sqrt(max(0.03, 1.0 - dot(tn, tn))) + 1e-5);
  vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <lights_fragment_begin>', onlyBark)
        .replace('#include <lights_fragment_maps>', FILL_GLSL)
        .replace('#include <aomap_fragment>', SKY_GLSL);
  };
  m.customProgramCacheKey = () => 'tree-pictures4y';
  return seasoned(withCloudShadow(withWind(eachPass(m, near), 20, 0.34, 1.4, 'tp', { flutter: 0.0006, flutterAspect: 1.5 }), 'tp'), 'picture');
}

function pictureDepth(lib, near, outline) {
  const m = new THREE.MeshDepthMaterial({ map: lib.far, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, near, outline.uniforms);
    sh.vertexShader = pictureVertex(sh.vertexShader, true, outline);
    sh.fragmentShader = DITHER_GLSL + sh.fragmentShader.replace('#include <map_fragment>', '  if (treeDither(gl_FragCoord.xy) >= vShow) discard;\n  #include <map_fragment>');
  };
  m.customProgramCacheKey = () => 'tree-pictures4-depthd';
  return withWind(m, 20, 0.34, 1.4, 'tpd');
}

// ------------------------------------------------------------- the set ---
// Everything terrain.js needs in place of makeTrees(), or null when the
// assets are not loaded (keep the painted trees then).
//   kinds[k]   { name, group, width, height, low: height of its lowest leaves,
//              ref: mean colour (sRGB) of its foliage in the picture, for the
//              tint from the photo, m2: what its two meshes and its picture draw }
//   geos[k]    geometry of the distant picture of kind k; outline: all of them
//   material   and depth (customDepthMaterial): for all the pictures (treepool.js)
//   fine[k], light[k], fineMaterial, lightMaterial, meshDepth: near meshes
//              (k: of PLANTS, one for the two sides)
//   near, nearShade: the area of the meshes, and that of their shadows
//   roadGap(k, wide, tall): how far from the middle of the road the trunk of
//              a tree of kind k must stand, for its two scales
export function makeTreeSet({ antialias = true } = {}) {
  if (!LIB) return null;
  const zone = () => ({ uNear: { value: new THREE.Vector4(0, 0, -1, -1) }, uNearFade: { value: new THREE.Vector2(5, 9) }, uPine: { value: new THREE.Vector2(PINE.end, PINE.gone) }, uSamples: { value: 4 }, uLens: { value: 0 } });
  // the shadows have their own, smaller area: further away the pictures cast
  // them, for the price of two dozen points
  const near = zone(), nearShade = zone();
  const kinds = KINDS.map((k) => ({ ...LIB.info[k.far], ...k })), geos = kinds.map((k) => LIB.geos[k.far]), outline = outlines(geos);
  Object.assign(outline.uniforms, depths(geos, kinds));
  // (three.js draws in the order in which the materials were made: the meshes
  // first, for they hide a good part of the pictures)
  const fineMaterial = meshMaterial(LIB, 1, near, antialias), lightMaterial = meshMaterial(LIB, 0, near, antialias);
  return {
    kinds,
    near,
    nearShade,
    geos,
    outline,
    material: pictureMaterial(LIB, near, antialias, outline),
    depth: pictureDepth(LIB, nearShade, outline),
    fine: PLANTS.map((k) => LIB.geos[k.name + '_0']),
    light: PLANTS.map((k) => LIB.geos[k.name + '_1']),
    fineMaterial,
    lightMaterial,
    meshDepth: meshDepth(LIB, nearShade),
    // The camera at the side of the rider runs 5.5 m from the middle of the
    // road, 1.4 m above it: whatever has leaves lower than 3 m keeps them 1.5 m
    // away from it (a tree may be 24 % wider than its model, see treeShape). A
    // high crown may reach over the road, its trunk keeps away.
    roadGap(k, wide = 1, tall = wide) {
      const { width, low } = kinds[k];
      return low * tall < 3 ? 7 + width * 0.62 * wide : Math.max(7.5, 5.7 + width * 0.38 * wide);
    },
    // the geometries and the textures stay (LIB), for the next ride
    dispose() {
      for (const m of [this.material, this.depth, this.fineMaterial, this.lightMaterial, this.meshDepth]) m.dispose();
    },
  };
}

// ---------------------------------------------------------- near trees ---
// Draws the closest trees as meshes, for a given number of triangles and of
// pixels: the radii follow the number of trees in view (in a dense forest they
// shrink).
//   triangles: of all the meshes in view, at most
//   screens: how many times over their cards may cover the screen: what costs
//            the most on a small graphics card
//   r0, r1:  distances of the detailed and of the light meshes when the budget
//            allows them; least: r1 never goes under it
//   shade:   how many trees cast the shadow of their mesh, up to `rs` metres
const QUALITY = {
  low: { triangles: 70000, screens: 2.5, r0: 9, r1: 26, least: 12, shade: 0, rs: 20 },
  medium: { triangles: 170000, screens: 5, r0: 16, r1: 50, least: 14, shade: 40, rs: 34 },
  high: { triangles: 330000, screens: 12, r0: 25, r1: 80, least: 20, shade: 80, rs: 45 },
};
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
// (how the shader knows the trees that show their right side: a hair broader)
const TURNED = 1.0005;
const TINT = new THREE.Color();
const F = new THREE.Frustum();
const B = new THREE.Sphere();

// The area of the meshes: its middle and its two radii, with wide transitions,
// but the two must not meet. (long, most: how long the second one is, a share
// of what there is and in metres: the longer, the less a tree jumps)
function place(z, x, y, a, b, long = 0.95, most = 24) {
  z.uNear.value.set(x, y, a, b);
  z.uNearFade.value.set(Math.min(5, Math.max(0.5, a * 0.35)), Math.min(most, Math.max(1, (b - Math.max(0, a)) * long)));
}
// The share of a - b … a + b that is in the picture (p: its scale).
const inView = (a, b, p) => Math.max(0, Math.min(1, (a + b) * p) - Math.max(-1, (a - b) * p)) / (2 * b * p);

export class NearTrees {
  // quality: low, medium or high; ahead: the centre of the area is this far in
  // front of the camera; layer: the layer of the scene they are drawn in (the
  // one of the pictures); any number of QUALITY can be given too
  constructor(set, { shadows = true, quality = shadows ? 'medium' : 'low', ahead = 7, layer = 0, ...more } = {}) {
    const q = { ...(QUALITY[quality] || QUALITY.medium), ...more };
    const { triangles, screens, r0, r1, least, shade, rs } = q;
    Object.assign(this, { set, shadows, triangles, screens, shade, least, r: [r0, r1, rs], ahead });
    this.all = { triangles, screens, shade, r: [r0, r1, rs] };
    this.group = new THREE.Group();
    this.group.name = 'near trees';
    this.tiles = new Map();
    this.radius = [r0, r1, rs];
    this.frame = 1; // (a tree not seen yet has `last` 0)
    this.sent = 0; // the frame when the pictures were last sent for _turn
    this.found = [];
    this.pool = []; // the entries of `found`, used again at each frame
    this.time = 0;
    this.pine = quality === 'high' ? PINE.end : 1; // (with all its meshes, in medium, its crown would be a dark ball; in low they end near enough)
    this.snow = 0; // (how much of it lies there, see _sink in downpour.js)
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
    this.meshes = [PLANTS.map(cap(0)), PLANTS.map(cap(1))];
    for (const m of this.meshes.flat()) m.receiveShadow = shadows;
    this.shades = !shadows || !shade ? [] : PLANTS.map((k, i) => {
      const m = mesh(k, i, 1, shade * 2 + 8);
      m.name = k.name + ' shadow';
      m.castShadow = true;
      m.customDepthMaterial = set.meshDepth;
      m.layers.set(LAYER_SHADE);
      m.layers.enable(LAYER_SHADE_FAR);
      return m;
    });
    this.every = [...this.meshes.flat(), ...this.shades];
    this.others = null; // (kinds that only exist out of the summer: see wear)
    this._more = (i, lod) => mesh(PLANTS[i], i, lod === 2 ? 1 : lod, lod === 2 ? shade * 2 + 8 : Math.ceil((2 * triangles) / this.tris[lod][i]) + 8);
    this.want = [r0, r1, rs]; // where the radii are going
    this.sharp = 1; // share of the radii for the size of the picture
  }

  // Another season. shape(geometry, kind): the mesh of this kind then, or null (seasonMesh in
  // seasontrees.js); some: the kinds of the second pictures that may have one of their own.
  wear(shape, some) {
    const { set } = this, old = (this._kept ??= {}), all = [...this.meshes, this.shades], base = (lod, i) => (lod ? set.light : set.fine)[i];
    all.forEach((list, lod) => list.forEach((m, i) => (m.geometry = shape(base(lod, i), i) || base(lod, i))));
    this.others = null;
    for (const k of some) {
      const i = k % SIDES, own = all.map((list, lod) => list.length && shape(base(lod, i), k));
      if (!own[0] || own[0] === this.meshes[0][i].geometry) continue;
      const list = old[k] || own.map((g, lod) => {
        if (!g) return null;
        const m = this._more(i, lod), like = all[lod][i];
        m.receiveShadow = like.receiveShadow;
        m.castShadow = like.castShadow;
        m.customDepthMaterial = like.customDepthMaterial;
        m.layers.mask = like.layers.mask;
        this.every.push(m);
        return m;
      });
      list.forEach((m, lod) => m && (m.geometry = own[lod]));
      (this.others ??= {})[k] = old[k] = list;
    }
  }

  // The trees of a tile (the very ones of its pictures: see treepool.js).
  // side: 1 or -1, the picture of the tree when it became a mesh.
  addTile(key, { cx, cz, n, data, cells, r }) {
    this.tiles.set(key, { cx, cz, data, cells, r, yaw: new Float32Array(n), last: new Uint32Array(n), side: new Int8Array(n), turned: new Uint32Array(n) });
  }

  removeTile(key) {
    this.tiles.delete(key);
  }

  // Only a share k of all this (0 to 1), for a graphics card that is too slow.
  thin(k) {
    const { triangles, screens = Infinity, shade, r } = this.all; // (film.js has numbers of its own)
    this.triangles = triangles * k;
    this.screens = screens * k;
    this.shade = Math.round(shade * k);
    this.r = r.map((d) => d * (0.3 + 0.7 * k));
  }

  // Once per frame, after the camera has moved and before the scene (or its
  // mirror in a lake) is drawn.
  update(camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements, v = camera.matrixWorldInverse.elements, pr = camera.projectionMatrix.elements;
    let dx = -e[8], dz = -e[10];
    const dl = Math.hypot(dx, dz);
    // in front of the camera; under it when it looks down
    dx *= this.ahead / Math.max(dl, 0.35);
    dz *= this.ahead / Math.max(dl, 0.35);
    const fx = e[12] + dx, fz = e[14] + dz;
    F.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const { found, pool } = this;
    found.length = 0;
    // (as far as the meshes still go: after thin() the radii take a moment to
    // shrink, and the pictures wait for them)
    const R = Math.max(this.r[1], this.radius[1]) + 2;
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
          f.p = f.k % SIDES;
          const { width, height } = this.set.kinds[f.k], wide = T[o + 3], h = T[o + 4] * height;
          const p = B.center.set(T[o] + t.cx, T[o + 1] + h * 0.5, T[o + 2] + t.cz);
          B.radius = Math.max(Math.abs(wide) * width, h) * 0.62;
          f.seen = F.intersectsSphere(B);
          // how many screens a square metre of its cards covers: half of them
          // face the camera, and only a part of the tree is in the picture
          f.a = 0;
          if (f.seen) {
            const w = Math.max(3, -(v[2] * p.x + v[6] * p.y + v[10] * p.z + v[14])), s = B.radius * 0.8 / w;
            f.a = (0.5 * wide * wide * pr[0] * pr[5]) / (4 * w * w) * inView((v[0] * p.x + v[4] * p.y + v[8] * p.z + v[12]) / w, s, pr[0]) * inView((v[1] * p.x + v[5] * p.y + v[9] * p.z + v[13]) / w, s, pr[5]);
          }
          found.push(f);
        }
      }
    }
    found.sort((a, b) => a.d - b.d);

    // the camera of the drone is high above the feet of the trees around it,
    // and it looks down (a road above a slope has the first, never both)
    let foot = 0, n = 0;
    for (const f of found) {
      if (n >= 12 || f.d > 30) break;
      foot += f.t.data[f.i * TREE + 1];
      n++;
    }
    const step01 = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
    this.set.near.uLens.value = n ? step01(9, 13, e[13] - foot / n) * step01(0.30, 0.42, e[9]) : 0;

    // how far the budget goes: at most two thirds of it for the detailed ones
    const { want } = this, { kinds } = this.set;
    // (a picture of few pixels, enlarged for the screen, shows less of a tree:
    // it can do without its mesh sooner)
    const sharp = drawn ? Math.min(1, Math.max(0.55, drawn / 1000)) : this.sharp;
    this.sharp = sharp;
    drawn = 0;
    for (let l = 0; l < 3; l++) want[l] = this.r[l] * (l < 2 ? sharp : 1);
    if (found.length > this.shade) want[2] = Math.min(want[2], found[this.shade].d);
    let sum = 0, over = 0;
    for (const f of found) {
      if (!f.seen) continue;
      const k = f.p, [m0, m1] = kinds[k].m2;
      if (f.d < want[0] && (sum + this.tris[0][k] > this.triangles * 0.67 || over + f.a * m0 > this.screens * 0.6)) want[0] = f.d;
      const lod = f.d < want[0] ? 0 : 1;
      sum += this.tris[lod][k];
      over += f.a * (lod ? m1 : m0);
      if (sum > this.triangles || over > this.screens) {
        want[1] = Math.min(want[1], Math.max(this.least, f.d));
        break;
      }
    }
    this.cost = { triangles: sum, screens: over };
    // the radii move smoothly, faster to shrink than to grow; at once when the
    // view jumps to another place
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, now - this.time));
    const u = this.set.near.uNear.value;
    const jump = this.time === 0 || Math.hypot(u.x - fx, u.y - fz) > 30;
    this.time = now;
    const { radius } = this;
    for (let l = 0; l < 3; l++) radius[l] = jump ? want[l] : radius[l] + Math.max(-14 * dt, Math.min(5 * dt, want[l] - radius[l]));
    const r1 = radius[1], rs = radius[2], a0 = Math.min(radius[0], r1);
    place(this.set.near, fx, fz, a0, r1);
    place(this.set.nearShade, fx, fz, -1000, this.shades.length ? rs : -1, 0.6, 14);
    // both: from here on, both meshes; hidden: no pictures yet, nor (free) in
    // the shadow maps
    const both = a0 - this.set.near.uNearFade.value.x, hidden = r1 - this.set.near.uNearFade.value.y, free = this.shades.length ? rs - this.set.nearShade.uNearFade.value.y : 1e9;
    let stale = false;
    const snow = Math.min(1, this.snow / 0.3), pineEnd = this.pine + (1 - this.pine) * snow;
    this.set.near.uPine.value.x = pineEnd;

    const [fine, light] = this.meshes;
    for (const m of this.every) m.userData.n = 0;
    for (const f of found) {
      if (f.d >= Math.max(r1, this.shades.length ? rs : 0)) break;
      const { t, i, p: k } = f, T = t.data, o = i * TREE;
      const x = T[o] + t.cx, z = T[o + 2] + t.cz, ex = e[12] - x, ez = e[14] - z;
      // a tree appears with the side that its picture shows turned to the
      // camera, and keeps that angle for as long as it is a mesh
      if (t.last[i] !== this.frame - 1) {
        t.yaw[i] = Math.atan2(ex, ez);
        t.side[i] = T[o + 3] < 0 ? -1 : 1;
      }
      t.last[i] = this.frame;
      const pine = f.p === 1 && pineEnd < 0.99, gone = pine ? r1 * PINE.gone : hidden;
      if (f.d < Math.min(gone, free)) this._turn(t, i, ex * Math.sin(t.yaw[i]) + ez * Math.cos(t.yaw[i]) < 0 ? -t.side[i] : t.side[i]);
      else if (f.seen && f.d > gone - 3 && t.turned[i] > this.sent) stale = true;
      const mesh = f.seen && f.d < r1, shade = this.shades.length && f.d < rs;
      if (!mesh && !shade) continue;
      // (mirrored like its picture was: see pictureVertex)
      // (the picture of its right side: a quarter turn, and it is z that goes across)
      const w = Math.abs(T[o + 3]), m = w * t.side[i], turned = f.k >= SIDES;
      f.m.compose(P.set(x - fx, T[o + 1], z - fz), Q.setFromAxisAngle(Y, turned ? t.yaw[i] - Math.PI / 2 : t.yaw[i]), turned ? S.set(w, T[o + 4], m * TURNED) : S.set(m, T[o + 4], w));
      const own = this.others && this.others[f.k];
      if (mesh && f.d < a0) this._put(own ? own[0] : fine[k], f);
      if (mesh && f.d >= both) this._put(own ? own[1] : light[k], f);
      if (shade) this._put(own ? own[2] : this.shades[k], f);
    }
    // instances are placed around the centre: no loss of precision far away
    this.group.position.set(fx, 0, fz);
    this.group.updateMatrixWorld(true);
    for (const m of this.every) {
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
    if (stale) this.sent = this.frame;
    return stale;
  }

  // A tree that the camera has passed shows its back. While its picture is
  // hidden it is turned round in the numbers that treepool.js draws from: the
  // back of a tree has the outline of its front, mirrored, so that the mesh
  // gives way to the picture of the same tree.
  _turn(t, i, side) {
    const o = i * TREE + 3;
    if (t.data[o] < 0 === side < 0) return;
    t.data[o] = -t.data[o];
    t.turned[i] = this.frame;
  }

  _put(mesh, f) {
    const n = mesh.userData.n;
    if (n >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(n, f.m);
    tintOf(f.t.data[f.i * TREE + 5], TINT);
    if (KINDS[f.k].group === 'conifer') TINT.setRGB(TINT.r * NEEDLES[0], TINT.g * NEEDLES[1], TINT.b * NEEDLES[2]);
    mesh.setColorAt(n, TINT);
    mesh.userData.n++;
  }

  dispose() {
    for (const m of this.every) m.dispose();
    this.group.clear();
    this.tiles.clear();
  }
}
