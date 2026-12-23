// Pictures in the graphics card's own compressed formats: half a byte (BC1) or
// one byte (BC7, BC5) for each point instead of four. They take 4 to 8 times
// less room, and the card reads them that much faster: where the graphics chip
// shares the memory of the processor, reading pictures is what takes its time.
// The card compresses them itself, while the landscape loads:
//  1. the picture is sent as usual, into a texture that serves for all those of
//     its size; its smaller sizes are made there;
//  2. a program draws one point for each block of 4 x 4 points of the picture
//     (the 8 or 16 bytes of this block), all the sizes one under the other;
//  3. a few pictures later, when the card is done (it is never waited for),
//     these points become the compressed texture. The page never sees them.
// Where a picture is made: pack(texture, how), nothing else. If anything is
// missing or fails, the picture stays as three.js would have sent it.
import * as THREE from 'three';
import { cardString } from '../perf/gpu.js';

const WIDE = 512; // blocks in a row of the sheet they are drawn on
const BAND = 96; // rows of it drawn at once: 49152 blocks, half of a picture of 1024 x 1024
const LEAST = 128; // (points) a smaller picture stays as it is
const LENT = 4; // pictures on their way at the same time
const SOFT = /swiftshader|basic render|llvmpipe|software/i; // (no graphics card: nothing to gain)

// The pictures to pack. how:
//  'photo'   a photograph with much grain, seen under other things: BC1 (its
//            tints are rough: not for a plain wall)
//  'colour'  colours: BC7
//  'both'    colours, and an alpha that goes its own way (a height, a mask): BC7
//  'normal'  a normal map: BC7, its red by itself
//  'pair'    only red and green are read, each for itself: BC5
// Never for what must be exact (distances, heights in metres, covers).
// now: it is about to be shown (a tile on the road): sent without waiting for
// three.js to do it.
const known = new Set(), refs = new WeakMap(); // (weak: they come and go with the tiles)
let news = 0, quiet = null;
const forget = ({ target }) => {
  if (target === quiet) return;
  known.delete(refs.get(target));
  refs.delete(target);
};
export function pack(tex, how = 'colour', now = false) {
  if (!refs.has(tex)) {
    const r = new WeakRef(tex);
    refs.set(tex, r);
    known.add(r);
  }
  tex.userData.pack = how;
  tex.userData.packNow = now;
  if (now) tex.addEventListener('dispose', forget);
  news++;
  return tex;
}

