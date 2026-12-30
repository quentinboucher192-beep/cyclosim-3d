// From the scene to the screen. The scene is drawn in its real light (much
// brighter than a screen can show) in a picture of its own; then:
//  - the corners and hollows the sky hardly reaches are darkened, and small
//    things (grass, stones, kerbs, wheels) cast their shadow on what is next
//    to them: only on the share of the light that they really hide;
//  - bright things glow a little, the eye gets used to the shade of a forest;
//  - the light is brought to what a screen can show, like a photograph;
//  - the picture is sharpened, and enlarged when the graphics card is too slow
//    to draw all the pixels of the screen (the size follows its speed).
// `thrifty`: the same picture for a card without memory of its own, where each
// pixel written or read counts: colours in 4 bytes instead of 8, a glow made
// from a quarter of the size.
import * as THREE from 'three';
import { Temporal } from './temporal.js';
import { FINE } from './weather.js';
import { shadeAt } from './shadows.js';
import { roadPhotoUniforms } from './photomats.js';
import { Effects, HEAD, LAND, GRAIN } from './effects.js';

// The alpha of the solid things says which share of their light comes
// straight from the sun (0 to 0.9; 1: not known).
let patched = false;
export function installLightShare() {
  if (patched) return;
  patched = true;
  THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace(
    'gl_FragColor =',
    `#if defined( OPAQUE ) && ! defined( TONE_MAPPING ) && ( defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG ) )
{ const vec3 lsW = vec3( 0.2126, 0.7152, 0.0722 );
  float lsD = dot( reflectedLight.directDiffuse + reflectedLight.directSpecular, lsW );
  diffuseColor.a = 0.9 * clamp( lsD / max( lsD + dot( reflectedLight.indirectDiffuse + reflectedLight.indirectSpecular, lsW ), 1e-4 ), 0.0, 1.0 ); }
#endif
gl_FragColor =`
  );
}

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const KINDS = 20; // (what fineTell can say, see weather.js: the roads, the layers of the ground)
const EDGE = 12; // (pixels of the landscape around the screen: what comes in when the eye turns)
const LUM = `float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }`;
const IGN = `float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

// distance along the view (m), at the size of the shadows below
const DEPTH = `
varying vec2 vUv;
uniform highp sampler2D tDepth;
uniform vec4 uCam; // (projection: 10, 14; reversed; far)
uniform ivec2 uStep;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * uStep, m = textureSize(tDepth, 0) - 1;
  float d = texelFetch(tDepth, min(p, m), 0).r;
  float ndc = uCam.z > 0.5 ? d : 2.0 * d - 1.0;
  gl_FragColor = vec4(min(uCam.y / max(ndc + uCam.x, 1e-9), uCam.w));
}`;

const SHADE = `
varying vec2 vUv;
uniform highp sampler2D tZ;
uniform vec2 uInv;  // size of the view one metre away, halved
uniform vec2 uSize; // of tZ (pixels)
uniform vec3 uSunV; // toward the sun, in the view
uniform float uSeed;
uniform float uFar;
uniform float uMist; // how thick the air is (0: clear)
uniform sampler2D tScene;
uniform ivec2 uStep;
uniform float uWide; // how far what is computed here is spread afterwards (pixels of it)
${IGN}
// (trees have the shade of their own leaves: they take none of this one, see SHOW)
bool tree(vec2 o) { return texelFetch(tScene, clamp(ivec2(gl_FragCoord.xy + o * uWide) * uStep, ivec2(0), textureSize(tScene, 0) - 1), 0).a >= 1.1; }
float zAt(vec2 uv) { return textureLod(tZ, uv, 0.0).r; }
vec3 at(vec2 uv, float z) { return vec3((uv * 2.0 - 1.0) * uInv * z, -z); }
void main() {
  vec2 px = 1.0 / uSize;
  float z = zAt(vUv);
  if (z > min(uFar * 0.9, 3000.0) || (tree(vec2(0.0)) && tree(vec2(-1.0)) && tree(vec2(1.0)) && tree(vec2(-1.0, 1.0)) && tree(vec2(1.0, -1.0)))) { gl_FragColor = vec4(1.0); return; }
  vec3 P = at(vUv, z);
  // the slope of the surface: the smaller step on each side
  vec3 l = P - at(vUv - vec2(px.x, 0.0), zAt(vUv - vec2(px.x, 0.0))), r = at(vUv + vec2(px.x, 0.0), zAt(vUv + vec2(px.x, 0.0))) - P;
  vec3 b = P - at(vUv - vec2(0.0, px.y), zAt(vUv - vec2(0.0, px.y))), t = at(vUv + vec2(0.0, px.y), zAt(vUv + vec2(0.0, px.y))) - P;
  vec3 N = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
  // (another grain at each picture, when they complete one another)
  float n1 = ign(gl_FragCoord.xy + uSeed), n2 = ign(gl_FragCoord.xy + vec2(37.0, 17.0) + uSeed);
  // ---- how much of the sky is hidden around it
  float R = 0.7 + 0.055 * z, rp = min(0.5 * R / (uInv.y * z) * uSize.y, 0.16 * uSize.y), occ = 0.0;
  if (rp > 1.5) {
    for (int i = 0; i < DIRS; i++) {
      float a = (float(i) + n1) * ${(Math.PI * 2).toFixed(6)} / float(DIRS), most = 0.0;
      vec2 dir = vec2(cos(a), sin(a)) * px;
      for (int j = 0; j < STEPS; j++) {
        float f = (float(j) + 0.25 + 0.75 * n2) / float(STEPS);
        vec2 uv = vUv + dir * (1.0 + f * f * rp);
        vec3 S = at(uv, zAt(uv)) - P;
        float d2 = dot(S, S), c = dot(S, N) / sqrt(d2 + 1e-6);
        most = max(most, (c - 0.08) * clamp(1.15 - d2 / (R * R), 0.0, 1.0));
      }
      occ += most;
    }
    occ = clamp(occ / float(DIRS) * 1.35, 0.0, 1.0);
  }
  float ao = (1.0 - occ) * (1.0 - occ * 0.35);
  // ---- shadows of the small things, over a few decimetres
  float sun = 1.0, fade = 1.0 - smoothstep(60.0, 110.0, z);
  if (fade > 0.0 && dot(N, uSunV) > 0.0) {
    float len = 0.3 + 0.02 * z, thick = 0.12 + 0.02 * z;
    vec3 O = P + N * (0.004 + 0.0012 * z);
    for (int i = 0; i < RAY; i++) {
      float f = (float(i) + 0.3 + 0.7 * n2) / float(RAY);
      vec3 Q = O + uSunV * (len * f * f);
      vec2 uv = Q.xy / (uInv * -Q.z) * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float dz = -Q.z - zAt(uv);
      if (dz > 0.0015 * z && dz < thick) { sun = f * f * 0.6; break; }
    }
    sun = mix(1.0, sun, fade);
  }
  // (nothing darkens the mist in front of it)
  float clear = exp(-uMist * z);
  gl_FragColor = vec4(mix(1.0, ao, clear), mix(1.0, sun, clear), 0.0, 1.0);
}`;

const BLUR = `
varying vec2 vUv;
uniform sampler2D tFx;
uniform highp sampler2D tZ;
uniform vec2 uSize;
void main() {
  vec2 px = 1.0 / uSize;
  float z = textureLod(tZ, vUv, 0.0).r, w = 0.0;
  vec2 s = vec2(0.0);
  for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
    vec2 uv = vUv + (vec2(i, j) + 0.5) * px;
    // (between four pixels: their mean, where the ground is the same)
    float k = max(0.0, 1.0 - abs(textureLod(tZ, uv, 0.0).r - z) / (0.05 + 0.03 * z)) + 1e-4;
    s += textureLod(tFx, uv, 0.0).rg * k;
    w += k;
  }
  gl_FragColor = vec4(s / w, 0.0, 1.0);
}`;

// half the size each time (13 readings: steady when things move)
const DOWN = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
vec3 g(float x, float y) {
  // (one pixel that is no number would spread over all of the picture)
  vec3 c = textureLod(tMap, vUv + vec2(x, y) * uPx, 0.0).rgb;
  return c.r + c.g + c.b < 1e6 ? clamp(c, 0.0, 24.0) : vec3(0.0);
}
void main() {
  vec3 c = g(0.0, 0.0) * 0.125 + (g(-1.0, -1.0) + g(1.0, -1.0) + g(-1.0, 1.0) + g(1.0, 1.0)) * 0.125
    + (g(-2.0, 0.0) + g(2.0, 0.0) + g(0.0, -2.0) + g(0.0, 2.0)) * 0.0625 + (g(-2.0, -2.0) + g(2.0, -2.0) + g(-2.0, 2.0) + g(2.0, 2.0)) * 0.03125;
  gl_FragColor = vec4(c, 1.0);
}`;
// a quarter of the size at once (the mean of 4 x 4 pixels)
const QUARTER = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
vec3 g(float x, float y) {
  vec3 c = textureLod(tMap, vUv + vec2(x, y) * uPx, 0.0).rgb;
  return c.r + c.g + c.b < 1e6 ? clamp(c, 0.0, 24.0) : vec3(0.0);
}
void main() { gl_FragColor = vec4((g(-1.0, -1.0) + g(1.0, -1.0) + g(-1.0, 1.0) + g(1.0, 1.0)) * 0.25, 1.0); }`;
const UP = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tMore;
uniform vec2 uPx;
vec3 g(float x, float y) { return textureLod(tMap, vUv + vec2(x, y) * uPx, 0.0).rgb; }
void main() {
  vec3 c = g(0.0, 0.0) * 0.25 + (g(-1.0, 0.0) + g(1.0, 0.0) + g(0.0, -1.0) + g(0.0, 1.0)) * 0.125 + (g(-1.0, -1.0) + g(1.0, -1.0) + g(-1.0, 1.0) + g(1.0, 1.0)) * 0.0625;
  gl_FragColor = vec4(mix(textureLod(tMore, vUv, 0.0).rgb, c, 0.62), 1.0);
}`;

