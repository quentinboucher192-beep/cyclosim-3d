// What stands out of the fronts of the buildings, in real volume: balconies
// (concrete and iron or glass, stone and wrought iron, or the wood of the
// mountains), the fronts of the shops (shops.js), their awnings and hanging
// signs, geraniums on the sills. Two meshes per tile: the solid pieces, which
// cast shadows, and the pieces with holes in them (railings, boards, leaves).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { mulberry32 } from './noise.js';
import { onceSent } from './sent.js';
import { pack } from './packed.js';
import { photoLevel } from './photomats.js';
import { SUN_DIR } from './light.js';
import { Numbers } from './numbers.js';
import { plantShapes } from './blooms.js';
import { plantsOf, fromAfar, Garden } from './flowers.js';

// kinds of surface: what the shaders paint on them
export const CONCRETE = 0, WOOD = 1, IRON = 2, STRIPES = 3, CANVAS = 4, PAINT = 5;
const BARS = 0, WROUGHT = 1, BOARDS = 2, FLOWERS = 3, PANEL = 4, SCROLLS = 5, PETUNIAS = 6, IVY = 7, SIGNS = 8, GLASS = 9, VALANCE = 10; // (VALANCE + 1: striped)

const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const IRONS = [C(0.17, 0.18, 0.19), C(0.13, 0.14, 0.14), C(0.2, 0.24, 0.22), C(0.75, 0.75, 0.73)];
const SLABS = [C(0.76, 0.74, 0.7), C(0.7, 0.68, 0.64), C(0.8, 0.77, 0.71)];
const STONES = [C(0.78, 0.74, 0.66), C(0.72, 0.69, 0.62)];
const WOODS = [C(0.46, 0.31, 0.2), C(0.53, 0.38, 0.25), C(0.39, 0.27, 0.18), C(0.58, 0.49, 0.39)];
const AWNINGS = [C(0.47, 0.16, 0.15), C(0.2, 0.31, 0.24), C(0.19, 0.25, 0.36), C(0.72, 0.6, 0.38), C(0.5, 0.29, 0.17), C(0.42, 0.43, 0.42), C(0.36, 0.17, 0.2)];
const PANELS = [C(0.62, 0.5, 0.33), C(0.45, 0.52, 0.55), C(0.66, 0.65, 0.61), C(0.42, 0.5, 0.42)];
const GREY = C(0.75, 0.75, 0.73);

