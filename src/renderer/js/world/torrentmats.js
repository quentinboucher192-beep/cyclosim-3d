// The look of the mountain streams: their surface (strip), the water of the
// falls (veil) and the mist at their feet. The shapes come from torrents.js.
import * as THREE from 'three';
import { NOISE_GLSL } from './sky.js';
import { mulberry32 } from './noise.js';
import { paint, painting } from './slices.js';

// ------------------------------------------------------------- pictures ---
// (painted a little at a time, see paint() in slices.js)
const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v + 0.5);

// Slopes of a smooth random relief of nx * ny bumps that repeats, on a grid
// of M x M (root mean square 1).
function slopes(rnd, nx, ny, M) {
  const L = new Float32Array(nx * ny);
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
  const [wx, ix] = spline(nx), [wy, iy] = spline(ny), V = new Float32Array(ny * M), S = new Float32Array(ny * M);
  for (let j = 0; j < ny; j++) {
    for (let x = 0; x < M; x++) {
      let v = 0, s = 0;
      for (let i = 0; i < 4; i++) {
        const l = L[j * nx + ((ix[x] + i - 1 + nx) % nx)];
        v += l * wx[x * 8 + i];
        s += l * wx[x * 8 + 4 + i];
      }
      V[j * M + x] = v;
      S[j * M + x] = s;
    }
  }
  const a = new Float32Array(M * M), b = new Float32Array(M * M);
  let q = 0;
  for (let y = 0, o = 0; y < M; y++) {
    const at = (j) => ((iy[y] + j - 1 + ny) % ny) * M, r0 = at(0), r1 = at(1), r2 = at(2), r3 = at(3), k = y * 8;
    for (let x = 0; x < M; x++, o++) {
      const s = S[r0 + x] * wy[k] + S[r1 + x] * wy[k + 1] + S[r2 + x] * wy[k + 2] + S[r3 + x] * wy[k + 3];
      const t = V[r0 + x] * wy[k + 4] + V[r1 + x] * wy[k + 5] + V[r2 + x] * wy[k + 6] + V[r3 + x] * wy[k + 7];
      a[o] = s;
      b[o] = t;
      q += s * s + t * t;
    }
  }
  q = 1 / Math.sqrt(q / (M * M));
  for (let o = 0; o < M * M; o++) {
    a[o] *= q;
    b[o] *= q;
  }
  return { a, b };
}

// Mean over 2 r + 1 texels, along x then along y, on a picture that repeats.
function* smear(src, W, H, r, times) {
  const k = 1 / (2 * r + 1), b = new Float32Array(W * H), out = new Float32Array(W * H), S = new Float32Array(W);
  let a = src;
  for (let t = 0; t < times; t++) {
    yield;
    for (let y = 0; y < H; y++) {
      const o = y * W;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + ((i + W) % W)];
      for (let x = 0; x < W; x++) {
        b[o + x] = s * k;
        s += a[o + ((x + r + 1) % W)] - a[o + ((x - r + W) % W)];
      }
    }
    yield;
    S.fill(0);
    for (let i = -r; i <= r; i++) for (let x = 0, o = ((i + H) % H) * W; x < W; x++) S[x] += b[o + x];
    for (let y = 0; y < H; y++) {
      const o = y * W, p = ((y + r + 1) % H) * W, q = ((y - r + H) % H) * W;
      for (let x = 0; x < W; x++) {
        out[o + x] = S[x] * k;
        S[x] += b[p + x] - b[q + x];
      }
    }
    a = out;
  }
  return out;
}

// The rank of each value: 0.7 where 70 % of the picture is lower.
function* rank(D) {
  yield;
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < D.length; i++) {
    if (D[i] < a) a = D[i];
    if (D[i] > b) b = D[i];
  }
  const K = 4096, H = new Float32Array(K + 1), k = (K - 1) / (b - a || 1), o = new Float32Array(D.length);
  for (let i = 0; i < D.length; i++) H[1 + (((D[i] - a) * k) | 0)]++;
  for (let i = 0; i < K; i++) H[i + 1] += H[i];
  yield;
  for (let i = 0; i < D.length; i++) {
    const t = (D[i] - a) * k, j = t | 0;
    o[i] = (H[j] + (H[j + 1] - H[j]) * (t - j)) / D.length;
  }
  return o;
}

