// The seasons of the landscape. Summer is what everything was made in: then nothing here is
// used, no program and no picture is another one. The three others change the materials
// themselves, never the finished picture:
//   the trees near and far: their leaves (seasontrees.js) and the tint of each one (dressed);
//   the ground, the land far away and the grass: a few lines more in their programs (seasoned),
//   the same for the three, with other numbers (U).
import * as THREE from 'three';
import { cropOf } from './crops.js';
import { look, tintOf, kindOf, TREE } from './treepool.js';

export const SEASONS = [
  { id: 'summer', name: 'Été' },
  { id: 'autumn', name: 'Automne' },
  { id: 'winter', name: 'Hiver' },
  { id: 'spring', name: 'Printemps' },
];
export const seasonOf = (id) => (SEASONS.some((s) => s.id === id) ? id : 'summer');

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
// leaves: that lie under the trees and beside the road, and their colour. bloom: more flowers in the
// meadows (1: none). vine: its leaves, against the summer. wood: the leafy trees far away, two hues
// (light with them) and how much.
const LOOK = {
  autumn: { grass: hue(0.122, 0.112, 0.043), much: 0.5, light: 1, tired: 0.4, leaves: 0.8, fallen: [0.2, 0.118, 0.04], bloom: 1, vine: [3.2, 1.05, 0.8], wood: [hue(0.2, 0.09, 0.024).map((v) => v * 1.25), hue(0.25, 0.185, 0.035).map((v) => v * 1.9)], turned: 0.9 },
  winter: { grass: hue(0.12, 0.103, 0.056), much: 0.72, light: 0.98, tired: 0.62, leaves: 0.45, fallen: [0.125, 0.09, 0.058], bloom: 1, vine: [1.1, 0.55, 1.5], wood: [hue(0.115, 0.095, 0.08).map((v) => v * 1.15), hue(0.135, 0.112, 0.093).map((v) => v * 1.4)], turned: 0.92 },
  spring: { grass: hue(0.083, 0.132, 0.031), much: 0.45, light: 1.08, tired: 0, leaves: 0, fallen: [0.12, 0.09, 0.05], bloom: -0.34, vine: [1.2, 1.25, 1], wood: [hue(0.085, 0.12, 0.03).map((v) => v * 1.25), hue(0.11, 0.14, 0.035).map((v) => v * 1.6)], turned: 0.7 },
};
const U = {
  uSeasonG: { value: new THREE.Vector4(1, 1, 1, 0) },
  uSeasonA: { value: new THREE.Vector4() },
  uSeasonL: { value: new THREE.Vector3() },
  uSeasonV: { value: new THREE.Vector3(1, 1, 1) },
  uSeasonW: { value: [new THREE.Vector4(1, 1, 1, 0), new THREE.Vector4(1, 1, 1, 0)] },
  uSeasonF: { value: new Float32Array(8) },
};
// The numbers of a season, for all that is drawn with them.
export function setSeason(id) {
  SEASON.id = seasonOf(id);
  const L = LOOK[SEASON.id];
  if (!L) return;
  U.uSeasonG.value.set(...L.grass, L.much).multiply({ x: L.light, y: L.light, z: L.light, w: 1 });
  U.uSeasonA.value.set(L.tired, L.leaves, L.bloom, 0);
  U.uSeasonL.value.set(...L.fallen);
  U.uSeasonV.value.set(...L.vine);
  L.wood.forEach((w, i) => U.uSeasonW.value[i].set(...w, L.turned));
  U.uSeasonF.value.forEach((_, i, a) => (a[i] = i));
  for (const [from, to] of Object.entries(FIELDS[SEASON.id])) U.uSeasonF.value[cropOf(from)] = cropOf(to);
}

