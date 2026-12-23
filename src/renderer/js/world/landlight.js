// How the materials of the landscape read its still shadows (see landshade.js,
// which draws them). One map holds two views of the landscape seen from the
// sun: a sharp one of what is in front of the eye, a wide one for the rest. A
// pixel reads it once; a plant once at each of its points.
import * as THREE from 'three';
import { SUN_DIR } from './light.js';

export const PART = 1024, PARTS = 3; // pixels of each part of the map; one is always being drawn
export const WIDE_DEPTH = 840; // (m) that the wide view is deep
const u = (value) => ({ value });
export const LAND = {
  on: false, // (this quality has them: said before any material is made)
  toSun: 1, // (which way the depth of the map goes)
  uniforms: {
    uLandMap: u(null),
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

const READ = (more) => `
float landRead(vec2 q, float z, float at) {
  return texture(uLandMap, vec3(at + q.x * ${(1 / PARTS).toFixed(9)}, q.y, clamp(z, 0.0, 1.0)));
}
float landLit(vec3 p, vec2 j, float n) {
  vec2 a = abs(p.xy - 0.5);
  // (from one view to the other: a grain, not a line)
  if (max(a.x, a.y) < 0.49 - 0.05 * n) return landRead(p.xy + j, p.z, uLandAt.x);
  p = p * uLandS + uLandO;
  p.z += ${more};
  a = abs(p.xy - 0.5);
  float e = max(a.x, a.y);
  return e > 0.49 ? 1.0 : mix(landRead(p.xy + j, p.z, uLandAt.y), 1.0, smoothstep(0.42, 0.488, e));
}
`;
const HEAD = 'uniform highp sampler2DShadow uLandMap;\nuniform vec3 uLandS, uLandO;\nuniform vec2 uLandAt;\n';
const SUN = `vec3(${SUN_DIR.x.toFixed(5)}, ${SUN_DIR.y.toFixed(5)}, ${SUN_DIR.z.toFixed(5)})`;

// What reads it, by the tag of its material: a plant at its points, the far
// land nowhere, all others at each pixel; and how many metres nearer to the sun
// they are taken in the two views (a crown is as deep as it is wide: its own
// picture is not a shadow on it). left: what the light that goes from leaf to
// leaf keeps. The ground is taken a little above itself and a house a little in
// front of its wall, more further on, where the map is coarser: the light does
// not pass under the walls, nor where two of them meet.
// (a tree knows how deep its crown is: treeOut, see trees3d.js)
const PLANTS = { tm0: ['treeOut', 0.4], tp: ['treeOut', 0.4], blade: [0.05, 0], g: [0.05, 0] };
const NONE = new Set(['far', 'farm']);
const BIAS = { st: [0.12, 0.4], post: [0.05, 0], frs: [0.15, 0.1] }, GROUND = new Set(['', 'near', 'tile', 'road-a', 'road-b', 'pave']);
export const landWay = (tag) => {
  if (!LAND.on || NONE.has(tag)) return null;
  const p = PLANTS[tag], [near, more] = p ? [p[0], 0] : GROUND.has(tag) ? [0, 0] : BIAS[tag] || [0.03, 0.1];
  return { point: !!p, up: GROUND.has(tag), near, left: p ? p[1] : 0, more: ((more / WIDE_DEPTH) * LAND.toSun).toFixed(6) };
};

// For a vertex shader that knows its place in the world (`at`): vLand, or the
// light itself.
export const landVertHead = (w) => (w.point ? HEAD + 'uniform mat4 uLandM;\n' + READ(w.more) : 'uniform mat4 uLandM;\nvarying vec3 vLand;\n');
export const landVert = (w, at, light, out) => {
  const off = out || (w.up ? 'vec3(0.0, 1.0, 0.0)' : ''), p = `(uLandM * vec4(${at} + ${SUN} * ${w.near.toFixed ? w.near.toFixed(3) : w.near}${off ? ` + ${off} * mix(${out ? '0.18' : '0.07'}, 0.3, smoothstep(25.0, 50.0, distance(${at}, cameraPosition)))` : ''}, 1.0)).xyz`;
  return w.point ? `${light} *= mix(${w.left.toFixed(2)}, 1.0, landLit(${p}, vec2(0.0), 0.0));` : `vLand = ${p};`;
};
// For a fragment shader: landSun(), 1 in the sun, 0 in the shade. Its edge is
// spread over a texel and a half by the pictures that are put together
// (uFine: see weather.js).
export const landFragHead = (w) => (w.point ? '' : HEAD + 'varying vec3 vLand;\n' + READ(w.more) + `float landSun() {
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFine.z, vec2(0.06711056, 0.00583715))));
  return landLit(vLand, (vec2(n, fract(n * 7.0)) - 0.5) * uFine.w * ${(1.5 / PART).toFixed(7)}, n);
}
`);

// The rider, at each of its points (see fuse.js): vLit; and how much of the sky's
// light he has where he is (see opensky.js).
export const RIDER_SKY = u(new THREE.Vector3(1, 1, 1));
export const riderU = () => ({ uRiderSky: RIDER_SKY, ...(LAND.on ? LAND.uniforms : null) });
export const riderV = () => (LAND.on ? HEAD + 'uniform mat4 uLandM;\nvarying float vLit;\n' + READ('0.0') : '');
export const riderAt = (at) => (LAND.on ? `vLit = landLit((uLandM * vec4(${at}, 1.0)).xyz, vec2(0.0), 0.0);` : '');
export const riderF = () => 'uniform vec3 uRiderSky;\n' + (LAND.on ? 'varying float vLit;\n' : '');
export const RIDER_END = '#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse *= uRiderSky;\n  reflectedLight.indirectSpecular *= uRiderSky;';
