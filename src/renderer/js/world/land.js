// The fields: which crop grows in each, the way of its rows, and how far it is
// to its border. One small picture (2 m to a pixel) for each tile that has some.
// Where there is a real register of the fields (geodata.js) it says all this;
// on an invented route they are drawn here: blocks of long strips side by side,
// as they are in a plain, a few vineyards on the slopes.
// ground.js draws the ground between the plants, blades.js the plants.
import * as THREE from 'three';
import { CROPS, cropOf, WAYS } from './crops.js';
import { onceSent } from './sent.js';

const R = 126, STEP = 2, FAR = 12.75; // (its first and last pixels lie on the edges of the tile)
export const LAND = { R, STEP, FAR };
let none = null;
export function noLand() {
  if (!none) {
    none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    none.needsUpdate = true;
  }
  return none;
}

const hash = (a, b, c = 0) => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// Which of so many boundaries, `w` m apart more or less, v lies between; how far
// it is to them; the middle.
const strip = (v, w, seed) => {
  const at = (k) => (k + 0.5 * (hash(k, seed, 7) - 0.5)) * w;
  let k = Math.floor(v / w);
  if (v < at(k)) k--;
  else if (v >= at(k + 1)) k++;
  return [k, Math.min(v - at(k), at(k + 1) - v), (at(k) + at(k + 1)) / 2];
};

const BLOCK = 330;
// (out of 1: what is sown in the lowlands)
const SOWN = [['wheat', 0.26], ['stubble', 0.13], ['maize', 0.17], ['sunflower', 0.09], ['ploughed', 0.11], ['hay', 0.12]];

// The fields of an invented route.
export class Fields {
  constructor(field) {
    this.field = field;
    this.known = new Map();
    this.out = { kind: 0, dir: 0, edge: 0, tone: 0 };
  }

  // The land of a whole field: may something be sown there?
  _crop(cx, cz, key, vines, seed) {
    let k = this.known.get(key);
    if (k !== undefined) return k;
    const f = this.field, h = f.height(cx, cz, {}, true), steep = Math.hypot(f.height(cx + 25, cz, {}, true) - f.height(cx - 25, cz, {}, true), f.height(cx, cz + 25, {}, true) - f.height(cx, cz - 25, {}, true)) / 50;
    k = -1;
    if (vines && h < 650 && steep < 0.34) k = cropOf('vine');
    else if (h < 950 && steep < 0.13) {
      let r = seed;
      for (const [id, p] of SOWN) {
        if (r < p) {
          k = cropOf(id);
          break;
        }
        r -= p;
      }
    } else if (h < 1500 && steep < 0.2 && seed < 0.4) k = cropOf('hay');
    this.known.set(key, k);
    return k;
  }

  // What grows at (x, z): this.out (kind 0: nothing sown).
  at(x, z) {
    const o = this.out, ci = Math.floor(x / BLOCK), cj = Math.floor(z / BLOCK);
    let d1 = Infinity, d2 = Infinity, a = 0, b = 0, sx = 0, sz = 0, qx = 0, qz = 0;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const px = (i + 0.15 + 0.7 * hash(i, j, 1)) * BLOCK, pz = (j + 0.15 + 0.7 * hash(i, j, 2)) * BLOCK, d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < d1) {
        d2 = d1;
        qx = sx;
        qz = sz;
        d1 = d;
        sx = px;
        sz = pz;
        a = i;
        b = j;
      } else if (d < d2) {
        d2 = d;
        qx = px;
        qz = pz;
      }
    }
    o.kind = 0;
    const seed = Math.floor(hash(a, b, 3) * 1e6), dir = Math.floor(hash(a, b, 4) * 64), t = (dir * Math.PI) / 64, c = Math.cos(t), s = Math.sin(t);
    const [m, e1, v] = strip(-(x - sx) * s + (z - sz) * c, 46 + 60 * hash(a, b, 5), seed), [n, e2, u] = strip((x - sx) * c + (z - sz) * s, 190 + 150 * hash(a, b, 6), seed + 1);
    const forest = this.field.noise.fbm(x / 650, z / 650, 2);
    o.edge = Math.min(e1, e2, (d2 - d1) / (2 * Math.hypot(sx - qx, sz - qz)), (0.06 - forest) * 420);
    if (o.edge <= 0) return o;
    const r = hash(seed, m, n), k = this._crop(sx + u * c - v * s, sz + u * s + v * c, a + ',' + b + ',' + m + ',' + n, hash(a, b, 8) < 0.17, r);
    if (k < 0) return o;
    o.kind = k + 1;
    o.dir = dir;
    o.tone = hash(seed, m, n + 77);
    return o;
  }

  // Nothing but its crop grows in a field.
  sown(x, z) {
    const o = this.at(x, z);
    return o.kind > 0 && o.edge > 1;
  }
}