// Foam as currents gather it: spread evenly, then pushed about at three
// sizes (bumps across and along, how far, grid). It is left in threads that
// join in knots around stretched holes.
// Red: its rank; green, blue: slopes of its relief; alpha: the same, soft.
const PUSH = [[7, 3, 0.42, 64], [16, 7, 0.4, 128], [38, 17, 0.36, 256]];
const LACE_N = 512;
export function* lacePixels() {
  const N = LACE_N, G = 256, W = G + 1, A = N - 1, rnd = mulberry32(5);
  const X = new Float32Array(W * W), Y = new Float32Array(W * W);
  for (let j = 0, o = 0; j < W; j++) {
    for (let i = 0; i < W; i++, o++) {
      X[o] = i / G;
      Y[o] = j / G;
    }
  }
  for (const [nx, ny, far, M] of PUSH) {
    yield;
    const { a, b } = slopes(rnd, nx, ny, M), m = M - 1, kx = far / nx, ky = far / ny;
    for (let o = 0; o < W * W; o++) {
      const x = X[o] * M, y = Y[o] * M, x0 = Math.floor(x), y0 = Math.floor(y), p = x - x0, q = y - y0;
      const c = (y0 & m) * M, d = ((y0 + 1) & m) * M, e = x0 & m, f = (x0 + 1) & m;
      const w0 = (1 - p) * (1 - q), w1 = p * (1 - q), w2 = (1 - p) * q, w3 = p * q;
      X[o] += (a[c + e] * w0 + a[c + f] * w1 + a[d + e] * w2 + a[d + f] * w3) * kx;
      Y[o] += (b[c + e] * w0 + b[c + f] * w1 + b[d + e] * w2 + b[d + f] * w3) * ky;
    }
  }
  for (let o = 0; o < W * W; o++) {
    X[o] *= N;
    Y[o] *= N;
  }
  // how much of it there is in each texel now
  const D = new Float32Array(N * N);
  const side = (o, p) => Math.hypot(X[o] - X[p], Y[o] - Y[p]);
  for (let j = 0; j < G; j++) {
    if (j % 16 === 0) yield;
    for (let i = 0; i < G; i++) {
      const o = j * W + i, r = o + W;
      const nu = Math.ceil(Math.max(side(o, o + 1), side(r, r + 1)) + 0.01), nv = Math.ceil(Math.max(side(o, r), side(o + 1, r + 1)) + 0.01), w = 1 / (nu * nv);
      for (let b = 0; b < nv; b++) {
        const v = (b + 0.5) / nv, xa = X[o] + (X[r] - X[o]) * v, xb = X[o + 1] + (X[r + 1] - X[o + 1]) * v, ya = Y[o] + (Y[r] - Y[o]) * v, yb = Y[o + 1] + (Y[r + 1] - Y[o + 1]) * v;
        for (let a = 0; a < nu; a++) {
          const u = (a + 0.5) / nu, x = xa + (xb - xa) * u, y = ya + (yb - ya) * u, x0 = Math.floor(x), y0 = Math.floor(y), p = x - x0, q = y - y0;
          const c = x0 & A, d = (x0 + 1) & A, e = (y0 & A) * N, f = ((y0 + 1) & A) * N;
          D[e + c] += (1 - p) * (1 - q) * w;
          D[e + d] += p * (1 - q) * w;
          D[f + c] += (1 - p) * q * w;
          D[f + d] += p * q * w;
        }
      }
    }
  }
  const L = yield* rank(yield* smear(D, N, N, 1, 1)), soft = yield* smear(L, N, N, 5, 2), cloud = yield* smear(L, N, N, 17, 2), out = new Uint8Array(N * N * 4);
  for (let y = 0, o = 0; y < N; y++) {
    if (y % 128 === 0) yield;
    const u = ((y - 1) & A) * N, d = ((y + 1) & A) * N;
    for (let x = 0; x < N; x++, o++) {
      out[o * 4] = byte(L[o] * 255);
      out[o * 4 + 1] = byte(127.5 + 1500 * (soft[y * N + ((x + 1) & A)] - soft[y * N + ((x - 1) & A)]));
      out[o * 4 + 2] = byte(127.5 + 2200 * (soft[d + x] - soft[u + x]));
      out[o * 4 + 3] = byte(127.5 + 400 * (cloud[o] - 0.5));
    }
  }
  return { data: out, w: N, h: N };
}