// the eye: how bright the picture is, slowly followed
const EYE = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform sampler2D tLast;
uniform float uK;
${LUM}
void main() {
  float s = 0.0, w = 0.0;
  for (int j = 0; j < 8; j++) for (int i = 0; i < 12; i++) {
    vec2 uv = (vec2(i, j) + 0.5) / vec2(12.0, 8.0);
    float k = 1.0 - 0.75 * smoothstep(0.5, 1.0, uv.y); // (the road more than the sky)
    s += log(max(lum(textureLod(tMap, uv, 0.0).rgb), 0.01)) * k;
    w += k;
  }
  float last = textureLod(tLast, vec2(0.5), 0.0).r;
  gl_FragColor = vec4(vec3(mix(last, s / w, uK)), 1.0);
}`;

// (curve of a photograph: true in the middle, soft in the lights, deep in
// the shade; after H. Uchimura)
const FILM = `
vec3 film(vec3 x) {
  const float m = 0.2, l = 0.25, c = 1.2;
  const float S0 = m + (1.0 - m) * l, C = 1.0 / (1.0 - S0);
  vec3 w0 = 1.0 - smoothstep(vec3(0.0), vec3(m), x), w2 = step(vec3(S0), x), w1 = 1.0 - w0 - w2;
  return m * pow(max(x, 0.0) / m, vec3(c)) * w0 + x * w1 + (1.0 - (1.0 - S0) * exp(-C * (x - S0))) * w2;
}
// what the screen shows of this light (linear): glow, soft: see below
vec3 shown(vec3 c, vec3 glow, float soft, float exposure, float uGlow, float uClear) {
  // (what is bright over a wide part of the picture, the sky, is held back a
  // little, and what is dark comes forward, as the eye does; small things gain
  // some contrast)
  c *= pow(clamp((lum(c) + 0.02) / (soft + 0.02), 0.4, 2.5), uClear) * pow(clamp(0.2 / (soft * exposure + 0.02), 0.3, 3.0), 0.16);
  c = mix(c, glow, uGlow) * exposure;
  // (each colour on its own turns bright ones pale, the brightness alone
  // keeps them garish: a mix, like film)
  float L = max(lum(c), 1e-4);
  vec3 a = film(c), b = c / L * film(vec3(L)).r;
  c = mix(a, min(b, vec3(1.0)), 0.35);
  // (measured on photographs of roads at the same hour: the more a colour is
  // vivid, the less of it a camera keeps, and what is green in the sun is
  // deeper, and less yellow, than one thinks)
  float hi = max(max(c.r, max(c.g, c.b)), 1e-3), leaf = clamp((c.g - max(c.r * 0.92, c.b)) / hi * 3.0, 0.0, 1.0);
  L = lum(c);
  c.r *= 1.0 - 0.14 * leaf;
  return clamp(mix(vec3(L), c, 1.12 - 0.14 * (hi - min(c.r, min(c.g, c.b))) / hi - 0.08 * leaf) * (1.0 - 0.34 * leaf * min(L * 8.0, 1.0)), 0.0, 1.0);
}`;

const SHOW = `
varying vec2 vUv;
uniform sampler2D tScene;
uniform sampler2D tFx;
uniform sampler2D tGlow;
uniform sampler2D tSoft;
uniform sampler2D tEye;
uniform highp sampler2D tZ;
uniform highp sampler2D tDepth;
uniform vec4 uCam;
uniform vec2 uFxSize;
uniform float uExposure;
uniform float uGlow;
uniform float uClear;
uniform float uShades; // 0: there are none for now (they are not looked for)
${LUM}
${FILM}
void main() {
  vec4 hdr = texelFetch(tScene, ivec2(gl_FragCoord.xy), 0);
  // (what lies there, see fineTell in weather.js: that goes to the last pass)
  float told = 1.0;
  if (hdr.a < 0.0) {
    uint m = floatBitsToUint(-hdr.a);
    int kind = int(m >> 23) - 113;
    if (kind >= 0 && kind < KINDS) told = float(kind * 8 + int(kind == 0 ? m >> 19 & 7u : m >> 20 & 7u)) / 255.0;
    hdr.a = float(m >> 13 & 63u) / 70.0;
  }
  vec3 c = hdr.rgb;
  #ifdef SHADED
  // (trees carry the shade of their own leaves: over 1; far away there is none)
  if (uShades > 0.5 && hdr.a < 1.1) {
  #ifdef WHOLE
  // (shades of this size: spread here, over four pixels each way where the ground
  // is the same. Between four pixels: their mean)
  float z = textureLod(tZ, vUv, 0.0).r, w = 0.0;
  vec2 fx = vec2(0.0), px = 1.0 / uFxSize;
  if (z > min(uCam.w * 0.9, 3000.0)) fx = vec2(1.0);
  else {
    for (int j = -2; j < 2; j++) for (int i = -2; i < 2; i++) {
      vec2 uv = vUv + (vec2(i, j) + 0.5) * px;
      float k = max(0.0, 1.0 - abs(textureLod(tZ, uv, 0.0).r - z) / (0.05 + 0.03 * z)) + 1e-4;
      fx += textureLod(tFx, uv, 0.0).rg * k;
      w += k;
    }
    fx /= w;
  }
  #else
  // the four nearest shades, those at the same distance
  float d = textureLod(tDepth, vUv, 0.0).r, ndc = uCam.z > 0.5 ? d : 2.0 * d - 1.0, z = min(uCam.y / max(ndc + uCam.x, 1e-9), uCam.w);
  vec2 q = vUv * uFxSize - 0.5, f = fract(q), o = (floor(q) + 0.5) / uFxSize, px = 1.0 / uFxSize, fx = vec2(0.0);
  float w = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 s = vec2(i & 1, i >> 1), uv = o + s * px;
    float k = ((s.x > 0.5 ? f.x : 1.0 - f.x) * (s.y > 0.5 ? f.y : 1.0 - f.y) + 0.02) / (0.02 + abs(textureLod(tZ, uv, 0.0).r - z) / (0.2 + 0.05 * z));
    fx += textureLod(tFx, uv, 0.0).rg * k;
    w += k;
  }
  fx /= w;
  #endif
  // (leaves and water do not say what they get from the sun)
  float sun = hdr.a > 0.93 ? 0.55 : hdr.a / 0.9;
  fx = mix(fx, vec2(1.0), smoothstep(1.0, 1.1, hdr.a));
  // (nor does grass, 0.95; both have the shade of their own leaves already, and
  // so has what is green under them: in a wood nothing is black)
  fx = mix(fx, vec2(1.0), 0.7 * max(smoothstep(0.915, 0.94, hdr.a), clamp((c.g / max(max(c.r, c.b), 1e-4) - 1.05) * 6.0, 0.0, 1.0)));
  c *= (1.0 - sun) * fx.x + sun * fx.y * mix(1.0, fx.x, 0.2);
  }
  #endif
  float eye = exp(textureLod(tEye, vec2(0.5), 0.0).r);
  c = shown(c, textureLod(tGlow, vUv, 0.0).rgb, lum(textureLod(tSoft, vUv, 0.0).rgb), uExposure * clamp(sqrt(0.24 / eye), 0.75, 3.0), uGlow, uClear);
  gl_FragColor = sRGBTransferOETF(vec4(c, 1.0));
  gl_FragColor.a = told;
}`;

// Enlarged if need be (Catmull-Rom), then sharpened: the more a detail is
// faint, the more it is helped; edges that are sharp already are left alone.
const sharpText = (fx) => `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uSize; // of tMap
uniform float uSharp;
uniform float uGrow;
${IGN}${fx ? `\nuniform vec2 uFxGrain;${GRAIN}` : ''}
vec3 bic(vec2 uv) {
  vec2 p = uv * uSize, i = floor(p - 0.5) + 0.5, f = p - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, p0 = (i - 1.0) / uSize, p3 = (i + 2.0) / uSize, p12 = (i + w2 / w12) / uSize;
  vec4 s = vec4(textureLod(tMap, vec2(p12.x, p0.y), 0.0).rgb, 1.0) * (w12.x * w0.y)
    + vec4(textureLod(tMap, vec2(p0.x, p12.y), 0.0).rgb, 1.0) * (w0.x * w12.y)
    + vec4(textureLod(tMap, p12, 0.0).rgb, 1.0) * (w12.x * w12.y)
    + vec4(textureLod(tMap, vec2(p3.x, p12.y), 0.0).rgb, 1.0) * (w3.x * w12.y)
    + vec4(textureLod(tMap, vec2(p12.x, p3.y), 0.0).rgb, 1.0) * (w12.x * w3.y);
  return max(s.rgb / s.a, 0.0);
}
void main() {
  vec2 px = 1.0 / uSize;
  vec3 e = uGrow > 0.5 ? bic(vUv) : textureLod(tMap, vUv, 0.0).rgb;
  vec3 a = textureLod(tMap, vUv + vec2(0.0, -px.y), 0.0).rgb, b = textureLod(tMap, vUv + vec2(-px.x, 0.0), 0.0).rgb;
  vec3 c = textureLod(tMap, vUv + vec2(px.x, 0.0), 0.0).rgb, d = textureLod(tMap, vUv + vec2(0.0, px.y), 0.0).rgb;
  vec3 lo = min(e, min(min(a, b), min(c, d))), hi = max(e, max(max(a, b), max(c, d)));
  vec3 k = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0)) * -uSharp;
  vec3 o = clamp(((a + b + c + d) * k + e) / (1.0 + 4.0 * k), 0.0, 1.0);
