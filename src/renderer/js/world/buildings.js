// Real buildings in 3D (IGN BD TOPO, France): each outline is raised to its
// real wall height, with a gable roof (most houses and chalets) or a flat
// roof, painted facades (house, chalet, block of flats, shed, church) and
// the roof colour read on the aerial photo.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow } from './weather.js';
import { MATS, photoTex, meanColor } from './photomats.js';
import { STYLES, U_M, V_M, BAY, FLOOR, VARIANTS, makeFacadeMaterials, windowHash } from './facades.js';
import { Fronts, AWNINGS, makeFrontMaterials, disposeFrontMaterials, ownRandom } from './fronts.js';

// ------------------------------------------------------------ textures ---
// One repeating facade per style. u: metres / U_M, v: metres / V_M.
// ('ablock': a mountain apartment block, wooden balconies on every floor)
const SHOP_H = 3.6; // ground floor of shops in town

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Draws f at x and, when it crosses a side, again on the other side: the
// facades repeat around the walls and up the floors without a seam.
function wrapXY(g, w, h, x, y, ew, eh, f) {
  for (const ox of [0, -w, w]) {
    if (x + ox + ew < 0 || x + ox > w) continue;
    for (const oy of [0, -h, h]) {
      if (y + oy + eh < 0 || y + oy > h) continue;
      f(x + ox, y + oy);
    }
  }
}
// n equal steps across a width: a regular pattern that ends exactly where it
// starts again
const evenStep = (W, step) => W / Math.max(1, Math.round(W / step));
// random widths (min..max) that add up to W exactly
function splitRow(W, min, max, rnd) {
  const ws = [];
  let t = 0;
  while (t < W) {
    const w = min + rnd() * (max - min);
    ws.push(w);
    t += w;
  }
  const k = W / t;
  return ws.map((w) => w * k);
}

function noiseFill(g, w, h, base, amp, rnd, count = 4000) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = Math.round((rnd() - 0.5) * amp);
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
    const x = rnd() * w, y = rnd() * h, dw = 1 + rnd() * 3, dh = 1 + rnd() * 3;
    wrapXY(g, w, h, x, y, dw, dh, (px, py) => g.fillRect(px, py, dw, dh));
  }
}

// Roof: tiles / slates in rows, grey (tinted by the photo colour).
export function paintRoof() {
  const rnd = mulberry32(5);
  const K = 2, W = 256 * K, H = 256 * K;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#c8c8c8';
  g.fillRect(0, 0, W, H);
  const rows = 16;
  for (let r = 0; r < rows; r++) {
    const y = (r * H) / rows;
    let x = ((r % 2) * 8 + 3) * K;
    for (const w of splitRow(W, 12 * K, 18 * K, rnd)) {
      const t = Math.round(190 + (rnd() - 0.5) * 50);
      g.fillStyle = `rgb(${t},${t},${t})`;
      g.fillRect(x + K, y + K, w - K, H / rows - K);
      if (x + w > W) g.fillRect(x - W + K, y + K, w - K, H / rows - K);
      x += w;
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, y + H / rows - 3 * K, W, 3 * K);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Roofs in photographed tiles (CC0): canal tiles, old mossy tiles, grey
// tiles, gravel on flat roofs; each roof in its own colour (from the aerial
// photo or a palette), the photo bringing the tiles, their relief and wear.
// uv: across the slope in 0.6 m, down the slope in 0.5 m; flat roofs in 4 m.
const ROOF_TILES = ['clay_roof_tiles_02', 'ceramic_roof_01', 'grey_roof_tiles', 'gravel_floor_02'];
function makeRoofMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const uni = {};
  ROOF_TILES.forEach((n, i) => {
    uni['uRT' + i] = { value: photoTex(n) };
    uni['uRN' + i] = { value: photoTex(n, 'nrm') };
  });
  uni.uRM = { value: ROOF_TILES.map(meanColor) };
  uni.uRS = { value: ROOF_TILES.map((n) => MATS[n].m) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader =
      'varying float vRoofUp;\nvarying vec2 vRUv;\n' +
      sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvRoofUp = normalize(mat3(modelMatrix) * objectNormal).y;\nvRUv = uv;\n');
    sh.fragmentShader =
      ROOF_HEAD +
      sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + ROOF_BODY)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + ROOF_NORMAL);
  };
  mat.customProgramCacheKey = () => 'roof-photo';
  return withCloudShadow(mat, 'r');
}