// Falling water. Across: metres; upwards: the time at which it left the lip.
// Drops drawn as short streaks (what the eye keeps of them), in strands that
// last and in clumps with a head and a tail torn by the air.
// Red: how thick; blue: a few drops thrown clear; green, alpha: slopes.
const FALL_W = 256, FALL_H = 512;
export function* fallPixels() {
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
    if (s % 8 === 0) yield;
    const x = ((s + rnd()) / 34) * W, w = 1.2 + 3 * rnd() * rnd(), a = 0.08 + 0.2 * rnd(), k = 18 + rnd() * 24;
    for (let q = 0; q < k; q++) streak(D, x + bell() * w * 2, rnd() * H, 0.8 + rnd() * 0.8, 40 + 120 * rnd(), a * (0.5 + rnd()));
  }
  // (each in its own square: no hole that would be noticed at every repeat)
  const CX = 12, CY = 12;
  for (let c = 0; c < CX * CY; c++) {
    if (c % 16 === 0) yield;
    const big = rnd() ** 2.2, x = (((c % CX) + rnd()) / CX) * W, y = ((((c / CX) | 0) + rnd()) / CY) * H, w = 3 + 11 * big, l = 40 + 120 * big * (0.6 + 0.8 * rnd()), n = 16 + 60 * big;
    for (let q = 0; q < n; q++) {
      const t = rnd() ** 1.7, b = w * (0.35 + 1.1 * Math.sqrt(t)) * (1 - 0.25 * t);
      streak(D, x + bell() * b * 1.1, y + t * l, 0.7 + rnd() * 0.8, 10 + 34 * rnd() * (0.5 + t), (0.5 - 0.32 * t) * (0.4 + rnd()));
    }
  }
  for (let q = 0; q < 900; q++) {
    const b = rnd();
    streak(S, rnd() * W, rnd() * H, 0.7 + 0.9 * b * b, 5 + 12 * rnd(), 0.5 + 1.1 * b);
  }
  const soft = yield* smear(D, W, H, 2, 2), out = new Uint8Array(W * H * 4);
  yield;
  for (let y = 0, o = 0; y < H; y++) {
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

const made = {};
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
  paint(fill(t, pixels), 'eau');
  return (made[name] = t);
}
function* fill(t, pixels) {
  const { data, w, h } = yield* pixels();
  t.image = { data, width: w, height: h };
  t.needsUpdate = true;
}