const NOISE = `
float frH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float frN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(frH(i), frH(i + vec2(1.0, 0.0)), f.x), mix(frH(i + vec2(0.0, 1.0)), frH(i + vec2(1.0)), f.x), f.y);
}
`;
// aKind: the kind of surface; how far the point is from the edge of the shadow
// of what stands above it (cm, for the qualities without a shadow map)
const VERT_HEAD = 'attribute vec2 aKind;\nvarying vec2 vKind;\nvarying vec2 vM;\nvarying vec3 vAt;\n';
const FRAG_HEAD = 'varying vec2 vKind;\nvarying vec2 vM;\nvarying vec3 vAt;\n';
const vert = (src) => VERT_HEAD + src.replace('#include <project_vertex>', '#include <project_vertex>\n  vKind = vec2(aKind.x, aKind.y * 0.01);\n  vM = uv;\n  vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
const OWN_SHADE = '#include <lights_fragment_end>\n#ifndef USE_SHADOWMAP\n  reflectedLight.directDiffuse *= smoothstep(-0.012, 0.012, vKind.y);\n#endif';
// what faces down is lit by the street, and a street is grey
const FROM_BELOW = `
  {
    const vec3 lum = vec3(0.3, 0.55, 0.15);
    float down = clamp(-inverseTransformDirection(normal, viewMatrix).y, 0.0, 1.0);
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, dot(reflectedLight.indirectDiffuse, lum) * diffuseColor.rgb / max(dot(diffuseColor.rgb, lum), 1e-3), down);
  }`;

// ---- the pictures: the grain of stone, wood and canvas; railings, boards and
// flowers one above the other (colour x how much is filled, on the right how
// much), each one a layer. (flowers.webp: those of the flowers, 3 to 5)
const LAYERS = 8, LW = 512, LH = 256;
let grain = null;
function grainTex() {
  if (grain) return grain;
  grain = new THREE.TextureLoader().load('assets/materials/rooms/grain.webp');
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.anisotropy = photoLevel().aniso;
  return grain;
}
// (one for each 3D scene: its copy in the page is dropped once sent)
function cutTex() {
  // (until it is there: iron half seen through, solid boards, no flowers)
  const cut = new THREE.DataArrayTexture(new Uint8Array([90, 90, 255, 0, 0, 0, 0, 0].flatMap((a) => [a * 0.5, a * 0.5, a * 0.5, a])), 1, 1, LAYERS);
  cut.wrapS = THREE.RepeatWrapping;
  cut.magFilter = THREE.LinearFilter;
  cut.minFilter = THREE.LinearMipmapLinearFilter;
  cut.generateMipmaps = true;
  cut.colorSpace = THREE.SRGBColorSpace;
  cut.needsUpdate = true;
  cut.anisotropy = photoLevel().aniso;
  const picture = (name) => new THREE.ImageLoader().loadAsync(`assets/materials/rooms/${name}.webp`);
  Promise.all([picture('cut'), picture('flowers')]).then(([im, plants]) => {
    const c = document.createElement('canvas');
    c.width = LW * 2;
    c.height = LH;
    const g = c.getContext('2d', { willReadFrequently: true }), out = new Uint8Array(LW * LH * LAYERS * 4);
    for (let k = 0; k < LAYERS; k++) {
      const own = k > 2 && k < 6;
      g.drawImage(own ? plants : im, 0, (own ? k - 3 : k) * LH, LW * 2, LH, 0, 0, LW * 2, LH);
      const d = g.getImageData(0, 0, LW * 2, LH).data;
      for (let y = 0; y < LH; y++) for (let x = 0; x < LW; x++) {
        const i = (y * LW * 2 + x) * 4, o = ((k * LH + LH - 1 - y) * LW + x) * 4;
        out[o] = d[i];
        out[o + 1] = d[i + 1];
        out[o + 2] = d[i + 2];
        out[o + 3] = d[i + LW * 4];
      }
    }
    cut.dispose(); // (another size: the texture is created again)
    cut.image = { data: out, width: LW, height: LH, depth: LAYERS };
    cut.needsUpdate = true;
    pack(onceSent(cut), 'both');
  }).catch((e) => console.warn('front pictures', e && e.message));
  return cut;
}

// ---- the solid pieces
function solidMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGrain = { value: grainTex() };
    sh.vertexShader = vert(sh.vertexShader);
    sh.fragmentShader =
      'uniform sampler2D uGrain; // stone, wood, canvas (0.5: as it is)\n' + FRAG_HEAD + NOISE +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float kd = vKind.x;
  vec3 g = texture2D(uGrain, vM * (kd < 0.5 ? vec2(0.6) : kd < 1.5 ? vec2(0.8, 1.1) : kd < 4.5 ? vec2(1.7) : vec2(0.8))).rgb * 2.0;
  if (g.r < 0.02) g = vec3(1.0); // (not loaded)
  float px = max(fwidth(vM.x), 1e-4), old = frN(vAt.xz * 1.3 + vAt.y * 0.7);
  if (kd < 0.5) {
    // concrete, stone: its grain, the drips under the edge
    diffuseColor.rgb *= g.r * (0.86 + 0.18 * old) * (1.0 - 0.3 * smoothstep(0.55, 0.95, frN(vec2(vM.x * 5.0, 3.0))) * (0.4 + 0.6 * old));
  } else if (kd < 1.5) {
    // wood: along its length
    diffuseColor.rgb *= mix(1.0, g.g, 1.2) * (0.85 + 0.25 * old);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.25 * old);
  } else if (kd < 2.5) {
    diffuseColor.rgb *= mix(1.0, g.b, 0.5) * (0.88 + 0.15 * old);
  } else if (kd < 4.5) {
    // canvas: two colours or one, faded by the sun, dark along the folds
    if (kd < 3.5) {
      float w = 0.17, d = abs(fract(vM.x / (2.0 * w)) - 0.5) * 2.0 * w - 0.5 * w;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.59, 0.51), mix(smoothstep(-0.5, 0.5, d / px), 0.5, smoothstep(0.4, 1.2, px / w)));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))) * vec3(1.05, 1.0, 0.92), 0.2 + 0.15 * old);
    diffuseColor.rgb *= mix(1.0, g.b, 0.7) * (0.8 + 0.25 * old) * (0.95 + 0.07 * sin(vM.x * 4.9));
  } else {
    // painted wood: its grain under the paint, a few chips
    diffuseColor.rgb *= mix(1.0, g.g, 0.45) * (0.86 + 0.16 * old);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.165, 0.12), 0.7 * smoothstep(1.52, 1.7, g.b) * smoothstep(0.45, 0.75, old));
  }
}`
      ).replace('#include <lights_fragment_end>', OWN_SHADE + FROM_BELOW);
  };
  m.customProgramCacheKey = () => 'front-solid2';
  return withCloudShadow(m, 'frs');
}

// ---- the pieces with holes: how much of the pixel they fill
const HOLES = `
uniform mediump sampler2DArray uCut;
float frFill(vec2 m, vec2 px, float kind, inout vec3 col) {
  // (a picture: metres it is long and high, its layer; colour of its own, or that of the piece)
  vec4 of = kind < 1.5 ? vec4(1.04, 0.92, 0.0, 0.0) : kind < 2.5 ? vec4(1.2, 0.92, 2.0, 0.0) : kind < 3.5 ? vec4(1.2, 0.48, 3.0, 1.0) : kind < 5.5 ? vec4(1.04, 0.92, 1.0, 0.0) : kind < 6.5 ? vec4(1.2, 0.48, 4.0, 1.0) : kind < 7.5 ? vec4(1.2, 0.48, 5.0, 1.0) : vec4(1.0, 1.0, 6.0, 0.0);
  vec4 t = texture(uCut, vec3(m.x / of.x, clamp(m.y / of.y, 0.004, 0.996), of.z), uFine.y);
  if (kind < 0.5) {
    // bars; a little further one in two, twice as wide: never thinner than a pixel
    float t = clamp(px.x / 0.014 - 1.0, 0.0, 1.0), d = abs(fract(m.x / 0.22) - 0.5) * 0.22;
    vec2 w = 0.016 * vec2(1.0 + t, 1.0 - t), a = clamp((0.5 * w - vec2(d, 0.11 - d)) / px.x + 0.5, 0.0, 1.0) * min(vec2(1.0), w / px.x);
    return mix(max(a.x, a.y), 0.145, smoothstep(0.3, 0.8, px.x / 0.11));
  }
  if (kind > 9.5) {
    // the edge of an awning, in scallops
    float w = 0.17, e = abs(fract(m.x / w) - 0.5) * 2.0;
    if (kind > 10.5) col = mix(col, vec3(0.5, 0.475, 0.41), mix(step(0.5, fract(m.x / (2.0 * w) + 0.25)), 0.5, smoothstep(0.4, 1.2, px.x / w)));
    return clamp((m.y - 0.045 * e * e) / px.y + 0.5, 0.0, 1.0);
  }
  if (kind > 8.5) {
    // glass in its frame: the sky in it, more of it from the side
    float c = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), f = 1.0 - c, f2 = f * f, e = smoothstep(0.03, 0.03 - px.y, m.y) + smoothstep(0.9, 0.9 + px.y, m.y);
    col = mix(col * 0.42, vec3(0.42, 0.52, 0.55), clamp(0.3 + f2, 0.0, 1.0));
    return clamp(0.42 + 0.58 * f2 * f + e, 0.0, 1.0);
  }
  if (kind > 3.5 && kind < 4.5) {
    // a sheet of painted metal in its frame, a gap at its foot
    col *= 0.9 + 0.2 * frN(m * vec2(3.0, 6.0));
    return clamp((m.y - 0.06) / px.y + 0.5, 0.0, 1.0);
  }
  vec3 c = t.rgb / max(t.a, 0.02);
  col = of.w > 0.5 ? c : col * c * 2.2;
  return t.a;
}
`;
const KEEP_ALPHA = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
function cutMaterial(antialias, cut) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCut = { value: cut };
    sh.vertexShader = vert(sh.vertexShader);
    sh.fragmentShader =
      FRAG_HEAD + NOISE + sh.fragmentShader.replace('void main() {', HOLES + 'void main() {').replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 px = max(fwidth(vM), vec2(1e-5));
  float kd = floor(vKind.x + 0.5), a = frFill(vM, px, kd, diffuseColor.rgb), least = ${antialias ? '0.03' : '0.4'};
  if (uFine.w > 0.5) {
    // (the pictures are put together: sharp edges as long as the pattern can be
    // told, further away a grain; glass: one point in two, in turn)
    float wide = kd < 0.5 ? 0.024 : kd > 1.5 && kd < 4.5 || kd > 5.5 && kd < 7.5 || kd > 9.5 ? 0.032 : 0.017;
    least = kd == 9.0 ? 0.25 + 0.5 * mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y) + floor(uFine.z / 5.588238 + 0.5), 2.0)
      : mix(0.5, fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFine.z, vec2(0.06711056, 0.00583715)))), smoothstep(1.0, 2.0, max(px.x, px.y) / wide));
  }
  if (a < least) discard;${antialias ? '\n  diffuseColor.a = a;' : ''}
}`
      ).replace('#include <lights_fragment_end>', OWN_SHADE);
  };
  m.customProgramCacheKey = () => 'front-cut2' + (antialias ? 1 : 0);
  return withCloudShadow(m, 'frc' + (antialias ? 1 : 0));
}

