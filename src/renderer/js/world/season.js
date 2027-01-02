// The seasons of the landscape. Summer is what everything was made in: then nothing here is
// used, no program and no picture is another one. The three others change the materials
// themselves, never the finished picture:
//   the trees near and far: their leaves (seasontrees.js) and the tint of each one (dressed);
//   the ground, the road, the land far away, the grass, the hedges and the window boxes: a few lines
//   more in their programs (seasoned), the same for the three, with other numbers (U).
import * as THREE from 'three';
import { cropOf } from './crops.js';
import { look, tintOf, kindOf, TREE } from './treepool.js';
import { seasonOf } from './seasons.js';

// id: what is shown. painted: the programs with the lines of the seasons
export const SEASON = { id: 'summer', painted: false };

const LUMA = [0.2126, 0.7152, 0.0722];
// (a colour as it changes another: its own lightness taken away)
const hue = (r, g, b) => {
  const l = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
  return [r / l, g / l, b / l];
};
// The crops of each season (crops.js): what stands in a field of the summer
const FIELDS = {
  autumn: { wheat: 'ploughed', maize: 'stubble', sunflower: 'stubble' },
  winter: { wheat: 'hay', maize: 'stubble', sunflower: 'ploughed', stubble: 'ploughed' },
  spring: { wheat: 'hay', maize: 'ploughed', sunflower: 'ploughed', stubble: 'ploughed' },
};
// grass: its hue, how much of it; light: how light it is. tired: how much of the green has gone dry.
// (inside: how much greener a tree in autumn is low down and inside its crown; bare: no window boxes
// in flower; hedge: how much of a hedge has turned, and its colour; fern: the same; road: leaves on it)
// leaves: that lie under the trees and beside the road, and their colour. bloom: more flowers in the
// meadows (1: none). vine: its leaves, against the summer. wood: the leafy trees far away, two hues
// (light with them) and how much.
const LOOK = {
  autumn: { grass: hue(0.122, 0.112, 0.043), much: 0.5, light: 1, tired: 0.4, leaves: 1, fallen: [0.185, 0.115, 0.046], bloom: 1, vine: [3.2, 1.05, 0.8], wood: [hue(0.165, 0.095, 0.034).map((v) => v * 1.05), hue(0.185, 0.15, 0.04).map((v) => v * 1.4)], turned: 0.72, inside: 1, bare: 0, hedge: [0.15, 0.125, 0.035, 0.4], fern: 0.8, road: 0.1 },
  winter: { grass: hue(0.12, 0.103, 0.056), much: 0.84, light: 0.9, tired: 0.62, leaves: 0.6, fallen: [0.12, 0.085, 0.052], inside: 0, bare: 1, hedge: [0.125, 0.083, 0.052, 0.85], fern: 1, road: 0.035, bloom: 1, vine: [1.1, 0.55, 1.5], wood: [hue(0.115, 0.095, 0.08).map((v) => v * 1.15), hue(0.135, 0.112, 0.093).map((v) => v * 1.4)], turned: 0.92 },
  spring: { grass: hue(0.083, 0.132, 0.031), much: 0.45, light: 1.08, tired: 0, leaves: 0, fallen: [0.12, 0.09, 0.05], inside: 0, bare: 0, hedge: [0.1, 0.15, 0.04, 0.25], fern: 0, road: 0, bloom: -0.34, vine: [1.2, 1.25, 1], wood: [hue(0.085, 0.12, 0.03).map((v) => v * 1.25), hue(0.11, 0.14, 0.035).map((v) => v * 1.6)], turned: 0.7 },
};
const U = {
  uSeasonG: { value: new THREE.Vector4(1, 1, 1, 0) },
  uSeasonA: { value: new THREE.Vector4() },
  uSeasonL: { value: new THREE.Vector3() },
  uSeasonV: { value: new THREE.Vector3(1, 1, 1) },
  uSeasonW: { value: [new THREE.Vector4(1, 1, 1, 0), new THREE.Vector4(1, 1, 1, 0)] },
  uSeasonH: { value: new THREE.Vector4() },
  uSeasonB: { value: new THREE.Vector4() },
  uSeasonF: { value: 0 },
};
// (the grass of the season, for the turf on the rocks: cliffs.js. Its program is the same in every season: w = 0, nothing of it, in summer)
export const SEASON_GRASS = { value: new THREE.Vector4(1, 1, 1, 0) };
// The numbers of a season, for all that is drawn with them.
export function setSeason(id) {
  SEASON.id = seasonOf(id);
  const L = LOOK[SEASON.id];
  if (!L) {
    SEASON_GRASS.value.set(1, 1, 1, 0);
    return;
  }
  U.uSeasonG.value.set(...L.grass, L.much).multiply({ x: L.light, y: L.light, z: L.light, w: 1 });
  SEASON_GRASS.value.copy(U.uSeasonG.value);
  U.uSeasonA.value.set(L.tired, L.leaves, L.bloom, L.inside);
  U.uSeasonH.value.set(...hue(...L.hedge), L.hedge[3]);
  U.uSeasonB.value.set(L.bare, L.fern, L.road, 0);
  U.uSeasonL.value.set(...L.fallen);
  U.uSeasonV.value.set(...L.vine);
  L.wood.forEach((w, i) => U.uSeasonW.value[i].set(...w, L.turned));
  // (the crop that stands in the place of each: four bits for each one)
  const fields = [0, 1, 2, 3, 4, 5, 6, 7];
  for (const [from, to] of Object.entries(FIELDS[SEASON.id])) fields[cropOf(from)] = cropOf(to);
  U.uSeasonF.value = fields.reduce((a, c, i) => a + c * 16 ** i, 0);
}

