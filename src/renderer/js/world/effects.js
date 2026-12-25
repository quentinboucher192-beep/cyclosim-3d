// The effects of the picture that the rider may turn on (Réglages, « Effets
// d'image »): rays of the sun, halo, lens, depth of field, speed, corners, film,
// styles of colour. Nothing of all this is there without them: the last pass is
// then the one of pipeline.js as it always was, no program, no picture, no pass
// more, and the screen the same to the last bit.
//   world.setEffects({ rays: 40, style: 'cinema', … });   at any time (see DEFAULTS)
// With some of them on, the last pass is another version of itself: what costs
// nearly nothing is done in it, each behind a branch. Four have passes of their
// own, small ones, made when the landscape is (at every second picture of the
// screen, see twospeed.js). The programs are written by the graphics card while the
// ride goes on; an effect shows when its own ones are ready: no freeze.
// The landscape is still alone in the last pass: what blurs it never touches the
// rider, who is laid over it afterwards. Where a picture is drawn whole (a film, the
// screen without the two speeds) the depth tells them apart.
import * as THREE from 'three';

// ------------------------------------------------------------ what there is ---
// (0: off, to 100)
export const DEFAULTS = { rays: 0, halo: 0, flare: 0, focus: 0, speed: 0, vignette: 0, grain: 0, style: 'natural', tone: 100 };

// half: what an effect that is ticked begins with; cost: counted on a screen of
// 1920 x 1080 (see the readings of each pass below)
export const EFFECTS = [
  { id: 'rays', label: 'Rayons du soleil', half: 50, cost: 'léger', about: 'à travers les arbres, les nuages et les crêtes, quand le soleil est devant vous' },
  { id: 'halo', label: 'Halo lumineux', half: 50, cost: 'gratuit', about: 'les fortes lumières débordent un peu sur ce qui les touche' },
  { id: 'flare', label: 'Reflets d’objectif', half: 40, cost: 'gratuit', about: 'discrets, seulement quand le soleil lui-même est visible' },
  { id: 'focus', label: 'Profondeur de champ', half: 45, cost: 'léger', about: 'le lointain s’adoucit, le cycliste et la route restent nets' },
  { id: 'speed', label: 'Flou de vitesse', half: 50, cost: 'léger', about: 'sur les bords de l’image, il grandit avec la vitesse' },
  { id: 'vignette', label: 'Vignettage', half: 40, cost: 'gratuit', about: 'les coins un peu plus sombres' },
  { id: 'grain', label: 'Grain de pellicule', half: 40, cost: 'gratuit', about: 'une texture fine, comme une photo argentique' },
];

// gain: of each colour; sat: how vivid; pale: the same, for what is dull already;
// curve: contrast; black: the deepest dark; deep, light: a tint of the shade and of the
// lights
export const STYLES = [
  { id: 'natural', label: 'Naturel' },
  { id: 'vivid', label: 'Éclatant', gain: [1.015, 1.01, 1], sat: 1.1, pale: 0.3, curve: 0.16, black: 0, deep: [0, 0, 0], light: [0, 0, 0] },
  { id: 'cinema', label: 'Cinéma', gain: [1, 1, 1], sat: 0.9, pale: 0.04, curve: 0.34, black: 0.012, deep: [-0.022, 0.004, 0.03], light: [0.032, 0.008, -0.034] },
  { id: 'warm', label: 'Chaud', gain: [1.055, 1.004, 0.9], sat: 1.04, pale: 0.06, curve: 0.08, black: 0, deep: [0.006, 0, -0.006], light: [0.012, 0.004, -0.012] },
  { id: 'cold', label: 'Froid', gain: [0.93, 0.995, 1.06], sat: 0.93, pale: 0.02, curve: 0.12, black: 0, deep: [-0.008, 0, 0.014], light: [-0.006, 0.002, 0.008] },
  { id: 'retro', label: 'Rétro', gain: [1.04, 1, 0.9], sat: 0.74, pale: 0, curve: 0.06, black: 0.055, deep: [0.004, 0.006, 0.026], light: [0.02, 0.004, -0.045] },
  { id: 'mono', label: 'Noir et blanc', gain: [1.12, 1, 0.82], sat: 0, pale: 0, curve: 0.3, black: 0.008, deep: [0, 0, 0], light: [0, 0, 0] },
];

