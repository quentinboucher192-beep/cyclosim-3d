// The light of the day, the same for everything that is drawn: where the sun
// is, how strong, the colours of the sky and what they leave in the shade.
// Real values, in the units of the scene: the sun lights a surface that faces
// it six times as much as the whole sky does.
import * as THREE from 'three';

const RAD = Math.PI / 180;
// (x: east, z: south; azimuth from the north, clockwise)
export const sunAt = (azimuth, height) => new THREE.Vector3(Math.sin(azimuth * RAD) * Math.cos(height * RAD), Math.sin(height * RAD), -Math.cos(azimuth * RAD) * Math.cos(height * RAD));

// A fine afternoon: the sun in the south-west, low enough to model the ground. It is the
// light that every program supposes and that the far land is painted with: it never changes.
export const REF_DIR = Object.freeze(sunAt(238, 35).clone());
export const SUN_E = 4.7;
export const SUN_COLOR = new THREE.Color().setRGB(1, 0.905, 0.765);
// what the sky and the land around give to a surface that faces up
export const SKY_E = 0.8;

// The light of now (see day.js, which moves it): toward the sun, or the moon at night.
export const SUN_DIR = sunAt(238, 35);
const followers = [];
// what is worked out from the direction of the sun: now, and each time it changes
export function whenSun(f) {
  followers.push(f);
  f();
}
export const sunMoved = () => followers.forEach((f) => f());

// The same light for the programs: one block that all of them read, so that the hour can
// change during a ride without a single new program (day.js fills it, one for each screen).
export const DAY_GLSL = `
#ifndef DAY_BLOCK
#define DAY_BLOCK
layout(std140) uniform DayLight {
  highp vec4 dySun;    // toward what gives the light; w: how far it is from the afternoon (0 to 1)
  highp vec4 dySunC;   // its light; w: the lamps are on (0 to 1)
  highp vec4 dySee;    // toward what is seen of it in the sky; w: 1 when it is the moon
  highp vec4 dyLow;    // the sky at the horizon; w: the disc
  highp vec4 dyMid;    // half way up; w: the stars
  highp vec4 dyTop;    // overhead; w: how much of it the clouds cover
  highp vec4 dyGlow;   // around the sun; w: how blue the thin air is
  highp vec4 dyDark;   // the clouds: their base; w: how much of the sun they stop
  highp vec4 dyLit;    // and where the sun is on them
  highp vec4 dySunK;   // against the afternoon (1): the sun
  highp vec4 dySkyK;   // the light of the sky; w: it rains, by day (0 to 1)
  highp vec4 dyAllK;   // both, on flat ground
  highp vec4 dyLampP;  // the lamp of the bike: where it is; w: how strong
  highp vec4 dyLampD;  // where it shines
  highp vec4 dySh[9];  // the light of the whole sky, whichever way one faces
};
#define SUN_AT dySun.xyz
#endif
`;

// Colours of the sky (light it sends): overhead, half way up, at the horizon.
export const SKY_TOP = new THREE.Color().setRGB(0.045, 0.135, 0.4);
export const SKY_MID = new THREE.Color().setRGB(0.15, 0.31, 0.62);
export const HORIZON = new THREE.Color().setRGB(0.52, 0.64, 0.78);
const LAND = new THREE.Color().setRGB(0.15, 0.155, 0.085);
const CLOUD = new THREE.Color().setRGB(0.72, 0.74, 0.77);
// (the sky of the afternoon, for skyLight)
export const REF_SKY = { dir: REF_DIR, low: HORIZON, mid: SKY_MID, top: SKY_TOP, land: LAND, cloud: CLOUD, glow: new THREE.Color().setRGB(1, 0.84, 0.6), veil: 0.3 };

