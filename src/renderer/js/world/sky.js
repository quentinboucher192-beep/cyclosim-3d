// Sky (its colours: light.js) and real moving clouds: a layer of cumulus
// computed in the shader, drifting with the wind, lit by the sun (bright
// edges, grey bases), that thins out into the haze far away. The same clouds cast moving shadows
// on the ground (see cloudShadowGLSL / cloudShadowAt).
import * as THREE from 'three';

import { DAY_GLSL, HORIZON, SKY_MID, SKY_TOP, SUN_DIR, skyGLSL } from './light.js';
import { DAY } from './day.js';
export { HORIZON, SKY_MID, SKY_TOP };

// Wind (m/s, direction) shared by the clouds, their shadows and the trees.
export const WIND = { x: 0.8, z: 0.6, speed: 9 };
export const CLOUD_H = 2200; // height of the cloud layer above the rider (m)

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
export const cloudShadowGLSL = `${DAY_GLSL}${CLOUD_GLSL}
uniform float uCloudTime;
uniform vec2 uSunSlant;
float cloudShadow(vec3 wp){
  // where the sun ray from this point crosses the cloud layer
  vec2 km = (wp.xz + uSunSlant * ${CLOUD_H.toFixed(1)}) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uCloudTime * ${(WIND.speed / 1000).toFixed(5)};
  float d = cloudDensity(km, dyTop.w, 3);
  return 1.0 - dyDark.w * smoothstep(0.15, 0.75, d);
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
  const { cover, stop } = DAY, d = smooth(1 - cover - 0.06, 1 - cover + 0.32, cloudFbm(kx * 0.55, kz * 0.55, 3));
  return 1 - stop * smooth(0.15, 0.75, d);
}

// The air between us and the mountains (see installAir in light.js), for every
// material: thicker in the valleys than above them, so that the foot of each
// range fades before its crest, and each range is paler than the one before it.
// Little of it up to 6 km (a wood is so dark that a thin veil takes its light and its
// shade away), then more and more, fast. What it hides wholly has the colour of the sky
// behind it, not that of the horizon: a summit would be a cut-out paler than the sky.
const AIR = 8.4e-5; // of an invented land (a real relief has 6.8e-5: it goes on twice as far)
function layAir(scene) {
  const c = THREE.ShaderChunk;
  c.fog_fragment = c.fog_fragment.replace('float fogX = fogDensity * vFogDepth,', 'float fogH = max(vFogDir.y, -2500.0) / 1400.0, fogX = fogDensity * vFogDepth * 0.24 / (1.0 + fogH * (0.5 + 0.07 * fogH)),').replace('fogE = fogX * 1.18', 'fogE = fogDensity * vFogDepth * 1.5 / (1.0 + 0.22 * fogH)').replace('smoothstep(0.1, 0.75, fogFactor.g)', 'smoothstep(0.2, 0.85, fogFactor.g)').replace('vec3(fogD.x, 0.0, fogD.z)', 'vec3(fogD.x, max(fogD.y, 0.0) * smoothstep(0.35, 0.95, fogFactor.g), fogD.z)');
  if (scene.fog && scene.fog.isFog) scene.fog = new THREE.FogExp2(HORIZON.clone(), AIR);
}

export class Sky {
  // behind: drawn after everything else, where there is nothing (with a depth
  // that goes down to 0 far away)
  constructor(scene, behind = false) {
    this.scene = scene;
    layAir(scene);
    const mat = new THREE.ShaderMaterial({
      name: 'sky',
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: behind,
      fog: false,
      uniforms: { uTime: { value: 0 } },
      // (always around the camera that looks at it: the eye, or a mirror of water)
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, 0.0, p.w); }`,
      fragmentShader: `uniform float uTime; varying vec3 vDir;
        ${CLOUD_GLSL}
        ${skyGLSL()}
        // The stars: one here and there in the squares of a cube around the eye, a few of
        // them bright, with a pale band across the sky.
        vec3 stars(vec3 d, float wide) {
          vec3 a = abs(d), f = a.x > a.y && a.x > a.z ? d.zyx : a.y > a.z ? d.xzy : d;
          vec2 q = f.xy / max(abs(f.z), 0.5);
          float side = (a.x > a.y && a.x > a.z ? 3.0 : a.y > a.z ? 7.0 : 11.0) + (f.z > 0.0 ? 0.0 : 5.0);
          vec3 sum = vec3(0.0);
          for (int i = 0; i < 2; i++) {
            float n = i == 0 ? 26.0 : 70.0;
            vec2 g = q * n, c = floor(g);
            float r = h12(c + side * 17.0), r2 = h12(c * 1.7 + side * 5.0 + 3.0), r3 = h12(c + side + 90.0);
            if (r > (i == 0 ? 0.955 : 0.93)) {
              vec2 o = (fract(g) - 0.5 - 0.7 * (vec2(r2, r3) - 0.5)) / (wide * n);
              float b = i == 0 ? 0.35 + 1.9 * r2 * r2 * r2 * r2 : 0.1 + 0.3 * r3;
              sum += b * exp(-dot(o, o) * 1.4) * mix(vec3(1.0, 0.86, 0.7), vec3(0.78, 0.88, 1.0), r3);
            }
          }
          float way = dot(d, normalize(vec3(0.62, 0.35, -0.7))), cloud = vnoise(d.xz * 5.0 + d.y * 3.0) * 0.6 + vnoise(d.zx * 13.0 - d.y * 7.0) * 0.4;
          return sum + vec3(0.62, 0.7, 0.9) * 0.05 * exp(-way * way * 26.0) * smoothstep(0.25, 0.85, cloud);
        }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y, s = max(dot(d, dySee.xyz), 0.0);
          vec3 c = skyColor(d), behind = vec3(0.0);
          float wide = max(fwidth(d.x), max(fwidth(d.y), fwidth(d.z))) * 1.2 + 1e-6;
          if (dyMid.w > 0.0 && h > -0.02) behind = stars(d, wide) * dyMid.w * smoothstep(0.0, 0.22, h);
          // the sun itself, far brighter than a screen can show
          float veil = 1.0;
          // ---- clouds on a layer ${CLOUD_H} m above the rider
          if (h > 0.012) {
            float t = (${CLOUD_H.toFixed(1)}) / h;
            vec2 km = (cameraPosition.xz + d.xz * t) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uTime * ${(WIND.speed / 1000).toFixed(5)};
            float far = clamp(t / 45000.0, 0.0, 1.0);
            int oct = far > 0.5 ? 3 : 5;
            float den = cloudDensity(km, dyTop.w, oct);
            if (den > 0.002) {
              // light: less cloud toward the sun = bright edge; thick = grey base
              float toward = cloudDensity(km + dySee.xz * 0.2, dyTop.w, 3);
              float lit = clamp(0.55 + (den - toward) * 1.8 - 0.25 * den, 0.0, 1.0);
              vec3 cc = mix(dyDark.rgb, dyLit.rgb, lit);
              // (thin edges let the sun through)
              cc += dyGlow.rgb * 1.6 * pow(s, 14.0) * (1.0 - den);
              // far clouds melt into the haze of the horizon
              cc = mix(cc, skyColor(vec3(d.x, 0.0, d.z)), far * 0.85);
              float a = clamp(den * 1.35, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, far));
              c = mix(c, cc, a);
              veil = 1.0 - a;
            }
          }
          if (dySee.w < 0.5) c += vec3(1.0, 0.88, 0.7) * dyLow.w * (smoothstep(0.99994, 0.99998, s) * 60.0 + pow(s, 900.0) * 3.0) * veil;
          else {
            // the moon, twice as wide as it is, with its grey seas
            vec3 T = normalize(cross(dySee.xyz, vec3(0.0, 1.0, 0.0))), U = cross(T, dySee.xyz);
            vec2 m = vec2(dot(d, T), dot(d, U)) / 0.0105;
            float r = length(m), disc = s > 0.9 ? 1.0 - smoothstep(0.97, 1.0 + 1.5 * fwidth(r), r) : 0.0;
            float seas = smoothstep(0.42, 0.68, vnoise(m * 1.7 + 4.0) * 0.65 + vnoise(m * 4.3) * 0.35);
            c = mix(c + (pow(s, 1500.0) * 0.05 + pow(s, 90.0) * 0.012) * dyGlow.rgb * veil * dyLow.w, vec3(1.0, 0.97, 0.9) * (0.62 - 0.26 * seas) * dyLow.w * (1.0 - 0.25 * r * r), disc * veil);
            behind *= 1.0 - disc;
          }
          c += behind * veil;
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