// ------------------------------------------------- the lines of the programs ---
const HEAD = `uniform vec4 uSeasonG, uSeasonA, uSeasonW[2];
uniform vec3 uSeasonL, uSeasonV;
uniform float uSeasonF[8];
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
    float dry1 = uSeasonA.x * green * smoothstep(0.2, 0.75, n1.g * 0.55 + n0.b * 0.45);
    green -= dry1;
    straw += dry1;
    // (leaves: under the trees and as far as the wind took them, along the edge of the road most)
    float fall1 = uSeasonA.y * max(woods, max(smoothstep(0.02, 0.25, rim), rural * (0.62 - 0.4 * smoothstep(0.5, 2.6, e)) * smoothstep(0.42, 0.62, n2.r + 0.5 * (n1.b - 0.5))) * smoothstep(0.34, 0.56, n0.r * 0.6 + n1.g * 0.4)) * (1.0 - paved);
    gdMacro = mix(gdMacro, uSeasonL * (0.75 + 0.5 * n0.g), 0.85 * fall1);
    litter = max(litter, fall1);
    gdL = max(dot(gdMacro, GD_LUMA), 0.004);
  }
  // --- how much of each ---`);
    fs = put(fs, 'int crop = int(ld.r * 255.0 + 0.5) - 1;', 'int crop = int(ld.r * 255.0 + 0.5) - 1;\n    if (crop >= 0) crop = int(uSeasonF[crop & 7] + 0.5);');
    fs = put(fs, 'ldPlant = LD_C[crop];', `ldPlant = LD_C[crop] * (crop == ${cropOf('vine')} ? uSeasonV : vec3(1.0));`);
    return CHANGE.woods(blooming(fs));
  },
  // the forests from afar, in farland.js: two trees in three have leaves in the valleys, one in ten under
  // the last pastures. (t.w: the tint of each tree, the firs first)
  woods(fs) {
    if (!fs.includes('vec3 woodColour(')) return fs;
    fs = put(fs, '// The colour of the trees, on the colour of the land', `float sHigh = 0.0;
vec3 sWood(vec3 c, float tint) {
  float leafy = uSeasonW[0].w * smoothstep(0.36, 0.5, tint) * (1.0 - 0.9 * smoothstep(850.0, 1450.0, sHigh));
  return mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * mix(uSeasonW[0].rgb, uSeasonW[1].rgb, smoothstep(0.5, 0.85, tint)), leafy);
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
const live = new Set();
// A material of the ground (kind: of CHANGE, or 'grass'), the same in summer. To call last.
export function seasoned(m, kind) {
  const write = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    write.call(m, sh, r);
    if (!SEASON.painted) return;
    Object.assign(sh.uniforms, U);
    if (kind === 'grass') sh.vertexShader = HEAD + blooming(sh.vertexShader);
    else sh.fragmentShader = HEAD + CHANGE[kind](sh.fragmentShader);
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
const SPRUCE = 0, OAK = 2, BIRCH = 3, HORNBEAM = 4, SIDE = 6;
export const LARCH = SPRUCE + SIDE, BLOSSOM = HORNBEAM + SIDE;
const FIRS = [0.82, 0.85, 0.68]; // (NEEDLES in trees3d.js)
const fract = (x) => x - Math.floor(x);
const T = new THREE.Color();
// The colours of autumn, from the first to the last (linear), on a leaf of the pictures (LEAF)
const LEAF = [0.205, 0.255, 0.042], NEEDLE = [0.235, 0.262, 0.045];
const AUTUMN = {
  [OAK]: [[0.082, 0.112, 0.03], [0.17, 0.165, 0.034], [0.26, 0.165, 0.03], [0.235, 0.105, 0.025], [0.145, 0.072, 0.028]],
  [BIRCH]: [[0.15, 0.17, 0.035], [0.3, 0.245, 0.036], [0.36, 0.262, 0.033], [0.34, 0.225, 0.03]],
  [HORNBEAM]: [[0.09, 0.115, 0.03], [0.21, 0.18, 0.034], [0.27, 0.165, 0.028], [0.2, 0.07, 0.026]],
};
const along = (list, t, k) => {
  const x = Math.max(0, Math.min(0.9999, t)) * (list.length - 1), i = Math.floor(x);
  return list[i][k] + (list[i + 1][k] - list[i][k]) * (x - i);
};
// (0 to 1, in patches of a hundred metres: the trees of a kind stand together, and turn together)
const patch = (x, z) => 0.5 + 0.25 * (Math.sin(x * 0.021 + 1.7 * Math.sin(z * 0.013)) + Math.sin(z * 0.026 + 1.3 * Math.sin(x * 0.017 + 2)));

function dress(v, x, y, z) {
  const k = kindOf(v), k0 = k % SIDE, r = fract(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453), r2 = fract(r * 97.31), id = SEASON.id;
  if (k0 !== SPRUCE && k0 !== OAK && k0 !== BIRCH && k0 !== HORNBEAM) return v; // (pines, box: always the same)
  tintOf(v, T);
  const old = Math.sqrt(Math.max(0.5, Math.min(1.5, 0.3 * T.r + 0.6 * T.g + 0.1 * T.b)));
  if (k0 === SPRUCE) {
    // (larches: high up, in groups, more and more toward the last trees)
    const high = Math.max(0, Math.min(1, (y - 1250) / 550)) * 0.72;
    if (r2 >= high * (0.25 + 1.4 * patch(x + 900, z))) return k === LARCH ? v - SIDE : v;
    const lift = old * (0.85 + 0.3 * r);
    if (id === 'winter') return look(LARCH, 1 / FIRS[0], 1 / FIRS[1], 1 / FIRS[2]);
    if (id === 'spring') return look(LARCH, lift / FIRS[0], lift / FIRS[1], lift / FIRS[2]);
    const c = [0.36 - 0.07 * r, 0.235 - 0.04 * r + 0.04 * fract(r * 13.7), 0.04];
    return look(LARCH, (c[0] / NEEDLE[0] / FIRS[0]) * lift, (c[1] / NEEDLE[1] / FIRS[1]) * lift, (c[2] / NEEDLE[2] / FIRS[2]) * lift);
  }
  if (id === 'winter') return look(k, 1, 1, 1);
  if (id === 'spring') {
    // (tender green, the birch first; and the hedges in blossom)
    if (k0 === HORNBEAM) {
      if (y < 1200 && r2 < 0.2 + 0.4 * patch(x, z + 400)) return look(BLOSSOM, 0.95, 0.98, 0.95);
      return look(HORNBEAM, T.r * 1.28, T.g * 1.27, T.b * 0.95);
    }
    const early = k0 === BIRCH ? 1.36 : 1.18 + 0.16 * r;
    return look(k, T.r * (early + 0.1 * r2), T.g * early, T.b * 0.88);
  }
  // (sooner higher up; each tree by itself, a little like those around it)
  const at = 0.06 + 0.42 * r + 0.34 * patch(x, z) + 0.2 * r2 * r2 + Math.max(0, Math.min(0.2, (y - 500) / 4000)), list = AUTUMN[k0], lift = old * (0.86 + 0.28 * fract(r * 31.7));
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
