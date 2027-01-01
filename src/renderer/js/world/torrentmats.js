// The look of the mountain streams: their surface (strip), the water of the
// falls (veil) and the mist at their feet. The shapes come from torrents.js.
import * as THREE from 'three';
import { NOISE_GLSL } from './sky.js';
import { DAY_GLSL } from './light.js';
import { mulberry32 } from './noise.js';
import { atOnce, paint, painting } from './slices.js';

// ------------------------------------------------------------- pictures ---
// (made once, in small functions called for every row: the engine compiles
// them early, a long loop would run slowly to its end)
const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v + 0.5);

// to[o..] = the sum of four rows of `from`, weighted
function blend(to, o, n, from, a, b, c, d, w, k) {
  const p = w[k], q = w[k + 1], r = w[k + 2], s = w[k + 3];
  for (let x = 0; x < n; x++) to[o + x] = from[a + x] * p + from[b + x] * q + from[c + x] * r + from[d + x] * s;
}
function along(V, S, o, M, L, r, nx, w, at) {
  for (let x = 0, k = 0; x < M; x++, k += 8) {
    const i = at[x], a = L[r + (i ? i - 1 : nx - 1)], b = L[r + i], c = L[r + ((i + 1) % nx)], d = L[r + ((i + 2) % nx)];
    V[o + x] = a * w[k] + b * w[k + 1] + c * w[k + 2] + d * w[k + 3];
    S[o + x] = a * w[k + 4] + b * w[k + 5] + c * w[k + 6] + d * w[k + 7];
  }
}
// Slopes of a smooth random relief of nx * ny bumps that repeats, on a grid
// of M x M (root mean square 1).
function slopes(rnd, nx, ny, M) {
  const L = new Float32Array(nx * ny), V = new Float32Array(ny * M), S = new Float32Array(ny * M), a = new Float32Array(M * M), b = new Float32Array(M * M);
  for (let i = 0; i < L.length; i++) L[i] = rnd() * 2 - 1;
  const spline = (c) => {
    const w = new Float32Array(M * 8), at = new Int32Array(M);
    for (let x = 0; x < M; x++) {
      const u = (x / M) * c, i = Math.floor(u), f = u - i, g = 1 - f;
      at[x] = i;
      w.set([(g * g * g) / 6, (3 * f * f * f - 6 * f * f + 4) / 6, (3 * g * g * g - 6 * g * g + 4) / 6, (f * f * f) / 6, (-g * g) / 2, (3 * f * f - 4 * f) / 2, (4 * g - 3 * g * g) / 2, (f * f) / 2], x * 8);
    }
    return [w, at];
  };
  const [wx, ix] = spline(nx), [wy, iy] = spline(ny), at = (y, j) => ((iy[y] + j + ny) % ny) * M;
  for (let j = 0; j < ny; j++) along(V, S, j * M, M, L, j * nx, nx, wx, ix);
  for (let y = 0; y < M; y++) {
    blend(a, y * M, M, S, at(y, -1), at(y, 0), at(y, 1), at(y, 2), wy, y * 8);
    blend(b, y * M, M, V, at(y, -1), at(y, 0), at(y, 1), at(y, 2), wy, y * 8 + 4);
  }
  let q = 0;
  for (let o = 0; o < M * M; o += 3) q += a[o] * a[o] + b[o] * b[o];
  q = 1 / Math.sqrt(q / Math.ceil((M * M) / 3));
  return { a, b, q };
}

// Points X, Y (0..1) pushed by a relief
function push(X, Y, o, n, a, b, M, kx, ky) {
  const m = M - 1;
  for (const e = o + n; o < e; o++) {
    const x = X[o] * M, y = Y[o] * M, x0 = Math.floor(x), y0 = Math.floor(y), p = x - x0, q = y - y0;
    const c = (y0 & m) * M, d = ((y0 + 1) & m) * M, i = x0 & m, j = (x0 + 1) & m;
    const w0 = (1 - p) * (1 - q), w1 = p * (1 - q), w2 = (1 - p) * q, w3 = p * q;
    X[o] += (a[c + i] * w0 + a[c + j] * w1 + a[d + i] * w2 + a[d + j] * w3) * kx;
    Y[o] += (b[c + i] * w0 + b[c + j] * w1 + b[d + i] * w2 + b[d + j] * w3) * ky;
  }
}

// What the four corners o, p, q, r of a square hold (1), laid in D (N x N)
function lay(D, N, X, Y, o, p, q, r) {
  const A = N - 1, x0 = X[o], y0 = Y[o], ux = X[p] - x0, uy = Y[p] - y0, vx = X[q] - x0, vy = Y[q] - y0, tx = X[r] - X[q] - ux, ty = Y[r] - Y[q] - uy;
  const nu = Math.ceil(Math.max(Math.abs(ux), Math.abs(uy), Math.abs(ux + tx), Math.abs(uy + ty)) - 0.1) || 1, nv = Math.ceil(Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vx + tx), Math.abs(vy + ty)) - 0.1) || 1, w = 1 / (nu * nv);
  for (let j = 0; j < nv; j++) {
    const v = (j + 0.5) / nv;
    for (let i = 0; i < nu; i++) {
      const u = (i + 0.5) / nu, x = x0 + ux * u + vx * v + tx * u * v, y = y0 + uy * u + vy * v + ty * u * v, xi = Math.floor(x), yi = Math.floor(y), f = (x - xi) * w, g = y - yi;
      const c = xi & A, d = (xi + 1) & A, e = (yi & A) * N, h = ((yi + 1) & A) * N;
      D[e + c] += (w - f) * (1 - g);
      D[e + d] += f * (1 - g);
      D[h + c] += (w - f) * g;
      D[h + d] += f * g;
    }
  }
}

// Mean over 2 r + 1 texels, along x then along y, on a picture that repeats.
function slide(a, b, o, W, r, k) {
  let s = 0;
  for (let i = -r; i <= r; i++) s += a[o + ((i + W) % W)];
  for (let x = 0; x < W; x++) {
    b[o + x] = s * k;
    s += a[o + (x + r + 1 < W ? x + r + 1 : x + r + 1 - W)] - a[o + (x < r ? x - r + W : x - r)];
  }
}
function drop(b, out, S, o, p, q, W, k) {
  for (let x = 0; x < W; x++) {
    out[o + x] = S[x] * k;
    S[x] += b[p + x] - b[q + x];
  }
}
function smear(src, W, H, r, times) {
  const k = 1 / (2 * r + 1), b = new Float32Array(W * H), out = new Float32Array(W * H), S = new Float32Array(W);
  for (let t = 0; t < times; t++) {
    for (let y = 0; y < H; y++) slide(t ? out : src, b, y * W, W, r, k);
    S.fill(0);
    for (let i = -r; i <= r; i++) for (let x = 0, o = ((i + H) % H) * W; x < W; x++) S[x] += b[o + x];
    for (let y = 0; y < H; y++) drop(b, out, S, y * W, ((y + r + 1) % H) * W, ((y - r + H) % H) * W, W, k);
  }
  return out;
}

