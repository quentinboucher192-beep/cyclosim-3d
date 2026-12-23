// The light of the day, the same for everything that is drawn: where the sun
// is, how strong, the colours of the sky and what they leave in the shade.
// Real values, in the units of the scene: the sun lights a surface that faces
// it six times as much as the whole sky does.
import * as THREE from 'three';

const RAD = Math.PI / 180;
// (x: east, z: south; azimuth from the north, clockwise)
export const sunAt = (azimuth, height) => new THREE.Vector3(Math.sin(azimuth * RAD) * Math.cos(height * RAD), Math.sin(height * RAD), -Math.cos(azimuth * RAD) * Math.cos(height * RAD));

// A fine afternoon: the sun in the south-west, low enough to model the ground.
export const SUN_DIR = sunAt(238, 35);
export const SUN_E = 4.7;
export const SUN_COLOR = new THREE.Color().setRGB(1, 0.905, 0.765);
// what the sky and the land around give to a surface that faces up
export const SKY_E = 0.8;

// Colours of the sky (light it sends): overhead, half way up, at the horizon.
export const SKY_TOP = new THREE.Color().setRGB(0.045, 0.135, 0.4);
export const SKY_MID = new THREE.Color().setRGB(0.15, 0.31, 0.62);
export const HORIZON = new THREE.Color().setRGB(0.52, 0.64, 0.78);
const LAND = new THREE.Color().setRGB(0.15, 0.155, 0.085);

const v3 = (v) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
const c3 = (c) => `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;

// The sky without its clouds, in the direction d; the air far away takes the
// colour of the sky at the horizon, in the same direction: warm and bright
// toward the sun, blue on the other side.
export const skyGLSL = () => `
const vec3 SUN_AT = ${v3(SUN_DIR)};
vec3 airGlow(vec3 d) {
  float s = max(dot(d, SUN_AT), 0.0), s2 = s * s, s4 = s2 * s2;
  return vec3(1.0, 0.84, 0.6) * (0.1 * s2 + 0.22 * s4 * s2 + 0.35 * pow(s, 24.0));
}
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  float back = 0.5 - 0.5 * dot(normalize(d.xz + 1e-5), normalize(SUN_AT.xz));
  vec3 low = ${c3(HORIZON)} * mix(vec3(1.04, 1.0, 0.95), vec3(0.8, 0.92, 1.03), back);
  vec3 c = mix(low, ${c3(SKY_MID)}, 1.0 - exp(-h * 7.0));
  c = mix(c, ${c3(SKY_TOP)}, smoothstep(0.08, 0.95, h));
  return c + airGlow(d) * (1.0 - 0.55 * smoothstep(0.0, 0.5, h));
}`;

// The haze of the air. Blue light is scattered most: the shade of the
// mountains turns blue with the distance, light fades more slowly. Clear
// mountain air, two fifths of the colours gone at 10 km; much faster beyond
// 15 km, where the relief ends.
export function installAir() {
  THREE.ShaderChunk.fog_pars_vertex = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogDir;
#endif
`;
  THREE.ShaderChunk.fog_vertex = `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif
`;
  THREE.ShaderChunk.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogDir;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${skyGLSL()}
#endif
`;
  THREE.ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogX = fogDensity * vFogDepth, fogE = fogX * 1.18;
    fogE *= fogE;
    vec3 fogFactor = 1.0 - exp(-(fogX * vec3(0.78, 1.0, 1.4) + fogE * fogE));
  #else
    vec3 fogFactor = vec3(smoothstep(fogNear, fogFar, vFogDepth));
  #endif
  if (fogFactor.b > 0.004) {
    vec3 fogD = normalize(vFogDir);
    // (thin air is blue, thick air is as pale as the horizon)
    vec3 fogC = skyColor(vec3(fogD.x, 0.0, fogD.z)) * mix(vec3(0.62, 0.8, 1.0), vec3(1.0), smoothstep(0.1, 0.75, fogFactor.g));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, fogFactor);
  }
#endif
`;
}