// -------------------------------------------------------------- shaders ---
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
varying vec3 vWP;
${NOISE_GLSL}
// what a white surface sends back: the lights of the scene (world.js) / pi
const vec3 SUNLIGHT = vec3(0.764, 0.685, 0.564), SKYLIGHT = vec3(0.285, 0.327, 0.398), LANDLIGHT = vec3(0.046, 0.058, 0.018);
vec3 around(float up) { return mix(LANDLIGHT, SKYLIGHT, 0.5 + 0.5 * up); }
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
vec3 skyAt(float h) { return mix(mix(mix(uHorizon, uMid, smoothstep(0.0, 0.2, h)), uTop, smoothstep(0.2, 0.85, h)), vec3(0.62, 0.66, 0.71), 0.45); }
// The graphics card mixes what is already tone mapped: the colour and the
// opacity that show a light S added to a share K of the light bed behind.
vec3 shown(vec3 x) { vec3 p = pow(max(x, vec3(0.0)), vec3(1.15)); return 1.02 * p / (p + 0.155); }
vec4 over(vec3 S, float K, vec3 bed) {
  vec3 b = shown(bed), d = shown(S + K * bed), m = (d - b) / (0.985 - b);
  float a = clamp(max(1.0 - K, max(m.x, max(m.y, m.z))), 0.002, 1.0);
  vec3 c = clamp((d - (1.0 - a) * b) / a, 0.0, 0.985);
  return vec4(pow(0.155 * c / (1.02 - c), vec3(0.8696)), a);
}
// How much of a pixel is covered. v: rank read in the picture, c: share of
// the water to cover, w: half width of the edge (0.5: too far to see any
// shape, only the share is left).
float cover(float v, float c, float w) {
  float s = min(w, 0.5 - w);
  return clamp(0.5 + (v - 1.0 - s + c * (1.0 + 2.0 * s)) / (2.0 * w), 0.0, 1.0);
}
`;
const END = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const VERT = (head, body) => `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec3 vWP;
${head}
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  ${body}
  vWP = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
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
// Waves of len metres running along r at v m/s: slopes across and along;
// z: variance of what is too small to be seen from here (see water.js)
vec3 ripples(vec2 r, float len, float v, float w) {
  mat2 M = mat2(r.x, -r.y, r.y, r.x);
  float k = 1.2 / len;
  vec4 m = textureGrad(uWaves, (M * vUV - vec2(v * uTime, 0.0)) / len, M * qx * k, M * qy * k);
  return vec3((r * m.x + vec2(-r.y, r.x) * m.y) * w, max(m.z - dot(m.xy, m.xy), 0.0) * w * w);
}
// Foam carried at v m/s, in a square of len metres
vec4 lace(vec2 len, float v, vec2 at) { return textureGrad(uLace, vec2(vUV.x, vUV.y - v * uTime) / len + at, qx / len, qy / len); }
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = cameraPosition - vWP;
  float dist = length(V);
  V /= dist;
  float depth = vWater.x, near = 1.0 - smoothstep(uFar.x, uFar.y, dist);
  if (near <= 0.0) discard;
  // along the current, to the right bank, up
  vec3 T = normalize(vFlow), B = normalize(vec3(-T.z, 0.0, T.x)), N = cross(B, T);
  qx = dFdx(vUV);
  qy = dFdy(vUV);
  float px = sqrt(abs(qx.x * qy.y - qx.y * qy.x)); // size of a pixel on the water (m)
  float steep = smoothstep(0.12, 0.5, vWater.w), fast = clamp((vWater.z - 0.6) / 1.8, 0.0, 1.0);
  // ---- foam. It moves at the speed of the current: two pictures out of a
  // ladder of fixed speeds (one stretched to every speed would be torn)
  float l = log2(clamp(vWater.z, 0.36, 4.0) / 0.35), k = floor(l), f = smoothstep(0.2, 0.8, l - k), va = 0.35 * exp2(k);
  // (here the water breaks, there it runs on: not one straight line)
  float n1 = mix(vnoise(vec2(vUV.x * 1.15 + 5.0, vUV.y * 0.45)), 0.5, smoothstep(0.6, 2.0, px));
  float c = vWater.y;
  c = 0.93 * smoothstep(0.27, 0.95, c + (n1 - 0.5) * 2.2 * c * (1.0 - c)) + 0.07 * smoothstep(0.08, 0.3, c);
  const vec2 LA = vec2(2.6, 3.4), LB = vec2(1.35, 4.9);
  vec4 A = mix(lace(LA, va, vec2(0.37, 0.61) * k), lace(LA, 2.0 * va, vec2(0.37, 0.61) * (k + 1.0)), f);
  vec4 D = lace(LB, 1.4 * va, vec2(0.13, 0.29));
  float big = smoothstep(0.15, 0.6, c), wa = mix(0.35, 0.85, big), wb = mix(0.85, 0.4, big);
  float L = clamp(0.5 + ((A.r - 0.5) * wa + (D.r - 0.5) * wb) / sqrt(wa * wa + wb * wb), 0.0, 1.0);
  float soft = clamp(0.05 * pow(px / LA.x * 512.0, 0.6), 0.06, 0.5);
  float foam = cover(L, c, soft);
  vec2 rel = (A.gb - 0.5) * 2.0 * wa + (D.gb - 0.5) * wb;
  // ---- the falling part of a step: streaks
  vec4 F = vec4(0.0);
  if (steep > 0.0) {
    const vec2 LF = vec2(1.7, 2.6);
    F = textureGrad(uFalls, vec2(vUV.x, 2.8 * uTime - vUV.y) / LF, qx / LF, -qy / LF);
    float w = smoothstep(0.2, 0.8, F.r * 1.5 + c * 0.7 - 0.25 + (n1 - 0.5) * 0.7);
    foam = mix(foam, w, steep);
    rel = mix(rel, (F.ga - 0.5) * vec2(2.0, -1.5), steep);
  }
  // ---- the surface: long smooth lumps that stay in place over the stones,
  // small ripples that run
  float calm = 1.0 - 0.6 * steep;
  vec4 M = lace(vec2(3.1, 4.3), 0.12, vec2(0.71, 0.17));
  vec3 g = ripples(vec2(0.42, 0.9075), 1.9, 0.5, mix(0.05, 0.13, fast)) + ripples(vec2(-0.47, 0.8827), 0.83, 0.75, mix(0.05, 0.11, fast));
  g.xy = (g.xy + (M.gb - 0.5) * 2.0 * mix(0.05, 0.2, fast)) * calm;
  vec3 n = normalize(N - B * g.x - T * g.y);
  float cv = max(dot(n, V), 0.0);
  cv = sqrt(cv * cv + 0.4 * g.z);
  float fr = 0.02 + 0.98 * pow(1.0 - min(cv, 1.0), 5.0);
  vec3 r = reflect(-V, n);
  r.y = abs(r.y);
  // what it mirrors: the sky over dark banks, higher on the sides and upstream
  vec2 fl = normalize(T.xz + vec2(1e-5, 0.0)), rh = r.xz / max(length(r.xz), 1e-3);
  float al = dot(rh, fl), si = dot(rh, vec2(-fl.y, fl.x));
  float top = 0.13 + 0.4 * si * si * (1.0 + 0.1 * vUV.x * sign(si)) + max(-al, 0.0) * (0.12 - T.y) + 0.3 * (vnoise(vec2(al, si) * 6.0 + 20.0) - 0.5);
  float sp = 0.05 + sqrt(g.z);
  vec3 mir = toLight(mix(vec3(0.028, 0.04, 0.022), skyAt(r.y), smoothstep(top - sp, top + sp, r.y)));
  // ---- the water, clear, greener where it is deeper
  float way = depth / sqrt(1.0 - (1.0 - cv * cv) * 0.565);
  float clear = exp(-2.1 * way);
  vec3 lit = around(1.0) + SUNLIGHT * max(uSun.y, 0.0) * uSunK;
  vec3 S = vec3(0.030, 0.058, 0.047) * lit * (1.0 - clear);
  float K = clear;
  // bubbles under the surface: a pale cloud
  float milk = smoothstep(0.12, 0.95, c * (0.45 + 1.0 * A.a)) * 0.8 * (1.0 - 0.4 * steep);
  S = mix(S, vec3(0.30, 0.42, 0.41) * lit, milk);
  K *= 1.0 - milk;
  S = S * (1.0 - fr) + mir * fr * (1.0 - 0.5 * milk);
  K *= 1.0 - fr;
  // the sun on the facets that face it
  vec3 Hv = normalize(V + uSun);
  vec2 hs = vec2(dot(Hv, B), dot(Hv, T)) / max(dot(Hv, N), 0.05) + g.xy;
  float v2 = 0.5 * g.z + 0.0012;
  float glint = exp(-dot(hs, hs) / (2.0 * v2)) / (25.13 * v2 * max(cv, 0.1));
  S += vec3(2.4, 2.3, 2.05) * min(glint * (0.02 + 0.98 * pow(1.0 - max(dot(Hv, V), 0.0), 5.0)), 2.5) * uSunK * (1.0 - milk);
  // ---- the foam, lit
  vec3 nf = normalize(N - (B * rel.x + T * rel.y) * 0.9);
  float dl = max(dot(nf, uSun), 0.0);
  vec3 white = vec3(0.88, 0.91, 0.91) * (around(nf.y) * mix(0.6, 1.0, L) + SUNLIGHT * dl * uSunK * mix(0.75, 1.1, L));
  float op = foam * mix(0.6, 0.97, smoothstep(0.1, 0.7, c));
  S = mix(S, white, op);
  K *= 1.0 - op;
  gl_FragColor = over(S, K, vec3(0.075, 0.07, 0.058));
  gl_FragColor.a *= smoothstep(0.0, 0.05, depth) * near;