// The rank of each value: 0.7 where 70 % of the picture is lower.
function count(D, o, n, H, k) {
  for (const e = o + n; o < e; o++) H[1 + ((D[o] * k) | 0)]++;
}
function place(D, o, n, H, k, to) {
  for (const e = o + n; o < e; o++) {
    const t = D[o] * k, j = t | 0;
    to[o] = H[j] + (H[j + 1] - H[j]) * (t - j);
  }
}
function rank(D, N, top) {
  const K = 4096, H = new Float32Array(K + 2), k = K / top, to = new Float32Array(N * N);
  for (let o = 0; o < N * N; o++) if (D[o] > top - 1e-3) D[o] = top - 1e-3;
  for (let y = 0; y < N; y++) count(D, y * N, N, H, k);
  for (let i = 0; i < K; i++) H[i + 1] += H[i];
  for (let i = 0; i <= K; i++) H[i] /= N * N;
  for (let y = 0; y < N; y++) place(D, y * N, N, H, k, to);
  return to;
}

function write(out, o, N, L, soft, cloud, u, d) {
  for (let x = 0; x < N; x++) {
    const i = o + x, k = i * 4;
    out[k] = byte(L[i] * 255);
    out[k + 1] = byte(127.5 + 420 * (soft[o + ((x + 1) & (N - 1))] - soft[o + ((x - 1) & (N - 1))]));
    out[k + 2] = byte(127.5 + 640 * (soft[d + x] - soft[u + x]));
    out[k + 3] = byte(127.5 + 400 * (cloud[i] - 0.5));
  }
}

// Foam as currents gather it: spread evenly, then pushed about at three
// sizes (bumps across and along, how far, grid). It is left in threads that
// join in knots around stretched holes.
// Red: its rank; green, blue: slopes of its relief; alpha: the same, soft.
const PUSH = [[7, 3, 0.42, 32], [16, 7, 0.4, 64], [38, 17, 0.36, 128]];
const LACE_N = 256;
export const lacePixels = () => atOnce(lace());
function* lace() {
  const N = LACE_N, G = 128, W = G + 1, rnd = mulberry32(5), X = new Float32Array(W * W), Y = new Float32Array(W * W), D = new Float32Array(N * N);
  for (let o = 0; o < W * W; o++) {
    X[o] = (o % W) / G;
    Y[o] = Math.floor(o / W) / G;
  }
  for (const [nx, ny, far, M] of PUSH) {
    yield;
    const { a, b, q } = slopes(rnd, nx, ny, M);
    for (let j = 0; j < W; j++) push(X, Y, j * W, W, a, b, M, (q * far) / nx, (q * far) / ny);
  }
  for (let o = 0; o < W * W; o++) {
    X[o] *= N;
    Y[o] *= N;
  }
  for (let j = 0; j < G; j++) {
    if (j % 16 === 0) yield;
    for (let i = 0, o = j * W; i < G; i++, o++) lay(D, N, X, Y, o, o + 1, o + W, o + W + 1);
  }
  yield;
  const L = rank(smear(D, N, N, 1, 1), N, 4);
  yield;
  const soft = smear(L, N, N, 2, 1);
  yield;
  const cloud = smear(soft, N, N, 8, 2), out = new Uint8Array(N * N * 4);
  yield;
  for (let y = 0; y < N; y++) write(out, y * N, N, L, soft, cloud, ((y - 1) & (N - 1)) * N, ((y + 1) & (N - 1)) * N);
  return { data: out, w: N, h: N };
}

// Falling water. Across: metres; upwards: the time at which it left the lip.
// Drops drawn as short streaks (what the eye keeps of them), in strands that
// last and in clumps with a head and a tail torn by the air.
// Red: how thick; blue: a few drops thrown clear; green, alpha: slopes.
const FALL_W = 256, FALL_H = 512;
export const fallPixels = () => atOnce(falls());
function* falls() {
  const W = FALL_W, H = FALL_H, rnd = mulberry32(3), D = new Float32Array(W * H), S = new Float32Array(W * H);
  const bell = () => rnd() + rnd() + rnd() - 1.5;
  const streak = (T, x, y, w, l, a) => {
    const r = Math.ceil(w * 2), x0 = Math.floor(x), n = Math.ceil(l), y0 = Math.floor(y);
    for (let i = -r; i <= r; i++) {
      const d = (x0 + i + 0.5 - x) / w, k = a * Math.max(0, 1 - (d * d) / 4) ** 2;
      if (k < 1e-3) continue;
      const c = (x0 + i) & (W - 1);
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        T[((y0 + j) & (H - 1)) * W + c] += k * Math.min(1, t * 6) * (1 - t) * (1 - t * 0.5);
      }
    }
  };
  for (let s = 0; s < 34; s++) {
    if (s % 6 === 0) yield;
    const x = ((s + rnd()) / 34) * W, w = 1.2 + 3 * rnd() * rnd(), a = 0.08 + 0.2 * rnd(), k = 18 + rnd() * 24;
    for (let q = 0; q < k; q++) streak(D, x + bell() * w * 2, rnd() * H, 0.8 + rnd() * 0.8, 40 + 120 * rnd(), a * (0.5 + rnd()));
  }
  // (each in its own square: no hole that would be noticed at every repeat)
  const CX = 12, CY = 12;
  for (let c = 0; c < CX * CY; c++) {
    if (c % 24 === 0) yield;
    const big = rnd() ** 2.2, x = (((c % CX) + rnd()) / CX) * W, y = ((((c / CX) | 0) + rnd()) / CY) * H, w = 3 + 11 * big, l = 40 + 120 * big * (0.6 + 0.8 * rnd()), n = 16 + 60 * big;
    for (let q = 0; q < n; q++) {
      const t = rnd() ** 1.7, b = w * (0.35 + 1.1 * Math.sqrt(t)) * (1 - 0.25 * t);
      streak(D, x + bell() * b * 1.1, y + t * l, 0.7 + rnd() * 0.8, 10 + 34 * rnd() * (0.5 + t), (0.5 - 0.32 * t) * (0.4 + rnd()));
    }
  }
  for (let q = 0; q < 900; q++) {
    const b = rnd();
    streak(S, rnd() * W, rnd() * H, 0.7 + 0.7 * b * b, 10 + 26 * rnd(), 0.4 + 0.9 * b);
  }
  yield;
  const soft = smear(D, W, H, 2, 2), out = new Uint8Array(W * H * 4);
  for (let y = 0, o = 0; y < H; y++) {
    if (y % 128 === 0) yield;
    const u = ((y - 4) & (H - 1)) * W, d = ((y + 4) & (H - 1)) * W;
    for (let x = 0; x < W; x++, o++) {
      out[o * 4] = byte(D[o] * 160);
      out[o * 4 + 1] = byte(127.5 + 250 * (soft[y * W + ((x + 1) & (W - 1))] - soft[y * W + ((x - 1) & (W - 1))]));
      out[o * 4 + 2] = byte(S[o] * 230);
      out[o * 4 + 3] = byte(127.5 + 250 * (soft[d + x] - soft[u + x]));
    }
  }
  return { data: out, w: W, h: H };
}