// the shadow of the pieces with holes: boards and flowers, not thin bars
function cutDepth() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 aKind;\nvarying float vKind;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vKind = aKind.x;');
    sh.fragmentShader = 'varying float vKind;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'if (vKind < 1.5 || (vKind > 4.5 && vKind < 5.5) || (vKind > 8.5 && vKind < 9.5)) discard;\n#include <map_fragment>');
  };
  m.customProgramCacheKey = () => 'front-cut-depth2';
  return m;
}

// The shade the balconies throw on their wall, for the qualities without a
// shadow map (in the shader of the facades: p: where, k: how much the light
// goes along and up for a metre out of the wall; ends: of the wall; the sizes:
// dressFront in buildings.js).
export const DECK_SHADE = `
float fcDeck(vec2 p, vec2 k, int lay, float eaves, vec2 ends) {
  bool one = uFStyle.x < 6.5 && uFStyle.y > 11.5 && FC_DECK < 0.0 && lay == 0; // (concrete: a slab for each window)
  float D = FC_DECK > 0.0 ? FC_DECK : one ? 1.05 : 0.8, lit = 1.0;
  for (int i = 0; i < 2; i++) {
    // the slab over the point, then the railing of the one it stands on
    float f = floor((p.y - 0.18) / uFStyle.w) + float(1 - i), y = f * uFStyle.w + 0.18;
    if (f < 0.5 || y + 2.4 > eaves) continue;
#ifdef FC_ONCE
    if (f > float(FC_NF) - 0.5) continue;
#endif
    // (how far out the light of the sun passes under the slab)
    float s = i == 0 ? max(y - 0.17 - p.y, 0.0) / max(k.y, 0.05) : D, x = p.x + k.x * min(s, D), w = mod(floor(x / uFStyle.z), float(FC_NB));
    int row = (lay * FC_NF + int(mod(f, float(FC_NF)))) * FC_NB;
    float on = one ? step(15.5, uWinB[row + int(w)].w) * smoothstep(1.32, 1.28, abs(fract(x / uFStyle.z) - 0.5) * uFStyle.z) : step(15.5, max(uWinB[row].w, uWinB[row + 1].w));
    on *= step(ends.x + 0.1, x) * step(x, ends.y - 0.1);
    lit *= 1.0 - on * (i == 0 ? smoothstep(D + 0.02, D - 0.02, s) : (FC_DECK > 0.0 ? 0.8 : 0.3) * smoothstep(0.02, -0.02, p.y + k.y * D - y - 0.95));
  }
  return lit;
}
`;