// ---------------------------------------------------------------- programs ---
// No loop over the 16 points: they are held in matrices, one for each channel.
// It is quick to run, and quick to prepare for the driver.
const HEAD = `precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uSrc;
uniform int uRows[15]; // the first row of each size on the sheet
uniform ivec2 uKind; // 1: written as sRGB; 1: the alpha goes its own way, 2: the red
mat4 R, G, B, A;
float sum(mat4 m) { return dot(m * vec4(1.0), vec4(1.0)); }
float dots(mat4 a, mat4 b) { return dot(a[0], b[0]) + dot(a[1], b[1]) + dot(a[2], b[2]) + dot(a[3], b[3]); }
mat4 same(float x) { return mat4(vec4(x), vec4(x), vec4(x), vec4(x)); }
mat4 whole(mat4 m, float hi) {
  vec4 h = vec4(hi);
  return mat4(clamp(floor(m[0] + 0.5), vec4(0.0), h), clamp(floor(m[1] + 0.5), vec4(0.0), h), clamp(floor(m[2] + 0.5), vec4(0.0), h), clamp(floor(m[3] + 0.5), vec4(0.0), h));
}
float least(mat4 m) { vec4 a = min(min(m[0], m[1]), min(m[2], m[3])); return min(min(a.x, a.y), min(a.z, a.w)); }
float most(mat4 m) { vec4 a = max(max(m[0], m[1]), max(m[2], m[3])); return max(max(a.x, a.y), max(a.z, a.w)); }
vec4 at(ivec2 p, int l) {
  vec4 c = texelFetch(uSrc, p, l);
  if (uKind.x == 1) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c.rgb));
  return c * 255.0;
}
void row(ivec2 p, ivec2 m, int l, out vec4 r, out vec4 g, out vec4 b, out vec4 a) {
  mat4 c = transpose(mat4(at(min(p, m), l), at(min(p + ivec2(1, 0), m), l), at(min(p + ivec2(2, 0), m), l), at(min(p + ivec2(3, 0), m), l)));
  r = c[0];
  g = c[1];
  b = c[2];
  a = c[3];
}
// The block of this point of the sheet. False: there is none.
bool block() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  int l = 0;
  for (int i = 1; i < 14; i++) if (q.y >= uRows[i]) l = i;
  ivec2 s = textureSize(uSrc, l), n = (s + 3) / 4;
  int k = (q.y - uRows[l]) * ${WIDE} + q.x, y = int((float(k) + 0.5) / float(n.x));
  if (y >= n.y) return false;
  ivec2 p = ivec2(k - y * n.x, y) * 4, m = s - 1;
  row(p, m, l, R[0], G[0], B[0], A[0]);
  row(p + ivec2(0, 1), m, l, R[1], G[1], B[1], A[1]);
  row(p + ivec2(0, 2), m, l, R[2], G[2], B[2], A[2]);
  row(p + ivec2(0, 3), m, l, R[3], G[3], B[3], A[3]);
  return true;
}
// The colours of a block lie along a line, or nearly (the way they vary most):
// its two ends.
void line(out vec4 e0, out vec4 e1) {
  vec4 m = vec4(sum(R), sum(G), sum(B), sum(A)) / 16.0;
  mat4 r = R - m.r, g = G - m.g, b = B - m.b, a = A - m.a;
  float rg = dots(r, g), rb = dots(r, b), ra = dots(r, a), gb = dots(g, b), ga = dots(g, a), ba = dots(b, a);
  mat4 C = mat4(dots(r, r), rg, rb, ra, rg, dots(g, g), gb, ga, rb, gb, dots(b, b), ba, ra, ga, ba, dots(a, a));
  vec4 v = C[0];
  float t = C[0][0];
  if (C[1][1] > t) { v = C[1]; t = C[1][1]; }
  if (C[2][2] > t) { v = C[2]; t = C[2][2]; }
  if (C[3][3] > t) v = C[3];
  for (int i = 0; i < 4; i++) {
    v = C * v;
    v /= max(max(abs(v.x), abs(v.y)), max(abs(v.z), abs(v.w))) + 1e-6;
  }
  v /= max(length(v), 1e-6);
  mat4 T = r * v.r + g * v.g + b * v.b + a * v.a;
  e0 = clamp(m + v * least(T), 0.0, 255.0);
  e1 = clamp(m + v * most(T), 0.0, 255.0);
}
// An end as it can be written. top: the largest number of each channel; 0: 7
// bits and one more that the four channels share (BC7, mode 6).
vec4 few(vec4 e, vec4 top) {
  if (top.r > 0.0) {
    vec4 q = floor(e * top / 255.0 + 0.5), k = 256.0 / (top + 1.0);
    return q * k + floor(q * k / (top + 1.0));
  }
  vec4 a = clamp(floor(e * 0.5 + 0.5), 0.0, 127.0) * 2.0, b = clamp(floor(e * 0.5), 0.0, 127.0) * 2.0 + 1.0;
  return dot(b - e, b - e) < dot(a - e, a - e) ? b : a;
}
// The best two ends for points that lie at these places (0: the first, 1: the last).
void ends(mat4 W, inout vec4 e0, inout vec4 e1) {
  mat4 V = 1.0 - W;
  float vv = dots(V, V), ww = dots(W, W), vw = dots(V, W), d = vv * ww - vw * vw;
  if (d < 1e-3) return;
  vec4 v = vec4(dots(V, R), dots(V, G), dots(V, B), dots(V, A)), w = vec4(dots(W, R), dots(W, G), dots(W, B), dots(W, A));
  e0 = clamp((v * ww - w * vw) / d, 0.0, 255.0);
  e1 = clamp((w * vv - v * vw) / d, 0.0, 255.0);
}
// The ends as they are written, the step (0 to n) of each point between them,
// and how far that is from the block. Then the best ends for these steps, etc.
float fit(inout vec4 e0, inout vec4 e1, out mat4 N, float n, vec4 top, int times) {
  vec4 c0 = e0, c1 = e1;
  float best = 1e9;
  for (int i = 0; i < times; i++) {
    vec4 q0 = few(c0, top), q1 = few(c1, top), d = q1 - q0, k = d / max(dot(d, d), 1e-4);
    mat4 M = whole(((R - q0.r) * k.r + (G - q0.g) * k.g + (B - q0.b) * k.b + (A - q0.a) * k.a) * n, n), W = PLACE(M, n);
    mat4 r = W * d.r + q0.r - R, g = W * d.g + q0.g - G, b = W * d.b + q0.b - B, a = W * d.a + q0.a - A;
    float x = dots(r, r) + dots(g, g) + dots(b, b) + dots(a, a);
    if (x < best) {
      best = x;
      N = M;
      e0 = q0;
      e1 = q1;
    }
    ends(W, c0, c1);
  }
  return best;
}
// (the step of the first point is written without its highest bit: it has to be 0)
void turn(inout vec4 e0, inout vec4 e1, inout mat4 N, float n) {
  if (N[0][0] < n * 0.5) return;
  N = n - N;
  vec4 t = e0;
  e0 = e1;
  e1 = t;
}
`;