// ------------------------------------------------- the lines of the programs ---
const HEAD = `uniform vec4 uSeasonG, uSeasonA, uSeasonH, uSeasonB, uSeasonW[2];
uniform vec3 uSeasonL, uSeasonV;
uniform highp uint uSeasonF;
// (a straight step: from a, 1/k further)
#define SEASON_UP(a, k, x) clamp((x) * (k) - (a) * (k), 0.0, 1.0)
`;
const put = (src, from, to) => {
  if (!src.includes(from)) console.warn('season:', from.slice(0, 60));
  return src.replace(from, to);
};
// (flowers: more of them, or none)
const blooming = (src) => src.replace('smoothstep(0.34, 0.85, a)', 'smoothstep(0.34 + uSeasonA.z, 0.85 + uSeasonA.z, a)');
const CHANGE = {
  // ground.js and land.js
  ground(fs) {
    fs = put(fs, '  // --- how much of each ---', `  // --- the season: what is green, or was; the soil, the rock and the roads keep their colour ---
  {
    gdMacro = mix(gdMacro, gdL * uSeasonG.rgb, uSeasonG.w * clamp(green + 0.75 * straw, 0.0, 1.0));
    // (dry grass where there is some already: no other photo to read)
    float dry1 = uSeasonA.x * green * SEASON_UP(0.24, 2.2, n1.g * 0.55 + n0.b * 0.45) * SEASON_UP(0.1, 10.0, straw);
    green -= dry1;
    straw += dry1;
  }
  // --- how much of each ---`);
    fs = put(fs, '  wNeedles *= 1.0 - 0.7 * wMoss;', `  wNeedles *= 1.0 - 0.7 * wMoss;
  float loose1 = 0.0; // (leaves that the wind brought out of the woods)
  {
    // (leaves: under the trees and around them, and against the edge of the road, where the wind and the
    // wheels bring them, in drifts; fewer among the last trees)
    float edge1 = SEASON_UP(-1.6, 0.75, -e - n1.r * 1.6 + 0.8) * SEASON_UP(0.315, 7.0, n2.r * 0.5 + n1.b * 0.3 + n0.r * 0.2);
    float fall1 = uSeasonA.y * max(max(0.9 * woods, 0.8 * SEASON_UP(0.035, 6.6, rim)) * SEASON_UP(0.32, 5.5, n0.r * 0.55 + n1.g * 0.45), 0.95 * edge1) * (1.0 - paved) * (1.0 - 0.75 * needle);
    // (the leaves in the place of the grass, not over it: one photo for another)
    fall1 *= SEASON_UP(0.25, 12.0, fall1);
    float bare1 = 1.0 - SEASON_UP(0.35, 11.0, fall1);
    loose1 = max(0.0, fall1 - wLeaves) * (1.0 - SEASON_UP(0.25, 3.0, woods));
    wLeaves = max(wLeaves, fall1);
    wGrass *= bare1;
    wDry *= bare1;
    wSprout *= bare1;
    wMoss *= bare1;
    wSoil *= bare1;
    gdMacro = mix(gdMacro, uSeasonL * (0.7 + 0.6 * n0.g), 0.85 * max(fall1, 0.5 * wLeaves * uSeasonA.y));
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }`);
    fs = put(fs, 'int crop = int(ld.r * 255.0 + 0.5) - 1;', 'int crop = int(ld.r * 255.0 + 0.5) - 1;\n    if (crop >= 0) crop = int((uSeasonF >> uint(4 * (crop & 7))) & 15u);');
    fs = put(fs, 'ldPlant = LD_C[crop];', `ldPlant = LD_C[crop] * (crop == ${cropOf('vine')} ? uSeasonV : vec3(1.0));`);
    // (no grass stands behind the edge of the road in winter: it would come through the snow)
    fs = put(fs, 'float uncut = (1.0 - paved)', 'float uncut = (1.0 - uSeasonB.x) * (1.0 - paved)');
    // (the edge of the road in winter: as it was)
    fs = put(fs, 'float turf1 = ', 'float turf1 = (1.0 - uSeasonB.x) * ');
    // (no fern, no plant of the woods where only the wind brought leaves: blades.js)
    fs = put(fs, 'gdLitter = (wLeaves + 0.2 * wNeedles)', 'gdLitter = (max(0.0, wLeaves - loose1) + 0.2 * wNeedles)');
    // (and the hue of the grass itself, laid over it)
    fs = put(fs, '  gc = mix(gc, dot(gc, GD_LUMA) * vec3(1.13, 0.98, 0.82),', '  gc = mix(gc, dot(gc, GD_LUMA) * uSeasonG.rgb, 0.7 * uSeasonG.w * clamp(wGrass + wDry + 0.6 * wSprout, 0.0, 1.0) * (1.0 - wSnow));\n  gc = mix(gc, dot(gc, GD_LUMA) * vec3(1.13, 0.98, 0.82),');
    return CHANGE.woods(blooming(fs));
  },
  // the forests from afar, in farland.js: two trees in three have leaves in the valleys, one in three under
  // the last pastures (larches). (t.w: the tint of each tree, the firs first)
  woods(fs) {
    if (!fs.includes('vec3 woodColour(')) return fs;
    fs = put(fs, '// The colour of the trees, on the colour of the land', `float sHigh = 0.0;
vec3 sWood(vec3 c, float tint) {
  float leafy = uSeasonW[0].w * SEASON_UP(0.315, 7.5, tint) * (1.0 - 0.5 * SEASON_UP(900.0, 0.002, sHigh));
  return mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * mix(uSeasonW[0].rgb, uSeasonW[1].rgb, SEASON_UP(0.53, 3.4, tint)), leafy);
}
// The colour of the trees, on the colour of the land`);
    fs = put(fs, 'return c * mix(sky, 0.3 * sky + 0.78 * t.x * (0.45 + 0.92 * t.z), lit) * mix(', 'return sWood(c, t.w) * mix(sky, 0.3 * sky + 0.78 * t.x * (0.45 + 0.92 * t.z), lit) * mix(');
    return fs.replace('float wood = clamp(land.a * 2.0 - 1.0, 0.0, 1.0) * smoothstep(195.0', 'sHigh = P.y;\n    float wood = clamp(land.a * 2.0 - 1.0, 0.0, 1.0) * smoothstep(195.0');
  },
  // the land far away: its meadows as those of the ground
  land(fs) {
    fs = put(fs, '  // is it in the sun: how bright it is, for what it is', `  sHigh = vPos.y;
  {
    float g1 = c.g / max(c.r, 1e-3), k1 = smoothstep(0.86, 1.02, g1) * smoothstep(0.92, 0.7, c.b / max(c.g, 1e-3)) * (1.0 - wood) * (1.0 - rock);
    c = land.rgb = mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * uSeasonG.rgb, uSeasonG.w * k1);
  }
  // is it in the sun: how bright it is, for what it is`);
    return CHANGE.woods(fs);
  },
};
// The leaves on the asphalt: a few everywhere, more along its edge
const road = (fs) => put(put(fs, 'if (held > 0.0 && er > -0.95) {', 'if (held > 0.0 && er > -0.95 || uSeasonB.z > 0.0) {'),
  'c = lpLeaves(c, p, held * smoothstep(-0.55, -0.02, lap) * smoothstep(0.4, 0.62, g2.a), foot);',
  'c = lpLeaves(c, p, max(held * smoothstep(-0.55, -0.02, lap) * smoothstep(0.4, 0.62, g2.a), uSeasonB.z * (1.0 + 23.0 * smoothstep(-1.3, -0.25, er) * smoothstep(0.32, 0.55, g2.a))), foot);')
  .replace('mix(vec3(0.08, 0.058, 0.032), vec3(0.165, 0.13, 0.055), g)', 'mix(vec3(0.08, 0.058, 0.032), uSeasonL, g)');