const ROOF_HEAD = `
varying float vRoofUp;
varying vec2 vRUv;
uniform sampler2D uRT0, uRT1, uRT2, uRT3, uRN0, uRN1, uRN2, uRN3;
uniform vec3 uRM[4];
uniform float uRS[4];
vec2 rfQ = vec2(0.0), rfGX = vec2(0.0), rfGY = vec2(0.0);
vec3 rfN = vec3(0.0, 0.0, 1.0);
// q: texture coordinates; k: d q / d uv (the gradients of uv are taken
// once, out of the branches)
vec3 rfSample(sampler2D c, sampler2D n, vec3 mean, vec2 q, vec2 k) {
  vec2 gx = rfGX * k, gy = rfGY * k;
  rfQ = q;
  rfGX = gx;
  rfGY = gy;
  vec3 cc = textureGrad(c, q, gx, gy).rgb;
  rfN = normalize(textureGrad(n, q, gx, gy).xyz * 2.0 - 1.0);
  vec3 r = cc / mean;
  float l = dot(cc, vec3(0.3, 0.59, 0.11)) / dot(mean, vec3(0.3, 0.59, 0.11));
  return mix(vec3(l), r, 0.55);
}
`;
const ROOF_BODY = `{
  vec3 base = diffuseColor.rgb;
  float h = fract(dot(base, vec3(17.13, 31.71, 47.3)) * 9.1);
  vec3 det = vec3(1.0);
  rfGX = dFdx(vRUv);
  rfGY = dFdy(vRUv);
  if (vRoofUp > 0.985) {
    vec2 k = vec2(4.0 / uRS[3]);
    det = rfSample(uRT3, uRN3, uRM[3], vRUv * k + h * 7.0, k) * 0.85;
  } else if (vRoofUp > 0.3) {
    vec2 m = vec2(vRUv.x * 0.6, -vRUv.y * 0.5) + h * 13.0, k = vec2(0.6, -0.5);
    bool red = base.r > base.b * 1.6 + 0.02;
    if (red && h < 0.68) det = rfSample(uRT0, uRN0, uRM[0], m / uRS[0], k / uRS[0]);
    else if (red) det = rfSample(uRT1, uRN1, uRM[1], m / uRS[1], k / uRS[1]);
    else det = rfSample(uRT2, uRN2, uRM[2], m / uRS[2], k / uRS[2]);
  } else {
    rfGX = rfGY = vec2(0.0);
  }
  diffuseColor.rgb = base * det * 0.62;
}`;
const ROOF_NORMAL = `{
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 st0 = rfGX, st1 = rfGY;
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * st0.x + q0p * st1.x;
  vec3 B = q1p * st0.y + q0p * st1.y;
  float dt = max(dot(T, T), dot(B, B));
  float sc = dt == 0.0 ? 0.0 : faceDirection * inversesqrt(dt);
  normal = normalize(T * (rfN.x * sc) + B * (rfN.y * sc) + normal * rfN.z);
}`;

export function makeBuildingMaterials(antialias = false) {
  const walls = makeFacadeMaterials(withCloudShadow);
  const roof = makeRoofMaterial();
  return { walls, roof, fronts: makeFrontMaterials(antialias) };
}

export function disposeBuildingMaterials(m) {
  for (const w of m.walls) {
    w.userData.arrays.colour.dispose();
    w.userData.arrays.info.dispose();
    w.dispose();
  }
  m.roof.dispose();
  disposeFrontMaterials(m.fronts);
}

// ------------------------------------------------------------ geometry ---
class Builder {
  constructor(withB = false) {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    // walls: per vertex [layout, building's random, eave height above the
    // lowest ground, wall key (+2 on a gable end)]
    this.b = withB ? [] : null;
    this.cur = [0, 0, 99, 0];
  }
  // triangle facing `nrm` (the winding is fixed to face it)
  tri(a, b, c, nrm, ua, ub, uc, col, colB = col, colC = col) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nrm[0] + cy * nrm[1] + cz * nrm[2] < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
      [colB, colC] = [colC, colB];
    }
    this.p.push(...a, ...b, ...c);
    for (const k of [col, colB, colC]) {
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.c.push(k.r, k.g, k.b);
    }
    this.uv.push(...ua, ...ub, ...uc);
    if (this.b) for (let k = 0; k < 3; k++) this.b.push(...this.cur);
  }
  // a, b at the bottom, c, d at the top; colTop for c and d (shading)
  quad(a, b, c, d, nrm, ua, ub, uc, ud, col, colTop = col) {
    this.tri(a, b, c, nrm, ua, ub, uc, col, col, colTop);
    this.tri(a, c, d, nrm, ua, uc, ud, col, colTop, colTop);
  }
  geometry() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.b) g.setAttribute('aBld', new THREE.Float32BufferAttribute(this.b, 4));
    g.computeBoundingSphere();
    return g;
  }
}

function polyArea(pts) {
  let s = 0;
  const m = pts.length / 2;
  for (let i = 0, j = m - 1; i < m; j = i++) s += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1];
  return s / 2;
}