// The same sky on this side, with its clouds on average and the land below:
// the light it gives in the shade, for every direction a surface can face.
export function skyLight(d, out) {
  const s = Math.max(0, d.dot(SUN_DIR)), glow = 0.1 * s * s + 0.22 * s ** 6;
  if (d.y < 0) {
    // (just under the horizon: the hills and the haze)
    const k = Math.min(1, -d.y * 5);
    return out.copy(HORIZON).multiplyScalar(0.55).lerp(LAND, k);
  }
  out.copy(HORIZON).lerp(SKY_MID, 1 - Math.exp(-d.y * 7));
  const t = Math.min(1, Math.max(0, (d.y - 0.08) / 0.87));
  out.lerp(SKY_TOP, t * t * (3 - 2 * t));
  out.lerp(CLOUD, 0.3);
  out.r += glow;
  out.g += glow * 0.84;
  out.b += glow * 0.6;
  return out;
}
const CLOUD = new THREE.Color().setRGB(0.72, 0.74, 0.77);

// How much light a surface gets from all around it, whichever way it faces:
// nine numbers per colour (spherical harmonics) stand for the whole sky.
function skyHarmonics() {
  const sh = new THREE.SphericalHarmonics3(), basis = new Array(9), d = new THREE.Vector3(), c = new THREE.Color(), N = 2000;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    skyLight(d, c);
    THREE.SphericalHarmonics3.getBasisAt(d, basis);
    for (let k = 0; k < 9; k++) {
      const w = (basis[k] * 4 * Math.PI) / N, v = sh.coefficients[k];
      v.x += c.r * w;
      v.y += c.g * w;
      v.z += c.b * w;
    }
  }
  const up = sh.getIrradianceAt(d.set(0, 1, 0), new THREE.Vector3());
  sh.scale(SKY_E / (0.2126 * up.x + 0.7152 * up.y + 0.0722 * up.z));
  for (const v of sh.coefficients) v.multiply(BALANCE);
  return sh.coefficients;
}
// (the shade on photographs of roads in the sun is half as blue as the sky is:
// the camera takes the rest back, as the eye does)
const BALANCE = new THREE.Vector3(1.06, 1, 0.86);

// What is left, in the shade, of the light on flat ground (each colour): the
// sky alone. sun: its strength now (a cloud may be passing).
let above = null;
export function shadeLeft(sun, out) {
  if (!above) {
    const sh = new THREE.SphericalHarmonics3();
    sh.coefficients = skyHarmonics();
    above = sh.getIrradianceAt(new THREE.Vector3(0, 1, 0), new THREE.Vector3());
  }
  const k = sun * SUN_DIR.y;
  return out.setRGB(above.x / (above.x + SUN_COLOR.r * k), above.y / (above.y + SUN_COLOR.g * k), above.z / (above.z + SUN_COLOR.b * k));
}

// The light of the sky: a hemisphere light that three.js sends to every
// material; its marked ground colour makes the shader use the whole sky.
export function makeSkyLight() {
  const l = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  l.groundColor.setRGB(-1, -1, -1);
  return l;
}

let lit = false;
export function installSkyLight() {
  if (lit) return;
  lit = true;
  const h = skyHarmonics().map(v3);
  const from = 'vec3 getHemisphereLightIrradiance(';
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin
    .replace(from, `vec3 skyIrradiance( vec3 n ) {
  return max( vec3( 0.0 ), ${h[0]} * 0.886227 + ${h[1]} * ( 1.023328 * n.y ) + ${h[2]} * ( 1.023328 * n.z ) + ${h[3]} * ( 1.023328 * n.x )
    + ${h[4]} * ( 0.858086 * n.x * n.y ) + ${h[5]} * ( 0.858086 * n.y * n.z ) + ${h[6]} * ( 0.743125 * n.z * n.z - 0.247708 )
    + ${h[7]} * ( 0.858086 * n.x * n.z ) + ${h[8]} * ( 0.429043 * ( n.x * n.x - n.y * n.y ) ) );
}
${from}`)
    .replace(/(getHemisphereLightIrradiance\([^{]*\{)/, '$1\n  if ( hemiLight.groundColor.r < 0.0 ) return hemiLight.skyColor * skyIrradiance( inverseTransformDirection( normal, viewMatrix ) );');
}