// The hedges: privet turns (and keeps its dry leaves, as hornbeam and beech do), laurel only dulls. (vBand.y: street.js)
const street = (fs) => put(fs, 'diffuseColor.rgb = st.rgb * vTint.rgb * (2.0 * vTint.a);', `diffuseColor.rgb = st.rgb * vTint.rgb * (2.0 * vTint.a);
  // (in winter no flower is left on a bush, in a pot: blossom() in street.js, one line of the picture)
  if (uSeasonB.x > 0.5 && abs(vBand.y * 2048.0 - 1916.58) < 0.03 && fwidth(vBand.y) < 1e-6) discard;
  { float row1 = vBand.y * 2048.0, leaf1 = smoothstep(0.98, 1.12, st.g / max(st.r, 1e-3)), l1 = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    bool turns1 = row1 > 352.0 && row1 < 704.0 || row1 > 1336.0 && row1 < 1392.0;
    if (row1 < 704.0 || row1 > 1280.0 && row1 < 1480.0) diffuseColor.rgb = mix(diffuseColor.rgb, l1 * (turns1 ? uSeasonH.rgb * (1.0 - 0.42 * uSeasonB.x) : vec3(0.92, 1.03, 0.72) * (1.0 - 0.18 * uSeasonB.x)), leaf1 * (turns1 ? uSeasonH.w : 0.55 * uSeasonB.x)); }`);
