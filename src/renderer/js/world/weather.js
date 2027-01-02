// A living landscape: the time and the wind shared by every animated
// material (clouds and their shadows, trees and grass bending in the wind).
import * as THREE from 'three';
import { cloudShadowGLSL, cloudShadowAt, WIND } from './sky.js';
import { SUN_DIR, whenSun } from './light.js';
import { LAND, landWay, landVertHead, landVert, landFragHead } from './landlight.js';
import { OPEN, openHead } from './opensky.js';

// One set of uniforms for the whole scene, updated once per frame.
export const WEATHER = {
  uCloudTime: { value: 0 },
  uShadowRef: { value: 1 }, // cloud shadow on the rider (the sun light is dimmed by it)
  uWindTime: { value: 0 },
  uSunSlant: { value: new THREE.Vector2() },
};
whenSun(() => WEATHER.uSunSlant.value.set(SUN_DIR.x / SUN_DIR.y, SUN_DIR.z / SUN_DIR.y));

// Pictures that complete one another (see temporal.js) show more than the
// pixels of each: the textures are read finer (x: how much, y: its logarithm),
// and the edges of the leaves are spread over time (z: another grain at each
// picture, w: 1), not over the samples of a pixel.
export const FINE = { value: new THREE.Vector4(1, 0, 0, 0) };
const FINE_GLSL = `uniform vec4 uFine;
// What lies here, told to the last pass by the alpha, below 0 (it lays the
// grain that a small picture cannot hold, at the size of the screen: see
// pipeline.js). kind: 0 a road, else 1 + the layer of the ground; bits: 0 to
// 15, how much of it (for the ground, over 7: the second look); share: of the
// light that comes from the sun. Each kind is a power of two, small ones: what
// is laid over it by halves hides it.
float fineTell(int kind, int bits, float share) {
  return -uintBitsToFloat(uint(113 + kind) << 23 | uint(bits) << 19 | uint(clamp(share, 0.0, 0.9) * 70.0) << 13);
}
#define FINE_GRAIN
#define textureGrad(s, p, dx, dy) textureGrad(s, p, (dx) * uFine.x, (dy) * uFine.x)
#undef texture2D
#define texture2D(s, p) texture(s, p, uFine.y)
`;

// A stone in the rain, see wetland.js (bits of fineTell): how much of its sky is hidden by trees and houses, 0 to 15
export const SKY_LOST = 'int(15.0 * smoothstep(0.35, 0.85, (1.0 - vOpenSky.b) * 1.9) + 0.5)';

// The same for the land far away, with snow on it: which way it faces (y: up, never below 0).
// Its triangles are 60 to 250 m wide: read from the depth, each of them was one flat tone.
// (in a ride uFine.w is 3 then; in a film or a photo a quarter more than it would be.)
// The kinds above those of fineTell: 101 steps each way, the one or the next by chance.
export const LAND_TELL = `float landTell(vec3 n) {
  vec2 p = n.xz / max(abs(n.x) + abs(n.z) + max(n.y, 0.0), 1e-4), at = gl_FragCoord.xy + uFine.z;
  vec2 g = fract(52.9829189 * fract(vec2(dot(at, vec2(0.06711056, 0.00583715)), dot(at, vec2(0.00583715, 0.06711056)) + 0.37)));
  uvec2 k = uvec2(clamp((vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5) * 100.0 + g, 0.0, 100.9));
  uint c = k.x * 101u + k.y;
  return -uintBitsToFloat((133u + (c >> 10u)) << 23u | (c & 1023u) << 13u);
}
`;
// (a: below -60)
export const LAND_TOLD = `vec3 landTold(float a) {
  uint m = floatBitsToUint(-a), c = ((m >> 23u) - 133u) << 10u | (m >> 13u & 1023u);
  vec2 k = vec2(float(c / 101u), float(c % 101u)) * 0.02 - 1.0, p = 0.5 * vec2(k.x + k.y, k.x - k.y);
  return normalize(vec3(p.x, max(1.0 - abs(p.x) - abs(p.y), 0.0), p.y));
}
`;

export function updateWeather(time, x, z) {
  WEATHER.uCloudTime.value = time;
  WEATHER.uWindTime.value = time;
  WEATHER.uShadowRef.value = cloudShadowAt(x, z, time);
  return WEATHER.uShadowRef.value;
}

// The sun is dimmed (on the CPU) by the cloud over the rider; elsewhere the
// shader applies the local shadow relative to it: moving cloud shadows.
// (at the vertices: a cloud's shadow is hundreds of metres wide, much more
// than any triangle, and doing it for every pixel was slower for no gain)
const VERT_HEAD = 'varying float vCloudS;\nuniform float uShadowRef;\n' + cloudShadowGLSL;
const VERT_BODY = `
{ vec4 cwp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cwp = instanceMatrix * cwp;
  #endif
  vec3 cwp3 = (modelMatrix * cwp).xyz;
  vCloudS = cloudShadow(cwp3) / max(uShadowRef, 0.3);/*more*/ }`;
