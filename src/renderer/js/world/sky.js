// Sky (its colours: light.js) and real moving clouds: a layer of cumulus
// computed in the shader, drifting with the wind, lit by the sun (bright
// edges, grey bases), that thins out into the haze far away. The same clouds cast moving shadows
// on the ground (see cloudShadowGLSL / cloudShadowAt).
import * as THREE from 'three';

import { HORIZON, SKY_MID, SKY_TOP, SUN_DIR, skyGLSL } from './light.js';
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

// The same clouds for the eye, with finer edges: more of their small noise, that adds no
// cloud and takes none away, and one more turn of it where an edge is. fine: 0 low on the
// horizon (it would be too small to see, and sparkle): cloudDensity then.
const EDGE_GLSL = `
float cloudSeen(vec2 km, float cover, bool away, float fine){
  const mat2 M = mat2(1.6, 1.2, -1.2, 1.6);
  float lo = 1.0 - cover - 0.06, hi = 1.0 - cover + 0.32;
  vec2 p = km * 0.55;
  float s = 0.5 * vnoise(p); p = M * p + 7.3;
  s += 0.25 * vnoise(p); p = M * p + 7.3;
  s += 0.125 * vnoise(p); p = M * p + 7.3;
  if (!away) { s += (0.0625 + 0.0095 * fine) * vnoise(p); p = M * p + 7.3; s += (0.03125 + 0.0207 * fine) * vnoise(p) - 0.0151 * fine; p = M * p + 7.3; }
  if (fine > 0.0 && s > lo - 0.02 && s < hi + 0.02) s += ((away ? 0.05 : 0.034) * (vnoise(p) - 0.5) + 0.004) * fine;
  return smoothstep(lo + 0.012 * fine, hi - 0.012 * fine, s);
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
      uniforms: { uTime: { value: 0 } },
      // (always around the camera that looks at it: the eye, or a mirror of water)
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, 0.0, p.w); }`,
      fragmentShader: `uniform float uTime; varying vec3 vDir;
        ${CLOUD_GLSL}
        ${EDGE_GLSL}
        ${skyGLSL()}
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y, s = max(dot(d, SUN_AT), 0.0);
          vec3 c = skyColor(d);
          // the sun itself, far brighter than a screen can show
          float veil = 1.0;
          // ---- clouds on a layer ${CLOUD_H} m above the rider
          if (h > 0.012) {
            float t = (${CLOUD_H.toFixed(1)}) / h;
            vec2 km = (cameraPosition.xz + d.xz * t) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uTime * ${(WIND.speed / 1000).toFixed(5)};
            float far = clamp(t / 45000.0, 0.0, 1.0);
            float den = cloudSeen(km, ${COVER.toFixed(3)}, far > 0.5, smoothstep(0.05, 0.25, h));
            if (den > 0.002) {
              // light: less cloud toward the sun = bright edge; thick = grey base
              float toward = cloudDensity(km + SUN_AT.xz * 0.2, ${COVER.toFixed(3)}, 3);
              float lit = clamp(0.55 + (den - toward) * 1.8 - 0.25 * den, 0.0, 1.0);
              vec3 cc = mix(vec3(0.3, 0.35, 0.43), vec3(1.3, 1.22, 1.08), lit);
              // (thin edges let the sun through)
              cc += vec3(1.6, 1.35, 1.0) * pow(s, 14.0) * (1.0 - den);
              // far clouds melt into the haze of the horizon
              cc = mix(cc, skyColor(vec3(d.x, 0.0, d.z)), far * 0.85);
              float a = clamp(den * 1.35, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, far));
              c = mix(c, cc, a);
              veil = 1.0 - a;
            }
          }
          c += vec3(1.0, 0.88, 0.7) * (smoothstep(0.99994, 0.99998, s) * 60.0 + pow(s, 900.0) * 3.0) * veil;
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

  update(camera, time) {
    this.uniforms.uTime.value = time;
  }

  dispose() {
    this.scene.remove(this.dome);
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