// (painted a little at a time, see paint() in slices.js; one that was asked for
// by a 3D the rider has left is not there: again)
const made = {};
function* painted(t, pixels) {
  yield;
  const { data, w, h } = yield* pixels();
  t.image = { data, width: w, height: h };
  t.needsUpdate = true;
}
function picture(name, pixels) {
  const old = made[name];
  if (old && (old.version || old.userData.asked === painting.for)) return old;
  const t = new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.userData.asked = painting.for;
  paint(painted(t, pixels), 'eau');
  return (made[name] = t);
}

// (the foam, for the rivers too: see water.js)
export const laceTexture = () => picture('lace', lace);

// -------------------------------------------------------------- shaders ---
// ---- the shadows of the trees and of the stones (see shadows.js: the first
// box is around the rider, the last one goes far; none in low quality).
// One reading is enough: the card already mixes four texels.
const SHADE = `
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF) && NUM_DIR_LIGHT_SHADOWS > 0
#define SHADE
uniform highp sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
#endif
// (Direct3D has no such reading with a level at the corners of a mesh: the
// program would not compile there, and the graphics card lets go of everything)
#ifdef AT_CORNERS
#define LIT(map, at) texture(map, at)
#else
#define LIT(map, at) textureGrad(map, at, vec2(0.0), vec2(0.0))
#endif
float inSun(vec3 p, vec3 q) {
  #ifdef SHADE
  vec2 a = min(p.xy, 1.0 - p.xy), b = min(q.xy, 1.0 - q.xy);
  if (min(a.x, a.y) > 0.05 && p.z < 1.0) return LIT(directionalShadowMap[0], p);
  if (min(b.x, b.y) > 0.0 && q.z < 1.0) return LIT(directionalShadowMap[NUM_DIR_LIGHT_SHADOWS - 1], q);
  #endif
  return 1.0;
}
// Mean over about 1 m: drops and mist are thick, no sharp edge on them (for
// the corners of a mesh)
float inHaze(vec3 p, vec3 q) {
  const vec4 d = vec4(0.005, 0.0007, 0.0, -1.0);
  return 0.2 * (inSun(p, q) + inSun(p + d.xzz, q + d.yzz) + inSun(p + d.xzz * d.w, q + d.yzz * d.w) + inSun(p + d.zxz, q + d.zyz) + inSun(p + d.zxz * d.w, q + d.zyz * d.w));
}
varying vec3 vNear; // this point in the two boxes
varying vec3 vWide;`;
const COMMON = `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uSunK;
uniform vec3 uSun;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec2 uFar; // fades away between these distances (m)
varying vec3 vRel; // from the eye to this point (m)
${SHADE}
${NOISE_GLSL}
// what a white surface sends back: the lights of the scene (world.js) / pi
${DAY_GLSL}
#define SUNLIGHT (vec3(0.764, 0.685, 0.564) * dySunK.rgb * dySunK.w)
#define SKYLIGHT (vec3(0.285, 0.327, 0.398) * dySkyK.rgb)
#define LANDLIGHT (vec3(0.046, 0.058, 0.018) * dyAllK.rgb)
vec3 around(float up) { return mix(LANDLIGHT, SKYLIGHT, 0.5 + 0.5 * up); }
// What has a colour of its own in the water (the dark banks it mirrors, the glass
// of a fall, the bed) goes out with the day: 1 until the end of dusk, whatever the
// weather, then the light that is left on the land (or it would shine in the night).
vec3 dim() { return 1.0 - (1.0 - smoothstep(0.03, 0.08, dyLow.g)) * (1.0 - dyAllK.rgb); }
// A colour of the screen, back to the light it stands for (the inverse of
// three.js's ACES curve): the sky is drawn as it is seen.
vec3 toLight(vec3 c) {
  #ifdef TONE_MAPPING
  const mat3 O = mat3(0.643038, 0.059269, 0.005962, 0.311187, 0.931436, 0.063929, 0.045775, 0.009295, 0.930118);
  const mat3 I = mat3(1.764741, -0.147028, -0.036337, -0.675778, 1.160252, -0.162436, -0.088963, -0.013224, 1.198773);
  vec3 y = clamp(O * c, 0.0, 0.98);
  vec3 a = 1.0 - 0.983729 * y, b = 0.432951 * y - 0.0245786;
  vec3 v = (b + sqrt(b * b + 4.0 * a * (0.238081 * y + 0.000090537))) / (2.0 * a);
  return max(I * v, vec3(0.0)) * 0.6 / toneMappingExposure;
  #else
  return c;
  #endif
}
// (a rippled mirror mixes the blue of the sky with its clouds)
vec3 skyAt(float h) { return mix(mix(mix(uHorizon, uMid, smoothstep(0.0, 0.2, h)), uTop, smoothstep(0.2, 0.85, h)), vec3(0.62, 0.66, 0.71) * dySkyK.rgb, 0.45); }
// The graphics card mixes what is already tone mapped: the colour and the
// opacity that show a light S added to a share K of the light bed behind
// (and, layer upon layer, tend to the colour of S alone).
#ifdef TONE_MAPPING
#define MIDDLE (0.155 * pow(0.92 / toneMappingExposure, 1.15))
vec3 shown(vec3 x) { vec3 p = pow(max(x, vec3(0.0)), vec3(1.15)); return min(1.02 * p / (p + MIDDLE), 0.985); }
vec4 over(vec3 S, float K, vec3 bed) {
  float o = max(1.0 - K, 0.002);
  vec3 b = shown(bed), d = shown(S + K * bed), w = shown(S / o);
  float a = clamp((dot(abs(d - b), vec3(1.0)) + 0.02 * o) / (dot(abs(w - b), vec3(1.0)) + 0.02), 0.002, 1.0);
  vec3 c = clamp((d - (1.0 - a) * b) / a, 0.0, 0.985);
  return vec4(pow(MIDDLE * c / (1.02 - c), vec3(0.8696)), a);
}
#else
// (the mirror of a lake mixes light, not colours)
vec4 over(vec3 S, float K, vec3 bed) { return vec4(S / max(1.0 - K, 0.002), 1.0 - K); }
#endif
// 1 below a, 0 above b
float under(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
`;
const END = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const VERT = (head, body, more = '') => `
#define AT_CORNERS
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec3 vRel;
${SHADE}
#ifdef SHADE
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif
${head}
void main() {
  // from the eye to the point, along the axes of the world. (Never its place
  // in the world: 80 km from the start of a ride the last digit of that is
  // 8 mm, and the water would be full of holes)
  vec3 rel = (modelViewMatrix * vec4(position, 1.0)).xyz * mat3(viewMatrix);
  ${body}
  vRel = rel;
  vNear = vWide = vec3(2.0);
  #ifdef SHADE
  vec4 here = vec4(cameraPosition + rel, 1.0);
  vNear = (directionalShadowMatrix[0] * (here + vec4(0.0, 0.05, 0.0, 0.0))).xyz - vec3(0.0, 0.0, 0.0005);
  vWide = (directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS - 1] * (here + vec4(0.0, 0.2, 0.0, 0.0))).xyz - vec3(0.0, 0.0, 0.0008);
  #endif
  ${more}
  vec4 mvPosition = vec4(mat3(viewMatrix) * rel, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

// ---- the surface of the stream
const stripVert = VERT(`
attribute vec2 aUV;
attribute vec3 aFlow;
attribute vec4 aWater;
varying vec2 vUV;
varying vec3 vFlow;
varying vec4 vWater;`, `
  vUV = aUV;
  vFlow = aFlow;
  vWater = aWater;`);

const stripFrag = `${COMMON}
uniform sampler2D uWaves;
uniform sampler2D uLace;
uniform sampler2D uFalls;
varying vec2 vUV; // metres: across, along
varying vec3 vFlow;
varying vec4 vWater; // depth, foam, speed, steepness
vec2 qx, qy; // how vUV changes from a pixel to the next
vec2 P; // vUV along the threads of the current, which wander
// Waves of len metres running along r at v m/s: slopes across and along;
// z: variance of what is too small to be seen from here (see water.js)
vec3 ripples(vec2 r, float len, float v, float w) {
  mat2 M = mat2(r.x, -r.y, r.y, r.x);
  float k = 1.2 / len;
  vec4 m = textureGrad(uWaves, M * vUV / len - vec2(fract(v * uTime / len), 0.0), M * qx * k, M * qy * k);
  return vec3((r * m.x + vec2(-r.y, r.x) * m.y) * w, max(m.z - dot(m.xy, m.xy), 0.0) * w * w);
}
// Foam carried at v m/s, in a rectangle of len metres
vec4 lace(vec2 len, float v, vec2 at, vec2 dx, vec2 dy) { return textureGrad(uLace, P / len + at - vec2(0.0, fract(v * uTime / len.y)), dx / len, dy / len); }
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = -vRel, up = cross(dFdx(vRel), dFdy(vRel));
  qx = dFdx(vUV);
  qy = dFdy(vUV);
  float dist = length(V), depth = vWater.x;
  V /= dist;
  // (nothing where the surface stands up like a wall: that is the join of two
  // levels behind a fall)
  float near = under(uFar.x, uFar.y, dist) * smoothstep(0.17, 0.25, abs(up.y) / max(length(up), 1e-12));
  if (near <= 0.0) discard;
  // along the current, to the right bank, up
  vec3 T = normalize(vFlow), B = normalize(vec3(-T.z, 0.0, T.x)), N = cross(B, T);
  // what the pictures can show of the water within a pixel (m)
  float sq = dot(qx, qx) + dot(qy, qy), area = abs(qx.x * qy.y - qx.y * qy.x), long2 = sqrt(0.5 * (sq + sqrt(max(sq * sq - 4.0 * area * area, 0.0))));
  float px = max(area / max(long2, 1e-6), long2 * 0.125);
  // how much it slopes here (0.4: a small step, 1.5: a high one), and next to
  // the steepest part of this step
  float sl = -T.y / max(length(T.xz), 0.2), steep = smoothstep(0.08, 0.6, sl), face = clamp((sl - 0.06) / max(1.07 * vWater.w - 0.06, 0.1), 0.0, 1.0), fast = smoothstep(0.8, 2.2, vWater.z);
  // (the current winds; never so much that a picture is folded or smeared)
  P = vUV + vec2(0.9 * (vnoise(vUV * vec2(0.3, 0.45) + 3.0) - 0.5) + 0.25 * (vnoise(vUV * vec2(0.8, 1.2) + 9.0) - 0.5), 0.0);
  // ---- how white it is. The water goes down a step in one to three uneven
  // tongues; between them it slides, clear, and hardly breaks at the foot
  float far = smoothstep(0.6, 2.0, px);
  float open = 0.6 * vnoise(vec2(P.x * 0.55 + 31.0, vUV.y * 0.26)) + 0.4 * vnoise(vec2(P.x * 1.7 + 11.0, vUV.y * 0.55));
  open = mix(smoothstep(0.33, 0.67, open), 0.5, far);
  // (the pool under a fall is white all over: only there is it so fast)
  open = max(open, smoothstep(2.7, 3.3, vWater.z) * smoothstep(0.35, 0.8, vWater.y));
  float n1 = mix(vnoise(vec2(vUV.x * 1.3 + 5.0, vUV.y * 0.7)), 0.5, far);
  float fo = pow(vWater.y, mix(1.9, 1.1, open) + (n1 - 0.5) * 1.2) * mix(0.45, 1.0, open) * (1.0 - face * mix(0.92, 0.35, open));
  float c0 = smoothstep(0.04, 0.85, fo);
  // ---- foam, carried at two speeds and mixed by the real one (never one
  // picture at a speed that changes: it would tear)
  const vec2 LA = vec2(2.3, 3.1), LB = vec2(1.5, 3.9), LW = vec2(0.95, 1.15);
  vec2 kx = qx, ky = qy;
  // (blurred by its speed where it falls)
  float blur = 0.05 * steep;
  if (abs(ky.y) > abs(kx.y)) ky.y += ky.y < 0.0 ? -blur : blur;
  else kx.y += kx.y < 0.0 ? -blur : blur;
  vec4 A = lace(LA, 0.7, vec2(0.37, 0.61), kx, ky), D = lace(LB, 2.1, vec2(0.13, 0.29), kx, ky);
  float wa = mix(0.85, 0.35, fast), wb = mix(0.35, 0.85, fast);
  // (its grain: bubbles and drops, from the same relief as the ripples)
  vec4 W = textureGrad(uWaves, P / LW - vec2(0.0, fract(1.3 * uTime / LW.y)), kx / LW, ky / LW);
  vec3 E = vec3(clamp(0.5 + 0.24 * (W.x + 0.7 * W.y), 0.0, 1.0), W.xy * 0.14);
  const float we = 0.35;
  float L = clamp(0.5 + ((A.r - 0.5) * wa + (D.r - 0.5) * wb + (E.x - 0.5) * we) / sqrt(wa * wa + wb * wb + we * we), 0.0, 1.0);
  // (in patches, which the current gathers and parts)
  float cloud = (A.a * wa + D.a * wb) / (wa + wb), c = c0 * mix(0.4 + 1.2 * cloud, 1.0, c0);
  // threads that dissolve, then a mass with thinner places (never a net of
  // closed cells)
  L = mix(L, 0.3 * A.a + 0.25 * D.a + 0.45 * E.x, smoothstep(0.4, 0.85, c));
  float tr = (1.0 - c) * (1.0 - c), rough = under(0.05, 0.5, px / LA.x * 4.0);
  // (on: where it falls it has no more holes, only streaks)
  float on = smoothstep(0.05, 0.3, sl);
  float dens = 5.2 * pow(c, 1.15) * pow(max(L, 1e-3), (0.7 + 8.0 * tr * sqrt(1.0 - c)) * (1.0 - 0.8 * on)) * (0.35 + 1.3 * mix(E.x, 0.5, on)) + 0.7 * c * smoothstep(0.35, 0.9, cloud) * E.x;
  // (green water comes up through the white)
  dens *= mix(1.0, 0.12 + 1.6 * smoothstep(0.2, 0.75, 0.55 * cloud + 0.45 * mix(A.r, D.r, fast)), smoothstep(0.3, 0.8, c) * (1.0 - 0.7 * on));
  float thick = mix(0.6, smoothstep(0.05, 0.95, 0.5 * L + 0.5 * E.x), rough);
  vec2 rel = (A.gb - 0.5) * 1.6 * wa + (D.gb - 0.5) * wb + E.yz * 1.3 * we;
  // ---- the surface: smooth lumps that stay over the stones, ripples that run
  float calm = 1.0 - 0.6 * steep;
  vec3 g = ripples(vec2(0.42, 0.9075), 1.9, 0.5, mix(0.05, 0.13, fast));
  if (sl > 0.05) {
    // the falling part of a step: streaks of drops
    const vec2 LF = vec2(1.9, -5.0);
    vec4 F = textureGrad(uFalls, P / LF + vec2(0.0, fract(uTime * 2.6 / 5.0)), kx / LF, ky / LF);
    dens *= mix(1.0, 0.04 + 3.2 * F.r * F.r + 0.5 * F.r, on);
    thick = mix(thick, clamp(0.25 * thick + 1.1 * F.r, 0.0, 1.0), on);
    rel += (F.ga - 0.5) * vec2(1.6, -0.6) * on;
  }
  #ifdef RELIEF
  else g += ripples(vec2(-0.47, 0.8827), 0.83, 0.75, mix(0.05, 0.11, fast));
  vec4 M = lace(vec2(3.1, 4.3), 0.12, vec2(0.71, 0.17), qx, qy);
  g.xy += (M.gb - 0.5) * 2.0 * mix(0.05, 0.2, fast);
  // (where it boils: heaps of bubbles, no more threads)
  float heap = smoothstep(0.35, 0.85, c) * (1.0 - 0.8 * steep);
  thick = mix(thick, clamp(0.5 + 1.1 * (0.5 * M.a + 0.35 * A.a + 0.15 * D.a - 0.5) + 0.9 * (E.x - 0.5), 0.0, 1.0), 0.85 * heap);
  rel = mix(rel, (M.gb - 0.5) * 1.1 + (A.gb - 0.5) * 0.5 + E.yz * 1.6, heap);
  #endif
  g.xy *= calm;
  g.z += 0.05 * steep;
  vec3 n = normalize(N - B * g.x - T * g.y);
  float cv = max(dot(n, V), 0.0);
  cv = min(sqrt(cv * cv + 0.4 * g.z), 1.0);
  float fr = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
  vec3 r = reflect(-V, n);
  // what it mirrors: the sky over dark banks, higher on the sides and upstream
  vec2 fl = normalize(T.xz + vec2(1e-5, 0.0)), rh = r.xz / max(length(r.xz), 1e-3);
  float al = dot(rh, fl), si = dot(rh, vec2(-fl.y, fl.x));
  float top = 0.13 + 0.4 * si * si * (1.0 + 0.1 * vUV.x * sign(si)) + max(-al, 0.0) * (0.12 - T.y) + 0.3 * (vnoise(vec2(al, si) * 6.0 + 20.0) - 0.5);
  float sp = 0.05 + sqrt(g.z);
  vec3 mir = toLight(mix(vec3(0.028, 0.04, 0.022) * dim(), skyAt(max(r.y, 0.0)), smoothstep(top - sp, top + sp, r.y)));
  // ---- the water, clear, greener where it is deeper
  float sun = uSunK * inSun(vNear, vWide);
  float way = depth / sqrt(1.0 - (1.0 - cv * cv) * 0.565), K = exp(-2.1 * way);
  vec3 lit = around(1.0) + SUNLIGHT * max(uSun.y, 0.0) * sun;
  vec3 S = vec3(0.030, 0.056, 0.045) * lit * (1.0 - K);
  // full of air just under the foam: pale and opaque
  float milk = smoothstep(0.05, 0.85, c * (0.6 + 0.8 * A.a)) * 0.85 * (1.0 - 0.6 * steep);
  S = mix(S, vec3(0.30, 0.40, 0.385) * (0.6 + 0.5 * A.a) * lit, milk);
  K *= 1.0 - milk;
  S = S * (1.0 - fr) + mir * fr * (1.0 - 0.5 * milk);
  K *= 1.0 - fr;
  // the sun on the facets that face it
  vec3 Hv = normalize(V + uSun);
  // (on every small ripple a point of light, not a scrap of paper)
  #ifdef RELIEF
  const float FINE = 0.22;
  #else
  const float FINE = 0.42;
  #endif
  vec2 hs = vec2(dot(Hv, B), dot(Hv, T)) / max(dot(Hv, N), 0.05) + 2.5 * g.xy + FINE * W.xy;
  float v2 = 3.1 * g.z + 0.5 * FINE * FINE * max(W.z - dot(W.xy, W.xy), 0.0) + 0.0007;
  float glint = exp(-dot(hs, hs) / (2.0 * v2)) / (25.13 * v2 * max(cv, 0.1));
  // (in patches: the bed makes the water rough here and smooth there)
  float brisk = 0.65 * vnoise(vUV * vec2(0.6, 0.33) + 47.0) + 0.35 * cloud + 0.12 * fast;
  glint *= mix(0.1, 1.2, mix(smoothstep(0.38, 0.68, brisk), 0.5, far));
  S += vec3(2.4, 2.3, 2.05) * min(glint * (0.02 + 0.98 * pow(1.0 - max(dot(Hv, V), 0.0), 5.0)), 2.5) * sun * (1.0 - milk);
  // ---- the foam, lit: its hollows hold less light
  vec3 nf = normalize(N - B * rel.x - T * rel.y);
  float dl = max(mix(uSun.y, dot(nf, uSun), 0.7), 0.0);
  vec3 white = vec3(0.87, 0.90, 0.90) * (around(nf.y) * mix(0.42, 1.05, thick) + SUNLIGHT * dl * sun * mix(0.35, 1.2, thick));
  float op = 0.97 * mix(pow(c, 1.3) * 0.95, 1.0 - exp(-dens), rough);
  S = mix(S, white, op);
  K *= 1.0 - op;
  gl_FragColor = over(S, K, vec3(0.075, 0.07, 0.058) * dim());
  gl_FragColor.a *= smoothstep(0.0, 0.05, depth) * near * step(0.0, dot(V, N));
