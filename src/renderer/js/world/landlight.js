// How the materials of the landscape read its still shadows (see landshade.js,
// which draws them). One map holds two views of the landscape seen from the
// sun: a sharp one of what is in front of the eye, a wide one for the rest. A
// wall reads it around each pixel, a plant once at each of its points. The
// ground, and the grass on it, read what was made of it once for all: how much
// of the sun gets to the ground, with edges as soft as those of the sun.
import * as THREE from 'three';
import { SUN_DIR } from './light.js';
import { shadeAt } from './shadows.js';

export const PART = 1024, PARTS = 3; // pixels of each part of the map; one is always being drawn
export const WIDE_DEPTH = 840; // (m) that the wide view is deep
const u = (value) => ({ value });
export const LAND = {
  on: false, // (this quality has them: said before any material is made)
  toSun: 1, // (which way the depth of the map goes)
  uniforms: {
    uLandMap: u(null),
    uLandSoft: u(null), // the sun on the ground (r) and on the roads (g: they pass over it)
    uLandM: u(new THREE.Matrix4()), // from the world to the sharp view (0 to 1)
    uLandS: u(new THREE.Vector3()), // and from there to the wide one
    uLandO: u(new THREE.Vector3(5, 5, 0.5)),
    uLandAt: u(new THREE.Vector2()), // where the two begin in the map
  },
};
// (nothing drawn yet: all in the sun)
export function noLand() {
  LAND.uniforms.uLandM.value.set(0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0, 0.5, 0, 0, 0, 1);
  LAND.uniforms.uLandS.value.set(0, 0, 0);
  LAND.uniforms.uLandO.value.set(5, 5, 0.5);
}

const TO = (1 / PARTS).toFixed(9);
// soft: the channel to read, or null; four: four readings, half a texel from
// the place (the edge is three texels wide, without steps and without grain)
const READ = (more, soft = null, four = false, name = 'landLit') => `
float ${name}(vec3 p, float n) {
  vec2 a = abs(p.xy - 0.5);
  float at = uLandAt.x, out1 = 0.0;
  // (from one view to the other: a grain, not a line)
  if (max(a.x, a.y) > 0.49 - 0.05 * n) {
    p = p * uLandS + uLandO;
    p.z += ${more};
    a = abs(p.xy - 0.5);
    out1 = smoothstep(0.42, 0.488, max(a.x, a.y));
    at = uLandAt.y;
    if (out1 >= 1.0) return 1.0;
  }
  ${soft ? `return mix(textureLod(uLandSoft, vec2(at + p.x * ${TO}, p.y), 0.0).${soft}, 1.0, out1);` : `vec3 q = vec3(at + p.x * ${TO}, p.y, clamp(p.z, 0.0, 1.0));${four ? `
  const vec3 d = vec3(${(0.5 / PART / PARTS).toFixed(9)}, ${(0.5 / PART).toFixed(9)}, 0.0), e = vec3(d.x, -d.y, 0.0);` : ''}
  return mix(${four ? `0.25 * (${['q + d', 'q - d', 'q + e', 'q - e'].map((at) => shadeAt('uLandMap', at)).join(' + ')})` : 'texture(uLandMap, q)'}, 1.0, out1);`}
}
`;
const HEAD = (soft = null) => `uniform ${soft ? 'sampler2D uLandSoft' : 'highp sampler2DShadow uLandMap'};\nuniform vec3 uLandS, uLandO;\nuniform vec2 uLandAt;\n`;
const SUN = `vec3(${SUN_DIR.x.toFixed(5)}, ${SUN_DIR.y.toFixed(5)}, ${SUN_DIR.z.toFixed(5)})`;