// Minimum-area oriented rectangle around the outline:
// { cx, cz, ux, uz (long axis), A (half length), B (half width) }
function orientedBox(pts) {
  const m = pts.length / 2;
  let best = null;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    let ux = pts[j * 2] - pts[i * 2], uz = pts[j * 2 + 1] - pts[i * 2 + 1];
    const l = Math.hypot(ux, uz);
    if (l < 0.5) continue;
    ux /= l;
    uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < m; k++) {
      const x = pts[k * 2], z = pts[k * 2 + 1];
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  // long axis first
  if (b1 - b0 > a1 - a0) {
    [ux, uz] = [-uz, ux];
    [a0, a1, b0, b1] = [b0, b1, -a1, -a0];
  }
  const ac = (a0 + a1) / 2, bc = (b0 + b1) / 2;
  return { area: best.area, ux, uz, cx: ac * ux - bc * uz, cz: ac * uz + bc * ux, A: (a1 - a0) / 2, B: (b1 - b0) / 2 };
}

const tmpCol = new THREE.Color();
const WALL_TINTS = {
  house: ['#ffffff', '#f6ecd8', '#efe0c4', '#f3e6d2', '#e9ddc9', '#f7f1e6', '#eedac0', '#e6d6c6'],
  chalet: ['#ffffff', '#f4ead8', '#efe6d6'],
  block: ['#ffffff', '#efe9dd', '#e7e1d6', '#f2e4cf', '#dcdcd8'],
  shed: ['#ffffff', '#c9cfd3', '#b9c4b2', '#d4c6ae', '#a7b4bf'],
  church: ['#ffffff', '#efe7d8'],
  shop: ['#ffffff'],
  ablock: ['#ffffff', '#f3ead8', '#efe6d4', '#f6efe4'],
};

function styleOf(b, ground, rnd) {
  if (b.use === 'E' || b.nat === 'e') return 4;
  if (b.use === 'A' || b.use === 'I' || b.nat === 'i' || b.nat === 's' || b.nat === 'o') return 3;
  if (b.use === 'X' && b.wall < 5) return 3;
  // the mountains are chalet country, balconies even on the blocks of flats
  if (b.wall >= 11 || b.use === 'C') return ground > 700 && b.use !== 'C' ? 6 : 2;
  if (ground > 700 && rnd() < 0.65) return 1;
  return 0;
}