export const PRESETS = [
  { id: 'none', label: 'Aucun', cost: 'gratuit', about: 'l’image d’origine', fx: {} },
  { id: 'light', label: 'Léger', cost: 'léger', about: 'un peu de lumière en plus, rien de flou', fx: { rays: 40, halo: 35, vignette: 20 } },
  { id: 'cinema', label: 'Cinéma', cost: 'léger', about: 'comme filmé depuis une moto suiveuse', fx: { rays: 55, halo: 45, flare: 30, focus: 25, speed: 40, vignette: 40, grain: 25, style: 'cinema', tone: 70 } },
  { id: 'max', label: 'Maximum', cost: 'lourd', about: 'tous les effets, bien visibles', fx: { rays: 85, halo: 75, flare: 60, focus: 50, speed: 70, vignette: 55, grain: 40, style: 'vivid', tone: 80 } },
];

// Whatever was saved, as it is used: every effect, from 0 to 100.
export function effectsOf(saved) {
  const o = { ...DEFAULTS, ...(saved || {}) }, out = {}, part = (x) => Math.max(0, Math.min(100, Math.round(Number(x)) || 0));
  for (const e of EFFECTS) out[e.id] = part(o[e.id]);
  out.style = STYLES.some((s) => s.id === o.style) ? o.style : 'natural';
  out.tone = part(o.tone);
  return out;
}
export const presetFx = (id) => effectsOf((PRESETS.find((p) => p.id === id) || PRESETS[0]).fx);
// (null: made by the rider)
export function presetOf(saved) {
  const a = effectsOf(saved);
  const same = PRESETS.find((p) => {
    const b = effectsOf(p.fx);
    return EFFECTS.every((e) => a[e.id] === b[e.id]) && a.style === b.style && (a.style === 'natural' || a.tone === b.tone);
  });
  return same ? same.id : null;
}

// ------------------------------------------------------------- the last pass ---
export const GRAIN = `
float fxHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float fxSoft(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return mix(mix(fxHash(i), fxHash(i + vec2(1.0, 0.0)), f.x), mix(fxHash(i + vec2(0.0, 1.0)), fxHash(i + 1.0), f.x), f.y) - 0.5;
}
// (more of it in the middle tones, hardly any in the lights nor in black)
vec3 fxGrain(vec3 c, vec2 p, float much, float seed) {
  if (much <= 0.0) return c;
  p += vec2(seed * 61.7, seed * 37.3);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), n = 0.75 * fxSoft(p * 0.62) + 0.45 * (fxHash(p + 17.0) - 0.5);
  return clamp(c + n * much * (0.25 + 3.0 * l * (1.0 - l)), 0.0, 1.0);
}`;