${END}`;

// ---- the falls
const veilVert = VERT(`
attribute vec4 aFall;
attribute vec2 aLayer;
varying vec4 vFall;
varying vec2 vLayer;
varying vec3 vN;
varying float vSun;`, `
  vFall = aFall;
  vLayer = aLayer;
  vN = normal;`, `
  vSun = inHaze(vNear, vWide);`);

const veilFrag = `${COMMON}
uniform sampler2D uFalls;
varying vec4 vFall; // across (m), fallen (m), height of the fall (m), 1 at the sides
varying vec2 vLayer; // 0: on the rock, 1: the sheet, 2: in front; a number of this fall
varying vec3 vN;
varying float vSun; // 0 in the shade
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = -vRel;
  float dist = length(V);
  V /= dist;
  float near = under(uFar.x, uFar.y, dist), x = vFall.x, h = max(vFall.y, 0.0), H = vFall.z, id = vLayer.y, low = H - h;
  bool film = vLayer.x < 0.5, front = vLayer.x > 1.5;
  vec3 N = normalize(vN), A = normalize(vec3(-N.z, 0.0, N.x)); // away from the rock, across
  vec2 px = dFdx(vec2(x, h)), py = dFdy(vec2(x, h));
  float tiny = length(vec2(px.x, py.x)); // size of a pixel (m)
  // Towards the sides (1) it fades away. Seen from the side, a fold of the
  // curtain can hide that edge and leave a sharp one: it fades 0.8 m before
  float wide = (abs(px.x) + abs(py.x)) / max(abs(dFdx(vFall.w)) + abs(dFdy(vFall.w)), 1e-4);
  float w = vFall.w / (1.0 - smoothstep(0.7, 0.92, abs(dot(V, A))) * min(0.4, 0.8 / max(wide, 0.1)));
  // the time it has been falling (s): along it, a picture stretches and
  // speeds up by itself
  float v0 = front ? 1.3 : 0.9, tf = (sqrt(v0 * v0 + 19.62 * h) - v0) / 9.81, left = mod(uTime, 4096.0) - tf;
  // each parcel keeps the sideways speed it left with: strands gather and
  // spread (slowly enough never to cross)
  float xo = x - ((vnoise(vec2(x * 0.8 + 31.0 * id, left * 0.9)) - 0.5) * 0.6 + (vnoise(vec2(x * 0.9 + 19.0 * id, 40.0)) - 0.5) * 0.7) * tf;
  vec2 q = vec2(xo, tf), dx = dFdx(q), dy = dFdy(q);
  if (near <= 0.0) discard;
  vec3 S = vec3(0.0);
  float K = 1.0, sun = uSunK * vSun;
  if (film) {
    // the rock, wet: darker, glossy as a whole, with thin trickles which
    // wander (the gloss from the smooth normal: a bumpy one draws a bright
    // line all around each trickle)
    const vec2 L0 = vec2(1.7, -14.0);
    float xw = x + 0.3 * (vnoise(vec2(x * 1.2 + 5.0, h * 0.8)) - 0.5) + 0.1 * (vnoise(vec2(x * 3.1, h * 2.3 + 7.0)) - 0.5);
    vec4 a = textureGrad(uFalls, vec2(xw, h) / L0 + vec2(id * 7.0, fract(0.09 * uTime)), px / L0, py / L0);
    vec3 n = normalize(N + vec3(0.0, 0.3, 0.0) - A * (a.g - 0.5) * 0.5), r = reflect(-V, normalize(N + vec3(0.0, 0.3, 0.0) + A * (vnoise(vec2(xw * 2.3, h * 1.1 + 3.0)) - 0.5) * 0.7));
    float fr = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float edge = under(0.55, 0.95, vFall.w + 0.6 * (vnoise(vec2(x * 1.5, h * 0.8) + 9.0) - 0.5)) * under(0.8, 1.0, vFall.w), thin = smoothstep(0.3, 0.9, a.r) * 0.3;
    S = fr * toLight(mix(vec3(0.03, 0.04, 0.025) * dim(), skyAt(max(r.y, 0.0)), smoothstep(0.1, 0.45, r.y)));
    S += SUNLIGHT * pow(max(dot(n, normalize(V + uSun)), 0.0), 60.0) * sun * 0.12;
    S = mix(S, vec3(0.8) * (around(0.0) + SUNLIGHT * max(dot(N, uSun), 0.0) * sun), thin) * edge;
    K = 1.0 - edge * (0.34 + 0.66 * thin);
  } else {
    // where the lip lets the water through, and its pulses
    // (xg: its edges are torn by the air)
    float xg = xo + ((vnoise(vec2(xo * 2.1, left * 4.1)) - 0.5) * 0.55 + (vnoise(vec2(xo * 5.3 + 7.0, left * 11.0)) - 0.5) * 0.3) * min(tf * 1.6 + 0.1, 1.0);
    float s0 = vnoise(vec2(xg * 0.95 + 11.0 * id, 6.0)), s1 = vnoise(vec2(xg * 2.2 + 17.0 * id, 3.0)), s2 = mix(vnoise(vec2(xo * 5.1 + 5.0 * id, 9.0)), 0.5, smoothstep(0.08, 0.25, tiny));
    // (its sides fray, more and more on the way down)
    float core = under(0.35, 1.0, w + (xg - xo) * 0.8 + (s0 - 0.5) * min(tf, 0.7)) * under(0.8, 0.98, w);
    float gap = (s0 - 0.5) * 1.8 + (s1 - 0.5) * 1.8 + (s2 - 0.5) * 0.8 + (core - 0.5) * 0.6 + 0.2 + 0.14 * tf;
    float pulse = 0.5 * vnoise(vec2(xo * 0.6 + 3.0, left * 1.9)) + 0.5 * vnoise(vec2(xo * 1.8 + 13.0, left * 4.3));
    float flow = (0.07 + 0.93 * smoothstep(0.0, 1.0, gap)) * core * (0.45 + 1.1 * pulse);
    // the eye sees streaks, longer where the water is thin: the picture is
    // read as if a pixel were that tall (its filter does the rest)
    float blur = mix(0.12, 0.025, clamp(flow * 1.6, 0.0, 1.0));
    if (abs(dy.y) > abs(dx.y)) dy.y += dy.y < 0.0 ? -blur : blur;
    else dx.y += dx.y < 0.0 ? -blur : blur;
    const vec2 L1 = vec2(2.3, 1.9), L2 = vec2(3.7, 2.7);
    float o = id * 7.0 + (front ? 0.4 : 0.0);
    vec4 a = textureGrad(uFalls, vec2(xo, -tf) / L1 + vec2(o, fract(uTime / L1.y)), dx * vec2(1.0, -1.0) / L1, dy * vec2(1.0, -1.0) / L1);
    vec4 b = textureGrad(uFalls, vec2(-xo, -tf) / L2 + vec2(o * 1.7, fract(uTime / L2.y) + 0.3), dx * vec2(-1.0, -1.0) / L2, dy * vec2(-1.0, -1.0) / L2);
    // (fine strands here, coarse ones there)
    float d = mix(a.r, b.r, 0.2 + 0.6 * vnoise(vec2(xo * 0.9 + 60.0, 2.0))) * 4.6 * mix(1.0, 0.45 + 2.0 * b.r, smoothstep(0.1, 0.5, tf));
    float air = smoothstep(0.03, 0.34, tf + 0.2 * (s1 - 0.5));
    // (the strands break into drops on the way: gaps open between them)
    float torn = smoothstep(0.3, 1.1, tf);
    float thick = front ? smoothstep(0.55, 1.6, d) * flow * 0.9 * air + smoothstep(0.12, 0.6, a.b) * 0.6 * smoothstep(0.2, 0.7, tf) * core : flow * mix(1.0, d, 0.35 + 0.65 * air) * (1.35 + 0.2 * tf) * mix(1.0, 0.3 + 1.5 * smoothstep(0.15, 0.75, b.r + 0.5 * a.b), torn);
    // the foot: it boils, in heaps that jump up and fall back
    float hs = clamp(0.13 * H, 0.2, 1.2), up = vnoise(vec2(x * 1.7 + 3.0 * id, uTime * 1.6)) * 0.6 + vnoise(vec2(x * 4.9, uTime * 3.7 + 9.0)) * 0.4;
    float foot = under(0.0, hs * (0.1 + 1.9 * up), low) * under(0.75 + 0.5 * (up - 0.5), 1.0, w);
    float op = 1.0 - exp(-1.5 * thick);
    op = max(op, foot * (front ? 0.7 * smoothstep(0.35, 0.75, up) : 0.85));
    // white where it is broken by the air, glassy just after the lip
    vec2 s = (a.ga + b.ga - 1.0) * vec2(1.6, 1.1);
    s = mix(s, vec2(up - 0.5, 0.4 - up), foot);
    // (the heaps at the foot are open to the sky)
    vec3 n = normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.75 * foot) - A * s.x - vec3(0.0, s.y - 0.25, 0.0));
    float dl = dot(n, uSun), back = dot(N, uSun);
    // (the rock behind keeps the sun away when it stands on that side; but the
    // ground casts no shadow on the pool: near it, the fall is lit as it is)
    float sunlit = sun * (back > 0.0 ? 1.0 : max(under(-0.2, 0.4, h - (0.1 + 0.9 * tf) * uSun.y / max(-back, 0.02)), under(0.1, 2.5 * hs, low)));
    float body = clamp(d * 0.42, 0.0, 1.0) * (0.6 + 0.8 * pulse) * (0.7 + 0.35 * flow);
    body = mix(body, 0.35 + 0.8 * up, foot);
    vec3 white = vec3(0.88, 0.91, 0.92) * (around(0.35 + 0.5 * n.y) * mix(0.4, 1.05, body) + SUNLIGHT * (0.25 + 0.75 * max(dl, 0.0)) * sunlit * mix(0.2, 1.4, body));
    vec3 gl = normalize(N + vec3(0.0, 1.6 * under(0.0, 0.5, h), 0.0) - A * s.x * 0.5);
    vec3 r = reflect(-V, gl);
    float fr = 0.03 + 0.97 * pow(1.0 - max(dot(gl, V), 0.0), 5.0);
    vec3 glass = vec3(0.03, 0.055, 0.047) * dim() + fr * toLight(mix(vec3(0.03, 0.04, 0.025) * dim(), skyAt(max(r.y, 0.0)), smoothstep(0.1, 0.4, r.y)));
    // (seen from above it melts into the white of the pool, seen from the
    // front it hides the rock)
    // (and it ends in tongues of foam that lie on the pool)
    float lap = -0.42 * smoothstep(0.2, 0.75, up) * under(0.1, 0.7, V.y);
    op *= smoothstep(lap, lap + 0.05 + hs * (0.1 + 1.1 * up) * smoothstep(0.12, 0.45, V.y), low);
    S = mix(glass, white, max(air, foot)) * op;
    K = 1.0 - op;
  }
  gl_FragColor = over(S, K, vec3(0.03, 0.029, 0.025) * dim());
  gl_FragColor.a *= (film ? smoothstep(0.0, 0.05, low) : 1.0) * near;