${END}`;

// ---- the falls
const veilVert = VERT(`
attribute vec4 aFall;
attribute vec2 aLayer;
varying vec4 vFall;
varying vec2 vLayer;
varying vec3 vN;`, `
  vFall = aFall;
  vLayer = aLayer;
  vN = normal;`);

const veilFrag = `${COMMON}
uniform sampler2D uLace;
uniform sampler2D uFalls;
varying vec4 vFall; // across (m), fallen (m), height of the fall (m), 1 at the sides
varying vec2 vLayer; // 0: on the rock, 1: the sheet, 2: in front; a number of this fall
varying vec3 vN;
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = cameraPosition - vWP;
  float dist = length(V);
  V /= dist;
  float near = 1.0 - smoothstep(uFar.x, uFar.y, dist);
  if (near <= 0.0) discard;
  float x = vFall.x, h = max(vFall.y, 0.0), H = vFall.z, id = vLayer.y, low = H - h;
  bool film = vLayer.x < 0.5, front = vLayer.x > 1.5;
  vec3 N = normalize(vN), A = normalize(vec3(-N.z, 0.0, N.x)); // away from the rock, across
  float px = length(vec2(dFdx(x), dFdy(x))); // size of a pixel (m)
  // the time it has been falling (s): along it, a picture stretches and
  // speeds up by itself
  float v0 = front ? 1.3 : 0.9, tf = (sqrt(v0 * v0 + 19.62 * h) - v0) / 9.81, left = uTime - tf;
  // each parcel keeps the sideways speed it left with
  float xo = x - (vnoise(vec2(x * 0.8 + 31.0 * id, left * 0.9)) - 0.5) * 0.7 * tf;
  vec2 q = vec2(xo, tf), dx = dFdx(q), dy = dFdy(q);
  vec3 S = vec3(0.0);
  float K = 1.0;
  if (film) {
    // the rock, wet: dark, with trickles that shine
    vec2 l = vec2(1.5, 3.4), p = vec2(x, h), ex = dFdx(p), ey = dFdy(p);
    vec4 a = textureGrad(uFalls, vec2(x, 1.3 * uTime - h) / l + id * 7.0, ex * vec2(1.0, -1.0) / l, ey * vec2(1.0, -1.0) / l);
    vec2 s = (a.ga - 0.5) * vec2(2.4, 1.4);
    vec3 n = normalize(N - A * s.x + vec3(0.0, 0.25 + s.y, 0.0));
    float cv = max(dot(n, V), 0.0), fr = 0.03 + 0.97 * pow(1.0 - cv, 5.0);
    vec3 r = reflect(-V, n);
    float edge = smoothstep(1.0, 0.7, vFall.w + 0.5 * (vnoise(vec2(x * 1.5, h * 0.8) + 9.0) - 0.5));
    S = fr * toLight(mix(vec3(0.03, 0.04, 0.025), skyAt(max(r.y, 0.0)), smoothstep(0.1, 0.45, r.y)));
    vec3 Hv = normalize(V + uSun);
    S += SUNLIGHT * pow(max(dot(n, Hv), 0.0), 60.0) * uSunK * 0.8;
    float wet = 0.55 * edge, thin = smoothstep(0.22, 0.6, a.r) * edge * 0.35;
    S = mix(S * edge, vec3(0.8) * (around(0.0) + SUNLIGHT * max(dot(n, uSun), 0.0) * uSunK), thin);
    K = (1.0 - wet) * (1.0 - thin);
  } else {
    const vec2 L1 = vec2(2.3, 1.9), L2 = vec2(3.7, 2.7);
    float o = id * 7.0 + (front ? 0.4 : 0.0);
    vec4 a = textureGrad(uFalls, vec2(xo, -tf) / L1 + vec2(o, fract(uTime / L1.y)), dx * vec2(1.0, -1.0) / L1, dy * vec2(1.0, -1.0) / L1);
    vec4 b = textureGrad(uFalls, vec2(-xo, -tf) / L2 + vec2(o * 1.7, fract(uTime / L2.y) + 0.3), dx * vec2(-1.0, -1.0) / L2, dy * vec2(-1.0, -1.0) / L2);
    // where the lip lets the water through, and its pulses
    float s1 = vnoise(vec2(xo * 1.3 + 17.0 * id, 3.0)), s2 = mix(vnoise(vec2(xo * 4.7 + 5.0 * id, 9.0)), 0.5, smoothstep(0.08, 0.25, px));
    float side = vFall.w + 0.35 * (vnoise(vec2(xo * 1.9 + 7.0, left * 1.3)) - 0.5);
    float core = smoothstep(1.0, 0.45, side);
    float flow = smoothstep(0.2 - 0.12 * tf, 0.95, (0.35 + 0.75 * core) * (s1 * 0.75 + s2 * 0.45) + 0.12 * core) * core * (0.6 + 0.8 * vnoise(vec2(xo * 0.6 + 3.0, left * 1.9)));
    float d = (a.r + b.r) * 2.4;
    float air = smoothstep(0.03, 0.34, tf + 0.2 * (s1 - 0.5));
    float thick = front ? smoothstep(0.55, 1.6, d) * flow * 0.9 * air + (a.b + b.b) * 0.5 * air * core : flow * mix(1.0, d, 0.35 + 0.65 * air) * (1.5 + 1.0 * tf);
    // the foot: it boils
    float hs = clamp(0.11 * H, 0.18, 0.85);
    vec2 lf = vec2(1.6, 2.1), p = vec2(x, h), ex = dFdx(p), ey = dFdy(p);
    vec4 e = textureGrad(uLace, vec2(x, h + 0.9 * uTime) / lf + id, ex / lf, ey / lf);
    float foot = smoothstep(hs * (0.35 + 1.4 * e.a), 0.0, low) * smoothstep(1.05, 0.7, vFall.w);
    float op = 1.0 - exp(-1.5 * thick);
    op = max(op, foot * (front ? 0.5 : 0.92));
    // white where it is broken by the air, glassy just after the lip
    vec2 s = (a.ga + b.ga - 1.0) * vec2(1.6, 1.1);
    s = mix(s, (e.gb - 0.5) * vec2(2.2, -2.2), foot);
    vec3 n = normalize(N - A * s.x - vec3(0.0, s.y - 0.25, 0.0));
    float dl = dot(n, uSun), back = dot(N, uSun);
    // (the rock behind keeps the sun away when it stands on that side)
    float sunlit = back > 0.0 ? 1.0 : smoothstep(0.4, -0.2, h - (0.1 + 0.9 * tf) * uSun.y / max(-back, 0.02));
    float body = clamp(d * 0.45, 0.0, 1.0);
    vec3 white = vec3(0.88, 0.91, 0.92) * (around(0.35 + 0.5 * n.y) * mix(0.65, 1.0, body) + SUNLIGHT * (0.25 + 0.75 * max(dl, 0.0)) * sunlit * uSunK * mix(0.7, 1.1, body));
    vec3 gl = normalize(N + vec3(0.0, 1.6 * (1.0 - smoothstep(0.0, 0.5, h)), 0.0) - A * s.x * 0.5);
    vec3 r = reflect(-V, gl);
    float fr = 0.03 + 0.97 * pow(1.0 - max(dot(gl, V), 0.0), 5.0);
    vec3 glass = vec3(0.03, 0.055, 0.047) + fr * toLight(mix(vec3(0.03, 0.04, 0.025), skyAt(max(r.y, 0.0)), smoothstep(0.1, 0.4, r.y)));
    S = mix(glass, white, max(air, foot)) * op;
    K = 1.0 - op;
  }
  gl_FragColor = over(S, K, vec3(0.03, 0.029, 0.025));
  gl_FragColor.a *= smoothstep(0.0, 0.12, low) * near;