// (what holds it has film(), unfilm(), lum(), the glow and the exposure: see
// pipeline.js)
export const HEAD = `
uniform vec4 uFxMuch;       // rays, halo, focus, speed
uniform vec4 uFxLens;       // corners, lens, width over height, how much of the style
uniform vec3 uFxBeam;       // the light of the rays, as the screen shows it
uniform vec3 uFxSun;        // the colour of the sun
uniform vec2 uFxAt;         // where it is on the screen
uniform vec4 uFxFly;        // how far the eye goes while the shutter is open (on the screen, before its perspective)
uniform vec2 uFxCam;        // (projection: 10, 14)
uniform vec4 uFxTone;       // how vivid, the dull ones, contrast, black
uniform vec3 uFxGain, uFxDeep, uFxLight;
uniform sampler2D tFxBeams; // the rays
uniform sampler2D tFxFocus; // the landscape blurred (alpha: how much of it shows)
uniform sampler2D tFxSeen;  // how much of the sun is seen
uniform vec2 uFxGrain;      // how much, which one
${GRAIN}
float fxMetres(float d) { return min(uFxCam.y / max(d + uFxCam.x, 1e-9), 3e4); }
// A few rings and discs of light on the line from the sun through the middle.
vec3 fxFlare(vec2 uv) {
  vec2 k = vec2(uFxLens.z, 1.0), p = (uv - 0.5) * k, a = (uFxAt - 0.5) * k;
  vec3 c = vec3(0.0);
  const vec4 SPOT[5] = vec4[5](vec4(-0.32, 0.036, 0.5, 0.0), vec4(-0.58, 0.075, 0.3, 0.35), vec4(-0.9, 0.022, 0.6, 0.7), vec4(-1.25, 0.15, 0.2, 1.0), vec4(0.42, 0.028, 0.4, 0.55));
  for (int i = 0; i < 5; i++) {
    // (each colour is bent a little more than the one before)
    vec3 l = vec3(length(p - a * SPOT[i].x * 0.985), length(p - a * SPOT[i].x), length(p - a * SPOT[i].x * 1.015)) / SPOT[i].y;
    c += (1.0 - smoothstep(0.82, 1.0, l)) * (0.35 + 0.65 * l * l * l) * SPOT[i].z * mix(vec3(1.0, 0.72, 0.42), vec3(0.45, 0.8, 0.95), SPOT[i].w);
  }
  float r = length(p - a);
  return c * 0.07 + (0.16 / (1.0 + 90.0 * r * r) + 0.03 / (1.0 + 9.0 * r * r)) * vec3(1.0, 0.93, 0.82);
}
vec3 fxStyle(vec3 c) {
  c = clamp(c * uFxGain, 0.0, 1.0);
  float l = lum(c), hi = max(c.r, max(c.g, c.b)), v = hi - min(c.r, min(c.g, c.b));
  c = max(mix(vec3(l), c, uFxTone.x + uFxTone.y * (1.0 - v) * smoothstep(0.02, 0.2, v)), 0.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uFxTone.z);
  l = clamp(lum(c), 0.0, 1.0);
  c += uFxDeep * (1.0 - l) * (1.0 - l) + uFxLight * l * smoothstep(1.15, 0.75, l);
  return clamp(uFxTone.w + c * (1.0 - 1.4 * uFxTone.w), 0.0, 1.0);
}
// c: as the screen shows it; uv: on the screen; s: in the landscape; far: metres
vec3 fxLens(vec3 c, vec2 uv, vec2 s, float far) {
  if (uFxMuch.x + uFxMuch.y + uFxLens.y > 0.0) {
    vec3 y = sRGBTransferEOTF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb, x = unfilm(min(y, 0.995)), more = vec3(0.0);
    if (uFxMuch.y > 0.0) {
      // (what is around is brighter than this very point, and bright for the screen)
      vec3 g = textureLod(tGlow, s, 0.0).rgb * uExposure * clamp(sqrt(0.24 / exp(textureLod(tEye, vec2(0.5), 0.0).r)), 0.75, 3.0);
      more += max(g - x, 0.0) * smoothstep(0.55, 2.2, lum(g)) * uFxMuch.y;
    }
    // (the air between the eye and what is there: little of it in front of what is close)
    if (uFxMuch.x > 0.0) {
      float b = 3.2 * textureLod(tFxBeams, s, 0.0).r; // (rays, not a veil)
      more += uFxBeam * b * b / (b + 0.3) * (far > 2.9e4 ? 0.45 : 1.0 - 0.85 * exp(-far / 90.0));
    }
    if (uFxLens.y > 0.0) more += fxFlare(uv) * uFxSun * uFxLens.y * textureLod(tFxSeen, vec2(0.5), 0.0).r;
    if (max(more.r, max(more.g, more.b)) > 5e-4) c = sRGBTransferOETF(vec4(clamp(y + film(x + more) - film(x), 0.0, 1.0), 1.0)).rgb;
  }
  vec2 p = (uv - 0.5) * vec2(uFxLens.z, 1.0);
  c /= 1.0 + uFxLens.x * dot(p, p) * 4.0 / (1.0 + uFxLens.z * uFxLens.z);
  if (uFxLens.w > 0.0) c = mix(c, fxStyle(c), uFxLens.w);
  return c;
}`;

// c, s, d (its depth): of the landscape. at: this point, before its perspective;
// fit: the screen in the landscape. free: how much of a reading is no rider
export const LAND = (at, fit, map, free = null) => `
  float fxFar = fxMetres(d);
  // ---- the eye moves while the shutter is open: what is close, at the edges
  if (uFxMuch.w > 0.0) {
    vec2 r = vUv * 2.0 - 1.0;
    float edge = smoothstep(0.5, 1.4, length(r * vec2(1.0, 0.9))) * uFxMuch.w;
    if (edge > 0.0) {
      vec4 q = ${at}, p = q * fxFar + uFxFly;
      vec2 v = (p.xy / max(p.w, 0.1) - q.xy / q.w) * 0.5 * edge, k = vec2(uFxLens.z, 1.0);
      v *= ${fit} * min(1.0, 0.016 / max(length(v * k), 1e-6));
      float l = length(v * vec2(textureSize(${map}, 0)));
      if (l > 0.7) {
        vec4 sum = vec4(0.0);
        float g = ign(gl_FragCoord.xy);
        for (int i = 0; i < 8; i++) {
          vec2 o = s + v * ((float(i) + g) / 8.0 - 0.5);
          sum += vec4(textureLod(${map}, o, 0.0).rgb, 1.0)${free ? ` * ${free('o')}` : ''};
        }
        c = mix(c, sum.rgb / max(sum.a, 1e-3), smoothstep(0.7, 7.0, l) * step(0.5, sum.a)${free ? ` * ${free('s')}` : ''});
      }
    }
  }
  // ---- out of focus
  if (uFxMuch.z > 0.0) {
    vec4 b = textureLod(tFxFocus, s, 0.0);
    c = mix(c, b.rgb, b.a * min(1.0, 0.45 + 0.75 * uFxMuch.z));
  }`;