// What reads it, by the tag of its material: a plant at its points, the far
// land nowhere, all others at each pixel; and how many metres nearer to the sun
// they are taken in the two views (a crown is as deep as it is wide: its own
// picture is not a shadow on it). left: what the light that goes from leaf to
// leaf keeps. A house is taken a little in front of its wall, more further on,
// where the map is coarser: the light does not pass where two of them meet.
const PLANTS = { tm0: [4.5, 0.4], tm1: [4.5, 0.4], tp: [4.5, 0.4], blade: [0, 0], g: [0, 0] };
const NONE = new Set(['far', 'farm']);
const BIAS = { st: [0.12, 0.4], post: [0.05, 0], frs: [0.15, 0.1], rk: [0.03, 0.8] };
// (what lies on the ground, by its tag: where it reads the sun it gets)
export const GROUND = { '': 'r', near: 'r', tile: 'r', 'road-a': 'g', 'road-b': 'g', pave: 'g', blade: 'r', g: 'r' };
export const landWay = (tag) => {
  if (!LAND.on || NONE.has(tag)) return null;
  const p = PLANTS[tag], soft = GROUND[tag] || null, [near, more] = p ? [p[0], 0] : soft ? [0, 0] : BIAS[tag] || [0.03, 0.1];
  return { point: !!p, soft, strip: false, near, left: p ? p[1] : 0, more: ((more / WIDE_DEPTH) * LAND.toSun).toFixed(6) };
};

// For a vertex shader that knows its place in the world (`at`): vLand, or the
// light itself.
export const landVertHead = (w) => (w.point ? HEAD(w.soft) + 'uniform mat4 uLandM;\n' + READ(w.more, w.soft) : 'uniform mat4 uLandM;\nvarying vec3 vLand;\n');
// (is this place of the world in the sun? The map itself: see BEHIND in weather.js)
export const landAt = (w) => `#define SUN_AT
uniform highp sampler2DShadow uLandMap;
${READ(w.more, null, false, 'landMap')}
float sunAt(vec3 at) { return landMap((uLandM * vec4(at.x, at.y + 0.3, at.z, 1.0)).xyz, 0.0); }
`;
export const landVert = (w, at, light, out) => {
  const p = `(uLandM * vec4(${at} + ${SUN} * ${w.near.toFixed ? w.near.toFixed(3) : w.near}${out ? ` + ${out} * mix(0.18, 0.3, smoothstep(25.0, 50.0, distance(${at}, cameraPosition)))` : ''}, 1.0)).xyz`;
  // (a strip of grass has only its corners: each of them takes the sun of half a
  // strip around it, or the flecks of sun would jump from strip to strip)
  if (w.strip) return `if (high > 0.0) { vec3 m1 = ${p};
    float s1 = landLit(m1, 0.0), r1 = 0.5 * uBlade.y * length(vec3(uLandM[0].x, uLandM[1].x, uLandM[2].x));
    if (uBlade.y > 0.1) s1 = 0.2 * (s1 + landLit(m1 + vec3(r1, 0.0, 0.0), 0.0) + landLit(m1 - vec3(r1, 0.0, 0.0), 0.0) + landLit(m1 + vec3(0.0, r1, 0.0), 0.0) + landLit(m1 - vec3(0.0, r1, 0.0), 0.0));
    ${light} *= s1; }`;
  return w.point ? `${light} *= mix(${w.left.toFixed(2)}, 1.0, landLit(${p}, 0.0));` : `vLand = ${p};`;
};
// For a fragment shader: landSun(), 1 in the sun, 0 in the shade.
export const landFragHead = (w) => (w.point ? '' : HEAD(w.soft) + 'varying vec3 vLand;\n' + READ(w.more, w.soft, true) + `float landSun() {
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFine.z, vec2(0.06711056, 0.00583715))));
  return landLit(vLand, n);
}
`);

// The rider, at each of its points (see fuse.js): vLit; and how much of the sky's
// light he has where he is (see opensky.js).
export const RIDER_SKY = u(new THREE.Vector3(1, 1, 1));
export const riderU = () => ({ uRiderSky: RIDER_SKY, ...(LAND.on ? LAND.uniforms : null) });
export const riderV = () => (LAND.on ? HEAD() + 'uniform mat4 uLandM;\nvarying float vLit;\n' + READ('0.0') : '');
export const riderAt = (at) => (LAND.on ? `vLit = landLit((uLandM * vec4(${at}, 1.0)).xyz, 0.0);` : '');
export const riderF = () => 'uniform vec3 uRiderSky;\n' + (LAND.on ? 'varying float vLit;\n' : '');
export const RIDER_END = '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse *= uRiderSky;\n  reflectedLight.indirectSpecular *= uRiderSky;';
