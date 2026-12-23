// What stands out of the fronts of the buildings, in real volume: balconies
// (concrete and iron, stone and wrought iron, or the wood of the mountains),
// canvas awnings over the shops, small hanging signs, geraniums on the sills.
// Two meshes per tile: the solid pieces, which cast shadows, and the pieces
// with holes in them (railings, boards, leaves).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { mulberry32 } from './noise.js';

// kinds of surface: what the shaders paint on them
const CONCRETE = 0, WOOD = 1, IRON = 2, STRIPES = 3, CANVAS = 4, PAINT = 5;
const BARS = 0, WROUGHT = 1, BOARDS = 2, FLOWERS = 3, PANEL = 4;

const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const IRONS = [C(0.17, 0.18, 0.19), C(0.13, 0.14, 0.14), C(0.2, 0.24, 0.22), C(0.75, 0.75, 0.73)];
const SLABS = [C(0.74, 0.72, 0.68), C(0.68, 0.66, 0.62), C(0.78, 0.75, 0.69)];
const STONES = [C(0.76, 0.72, 0.64), C(0.7, 0.67, 0.6)];
const WOODS = [C(0.36, 0.24, 0.15), C(0.44, 0.31, 0.2), C(0.3, 0.21, 0.14), C(0.5, 0.42, 0.33)];
const AWNINGS = [C(0.47, 0.16, 0.15), C(0.2, 0.31, 0.24), C(0.19, 0.25, 0.36), C(0.72, 0.6, 0.38), C(0.5, 0.29, 0.17), C(0.42, 0.43, 0.42), C(0.36, 0.17, 0.2)];
const PANELS = [C(0.62, 0.5, 0.33), C(0.45, 0.52, 0.55), C(0.66, 0.65, 0.61), C(0.42, 0.5, 0.42)];
const SIGNS = [C(0.24, 0.3, 0.24), C(0.32, 0.18, 0.15), C(0.2, 0.25, 0.33), C(0.6, 0.52, 0.36), C(0.17, 0.17, 0.17)];
const BLOOMS = [C(0.78, 0.12, 0.1), C(0.85, 0.3, 0.42), C(0.8, 0.16, 0.24), C(0.88, 0.82, 0.8)];

const NOISE = `
float frH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 frH2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float frN(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(frH(i), frH(i + vec2(1.0, 0.0)), f.x), mix(frH(i + vec2(0.0, 1.0)), frH(i + vec2(1.0)), f.x), f.y);
}
`;
const VERT_HEAD = 'attribute float aKind;\nvarying float vKind;\nvarying vec2 vM;\nvarying vec3 vAt;\n';
const vert = (src) => VERT_HEAD + src.replace('#include <project_vertex>', '#include <project_vertex>\n  vKind = aKind;\n  vM = uv;\n  vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');