// A picture drawn whole, with the rider in it: he is told by his place and depth.
const WHOLE = (G) => `
varying vec2 vUv;
uniform sampler2D tMap;
uniform highp sampler2D tDepth;
uniform sampler2D tGlow;
uniform sampler2D tEye;
uniform float uExposure;
uniform vec4 uMe;     // around the rider: corners
uniform vec2 uMeFar;  // from where to where (m)
${G.IGN}
${G.LUM}
${G.FILM}
${G.UNFILM}
${HEAD}
float deep(vec2 s) { return texelFetch(tDepth, clamp(ivec2(s * vec2(textureSize(tDepth, 0))), ivec2(0), textureSize(tDepth, 0) - 1), 0).r; }
float others(vec2 s) {
  if (any(lessThan(s, uMe.xy)) || any(greaterThan(s, uMe.zw))) return 1.0;
  float z = fxMetres(deep(s));
  return z > uMeFar.x && z < uMeFar.y ? 0.0 : 1.0;
}
void main() {
  vec2 s = vUv;
  vec3 c = textureLod(tMap, s, 0.0).rgb;
  float d = deep(s);
  ${LAND('vec4(s * 2.0 - 1.0, d, 1.0)', '1.0', 'tMap', (o) => `others(${o})`)}
  c = fxLens(c, vUv, s, fxFar);
  gl_FragColor = vec4(c + (ign(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

// ---------------------------------------------------- the passes of their own ---
// The rays: the open sky around the sun (a quarter of the size, 8 readings)…
const SKY = (G) => `
varying vec2 vUv;
uniform sampler2D tMap;  // the landscape, in its real light
uniform highp sampler2D tDepth;
uniform vec4 uAt;        // the sun: where, width over height, how much light the screen shows
uniform float uEmpty;    // the depth where there is nothing
uniform vec2 uPx;
${G.LUM}
void main() {
  float open = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(i & 1, i >> 1) - 0.5) * uPx;
    float l = lum(min(textureLod(tMap, uv, 0.0).rgb, vec3(24.0))) * uAt.w;
    if (abs(textureLod(tDepth, uv, 0.0).r - uEmpty) < 1e-6) open += l * l / (0.4 + l * l);
  }
  float r = length((vUv - uAt.xy) * vec2(uAt.z, 1.0));
  gl_FragColor = vec4(open * 0.25 * exp(-r * r * 22.0), 0.0, 0.0, 1.0);
}`;
// … drawn away from the sun, twice (as many points as 10 x 12, 22 readings)
const DRAWN = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec4 uAt;
uniform vec2 uGo; // from one reading to the next (share of the whole length), what is left at the end
void main() {
  vec2 v = uAt.xy - vUv;
  v *= min(1.0, 0.85 / max(length(v * vec2(uAt.z, 1.0)), 1e-4)) * uGo.x;
  float s = 0.0, w = 0.0;
  for (int i = 0; i < 11; i++) {
    float k = 1.0 - (1.0 - uGo.y) * float(i) / 10.0;
    s += textureLod(tMap, vUv + v * float(i), 0.0).r * k;
    w += k;
  }
  gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
}`;
// How much of the sun itself is seen: one pixel, followed over a few pictures.
const SEEN = (G) => `
uniform sampler2D tMap;
uniform highp sampler2D tDepth;
uniform vec4 uAt;
uniform float uEmpty;
uniform vec2 uWide; // half its size, on the picture
uniform float uK;
${G.LUM}
void main() {
  float s = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 uv = uAt.xy + vec2(i, j) * uWide;
    if (abs(textureLod(tDepth, uv, 0.0).r - uEmpty) < 1e-6) s += smoothstep(1.5, 6.0, lum(min(textureLod(tMap, uv, 0.0).rgb, vec3(24.0))) * uAt.w);
  }
  gl_FragColor = vec4(vec3(s / 9.0), uK);
}`;
// Out of focus: the landscape at half its size, with how far from the focus each
// point is (alpha: 0.5 sharp, 1 far, 0 close to the eye). 12 readings of a quarter of
// the pixels. What is sharp keeps its edges: the least of what is around for the
// far ones, the most for the close ones, whose blur goes over what is behind.
const HALF = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform highp sampler2D tDepth;
uniform vec2 uLow;   // size of tDepth
uniform vec2 uJit;
uniform vec2 uFxCam;
uniform vec4 uRange; // (m) all out of focus, all sharp; all sharp, all out of focus
uniform vec2 uPx;    // of tMap
float at(vec2 uv) {
  float z = min(uFxCam.y / max(texelFetch(tDepth, clamp(ivec2(floor(uv * uLow + uJit)), ivec2(0), ivec2(uLow) - 1), 0).r + uFxCam.x, 1e-9), 3e4);
  return z < uRange.y ? -smoothstep(uRange.y, uRange.x, z) : clamp(log(z / uRange.z) / log(uRange.w / uRange.z), 0.0, 1.0);
}
void main() {
  vec4 sum = vec4(0.0);
  float least = 1.0, most = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    float k = at(vUv + o * uPx), l = at(vUv + vec2(o.x + o.y, o.y - o.x) * 2.0 * uPx);
    vec3 c = textureLod(tMap, vUv + o * uPx, 0.0).rgb;
    sum += vec4(c * c, 1.0) * (abs(k) + 0.002);
    least = min(least, min(k, l));
    most = max(most, max(-k, -l));
  }
  gl_FragColor = vec4(sqrt(sum.rgb / sum.a), 0.5 + 0.5 * (most > 0.0 ? -most : max(least, 0.0)));
}`;
// … then spread over a disc (17 readings of a quarter of the pixels)
const DISC = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform vec2 uPx;
uniform float uWide; // (pixels of it)
void main() {
  vec4 m = textureLod(tMap, vUv, 0.0);
  float k = m.a * 2.0 - 1.0, wide = uWide * abs(k);
  if (abs(k) < 0.012) { gl_FragColor = vec4(m.rgb, 0.0); return; }
  vec4 sum = vec4(m.rgb * m.rgb, 1.0) * (abs(k) + 0.01);
  vec2 p = vec2(1.0, 0.0);
  const mat2 TURN = mat2(-0.73737, 0.67549, -0.67549, -0.73737);
  for (int i = 0; i < 16; i++) {
    p = TURN * p;
    vec4 t = textureLod(tMap, vUv + p * sqrt((float(i) + 0.5) / 16.0) * wide * uPx, 0.0);
    // (what is sharp does not run into what is not)
    sum += vec4(t.rgb * t.rgb, 1.0) * (k < 0.0 ? 1.0 : max(t.a * 2.0 - 1.0, 0.0) + 0.002);
  }
  gl_FragColor = vec4(sqrt(sum.rgb / sum.a), smoothstep(0.0, 0.3, abs(k)));
}`;

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const ME = [new THREE.Vector3(-0.55, -0.1, -1.05), new THREE.Vector3(0.55, 2.05, 1.25)]; // around the rider and the bike
const OPEN = 1 / 40; // (s) the shutter, at the most
const FULL = 4.7 * 1.3; // (the light of the sun at noon, as the screen shows it: see SUN_E in light.js)