// BC7. Mode 6: two colours of four channels, 16 steps between them. Where one
// channel goes its own way, mode 4 may be closer: 8 steps for the others, and 4
// for this one between two values of its own.
const BC7 = `#define PLACE(m, n) (whole((m) * (64.0 / (n)), 64.0) * (1.0 / 64.0))
${HEAD}
layout(location = 0) out highp uvec4 oBlock;
void main() {
  oBlock = uvec4(0u);
  if (!block()) return;
  vec4 e0, e1;
  mat4 N;
  line(e0, e1);
  float d = fit(e0, e1, N, 15.0, vec4(0.0), 3);
  if (uKind.y > 0 && d > 0.0) {
    mat4 H = A, M, K;
    if (uKind.y == 2) {
      H = R;
      R = A; // (they change places: "rotation" 1)
    }
    vec4 c0, c1, a0 = vec4(least(H), 0.0, 0.0, 0.0), a1 = vec4(most(H), 0.0, 0.0, 0.0);
    A = same(0.0);
    line(c0, c1);
    float x = fit(c0, c1, M, 7.0, vec4(31.0), 2);
    R = H;
    G = B = A;
    x += fit(a0, a1, K, 3.0, vec4(63.0), 2);
    if (x < d) {
      turn(c0, c1, M, 7.0);
      turn(a0, a1, K, 3.0);
      uvec3 p = uvec3(c0.rgb + 0.5) >> 3, q = uvec3(c1.rgb + 0.5) >> 3;
      uint a = uint(a0.r + 0.5) >> 2, b = uint(a1.r + 0.5) >> 2;
      const vec4 F = vec4(1.0, 4.0, 16.0, 64.0), E = vec4(1.0, 8.0, 64.0, 512.0);
      uvec4 k = uvec4(vec4(dot(K[0], F), dot(K[1], F), dot(K[2], F), dot(K[3], F)) + 0.5), m = uvec4(vec4(dot(M[0], E), dot(M[1], E), dot(M[2], E), dot(M[3], E)) + 0.5);
      // (31 bits of alpha, 47 of colour: the first of each is one bit short)
      uint s = (k.x & 1u) | ((k.x >> 2) << 1) | (k.y << 7) | (k.z << 15) | (k.w << 23), t = (m.x & 3u) | ((m.x >> 3) << 2) | (m.y << 11), u = m.z | (m.w << 12);
      oBlock = uvec4(
        0x90u | (uint(uKind.y - 1) << 5) | (p.r << 8) | (q.r << 13) | (p.g << 18) | (q.g << 23) | (p.b << 28),
        (p.b >> 4) | (q.b << 1) | (a << 6) | (b << 12) | (s << 18),
        (s >> 14) | (t << 17),
        (t >> 15) | (u << 8));
      return;
    }
  }
  turn(e0, e1, N, 15.0);
  uvec4 a = uvec4(e0 + 0.5), b = uvec4(e1 + 0.5);
  uint p0 = a.r & 1u, p1 = b.r & 1u;
  a >>= 1;
  b >>= 1;
  const vec4 E = vec4(1.0, 16.0, 256.0, 4096.0);
  uvec4 n = uvec4(vec4(dot(N[0], E), dot(N[1], E), dot(N[2], E), dot(N[3], E)) + 0.5);
  n.x = (n.x & 7u) | ((n.x >> 4) << 3);
  oBlock = uvec4(
    64u | (a.r << 7) | (b.r << 14) | (a.g << 21) | (b.g << 28),
    (b.g >> 4) | (a.b << 3) | (b.b << 10) | (a.a << 17) | (b.a << 24) | (p0 << 31),
    p1 | (n.x << 1) | (n.y << 16),
    n.z | (n.w << 16));
}`;

// BC1: two colours in 5, 6 and 5 bits, 4 steps between them.
const BC1 = `#define PLACE(m, n) ((m) * (1.0 / (n)))
${HEAD}
layout(location = 0) out highp uvec2 oBlock;
const vec4 TOP = vec4(31.0, 63.0, 31.0, 255.0);
void main() {
  oBlock = uvec2(0u);
  if (!block()) return;
  A = same(0.0);
  vec4 e0, e1;
  mat4 N;
  line(e0, e1);
  float d = fit(e0, e1, N, 3.0, TOP, 4);
  // (all of one colour, or almost: a third of the way between two neighbours
  // is closer to it than any of them)
  vec4 k = floor(vec4(sum(R), sum(G), sum(B), 0.0) / 16.0 * TOP / 85.0 + 0.5), f0 = floor((k + 1.0) / 3.0), f1 = k - 2.0 * f0, w = 256.0 / (TOP + 1.0);
  f0 = f0 * w + floor(f0 * w / (TOP + 1.0));
  f1 = f1 * w + floor(f1 * w / (TOP + 1.0));
  vec3 c = (f0.rgb * 2.0 + f1.rgb) / 3.0;
  mat4 r = R - c.r, g = G - c.g, b = B - c.b;
  if (dots(r, r) + dots(g, g) + dots(b, b) < d) {
    e0 = f0;
    e1 = f1;
    N = same(1.0);
  }
  uvec3 p = uvec3(e0.rgb + 0.5) >> uvec3(3, 2, 3), q = uvec3(e1.rgb + 0.5) >> uvec3(3, 2, 3);
  uint c0 = (p.r << 11) | (p.g << 5) | p.b, c1 = (q.r << 11) | (q.g << 5) | q.b;
  // (the larger number first: the other way round, a block has three colours
  // and black)
  if (c0 < c1) {
    uint t = c0;
    c0 = c1;
    c1 = t;
    N = 3.0 - N;
  }
  if (c0 == c1) N = same(0.0);
  // (0, 1, 2, 3 along the line are written 0, 2, 3, 1)
  const vec4 F = vec4(1.0, 4.0, 16.0, 64.0);
  uvec4 n = uvec4(vec4(dot(N[0], F), dot(N[1], F), dot(N[2], F), dot(N[3], F)) + 0.5);
  uint s = n.x | (n.y << 8) | (n.z << 16) | (n.w << 24), hi = (s >> 1) & 0x55555555u, lo = s & 0x55555555u;
  oBlock = uvec2(c0 | (c1 << 16), ((hi ^ lo) << 1) | hi);
}`;