// ---- the solid pieces
function solidMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = vert(sh.vertexShader);
    sh.fragmentShader =
      'varying float vKind;\nvarying vec2 vM;\nvarying vec3 vAt;\n' + NOISE +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 px = fwidth(vM);
  float pw = max(px.x, px.y), fine = 1.0 - smoothstep(0.2, 0.9, pw * 60.0);
  float old = frN(vAt.xz * 1.3 + vAt.y * 0.7);
  if (vKind < 0.5) {
    // concrete, stone: its grain, the drips under the edge
    float n = frN(vM * 9.0) * 0.5 + frN(vM * 34.0) * 0.3 * fine + 0.35;
    diffuseColor.rgb *= 0.62 + 0.42 * n + 0.1 * old;
    diffuseColor.rgb *= 1.0 - 0.3 * smoothstep(0.55, 0.95, frN(vec2(vM.x * 5.0, 3.0))) * (0.4 + 0.6 * old);
  } else if (vKind < 1.5) {
    // wood: along its length
    float g = frN(vec2(vM.x * 2.5, vM.y * 60.0)) - 0.5;
    diffuseColor.rgb *= (0.82 + 0.3 * old) * (1.0 + 0.5 * g * fine);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.25 * old);
  } else if (vKind < 2.5) {
    diffuseColor.rgb *= 0.8 + 0.35 * frN(vM * 20.0) * fine + 0.1 * old;
  } else if (vKind < 4.5) {
    // canvas: two colours or one, faded by the sun, dark along the folds
    if (vKind < 3.5) {
      float w = 0.17, d = abs(fract(vM.x / (2.0 * w)) - 0.5) * 2.0 * w - 0.5 * w;
      float s = mix(smoothstep(-0.5, 0.5, d / max(px.x, 1e-4)), 0.5, smoothstep(0.4, 1.2, px.x / w));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.59, 0.51), s);
    }
    float dirt = frN(vAt.xz * 2.6 + vAt.y) * 0.6 + frN(vM * 11.0) * 0.4;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2))) * vec3(1.05, 1.0, 0.92), 0.22 + 0.2 * old);
    diffuseColor.rgb *= 0.78 + 0.3 * dirt;
    float sag = sin(vM.x * 4.9) * 0.5 + 0.5;
    diffuseColor.rgb *= 0.94 + 0.1 * sag;
  } else {
    diffuseColor.rgb *= 0.75 + 0.3 * frN(vM * 7.0) + 0.12 * old;
  }
}`
      );
  };
  m.customProgramCacheKey = () => 'front-solid';
  return withCloudShadow(m, 'frs');
}

// ---- the pieces with holes: how much of the pixel they fill
const HOLES = `
vec2 frCell(vec2 p, out float id) {
  // the nearest flower or leaf: how far its middle is, and which one it is
  vec2 i = floor(p);
  float best = 9.0;
  id = 0.0;
  vec2 at = vec2(0.0);
  for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    vec2 c = i + vec2(float(x), float(y)), h = frH2(c + 3.7);
    vec2 q = c + 0.5 + (h - 0.5) * 0.85 - p;
    float d = length(q) / (0.62 + 0.45 * fract(h.x * 7.3));
    if (d < best) { best = d; id = fract(h.y * 13.1 + h.x * 5.7); at = q; }
  }
  return vec2(best, at.y);
}
float frFill(vec2 m, vec2 px, float kind, inout vec3 col) {
  if (kind < 0.5) {
    float d = abs(fract(m.x / 0.11) - 0.5) * 0.11;
    return mix(clamp((0.008 - d) / px.x + 0.5, 0.0, 1.0) * min(1.0, 0.016 / px.x), 0.145, smoothstep(0.3, 0.8, px.x / 0.11));
  }
  if (kind < 1.5) {
    // wrought iron: bars, a row of rings under the hand rail
    float w = max(px.x, px.y), d = abs(fract(m.x / 0.13) - 0.5) * 0.13;
    float bar = clamp((0.008 - d) / px.x + 0.5, 0.0, 1.0) * min(1.0, 0.016 / px.x) * step(m.y, 0.72);
    vec2 q = vec2((fract(m.x / 0.13 + 0.5) - 0.5) * 0.13, m.y - 0.8);
    float ring = clamp((0.008 - abs(length(q) - 0.057)) / w + 0.5, 0.0, 1.0) * min(1.0, 0.016 / w);
    float line = clamp((0.009 - abs(m.y - 0.725)) / px.y + 0.5, 0.0, 1.0) * min(1.0, 0.018 / px.y);
    return max(max(bar, line), ring);
  }
  if (kind < 2.5) {
    // boards, each a little different, a lozenge cut in every other one
    float id = floor(m.x / 0.15), d = abs(fract(m.x / 0.15) - 0.5) * 0.15;
    float a = clamp((0.058 - d) / px.x + 0.5, 0.0, 1.0);
    a = mix(a, 0.77, smoothstep(0.3, 0.8, px.x / 0.15));
    if (mod(id, 2.0) < 0.5) {
      float w = max(px.x, px.y), l = abs((fract(m.x / 0.15) - 0.5) * 0.15) * 1.5 + abs(m.y - 0.62);
      a *= mix(clamp((l - 0.045) / w + 0.5, 0.0, 1.0), 1.0, smoothstep(0.02, 0.05, w));
    }
    float g = frN(vec2(m.x * 60.0 + id * 17.0, m.y * 3.0)) - 0.5;
    col *= (0.72 + 0.5 * frH(vec2(id, 4.0))) * (1.0 + 0.45 * g * (1.0 - smoothstep(0.2, 0.9, px.x * 60.0)));
    return a;
  }
  if (kind < 3.5) {
    // geraniums, a plant every 20 cm or so: a clump of leaves, some lower than
    // others, and a few heads of small flowers standing out of it
    float at = m.x / 0.21 + 0.3 * frN(vec2(m.x * 3.0, 9.0)), plant = floor(at), h = frH(vec2(plant, 7.0));
    float dx = (at - plant - 0.5) * 2.0, top = (0.1 + 0.11 * h) * sqrt(max(0.0, 1.08 - dx * dx)) + 0.03 * frN(m * 31.0);
    float id, hid;
    vec2 c = frCell(m * 34.0, id), H = frCell(vec2(m.x * 11.0, m.y * 12.0) + 31.0, hid);
    float leaves = clamp((top - m.y) / 0.022 + 0.9 - c.x * 1.1, 0.0, 1.0);
    float petals = frN(m * 95.0), head = step(hid, 0.2 + 0.3 * h) * clamp((0.5 + 0.35 * petals - H.x) * 7.0, 0.0, 1.0) * smoothstep(0.015, 0.06, m.y) * step(m.y, top + 0.045);
    vec3 leaf = mix(vec3(0.03, 0.062, 0.016), vec3(0.095, 0.15, 0.04), fract(id * 9.7)) * (1.2 - 0.7 * c.x) * (0.45 + 0.55 * smoothstep(0.0, 0.14, m.y));
    col = mix(leaf, col * (0.5 + 0.75 * petals) * (0.75 + 0.45 * fract(hid * 41.0)) * (1.1 - 0.45 * H.x), head);
    return max(leaves, head);
  }
  // a plain panel in its frame
  col *= 0.85 + 0.25 * frN(m * vec2(3.0, 6.0));
  return step(0.06, m.y);
}
`;
const KEEP_ALPHA = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
function cutMaterial(antialias) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: !!antialias, ...(antialias && KEEP_ALPHA) });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = vert(sh.vertexShader);
    sh.fragmentShader =
      'varying float vKind;\nvarying vec2 vM;\nvarying vec3 vAt;\n' + NOISE + HOLES +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 px = max(fwidth(vM), vec2(1e-5));
  float a = frFill(vM, px, floor(vKind + 0.5), diffuseColor.rgb);
  ${antialias ? 'if (a < (uFine.w > 0.5 ? fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFine.z, vec2(0.06711056, 0.00583715)))) : 0.03)) discard;\n  diffuseColor.a = a;' : 'if (a < 0.4) discard;'}
}`
      );
  };
  m.customProgramCacheKey = () => 'front-cut' + (antialias ? 1 : 0);
  return withCloudShadow(m, 'frc' + (antialias ? 1 : 0));
}