// The window boxes without their flowers (3, 6: fronts.js)
const boxes = (fs) => put(fs, 'float frFill(vec2 m, vec2 px, float kind, inout vec3 col) {', 'float frFill(vec2 m, vec2 px, float kind, inout vec3 col) {\n  if (uSeasonB.x > 0.5 && (kind > 2.5 && kind < 3.5 || kind > 5.5 && kind < 6.5)) return 0.0;');
// The plants of the ground: ferns go brown, the last flowers with them
const grass = (vs) => put(put(put(blooming(vs), 'aMore.z > 0.985 - 0.5 * bm.x', 'aMore.z > 0.985 - 0.5 * bm.x + max(uSeasonA.z, 0.0)'), 'aMore.w > 0.96 - 0.6 * bm.x', 'aMore.w > 0.96 - 0.6 * bm.x + max(uSeasonA.z, 0.0)'),
  '  vThrough = dead1 ?', '  if (fern1) vBlade = mix(vBlade, dot(vBlade, vec3(0.2126, 0.7152, 0.0722)) * mix(vec3(1.62, 0.89, 0.46), vec3(1.05, 0.78, 0.52), uSeasonB.x), uSeasonB.y);\n  if (!field && !fern1 && !dead1) vBlade = mix(vBlade, dot(vBlade, vec3(0.2126, 0.7152, 0.0722)) * uSeasonG.rgb, 0.7 * uSeasonG.w);\n  if (!field) vBlade = mix(vBlade, soil * 1.05, 0.85 * uSeasonA.y * smoothstep(1.1, 1.36, soil.r / max(soil.g, 1e-3)));\n  vThrough = dead1 ?');