// A blade of grass hides the ground behind it: each of its points takes the sun
// of the place where the eye would see that ground. So the edge of a shade goes
// over a meadow as it goes over the road, and not by steps, from one strip to the
// next. What is moved away from the eye is moved toward the sun too: a wall right
// behind the grass gives it no shade: with the sun behind the eye, far enough
// to come out in front of that wall again, and out of the soft edge of its
// shade. (Not what is as tall as a man: maize has the shade on its front.)
const BEHIND = `
vec3 behind = (modelMatrix * vec4(transformed, 1.0)).xyz;
{ vec3 root1 = (modelMatrix * vec4(P0, 1.0)).xyz, e1 = behind - cameraPosition;
  float h1 = dot(behind - root1, objectNormal), b1 = dot(cameraPosition - root1, objectNormal);
  float k1 = clamp(h1 / max(b1 - h1, 1e-3), 0.0, 0.4) * (1.0 - smoothstep(0.6, 1.2, h1));
  float far1 = length(e1), front1 = -dot(e1.xz, SUN_AT.xz) / max(far1, 0.1), lit1 = smoothstep(0.05, 0.3, front1);
  behind += k1 * e1 + SUN_AT * mix(min(1.5 * k1 * far1, 0.6), min(1.15 * k1 * far1 / max(front1, 0.3) + 0.4, 2.6), lit1); }`;
const OUTSIDE = new Set(['far', 'farm']); // (what is beyond the houses and trees: under the whole sky)
const HOUSE = /^(w\d|r|rk|frs|frc\d)$/;
const SOLID = /^(w\d|r|rk|frs|frc\d|street|post)$/; // (no light goes through it: on its side away from the sun, the shade is not asked for)

