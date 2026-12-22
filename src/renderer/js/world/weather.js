// A living landscape: the time and the wind shared by every animated
// material (clouds and their shadows, trees and grass bending in the wind).
import { cloudShadowGLSL, cloudShadowAt, WIND } from './sky.js';

// One set of uniforms for the whole scene, updated once per frame.
export const WEATHER = {
  uCloudTime: { value: 0 },
  uShadowRef: { value: 1 }, // cloud shadow on the rider (the sun light is dimmed by it)
  uWindTime: { value: 0 },
};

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
  vCloudS = cloudShadow((modelMatrix * cwp).xyz) / max(uShadowRef, 0.3); }`;

export function withCloudShadow(material, tag = '') {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uCloudTime = WEATHER.uCloudTime;
    sh.uniforms.uShadowRef = WEATHER.uShadowRef;
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERT_BODY);
    sh.fragmentShader =
      'varying float vCloudS;\n' +
      sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vCloudS; reflectedLight.directSpecular *= vCloudS;');
  };
  material.customProgramCacheKey = () => key + '|cloudsv' + tag;
  material.needsUpdate = true;
  return material;
}

// Bending in the wind, for plants drawn as InstancedMesh (local y = height).
// `amp`: metres at the top of a plant `ref` metres tall; `freq`: speed.
// The whole plant sways with the gusts that sweep over the landscape, and
// (in the fragment shader) its leaves or blades flutter: `flutter` shifts
// the texture a little, differently over the plant; `sheen` lightens the
// plant when a gust bends it (grass shows the waves of the wind).
export function windVertexGLSL(ref, amp, freq) {
  return `
{ vec3 ip = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float hk = max(transformed.y, 0.0) / ${ref.toFixed(1)};
  float ph = dot(ip.xz, vec2(0.131, 0.173));
  // gusts sweep over the landscape as waves
  float gust = 0.35 + 0.65 * smoothstep(-0.6, 1.0, sin(dot(ip.xz, vec2(${WIND.x.toFixed(2)}, ${WIND.z.toFixed(2)})) * 0.06 - uWindTime * 1.6) + 0.35 * sin(dot(ip.xz, vec2(-0.6, 0.8)) * 0.11 - uWindTime * 0.9));
  float sway = (sin(uWindTime * ${(1.0 * freq).toFixed(3)} + ph) * 0.5 + sin(uWindTime * ${(2.3 * freq).toFixed(3)} + ph * 1.7) * 0.25 + 0.45) * gust;
  vec3 wl = transpose(mat3(instanceMatrix)) * vec3(${WIND.x.toFixed(2)}, 0.0, ${WIND.z.toFixed(2)});
  wl.y = 0.0;
  wl = normalize(wl + vec3(1e-5));
  transformed += wl * (sway * ${amp.toFixed(3)} * hk * hk);
  // and a little flutter of the leaves
  transformed.y += sin(uWindTime * ${(4.1 * freq).toFixed(3)} + ph * 3.0 + transformed.x * 2.0) * 0.06 * hk * ${amp.toFixed(3)};
  vWindPh = ph;
  vWindK = gust * min(hk, 1.0);
}`;
}

export function withWind(material, ref, amp, freq, tag = '', { flutter = 0, flutterAspect = 1, sheen = 0 } = {}) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uWindTime = WEATHER.uWindTime;
    sh.vertexShader = 'uniform float uWindTime;\nvarying float vWindPh;\nvarying float vWindK;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + windVertexGLSL(ref, amp, freq));
    let fs = 'uniform float uWindTime;\nvarying float vWindPh;\nvarying float vWindK;\n' + sh.fragmentShader;
    if (flutter > 0 && fs.includes('#include <map_fragment>')) {
      // leaves trembling: the texture moves by a few texels, not the same
      // way all over the crown (not where the plant is anchored)
      fs = fs.replace('#include <map_fragment>', `{ vec2 fq = vMapUv * vec2(37.0, 29.0);
  vec2 fo = vec2(sin(uWindTime * 7.3 + vWindPh * 5.0 + fq.x + fq.y * 0.6), cos(uWindTime * 6.1 + vWindPh * 3.0 + fq.y - fq.x * 0.4));
  vec4 sampledDiffuseColor = texture2D(map, vMapUv + fo * vec2(1.0, ${(flutterAspect).toFixed(2)}) * ${flutter.toFixed(5)} * (0.35 + vWindK));
  diffuseColor *= sampledDiffuseColor; }`);
    }
    if (sheen > 0) fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= 1.0 + ${sheen.toFixed(3)} * smoothstep(0.45, 1.0, vWindK);`);
    sh.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => key + '|wind' + tag + (flutter ? 'f' + flutter : '') + (sheen ? 's' + sheen : '');
  material.needsUpdate = true;
  return material;
}