// Builds the buildings of one terrain tile. `pixels`: the photo of the tile
// (RGBA, P x P over S metres from x0, z0), for the roof colours.
// Returns { group, mask } where mask (Uint8Array S x S, 1 m cells) marks the
// ground taken by buildings (no trees there).
export function* buildTileBuildings(list, field, mats, { cx, cz, x0, z0, S, pixels, P, shadows }) {
  const walls = STYLES.map(() => new Builder(true));
  const roof = new Builder(), fronts = new Fronts();
  const mask = new Uint8Array(S * S);
  const rnd = mulberry32((Math.floor(x0) * 73856093) ^ (Math.floor(z0) * 19349663));
  const info = {};
  for (const b of list) {
    yield;
    if (b.pts.length < 6) continue;
    // outline in tile-local coordinates, counter-clockwise (outward normals),
    // one wall where it only bends by a few centimetres
    let pts = plainOutline(b.pts, 0.12);
    const m = pts.length / 2;
    for (let k = 0; k < m; k++) {
      pts[k * 2] -= cx;
      pts[k * 2 + 1] -= cz;
    }
    const area = polyArea(pts);
    if (Math.abs(area) < 6) continue;
    if (area < 0) {
      const r = new Float64Array(pts.length);
      for (let k = 0; k < m; k++) {
        r[k * 2] = pts[(m - 1 - k) * 2];
        r[k * 2 + 1] = pts[(m - 1 - k) * 2 + 1];
      }
      pts = r;
    }
    // ground under the walls (the buildings never stand on the road)
    let gMin = Infinity, gMax = -Infinity, gSum = 0, dMin = Infinity;
    for (let k = 0; k < m; k++) {
      const h = field.height(pts[k * 2] + cx, pts[k * 2 + 1] + cz, info);
      dMin = Math.min(dMin, info.d);
      gMin = Math.min(gMin, h);
      gMax = Math.max(gMax, h);
      gSum += h;
    }
    // village streets are narrow: a wall may stand right at the verge, but
    // never on the asphalt (GPS tracks can be a few metres off)
    field.height(b.cx, b.cz, info);
    if (dMin < 4.0 || info.d < 4.0) continue;
    const base = gMin - 0.4;
    const wallH = Math.max(2.6, b.wall > 0 ? b.wall : b.use === 'X' ? 3 : 6.5);
    const eave = Math.max(gSum / m + wallH, gMax + 2.3);
    const style = styleOf(b, gSum / m, rnd);
    const tints = WALL_TINTS[STYLES[style]];
    const wallCol = tmpCol.set(tints[Math.floor(rnd() * tints.length)]).clone();
    // shops at the foot of town buildings (more often along the road)
    const shops = (style === 2 || style === 6) && eave - gMin > SHOP_H + 3 && (b.use === 'C' || rnd() < (dMin < 25 ? 0.7 : 0.25));
    const shopCol = tmpCol.setRGB(1, 1, 1).clone();
    const Um = U_M[style], Vm = V_M[style], bay = BAY[style];
    // this building's layout, its random (shutter colour, wear...)
    const layout = Math.floor(rnd() * VARIANTS[style]);
    const bNum = Math.floor(rnd() * 65536), brnd = bNum / 65536;
    // what stands out of its fronts (balconies, awnings, flowers): from near
    // the road only; its own row of random numbers
    const seen = dMin < 75 ? 2 : dMin < 230 ? 1 : 0, own = ownRandom(brnd);
    const mates = seen ? list.filter((o) => o !== b && Math.abs(o.cx - b.cx) < 70 && Math.abs(o.cz - b.cz) < 70) : null;
    fronts.lite = seen < 2;
    // ---- roof shape (known first: the walls rise up to it, and the gable
    // ends have fewer windows)
    let box = orientedBox(pts);
    // houses in a row: the ridge runs along the street, from one party wall
    // to the next, whatever the depth of the house
    if (box && box.A < 11 && terraced(box, list, b, cx, cz)) box = { ...box, ux: -box.uz, uz: box.ux, A: box.B, B: box.A };
    const rect = box && Math.abs(area) / box.area > 0.72;
    let rise = b.roof >= 0 ? b.roof : wallH < 12 ? Math.min(4.4, 1.2 + box.B * 0.5) : 0;
    if (style === 1) rise = Math.max(rise, box ? box.B * 0.45 : 2);
    const roofShape = box && rect && rise > 0.6 && box.B < 22 ? twoSlopes(box, eave, Math.min(rise, box.B * 1.2)) : null;
    // ---- walls: a whole number of window bays on each wall (stretched a
    // little), so that no window is cut by a corner; a short wall shows the
    // plain wall between two bays
    const lift = shops ? SHOP_H - FLOOR[style] : 0; // (the floors start on top of the shops)
    const vAt = (y) => (y - gMin - lift) / Vm;
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nrm = [(bz - az) / len, 0, -(bx - ax) / len];
      const nb = Math.round(len / bay);
      let u, u1, first = 0;
      if (nb >= 1) {
        first = Math.floor(rnd() * 2);
        u = (first * bay) / Um;
        u1 = u + (nb * bay) / Um;
      } else {
        u = -len / 2 / Um;
        u1 = len / 2 / Um;
      }
      // the top of the wall: the eave, or the slope of the roof above it,
      // with a point where the wall passes under the ridge
      const ya = roofShape ? roofShape.at(ax, az) : eave, yb = roofShape ? roofShape.at(bx, bz) : eave;
      let peak = null;
      if (roofShape) {
        const da = roofShape.across(ax, az), db = roofShape.across(bx, bz);
        if (da * db < 0 && Math.min(Math.abs(da), Math.abs(db)) > 0.05) {
          const t = da / (da - db);
          peak = [[ax + (bx - ax) * t, roofShape.ridge, az + (bz - az) * t], [u + (u1 - u) * t, vAt(roofShape.ridge)]];
        }
      }
      const gEnd = roofShape && Math.abs(nrm[0] * box.ux + nrm[2] * box.uz) > 0.9;
      const gable = gEnd || (!roofShape && len < 4.5), key = Math.floor(rnd() * 4096), eaveRel = Math.min(ya, yb) - gMin - lift;
      let balc = false, open = false;
      if (seen && nb >= 1 && len > 2.6) {
        open = !faced(mates, ax + cx, az + cz, bx + cx, bz + cz, nrm);
        const p = own();
        balc = open && (style === 1 ? nb > 1 && p < (gEnd ? 0.85 : 0.25) : style === 2 ? layout < 2 && !gable && p < 0.85 : style === 6 && nb > 1 && p < (gable ? 0.3 : 0.9));
      }
      walls[style].cur = walls[5].cur = [layout, brnd, eaveRel, key / 4096 + (gable ? 2 : 0) + (balc ? 4 : 0)];
      if (open) {
        fronts.on(ax, az, bx, bz, nrm);
        dressFront(fronts, mats.walls[style].userData.arrays, { style, layout, nb, first, len, key, bNum, gable, balc, eaveRel, own, foot: gMin + lift, from: shops ? 1 : 0, near: seen > 1 });
        if (shops && gMax - gMin < 0.9 && field.height((ax + bx) / 2 + cx + nrm[0], (az + bz) / 2 + cz + nrm[2], info) !== null && info.d > 4.2) {
          for (let c = 0; c < nb; c++) {
            const p = own(), w = len / nb;
            if (p < 0.34) fronts.awning(c * w + 0.14, (c + 1) * w - 0.14, gMin + 2.88, AWNINGS[Math.floor(own() * AWNINGS.length)], own() < 0.45, own);
            else if (p < 0.5 && seen > 1) fronts.sign(c * w + 0.06, gMin + 2.62, own);
          }
        }
      }
      let y0 = base;
      if (shops) {
        // shops on the ground floor, the flats above
        const su = (u * Um) / U_M[5], su1 = (u1 * Um) / U_M[5];
        y0 = gMin + SHOP_H;
        walls[5].cur = [Math.floor(brnd * VARIANTS[5]), brnd, 99, walls[style].cur[3] % 4];
        walls[5].quad([ax, base, az], [bx, base, bz], [bx, y0, bz], [ax, y0, az], nrm, [su, (base - gMin) / SHOP_H], [su1, (base - gMin) / SHOP_H], [su1, 1], [su, 1], shopCol, shopCol);
      }
      const W = walls[style], lo = [ax, y0, az], hi = [bx, yb, bz], uLo = [u, vAt(y0)], uHi = [u1, vAt(yb)];
      W.tri(lo, [bx, y0, bz], hi, nrm, uLo, [u1, vAt(y0)], uHi, wallCol);
      if (peak) {
        W.tri(lo, hi, peak[0], nrm, uLo, uHi, peak[1], wallCol);
        W.tri(lo, peak[0], [ax, ya, az], nrm, uLo, peak[1], [u, vAt(ya)], wallCol);
      } else W.tri(lo, hi, [ax, ya, az], nrm, uLo, uHi, [u, vAt(ya)], wallCol);
    }
    // ---- roof colour from the photo (average under the building)
    const rc = roofColour(b, pixels, P, S, x0, z0, style, rnd);
    if (roofShape) pitchedRoof(roof, roofShape, pts, style === 1 ? 0.9 : style === 6 ? 0.7 : style === 3 ? 0.25 : 0.45, rc, gMin, style, style !== 4 ? rnd : null);
    else flatRoof(roof, pts, eave, rc);
    // ---- ground taken (trees stay away)
    markMask(mask, S, b.pts, x0, z0);
  }
  const group = new THREE.Group();
  for (let i = 0; i < walls.length; i++) {
    const g = walls[i].geometry();
    if (!g) continue;
    const mesh = new THREE.Mesh(g, mats.walls[i]);
    mesh.castShadow = mesh.receiveShadow = !!shadows;
    group.add(mesh);
    yield;
  }
  const rg = roof.geometry();
  if (rg) {
    const mesh = new THREE.Mesh(rg, mats.roof);
    mesh.castShadow = mesh.receiveShadow = !!shadows;
    group.add(mesh);
  }
  for (const mesh of fronts.meshes(mats.fronts, shadows)) group.add(mesh);
  return { group, mask };
}