// the shadow of the pieces with holes: boards and flowers, not thin bars
function cutDepth() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aKind;\nvarying float vKind;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vKind = aKind;');
    sh.fragmentShader = 'varying float vKind;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'if (vKind < 1.5) discard;\n#include <map_fragment>');
  };
  m.customProgramCacheKey = () => 'front-cut-depth';
  return m;
}

export function makeFrontMaterials(antialias) {
  return { solid: solidMaterial(), cut: cutMaterial(antialias), depth: cutDepth() };
}
export function disposeFrontMaterials(m) {
  for (const k of ['solid', 'cut', 'depth']) m[k].dispose();
}

class Pieces {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.k = [];
  }
  // a, b, c, d in turn around it, facing n; uv in metres
  quad(a, b, c, d, n, ua, ub, uc, ud, col, kind) {
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], fx = d[0] - a[0], fy = d[1] - a[1], fz = d[2] - a[2];
    if ((ey * fz - ez * fy) * n[0] + (ez * fx - ex * fz) * n[1] + (ex * fy - ey * fx) * n[2] < 0) {
      [b, d] = [d, b];
      [ub, ud] = [ud, ub];
    }
    this.p.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
    for (let i = 0; i < 6; i++) {
      this.n.push(n[0], n[1], n[2]);
      this.c.push(col.r, col.g, col.b);
      this.k.push(kind);
    }
  }
  mesh(mat) {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(this.k, 1));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

const TONE = new THREE.Color();
const shade = (c, k) => TONE.copy(c).multiplyScalar(k).clone();

/** What stands out of the walls of one tile. */
export class Fronts {
  constructor() {
    this.solid = new Pieces();
    this.cut = new Pieces();
    this.lite = false; // (a building far from the road: the main pieces only)
  }