// The picture of a tile (a job): at(x, z) as above, road(x, z): metres to the
// middle of the route. null: no field there.
export function* landMap(x0, z0, at, road) {
  let d = null;
  for (let j = 0; j < R; j++) {
    if (j % 6 === 5) yield;
    for (let i = 0; i < R; i++) {
      const x = x0 + i * STEP, z = z0 + j * STEP, o = at(x, z);
      if (!o.kind || o.edge <= 0) continue;
      const e = Math.min(o.edge, road(x, z) - 7);
      if (e <= 0) continue;
      if (!d) d = new Uint8Array(R * R * 4);
      const p = (j * R + i) * 4;
      d[p] = o.kind;
      d[p + 1] = o.dir;
      d[p + 2] = Math.min(255, (e / FAR) * 255);
      d[p + 3] = o.tone * 255;
    }
  }
  return d && (yield* landTexture(d));
}

// (kind, way of the rows, metres to the border, tone: a pixel each 2 m) (a job)
const AROUND = [1, 0, -1, 0, 0, 1, 0, -1, 1, 1, -1, -1, 1, -1, -1, 1];
export function* landTexture(d) {
  // (a pixel outside its field still says which field it is: its border is not
  // cut in steps)
  const copy = d.slice();
  for (let j = 0; j < R; j++) {
    if (j % 21 === 0) yield;
    for (let i = 0; i < R; i++) {
      const p = (j * R + i) * 4;
      if (copy[p]) continue;
      for (let k = 0; k < 16; k += 2) {
        const u = i + AROUND[k], v = j + AROUND[k + 1], q = (v * R + u) * 4;
        if (u < 0 || v < 0 || u >= R || v >= R || !copy[q]) continue;
        d[p] = copy[q];
        d[p + 1] = copy[q + 1];
        d[p + 3] = copy[q + 3];
        break;
      }
    }
  }
  const t = new THREE.DataTexture(d, R, R);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return onceSent(t);
}

// ------------------------------------------------------------- the shader ---
const F = (v) => v.toFixed(4), V3 = (a) => `vec3(${a.map(F).join(', ')})`;
export const LAND_HEAD = `
uniform sampler2D uLand;
const vec3 LD_C[${CROPS.length}] = vec3[${CROPS.length}](${CROPS.map((c) => V3(c.color || [0.1, 0.075, 0.05])).join(', ')});
const vec2 LD_W[64] = ${WAYS};
float ldCode = 0.0; // for the grass: which crop stands here, and its way
vec3 ldPlant = vec3(0.0);
// (a wave across the rows, gone where a pixel is as wide as it)
float ldRow(float b, float gap, float fb) { return cos(6.2831853 * b / gap) * exp(-4.0 * fb * fb / (gap * gap)); }
`;

