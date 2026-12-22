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
const VERT_HEAD = 'varying vec3 vCloudWP;\n';
const VERT_BODY = `
{ vec4 cwp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cwp = instanceMatrix * cwp;
  #endif
  vCloudWP = (modelMatrix * cwp).xyz; }`;

export function withCloudShadow(material, tag = '') {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uCloudTime = WEATHER.uCloudTime;
    sh.uniforms.uShadowRef = WEATHER.uShadowRef;
    sh.vertexShader = VERT_HEAD + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>' + VERT_BODY);
    sh.fragmentShader =
      'varying vec3 vCloudWP;\nuniform float uShadowRef;\n' +
      cloudShadowGLSL +
      sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ float cs = cloudShadow(vCloudWP) / max(uShadowRef, 0.3); reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs; }');
  };
  material.customProgramCacheKey = () => key + '|clouds' + tag;
  material.needsUpdate = true;
  return material;
}

// Bending in the wind, for plants drawn as InstancedMesh (local y = height).
// `amp`: metres at the top of a plant `ref` metres tall; `freq`: speed.
export function windVertexGLSL(ref, amp, freq) {
  return `
{ vec3 ip = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float hk = max(transformed.y, 0.0) / ${ref.toFixed(1)};
  float ph = dot(ip.xz, vec2(0.131, 0.173));
  // gusts sweep over the landscape as waves
  float gust = 0.55 + 0.45 * sin(dot(ip.xz, vec2(${WIND.x.toFixed(2)}, ${WIND.z.toFixed(2)})) * 0.045 - uWindTime * 1.25);
  float sway = (sin(uWindTime * ${(1.0 * freq).toFixed(3)} + ph) * 0.55 + sin(uWindTime * ${(2.3 * freq).toFixed(3)} + ph * 1.7) * 0.22 + 0.25) * gust;
  vec3 wl = transpose(mat3(instanceMatrix)) * vec3(${WIND.x.toFixed(2)}, 0.0, ${WIND.z.toFixed(2)});
  wl.y = 0.0;
  wl = normalize(wl + vec3(1e-5));
  transformed += wl * (sway * ${amp.toFixed(3)} * hk * hk);
  // and a little flutter of the leaves
  transformed.y += sin(uWindTime * ${(4.1 * freq).toFixed(3)} + ph * 3.0 + transformed.x * 2.0) * 0.04 * hk * ${amp.toFixed(3)};
}`;
}

export function withWind(material, ref, amp, freq, tag = '') {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    sh.uniforms.uWindTime = WEATHER.uWindTime;
    sh.vertexShader = 'uniform float uWindTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + windVertexGLSL(ref, amp, freq));
  };
  material.customProgramCacheKey = () => key + '|wind' + tag;
  material.needsUpdate = true;
  return material;
}