  // The wall to work on, from (ax, az) to (bx, bz), n: outwards.
  on(ax, az, bx, bz, n) {
    const len = Math.hypot(bx - ax, bz - az);
    this.w = { ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, n, len };
    return this;
  }
  // t: along the wall (m), o: out of it, y: height
  at(t, o, y) {
    const w = this.w;
    return [w.ax + w.dx * t + w.n[0] * o, y, w.az + w.dz * t + w.n[2] * o];
  }
  // a box standing out of the wall, its top and its underside included
  box(t0, t1, o0, o1, y0, y1, col, kind, back = false) {
    const S = this.solid, P = (t, o, y) => this.at(t, o, y), { dx, dz, n } = this.w;
    S.quad(P(t0, o1, y0), P(t1, o1, y0), P(t1, o1, y1), P(t0, o1, y1), n, [t0, y0], [t1, y0], [t1, y1], [t0, y1], col, kind);
    S.quad(P(t0, o0, y0), P(t0, o1, y0), P(t0, o1, y1), P(t0, o0, y1), [-dx, 0, -dz], [o0, y0], [o1, y0], [o1, y1], [o0, y1], col, kind);
    S.quad(P(t1, o0, y0), P(t1, o1, y0), P(t1, o1, y1), P(t1, o0, y1), [dx, 0, dz], [o0, y0], [o1, y0], [o1, y1], [o0, y1], col, kind);
    S.quad(P(t0, o0, y1), P(t1, o0, y1), P(t1, o1, y1), P(t0, o1, y1), [0, 1, 0], [t0, o0], [t1, o0], [t1, o1], [t0, o1], col, kind);
    S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o1, y0), P(t0, o1, y0), [0, -1, 0], [t0, o0], [t1, o0], [t1, o1], [t0, o1], col, kind);
    if (back) S.quad(P(t0, o0, y0), P(t1, o0, y0), P(t1, o0, y1), P(t0, o0, y1), [-n[0], 0, -n[2]], [t0, y0], [t1, y0], [t1, y1], [t0, y1], col, kind);
  }
  // a railing round the edge of a slab: front and both ends, y0..y1
  railing(t0, t1, o1, y0, y1, col, kind, { rail = 0.045, railCol = col, railKind = IRON, ends = true } = {}) {
    const P = (t, o, y) => this.at(t, o, y), { dx, dz, n } = this.w, h = y1 - y0, e = 0.03;
    this.cut.quad(P(t0, o1, y0), P(t1, o1, y0), P(t1, o1, y1), P(t0, o1, y1), n, [t0, 0], [t1, 0], [t1, h], [t0, h], col, kind);
    if (ends) for (const [t, s] of [[t0, -1], [t1, 1]]) this.cut.quad(P(t, 0, y0), P(t, o1, y0), P(t, o1, y1), P(t, 0, y1), [dx * s, 0, dz * s], [0, 0], [o1, 0], [o1, h], [0, h], col, kind);
    if (this.lite) return;
    // the hand rail, all round, and what holds it at the corners
    this.box(t0 - e, t1 + e, o1 - e, o1 + e, y1, y1 + rail, railCol, railKind, true);
    if (ends) for (const t of [t0, t1]) {
      this.box(t - e, t + e, 0, o1 - e, y1, y1 + rail, railCol, railKind);
      this.box(t - e * 0.7, t + e * 0.7, o1 - e * 0.7, o1 + e * 0.7, y0, y1, railCol, railKind, true);
    }
  }

  // A balcony on its slab. type: 'concrete', 'stone' or 'wood'
  balcony(t0, t1, y, depth, type, rnd) {
    const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
    if (type === 'wood' || type === 'boards') {
      const c = rnd.wood || (rnd.wood = pick(WOODS)), lo = shade(c, 0.85);
      if (type === 'boards') {
        // (an apartment block: a concrete slab, boards on an iron frame)
        this.box(t0, t1, 0, depth, y - 0.18, y, rnd.slab || (rnd.slab = pick(SLABS)), CONCRETE);
        this.railing(t0 + 0.04, t1 - 0.04, depth - 0.05, y + 0.06, y + 0.98, c, BOARDS, { rail: 0.06, railKind: WOOD });
        return;
      }
      this.box(t0, t1, 0, depth, y - 0.13, y, lo, WOOD);
      // the beams that carry it
      const n = this.lite ? 0 : Math.max(2, Math.round((t1 - t0) / 1.6) + 1);
      for (let i = 0; i < n; i++) {
        const t = t0 + 0.12 + ((t1 - t0 - 0.24) * i) / (n - 1);
        this.box(t - 0.07, t + 0.07, 0, depth - 0.1, y - 0.3, y - 0.13, lo, WOOD);
      }
      this.railing(t0 + 0.04, t1 - 0.04, depth - 0.05, y + 0.04, y + 0.94, c, BOARDS, { rail: 0.07, railKind: WOOD });
      return;
    }
    if (type === 'stone') {
      const c = rnd.stone || (rnd.stone = pick(STONES)), iron = rnd.iron || (rnd.iron = IRONS[Math.floor(rnd() * 3)]);
      this.box(t0, t1, 0, depth, y - 0.15, y, c, CONCRETE);
      this.box(t0 + 0.03, t1 - 0.03, 0, depth - 0.05, y - 0.21, y - 0.15, shade(c, 0.95), CONCRETE);
      const n = this.lite ? 0 : Math.max(2, Math.round((t1 - t0) / 1.3) + 1);
      for (let i = 0; i < n; i++) {
        const t = t0 + 0.2 + ((t1 - t0 - 0.4) * i) / (n - 1);
        this.box(t - 0.09, t + 0.09, 0, depth * 0.72, y - 0.38, y - 0.21, c, CONCRETE);
        this.box(t - 0.08, t + 0.08, 0, depth * 0.36, y - 0.56, y - 0.38, c, CONCRETE);
      }
      this.railing(t0 + 0.05, t1 - 0.05, depth - 0.07, y + 0.05, y + 0.95, iron, WROUGHT);
      if (!this.lite) this.box(t0 + 0.05, t1 - 0.05, depth - 0.085, depth - 0.055, y + 0.05, y + 0.075, iron, IRON, true);
      return;
    }
    const c = rnd.slab || (rnd.slab = pick(SLABS)), iron = rnd.iron || (rnd.iron = pick(IRONS));
    if (rnd.panel === undefined) rnd.panel = rnd() < 0.4 ? pick(PANELS) : null;
    this.box(t0, t1, 0, depth, y - 0.16, y, c, CONCRETE);
    this.railing(t0 + 0.05, t1 - 0.05, depth - 0.06, y + 0.02, y + 0.98, rnd.panel || iron, rnd.panel ? PANEL : BARS, { railCol: iron });
    if (!rnd.panel && !this.lite) this.box(t0 + 0.05, t1 - 0.05, depth - 0.075, depth - 0.045, y + 0.08, y + 0.105, iron, IRON, true);
  }

  // A canvas awning over a shop: from the wall down to its front bar.
  awning(t0, t1, y, col, striped, rnd) {
    const P = (t, o, yy) => this.at(t, o, yy), S = this.solid, { n, dx, dz } = this.w, out = 1.05 + rnd() * 0.25, o0 = 0.12, drop = 0.42 + rnd() * 0.12, val = 0.2, kind = striped ? STRIPES : CANVAS;
    const run = out - o0, sl = Math.hypot(run, drop), ny = run / sl, no = drop / sl, up = [n[0] * no, ny, n[2] * no], dn = [-up[0], -up[1], -up[2]], y1 = y - drop, len = Math.ceil(sl * 10) / 10;
    const under = shade(col, 0.8);
    S.quad(P(t0, out, y1), P(t1, out, y1), P(t1, o0, y), P(t0, o0, y), up, [t0, 0], [t1, 0], [t1, len], [t0, len], col, kind);
    S.quad(P(t0, out, y1 - 0.012), P(t1, out, y1 - 0.012), P(t1, o0, y - 0.012), P(t0, o0, y - 0.012), dn, [t0, 0], [t1, 0], [t1, len], [t0, len], under, kind);
    // the valance, in front, and its back
    S.quad(P(t0, out, y1 - val), P(t1, out, y1 - val), P(t1, out, y1), P(t0, out, y1), n, [t0, 2], [t1, 2], [t1, 2.2], [t0, 2.2], col, kind);
    S.quad(P(t0, out - 0.012, y1 - val), P(t1, out - 0.012, y1 - val), P(t1, out - 0.012, y1), P(t0, out - 0.012, y1), [-n[0], 0, -n[2]], [t0, 2], [t1, 2], [t1, 2.2], [t0, 2.2], under, kind);
    if (this.lite) return;
    // its bar, its arms, the box it rolls into
    this.box(t0, t1, out - 0.05, out + 0.01, y1 - 0.05, y1 + 0.012, IRONS[3], IRON, true);
    this.box(t0 - 0.02, t1 + 0.02, 0.05, 0.24, y - 0.04, y + 0.11, shade(IRONS[3], 0.8), IRON);
    for (const t of [t0 + 0.12, t1 - 0.12]) {
      const a = P(t - 0.015, 0.12, y - 0.32), b = P(t - 0.015, out - 0.04, y1 - 0.03), c = P(t + 0.015, out - 0.04, y1 - 0.03), d = P(t + 0.015, 0.12, y - 0.32);
      S.quad(a, b, c, d, dn, [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
      S.quad([a[0], a[1] + 0.03, a[2]], [b[0], b[1] + 0.03, b[2]], [c[0], c[1] + 0.03, c[2]], [d[0], d[1] + 0.03, d[2]], up, [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
      for (const [s, p, q] of [[-1, a, b], [1, d, c]]) S.quad(p, q, [q[0], q[1] + 0.03, q[2]], [p[0], p[1] + 0.03, p[2]], [dx * s, 0, dz * s], [0, 0], [1, 0], [1, 0.03], [0, 0.03], IRONS[0], IRON);
    }
  }

  // A small sign hanging from an iron arm, seen along the street.
  sign(t, y, rnd) {
    const c = SIGNS[Math.floor(rnd() * SIGNS.length)], w = 0.5 + rnd() * 0.14, h = 0.42 + rnd() * 0.2, o = 0.24;
    this.box(t - 0.013, t + 0.013, 0, o + w + 0.05, y + h + 0.07, y + h + 0.1, IRONS[1], IRON);
    this.box(t - 0.025, t + 0.025, o, o + w, y, y + h, c, PAINT, true);
    this.box(t - 0.032, t + 0.032, o + 0.05, o + w - 0.05, y + 0.05, y + h - 0.05, shade(c, 1.5), PAINT, true);
    for (const q of [o + 0.06, o + w - 0.06]) this.box(t - 0.006, t + 0.006, q - 0.006, q + 0.006, y + h, y + h + 0.07, IRONS[1], IRON, true);
  }

  // Geraniums in their box, on a sill or hung on a railing (y: its foot).
  flowers(t0, t1, o, y, rnd) {
    const P = (t, oo, yy) => this.at(t, oo, yy), { n } = this.w, bloom = rnd.bloom || (rnd.bloom = BLOOMS[Math.floor(rnd() * BLOOMS.length)]);
    this.box(t0, t1, o, o + 0.16, y, y + 0.14, rnd.pot || (rnd.pot = rnd() < 0.6 ? C(0.42, 0.24, 0.16) : C(0.3, 0.33, 0.28)), PAINT, true);
    const s = rnd() * 40, L = t1 - t0, e = 0.06;
    const leaf = (o0, y0, o1, y1, k, lean) => this.cut.quad(P(t0 - e, o0, y0), P(t1 + e, o0, y0), P(t1 + e, o1, y1), P(t0 - e, o1, y1), [n[0] * 0.7, lean, n[2] * 0.7], [s, 0], [s + L + 2 * e, 0], [s + L + 2 * e, k], [s, k], bloom, FLOWERS);
    leaf(o + 0.05, y + 0.1, o + 0.0, y + 0.36, 0.26, 0.7);
    leaf(o + 0.12, y + 0.08, o + 0.16, y + 0.32, 0.26, 0.7);
    leaf(o + 0.2, y - 0.1, o + 0.15, y + 0.2, 0.26, 0.5);
  }

  meshes(mats, shadows) {
    const out = [], a = this.solid.mesh(mats.solid), b = this.cut.mesh(mats.cut);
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

/** A row of numbers of its own for a building, so that nothing else moves. */
export const ownRandom = (seed) => mulberry32(Math.floor(seed * 1e9) + 11);
export { AWNINGS };