// A tree in autumn turns from its top and from its outside: greener low down and inside (y: m from its foot; open: 1 outside)
// more: other lines at the end
const turning = (vs, tint, y, open, more = '') => {
  const i = vs.lastIndexOf('}');
  return `${vs.slice(0, i)}  { vec3 c1 = ${tint};
    float k1 = uSeasonA.w * smoothstep(0.98, 1.25, c1.r / max(c1.g, 1e-3)) * clamp(0.62 * (1.0 - smoothstep(2.0, 10.0, ${y})) + 0.6 * (1.0 - ${open}), 0.0, 0.85);
    ${tint} = mix(c1, min(c1, vec3(0.42, 0.47, 0.72)), k1);${more} }
${vs.slice(i)}`;
};
// (a bare crown lets the light in: no leaf shades its twigs. The bare trees: their tint is 1)
const BARE = '\n    if (uSeasonB.x > 0.5 && min(c1.r, min(c1.g, c1.b)) > 0.97) { vLit.x = mix(vLit.x, 1.0, 0.5); vTree.x = mix(vTree.x, 1.0, 0.5); vColor.rgb *= 1.12; }';
const POINTS = { grass, mesh: (vs) => turning(vs, 'vColor.rgb', 'position.y', '_tree.x', BARE), picture: (vs) => turning(vs, 'vTreeTint', 'uOutline[treePoint].y', '0.85') };
// The bare twigs (in winter: twig1). Each size of their picture has its own lines, one texel wide, down to the
// last that is drawn (LAST, see seasontrees.js): what is read is the one whose texels are nearly as large as a
// pixel. In a finer one the lines pass between the pixels and are dots, a smaller one is a pale film. The cut
// (EDGE_GLSL in trees3d.js) stays the same from one picture to the next: lower for the detailed meshes (uDetail),
// higher for the pictures that are near, more so in low (tFine.w: 1). (Bare trees: their tint is 1.) Round and thin, they have a side in the sun wherever
// they are in the crown, that lets the sky in
// (twig2: not the trunk nor the thick branches, that fill their pixels).
const twigs = (fs, is) => {
  fs = put(fs, 'float tBake;    // the sun without it', 'float tBake;    // the sun without it\nfloat twig1 = 0.0, twig2 = 0.0;');
  fs = put(fs, is[0], `${is[0]}\n  twig1 = uSeasonB.x * ${is[1]};\n  twig2 = twig1${is[2]};`);
  fs = put(fs, 'saturate((nl + w) / (1.0 + w))', 'mix(saturate((nl + w) / (1.0 + w)), 0.42, 0.75 * twig2)');
  fs = put(fs, '  tSky = mix(mix(0.24, 0.33, tLeaf), 1.0, tOpen);', '  tOpen = mix(tOpen, 1.0, 0.5 * twig2);\n  tSky = mix(mix(0.24, 0.33, tLeaf), 1.0, tOpen);');
  fs = put(fs, '    if (diffuseColor.a * mix(1.0, tShow, tSoft) <', `    float cut1 = (0.18 + 0.58 * h) / tDense;
    if (twig1 > 0.5) cut1 = ${is[3]} / tDense;
    if (diffuseColor.a * mix(1.0, tShow, tSoft) <`);
  for (const [from, to] of is[4]) fs = put(fs, from, to);
  // (what has turned is golden in the sun as it is: only what is green is less yellow there)
  fs = put(fs, 'mix(vec3(1.0), vec3(0.81, 0.86, 1.08), seen)', 'mix(vec3(1.0), vec3(0.81, 0.86, 1.08), seen * max(0.0, 1.0 - 2.0 * uSeasonA.y))');
  return put(fs, 'mix(tCut, (0.18 + 0.58 * h) / tDense, tSoft)', 'mix(tCut, cut1, tSoft)');
};
const LAST = { cards: '3.0', far: '4.0' };
const TWIGS = {
  mesh: ['  tThin = leafThin(tCard.rgb);', 'tLeaf * (1.0 - smoothstep(-0.02, 0.1, (tCard.g - tCard.r) / max(tCard.g, 1e-3)))', '', '(uDetail > 0.5 ? 0.32 : 0.47)', [
    ['vec4 tCard = tLeaves(map, vMapUv);', `vec2 dx1 = dFdx(vMapUv), dy1 = dFdy(vMapUv);
  float long1 = sqrt(max(dot(dx1, dx1), dot(dy1, dy1))), size1 = log2(max(max(abs(dx1.x * dy1.y - dx1.y * dy1.x) / max(long1, 1e-9), long1 * 0.5) * 2048.0 * tFine.x, 1.0));
  vec4 tCard = texture(map, vMapUv, uSamples > 1.5 ? -0.5 : tFine.y + step(0.5, uSeasonB.x) * step(1.05, vColor.g) * clamp(${LAST.cards} - size1, -1.0, 1.0));`],
  ]],
  picture: ['  tThin = leafThin(diffuseColor.rgb);', '(1.0 - tLeaf)', ' * (1.0 - 0.8 * smoothstep(0.5, 0.95, diffuseColor.a))', 'mix(tFine.w == 1.0 ? 0.62 : 0.55, 0.38, smoothstep(0.8, 2.2, log2(max(tPixel, 1.0))))', [
    ['vec4 sampledDiffuseColor = texture2D(map,', `vec2 dx1 = dFdx(vMapUv) * vec2(3072.0, 2048.0), dy1 = dFdy(vMapUv) * vec2(3072.0, 2048.0);
  float size1 = log2(max(sqrt(max(dot(dx1, dx1), dot(dy1, dy1))) * tFine.x, 1.0));
  vec4 sampledDiffuseColor = texture(map,`],
    ['(0.15 + 0.85 * vWindK));', `(0.15 + 0.85 * vWindK), tFine.y + step(0.5, uSeasonB.x) * step(0.99, vTreeTint.g) * clamp(${LAST.far} - size1, -1.0, 0.75));`],
    // (a larch without its needles does not hold the snow as they do)
    ['vPine > 0.5', 'vPine > 0.5 && vPine + uSeasonB.x < 3.0'],
    // (fewer leaves: not on a bare tree, whose twigs would be cut in pieces)
    ['diffuseColor.a - vThin.x *', 'diffuseColor.a - (1.0 - step(0.5, uSeasonB.x) * step(0.99, vTreeTint.g)) * vThin.x *'],
  ]],
};
Object.assign(CHANGE, { road, street, boxes });
const live = new Set();
// A material of the ground (kind: of CHANGE or of POINTS), the same in summer. To call last.
export function seasoned(m, kind) {
  const write = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    write.call(m, sh, r);
    // (in summer too, though nothing reads them there: a material that comes back to a program it had
    // keeps the uniforms of the last one that was written)
    Object.assign(sh.uniforms, U);
    if (!SEASON.painted) return;
    if (POINTS[kind]) sh.vertexShader = HEAD + POINTS[kind](sh.vertexShader);
    if (TWIGS[kind]) sh.fragmentShader = HEAD + twigs(sh.fragmentShader, TWIGS[kind]);
    if (CHANGE[kind]) sh.fragmentShader = HEAD + CHANGE[kind](sh.fragmentShader);
  };
  m.customProgramCacheKey = () => key.call(m) + (SEASON.painted ? '|s' : '');
  m.userData.season = kind;
  live.add(m);
  m.addEventListener('dispose', () => live.delete(m));
  return m;
}
// Their programs with the lines of the seasons, or without. ask(): meanwhile asks for some of them only
export function painted(on, ask = null) {
  const was = SEASON.painted;
  SEASON.painted = on;
  if (ask) {
    ask();
    SEASON.painted = was;
  } else if (on !== was) for (const m of live) m.needsUpdate = true;
}