// The sky without its clouds, in the direction d; the air far away takes the
// colour of the sky at the horizon, in the same direction: warm and bright
// toward the sun, blue on the other side.
export const skyGLSL = () => `${DAY_GLSL}
vec3 airGlow(vec3 d) {
  float s = max(dot(d, dySee.xyz), 0.0), s2 = s * s, s4 = s2 * s2;
  return dyGlow.rgb * (0.1 * s2 + 0.22 * s4 * s2 + 0.35 * pow(s, 24.0));
}
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  float back = 0.5 - 0.5 * dot(normalize(d.xz + 1e-5), normalize(dySee.xz));
  vec3 low = dyLow.rgb * mix(vec3(1.04, 1.0, 0.95), vec3(0.8, 0.92, 1.03), back);
  vec3 c = mix(low, dyMid.rgb, 1.0 - exp(-h * 7.0));
  c = mix(c, dyTop.rgb, smoothstep(0.08, 0.95, h));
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
    vec3 fogC = skyColor(vec3(fogD.x, 0.0, fogD.z)) * mix(mix(vec3(0.9, 0.95, 1.0), vec3(0.62, 0.8, 1.0), dyGlow.w), vec3(1.0), smoothstep(0.1, 0.75, fogFactor.g));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogC, fogFactor);
  }
#endif
`;
}

// The same sky on this side, with its clouds on average and the land below:
// the light it gives in the shade, for every direction a surface can face.
export function skyLight(d, out, S = REF_SKY) {
  const s = Math.max(0, d.dot(S.dir)), glow = 0.1 * s * s + 0.22 * s ** 6;
  if (d.y < 0) {
    // (just under the horizon: the hills and the haze)
    const k = Math.min(1, -d.y * 5);
    return out.copy(S.low).multiplyScalar(0.55).lerp(S.land, k);
  }
  out.copy(S.low).lerp(S.mid, 1 - Math.exp(-d.y * 7));
  const t = Math.min(1, Math.max(0, (d.y - 0.08) / 0.87));
  out.lerp(S.top, t * t * (3 - 2 * t));
  out.lerp(S.cloud, S.veil);
  out.r += glow * S.glow.r;
  out.g += glow * S.glow.g;
  out.b += glow * S.glow.b;
  return out;
}

// How much light a surface gets from all around it, whichever way it faces:
// nine numbers per colour (spherical harmonics) stand for the whole sky.
let unit = 0; // (from these colours to the light of the scene: SKY_E in the afternoon)
export function skyHarmonics(S = REF_SKY, N = 2000) {
  const sh = new THREE.SphericalHarmonics3(), basis = new Array(9), d = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    skyLight(d, c, S);
    THREE.SphericalHarmonics3.getBasisAt(d, basis);
    for (let k = 0; k < 9; k++) {
      const w = (basis[k] * 4 * Math.PI) / N, v = sh.coefficients[k];
      v.x += c.r * w;
      v.y += c.g * w;
      v.z += c.b * w;
    }
  }
  if (S === REF_SKY) {
    const up = sh.getIrradianceAt(d.set(0, 1, 0), new THREE.Vector3());
    unit = SKY_E / (0.2126 * up.x + 0.7152 * up.y + 0.0722 * up.z);
  } else if (!unit) skyHarmonics();
  sh.scale(unit);
  for (const v of sh.coefficients) v.multiply(BALANCE);
  return sh.coefficients;
}
// (the shade on photographs of roads in the sun is half as blue as the sky is:
// the camera takes the rest back, as the eye does)
export const BALANCE = new THREE.Vector3(1.06, 1, 0.86);

// What is left, in the shade, of the light on flat ground (each colour): the
// sky alone. sun: its strength now (a cloud may be passing); of: another hour (its sky on
// flat ground, the height and the colour of its sun, see day.js), or the afternoon.
export function skyOver(coefficients, out = new THREE.Vector3()) {
  const sh = new THREE.SphericalHarmonics3();
  sh.coefficients = coefficients;
  return sh.getIrradianceAt(new THREE.Vector3(0, 1, 0), out);
}
let ref = null;
export const refLight = () => (ref = ref || { above: skyOver(skyHarmonics()), y: REF_DIR.y, color: SUN_COLOR });
export function shadeLeft(sun, out, of = refLight()) {
  const { above, color } = of, k = sun * of.y;
  return out.setRGB(above.x / (above.x + color.r * k), above.y / (above.y + color.g * k), above.z / (above.z + color.b * k));
}