${END}`;

// ---- the mist
const mistVert = VERT(`
attribute vec4 aFoot; // where, how big (m)
attribute vec4 aWay; // drift along x and z (m/s), when, for how long (s)
attribute vec2 aKind;
uniform float uTime;
varying vec2 vQ;
varying vec4 vMist; // how old (0..1), a number, distance (m), height over the pool (m)`, `
  float age = fract(uTime / aWay.w + aWay.z), size = aFoot.w * mix(0.55, 1.5, sqrt(age));
  vec3 at = (modelMatrix * vec4(aFoot.xyz, 1.0)).xyz;
  float up = size * 0.33 + aKind.y * age;
  at += vec3(aWay.x * age * aWay.w, up, aWay.y * age * aWay.w);
  vec3 to = normalize(cameraPosition - at), side = normalize(vec3(to.z, 0.0, -to.x)), top = cross(to, side);
  wp = vec4(at + (side * position.x + top * position.y) * size, 1.0);
  vQ = position.xy * 2.0;
  vMist = vec4(age, aKind.x, distance(cameraPosition, at), wp.y - (modelMatrix * vec4(aFoot.xyz, 1.0)).y);`);

const mistFrag = `${COMMON}
uniform sampler2D uLace;
varying vec2 vQ;
varying vec4 vMist;
void main() {
  #include <logdepthbuf_fragment>
  float e = 1.0 - dot(vQ, vQ), near = 1.0 - smoothstep(uFar.x, uFar.y, vMist.z);
  if (e <= 0.0 || near <= 0.0) discard;
  float a = texture2D(uLace, vQ * vec2(0.21, 0.17) + vec2(vMist.y * 7.0, vMist.y * 3.0 - 0.05 * uTime)).a;
  a = e * e * smoothstep(0.15, 0.85, a) * smoothstep(0.0, 0.2, vMist.x) * (1.0 - vMist.x) * 0.75;
  // (the camera goes through; nothing under the pool)
  a *= smoothstep(1.0, 6.0, vMist.z) * smoothstep(-0.1, 0.5, vMist.w) * near;
  vec3 V = normalize(cameraPosition - vWP);
  float to = max(dot(-V, uSun), 0.0);
  vec3 S = (around(0.6) * 0.95 + SUNLIGHT * uSunK * (0.45 + 0.9 * to * to * to * to)) * a;
  gl_FragColor = over(S, 1.0 - a, vec3(0.05, 0.05, 0.043));
${END}`;

// ------------------------------------------------------------- materials ---
export function torrentMaterials(shared, { relief = true } = {}) {
  const uniforms = { ...shared, uLace: { value: picture('lace', lacePixels) }, uFalls: { value: picture('falls', fallPixels) }, uFar: { value: new THREE.Vector2(1100, 1700) } };
  const make = (name, vertexShader, fragmentShader) => {
    const m = new THREE.ShaderMaterial({ name, uniforms, vertexShader, fragmentShader, defines: relief ? { RELIEF: 1 } : {}, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    return m;
  };
  const strip = make('torrent', stripVert, stripFrag), veil = make('torrent-fall', veilVert, veilFrag), mist = make('torrent-mist', mistVert, mistFrag);

  // list: { x, y, z, h, w, nx, nz } (the foot of each fall)
  const mistMesh = (list) => {
    if (!list || !list.length) return null;
    const rnd = mulberry32(77), foot = [], way = [], kind = [], o = list[0], box = new THREE.Box3(), v = new THREE.Vector3();
    for (const f of list) {
      const n = Math.max(6, Math.min(14, Math.round(3 + 0.7 * f.h + 0.6 * f.w))), size = Math.min(4.5, 0.9 + 0.3 * f.h + 0.12 * f.w);
      for (let i = 0; i < n; i++) {
        const t = ((i + rnd()) / n - 0.5) * f.w * 0.9, out = 0.2 + 0.9 * rnd() + 0.08 * f.h, s = size * (0.6 + 0.7 * rnd()), life = 3.5 + 3 * rnd();
        const x = f.x - f.nz * t + f.nx * out, z = f.z + f.nx * t + f.nz * out;
        foot.push(x - o.x, f.y - o.y, z - o.z, s);
        way.push(f.nx * (0.25 + 0.35 * rnd()) + 0.1, f.nz * (0.25 + 0.35 * rnd()) + 0.08, rnd(), life);
        kind.push(rnd(), (0.5 + 0.2 * f.h) * (0.5 + 0.8 * rnd()));
        box.expandByPoint(v.set(x - o.x, f.y - o.y, z - o.z));
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(new Float32Array(foot), 4));
    g.setAttribute('aWay', new THREE.InstancedBufferAttribute(new Float32Array(way), 4));
    g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kind), 2));
    g.instanceCount = foot.length / 4;
    g.boundingBox = box.expandByScalar(10);
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const m = new THREE.Mesh(g, mist);
    m.position.set(o.x, o.y, o.z);
    return m;
  };
  return { strip, veil, mist, mistMesh };
}