export class Effects {
  // G: the pieces of pipeline.js that these programs need (GLSL)
  constructor(world, G) {
    Object.assign(this, { world, G, pipe: world.pipe, r: world.renderer });
    this.want = effectsOf(null);
    this.on = false;
    this.mats = {};
    this.targets = {};
    this.there = { rays: false, flare: false, focus: false }; // (what the last landscape was drawn with)
    this.time = -1;
    this.going = 0;
    this.deep = !!this.r.capabilities.reversedDepthBuffer; // (else its metres are not known: no blur)
    const v = (x) => ({ value: x }), v2 = () => v(new THREE.Vector2()), v3 = () => v(new THREE.Vector3()), v4 = () => v(new THREE.Vector4());
    this.u = { uFxMuch: v4(), uFxLens: v4(), uFxBeam: v3(), uFxSun: v3(), uFxAt: v2(), uFxFly: v4(), uFxCam: v2(), uFxTone: v4(), uFxGain: v3(), uFxDeep: v3(), uFxLight: v3(), tFxBeams: v(null), tFxFocus: v(null), tFxSeen: v(null), uFxGrain: v2() };
    this.at = v4(); // the sun on the landscape: where, width over height, exposure
    this.empty = v(this.deep ? 0 : 1);
    this._v = new THREE.Vector4();
    this._p = new THREE.Vector3();
    this._m = new THREE.Matrix4();
  }

  // Seen at the next picture, or when its programs are ready.
  set(fx) {
    const w = (this.want = effectsOf(fx)), s = STYLES.find((x) => x.id === w.style), u = this.u;
    this.on = EFFECTS.some((e) => w[e.id] > 0) || (!!s.gain && w.tone > 0);
    if (!s.gain) return;
    u.uFxTone.value.set(s.sat, s.pale, s.curve, s.black);
    u.uFxGain.value.set(...s.gain);
    u.uFxDeep.value.set(...s.deep);
    u.uFxLight.value.set(...s.light);
  }