export function withCloudShadow(material, tag = '') {
  material.userData.tag = tag; // (landshade.js looks for the stones)
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uCloudTime = WEATHER.uCloudTime;
    sh.uniforms.uShadowRef = WEATHER.uShadowRef;
    sh.uniforms.uSunSlant = WEATHER.uSunSlant;
    sh.uniforms.uFine = FINE;
    // (the still shadows of the landscape, in the qualities that have them)
    const land = landWay(tag), open = !OUTSIDE.has(tag), grass = tag === 'blade' && /float high\b/.test(sh.vertexShader);
    if (land) Object.assign(sh.uniforms, LAND.uniforms);
    if (land) land.strip = grass;
    if (open) sh.uniforms.uOpen = OPEN;
    const more = (land ? `\n  ${landVert(land, grass ? 'behind' : 'cwp3', 'vCloudS', HOUSE.test(tag) ? 'normalize(mat3(modelMatrix) * objectNormal)' : '')}` : '') + (open ? `\n  vOpenSky = openSky(cwp3, ${HOUSE.test(tag) ? '(mat3(modelMatrix) * objectNormal).xz' : 'vec2(0.0)'});` : '');
    sh.vertexShader = VERT_HEAD + (land ? landVertHead(land) : '') + (open ? openHead() : '') + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + (grass ? BEHIND : '') + VERT_BODY.replace('/*more*/', more));
    if (grass) sh.vertexShader = sh.vertexShader.replace('#include <shadowmap_vertex>', '#ifdef USE_SHADOWMAP\n  worldPosition.xyz = behind;\n#endif\n#include <shadowmap_vertex>');
    sh.fragmentShader =
      (grass ? '#define ON_GRASS\n' : SOLID.test(tag) ? '#define SUN_SIDE\n' : '') + FINE_GLSL + 'varying float vCloudS;\n' + (open ? 'varying vec3 vOpenSky;\n' : '') + (land ? landFragHead(land) : '') +
      sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n{ float sunK = vCloudS;${land && !land.point ? (land.soft ? '' : ' if (dot(reflectedLight.directDiffuse + reflectedLight.directSpecular, vec3(1.0)) > 0.0)') + ' sunK *= landSun();' : ''} reflectedLight.directDiffuse *= sunK; reflectedLight.directSpecular *= sunK; }${open ? '\nreflectedLight.indirectDiffuse *= vOpenSky;' : ''}`);
  };
  material.customProgramCacheKey = () => key + '|cloudsv' + tag + (LAND.on ? 'L' : '');
  material.needsUpdate = true;
  return material;
}

// The wind: ONE direction for the whole landscape (the one the clouds drift
// in), a light breeze, and slow gusts that travel with it, so that a gust is
// seen passing from one tree to the next and over the grass. Every plant reads
// it here: trees, their shadows and their distant pictures, bushes, grass.
// It is only for the eyes: nothing of it reaches the ride nor the trainer.
const WL = Math.hypot(WIND.x, WIND.z), WX = (WIND.x / WL).toFixed(4), WZ = (WIND.z / WL).toFixed(4);
export const windGLSL = `
#define WIND_DIR vec2(${WX}, ${WZ})
// how hard it blows at a place of the world, 0 to 1 (gusts about 45 and 100 m
// long, that move 6 m a second along the wind)
float windGust(vec2 p) {
  float a = dot(p, WIND_DIR), b = dot(p, vec2(-WIND_DIR.y, WIND_DIR.x)), t = uWindTime;
  float s = 0.5 + 0.24 * sin(a * 0.140 - t * 0.840) + 0.17 * sin(a * 0.061 + b * 0.048 - t * 0.366 + 1.7) + 0.13 * sin(a * 0.030 + b * 0.090 - t * 0.180 + 4.0);
  return smoothstep(0.08, 0.95, s);
}
// how far the top of a plant goes with the wind (x: along it, y: across it),
// 1 = its full amplitude: it leans, and swings slowly about that lean, hardly
// at all when the gust is over
vec2 windSway(vec2 p, float gust, float speed) {
  float ph = dot(p, WIND_DIR) * 0.35 + dot(p, vec2(12.9898, 78.233)) * 0.01, t = uWindTime * speed;
  float swing = sin(t - ph) * 0.7 + sin(t * 0.618 - ph * 0.7 + 2.0) * 0.3;
  return vec2(0.12 + 0.55 * gust + (0.06 + 0.27 * gust) * swing, (0.03 + 0.09 * gust) * sin(t * 0.83 - ph * 1.3 + 1.0));
}
`;
// Bending in the wind, for plants drawn as InstancedMesh (local y = height).
// `amp`: metres at the top of a plant `ref` metres tall, in the strongest
// gust; `speed`: of its swing (radians a second; a tall tree takes four
// seconds). The foot does not move: the bend grows with the square of the
// height. `flutter` (fragment shader) shifts the texture a little, not the
// same way over the plant; `sheen` lightens the plant when a gust bends it
// (grass shows the waves of the wind).
export function windVertexGLSL(ref, amp, speed) {
  return `
{ vec3 ip = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  mat3 im3 = mat3(instanceMatrix);
  float hk = max(transformed.y, 0.0) * length(im3[1]) / ${ref.toFixed(2)};
  float gust = windGust(ip.xz);
  vec2 sway = windSway(ip.xz, gust, ${speed.toFixed(3)}) * (${amp.toFixed(3)} * hk * hk);
  vec3 wl = vec3(WIND_DIR.x * sway.x - WIND_DIR.y * sway.y, 0.0, WIND_DIR.y * sway.x + WIND_DIR.x * sway.y);
  // (in the frame of the instance: turned, and scaled)
  transformed += vec3(dot(im3[0], wl) / dot(im3[0], im3[0]), -0.5 * dot(wl, wl) / max(transformed.y * length(im3[1]), 0.05), dot(im3[2], wl) / dot(im3[2], im3[2]));
  vWindPh = dot(ip.xz, vec2(0.131, 0.173));
  vWindK = gust * min(hk, 1.0);
}`;
}

export function withWind(material, ref, amp, freq, tag = '', { flutter = 0, flutterAspect = 1, sheen = 0 } = {}) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uWindTime = WEATHER.uWindTime;
    sh.vertexShader = 'uniform float uWindTime;\nvarying float vWindPh;\nvarying float vWindK;\n' + windGLSL + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + windVertexGLSL(ref, amp, freq));
    let fs = 'uniform float uWindTime;\nvarying float vWindPh;\nvarying float vWindK;\n' + sh.fragmentShader;
    if (flutter > 0 && fs.includes('#include <map_fragment>')) {
      // leaves trembling: the texture moves by a few texels, not the same
      // way all over the crown (not where the plant is anchored)
      fs = fs.replace('#include <map_fragment>', `{ vec2 fq = vMapUv * vec2(37.0, 29.0);
  vec2 fo = vec2(sin(uWindTime * 3.1 + vWindPh * 5.0 + fq.x + fq.y * 0.6), cos(uWindTime * 2.6 + vWindPh * 3.0 + fq.y - fq.x * 0.4));
  vec4 sampledDiffuseColor = texture2D(map, vMapUv + fo * vec2(1.0, ${(flutterAspect).toFixed(2)}) * ${flutter.toFixed(5)} * (0.15 + 0.85 * vWindK));
  diffuseColor *= sampledDiffuseColor; }`);
    }
    if (sheen > 0) fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= 1.0 + ${sheen.toFixed(3)} * smoothstep(0.45, 1.0, vWindK);`);
    sh.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key + '|breeze' + tag + (flutter ? 'f' + flutter : '') + (sheen ? 's' + sheen : '');
  material.needsUpdate = true;
  return material;
}