// ------------------------------------------------------------- the trees ---
// The kinds of trees3d.js: their second picture (+ 6) is the same tree from its right side. Out of
// the summer that of the spruce is a larch, and in spring that of the hornbeam is in blossom.
const SPRUCE = 0, PINE = 1, OAK = 2, BIRCH = 3, HORNBEAM = 4, SIDE = 6;
export const LARCH = SPRUCE + SIDE, BLOSSOM = HORNBEAM + SIDE;
const FIRS = [0.82, 0.85, 0.68]; // (NEEDLES in trees3d.js)
const fract = (x) => x - Math.floor(x);
const T = new THREE.Color();
// The colours of autumn, from the first to the last (linear), on a leaf of the pictures (LEAF)
const LEAF = [0.205, 0.255, 0.042], NEEDLE = [0.235, 0.262, 0.045];
const AUTUMN = {
  [OAK]: [[0.07, 0.1, 0.03], [0.078, 0.105, 0.031], [0.105, 0.112, 0.033], [0.145, 0.112, 0.036], [0.155, 0.092, 0.034], [0.118, 0.066, 0.032]],
  [BIRCH]: [[0.085, 0.11, 0.032], [0.118, 0.12, 0.035], [0.162, 0.13, 0.038], [0.18, 0.13, 0.04], [0.16, 0.106, 0.038]],
  [HORNBEAM]: [[0.074, 0.1, 0.031], [0.09, 0.108, 0.032], [0.13, 0.118, 0.036], [0.155, 0.105, 0.036], [0.135, 0.066, 0.033]],
};
const along = (list, t, k) => {
  const x = Math.max(0, Math.min(0.9999, t)) * (list.length - 1), i = Math.floor(x);
  return list[i][k] + (list[i + 1][k] - list[i][k]) * (x - i);
};
// (0 to 1, in patches of a hundred metres: the trees of a kind stand together, and turn together)
const patch = (x, z) => 0.5 + 0.25 * (Math.sin(x * 0.021 + 1.7 * Math.sin(z * 0.013)) + Math.sin(z * 0.026 + 1.3 * Math.sin(x * 0.017 + 2)));