export function makeFrontMaterials(antialias) {
  const picture = cutTex();
  plantShapes(); // (now, not at the first box: it takes a while)
  return { solid: solidMaterial(), cut: cutMaterial(antialias, picture), depth: cutDepth(), picture, plants: [] }; // (plants: shapes of flowers.js no tile needs now)
}
export function disposeFrontMaterials(m) {
  for (const k of ['solid', 'cut', 'depth', 'picture']) m[k].dispose();
  for (const p of m.plants) p.geometry.dispose();
}

// how near (m) the small pieces are drawn: beads, hand rails, brackets...
const NEAR = { low: 70, medium: 110, high: 160 };

class Pieces {
  constructor() {
    this.p = new Numbers(Float32Array);
    this.n = new Numbers(Int8Array);
    this.uv = new Numbers(Float32Array);
    this.c = new Numbers(Uint16Array);
    this.k = new Numbers(Int16Array);
    this.small = false; // what comes now is only seen from near
    this.order = [[], []];
  }
  // a, b, c, d in turn around it ([x, y, z, distance to the edge of a shadow]),
  // facing n; uv in metres; f: how light each of its corners is
  quad(a, b, c, d, n, ua, ub, uc, ud, col, kind, f = null) {
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = d[0] - a[0], fy = d[1] - a[1], fz = d[2] - a[2];
    let q = f || ONES;
    if ((ey * fz - ez * fy) * n[0] + (ez * fx - ex * fz) * n[1] + (ex * fy - ey * fx) * n[2] < 0) {
      [b, d] = [d, b];
      [ub, ud] = [ud, ub];
      q = [q[0], q[3], q[2], q[1]];
    }
    this.order[this.small ? 1 : 0].push(this.p.n / 3);
    const o = this.p.room(12), o2 = this.uv.room(8), o4 = this.n.room(16), ok = this.k.room(8);
    this.c.room(12);
    const P = this.p.a, U = this.uv.a, N = this.n.a, C = this.c.a, K = this.k.a;
    for (let i = 0; i < 4; i++) {
      const v = i ? (i > 1 ? (i > 2 ? d : c) : b) : a, u = i ? (i > 1 ? (i > 2 ? ud : uc) : ub) : ua, s = o + i * 3, w = o4 + i * 4, e = q[i] * 65535;
      P[s] = v[0];
      P[s + 1] = v[1];
      P[s + 2] = v[2];
      U[o2 + i * 2] = u[0];
      U[o2 + i * 2 + 1] = u[1];
      N[w] = n[0] * 127;
      N[w + 1] = n[1] * 127;
      N[w + 2] = n[2] * 127;
      N[w + 3] = 0;
      C[s] = Math.min(65535, col.r * e);
      C[s + 1] = Math.min(65535, col.g * e);
      C[s + 2] = Math.min(65535, col.b * e);
      K[ok + i * 2] = kind;
      K[ok + i * 2 + 1] = v.length > 3 ? Math.max(-9000, Math.min(9000, v[3] * 100)) : 100;
    }
  }
  // four corners in turn, seen from where they face: each has its place, the way
  // it faces and its place in the picture. Returns the first one.
  card(corners, kind) {
    const first = this.p.n / 3;
    this.order[this.small ? 1 : 0].push(first);
    const o = this.p.room(12), o2 = this.uv.room(8), o4 = this.n.room(16), o3 = this.c.room(12), ok = this.k.room(8);
    corners.forEach(([p, n, u, v, lit], i) => {
      this.p.a.set(p, o + i * 3);
      this.uv.a.set([u, v], o2 + i * 2);
      this.n.a.set([n[0] * 127, n[1] * 127, n[2] * 127, 0], o4 + i * 4);
      this.c.a.fill(65535, o3 + i * 3, o3 + i * 3 + 3);
      this.k.a.set([kind, lit], ok + i * 2);
    });
    return first;
  }
  // (a job)
  *mesh(mat) {
    if (!this.p.n) return null;
    const g = new THREE.BufferGeometry(), n = this.p.n / 3, I = new (n > 65535 ? Uint32Array : Uint16Array)((n / 4) * 6);
    let i = 0;
    for (const o of this.order) for (const v of o) {
      I[i++] = v;
      I[i++] = v + 1;
      I[i++] = v + 2;
      I[i++] = v;
      I[i++] = v + 2;
      I[i++] = v + 3;
    }
    yield;
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.setAttribute('position', new THREE.BufferAttribute(this.p.all(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.all(), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.all(), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.all(), 3, true));
    g.setAttribute('aKind', new THREE.BufferAttribute(this.k.all(), 2));
    yield;
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat), main = this.order[0].length * 6, near = photoLevel().relief ? (photoLevel().lite ? NEAR.medium : NEAR.high) : NEAR.low;
    // (the small pieces come last: left out from afar, and of the shadows)
    m.onBeforeRender = (r, scene, camera) => {
      AT.copy(g.boundingSphere.center).applyMatrix4(m.matrixWorld);
      EYE.setFromMatrixPosition(camera.matrixWorld);
      g.setDrawRange(0, AT.distanceTo(EYE) - g.boundingSphere.radius < near ? Infinity : main);
    };
    m.onBeforeShadow = () => g.setDrawRange(0, main);
    return m;
  }
}
const AT = new THREE.Vector3(), EYE = new THREE.Vector3();
const ONES = [1, 1, 1, 1];