${fx ? '  o = fxGrain(o, gl_FragCoord.xy, uFxGrain.x, uFxGrain.y);\n' : ''}  gl_FragColor = vec4(o + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

// (two pieces of the next one that ghosts.js needs too: how far the landscape is
// at a point of it, and which point of it is here)
// (read by its place: this texture is not smoothed, nor repeated)
const DEEP = `float deep(vec2 s) { return textureLod(tDepth, s + uJit / uLow, 0.0).r; }`;
// (from: where the distances to try begin; near: how far the closest thing there is, when that is
// known: a bar of a gate, one pixel wide, is missed on every other line with a distance that is only about right)
const search = (told, from = '0.0827', near = '') => `  // which point of the landscape is here now? Followed along its depth, from
  // what is in front around (its edges move with it)
  vec2 s = (vUv - 0.5) * uFit + 0.5, b = 1.5 / uLow;
  float d = deep(s);
  if (uMoves > 0.5) {
    float n = d, told = ${told};
    vec2 first = s;
    if (told > 0.25) n = max(d, max(max(deep(s + b), deep(s - b)), max(deep(s + vec2(b.x, -b.y)), deep(s + vec2(-b.x, b.y)))));
    // (a post at the side of the road goes by faster than that: where was it, had
    // it been 3, 4.3, 6, 8.5, 12 or 17 m away? The closest one that is really there)
    vec4 far = uTo * vec4(s * 2.0 - 1.0, 0.0, 1.0);
${near ? `    bool found = false;
    if (told > 0.75) {
      float z = ${near};
      vec4 q = far + uTo[2] * z;
      float w = clamp(q.w, 0.1, 4.0);
      vec2 o = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uFit * (w * sqrt(w));
      float c = deep(s + o);
      if (max(abs(o.x) * uSize.x, abs(o.y) * uSize.y) >= 1.5 && c > 1.2 * n && c > 0.93 * z && c < 1.07 * z) {
        s += o;
        d = n = c;
        found = true;
      } else {
        // (or it is a little further: as far as what is just beside)
        z = max(deep(s + o - vec2(1.0 / uLow.x, 0.0)), deep(s + o + vec2(1.0 / uLow.x, 0.0)));
        if (z > 1.2 * n) {
          q = far + uTo[2] * z;
          w = clamp(q.w, 0.1, 4.0);
          o = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uFit * (w * sqrt(w));
          c = deep(s + o);
          if (max(abs(o.x) * uSize.x, abs(o.y) * uSize.y) >= 1.5 && c > 0.93 * z && c < 1.07 * z) {
            s += o;
            d = n = c;
            found = true;
          }
        }
      }
    }
` : ''}    if (told > 0.75${near ? ' && !found' : ''}) for (float z = ${from}; z > 0.0145; z *= 0.71) {
      vec4 q = far + uTo[2] * z;
      float w = clamp(q.w, 0.1, 4.0);
      vec2 o = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uFit * (w * sqrt(w));
      if (max(abs(o.x) * uSize.x, abs(o.y) * uSize.y) < 1.5) break; // (and less for what is behind)
      float c = deep(s + o);
      if (c > 1.2 * n && c > 0.82 * z && c < 1.22 * z) {
        s += o;
        d = n = c;
        break;
      }
    }
    vec3 rest = vec3(s, d); // (the furthest thing met on the way)
    float left = 0.0, front = n;
    vec2 there = s;
    for (int i = 0; i < 3; i++) {
      vec4 q = uTo * vec4(s * 2.0 - 1.0, n, 1.0);
      // (what is closer now goes by faster than its place in the landscape does:
      // by the distance then over the one now, twice that for the ground)
      float w = clamp(q.w, 0.1, 4.0);
      vec2 o = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uFit * (w * sqrt(w));
      left = max(abs(o.x) * uSize.x, abs(o.y) * uSize.y);
      if (i == 0) there = s + o;
      if (n == d && left < 0.1) break; // (found, to a tenth of a pixel)
      s += o;
      // (a last small step beside something thin, a bar, a wire: it is still that one)
      float c = deep(s);
      if (n == d && left < 1.5 && c < 0.9 * d) break;
      d = n = c;
      if (d < rest.z) rest = vec3(s, d);
    }
    // (it went away from here, and nobody saw what was behind it: what is beside)
    // (at the foot of a post it is hardly further than the post)
    if (left > 2.0 && rest.z < 0.96 * d) {
      s = rest.xy;
      d = rest.z;
    }
    // (a crown that was in front beside it has gone by: its edge is still in the
    // colours there, a thin outline in the sky. A little further from it, then)
    // (in the open sky, where the crown has no edge any more: between its leaves of a
    // moment ago there was only more of them, and they hung there as crumbs)
    vec2 away = abs(there - s) * uSize;
    bool gone = d < 0.9 * front && max(away.x, away.y) > 4.0;
    if (gone && d <= 0.0) for (float k = 1.0; k < 2.5; k += 0.6) {
      vec2 o = first + (there - first) * k;
      if (deep(o) <= 0.0 && deep(o + b * vec2(1.0, -1.0)) <= 0.0) {
        s = o;
        gone = false;
        break;
      }
    }
    if (gone) {
      vec4 a = step(0.9 * front, vec4(deep(s + b), deep(s - b), deep(s + vec2(b.x, -b.y)), deep(s + vec2(-b.x, b.y))));
      vec2 o = s + 1.4 * b * sign(vec2(a.y + a.w - a.x - a.z, a.y + a.z - a.x - a.w));
      float c = deep(o);
      if (c < 0.9 * front) {
        s = o;
        d = c;
      }
    }
  }`;
const SEARCH = search('1.0');
// Where there is something to look for, for squares of 8 x 8 pixels (most have
// nothing: the sky, the road, what is far away). First, for each landscape: how
// close and how far it is in each square of its small picture, and 2 pixels around;
const TILES = `
uniform highp sampler2D tDepth;
uniform vec2 uLow;
void main() {
  ivec2 I = ivec2(gl_FragCoord.xy) * 8, M = ivec2(uLow) - 1;
  float hi = 0.0, lo = 1.0;
  for (int y = -2; y < 10; y++) for (int x = -2; x < 10; x++) {
    float d = texelFetch(tDepth, clamp(I + ivec2(x, y), ivec2(0), M), 0).r;
    hi = max(hi, d);
    lo = min(lo, d);
  }
  gl_FragColor = vec4(hi, lo, 0.0, 1.0);
}`;
// then for each picture of the screen, r: 0 nothing, 0.5 an edge, over 0.75 something close
// may have come here, and the first of the distances where it may be: the search begins there (the same places as in SEARCH, a little wider); g: the shadow of
// the rider may be there, and how close that thing is.
const FLAGS = `
uniform sampler2D tTiles;
uniform vec2 uOut;
uniform vec2 uSize;
uniform vec2 uLow;
uniform vec2 uJit;
uniform vec2 uFit;
uniform mat4 uTo;
uniform mat4 uShade;
uniform vec2 uCast;
vec2 tile(vec2 s) {
  ivec2 i = ivec2(floor((s * uLow + uJit) / 8.0 - 0.5)), M = ivec2(ceil(uLow / 8.0)) - 1;
  vec2 a = texelFetch(tTiles, clamp(i, ivec2(0), M), 0).rg, b = texelFetch(tTiles, clamp(i + ivec2(1, 0), ivec2(0), M), 0).rg, c = texelFetch(tTiles, clamp(i + ivec2(0, 1), ivec2(0), M), 0).rg, d = texelFetch(tTiles, clamp(i + 1, ivec2(0), M), 0).rg;
  return vec2(max(max(a.r, b.r), max(c.r, d.r)), min(min(a.g, b.g), min(c.g, d.g)));
}
void main() {
  vec2 uv = gl_FragCoord.xy * 8.0 / uOut, s = (uv - 0.5) * uFit + 0.5, m = tile(s);
  float told = m.x > 1.1 * m.y ? 0.5 : 0.0, shade = 0.0, which = 0.76, close = 0.0;
  vec4 far = uTo * vec4(s * 2.0 - 1.0, 0.0, 1.0);
  for (float z = 0.0827; z > 0.0145; z *= 0.71, which += 0.04) {
    vec4 q = far + uTo[2] * z;
    float w = clamp(q.w, 0.1, 4.0);
    vec2 o = (uv - (q.xy / q.w * 0.5 + 0.5)) * uFit * (w * sqrt(w));
    if (max(abs(o.x) * uSize.x, abs(o.y) * uSize.y) < 0.8) break;
    float c = tile(s + o).x;
    if (c > max(1.17 * m.y, 0.8 * z)) {
      told = which;
      close = c;
      break;
    }
  }
  if (uCast.x > 0.5) {
    // (is all that the eye has in this direction, close or far, beside that map? On
    // each of its four sides, with a third of it around, that is so from one depth on)
    far = uShade * vec4(s * 2.0 - 1.0, 0.0, 1.0);
    vec4 a = vec4(far.xy + 0.3 * far.w, 1.3 * far.w - far.xy), b = vec4(uShade[2].xy + 0.3 * uShade[2].w, 1.3 * uShade[2].w - uShade[2].xy);
    vec2 all = vec2(0.0, 1.0);
    for (int i = 0; i < 4; i++) {
      if (abs(b[i]) < 1e-9) all.y = a[i] < 0.0 ? -1.0 : all.y;
      else if (b[i] > 0.0) all.x = max(all.x, -a[i] / b[i]);
      else all.y = min(all.y, -a[i] / b[i]);
    }
    shade = all.x < all.y ? 1.0 : 0.0;
  }
  // (g, in 8 bits: the first one is the shadow, the seven others how close that thing is, by 2 %)
  gl_FragColor = vec4(told, (128.0 * shade + floor(clamp(log2(max(close, 1e-6) * 90.0) * 0.25, 0.0, 1.0) * 127.0 + 0.5)) / 255.0, 0.0, 1.0);
}`;
const UNFILM = `// (and back: the light behind what the screen shows)
vec3 unfilm(vec3 y) {
  const float m = 0.2, S0 = m + (1.0 - m) * 0.25;
  vec3 x = mix(m * pow(y / m, vec3(0.833)), y, smoothstep(0.0, m, y));
  return mix(x, S0 - log(max((1.0 - y) / (1.0 - S0), 1e-3)) * (1.0 - S0), step(S0, y));
}`;
export const GLSL = { IGN, LUM, FILM, UNFILM, DEEP, SEARCH };

// The landscape carried to where the eye is now (it was drawn a little before,
// see twospeed.js), sharpened, with the shadow of the rider and the rider.
// (fx: with the effects that the rider turned on, see effects.js)
const viewText = (fx) => `
varying vec2 vUv;
uniform sampler2D tMap;         // the landscape, a little wider than the screen
uniform highp sampler2D tDepth; // how far it is (1: close, 0: far away)
uniform vec2 uSize;             // of tMap
uniform vec2 uLow;              // of tDepth
uniform vec2 uJit;              // how far its picture was moved (its pixels)
uniform vec2 uFit;              // the screen in the landscape
uniform mat4 uTo;               // from its view (-1 to 1) to the one of now
uniform float uMoves;           // 0: that is the same one, there is nothing to look for
uniform sampler2D tFlags;       // what there is to look for, see FLAGS
uniform float uSharp;
uniform float uMore;
uniform sampler2D tLow;         // the last small picture (alpha: what lies there)
uniform sampler2D tGrain;       // the grain of the roads, 3.125 m of it
uniform mediump sampler2DArray tGround; // the pictures of the ground
uniform vec2 uKinds[KINDS];     // for each: how many in a metre, which one
uniform mat4 uGround;           // from the view of the landscape to metres (around the eye)
uniform vec3 uGrain; // how strong: of the roads, of the ground, of its relief
uniform sampler2D tRider;
uniform ivec4 uRider;           // its place on the screen: corner, size (pixels)
uniform float uAhead;           // the depth of its nearest point
uniform highp sampler2DShadow tShade; // seen from the sun
uniform mat4 uShade;            // from the view of the landscape to this map
uniform highp sampler2DShadow tSun; // the shadows of the landscape
uniform mat4 uSun;
uniform vec2 uCast;             // there is a shadow of the rider; there are others
uniform vec3 uDark;             // what is left of the light in the shade
uniform vec3 uFoot;             // where a wheel touches the ground, seen from the sun (m)
uniform vec3 uWheels;           // from there to the other one
uniform sampler2D tGlow;
uniform sampler2D tSoft;
uniform sampler2D tEye;
uniform float uExposure;
uniform float uGlow;
uniform float uClear;
${IGN}
${LUM}
${FILM}
${UNFILM}
${fx ? HEAD : ''}${DEEP}
vec2 slopeAt(vec2 s, float d) {
  vec2 o = 1.0 / uLow;
  float l = deep(s - vec2(o.x, 0.0)), r = deep(s + vec2(o.x, 0.0)), u = deep(s - vec2(0.0, o.y)), t = deep(s + vec2(0.0, o.y));
  return vec2(abs(r - d) < abs(d - l) ? r - d : d - l, abs(t - d) < abs(d - u) ? t - d : d - u);
}
// (n: the light one pixel away on each side, all four together, from the same
// readings; lo, hi: the darkest and the brightest)
vec3 bic(vec2 uv, out vec2 f, out vec3 n, out vec3 lo, out vec3 hi) {
  vec2 p = uv * uSize, i = floor(p - 0.5) + 0.5;
  f = p - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, p0 = (i - 1.0) / uSize, p3 = (i + 2.0) / uSize, p12 = (i + w2 / w12) / uSize;
  vec3 m = textureLod(tMap, p12, 0.0).rgb, a = textureLod(tMap, vec2(p12.x, p0.y), 0.0).rgb, b = textureLod(tMap, vec2(p0.x, p12.y), 0.0).rgb, c = textureLod(tMap, vec2(p3.x, p12.y), 0.0).rgb, d = textureLod(tMap, vec2(p12.x, p3.y), 0.0).rgb;
  vec3 s = (m * (w12.x * w12.y) + a * (w12.x * w0.y) + b * (w0.x * w12.y) + c * (w3.x * w12.y) + d * (w12.x * w3.y)) / (w12.x + w12.y - w12.x * w12.y);
  lo = min(m, min(min(a, b), min(c, d)));
  hi = max(m, max(max(a, b), max(c, d)));
  vec3 e = clamp(s, lo, hi);
  vec2 g = 1.0 / (1.0 + f), h = 1.0 / (2.0 - f);
  n = e * (4.0 - g.x - g.y - h.x - h.y) + a * g.y + b * g.x + c * h.x + d * h.y;
  return e;
}
void main() {
  vec2 flags = texelFetch(tFlags, ivec2(gl_FragCoord.xy) >> 3, 0).rg;
${search('flags.x', '0.0827 * exp2(-0.494109 * floor((flags.x - 0.76) * 25.0 + 0.5))', 'exp2(fract(flags.y * 1.9921875) * 4.0315) / 90.0')}
  vec2 f;
  vec3 near4, lo, hi, e = bic(s, f, near4, lo, hi);
  // (between two pixels it is a little softer: the more helped)
  float more = 1.0 + uMore * (f.x * (1.0 - f.x) + f.y * (1.0 - f.y));
  vec3 k = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0)) * -min(uSharp * more, 0.24);
  vec3 c = clamp((near4 * k + e) / (1.0 + 4.0 * k), 0.0, 1.0);
  // ---- the grain of the road and of the ground, finer than the pixels of the small picture: what
  // is missing there between its size and this one
  vec2 at0 = s * uLow + uJit, g = at0 - floor(at0) - 0.5;
  int told = int(texelFetch(tLow, clamp(ivec2(floor(at0)), ivec2(0), ivec2(uLow) - 1), 0).a * 255.0 + 0.5), kind = told >> 3;
  // (which way the surface goes: only where that is used)
  // (what is close grows as one rides toward it: how far the next pixels are is
  // asked of the card, here where all of them come by)
  vec2 slope = vec2(0.0), sx = dFdx(s), sy = dFdy(s);
  if (kind < KINDS) {
    slope = slopeAt(s, d);
    // (a road is drawn a little closer than it is, see polygonOffset)
    vec4 q = uGround * vec4(s * 2.0 - 1.0, max(d + dot(slope, g) - (kind == 0 ? 2.0 : 0.0) * max(abs(slope.x), abs(slope.y)), 1e-9), 1.0);
    vec2 p = q.xz / q.w, k = uSize / uLow;
    // (how far the next pixels are on the ground: along this surface)
    vec3 ex = uGround[0].xzw * (2.0 * sx.x) + uGround[1].xzw * (2.0 * sx.y) + uGround[2].xzw * dot(slope, sx * uLow);
    vec3 ey = uGround[0].xzw * (2.0 * sy.x) + uGround[1].xzw * (2.0 * sy.y) + uGround[2].xzw * dot(slope, sy * uLow);
    vec2 dx = (ex.xy - p * ex.z) / q.w, dy = (ey.xy - p * ey.z) / q.w;
    if (kind == 0) {
      p /= 3.125;
      dx /= 3.125;
      dy /= 3.125;
      float bare = uGrain.x * float(told) / 7.0, a = textureGrad(tGrain, p, dx * 0.85, dy * 0.85).r, b = textureGrad(tGrain, p, dx * k.x, dy * k.y).r;
      vec2 grain = 1.0 + 0.74 * (max(1.0 + (vec2(a, b) * 3.0 - 1.0) * 0.9, 0.12) - 1.0);
      c = clamp(c * pow(grain.x / grain.y, bare), 0.0, 1.0);
    } else {
      // (as gdRead does, see ground.js)
      float size = uKinds[kind].x, more = 0.0;
      if ((told & 4) > 0) {
        const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
        p = TURN * p;
        dx = TURN * dx;
        dy = TURN * dy;
        more = 0.37;
      }
      vec3 at = vec3(p * size + more, uKinds[kind].y);
      dx *= size;
      dy *= size;
      vec4 a = textureGrad(tGround, at, dx * 0.75, dy * 0.75), b = textureGrad(tGround, at, dx * k.x, dy * k.y);
      float much = float(told & 3) / 3.0;
      c = clamp(c * pow((lum(a.rgb) + 0.01) / (lum(b.rgb) + 0.01), uGrain.y * much) * max(1.0 + uGrain.z * much * (a.a - b.a), 0.3), 0.0, 1.0);
    }
  }
${fx ? LAND('uTo * vec4(s * 2.0 - 1.0, d, 1.0)', 'uFit', 'tMap') + '\n' : ''}  // ---- the shadow of the rider, where the sun shines
  if (uCast.x > 0.5 && flags.y > 0.5) {
    vec4 q = uShade * vec4(s * 2.0 - 1.0, d, 1.0);
    vec3 m = q.xyz / q.w;
    if (all(greaterThan(m.xy, vec2(0.0))) && all(lessThan(m.xy, vec2(1.0)))) {
      // (closer: the depth goes evenly along a surface)
      if (kind >= KINDS) slope = slopeAt(s, d);
      float z = max(d + dot(slope, g), 0.0);
      q = uShade * vec4(s * 2.0 - 1.0, z, 1.0);
      m = q.xyz / q.w;
      float turn = ign(gl_FragCoord.xy) * 6.2832, lit = 0.0;
      for (int i = 0; i < 4; i++) {
        float w = turn + float(i) * 1.5708;
        lit += ${shadeAt('tShade', `vec3(m.xy + vec2(cos(w), sin(w)) * ${(1.4 / 512).toFixed(6)} * (i < 2 ? 0.5 : 1.0), clamp(m.z, 0.0, 1.0))`)} * 0.25;
      }
      // (under the bike the sky is hidden too: it stands on the road, in the
      // shade as in the sun)
      m = m * vec3(3.0, 3.0, 7.0) - uFoot;
      m -= uWheels * clamp(dot(m, uWheels) / dot(uWheels, uWheels), 0.0, 1.0);
      float r2 = dot(m, m), sky = 1.0 - 0.3 * exp(-r2 * 90.0) - 0.3 * exp(-r2 * 7.0);
      if (lit * sky < 0.985) {
        float sun = 1.0;
        if (uCast.y > 0.5) {
          q = uSun * vec4(s * 2.0 - 1.0, z, 1.0);
          m = q.xyz / q.w;
          sun = ${shadeAt('tSun', 'vec3(m.xy, m.z + 0.0006)')};
        }
        vec3 x = unfilm(sRGBTransferEOTF(vec4(c, 1.0)).rgb) * (uDark * sky + (1.0 - uDark) * sun * lit) / (uDark + (1.0 - uDark) * sun);
        c = sRGBTransferOETF(vec4(film(x), 1.0)).rgb;
      }
    }
  }
  // ---- the rider, unless something of the landscape is in front
  ivec2 at = ivec2(gl_FragCoord.xy) - uRider.xy;
  if (all(greaterThanEqual(at, ivec2(0))) && all(lessThan(at, uRider.zw))) {
    vec4 t = texelFetch(tRider, at, 0), q = uTo * vec4(s * 2.0 - 1.0, d, 1.0);
    if (t.a > 0.003 && q.z / q.w < uAhead) {
      float eye = exp(textureLod(tEye, vec2(0.5), 0.0).r);
      vec3 x = shown(t.rgb / t.a, textureLod(tGlow, s, 0.0).rgb, lum(textureLod(tSoft, s, 0.0).rgb), uExposure * clamp(sqrt(0.24 / eye), 0.75, 3.0), uGlow, uClear);
      c = mix(c, sRGBTransferOETF(vec4(x, 1.0)).rgb, min(t.a, 1.0));
${fx ? '      fxFar = mix(fxFar, fxMetres(uAhead), min(t.a, 1.0));\n' : ''}    }
  }
${fx ? '  c = fxGrain(fxLens(c, vUv, s, fxFar), gl_FragCoord.xy, uFxGrain.x, uFxGrain.y);\n' : ''}  gl_FragColor = vec4(c + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

export class Pipeline {
  // shade: 0 (none), 0.5 or 1 (size of the shades, of the picture)
  constructor(renderer, { samples = 4, shade = 0.5, dirs = 6, steps = 4, ray = 8, sharp = 0.16, glow = 0.035, clear = 0.16, exposure = 1.3, thrifty = false, temporal = false } = {}) {
    this.renderer = renderer;
    this.first = thrifty ? 1 : 0; // (the largest size of the glow: a quarter, or half)
    this.reversed = renderer.capabilities.reversedDepthBuffer;
    // (with the logarithmic depth of older graphics cards: no shades)
    this.shade = renderer.capabilities.logarithmicDepthBuffer ? 0 : shade;
    this.samples = samples;
    // the pictures before complete each new one (see temporal.js): no need then
    // for several samples in each pixel
    this.temporal = temporal && this.reversed ? new Temporal() : null;
    this.alone = !this.temporal; // (true: each picture on its own, for a film)
    this.seen = null; // (the landscape that is shown, see twospeed.js)
    this.plain = false; // (without the shades, for now)
    this.scale = 1;
    this.light = 0;
    this.w = this.h = 0;
    this.sharp = sharp;
    this.sharper = 0.2; // (what is put together from several pictures is softer)
    this.finer = 0.85;
    // (no alpha in the thrifty one: only the shades read it)
    const light = thrifty && !this.shade ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType, format: THREE.RGBAFormat };
    const picture = () => {
      const depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
      depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
      return new THREE.WebGLRenderTarget(4, 4, { ...light, samples: this.alone ? samples : 0, depthTexture, generateMipmaps: false });
    };
    // (the depth of the last picture tells what could be seen in it)
    this.scene = picture();
    this.scene1 = this.temporal ? picture() : null;
    // (of the one before only the depth is read, and nothing of this one once the
    // screen has it: they share one picture, with what comes next, see temporal.js)
    this.blank = new THREE.Texture({ width: 4, height: 4 });
    if (this.scene1) this.scene1.textures[0] = this.temporal.around.textures[0] = this.temporal.mat.uniforms.tMean.value = this.scene.texture;
    const depthTexture = this.scene.depthTexture;
    const flat = (type, format, filter) => new THREE.WebGLRenderTarget(4, 4, { type, format, depthBuffer: false, minFilter: filter, magFilter: filter, generateMipmaps: false });
    const N = THREE.NearestFilter, L = THREE.LinearFilter;
    this.z = flat(THREE.FloatType, THREE.RedFormat, N);
    this.fx = [flat(THREE.UnsignedByteType, THREE.RGFormat, L), flat(THREE.UnsignedByteType, THREE.RGFormat, L)];
    this.down = [];
    this.up = [];
    for (let i = 0; i < 6; i++) {
      // (the largest are the lightest: nothing is rounded more than twice)
      const { type, format } = i ? light : { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat };
      this.down.push(flat(type, format, L));
      this.up.push(flat(type, format, L));
    }
    this.tiles = flat(THREE.HalfFloatType, THREE.RGFormat, N);
    this.flags = flat(THREE.UnsignedByteType, THREE.RGFormat, N);
    this.eye = [flat(THREE.HalfFloatType, THREE.RGBAFormat, N), flat(THREE.HalfFloatType, THREE.RGBAFormat, N)];
    for (const e of this.eye) e.setSize(1, 1);
    this.ldr = flat(THREE.UnsignedByteType, THREE.RGBAFormat, L);
    this.fresh = true;

    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    const v = (x) => ({ value: x }), v2 = () => v(new THREE.Vector2()), cam = v(new THREE.Vector4());
    const mat = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines: { KINDS, ...defines }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const inv = v2(), fxSize = v2(), whole = this.shade === 1; // (shades as large as the picture: no pass to spread them, SHOW does it)
    this.mats = {
      depth: mat(DEPTH, { tDepth: v(depthTexture), uCam: cam, uStep: v(new THREE.Vector2(1, 1)) }),
      shade: mat(SHADE, { tZ: v(this.z.texture), uInv: inv, uSize: fxSize, uSunV: v(new THREE.Vector3()), uFar: v(1e4), uMist: v(0), uSeed: v(0), tScene: v(this.scene.texture), uStep: v([1, 1]), uWide: v(whole ? 2 : 3) }, { DIRS: dirs, STEPS: steps, RAY: ray }),
      blur: mat(BLUR, { tFx: v(this.fx[0].texture), tZ: v(this.z.texture), uSize: fxSize }),
      down: mat(DOWN, { tMap: v(null), uPx: v2() }),
      quarter: mat(QUARTER, { tMap: v(null), uPx: v2() }),
      up: mat(UP, { tMap: v(null), tMore: v(null), uPx: v2() }),
      eye: mat(EYE, { tMap: v(this.down[4].texture), tLast: v(null), uK: v(1) }),
      show: mat(
        SHOW,
        { tScene: v(this.scene.texture), tFx: v(this.fx[whole ? 0 : 1].texture), tGlow: v(this.up[this.first].texture), tSoft: v(this.up[2].texture), tEye: v(null), tZ: v(this.z.texture), tDepth: v(depthTexture), uCam: cam, uFxSize: fxSize, uExposure: v(exposure), uGlow: v(glow), uClear: v(clear), uShades: v(1) },
        whole ? { SHADED: 1, WHOLE: 1 } : this.shade ? { SHADED: 1 } : {}
      ),
      sharp: mat(sharpText(), { tMap: v(this.ldr.texture), uSize: v2(), uSharp: v(sharp), uGrow: v(0) }),
    };
    if (this.temporal) {
      const m4 = () => v(new THREE.Matrix4()), S = this.mats.show.uniforms;
      this.mats.view = mat(viewText(), {
        tFlags: v(this.flags.texture), tMap: v(null), tDepth: v(null), uSize: v2(), uLow: v2(), uJit: v2(), uFit: v2(), uTo: m4(), uMoves: v(1), uSharp: v(sharp), uMore: v(0.25), tLow: v(this.ldr.texture), tGrain: roadPhotoUniforms().uPhPack, uGround: m4(), tGround: v(null), uKinds: v(Array.from({ length: KINDS }, () => new THREE.Vector2())), uGrain: v(new THREE.Vector3(1, 0.45, 0.4)), tRider: v(null), uRider: v(new THREE.Vector4()), uAhead: v(0), tShade: v(null), uShade: m4(), tSun: v(null), uSun: m4(), uCast: v2(), uDark: v(new THREE.Color(1, 1, 1)), uFoot: v(new THREE.Vector3()), uWheels: v(new THREE.Vector3(0, 0, 1)),
        tGlow: S.tGlow, tSoft: S.tSoft, tEye: S.tEye, uExposure: S.uExposure, uGlow: S.uGlow, uClear: S.uClear,
      });
      const { uSize, uLow, uJit, uFit, uTo, uShade, uCast } = this.mats.view.uniforms;
      this.mats.tiles = mat(TILES, { tDepth: v(null), uLow: v2() });
      this.mats.flags = mat(FLAGS, { tTiles: v(this.tiles.texture), uOut: v2(), uSize, uLow, uJit, uFit, uTo, uShade, uCast });
    }
    this.mats.depth.uniforms.uStep.value = [1, 1];
    for (const k in this.mats) this.mats[k].name = 'picture ' + k; // (for the reports)
    this.more = null; // see effects.js
    this.weather = null; // see downpour.js
    this.FILM = FILM;
  }

  // The effects of the picture, for this world: nothing is made until one is on.
  effects(world) {
    this.more = new Effects(world, GLSL);
  }

  // The last pass (view, sharp) with them, told the same things as the other one.
  version(k, more) {
    const { vertexShader, defines, uniforms, depthTest, depthWrite, blending, toneMapped } = this.mats[k];
    return new THREE.ShaderMaterial({ name: `effect ${k}`, vertexShader, defines, fragmentShader: (k === 'view' ? viewText : sharpText)(true), uniforms: { ...uniforms, ...more }, depthTest, depthWrite, blending, toneMapped });
  }

  // the pictures of the ground, see groundGrain in ground.js (null: none)
  grounds(g) {
    if (!g || !this.mats.view) return;
    const u = this.mats.view.uniforms;
    u.tGround.value = g.map;
    g.kinds.forEach((k, i) => u.uKinds.value[i + 1].copy(k));
  }

  // size of the screen, in its pixels
  // level: 0 the whole of it, 1 without the shades, 2 without smooth edges either
  lighten(level) {
    this.plain = level > 0;
    this.mats.show.uniforms.uShades.value = this.plain ? 0 : 1;
    this.light = level;
    this._samples();
  }

  _samples() {
    const n = !this.alone || this.light > 1 ? 0 : this.samples;
    if (this.scene.samples === n) return;
    for (const t of [this.scene, this.scene1]) {
      if (!t) continue;
      t.samples = n;
      this._resize(t, t.width, t.height, true); // (made again at the next picture)
      t.drawn = false;
    }
  }

  // Each picture on its own (a film: they are far from one another), or not.
  single(on) {
    this.alone = on || !this.temporal;
    this._samples();
    this.setSize(...this.out, this.scale);
  }

  setSize(w, h, scale = this.scale) {
    this.scale = scale;
    this.out = [w, h];
    if (!this.alone) return this.temporal.setSize(w + 2 * EDGE, h + 2 * EDGE); // (the rest: at the next picture)
    const W = Math.max(8, Math.round(w * scale)), H = Math.max(8, Math.round(h * scale)), S = this.mats.sharp.uniforms;
    S.uSize.value.set(W, H);
    S.uGrow.value = W !== w || H !== h ? 1 : 0;
    this._resize(this.scene, W, H);
    this._fit(W, H);
  }

  // For each ride: nothing was seen before. small: nothing will be for a while, the
  // pictures that are as large as the screen are given back (the next one makes them again).
  begin(small = false) {
    const { renderer: r, temporal: T, more } = this;
    this.fresh = true;
    if (T) Object.assign(T, { n: 0, lamp: 0, fresh: true });
    if (more) Object.assign(more, { time: -1, going: 0, there: { rays: false, flare: false, focus: false } });
    for (const t of [this.scene, this.scene1]) if (t) t.drawn = false;
    if (!small) return;
    this.setSize(16, 16, 1);
    for (const t of [this.scene, this.scene1]) if (t) this._resize(t, 16, 16);
    this._fit(16, 16);
    if (T) this._resize(T.around, 16, 16);
    this.flags.setSize(2, 2);
    for (const t of [...Object.values((more && more.targets) || {}), ...[(this.weather || {}).over, (this.weather || {}).small].filter(Boolean)]) t.setSize(4, 4);
    // (their colours only go when they are made again)
    const old = r.getRenderTarget();
    for (const t of [this.scene, this.scene1]) if (t) r.setRenderTarget(t);
    r.setRenderTarget(old);
  }

  // Another size for one of those that share their colours: these stay, and are
  // of the size of the last one that was made (the others are made again then).
  _resize(t, w, h, again = false) {
    const { scene1, blank } = this, colour = t.textures[0], same = t.width === w && t.height === h;
    if (!again && same && (!scene1 || (colour.image.width === w && colour.image.height === h))) return;
    if (scene1) {
      t.textures[0] = blank;
      if (t.textures.length < 2 && t._listeners && t._listeners.dispose && t._listeners.dispose.length) this.renderer.info.memory.textures--; // (it is counted again)
    }
    if (same) t.dispose();
    else t.setSize(w, h);
    t.textures[0] = colour;
    colour.image.width = w;
    colour.image.height = h;
  }

  // what comes after the scene, for one of this size
  _fit(W, H) {
    if (W === this.w && H === this.h) return;
    this.w = W;
    this.h = H;
    this.ldr.setSize(W, H);
    this.tiles.setSize(Math.ceil(W / 8), Math.ceil(H / 8));
    const step = this.shade && this.shade < 1 ? 2 : 1, fw = Math.ceil(W / step), fh = Math.ceil(H / step);
    if (this.shade) {
      this.z.setSize(fw, fh);
      this.fx[0].setSize(fw, fh);
      if (this.shade < 1) this.fx[1].setSize(fw, fh);
    }
    this.mats.depth.uniforms.uStep.value = this.mats.shade.uniforms.uStep.value = [step, step];
    this.mats.blur.uniforms.uSize.value.set(fw, fh);
    let a = W, b = H;
    for (let i = 0; i < this.down.length; i++) {
      a = Math.max(2, a >> 1);
      b = Math.max(2, b >> 1);
      this.down[i].setSize(a, b);
      this.up[i].setSize(a, b);
    }
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  // The programs of all these passes, asked for at once.
  // (a job, see slices.js)
  *compile() {
    const r = this.renderer, M = this.mats, old = r.getRenderTarget(), screen = this.alone ? M.sharp : M.view;
    const list = [M.down, M.up, M.eye, M.show, ...(this.first ? [M.quarter] : []), ...(this.shade ? [M.depth, M.shade, ...(this.shade < 1 ? [M.blur] : [])] : []), ...(this.alone ? [] : [this.temporal.first, this.temporal.mat, M.tiles, M.flags])];
    for (const m of [...list, screen]) {
      r.setRenderTarget(old);
      yield;
      this.quad.material = m;
      if (this.temporal && m === this.temporal.first) this._resize(this.temporal.around, this.scene.width, this.scene.height);
      r.setRenderTarget(m === screen ? null : this.temporal && m === this.temporal.first ? this.temporal.around : this.ldr);
      r.compile(this.quad, this.cam);
    }
    r.setRenderTarget(old);
    if (this.more) yield* this.more.compile();
    if (this.weather) yield* this.weather.compile();
  }

  // One picture, whole. dt: seconds since the last one (null: a jump, the eye
  // is used to it at once); over(): what is laid on it, see ghosts.js
  render(scene, camera, sunDir, dt = null, over = null) {
    const r = this.renderer, auto = r.autoClear;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    r.autoClear = false;
    this._passes(camera, sunDir, dt, 0);
    const { more } = this, done = more ? more.whole(camera) : this.ldr;
    if (over) over(done);
    if (this.weather) this.weather.fall(camera, done, this.scene, [1, 1]);
    this.mats.sharp.uniforms.uSharp.value = this.sharp;
    this.mats.sharp.uniforms.tMap.value = done.texture;
    this._pass(more ? more.sharp(this.mats.sharp) : this.mats.sharp, null);
    r.autoClear = auto;
  }

  // Or the landscape in several goes: open(), then part() for each, close();
  // view() shows it, from where the eye is now, whenever it is asked.
  open() {
    // (one that was given up half-way: this one takes its place, or the last
    // picture would be lost, and with it what was hidden then)
    if (this.scene.drawn !== false) [this.scene, this.scene1] = [this.scene1, this.scene];
    const T = this.temporal, t = this.scene, [w, h] = this.out;
    T.next();
    this._resize(t, Math.max(8, Math.round((w + 2 * EDGE) * this.scale)), Math.max(8, Math.round((h + 2 * EDGE) * this.scale)));
    t.drawn = false;
  }

  // first: over nothing
  part(scene, camera, first) {
    const r = this.renderer, T = this.temporal, t = this.scene, auto = r.autoClear, back = scene.background;
    const k = Math.max(0.4, Math.min(1, this.scale)) * this.finer;
    T.begin(camera, t.width, t.height);
    FINE.value.set(k, Math.log2(k), T.seed, t.texture.format === THREE.RGBAFormat ? 2 : 1); // (2: see roadsurface.js)
    r.autoClear = first;
    if (!first) scene.background = null;
    r.setRenderTarget(t);
    r.render(scene, camera);
    r.autoClear = auto;
    scene.background = back;
    FINE.value.set(1, 0, 0, 0);
    T.end(camera);
  }

  // fit: the part of this landscape that the screen shows
  close(camera, sunDir, dt, fit) {
    const r = this.renderer, auto = r.autoClear, { scene, scene1 } = this;
    r.autoClear = false;
    this._fit(scene.width, scene.height);
    this._passes(camera, sunDir, dt, this.temporal.seed);
    this._resize(this.temporal.around, scene.width, scene.height);
    this.temporal.resolve((m, t) => this._pass(m, t), this.ldr.texture, scene, scene1.drawn ? scene1 : scene, camera, dt === null);
    if (this.more) this.more.land(camera, this.temporal.both[1], scene, false);
    this.mats.tiles.uniforms.tDepth.value = scene.depthTexture;
    this.mats.tiles.uniforms.uLow.value.set(scene.width, scene.height);
    this._pass(this.mats.tiles, this.tiles);
    scene.drawn = true;
    this.seen = scene;
    this.mats.view.uniforms.uFit.value.set(...fit);
    r.autoClear = auto;
  }

  // How far the landscape has to be carried to where the eye is now, at most
  // (pixels of the screen): what is 4 m away at the edges, and what is far away.
  _moves(camera, to, fit) {
    const P = camera.projectionMatrix.elements, q = this._q || (this._q = new THREE.Vector4()), [w, h] = this.out;
    let most = 0;
    for (const d of [(P[14] - P[10] * 4) / 4, 0]) for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1]]) {
      q.set(x * fit.x, y * fit.y, d, 1).applyMatrix4(to);
      most = Math.max(most, (Math.abs(q.x / q.w - x) * w) / 2, (Math.abs(q.y / q.w - y) * h) / 2);
    }
    return most;
  }

  // rider: { map, place, ahead, shade, matrix, sun, dark } (see twospeed.js), or null
  view(camera, rider) {
    const r = this.renderer, u = this.mats.view.uniforms, T = this.temporal, t = this.seen, H = T.both[1], auto = r.autoClear, from = this._from || (this._from = new THREE.Matrix4());
    from.copy(T.view).invert();
    u.tMap.value = H.texture;
    u.tDepth.value = t.depthTexture;
    u.uSize.value.set(H.width, H.height);
    u.uLow.value.set(t.width, t.height);
    u.uJit.value.set(...T.jitter);
    u.uTo.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(from);
    // (metres from the middle of the tile under the eye, as the ground has them)
    const e = camera.matrixWorld.elements, ox = Math.floor(e[12] / 250) * 250 + 125, oz = Math.floor(e[14] / 250) * 250 + 125;
    u.uGround.value.makeTranslation(-ox, 0, -oz).multiply(from);
    u.uMoves.value = this._moves(camera, u.uTo.value, u.uFit.value) > 0.3 ? 1 : 0;
    u.uSharp.value = this.sharper;
    u.uRider.value.set(0, 0, 0, 0);
    u.uCast.value.set(0, 0);
    if (rider) {
      u.tRider.value = rider.map;
      u.uRider.value.copy(rider.place);
      u.uAhead.value = rider.ahead;
      u.tShade.value = rider.shade;
      u.uShade.value.multiplyMatrices(rider.matrix, from);
      u.uDark.value.copy(rider.dark);
      u.uFoot.value.copy(rider.foot);
      u.uWheels.value.copy(rider.wheels);
      if (rider.sun) {
        u.tSun.value = rider.sun.map.depthTexture;
        u.uSun.value.multiplyMatrices(rider.sun.matrix, from);
      }
      u.uCast.value.set(1, rider.sun ? 1 : 0);
    }
    r.autoClear = false;
    const [w, h] = this.out;
    this.flags.setSize(Math.ceil(w / 8), Math.ceil(h / 8));
    this.mats.flags.uniforms.uOut.value.set(w, h);
    this._pass(this.mats.flags, this.flags);
    this._pass(this.more ? this.more.view(this.mats.view, camera) : this.mats.view, this.screen || null); // (screen: that of a film, see film.js)
    r.autoClear = auto;
  }

  // from the scene to what the screen shows of it (this.ldr)
  _passes(camera, sunDir, dt, seed) {
    const M = this.mats, P = camera.projectionMatrix.elements;
    // (with what the rain or the snow has left on it)
    const scene = this.weather ? this.weather.cover(this.scene, camera, this.alone ? null : this.temporal.at) : this.scene;
    M.show.uniforms.tScene.value = scene.texture;
    M.show.uniforms.tDepth.value = M.depth.uniforms.tDepth.value = this.scene.depthTexture;
    M.show.uniforms.uCam.value.set(P[10], P[14], this.reversed ? 1 : 0, camera.far);
    if (this.shade && !this.plain) {
      M.shade.uniforms.uInv.value.set(1 / P[0], 1 / P[5]);
      M.shade.uniforms.uFar.value = camera.far;
      M.shade.uniforms.tScene.value = scene.texture;
      M.shade.uniforms.uSeed.value = seed;
      M.shade.uniforms.uSunV.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
      this._pass(M.depth, this.z);
      this._pass(M.shade, this.fx[0]);
      if (this.shade < 1) this._pass(M.blur, this.fx[1]);
    }
    let from = scene;
    for (let i = this.first; i < this.down.length; i++) {
      const m = i && from === scene ? M.quarter : M.down;
      m.uniforms.tMap.value = from.texture;
      m.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
      this._pass(m, this.down[i]);
      from = this.down[i];
    }
    for (let i = this.down.length - 2; i >= this.first; i--) {
      const less = i === this.down.length - 2 ? this.down[i + 1] : this.up[i + 1];
      M.up.uniforms.tMap.value = less.texture;
      M.up.uniforms.tMore.value = this.down[i].texture;
      M.up.uniforms.uPx.value.set(1 / less.width, 1 / less.height);
      this._pass(M.up, this.up[i]);
    }
    M.eye.uniforms.tLast.value = this.eye[0].texture;
    M.eye.uniforms.uK.value = this.fresh || dt === null ? 1 : 1 - Math.exp(-dt / 1.6);
    this.fresh = false;
    this._pass(M.eye, this.eye[1]);
    this.eye.reverse();
    M.show.uniforms.tEye.value = this.eye[0].texture;
    this._pass(M.show, this.ldr);
  }

  dispose() {
    for (const t of [this.scene, this.tiles, this.flags, this.z, this.ldr, ...this.fx, ...this.down, ...this.up, ...this.eye]) t.dispose();
    this.scene.depthTexture.dispose();
    if (this.scene1) {
      this.scene1.depthTexture.dispose();
      this.scene1.dispose();
    }
    if (this.temporal) this.temporal.dispose();
    if (this.more) this.more.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.quad.geometry.dispose();
  }
}