function dress(v, x, y, z) {
  const k = kindOf(v), k0 = k % SIDE, r = fract(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453), r2 = fract(r * 97.31), id = SEASON.id;
  if (k0 > HORNBEAM || (k0 === PINE && id !== 'winter')) return v; // (box: always the same)
  tintOf(v, T);
  if (k0 === PINE) return look(k, T.r * 0.8, T.g * 0.88, T.b); // (its needles are duller and bluer in the cold)
  const old = Math.sqrt(Math.max(0.5, Math.min(1.5, 0.3 * T.r + 0.6 * T.g + 0.1 * T.b)));
  if (k0 === SPRUCE) {
    // (larches: high up, in groups, more and more toward the last trees)
    const high = Math.max(0, Math.min(1, (y - 1250) / 550)) * 0.72;
    if (r2 >= high * (0.25 + 1.4 * patch(x + 900, z))) return k === LARCH ? v - SIDE : v;
    const lift = old * (0.85 + 0.3 * r);
    if (id === 'winter') return look(LARCH, 1 / FIRS[0], 1 / FIRS[1], 1 / FIRS[2]);
    if (id === 'spring') return look(LARCH, lift / FIRS[0], lift / FIRS[1], lift / FIRS[2]);
    const c = [0.235 - 0.045 * r, 0.158 - 0.028 * r + 0.025 * fract(r * 13.7), 0.042];
    return look(LARCH, (c[0] / NEEDLE[0] / FIRS[0]) * lift, (c[1] / NEEDLE[1] / FIRS[1]) * lift, (c[2] / NEEDLE[2] / FIRS[2]) * lift);
  }
  if (id === 'winter') return look(k, 1, 1, 1);
  if (id === 'spring') {
    // (tender green, the birch first; and the hedges in blossom, with a wild cherry here and there among the oaks)
    if (k0 === OAK && y < 900 && r2 > 0.9) return look(BLOSSOM, 0.98, 0.98, 0.96);
    if (k0 === HORNBEAM) {
      if (y < 1200 && r2 < 0.3 + 0.4 * patch(x, z + 400)) return look(BLOSSOM, 0.95, 0.98, 0.95);
      return look(HORNBEAM, T.r * 1.28, T.g * 1.27, T.b * 0.95);
    }
    const early = k0 === BIRCH ? 1.36 : 1.18 + 0.16 * r;
    return look(k, T.r * (early + 0.1 * r2), T.g * early, T.b * 0.88);
  }
  // (sooner higher up; each tree by itself, a little like those around it)
  const at = 0.5 * r + 0.34 * patch(x, z) + 0.16 * r2 * r2 + Math.max(0, Math.min(0.2, (y - 500) / 4000)), list = AUTUMN[k0], lift = old * (0.86 + 0.28 * fract(r * 31.7));
  return look(k, (along(list, at, 0) / LEAF[0]) * lift, (along(list, at, 1) / LEAF[1]) * lift, (along(list, at, 2) / LEAF[2]) * lift);
}
// The trees of a tile (packTrees) as they are in this season; what they are in summer is kept beside.
export function dressed(t) {
  if (SEASON.id === 'summer' && !t.summer) return t;
  const { data, n } = t, summer = t.summer || Float32Array.from({ length: n }, (_, i) => data[i * TREE + 5]);
  for (let i = 0, o = 0; i < n; i++, o += TREE) data[o + 5] = SEASON.id === 'summer' ? summer[i] : dress(summer[i], data[o] + t.cx, data[o + 1], data[o + 2] + t.cz);
  t.summer = SEASON.id === 'summer' ? null : summer;
  return t;
}