// Is there another building right in front of the wall?
function faced(mates, ax, az, bx, bz, n) {
  for (const t of [0.12, 0.5, 0.88]) {
    const x = ax + (bx - ax) * t + n[0] * 1.5, z = az + (bz - az) * t + n[2] * 1.5;
    if (mates.some((o) => inside(o.pts, x, z))) return true;
  }
  return false;
}

// Balconies and flowers on one wall, at the windows the shader draws there:
// the same sizes, the same ones left out.
function dressFront(fr, { win, more, NB, NF }, { style, layout, nb, first, len, key, bNum, gable, balc, eaveRel, own, foot, from, near }) {
  const bay = BAY[style], F = FLOOR[style], w = len / nb, sx = w / bay, shut = 0.12 + 0.35 * ((bNum / 65536 * 5.93) % 1);
  const floors = Math.min(style === 1 ? NF : 99, Math.ceil(eaveRel / F));
  const house = own.house || (own.house = { rnd: own, garden: own() < (style === 1 ? 0.75 : style === 0 ? 0.4 : style === 6 ? 0.4 : 0.12) });
  const garden = near && house.garden;
  for (let f = from; f < floors; f++) {
    const patch = foot + (f - (f % NF)) * F;
    let whole = -1, door = -1;
    for (let c = 0; c < nb; c++) {
      const cx = first + c, i = (layout * NF + (f % NF)) * NB + (cx % NB), O = win[i], M = more[i];
      if (!(O.z > O.x)) continue;
      const onBalc = balc && M.w > 15.5, h = windowHash(cx, f, key, bNum);
      if (eaveRel - (O.w + patch - foot) - M.z < 0.3 || (!onBalc && h < 0.04 + (gable ? 0.45 : 0))) continue;
      const x0 = (c + O.x / bay - (cx % NB)) * w, x1 = (c + O.z / bay - (cx % NB)) * w, y = patch + O.y;
      if (onBalc) {
        if (style === 2 && layout === 0) fr.balcony((x0 + x1) / 2 - 1.3 * sx, (x0 + x1) / 2 + 1.3 * sx, y, 1.05, 'concrete', own);
        else {
          whole = y;
          door = (x0 + x1) / 2;
        }
      } else if (garden && M.w % 2 > 0.5 && !(M.x > 0 && h < shut) && own() < 0.8) fr.flowers(x0 + 0.06, x1 - 0.06, 0.015, y + 0.005, own);
    }
    if (whole < 0) continue;
    // all along the wall
    const t0 = 0.12, t1 = len - 0.12;
    if (style === 1) fr.balcony(t0, t1, whole - 0.02, 1.1, 'wood', own);
    else if (style === 6) fr.balcony(t0, t1, whole - 0.02, 1.25, 'boards', own);
    else fr.balcony(t0, t1, whole - 0.02, 0.8, 'stone', own);
    if (garden && style !== 2) for (let t = t0 + 0.3; t < t1 - 1.3; t += 1.15 + own() * 0.9) if (Math.abs(t + 0.5 - door) > 0.4 || own() < 0.6) fr.flowers(t, t + 0.95, (style === 1 ? 1.1 : 1.25) - 0.02, whole + 0.62, own);
  }
}