const TONE = new THREE.Color();
export const shade = (c, k) => TONE.copy(c).multiplyScalar(k).clone();

/** What stands out of the walls of one tile. */
export class Fronts {
  constructor() {
    this.solid = new Pieces();
    this.cut = new Pieces();
    this.lite = false; // (a building far from the road: the main pieces only)
    this.under = null; // what is above, and shades: { o: how far out, y: its lower edge }
    this.plants = []; // (flowers.js)
  }

  // The wall to work on, from (ax, az) to (bx, bz), n: outwards.
  on(ax, az, bx, bz, n) {
    const len = Math.hypot(bx - ax, bz - az), sun = SUN_DIR.x * n[0] + SUN_DIR.z * n[2];
    // (rise: how much higher the light of the sun is, a metre further out)
    this.w = { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, n, len, rise: sun > 0.05 ? SUN_DIR.y / sun : 0 };
    this.under = null;
    return this;
  }
  // t: along the wall (m), o: out of it, y: height
  at(t, o, y) {
    const w = this.w, u = this.under;
    return [w.ax + w.dx * t + w.n[0] * o, y, w.az + w.dz * t + w.n[2] * o, !w.rise ? -1 : u ? u.y - y - (u.o - o) * w.rise : 1];
  }
  // a box standing out of the wall; faces: which ones are seen (front, left,
  // right, top, below, k: back)
  box(t0, t1, o0, o1, y0, y1, col, kind, faces = 'flrtb', ao = null) {
    const S = this.solid, P = (t, o, y) => this.at(t, o, y), { dx, dz, n } = this.w, tall = y1 - y0 > t1 - t0;
    // (the grain runs along its length)
    const U = tall ? (a, y) => [y, a] : (a, y) => [a, y];
    for (const f of faces) {
      if (f === 'f') S.quad(P(t0, o1, y0), P(t1, o1, y0), P(t1, o1, y1), P(t0, o1, y1), n, U(t0, y0), U(t1, y0), U(t1, y1), U(t0, y1), col, kind, ao);
      else if (f === 'l') S.quad(P(t0, o0, y0), P(t0, o1, y0), P(t0, o1, y1), P(t0, o0, y1), [-dx, 0, -dz], U(o0, y0), U(o1, y0), U(o1, y1), U(o0, y1), col, kind, SIDE);
      else if (f === 'r') S.quad(P(t1, o0, y0), P(t1, o1, y0), P(t1, o1, y1), P(t1, o0, y1), [dx, 0, dz], U(o0, y0), U(o1, y0), U(o1, y1), U(o0, y1), col, kind, SIDE);
      else if (f === 't') S.quad(P(t0, o0, y1), P(t1, o0, y1), P(t1, o1, y1), P(t0, o1, y1), [0, 1, 0], [t0, o0], [t1, o0], [t1, o1], [t0, o1], col, kind);
      else if (f === 'b') S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o1, y0), P(t0, o1, y0), [0, -1, 0], [t0, o0], [t1, o0], [t1, o1], [t0, o1], col, kind, BELOW);
      else S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o0, y1), P(t0, o0, y1), [-n[0], 0, -n[2]], U(t0, y0), U(t1, y0), U(t1, y1), U(t0, y1), col, kind);
    }
  }
  // what follows is only seen from near (or no longer)
  small(on) {
    this.solid.small = this.cut.small = on;
  }
  // a face at a slant, from its lower edge (o0, y0) to its upper one (o1, y1);
  // ends: closed on the left, on the right
  slope(t0, t1, o0, y0, o1, y1, col, kind, ends = '', ao = null) {
    const S = this.solid, P = (t, o, y) => this.at(t, o, y), { dx, dz, n } = this.w, l = Math.hypot(o1 - o0, y1 - y0) || 1, no = (y1 - y0) / l, ny = -(o1 - o0) / l;
    S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o1, y1), P(t0, o1, y1), [n[0] * no, ny, n[2] * no], [t0, 0], [t1, 0], [t1, l], [t0, l], col, kind, ao);
    for (const f of ends) {
      const t = f === 'l' ? t0 : t1, s = f === 'l' ? -1 : 1;
      S.quad(P(t, o0, y0), P(t, o1, y1), P(t, o0, y1), P(t, o0, y1), [dx * s, 0, dz * s], [o0, y0], [o1, y1], [o0, y1], [o0, y1], col, kind);
    }
  }
  // a panel in relief on a flat piece (a raised field, its edges at a slant)
  panel(t0, t1, o, y0, y1, col, kind, e = 0.03, up = 0.014) {
    if (t1 - t0 < e * 3 || y1 - y0 < e * 3) return;
    const S = this.solid, P = (t, oo, y) => this.at(t, oo, y), { dx, dz, n } = this.w, k = 0.75;
    const N = (a, b) => [n[0] * k + dx * a, b, n[2] * k + dz * a], q = Math.sqrt(1 - k * k);
    const a = P(t0, o, y0), b = P(t1, o, y0), c = P(t1, o, y1), d = P(t0, o, y1), i = o + up;
    const A = P(t0 + e, i, y0 + e), B = P(t1 - e, i, y0 + e), D = P(t1 - e, i, y1 - e), E = P(t0 + e, i, y1 - e);
    S.quad(a, b, B, A, N(0, -q), [t0, y0], [t1, y0], [t1, y0 + e], [t0, y0 + e], col, kind, DARK);
    S.quad(d, c, D, E, N(0, q), [t0, y1], [t1, y1], [t1, y1 - e], [t0, y1 - e], col, kind);
    S.quad(a, A, E, d, N(-q, 0), [y0, t0], [y0, t0 + e], [y1, t0 + e], [y1, t0], col, kind, SIDE);
    S.quad(b, B, D, c, N(q, 0), [y0, t1], [y0, t1 - e], [y1, t1 - e], [y1, t1], col, kind, SIDE);
    S.quad(A, B, D, E, n, [t0 + e, y0 + e], [t1 - e, y0 + e], [t1 - e, y1 - e], [t0 + e, y1 - e], col, kind);
  }
  // a railing round the edge of a slab: front and both ends, y0..y1
  railing(t0, t1, o1, y0, y1, col, kind, { rail = 0.045, railCol = col, railKind = IRON, ends = true } = {}) {
    const P = (t, o, y) => this.at(t, o, y), { dx, dz, n } = this.w, h = y1 - y0, e = 0.03;
    this.cut.quad(P(t0, o1, y0), P(t1, o1, y0), P(t1, o1, y1), P(t0, o1, y1), n, [t0, 0], [t1, 0], [t1, h], [t0, h], col, kind);
    if (ends) for (const [t, s] of [[t0, -1], [t1, 1]]) this.cut.quad(P(t, 0, y0), P(t, o1, y0), P(t, o1, y1), P(t, 0, y1), [dx * s, 0, dz * s], [0, 0], [o1, 0], [o1, h], [0, h], col, kind);
    if (this.lite) return;
    // the hand rail, all round, and what holds it at the corners
    this.box(t0 - e, t1 + e, o1 - e, o1 + e, y1, y1 + rail, railCol, railKind, 'ft');
    this.small(true);
    this.box(t0 - e, t1 + e, o1 - e, o1 + e, y1, y1 + rail, railCol, railKind, 'lrbk');
    if (ends) for (const t of [t0, t1]) {
      this.box(t - e, t + e, 0, o1 - e, y1, y1 + rail, railCol, railKind, 'lrtb');
      this.box(t - e * 0.7, t + e * 0.7, o1 - e * 0.7, o1 + e * 0.7, y0, y1, railCol, railKind, 'flrk');
    }
    // (its posts, for sheets of glass or metal)
    const posts = kind === GLASS || kind === PANEL ? Math.round((t1 - t0) / 1.35) : 0;
    for (let i = 1; i < posts; i++) {
      const t = t0 + ((t1 - t0) * i) / posts;
      this.box(t - 0.016, t + 0.016, o1 - 0.03, o1 + 0.012, y0 - 0.02, y1, railCol, railKind, 'flrk');
    }
    this.small(false);
  }
  // its slab: a floor that goes a little beyond the thickness under it
  slab(t0, t1, depth, y, thick, col, kind) {
    this.box(t0, t1, 0, depth, y - thick, y, col, kind);
  }

  // A balcony on its slab. type: 'concrete', 'stone' or 'wood'
  balcony(t0, t1, y, depth, type, rnd) {
    const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
    if (type === 'wood' || type === 'boards') {
      const c = rnd.wood || (rnd.wood = pick(WOODS)), lo = shade(c, 0.8);
      if (type === 'boards') {
        // (an apartment block: a concrete slab, boards on an iron frame, or
        // glass, and a screen between two flats)
        const slab = rnd.slab || (rnd.slab = pick(SLABS));
        if (rnd.glass === undefined) rnd.glass = rnd() < 0.25;
        this.slab(t0, t1, depth, y, 0.2, slab, CONCRETE);
        if (rnd.glass) this.railing(t0 + 0.04, t1 - 0.04, depth - 0.05, y + 0.05, y + 0.98, GREY, GLASS, { rail: 0.05 });
        else this.railing(t0 + 0.04, t1 - 0.04, depth - 0.05, y + 0.06, y + 0.98, c, BOARDS, { rail: 0.06, railKind: WOOD });
        if (!this.lite) for (let t = 6.4; t < t1 - 3; t += 6.4) this.box(t - 0.025, t + 0.025, 0, depth - 0.12, y, y + 1.85, rnd.glass ? GREY : lo, rnd.glass ? PAINT : WOOD, 'flr');
        return;
      }
      this.box(t0, t1, 0, depth, y - 0.13, y, lo, WOOD);
      // the beams that carry it, cut at a slant
      const n = this.lite ? 0 : Math.max(2, Math.round((t1 - t0) / 1.6) + 1);
      for (let i = 0; i < n; i++) {
        const t = t0 + 0.12 + ((t1 - t0 - 0.24) * i) / (n - 1);
        this.box(t - 0.07, t + 0.07, 0, depth - 0.1, y - 0.3, y - 0.13, lo, WOOD, 'flrb');
        this.small(true);
        this.box(t - 0.06, t + 0.06, 0, depth * 0.45, y - 0.46, y - 0.3, lo, WOOD, 'flrb');
        this.small(false);
      }
      this.railing(t0 + 0.04, t1 - 0.04, depth - 0.05, y + 0.04, y + 0.94, c, BOARDS, { rail: 0.07, railKind: WOOD });
      return;
    }
    if (type === 'stone') {
      const c = rnd.stone || (rnd.stone = pick(STONES)), iron = rnd.iron || (rnd.iron = IRONS[Math.floor(rnd() * 3)]);
      if (!rnd.rail) rnd.rail = rnd() < 0.55 ? WROUGHT : SCROLLS;
      this.box(t0, t1, 0, depth, y - 0.09, y, c, CONCRETE);
      const n = this.lite ? 0 : Math.max(2, Math.round((t1 - t0) / 1.5) + 1);
      this.slope(t0 + 0.01, t1 - 0.01, depth - 0.09, y - 0.17, depth - 0.02, y - 0.09, c, CONCRETE);
      this.box(t0 + 0.05, t1 - 0.05, 0, depth - 0.09, y - 0.17, y - 0.09, c, CONCRETE, 'lrb');
      this.small(true);
      for (let i = 0; i < n; i++) {
        const t = t0 + 0.2 + ((t1 - t0 - 0.4) * i) / (n - 1);
        this.console(t - 0.09, t + 0.09, depth * 0.76, y - 0.17, 0.42, c);
      }
      this.small(false);
      this.railing(t0 + 0.05, t1 - 0.05, depth - 0.07, y + 0.05, y + 0.95, iron, rnd.rail);
      return;
    }
    const c = rnd.slab || (rnd.slab = pick(SLABS)), iron = rnd.iron || (rnd.iron = pick(IRONS));
    if (rnd.panel === undefined) {
      const p = rnd();
      rnd.panel = p < 0.35 ? pick(PANELS) : null;
      rnd.glass = !rnd.panel && p < 0.6;
    }
    this.slab(t0, t1, depth, y, 0.19, c, CONCRETE);
    this.railing(t0 + 0.05, t1 - 0.05, depth - 0.06, y + 0.02, y + 0.98, rnd.panel || iron, rnd.panel ? PANEL : rnd.glass ? GLASS : BARS, { railCol: rnd.glass ? GREY : iron });
    if (!rnd.panel && !this.lite) {
      this.small(true);
      this.box(t0 + 0.05, t1 - 0.05, depth - 0.075, depth - 0.045, y + 0.08, y + 0.105, rnd.glass ? GREY : iron, IRON, 'ftk');
      this.small(false);
    }
  }
  // the stone that carries a balcony, in a curve down to the wall
  console(t0, t1, out, y, h, col) {
    const S = this.solid, P = (t, o, yy) => this.at(t, o, yy), { n, dx, dz } = this.w, K = 3, pts = [];
    for (let i = 0; i <= K; i++) {
      const a = (i / K) * Math.PI * 0.5;
      pts.push([0.04 + (out - 0.04) * Math.cos(a) ** 1.5, y - 0.07 - (h - 0.07) * Math.sin(a) ** 0.8]);
    }
    S.quad(P(t0, out, y - 0.07), P(t1, out, y - 0.07), P(t1, out, y), P(t0, out, y), n, [t0, 0], [t1, 0], [t1, 0.07], [t0, 0.07], col, CONCRETE);
    for (let i = 0; i < K; i++) {
      const [o0, y0] = pts[i], [o1, y1] = pts[i + 1], l = Math.hypot(o0 - o1, y0 - y1) || 1, no = (y0 - y1) / l, ny = -(o0 - o1) / l;
      S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o1, y1), P(t0, o1, y1), [n[0] * no, ny, n[2] * no], [t0, i * 0.1], [t1, i * 0.1], [t1, i * 0.1 + 0.1], [t0, i * 0.1 + 0.1], col, CONCRETE, BELOW);
    }
    for (const [t, s] of [[t0, -1], [t1, 1]]) {
      for (let i = 0; i < K; i++) S.quad(P(t, 0, i ? pts[i][1] : y), P(t, pts[i][0], i ? pts[i][1] : y), P(t, pts[i + 1][0], pts[i + 1][1]), P(t, 0, pts[i + 1][1]), [dx * s, 0, dz * s], [0, pts[i][1]], [pts[i][0], pts[i][1]], [pts[i + 1][0], pts[i + 1][1]], [0, pts[i + 1][1]], col, CONCRETE, SIDE2);
    }
  }

  // A canvas awning over a shop: from the wall down to its front bar. Returns
  // what it shades: { o, y } (its lower edge).
  awning(t0, t1, y, col, striped, rnd) {
    const P = (t, o, yy) => this.at(t, o, yy), S = this.solid, { n, dx, dz } = this.w, out = 1.05 + rnd() * 0.25, o0 = 0.16, drop = 0.4 + rnd() * 0.12, val = 0.2, kind = striped ? STRIPES : CANVAS;
    const run = out - o0, sl = Math.hypot(run, drop), ny = run / sl, no = drop / sl, up = [n[0] * no, ny, n[2] * no], dn = [-up[0], -up[1], -up[2]], y1 = y - drop, len = Math.ceil(sl * 10) / 10;
    const under = shade(col, 0.62), K = this.lite ? 1 : 3, edge = { o: out, y: y1 - val + 0.02 };
    // (the canvas hangs a little between its bars)
    const yAt = (f) => y - drop * f - 0.035 * Math.sin(Math.PI * f) * (K > 1);
    for (let i = 0; i < K; i++) {
      const f0 = i / K, f1 = (i + 1) / K, a = o0 + run * f0, b = o0 + run * f1, ya = yAt(f0), yb = yAt(f1), l = Math.hypot(b - a, ya - yb), N = [n[0] * (ya - yb) / l, (b - a) / l, n[2] * (ya - yb) / l];
      S.quad(P(t0, b, yb), P(t1, b, yb), P(t1, a, ya), P(t0, a, ya), N, [t0, len * (1 - f1)], [t1, len * (1 - f1)], [t1, len * (1 - f0)], [t0, len * (1 - f0)], col, kind);
      S.quad(P(t0, b, yb - 0.012), P(t1, b, yb - 0.012), P(t1, a, ya - 0.012), P(t0, a, ya - 0.012), N.map((v) => -v), [t0, len * (1 - f1)], [t1, len * (1 - f1)], [t1, len * (1 - f0)], [t0, len * (1 - f0)], under, kind);
    }
    // the valance, in scallops
    this.cut.quad(P(t0, out, y1 - val), P(t1, out, y1 - val), P(t1, out, y1), P(t0, out, y1), n, [t0, 0], [t1, 0], [t1, val], [t0, val], col, striped ? VALANCE + 1 : VALANCE);
    if (this.lite) return edge;
    // its bar, its arms, the box it rolls into
    this.box(t0 - 0.02, t1 + 0.02, 0.05, 0.26, y - 0.03, y + 0.12, shade(IRONS[3], 0.9), IRON);
    this.small(true);
    this.box(t0, t1, out - 0.05, out + 0.01, y1 - 0.045, y1 + 0.012, IRONS[3], IRON, 'flrbk');
    for (const t of [t0 + 0.12, t1 - 0.12]) {
      const a = P(t - 0.015, 0.12, y - 0.32), b = P(t - 0.015, out - 0.04, y1 - 0.03), c = P(t + 0.015, out - 0.04, y1 - 0.03), d = P(t + 0.015, 0.12, y - 0.32), H = (p) => [p[0], p[1] + 0.03, p[2]];
      S.quad(a, b, c, d, dn, [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
      S.quad(H(a), H(b), H(c), H(d), up, [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
      for (const [s, p, q] of [[-1, a, b], [1, d, c]]) S.quad(p, q, H(q), H(p), [dx * s, 0, dz * s], [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
    }
    this.small(false);
    return edge;
  }

  // A small sign hanging from an iron arm, seen along the street: the shape of
  // what the shop sells, cut out of a sheet of iron, no word on it.
  sign(t, y, rnd, what = Math.floor(rnd() * 8)) {
    const P = (o, yy) => this.at(t, o, yy), { dx, dz } = this.w, s = 0.62, o = 0.2, c = IRONS[Math.floor(rnd() * 3)], u = (what % 4) / 4, v = what < 4 ? 0.5 : 0;
    this.small(true);
    this.box(t - 0.012, t + 0.012, 0, o + s + 0.04, y + s + 0.02, y + s + 0.045, c, IRON, 'lrb');
    this.box(t - 0.05, t + 0.05, 0, 0.02, y + s - 0.12, y + s + 0.12, c, IRON, 'flr');
    this.small(false);
    this.cut.quad(P(o, y), P(o + s, y), P(o + s, y + s), P(o, y + s), [dx, 0, dz], [u, v], [u + 0.25, v], [u + 0.25, v + 0.5], [u, v + 0.5], c, SIGNS);
  }

  // Flowers in their box, on a sill or hung on a railing (y: its foot).
  flowers(t0, t1, o, y, rnd) {
    const kind = rnd.bloom || (rnd.bloom = [FLOWERS, FLOWERS, PETUNIAS, IVY][Math.floor(rnd() * 4) % 4]), pot = rnd.pot || (rnd.pot = rnd() < 0.6 ? C(0.56, 0.33, 0.23) : C(0.33, 0.36, 0.31));
    this.box(t0, t1, o, o + 0.16, y, y + 0.15, pot, PAINT, 'flrb');
    this.small(true);
    this.box(t0 - 0.008, t1 + 0.008, o, o + 0.172, y + 0.12, y + 0.155, shade(pot, 1.1), PAINT, 'flr');
    this.small(false);
    const own = rnd();
    if (rnd.theme === undefined) rnd.theme = own; // (the same colours for the whole house)
    const force = (globalThis.TURN = (globalThis.TURN || 0) + 1) % 2 ? 3 : 7;
    for (const p of plantsOf(this.w, t0, t1, o + 0.085, y + 0.13, force, own * 40, rnd.theme)) {
      const c = [];
      fromAfar(p, (at, n, u, v) => c.push([at, n, u, v, p.sun ? 100 : -100]));
      p.first = this.cut.card(c.slice(0, 4), force);
      this.cut.card(c.slice(4, 8), force);
      this.small(true);
      this.cut.card(c.slice(8), force);
      this.small(false);
      this.plants.push(p);
    }
  }
  // (once the lists of what is drawn are in order: those near the eye)
  grow(group, mats) {
    const cut = this.plants.length && group.children.find((m) => m.material === mats.cut);
    if (cut) new Garden(this.plants, cut, mats.plants);
  }

  // (a job)
  *meshes(mats, shadows) {
    const out = [], a = yield* this.solid.mesh(mats.solid), b = yield* this.cut.mesh(mats.cut);
    if (a) {
      a.castShadow = a.receiveShadow = !!shadows;
      out.push(a);
    }
    if (b) {
      b.castShadow = b.receiveShadow = !!shadows;
      b.customDepthMaterial = mats.depth;
      out.push(b);
    }
    return out;
  }
}
// (how much of the sky their corners see)
const SIDE = [0.75, 1, 1, 0.75], SIDE2 = [0.6, 1, 1, 0.6], BELOW = [0.7, 0.7, 0.95, 0.95], DARK = [0.7, 0.7, 0.85, 0.85];

/** A row of numbers of its own for a building, so that nothing else moves. */
export const ownRandom = (seed) => mulberry32(Math.floor(seed * 1e9) + 11);
export { AWNINGS, IRONS };