// In GROUND_GLSL, once it is known what the photo shows. Changes the weights of
// the matters, and what is drawn over them.
export const LAND_GLSL = `
  float ldIn = 0.0, ldCover = 0.0, ldShade = 1.0, ldWorn = 0.0;
  vec3 ldTone = vec3(1.0);
  ivec2 ls = textureSize(uLand, 0) - 1;
  if (ls.x > 0) {
    vec2 lu = clamp(vTileXZ / 250.0 + 0.5, 0.0, 1.0) * vec2(ls);
    vec4 ld = texelFetch(uLand, ivec2(lu + 0.5), 0);
    int crop = int(ld.r * 255.0 + 0.5) - 1;
    bool sand1 = crop == ${cropOf('sand')};
    if (crop >= 0 && (paved < 0.5 || sand1)) {
      bool hay1 = crop == ${cropOf('hay')}, bare1 = sand1 || crop == ${cropOf('ploughed')} || crop == ${cropOf('stubble')};
      float ed = textureLod(uLand, (lu + 0.5) / vec2(ls + 1), 0.0).b * ${F(FAR)}, edge = ed + (n0.r - 0.5) * 1.1 + (n1.r - 0.5) * 1.5;
      #ifdef ROADS
      edge = min(edge, rdE - 1.2);
      #endif
      // (a beach goes into the grass little by little)
      ldIn = (sand1 ? smoothstep(0.7, 3.2, edge + (n0.b - 0.5) * 1.2) : smoothstep(0.9, bare1 ? 2.0 : 1.5, edge) * (1.0 - paved)) * smoothstep(0.0, 0.5, ed);
      if (sand1) paved *= 1.0 - ldIn;
      #ifdef ROADS
      ldIn *= 1.0 - rdTrack;
      #endif
      // (no line where it ends: the last grass is shorter and thinner and the
      // earth shows through it; tufts of it stand further in, fewer and fewer)
      float weed = bare1 ? ldIn * (1.0 - smoothstep(4.5, 6.5, edge)) * smoothstep(0.0, 0.06, n0.b * 0.55 + n0.g * 0.45 - 0.49 - 0.045 * max(edge - 1.0, 0.0)) : 0.0;
      // (further on they have no more blades: a tint, not flat green spots)
      if (uCapture < 0.5) weed *= 1.0 - 0.6 * smoothstep(18.0, 60.0, vViewDist);
      ldWorn = hay1 ? 0.0 : smoothstep(-0.1, 1.2, edge) * smoothstep(0.0, 0.5, ed) * (1.0 - ldIn) * (1.0 - paved);
      float code = floor(ld.g * 255.0 + 0.5), tone = ld.a - 0.5;
      vec2 way = LD_W[int(code) & 63], side = vec2(-way.y, way.x);
      gdWay = way;
      float b = dot(vWorldXZ, side), fb = abs(dot(wdx, side)) + abs(dot(wdy, side)), slope = 0.0;
      // (how high the eye is above it: from the side the plants hide the ground)
      float low = 1.0 - smoothstep(0.12, 0.55, abs(dot(normalize(cameraPosition - vec3(vWorldXZ.x, vWorldY, vWorldXZ.y)), vec3(0.0, 1.0, 0.0))));
      // (from above one sees their tops)
      float top = (1.0 - low) * smoothstep(7.0, 18.0, vViewDist);
      ldPlant = LD_C[crop];
      #ifdef USE_MAP
      // (the photo knows how ripe, how dry it is)
      ldPlant *= clamp(mix(vec3(1.0), gdMacro / max(gdL, 0.01) * (dot(ldPlant, GD_LUMA) / ldPlant), crop == ${cropOf('wheat')} ? 0.12 : 0.28), 0.6, 1.6) * pow(clamp(gdL / 0.16, 0.5, 2.0), 0.4);
      #else
      vec3 earthC = mix(vec3(0.112, 0.088, 0.062), vec3(0.175, 0.138, 0.097), tone + 0.5);
      if (crop != ${cropOf('hay')}) {
        gdMacro = mix(gdMacro, crop == ${cropOf('stubble')} ? vec3(0.4, 0.315, 0.18) : earthC, ldIn);
        gdL = max(dot(gdMacro, GD_LUMA), 0.004);
      }
      #endif
      ldPlant *= 1.0 + 0.24 * tone + 0.3 * (n1.r - 0.5) + 0.2 * (n0.b - 0.5);
      // each passage of a machine leaves its own shade
      float pass1 = fract(sin(floor(b / 3.0) * 12.9898 + code) * 43758.5453) - 0.5, band = exp(-2.0 * fb * fb / 9.0);
      float out1 = 1.0 - ldIn;
      wGrass *= out1; wDry *= out1; wSprout *= out1; wSoil *= out1; wGravel *= out1; wScree *= out1; wLeaves *= out1; wNeedles *= out1; wAsphalt *= out1;
      if (sand1) {
        wSand = ldIn;
        gdMacro = mix(gdMacro, vec3(0.4, 0.335, 0.235), 0.7 * ldIn);
        gdL = max(dot(gdMacro, GD_LUMA), 0.004);
      } else if (crop == ${cropOf('ploughed')}) {
        // furrows: clods turned over in lines, broken down here, sharp there
        wField = ldIn;
        // (at the end of the field they are trodden down)
        float ends = smoothstep(0.8, 3.4, edge), k = exp(-4.0 * fb * fb / 0.2) * (0.4 + 0.8 * smoothstep(0.3, 0.7, n0.b)) * ends;
        // (one in four is deeper: these are still seen far across the field)
        float b4 = b + 0.3 * (n1.g - 0.5) + 0.16 * (n0.r - 0.5), k4 = exp(-4.0 * fb * fb / 3.24) * (0.45 + 0.55 * smoothstep(0.35, 0.65, n1.b)) * ends;
        slope = sin(6.2831853 * b / 0.45 + 1.4 * (n0.r - 0.5)) * 0.6 * k + sin(6.2831853 * b4 / 1.8) * 0.22 * k4;
        ldTone = vec3((1.0 + 0.24 * pass1 * band) * (0.96 + 0.19 * k * ldRow(b + 0.07 * (n0.r - 0.5), 0.45, fb) + 0.17 * k4 * cos(6.2831853 * b4 / 1.8)));
      } else if (crop == ${cropOf('stubble')}) {
        wStraw = ldIn;
        float r15 = ldRow(b, 0.16, fb);
        // (the wheels of the harvester, the straw it left)
        float w = abs(abs(mod(b, 6.0) - 3.0) - 1.2), swath = smoothstep(0.75, 0.35, abs(mod(b, 6.0) - 3.0) + (n0.g - 0.5) * 0.7) * exp(-fb * fb / 3.0);
        ldTone = vec3((1.0 + 0.16 * pass1 * band) * (1.0 + 0.12 * r15) * (1.0 - 0.2 * (1.0 - smoothstep(0.2, 0.4 + fb, w)) * min(1.0, 0.5 / max(fb, 0.01)))) * mix(vec3(1.0), vec3(1.22, 1.2, 1.12), swath);
        slope = -0.16 * sin(6.2831853 * b / 0.16) * exp(-4.0 * fb * fb / 0.0256);
      } else if (crop == ${cropOf('hay')}) {
        // mown: light and dark bands, as the grass was laid down
        wGrass = mix(wGrass, 0.75, ldIn); wDry = mix(wDry, 0.4, ldIn);
        float lay = clamp(sin(6.2831853 * b / 5.6) * 4.0, -1.0, 1.0) * exp(-3.0 * fb * fb / 31.0);
        ldTone = mix(vec3(1.0), vec3(1.0 + 0.13 * lay + 0.08 * pass1 * band) * vec3(1.03, 1.0, 0.94), ldIn);
      } else {
        float gap = crop == ${cropOf('vine')} ? 2.2 : crop == ${cropOf('wheat')} ? ${CROPS[cropOf('wheat')].gap.toFixed(2)} : crop == ${cropOf('maize')} ? 0.75 : 0.7;
        float on = ldRow(b - 0.5 * gap, gap, fb), track = 0.0;
        if (crop == ${cropOf('vine')}) {
          // grass in one alley of two, worked soil in the other; the shade of the
          // row beside it, away from the sun
          float alley = step(0.0, sin(3.14159265 * (b - 1.1) / 2.2)), s = b - 0.5 * 2.2 + dot(GD_SUN.xz, side) / GD_SUN.y * 1.1;
          float under = 0.5 + 0.5 * on;
          float turf = ldIn * (1.0 - smoothstep(0.35, 0.75, under + (n0.r - 0.5) * 0.5)) * mix(0.35, 0.95, alley);
          wGrass = max(wGrass, turf);
          wSoil += ldIn * mix(0.75, 0.4, alley);
          // (green, not the colour of the soil)
          gdMacro = mix(gdMacro, vec3(0.098, 0.118, 0.042) * (0.8 + 0.4 * n1.g), turf);
          gdL = max(dot(gdMacro, GD_LUMA), 0.004);
          ldShade = 1.0 - 0.62 * ldIn * smoothstep(0.35, 0.8, 0.5 + 0.5 * ldRow(s, 2.2, fb));
          ldCover = ldIn * max(mix(0.45, 0.8, low) * smoothstep(90.0, 190.0, vViewDist), top * smoothstep(0.45, 0.72, under + (n0.r - 0.5) * 0.4));
        } else {
          wField = ldIn;
          if (crop == ${cropOf('wheat')}) {
            // the two wheels of the sprayer, always on the same path
            float w = abs(abs(mod(b, 24.0) - 12.0) - 0.9);
            track = (1.0 - smoothstep(0.2, 0.26 + fb, w)) * min(1.0, 0.45 / max(fb, 0.01));
          }
          ldShade = 1.0 - 0.5 * ldIn;
          // (between the first stalks one sees the soil, in their shade)
          ldCover = ldIn * (1.0 - track) * mix(crop == ${cropOf('wheat')} ? 0.85 * smoothstep(1.6, 3.4, edge) : 0.08, 1.0, max(top, smoothstep(30.0, 130.0, vViewDist * (0.4 + low))));
        }
        ldPlant *= (1.0 + 0.1 * pass1 * band) * (1.0 + 0.16 * on);
        if (track < 0.4 && ldIn > 0.6) ldCode = 64.0 + float(crop) * 64.0 + code;
      }
      if (weed + ldWorn > 0.0) {
        float k = 1.0 - weed;
        wField *= k; wStraw *= k; wSand *= k; slope *= k;
        wGrass = wGrass * (1.0 - 0.6 * ldWorn) + 0.75 * weed;
        wDry += 0.35 * ldWorn + 0.3 * weed;
        wSprout += 0.35 * ldWorn;
        if (sand1) wSand += 0.6 * ldWorn;
        else wSoil += 0.75 * ldWorn;
        gdMacro = mix(gdMacro, (sand1 ? vec3(0.27, 0.225, 0.145) : vec3(0.175, 0.14, 0.088)) * (0.8 + 0.4 * n1.g), 0.6 * ldWorn);
        gdMacro = mix(gdMacro, (sand1 ? vec3(0.165, 0.15, 0.068) : vec3(0.112, 0.133, 0.045)) * (0.8 + 0.4 * n1.r), weed);
        gdL = max(dot(gdMacro, GD_LUMA), 0.004);
        ldTone = mix(ldTone, vec3(1.0), weed);
      }
      reliefN.xz += side * (slope * ldIn);
      ldTone = mix(vec3(1.0), ldTone, ldIn);
      // (nothing else grows there)
      if (!hay1) grow *= (1.0 - ldIn * (1.0 - weed) * (crop == ${cropOf('vine')} ? 0.45 : crop == ${cropOf('stubble')} ? 0.75 : 1.0)) * (1.0 - 0.5 * ldWorn);
      else mown = ldIn;
    }
  }
`;