function roofColour(b, pixels, P, S, x0, z0, style, rnd) {
  const out = new THREE.Color();
  let r = 0, g = 0, bl = 0, n = 0;
  if (pixels) {
    const m = b.pts.length / 2;
    // the centre and points halfway to the corners
    const pts = [[b.cx, b.cz]];
    for (let k = 0; k < m; k++) pts.push([(b.cx + b.pts[k * 2]) / 2, (b.cz + b.pts[k * 2 + 1]) / 2]);
    for (const [x, z] of pts) {
      const px = Math.floor(((x - x0) / S) * P), py = Math.floor(((z - z0) / S) * P);
      if (px < 0 || py < 0 || px >= P || py >= P) continue;
      const o = (py * P + px) * 4;
      r += pixels[o];
      g += pixels[o + 1];
      bl += pixels[o + 2];
      n++;
    }
  }
  if (n) {
    out.setRGB(r / n / 255, g / n / 255, bl / n / 255, THREE.SRGBColorSpace);
    // the photo sees the roof in the sun, with some haze: a little darker,
    // a little more colour; never green (trees over the roof)
    const hsl = {};
    out.getHSL(hsl);
    if (hsl.h > 0.18 && hsl.h < 0.45 && hsl.s > 0.12) hsl.s *= 0.3;
    out.setHSL(hsl.h, Math.min(0.55, hsl.s * 1.2), Math.max(0.12, Math.min(0.62, hsl.l * 0.92)));
  } else {
    const opts = style === 1 || style === 6 ? ['#4a4c50', '#5a5048', '#3e4044'] : ['#8a4a36', '#5c5e62', '#7a5a48', '#4c4e52'];
    out.set(opts[Math.floor(rnd() * opts.length)]);
  }
  return out;
}

const GUTTER = [new THREE.Color().setRGB(0.55, 0.57, 0.58), new THREE.Color().setRGB(0.3, 0.22, 0.16), new THREE.Color().setRGB(0.78, 0.78, 0.76), new THREE.Color().setRGB(0.5, 0.33, 0.2)];
const GUTTER_UV = [0.37, 0.975];

// A box along the local axes of a building (P maps a, b, y to the world):
// a0..a1 along the ridge, b0..b1 across, y0..y1; the faces seen from
// outside and below (not the top: it is hidden).
function localBox(bld, P, ax, ay, bx, by, a0, a1, b0, b1, y0, y1, col) {
  const uv = GUTTER_UV;
  const f = (p0, p1, p2, p3, n) => bld.quad(p0, p1, p2, p3, n, uv, uv, uv, uv, col);
  f(P(a0, b0, y0), P(a1, b0, y0), P(a1, b0, y1), P(a0, b0, y1), [-bx, 0, -by]);
  f(P(a0, b1, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b1, y1), [bx, 0, by]);
  f(P(a0, b0, y0), P(a0, b1, y0), P(a0, b1, y1), P(a0, b0, y1), [-ax, 0, -ay]);
  f(P(a1, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a1, b0, y1), [ax, 0, ay]);
  f(P(a0, b0, y0), P(a1, b0, y0), P(a1, b1, y0), P(a0, b1, y0), [0, -1, 0]);
}

// Does the point (x, z) lie in the outline?
function inside(P, x, z) {
  let c = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    if (P[i + 1] > z !== P[j + 1] > z && x < ((P[j] - P[i]) * (z - P[i + 1])) / (P[j + 1] - P[i + 1]) + P[i]) c = !c;
  }
  return c;
}

// Is another house built against its long sides, while its short ones are
// free? (the box is given around cx, cz)
function terraced(box, list, self, cx, cz) {
  const { ux, uz, A, B } = box, X = box.cx + cx, Z = box.cz + cz, near = list.filter((o) => o !== self && o.pts.length > 5 && Math.abs(o.cx - X) < 40 && Math.abs(o.cz - Z) < 40);
  if (!near.length) return false;
  // how much of the side is taken, 0 to 3
  const side = (dx, dz, tx, tz, off, half) => [-0.55, 0, 0.55].filter((t) => near.some((o) => inside(o.pts, X + dx * off + tx * t * half, Z + dz * off + tz * t * half))).length;
  const vx = -uz, vz = ux, l1 = side(vx, vz, ux, uz, B + 0.8, A), l2 = side(-vx, -vz, ux, uz, B + 0.8, A);
  if (l1 + l2 < 3 || Math.max(l1, l2) < 2) return false;
  const s1 = side(ux, uz, vx, vz, A + 0.8, B), s2 = side(-ux, -uz, vx, vz, A + 0.8, B);
  return s1 + s2 < 3;
}

