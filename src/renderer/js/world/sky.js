// Sky (its colours: light.js) and its clouds: a field of cumulus up to 70 km away,
// drawn once in volume under this very sun (bright heads, grey bases, more and more
// haze) into one picture of the whole turn, that drifts slowly. The shadows that pass
// on the ground are a layer of their own (see cloudShadowGLSL / cloudShadowAt).
import * as THREE from 'three';

import { HORIZON, SKY_MID, SKY_TOP, SUN_DIR, skyGLSL } from './light.js';
import { pack } from './packed.js';
export { HORIZON, SKY_MID, SKY_TOP };

// Wind (m/s, direction) shared by the clouds, their shadows and the trees.
export const WIND = { x: 0.8, z: 0.6, speed: 9 };
export const CLOUD_H = 2200; // height of the cloud layer above the rider (m)
export const COVER = 0.45; // 0: clear sky, 1: overcast
const SHADE = 0.6; // of the sun's light, what a thick cloud stops

// Value noise identical in GLSL and JavaScript (float hash of Dave Hoskins).
export const NOISE_GLSL = `
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y); }
`;

// Cloud density at a point of the layer (units: km).
const CLOUD_GLSL = `${NOISE_GLSL}
float cloudFbm(vec2 p, int oct){ float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++){ if (i >= oct) break; s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return s; }
float cloudDensity(vec2 km, float cover, int oct){
  float base = cloudFbm(km * 0.55, oct);
  return smoothstep(1.0 - cover - 0.06, 1.0 - cover + 0.32, base);
}
`;

// For the ground: shadow of the clouds at a world position (1 = sun, ~0.6 = shade).
export const cloudShadowGLSL = `${CLOUD_GLSL}
uniform float uCloudTime;
uniform vec2 uSunSlant;
float cloudShadow(vec3 wp){
  // where the sun ray from this point crosses the cloud layer
  vec2 km = (wp.xz + uSunSlant * ${CLOUD_H.toFixed(1)}) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uCloudTime * ${(WIND.speed / 1000).toFixed(5)};
  float d = cloudDensity(km, ${COVER.toFixed(3)}, 3);
  return 1.0 - ${SHADE.toFixed(2)} * smoothstep(0.15, 0.75, d);
}
`;

// Same thing on the CPU (to dim the sun on the rider under a cloud).
const fr = Math.fround;
function fract(x) {
  return x - Math.floor(x);
}
function h12(x, y) {
  let a = fract(fr(x * 0.1031)), b = fract(fr(y * 0.1031)), c = fract(fr(x * 0.1031));
  const d = fr(a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33));
  a += d;
  b += d;
  c += d;
  return fract(fr((a + b) * c));
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = h12(ix, iy), b = h12(ix + 1, iy), c = h12(ix, iy + 1), d = h12(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}
function cloudFbm(x, y, oct) {
  let a = 0.5, s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y);
    const nx = 1.6 * x - 1.2 * y + 7.3, ny = 1.2 * x + 1.6 * y + 7.3;
    x = nx;
    y = ny;
    a *= 0.5;
  }
  return s;
}
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export function cloudShadowAt(x, z, time) {
  const kx = (x + (SUN_DIR.x / SUN_DIR.y) * CLOUD_H) / 1000 - WIND.x * time * (WIND.speed / 1000);
  const kz = (z + (SUN_DIR.z / SUN_DIR.y) * CLOUD_H) / 1000 - WIND.z * time * (WIND.speed / 1000);
  // GLSL mat2(1.6, 1.2, -1.2, 1.6) * p = (1.6x - 1.2y, 1.2x + 1.6y)
  const d = smooth(1 - COVER - 0.06, 1 - COVER + 0.32, cloudFbm(kx * 0.55, kz * 0.55, 3));
  return 1 - SHADE * smooth(0.15, 0.75, d);
}

// The air between us and the mountains (see installAir in light.js), for every
// material: thicker in the valleys than above them, so that the foot of each
// range fades before its crest, and each range is paler than the one before it.
const AIR = 7.2e-5; // of an invented land, about as with a real relief
function layAir(scene) {
  const c = THREE.ShaderChunk;
  c.fog_fragment = c.fog_fragment.replace('float fogX = fogDensity * vFogDepth,', 'float fogH = max(vFogDir.y, -2500.0) / 1400.0, fogX = fogDensity * vFogDepth * 1.15 / (1.0 + fogH * (0.5 + 0.07 * fogH)),');
  if (scene.fog && scene.fog.isFog) scene.fog = new THREE.FogExp2(HORIZON.clone(), AIR);
}

// The clouds: red their light, green how much of the sky they hide. Across: the whole
// turn; up: the sine of the height. (made by scripts/make-far.py)
function cumulus() {
  const t = new THREE.TextureLoader().load('assets/materials/sky/cumulus.jpg');
  t.format = THREE.RGFormat;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearFilter; // (as many points as the screen has)
  t.generateMipmaps = false;
  t.name = 'sky/cumulus';
  return pack(t, 'pair');
}

export class Sky {
  // behind: drawn after everything else, where there is nothing (with a depth
  // that goes down to 0 far away)
  constructor(scene, behind = false) {
    this.scene = scene;
    layAir(scene);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: behind,
      fog: false,
      // uDrift: how far the wind has taken them (x, z: in heights of their base), how much they have turned
      uniforms: { uClouds: { value: cumulus() }, uDrift: { value: new THREE.Vector3() } },
      // (always around the camera that looks at it: the eye, or a mirror of water)
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, 0.0, p.w); }`,
      fragmentShader: `uniform sampler2D uClouds; uniform vec3 uDrift; varying vec3 vDir;
        ${skyGLSL()}
        void main(){
          vec3 d = normalize(vDir);
          float s = max(dot(d, SUN_AT), 0.0), up = max(d.y, 0.0);
          vec3 c = skyColor(d);
          // where they were when they were drawn
          vec3 q = normalize(vec3(d.xz - uDrift.xy * up, up));
          vec2 cloud = texture(uClouds, vec2(atan(q.y, q.x) * 0.1591549 + uDrift.z, q.z)).rg;
          float a = cloud.y * smoothstep(0.0, 0.012, d.y);
          vec3 cc = mix(vec3(0.3, 0.35, 0.43), vec3(1.3, 1.22, 1.08), cloud.x);
          // (thin edges let the sun through)
          cc += vec3(1.6, 1.35, 1.0) * pow(s, 14.0) * (1.0 - a);
          c = mix(c, cc, a);
          // the sun itself, far brighter than a screen can show
          c += vec3(1.0, 0.88, 0.7) * (smoothstep(0.99994, 0.99998, s) * 60.0 + pow(s, 900.0) * 3.0) * (1.0 - a);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
    this.dome.renderOrder = behind ? 1000 : -1000;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.uniforms = mat.uniforms;
  }

  // There and back, too slowly for the eye to see them turn round: 700 m each way at
  // 3 m/s at most, for clouds 1500 m up and more.
  update(camera, time) {
    const go = 0.46 * Math.sin(time / 230);
    this.uniforms.uDrift.value.set(WIND.x * go, WIND.z * go, 0.012 * Math.sin(time / 610));
  }

  dispose() {
    this.scene.remove(this.dome);
    this.dome.geometry.dispose();
    this.dome.material.dispose();
    this.uniforms.uClouds.value.dispose();
  }
}