  // ---- programs
  _mat(name, fragmentShader, uniforms) {
    return new THREE.ShaderMaterial({ name: 'effect ' + name, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  }

  _make(k) {
    const { pipe, G, u } = this, v = (x) => ({ value: x }), S = pipe.mats.show.uniforms;
    if (k === 'view') return pipe.version('view', u);
    if (k === 'sharp') return pipe.version('sharp', u);
    if (k === 'whole') return this._mat(k, WHOLE(G), { ...u, tMap: v(null), tDepth: v(null), tGlow: S.tGlow, tEye: S.tEye, uExposure: S.uExposure, uMe: v(new THREE.Vector4()), uMeFar: v(new THREE.Vector2()) });
    if (k === 'sky') return this._mat(k, SKY(G), { tMap: v(null), tDepth: v(null), uAt: this.at, uEmpty: this.empty, uPx: v(new THREE.Vector2()) });
    if (k === 'drawn') return this._mat(k, DRAWN, { tMap: v(null), uAt: this.at, uGo: v(new THREE.Vector2()) });
    if (k === 'half') return this._mat(k, HALF, { tMap: v(null), tDepth: v(null), uLow: v(new THREE.Vector2()), uJit: v(new THREE.Vector2()), uFxCam: u.uFxCam, uRange: v(new THREE.Vector4()), uPx: v(new THREE.Vector2()) });
    if (k === 'disc') return this._mat(k, DISC, { tMap: v(null), uPx: v(new THREE.Vector2()), uWide: v(1) });
    const m = this._mat(k, SEEN(G), { tMap: v(null), tDepth: v(null), uAt: this.at, uEmpty: this.empty, uWide: v(new THREE.Vector2()), uK: v(1) });
    return Object.assign(m, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  }

  // those that what is wanted needs
  _needs(whole = this.pipe.alone) {
    const w = this.want;
    return [...(whole ? ['whole', ...(w.grain ? ['sharp'] : [])] : ['view']), ...(w.rays ? ['sky', 'drawn'] : []), ...(w.flare ? ['seen'] : []), ...(w.focus && this.deep ? ['half', 'disc'] : [])];
  }

  _ask(mat, quad = this.pipe.quad, to = undefined) {
    const { r, pipe } = this, old = r.getRenderTarget(), was = quad.material;
    quad.material = mat;
    r.setRenderTarget(to === undefined ? (mat === this.mats.view || mat === this.mats.sharp ? pipe.screen || null : pipe.ldr) : to);
    r.compile(quad, pipe.cam);
    r.setRenderTarget(old);
    quad.material = was;
  }

  // Can it be drawn with now? If not it is asked for, one at each picture. (A film, a
  // picture to keep: they wait for it.)
  _ready(k) {
    const m = this.mats[k] || (this.mats[k] = this._make(k));
    return this._written(m, () => this._ask(m));
  }

  _written(m, ask) {
    if (this.world.exportSize || this.now) return true;
    const p = this.r.properties.get(m).currentProgram;
    if (p) return p.isReady();
    if (!this.asked) ask();
    this.asked = true;
    return false;
  }

  // Before the start, with those of the landscape. (a job, see slices.js)
  *compile() {
    if (!this.on) return;
    for (const k of this._needs()) {
      yield;
      this._ask(this.mats[k] || (this.mats[k] = this._make(k)));
    }
  }

  _target(k, w, h, type, format = THREE.RGBAFormat) {
    let t = this.targets[k];
    if (t && t.texture.type !== type) t = (t.dispose(), null); // (a film keeps more shades)
    t = t || (this.targets[k] = new THREE.WebGLRenderTarget(w, h, { type, format, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }));
    t.setSize(w, h);
    return t;
  }

  // ---- the sun, and the eye, now
  // Where the sun is for this camera (0 to 1), and how close to its picture: 1 on
  // it, 0 behind or far beside.
  _sun(camera, to) {
    const { sunDir } = this.world, v = this._v.set(sunDir.x, sunDir.y, sunDir.z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    if (!(v.w > 0.02) || sunDir.y < -0.03) return 0;
    const x = v.x / v.w, y = v.y / v.w, off = Math.max(Math.abs(x), Math.abs(y)) - 1;
    to.x = x * 0.5 + 0.5;
    to.y = y * 0.5 + 0.5;
    this.beside = off;
    return 1 - THREE.MathUtils.smoothstep(off, 0.2, 0.95);
  }

  // The passes of their own, on the landscape that has just been drawn. map: it, as
  // the screen shows it; scene: in its real light, with its depth; whole: with the
  // rider in it
  land(camera, map, scene, whole) {
    this.asked = false; // (one program at each landscape)
    const { there, want: w, pipe, u } = this, P = camera.projectionMatrix.elements, { width: W, height: H } = map;
    there.rays = there.flare = there.focus = false;
    if (!this.on) return;
    u.uFxCam.value.set(this.deep ? P[10] : 0, this.deep ? P[14] : 1e9);
    const close = w.rays || w.flare ? this._sun(camera, this.at.value) : 0, light = pipe.mats.show.uniforms, T = pipe._pass.bind(pipe);
    this.close = close;
    if (close > 0) {
      this.at.value.z = W / H;
      this.at.value.w = light.uExposure.value; // (the eye that is used to the dark is in the last pass)
      if (w.rays && this._ready('sky') & this._ready('drawn')) {
        const { sky, drawn } = this.mats, a = this._target('rays0', Math.ceil(W / 4), Math.ceil(H / 4), THREE.HalfFloatType, THREE.RedFormat), b = this._target('rays1', a.width, a.height, THREE.HalfFloatType, THREE.RedFormat);
        sky.uniforms.tMap.value = scene.texture;
        sky.uniforms.tDepth.value = scene.depthTexture;
        sky.uniforms.uPx.value.set(0.5 / a.width, 0.5 / a.height);
        T(sky, a);
        drawn.uniforms.tMap.value = a.texture;
        drawn.uniforms.uGo.value.set(1 / 110, 0.95);
        T(drawn, b);
        drawn.uniforms.tMap.value = b.texture;
        drawn.uniforms.uGo.value.set(1 / 10, 0.55);
        T(drawn, a);
        u.tFxBeams.value = a.texture;
        there.rays = true;
      }
      if (w.flare && this._ready('seen')) {
        const m = this.mats.seen, first = !this.targets.seen, t = this._target('seen', 1, 1, THREE.HalfFloatType);
        m.uniforms.tMap.value = scene.texture;
        m.uniforms.tDepth.value = scene.depthTexture;
        m.uniforms.uWide.value.set(0.0022 * P[0], 0.0022 * P[5]);
        m.uniforms.uK.value = first || !this.shone || this.world.exportSize ? 1 : 0.4;
        T(m, t);
        u.tFxSeen.value = t.texture;
        there.flare = true;
      }
    }
    this.shone = there.flare;
    if (w.focus && this.deep && this._ready('half') & this._ready('disc')) {
      const { half, disc } = this.mats, a = this._target('half0', W >> 1, H >> 1, THREE.UnsignedByteType), b = this._target('half1', W >> 1, H >> 1, THREE.UnsignedByteType), h = half.uniforms, me = this._me(camera, null);
      h.tMap.value = map.texture;
      h.tDepth.value = scene.depthTexture;
      h.uLow.value.set(scene.width, scene.height);
      h.uJit.value.set(...(whole ? [0, 0] : pipe.temporal.jitter));
      h.uPx.value.set(1 / W, 1 / H);
      // (the rider, and as much of the road behind and before, are sharp)
      const from = Math.max(48, me[1] * 3), close = Math.min(2.3, me[0] * 0.85);
      h.uRange.value.set(close * 0.3, close, from, from * 36);
      T(half, a);
      disc.uniforms.tMap.value = a.texture;
      disc.uniforms.uPx.value.set(1 / a.width, 1 / a.height);
      disc.uniforms.uWide.value = (H / 1080) * (0.2 + 0.016 * w.focus);
      T(disc, b);
      u.tFxFocus.value = b.texture;
      there.focus = true;
    }
  }

  // From where to where the rider is (m from the eye), and around him on the screen.
  _me(camera, box) {
    const { rider } = this.world, m = this._m.multiplyMatrices(camera.matrixWorldInverse, rider.matrixWorld), v = this._p, P = camera.projectionMatrix.elements;
    if (!rider.visible) return [2.7, 8];
    let near = 1e9, far = 0;
    if (box) box.set(9, 9, -9, -9);
    for (let i = 0; i < 8; i++) {
      v.set(ME[i & 1].x, ME[(i >> 1) & 1].y, ME[i >> 2].z).applyMatrix4(m);
      const z = Math.max(-v.z, 0.2);
      near = Math.min(near, z);
      far = Math.max(far, z);
      if (!box) continue;
      const x = ((P[0] * v.x + P[8] * v.z) / z) * 0.5 + 0.5, y = ((P[5] * v.y + P[9] * v.z) / z) * 0.5 + 0.5;
      box.set(Math.min(box.x, x), Math.min(box.y, y), Math.max(box.z, x), Math.max(box.w, y));
    }
    return [near, far];
  }

  // What the last pass is told of this picture.
  _tell(camera, wide) {
    const { u, want: w, there, world: W, pipe } = this, { sun } = W, on = (k) => (there[k] ? w[k] / 100 : 0);
    const now = this.u.uFxAt.value, close = there.flare ? this._sun(camera, now) : 0, E = pipe.mats.show.uniforms.uExposure.value;
    // (a low sun gives less, and its rays show more)
    const c = this._c || (this._c = new THREE.Color()), light = Math.min(1.1, Math.sqrt((sun.intensity * E) / FULL));
    c.copy(sun.color).multiplyScalar(1 / Math.max(sun.color.r, sun.color.g, sun.color.b, 1e-3));
    u.uFxSun.value.set(c.r, c.g, c.b).multiplyScalar(light);
    u.uFxBeam.value.copy(u.uFxSun.value).multiplyScalar(0.95 * on('rays') * (this.close || 0));
    // (only when it moves: what is on pause is sharp)
    const goes = W.time !== this.time || !!W.exportSize;
    this.time = W.time;
    this.going += ((goes ? 1 : 0) - this.going) * (goes && !this.going ? 1 : 0.35);
    const fast = this.deep && w.speed && this.going > 0.02 ? Math.min(W.speed, 25) * this.going : 0;
    if (fast > 1) {
      // (the eye goes as the rider does)
      const p = this._p.set(0, 0, 1).transformDirection(W.rider.matrixWorld).multiplyScalar(fast * OPEN);
      u.uFxFly.value.set(p.x, p.y, p.z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    }
    u.uFxMuch.value.set(on('rays') * (this.close > 0 ? 1 : 0), (0.5 * w.halo) / 100, on('focus'), fast > 1 ? (w.speed / 100) * Math.min(1, (fast - 1) / 3) : 0);
    u.uFxLens.value.set((0.95 * w.vignette) / 100, close > 0 ? on('flare') * Math.max(0, 1 - Math.max(0, this.beside) / 0.06) * 1.6 : 0, wide, w.style === 'natural' ? 0 : w.tone / 100);
    // (another grain 25 times a second, whatever the pace of the pictures)
    u.uFxGrain.value.set((0.11 * w.grain) / 100, Math.floor(performance.now() / 40) % 512);
  }

  // The last pass of the screen: `plain` itself, or the version with the effects.
  view(plain, camera) {
    if (!this.on || !this._ready('view')) return (this.shows = false), plain;
    this.shows = true;
    this._tell(camera, this.pipe.out[0] / this.pipe.out[1]);
    return this.mats.view;
  }

  // A picture drawn whole (pipe.ldr): the one with the effects, or itself.
  whole(camera) {
    const { pipe } = this, { ldr, scene } = pipe;
    this.asked = false;
    if (!this.on || !this._ready('whole')) return (this.shows = false), ldr;
    this.shows = true;
    this.land(camera, ldr, scene, true);
    this._tell(camera, ldr.width / ldr.height);
    const m = this.mats.whole.uniforms, t = this._target('whole', ldr.width, ldr.height, ldr.texture.type), me = this._me(camera, m.uMe.value);
    m.tMap.value = ldr.texture;
    m.tDepth.value = scene.depthTexture;
    if (this.world.rider.visible) m.uMeFar.value.set(me[0] - 0.1, me[1] + 0.1);
    else m.uMeFar.value.set(0, 0);
    pipe._pass(this.mats.whole, t);
    return t;
  }

  // … then sharpened: the grain comes after that.
  sharp(plain) {
    return this.shows && this.want.grain && this._ready('sharp') ? this.mats.sharp : plain;
  }

  // … by a film itself, another one for each of its pictures.
  grain() {
    this.turn = ((this.turn || 0) + 1) % 512;
    return [this.on ? (0.11 * this.want.grain) / 100 : 0, this.turn];
  }

  // What lays the ghosts over a picture that has these effects (see ghosts.js).
  ghost(ghosts) {
    if (!this.shows) return ghosts.mat;
    const m = ghosts.matFx || (ghosts.matFx = ghosts.material(this.u));
    return this._written(m, () => this._ask(m, ghosts.quad, ghosts.whole ? this.pipe.ldr : this.pipe.screen || null)) ? m : ghosts.mat;
  }

  dispose() {
    for (const t of Object.values(this.targets)) t.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.targets = {};
    this.mats = {};
    this.on = false;
  }
}