// Two slopes on each side of a ridge, the long axis of the box around the
// building, as a height over the ground: the walls rise up to it and the
// roof is cut to the outline of the building, so they always meet, whatever
// the outline (few houses are true rectangles).
function twoSlopes(box, eave, rise) {
  const { cx, cz, ux, uz, B } = box, vx = -uz, vz = ux, slope = rise / B, ridge = eave + rise;
  const across = (x, z) => (x - cx) * vx + (z - cz) * vz;
  return { ux, uz, vx, vz, slope, ridge, across, along: (x, z) => (x - cx) * ux + (z - cz) * uz, at: (x, z) => ridge - slope * Math.abs(across(x, z)) };
}

// The outline [x0, z0, x1, z1...] without the points less than `tol` metres
// off the line between their neighbours.
function plainOutline(pts, tol) {
  let q = [];
  for (let k = 0; k < pts.length; k += 2) q.push([pts[k], pts[k + 1]]);
  for (let pass = 0; pass < 3 && q.length > 4; pass++) {
    const m = q.length, keep = [];
    for (let k = 0; k < m; k++) {
      const p = keep.length ? keep[keep.length - 1] : q[(k + m - 1) % m], c = q[k], n = q[(k + 1) % m];
      const dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz);
      const off = l > 0.01 ? Math.abs((c[0] - p[0]) * dz - (c[1] - p[1]) * dx) / l : 0;
      if (off < tol && m - k + keep.length > 4) continue;
      keep.push(c);
    }
    if (keep.length === m) break;
    q = keep;
  }
  return new Float64Array(q.flat());
}

const SOFFIT = [new THREE.Color(0.52, 0.46, 0.38), new THREE.Color(0.3, 0.19, 0.11)]; // boards under the eaves: painted, or the wood of a chalet
const ROOF_THICK = 0.2;

function pitchedRoof(roof, shape, pts, over, rc, gMin, style, rnd = null) {
  const { ux, uz, vx, vz, slope } = shape;
  // (the roof passes over the small steps of the walls)
  const qf = plainOutline(pts, 0.3), m = qf.length / 2, q = [];
  for (let k = 0; k < m; k++) q.push([qf[k * 2], qf[k * 2 + 1]]);
  // each side moved outwards: the eaves by `over`, the gable ends less
  const sides = q.map((p, k) => {
    const n = q[(k + 1) % m], dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz) || 1e-6;
    const nx = dz / l, nz = -dx / l, end = Math.abs(nx * ux + nz * uz) > 0.7;
    return { p, n, l, nx, nz, tx: dx / l, tz: dz / l, end, o: end ? over * 0.6 : over };
  });
  const out = q.map((p, k) => {
    const e = sides[(k + m - 1) % m], f = sides[k];
    const det = e.nx * f.nz - e.nz * f.nx;
    let dx, dz;
    if (Math.abs(det) < 0.2) {
      dx = ((e.nx + f.nx) / 2) * f.o;
      dz = ((e.nz + f.nz) / 2) * f.o;
    } else {
      dx = (e.o * f.nz - f.o * e.nz) / det;
      dz = (f.o * e.nx - e.o * f.nx) / det;
    }
    const l = Math.hypot(dx, dz), most = over * 2.2;
    const k1 = l > most ? most / l : 1;
    return [p[0] + dx * k1, p[1] + dz * k1];
  });
  const d = out.map((p) => shape.across(p[0], p[1]));
  const nl = Math.hypot(1, slope);
  const soffit = SOFFIT[style === 1 || style === 6 ? 1 : 0];
  const gutter = rnd && over > 0.2 ? GUTTER[Math.floor(rnd() * GUTTER.length)] : null;
  for (const s of [-1, 1]) {
    // the part of the roof on this side of the ridge
    const poly = [];
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m, a = d[k] * s, b = d[j] * s;
      if (a >= 0) poly.push(out[k]);
      if (a * b < 0) {
        const t = a / (a - b);
        poly.push([out[k][0] + (out[j][0] - out[k][0]) * t, out[k][1] + (out[j][1] - out[k][1]) * t]);
      }
    }
    if (poly.length < 3) continue;
    const nrm = [(vx * s * slope) / nl, 1 / nl, (vz * s * slope) / nl], under = [-nrm[0], -nrm[1], -nrm[2]];
    const Y = poly.map((p) => shape.at(p[0], p[1]));
    const uv = poly.map((p) => [shape.along(p[0], p[1]) / 0.6, (Math.abs(shape.across(p[0], p[1])) * nl) / 0.5]);
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
    } catch {
      continue;
    }
    for (const [a, b, c] of tris) {
      const P = (k, h) => [poly[k][0], Y[k] - h, poly[k][1]];
      roof.tri(P(a, 0), P(b, 0), P(c, 0), nrm, uv[a], uv[b], uv[c], rc);
      roof.tri(P(a, ROOF_THICK), P(b, ROOF_THICK), P(c, ROOF_THICK), under, GUTTER_UV, GUTTER_UV, GUTTER_UV, soffit);
    }
    // the edges of the roof: a board under the eaves with its gutter, the
    // edge of the tiles on the gables
    for (let k = 0; k < poly.length; k++) {
      const j = (k + 1) % poly.length, p = poly[k], n = poly[j];
      if (Math.abs(shape.across(p[0], p[1])) + Math.abs(shape.across(n[0], n[1])) < 0.02) continue; // the ridge
      const dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const nx = dz / l, nz = -dx / l, end = Math.abs(nx * ux + nz * uz) > 0.7;
      roof.quad([p[0], Y[k] - ROOF_THICK, p[1]], [n[0], Y[j] - ROOF_THICK, n[1]], [n[0], Y[j], n[1]], [p[0], Y[k], p[1]], [nx, 0, nz], [0, 0], [1, 0], [1, 0.1], [0, 0.1], end ? rc : tmpCol.setRGB(0.25, 0.2, 0.16));
      if (gutter && !end && l > 1 && Math.abs(Y[k] - Y[j]) < 0.5) {
        const H = (w, y, o, h) => [w[0] + nx * o, y + h, w[1] + nz * o], g = GUTTER_UV;
        const face = (a, b, c, e, fn) => roof.quad(a, b, c, e, fn, g, g, g, g, gutter);
        face(H(p, Y[k], 0.13, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(p, Y[k], 0.13, -0.03), [nx, 0, nz]);
        face(H(p, Y[k], 0, -0.16), H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(p, Y[k], 0.13, -0.16), [0, -1, 0]);
        face(H(p, Y[k], 0, -0.16), H(p, Y[k], 0.13, -0.16), H(p, Y[k], 0.13, -0.03), H(p, Y[k], 0, -0.03), [-dx / l, 0, -dz / l]);
        face(H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(n, Y[j], 0, -0.03), [dx / l, 0, dz / l]);
      }
    }
    // a downpipe from the gutter to the ground, down the longest wall
    if (gutter) {
      let w = null;
      for (const e of sides) if (!e.end && (e.nx * vx + e.nz * vz) * s > 0 && (!w || e.l > w.l)) w = e;
      if (w && w.l > 2) {
        const P = (a, b, y) => [w.p[0] + w.tx * a + w.nx * b, y, w.p[1] + w.tz * a + w.nz * b];
        const at = rnd() < 0.5 ? 0.3 : w.l - 0.3, top = P(at, w.o, 0), yE = shape.at(top[0], top[2]);
        localBox(roof, P, w.tx, w.tz, w.nx, w.nz, at - 0.045, at + 0.045, 0.06, 0.15, gMin - 0.2, yE - 0.32, gutter);
        // the elbow back to the gutter
        localBox(roof, P, w.tx, w.tz, w.nx, w.nz, at - 0.04, at + 0.04, 0.06, w.o + 0.06, yE - 0.32, yE - 0.15, gutter);
      }
    }
  }
}