${END}`;

// ---- the mist
const mistVert = VERT(`
attribute vec4 aFoot; // where, how big (m)
attribute vec4 aWay; // drift along x and z (m/s), when, for how long (s)
attribute vec4 aKind; // a number, how high it goes (m), how thick, the height where it thins out (m)
attribute vec4 aWall; // away from the rock (x, z), how high it stands, how far it is (m)
uniform float uTime;
uniform vec3 uSun;
varying vec2 vQ;
varying vec4 vMist; // how old (0..1), a number, distance (m), height over the pool (m)
varying vec3 vThick; // how thick, where it thins out (m), 0 in the shade`, `
  float age = fract(uTime / aWay.w + aWay.z), size = aFoot.w * mix(0.55, 1.5, sqrt(age));
  vec3 foot = (modelViewMatrix * vec4(aFoot.xyz, 1.0)).xyz * mat3(viewMatrix), at = foot + vec3(aWay.x * age * aWay.w, size * 0.33 + aKind.y * age, aWay.y * age * aWay.w);
  vec3 to = -normalize(at), side = normalize(vec3(to.z, 0.0, -to.x)), top = cross(to, side);
  rel = at + (side * position.x + top * position.y) * size;
  vQ = position.xy * 2.0;
  vMist = vec4(age, aKind.x, length(at), rel.y - foot.y);
  float back = dot(aWall.xy, uSun.xz);
  vThick = vec3(aKind.zw, back > 0.0 ? 1.0 : max(smoothstep(-0.6, 0.9, vMist.w + (aWall.w + dot(aWall.xy, (rel - foot).xz)) * uSun.y / max(-back, 0.02) - aWall.z), 1.0 - smoothstep(0.2, 0.4 + 0.35 * aWall.z, vMist.w)));`, `
  vThick.z *= inHaze(vNear, vWide);`);

const mistFrag = `${COMMON}
uniform sampler2D uLace;
varying vec2 vQ;
varying vec4 vMist;
varying vec3 vThick;
void main() {
  #include <logdepthbuf_fragment>
  float e = 1.0 - dot(vQ, vQ), near = under(uFar.x, uFar.y, vMist.z);
  // (read before anything is thrown away: its size on the screen comes from
  // the pixels next to this one)
  float a = texture2D(uLace, vQ * vec2(0.21, 0.17) + vec2(vMist.y * 7.0, vMist.y * 3.0 - 0.05 * uTime)).a;
  if (e <= 0.0 || near <= 0.0) discard;
  a = e * e * smoothstep(0.1, 0.8, a) * smoothstep(0.0, 0.2, vMist.x) * (1.0 - vMist.x) * vThick.x * exp(-max(vMist.w, 0.0) / vThick.y);
  // (the camera goes through; nothing under the pool)
  a *= smoothstep(1.0, 6.0, vMist.z) * smoothstep(-0.4, 0.1, vMist.w) * near;
  // (almost nothing: over() would draw a dark hair along the rim)
  if (a < 0.004) discard;
  vec3 V = -normalize(vRel);
  float to = max(dot(-V, uSun), 0.0);
  vec3 S = 0.92 * (around(0.7) + SUNLIGHT * uSunK * vThick.z * (0.65 + 0.8 * to * to * to * to)) * a;
  gl_FragColor = over(S, 1.0 - a, vec3(0.05, 0.05, 0.043) * dim());
${END}`;

// ------------------------------------------------------------- materials ---
export function torrentMaterials(shared, { relief = true } = {}) {
  const uniforms = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...shared, uLace: shared.uLace || { value: laceTexture() }, uFalls: { value: picture('falls', falls) } };
  // (each fades away before the distance at which water.js builds it)
  const make = (name, vertexShader, fragmentShader, from, to) => new THREE.ShaderMaterial({ name, uniforms: { ...uniforms, uFar: { value: new THREE.Vector2(from, to) } }, vertexShader, fragmentShader, defines: relief ? { RELIEF: 1 } : {}, fog: true, lights: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const strip = make('torrent', stripVert, stripFrag, 480, 790), veil = make('torrent-fall', veilVert, veilFrag, 1100, 1680), mist = make('torrent-mist', mistVert, mistFrag, 700, 1200);

  // list: { x, y, z, h, w, nx, nz } (the foot of each fall)
  const mistMesh = (list) => {
    if (!list || !list.length) return null;
    const rnd = mulberry32(77), foot = [], way = [], kind = [], wall = [], o = list[0], box = new THREE.Box3(), v = new THREE.Vector3();
    for (const f of list) {
      const n = Math.max(6, Math.min(14, Math.round(4 + 0.8 * f.h + 0.7 * f.w))), size = Math.min(4.5, 0.9 + 0.3 * f.h + 0.12 * f.w), much = Math.min(1, 0.2 + 0.11 * f.h);
      for (let i = 0; i < n; i++) {
        // (one in two: the splash, low, thick and short)
        const low = i & 1, t = ((i + rnd()) / n - 0.5) * f.w * (low ? 0.85 : 0.95), out = 0.1 + 0.9 * rnd() + 0.05 * f.h;
        const s = low ? size * (0.4 + 0.25 * rnd()) : size * (0.6 + 0.7 * rnd()), life = low ? 1.1 + 0.8 * rnd() : 3.5 + 3 * rnd();
        const x = f.x - f.nz * t + f.nx * out, z = f.z + f.nx * t + f.nz * out;
        foot.push(x - o.x, f.y - o.y, z - o.z, s);
        way.push(f.nx * (0.25 + 0.35 * rnd()) + 0.1, f.nz * (0.25 + 0.35 * rnd()) + 0.08, rnd(), life);
        wall.push(f.nx, f.nz, f.h, 0.9 + out);
        kind.push(rnd(), low ? 0.1 + 0.06 * f.h * rnd() : (0.4 + 0.16 * f.h) * (0.5 + 0.8 * rnd()), (low ? 1.7 : 0.38) * much, 0.4 + 0.22 * f.h);
        box.expandByPoint(v.set(x - o.x, f.y - o.y, z - o.z));
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(new Float32Array(foot), 4));
    g.setAttribute('aWay', new THREE.InstancedBufferAttribute(new Float32Array(way), 4));
    g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kind), 4));
    g.setAttribute('aWall', new THREE.InstancedBufferAttribute(new Float32Array(wall), 4));
    g.instanceCount = foot.length / 4;
    g.boundingBox = box.expandByScalar(10);
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mist);
    m.position.set(o.x, o.y, o.z);
    return m;
  };
  return { strip, veil, mist, mistMesh };
}