// BC5: red, then green, each between two values of its own, 8 steps.
const BC5 = `#define PLACE(m, n) (m)
${HEAD}
layout(location = 0) out highp uvec4 oBlock;
// (0: the high one, 7: the low one, written 0, 2, 3, 4, 5, 6, 7, 1)
uint eight(vec4 a, vec4 b) {
  uvec4 p = uvec4(a + 1.0 - step(a, vec4(0.5)) - 7.0 * step(vec4(6.5), a) + 0.5), q = uvec4(b + 1.0 - step(b, vec4(0.5)) - 7.0 * step(vec4(6.5), b) + 0.5);
  return p.x | (p.y << 3) | (p.z << 6) | (p.w << 9) | (q.x << 12) | (q.y << 15) | (q.z << 18) | (q.w << 21);
}
uvec2 one(mat4 M) {
  float lo = floor(least(M) + 0.5), hi = floor(most(M) + 0.5);
  if (hi <= lo) return uvec2(uint(hi) | (uint(hi) << 8), 0u);
  mat4 N = whole((hi - M) * (7.0 / (hi - lo)), 7.0);
  uint a = eight(N[0], N[1]), b = eight(N[2], N[3]);
  return uvec2(uint(hi) | (uint(lo) << 8) | (a << 16), (a >> 16) | (b << 8));
}
void main() {
  oBlock = block() ? uvec4(one(R), one(G)) : uvec4(0u);
}`;

const VERT = 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
// (to look at what the card reads: see _trial)
const LOOK = `precision highp float;
precision highp sampler2D;
uniform sampler2D uSrc;
layout(location = 0) out vec4 oColour;
void main() { oColour = texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0); }`;

// The formats that this card reads, or null: [plain, written as sRGB].
function formats(gl) {
  const a = gl.getExtension('WEBGL_compressed_texture_s3tc'), b = gl.getExtension('WEBGL_compressed_texture_s3tc_srgb'), c = gl.getExtension('EXT_texture_compression_bptc'), d = gl.getExtension('EXT_texture_compression_rgtc');
  if (!a || !b || !c) return null;
  return {
    bc1: [a.COMPRESSED_RGB_S3TC_DXT1_EXT, b.COMPRESSED_SRGB_S3TC_DXT1_EXT],
    bc7: [c.COMPRESSED_RGBA_BPTC_UNORM_EXT, c.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT],
    bc5: d && [d.COMPRESSED_RED_GREEN_RGTC2_EXT, 0],
  };
}

const HOW = { photo: 'bc1', colour: 'bc7', both: 'bc7', normal: 'bc7', pair: 'bc5' };
const ALONE = { both: 1, normal: 2 }; // (see uKind)
const BYTES = { bc1: 8, bc7: 16, bc5: 16 }; // (of a block)
const side = (n, l) => Math.max(1, n >> l), blocks = (n) => (n + 3) >> 2;
const sizeOf = (im) => [im.naturalWidth || im.width || 0, im.naturalHeight || im.height || 0];
const soon = () => new Promise((r) => setTimeout(r, 0));