// The light of the sky: a hemisphere light that three.js sends to every
// material; its marked ground colour makes the shader use the whole sky.
export function makeSkyLight() {
  const l = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  l.groundColor.setRGB(-1, -1, -1);
  return l;
}

// The lamp of the bike: a round beam, whiter in its middle, on all that takes the light.
// (Added to the light of the sky: the shadows of the sun do not stop it.)
const LAMP = `
#if defined(USE_FOG) && (defined(LAMBERT) || defined(STANDARD) || defined(PHONG))
if (dyLampP.w > 0.0) {
  vec3 lmP = cameraPosition + vFogDir - dyLampP.xyz;
  float lmL = max(length(lmP), 0.4), lmC = dot(lmP, dyLampD.xyz) / lmL;
  if (lmC > 0.4) {
    vec3 lmN = inverseTransformDirection(geometryNormal, viewMatrix);
    // (a surface seen edge on by the lamp still takes some of it: grass, gravel)
    float lmF = clamp(-dot(lmN, lmP) / lmL * 0.8 + 0.2, 0.0, 1.0);
    float lmB = 0.7 * smoothstep(0.955, 0.998, lmC) + 0.24 * smoothstep(0.8, 0.98, lmC) + 0.06 * smoothstep(0.4, 0.85, lmC);
    reflectedLight.indirectDiffuse += vec3(1.0, 0.93, 0.82) * (dyLampP.w * lmB * lmF * 220.0 / (40.0 + lmL * lmL)) * BRDF_Lambert(material.diffuseColor);
  }
  // (the red one at the back lights the road a little too)
  vec3 lmR = lmP + dyLampD.xyz * 0.95;
  float lmQ = dot(lmR, lmR);
  if (lmQ < 30.0) reflectedLight.indirectDiffuse += vec3(0.24, 0.006, 0.003) * dyLampP.w * smoothstep(-0.1, 0.8, -dot(lmR, dyLampD.xyz) / sqrt(lmQ + 1e-3)) * max(0.0, 1.0 / (0.35 + lmQ) - 0.033) * BRDF_Lambert(material.diffuseColor);
}
#endif
`;

let lit = false;
export function installSkyLight() {
  if (lit) return;
  lit = true;
  const h = Array.from({ length: 9 }, (_, i) => `dySh[${i}].xyz`);
  // (in every program, once)
  THREE.ShaderChunk.common += DAY_GLSL;
  const from = 'vec3 getHemisphereLightIrradiance(';
  THREE.ShaderChunk.aomap_fragment = LAMP + THREE.ShaderChunk.aomap_fragment;
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin
    .replace(from, `vec3 skyIrradiance( vec3 n ) {
  return max( vec3( 0.0 ), ${h[0]} * 0.886227 + ${h[1]} * ( 1.023328 * n.y ) + ${h[2]} * ( 1.023328 * n.z ) + ${h[3]} * ( 1.023328 * n.x )
    + ${h[4]} * ( 0.858086 * n.x * n.y ) + ${h[5]} * ( 0.858086 * n.y * n.z ) + ${h[6]} * ( 0.743125 * n.z * n.z - 0.247708 )
    + ${h[7]} * ( 0.858086 * n.x * n.z ) + ${h[8]} * ( 0.429043 * ( n.x * n.x - n.y * n.y ) ) );
}
${from}`)
    .replace(/(getHemisphereLightIrradiance\([^{]*\{)/, '$1\n  if ( hemiLight.groundColor.r < 0.0 ) return hemiLight.skyColor * skyIrradiance( inverseTransformDirection( normal, viewMatrix ) );');
}