function flatRoof(roof, pts, eave, rc) {
  const m = pts.length / 2;
  const contour = [];
  for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(pts[k * 2], pts[k * 2 + 1]));
  let tris;
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  const up = [0, 1, 0];
  const y = eave + 0.15;
  for (const [a, b, c] of tris) {
    roof.tri([pts[a * 2], y, pts[a * 2 + 1]], [pts[b * 2], y, pts[b * 2 + 1]], [pts[c * 2], y, pts[c * 2 + 1]], up, [pts[a * 2] / 4, pts[a * 2 + 1] / 4], [pts[b * 2] / 4, pts[b * 2 + 1] / 4], [pts[c * 2] / 4, pts[c * 2 + 1] / 4], rc);
  }
  // parapet edge
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % m;
    const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nrm = [(bz - az) / len, 0, -(bx - ax) / len];
    roof.quad([ax, eave - 0.1, az], [bx, eave - 0.1, bz], [bx, y + 0.35, bz], [ax, y + 0.35, az], nrm, [0, 0], [len / 3, 0], [len / 3, 0.1], [0, 0.1], tmpCol.setRGB(0.55, 0.54, 0.52));
  }
}

function markMask(mask, S, pts, x0, z0) {
  const m = pts.length / 2;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let k = 0; k < m; k++) {
    a0 = Math.min(a0, pts[k * 2]);
    a1 = Math.max(a1, pts[k * 2]);
    b0 = Math.min(b0, pts[k * 2 + 1]);
    b1 = Math.max(b1, pts[k * 2 + 1]);
  }
  // the box around the building plus 4 m, and its shadow on the photo
  // (to the north, where the dark ground is not a forest)
  const i0 = Math.max(0, Math.floor(a0 - x0 - 4)), i1 = Math.min(S - 1, Math.ceil(a1 - x0 + 4));
  const j0 = Math.max(0, Math.floor(b0 - z0 - 12)), j1 = Math.min(S - 1, Math.ceil(b1 - z0 + 4));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) mask[j * S + i] = 1;
}
