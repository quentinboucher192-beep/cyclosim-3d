// Sky: atmosphere gradient (deep blue overhead, hazy at the horizon, warm
// around the sun) and real moving clouds: a layer of cumulus computed in the
// shader, drifting with the wind, lit by the sun (bright edges, grey bases),
// that thins out into the haze far away. The same clouds cast moving shadows
// on the ground (see cloudShadowGLSL / cloudShadowAt).
import * as THREE from 'three';

export const HORIZON = new THREE.Color('#cfdde9');
export const SKY_TOP = new THREE.Color('#2b62b4'), SKY_MID = new THREE.Color('#6f9fd6');

// The haze of the air (with FogExp2). Blue light is scattered most: the shade
// of the mountains turns blue with the distance, light fades more slowly.
// Clear mountain air, two fifths of the colours gone at 10 km; much faster
// beyond 15 km, where the relief ends.
THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogX = fogDensity * vFogDepth, fogE = fogX * 1.18;
    fogE *= fogE;
    vec3 fogFactor = 1.0 - exp(-(fogX * vec3(0.78, 1.0, 1.4) + fogE * fogE));
  #else
    vec3 fogFactor = vec3(smoothstep(fogNear, fogFar, vFogDepth));
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif
`;

// Wind (m/s, direction) shared by the clouds, their shadows and the trees.
export const WIND = { x: 0.8, z: 0.6, speed: 9 };
export const CLOUD_H = 2200; // height of the cloud layer above the rider (m)
export const COVER = 0.47; // 0: clear sky, 1: overcast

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
float cloudShadow(vec3 wp){
  // where the sun ray from this point crosses the cloud layer
  vec2 km = (wp.xz + vec2(${(-0.45 / 0.75).toFixed(4)}, ${(-0.35 / 0.75).toFixed(4)}) * ${CLOUD_H.toFixed(1)}) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uCloudTime * ${(WIND.speed / 1000).toFixed(5)};
  float d = cloudDensity(km, ${COVER.toFixed(3)}, 3);
  return 1.0 - 0.42 * smoothstep(0.15, 0.75, d);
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
  const kx = (x + (-0.45 / 0.75) * CLOUD_H) / 1000 - WIND.x * time * (WIND.speed / 1000);
  const kz = (z + (-0.35 / 0.75) * CLOUD_H) / 1000 - WIND.z * time * (WIND.speed / 1000);
  // GLSL mat2(1.6, 1.2, -1.2, 1.6) * p = (1.6x - 1.2y, 1.2x + 1.6y)
  const d = smooth(1 - COVER - 0.06, 1 - COVER + 0.32, cloudFbm(kx * 0.55, kz * 0.55, 3));
  return 1 - 0.42 * smooth(0.15, 0.75, d);
}

export class Sky {
  constructor(scene, sunDir) {
    this.scene = scene;
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        top: { value: SKY_TOP.clone() },
        mid: { value: SKY_MID.clone() },
        horizon: { value: HORIZON.clone() },
        sunDir: { value: sunDir.clone().normalize() },
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir; uniform float uTime; uniform vec3 uCam; varying vec3 vDir;
        ${CLOUD_GLSL}
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -1.0, 1.0);
          float s = max(dot(d, sunDir), 0.0);
          vec3 c = mix(horizon, mid, smoothstep(0.0, 0.2, h));
          c = mix(c, top, smoothstep(0.2, 0.85, h));
          // brighter, warmer sky around the sun (forward scattering)
          c += vec3(0.32, 0.27, 0.18) * pow(s, 6.0) * (1.0 - smoothstep(0.0, 0.6, h) * 0.5);
          if (h < 0.0) c = horizon;
          // ---- clouds on a layer ${CLOUD_H} m above the rider
          if (h > 0.012) {
            float t = (${CLOUD_H.toFixed(1)}) / h;
            vec2 km = (uCam.xz + d.xz * t) / 1000.0 - vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * uTime * ${(WIND.speed / 1000).toFixed(5)};
            float far = clamp(t / 45000.0, 0.0, 1.0);
            int oct = far > 0.5 ? 3 : 5;
            float den = cloudDensity(km, ${COVER.toFixed(3)}, oct);
            if (den > 0.002) {
              // light: less cloud toward the sun = bright edge; thick = grey base
              float toward = cloudDensity(km + sunDir.xz * 0.18, ${COVER.toFixed(3)}, 3);
              float lit = clamp(0.62 + (den - toward) * 1.6, 0.25, 1.0);
              vec3 base = vec3(0.60, 0.65, 0.74);
              vec3 topc = vec3(1.0, 0.985, 0.955);
              vec3 cc = mix(base, topc, lit);
              cc += vec3(0.25, 0.2, 0.12) * pow(s, 10.0) * (1.0 - den);
              // far clouds melt into the haze of the horizon
              cc = mix(cc, horizon, far * 0.85);
              float a = clamp(den * 1.35, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, far));
              c = mix(c, cc, a);
            }
          }
          // the sun itself and its glow
          c += vec3(1.0, 0.93, 0.78) * (pow(s, 1400.0) * 4.0 + pow(s, 90.0) * 0.35);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.uniforms = mat.uniforms;
  }

  update(camera, time) {
    this.dome.position.copy(camera.position);
    this.uniforms.uTime.value = time;
    this.uniforms.uCam.value.copy(camera.position);
  }

  dispose() {
    this.scene.remove(this.dome);
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