// ----------------------------------------------------------------- packer ---
// One for each world. force: on a computer without a graphics card too (tests).
export class Packer {
  constructor(renderer, { on = true, force = false } = {}) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.can = on && (force || !SOFT.test(cardString(this.gl))) ? formats(this.gl) : null;
    this.on = !!this.can;
    this.good = false; // (after the trial)
    this.how = { ...HOW };
    this.patience = 20000;
    this.mine = new WeakMap(); // picture: what became of it
    this.jobs = []; // to be drawn on the sheets
    this.flying = []; // drawn, not yet in their texture
    this.pool = []; // textures that lend themselves to one picture after the other
    this.buffers = [];
    this.stats = { state: !on ? 'non demandé' : this.on ? '' : 'carte sans ces formats', pictures: 0, before: 0, after: 0, ms: 0, longest: 0 };
    if (!this.on) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mat = (fragmentShader, more) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms: { uSrc: { value: null }, ...more }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const uni = () => ({ uRows: { value: new Int32Array(15) }, uKind: { value: new THREE.Vector2() } });
    this.mats = { bc7: mat(BC7, uni()), bc1: mat(BC1, uni()), look: mat(LOOK) };
    if (this.can.bc5) this.mats.bc5 = mat(BC5, uni());
    const sheet = (format) => new THREE.WebGLRenderTarget(WIDE, 180, { format, type: THREE.UnsignedIntType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
    this.sheets = { bc1: sheet(THREE.RGIntegerFormat), bc7: sheet(THREE.RGBAIntegerFormat) };
    this.sheets.bc5 = this.sheets.bc7;
    this.small = new THREE.WebGLRenderTarget(LEAST, LEAST, { depthBuffer: false, generateMipmaps: false });
    this.turn = this.seen = 0; // (see _look)
    this._gone = (e) => e.target !== quiet && this._drop(e.target);
  }

  // ------------------------------------------------------------- the work ---
  // The programs: asked for first, so that the pictures can be packed while
  // those of the landscape are written.
  compile() {
    if (!this.on) return;
    const r = this.renderer, old = r.getRenderTarget();
    for (const k in this.mats) {
      this.quad.material = this.mats[k];
      r.setRenderTarget(this.sheets[k] || this.small);
      r.compile(this.quad, this.cam);
    }
    r.setRenderTarget(old);
    this.asked = true;
  }

  // A little of the work, before each picture. bands: how many the card may
  // draw (half a millisecond each on a modest one). True: there is some left.
  update(bands = 1) {
    if (!this.on) return false;
    const t0 = performance.now();
    try {
      if (this.gl.isContextLost()) this.on = false;
      else if (this._ready()) {
        this._land(bands);
        // (one thing at a time during the ride: a picture sent, or a band drawn)
        const sent = this._look(bands);
        for (let n = sent; n < bands && this.jobs.length && this.flying.length < 6; n++) this._draw(this.jobs[0]);
      }
    } catch (e) {
      this._stop(e);
    }
    const ms = performance.now() - t0;
    this.stats.ms += ms;
    this.stats.longest = Math.max(this.stats.longest, ms);
    return this.busy;
  }

  // For the report of the loading.
  get summary() {
    const t = this.stats;
    return `${t.state}${t.pictures ? ` : ${t.pictures} images, ${Math.round(t.before)} Mo → ${Math.round(t.after)} Mo, ${Math.round(t.ms)} ms` : ''}`;
  }

  get busy() {
    return this.on && (!this.good || this.jobs.length > 0 || this.flying.length > 0);
  }

  // Before the start: all that is on its way, until it is done, but never more
  // than some seconds in all (`patience`): the rest is done during the ride.
  all(over = () => false) {
    return this._until(() => !this.busy, over);
  }

  // Before the start: this picture, now. False: three.js has to send it.
  async send(tex, over = () => false) {
    if (!this.on || !tex.userData.pack || !this._fits(tex)) return false;
    if (!(await this._until(() => this.good && this.lent < LENT, over))) return false;
    if (!this.mine.has(tex)) this._begin(tex);
    this.update(4);
    return this.on;
  }

  async _until(done, over) {
    let last = performance.now();
    while (this.on && !done()) {
      if (over() || this.patience < 0) return false;
      this.update(8);
      this.gl.flush();
      await soon();
      const t = performance.now();
      this.patience -= t - last;
      last = t;
    }
    return this.on;
  }

  _ready() {
    if (this.good) return true;
    if (this.trying) return false;
    const P = this.renderer.properties, list = Object.values(this.mats);
    if (!this.asked) this.compile();
    if (!list.every((m) => P.get(m).currentProgram && P.get(m).currentProgram.isReady())) return false;
    this.trying = this._trial().then(
      () => (this.good = this.on),
      (e) => this._stop(e)
    );
    return false;
  }

  // three.js has it on the card, as it is now.
  _there(tex) {
    const P = this.renderer.properties;
    return P.has(tex) && !!P.get(tex).__webglTexture && P.get(tex).__version === tex.version;
  }

  _fits(tex) {
    const im = tex.image, how = this.can[this.how[tex.userData.pack]];
    if (!im || !tex.version || !how || !how[tex.colorSpace === THREE.SRGBColorSpace ? 1 : 0] || tex.type !== THREE.UnsignedByteType || tex.mipmaps.length) return false;
    const [w, h] = sizeOf(im);
    if (!(w >= LEAST && h >= LEAST) || w % 4 || h % 4 || w > 8192 || h > 8192) return false;
    if (tex.isDataArrayTexture) return !!im.data;
    return this._there(tex) || (im.complete !== false && im.data !== null);
  }

  // New pictures: those that three.js has sent (one look out of 16 is enough),
  // those that will be shown at once. Returns how many had to be sent (`most` at
  // most).
  _look(most) {
    let sent = 0;
    if (++this.turn % 16 && this.seen === news) return sent;
    this.seen = news;
    for (const ref of known) {
      const tex = ref.deref();
      if (!tex) {
        known.delete(ref);
        continue;
      }
      const was = this.mine.get(tex);
      if (was && was.version === tex.version) continue;
      if (was) this._drop(tex); // (another picture in the same texture)
      const there = this._there(tex);
      if ((!there && !tex.userData.packNow) || !this._fits(tex)) continue;
      if (there) this._begin(tex);
      else if (sent < most && this.lent < LENT) {
        this._begin(tex);
        sent++;
      } else this.seen = -1; // (at the next picture)
    }
    return sent;
  }

  // Our textures that show a picture now.
  get lent() {
    let n = 0;
    for (const p of this.pool) if (!p.free) n++;
    return n;
  }

  _begin(tex) {
    const im = tex.image, [w, h] = sizeOf(im), how = this.how[tex.userData.pack], depth = tex.isDataArrayTexture ? im.depth : 0;
    const levels = tex.minFilter === THREE.LinearFilter || tex.minFilter === THREE.NearestFilter ? 1 : Math.floor(Math.log2(Math.max(w, h))) + 1;
    // (where each size begins on the sheet, and where the last one ends)
    const rows = [0];
    for (let l = 0; l < levels; l++) rows.push(rows[l] + Math.ceil((blocks(side(w, l)) * blocks(side(h, l))) / WIDE));
    // from: the texture to read; out: the compressed one; lent: one of ours,
    // which shows the picture in the meantime
    const job = { tex, how, w, h, levels, depth, rows, version: tex.version, format: this.can[how][tex.colorSpace === THREE.SRGBColorSpace ? 1 : 0], data: depth ? im.data : null, row: 0, layer: 0, left: Math.max(1, depth), from: null, out: null, lent: null, dead: false, done: false };
    this.mine.set(tex, job);
    tex.addEventListener('dispose', this._gone);
    this.jobs.push(job);
    if (!depth && this._there(tex)) job.from = tex;
    else if (!depth) this._lend(job);
    return job;
  }

  // A band of the sheet of a picture. The last one: the sheet goes into a buffer
  // of the card.
  _draw(job) {
    const { tex, how, rows } = job, gl = this.gl, m = this.mats[how], u = m.uniforms, sheet = this.sheets[how], end = rows[job.levels], n = Math.min(BAND, end - job.row);
    if (!job.from) this._lend(job);
    if (sheet.height < end) sheet.setSize(WIDE, end);
    u.uRows.value.fill(1e6);
    u.uRows.value.set(rows);
    u.uSrc.value = job.from;
    u.uKind.value.set(tex.colorSpace === THREE.SRGBColorSpace ? 1 : 0, ALONE[tex.userData.pack] || 0);
    m.uniformsNeedUpdate = true;
    sheet.scissorTest = true;
    sheet.scissor.set(0, job.row, WIDE, n);
    job.row += n;
    const last = job.row === end;
    this._pass(m, sheet, last && (() => this._copy(job, end)));
    if (!last) return;
    job.row = 0;
    if (++job.layer < job.depth) {
      job.from = null; // (the next layer, in the same texture)
      return;
    }
    this.jobs.shift();
    job.data = null;
    if (job.depth) this._back(job);
  }

  _copy(job, rows) {
    const gl = this.gl, size = rows * WIDE * BYTES[job.how], i = this.buffers.findIndex((b) => b.size >= size);
    const b = i < 0 ? { gl: gl.createBuffer(), size } : this.buffers.splice(i, 1)[0];
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b.gl);
    if (i < 0) gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_COPY);
    gl.readPixels(0, 0, WIDE, rows, job.how === 'bc1' ? gl.RG_INTEGER : gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.flying.push({ job, layer: job.layer, buffer: b, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) });
  }

  // One drawing of ours, between those of the landscape.
  _pass(material, target, then) {
    const r = this.renderer, old = r.getRenderTarget(), face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel(), auto = r.autoClear;
    this.quad.material = material;
    r.autoClear = false;
    r.setRenderTarget(target);
    try {
      r.render(this.quad, this.cam);
      if (then) then();
    } finally {
      r.setRenderTarget(old, face, level);
      r.autoClear = auto;
    }
  }

  // A picture that three.js has not sent: into a texture of ours, which serves
  // for the next ones too (no room to be made on the card during the ride). It
  // is shown from there until its own is ready.
  _lend(job) {
    const { tex, w, h, depth } = job, r = this.renderer;
    let p = job.lent;
    if (!p) {
      const data = !!(depth || tex.isDataTexture), key = [w, h, data, tex.format, tex.colorSpace, tex.flipY, tex.premultiplyAlpha, tex.unpackAlignment, job.levels].join();
      p = this.pool.find((q) => q.free && q.key === key);
      if (!p) {
        if (this.pool.length >= LENT) this._less();
        const t = data ? new THREE.DataTexture(null, w, h) : new THREE.Texture();
        for (const k of ['format', 'colorSpace', 'flipY', 'premultiplyAlpha', 'unpackAlignment']) t[k] = tex[k];
        t.generateMipmaps = job.levels > 1;
        t.minFilter = job.levels > 1 ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        t.magFilter = THREE.LinearFilter;
        this.pool.push((p = { key, tex: t, free: true }));
      }
      p.free = false;
      job.lent = p;
    }
    const n = depth ? job.data.length / depth : 0;
    p.tex.image = depth ? { data: job.data.subarray(job.layer * n, (job.layer + 1) * n), width: w, height: h } : tex.image;
    p.tex.needsUpdate = true;
    r.initTexture(p.tex);
    p.tex.image = { data: null, width: w, height: h };
    job.from = p.tex;
    if (depth) return;
    const own = r.properties.get(p.tex).__webglTexture;
    this._manner(this.gl.TEXTURE_2D, own, tex);
    this.renderer.state.unbindTexture();
    this._give(tex, own);
    if (tex.onUpdate) tex.onUpdate(tex); // (sent: the page does not need it any more)
  }

  // (a large one does not stay: there is one every few minutes)
  _back(job) {
    if (job.lent) job.lent.free = true;
    if (job.lent && job.w * job.h > 1048576) this._less();
    job.lent = null;
  }

  _less() {
    for (const p of this.pool) if (p.free) p.tex.dispose();
    this.pool = this.pool.filter((p) => !p.free);
  }

  // For three.js: this picture is on the card, in that texture.
  _give(tex, texture) {
    const p = this.renderer.properties.get(tex);
    p.__webglTexture = texture;
    p.__version = tex.version;
  }

  // Its wrapping and its filters, as three.js would set them. (It stays bound.)
  _manner(target, texture, tex) {
    const gl = this.gl, s = this.renderer.state, e = this.renderer.extensions.get('EXT_texture_filter_anisotropic');
    const wrap = { [THREE.RepeatWrapping]: gl.REPEAT, [THREE.ClampToEdgeWrapping]: gl.CLAMP_TO_EDGE, [THREE.MirroredRepeatWrapping]: gl.MIRRORED_REPEAT };
    const filter = { [THREE.NearestFilter]: gl.NEAREST, [THREE.NearestMipmapNearestFilter]: gl.NEAREST_MIPMAP_NEAREST, [THREE.NearestMipmapLinearFilter]: gl.NEAREST_MIPMAP_LINEAR, [THREE.LinearFilter]: gl.LINEAR, [THREE.LinearMipmapNearestFilter]: gl.LINEAR_MIPMAP_NEAREST, [THREE.LinearMipmapLinearFilter]: gl.LINEAR_MIPMAP_LINEAR };
    s.activeTexture(gl.TEXTURE0);
    s.bindTexture(target, texture);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap[tex.wrapS]);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap[tex.wrapT]);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter[tex.magFilter]);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter[tex.minFilter]);
    if (e) gl.texParameterf(target, e.TEXTURE_MAX_ANISOTROPY_EXT, Math.max(1, Math.min(tex.anisotropy, this.renderer.capabilities.getMaxAnisotropy())));
  }

  // The sheets that the card has finished become textures.
  _land(most) {
    const gl = this.gl;
    for (let n = 0; n < most && this.flying.length; n++) {
      const f = this.flying[0];
      if (!f.job.dead && gl.getSyncParameter(f.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      this.flying.shift();
      gl.deleteSync(f.sync);
      if (!f.job.dead) this._fill(f);
      if (this.buffers.length < LENT) this.buffers.push(f.buffer);
      else gl.deleteBuffer(f.buffer.gl);
    }
  }

  // (each size in one go: the driver would otherwise take back what it has of
  // it, and wait for the card)
  _fill({ job, layer, buffer }) {
    const gl = this.gl, s = this.renderer.state, { w, h, levels, depth, rows, format } = job, target = depth ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, size = BYTES[job.how];
    if (!job.out) {
      job.out = gl.createTexture();
      this._manner(target, job.out, job.tex);
      if (depth) gl.texStorage3D(target, levels, format, w, h, depth);
      else gl.texStorage2D(target, levels, format, w, h);
    } else {
      s.activeTexture(gl.TEXTURE0);
      s.bindTexture(target, job.out);
    }
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer.gl);
    for (let l = 0; l < levels; l++) {
      const lw = side(w, l), lh = side(h, l), bytes = blocks(lw) * blocks(lh) * size, at = rows[l] * WIDE * size;
      if (depth) gl.compressedTexSubImage3D(target, l, 0, 0, layer, lw, lh, 1, format, bytes, at);
      else gl.compressedTexSubImage2D(target, l, 0, 0, lw, lh, format, bytes, at);
    }
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    s.unbindTexture();
    if (--job.left === 0) this._finish(job);
  }

  // The compressed one takes the place of the other.
  _finish(job) {
    const { tex } = job, P = this.renderer.properties, st = this.stats, px = (job.w * job.h * Math.max(1, job.depth) * (job.levels > 1 ? 4 / 3 : 1)) / 1048576;
    if (!job.lent && P.has(tex) && P.get(tex).__webglInit) {
      quiet = tex;
      tex.dispose(); // (what three.js had sent)
      quiet = null;
    }
    this._give(tex, job.out);
    this._back(job);
    job.done = true;
    job.from = null;
    if (job.depth && tex.onUpdate) tex.onUpdate(tex);
    this.renderer.info.memory.textures++;
    st.pictures++;
    st.before += px * (tex.format === THREE.RGFormat ? 2 : 4);
    st.after += (px * BYTES[job.how]) / 16;
  }

  // This picture is no longer wanted, or it has changed.
  _drop(tex) {
    const job = this.mine.get(tex), P = this.renderer.properties;
    if (!job) return;
    const now = P.has(tex) ? P.get(tex).__webglTexture : null, lent = job.lent && P.get(job.lent.tex).__webglTexture;
    this.mine.delete(tex);
    tex.removeEventListener('dispose', this._gone);
    job.dead = true;
    const i = this.jobs.indexOf(job);
    if (i >= 0) this.jobs.splice(i, 1);
    if (now && (now === job.out || now === lent)) P.remove(tex);
    if (job.out) this.gl.deleteTexture(job.out);
    if (job.done) this.renderer.info.memory.textures--;
    this._back(job);
  }

  // Something is wrong: what is packed stays, the rest is left to three.js. (A
  // picture that is shown from a texture of ours keeps it.)
  _stop(e) {
    if (!this.on) return;
    this.on = false;
    this.stats.state = String((e && e.message) || e);
    console.warn('packed pictures', this.stats.state);
    for (const f of this.flying.splice(0)) {
      this.gl.deleteBuffer(f.buffer.gl);
      if (f.job.out && !f.job.done) this.gl.deleteTexture(f.job.out);
      if (!f.job.done) f.job.out = null;
    }
    this.jobs.length = 0;
    this.rest();
  }

  // What only served to make them. (More of it is made if it is needed.)
  rest() {
    if (!this.mats) return;
    for (const b of this.buffers.splice(0)) this.gl.deleteBuffer(b.gl);
    this._less();
    if (!this.jobs.length && this.sheets.bc7.height > 180) this.sheets.bc7.setSize(WIDE, 180);
  }

  // Once at each start: a small picture there and back, in each format. A driver
  // that gets one wrong must not touch the others: BC7 will do instead of BC1,
  // what BC5 was for stays as it is, and without BC7 there is no more to do.
  async _trial() {
    const N = LEAST, d = new Uint8Array(N * N * 4), px = new Uint8Array(N * N * 4), without = [];
    for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
      const k = ((x >> 4) + (y >> 4)) & 1;
      d[o] = 40 + x + 30 * k;
      d[o + 1] = 200 - y;
      d[o + 2] = 60 + ((x + y) >> 1) + 20 * k;
      d[o + 3] = 255 - (x >> 1) - (y & 1) * 60;
    }
    const lin = (v) => 255 * (v <= 10.3 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    for (const kind of ['both', 'photo', 'pair']) {
      const how = this.how[kind], two = kind === 'pair';
      if (!this.can[how]) continue;
      const t = new THREE.DataTexture(d, N, N);
      if (!two) t.colorSpace = THREE.SRGBColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.userData.pack = kind;
      t.needsUpdate = true;
      const job = this._begin(t), t0 = performance.now();
      while (this.jobs.length) this._draw(this.jobs[0]);
      while (!job.done) {
        // (the card may have all the programs of the landscape to write first)
        const wait = performance.now() - t0;
        if (!this.on || this.gl.isContextLost() || wait > 180000) throw new Error('pas de réponse');
        this.gl.flush();
        await new Promise((r) => setTimeout(r, wait < 5000 ? 0 : 100));
        this._land(1);
      }
      this.mats.look.uniforms.uSrc.value = t;
      this._pass(this.mats.look, this.small);
      await this.renderer.readRenderTargetPixelsAsync(this.small, 0, 0, N, N, px);
      let sum = 0, n = 0;
      for (let i = 0; i < d.length; i++) {
        if (i % 4 > (two ? 1 : 3)) continue;
        sum += Math.abs(px[i] - (two ? d[i] : i % 4 < 3 ? lin(d[i]) : kind === 'both' ? d[i] : 255));
        n++;
      }
      t.dispose();
      if (sum / n < 4) continue;
      if (kind === 'both') throw new Error(`écart de ${(sum / n).toFixed(1)}`);
      without.push(how);
      this.how[kind] = two ? '' : 'bc7';
    }
    Object.assign(this.stats, { state: without.length ? `oui, sans ${without.join(' ni ')}` : 'oui', pictures: 0, before: 0, after: 0 });
  }

  // The end of this world.
  dispose() {
    if (!this.mats) return;
    this.on = false;
    for (const ref of known) {
      const tex = ref.deref(), job = tex && this.mine.get(tex);
      if (!job) continue;
      tex.removeEventListener('dispose', this._gone);
      if (job.out) this.gl.deleteTexture(job.out);
    }
    this.mine = new WeakMap();
    this.jobs.length = 0;
    for (const f of this.flying.splice(0)) this.gl.deleteBuffer(f.buffer.gl);
    for (const p of this.pool.splice(0)) p.tex.dispose();
    this.rest();
    for (const m of Object.values(this.mats)) m.dispose();
    for (const t of [this.sheets.bc1, this.sheets.bc7, this.small]) t.dispose();
    this.quad.geometry.dispose();
    this.mats = null;
  }
}
