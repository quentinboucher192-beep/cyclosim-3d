// Real buildings in 3D (IGN BD TOPO, France): each outline is raised to its
// real wall height, with a gable roof (most houses and chalets) or a flat
// roof, painted facades (house, chalet, block of flats, shed, church) and
// the roof colour read on the aerial photo.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow } from './weather.js';
import { makeFacadeMaterials } from './facades.js';
import { makeRoofMaterial, forgetWalls, opening, thing, sizeOf } from './walls.js';
import { photoLevel } from './photomats.js';
import { country, houseLook, roofLook, PLAIN, layerOf } from './houselook.js';
import { Fronts, makeFrontMaterials, disposeFrontMaterials, ownRandom } from './fronts.js';
import { shopFronts } from './shops.js';
import { Numbers } from './numbers.js';

const SHOP_H = 3.6; // ground floor of shops in town

export function makeBuildingMaterials(antialias = false) {
  const walls = makeFacadeMaterials(withCloudShadow);
  const roof = makeRoofMaterial(withCloudShadow);
  return { walls, roof, fronts: makeFrontMaterials(antialias) };
}

export function disposeBuildingMaterials(m) {
  for (const w of m.walls) {
    if (w.userData.arrays) {
      w.userData.arrays.colour.dispose();
      w.userData.arrays.info.dispose();
    }
    w.dispose();
  }
  forgetWalls();
  m.roof.dispose();
  disposeFrontMaterials(m.fronts);
}

// ------------------------------------------------------------ geometry ---
class Builder {
  // more: names of the numbers that go with each corner (four each, `cur`)
  constructor(more = []) {
    this.main = this.to = this._list(more);
    this.small = this._list(more); // (what can only be seen from near)
    this.cur = more.map(() => [0, 0, 0, 0]);
  }
  _list(more) {
    const list = () => new Numbers(Float32Array);
    return { p: list(), n: list(), uv: list(), c: list(), more: more.map((name) => [name, list()]) };
  }
  // from now on, small things? (gutters, ridges, pots...)
  near(on) {
    this.to = on ? this.small : this.main;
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
    const to = this.to, o = to.p.room(9), q = to.uv.room(6), P = to.p.a, U = to.uv.a;
    to.n.room(9);
    to.c.room(9);
    const N = to.n.a, C = to.c.a;
    for (let k = 0; k < 3; k++) {
      const v = k ? (k > 1 ? c : b) : a, u = k ? (k > 1 ? uc : ub) : ua, t = k ? (k > 1 ? colC : colB) : col, e = o + k * 3;
      P[e] = v[0];
      P[e + 1] = v[1];
      P[e + 2] = v[2];
      N[e] = nrm[0];
      N[e + 1] = nrm[1];
      N[e + 2] = nrm[2];
      C[e] = t.r;
      C[e + 1] = t.g;
      C[e + 2] = t.b;
      U[q + k * 2] = u[0];
      U[q + k * 2 + 1] = u[1];
    }
    for (let i = 0; i < to.more.length; i++) {
      const l = to.more[i][1], s = l.room(12), m = l.a, w = this.cur[i];
      for (let k = 0; k < 12; k++) m[s + k] = w[k & 3];
    }
  }
  // a, b at the bottom, c, d at the top; colTop for c and d (shading)
  quad(a, b, c, d, nrm, ua, ub, uc, ud, col, colTop = col) {
    this.tri(a, b, c, nrm, ua, ub, uc, col, col, colTop);
    this.tri(a, c, d, nrm, ua, uc, ud, col, colTop, colTop);
  }
  // (a job, as the next one)
  *geometry() {
    const { main: a, small: b } = this;
    if (!a.p.n) return null;
    const g = new THREE.BufferGeometry();
    const put = (name, u, v, n) => g.setAttribute(name, new THREE.BufferAttribute(u.all(v), n));
    put('position', a.p, b.p, 3);
    put('normal', a.n, b.n, 3);
    yield;
    put('uv', a.uv, b.uv, 2);
    put('color', a.c, b.c, 3);
    yield;
    for (const [i, [name, v]] of a.more.entries()) put(name, v, b.more[i][1], 4);
    yield;
    g.computeBoundingSphere();
    return g;
  }
  *mesh(mat) {
    const g = yield* this.geometry();
    if (!g) return null;
    const m = new THREE.Mesh(g, mat), n = this.main.p.n / 3;
    if (this.small.p.n) {
      // (the small things come last: left out from afar, where they are
      // thinner than a point of the picture)
      g.computeBoundingBox();
      m.onBeforeRender = (r, scene, camera) => {
        EYE.setFromMatrixPosition(camera.matrixWorld).sub(AT.setFromMatrixPosition(m.matrixWorld));
        g.setDrawRange(0, g.boundingBox.distanceToPoint(EYE) < photoLevel().gutters ? Infinity : n);
      };
      m.onBeforeShadow = () => g.setDrawRange(0, Infinity);
    }
    return m;
  }
}
const EYE = new THREE.Vector3(), AT = new THREE.Vector3();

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
  const wall = new Builder(['aBld', 'aWal', 'aWaB', 'aGnd']), shop = new Builder(['aBld']);
  const roof = new Builder(['aRoof']), fronts = new Fronts();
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
    const ground = [];
    for (let k = 0; k < m; k++) {
      const h = field.height(pts[k * 2] + cx, pts[k * 2 + 1] + cz, info);
      ground.push(h);
      dMin = Math.min(dMin, info.d);
      gMin = Math.min(gMin, h);
      gMax = Math.max(gMax, h);
      gSum += h;
    }
    // village streets are narrow: a wall may stand right at the verge, but
    // never on the asphalt (GPS tracks can be a few metres off)
    field.height(b.cx, b.cz, info);
    if (dMin < 4.0 || info.d < 4.0) continue;
    const base = gMin - 0.4, steep = gMax - gMin;
    const wallH = Math.max(2.6, b.wall > 0 ? b.wall : b.use === 'X' ? 3 : 6.5);
    // (the map gives the height of the eaves above the LOWEST ground. The houses of
    // a steep slope are dug into it: those seen from afar, from below, up to the roof)
    const eave = Math.max(gMin + wallH, dMin < 230 ? gMax + Math.max(1.2, Math.min(2.3, 2.9 - 0.25 * steep)) : gSum / m + 1.6);
    const style = styleOf(b, gSum / m, rnd);
    // shops at the foot of town buildings (more often along the road)
    const shops = (style === 2 || style === 6) && eave - gMin > SHOP_H + 3 && (b.use === 'C' || rnd() < (dMin < 25 ? 0.7 : 0.25));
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
    // ---- what it is made of. Its floors start at the highest ground around
    // it (on top of the shops): lower down the slope, a foot of masonry, and
    // windows of a lower floor where there is room for them. Where it is steep
    // they hang from the eaves, as many as there are in truth: below them, a
    // blind wall of the stone of the country
    const dug = !shops && (steep > 2.2 || eave - gMax < 2.25), foot = shops ? gMin + SHOP_H : dug ? eave - wallH : gMax, high = eave - foot;
    const [lat, lon] = field.geo && field.geo.latLon ? field.geo.latLon(b.cx, b.cz) : [45.2, 5.7];
    const where = country(lat, lon, gSum / m), rc = roofColour(b, pixels, P, S, x0, z0, style, rnd);
    const look = houseLook({ style, where, h: high, area: Math.abs(area), shops, red: rc.r > rc.b * 1.45 + 0.012, rnd: own, force: b.look });
    const floors = style === 4 ? 1 : Math.max(1, Math.floor((high + 0.35) / (look.floor - 0.2)));
    const fh = style === 4 ? 12 : Math.min(high / floors, look.floor * 1.15), wallCol = tmpCol.setRGB(...look.tint).clone();
    const front = shops || (style === 1 && !seen) ? null : entrance(pts, ground, foot, look, field, info, { cx, cz, mates, box: roofShape && box, high, own });
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nrm = [(bz - az) / len, 0, -(bx - ax) / len];
      // a whole number of bays, so that no window is cut by a corner (their
      // windows keep their true size: the wall between them makes up for it)
      const nb = Math.round(len / look.bay), bw = nb ? len / nb : len * 4;
      // the top of the wall: the eave, or the slope of the roof above it,
      // with a point where the wall passes under the ridge
      // (flat: it goes on above the roof, a low wall around it)
      const ya = roofShape ? roofShape.at(ax, az) : eave + RIM, yb = roofShape ? roofShape.at(bx, bz) : eave + RIM;
      let peak = null, peakAt = -1, attic = 0;
      const gEnd = roofShape && Math.abs(nrm[0] * box.ux + nrm[2] * box.uz) > 0.9;
      const gable = gEnd || (!roofShape && len < 4.5), key = Math.floor(rnd() * 4096), eaveRel = Math.min(ya, yb) - foot;
      if (roofShape) {
        const da = roofShape.across(ax, az), db = roofShape.across(bx, bz);
        if (da * db < 0 && Math.min(Math.abs(da), Math.abs(db)) > 0.05) {
          const t = da / (da - db);
          peak = [[ax + (bx - ax) * t, roofShape.ridge, az + (bz - az) * t], [len * t, roofShape.ridge - foot]];
          // (a small opening under the ridge)
          const y = Math.min(eaveRel + 0.3, roofShape.ridge - foot - roofShape.slope * 0.75 - 1.0);
          if (gEnd && style !== 4 && y > eaveRel - 0.35 && y > 1.6 && brnd * 7 % 1 < 0.72) {
            peakAt = len * t;
            attic = y;
          }
        }
      }
      let balc = false, open = false;
      if (seen && nb >= 1 && len > 2.6) {
        open = !faced(mates, ax + cx, az + cz, bx + cx, bz + cz, nrm);
        const p = own();
        balc = open && floors > 1 && look.floorDoor !== 'none' && (style === 1 ? p < (gEnd ? 0.85 : 0.3) : style === 2 ? !gable && p < (look.kind === 'modern' ? 0.85 : 0.3) : style === 6 ? nb > 1 && p < (gable ? 0.3 : 0.9) : style === 0 && look.kind === 'modern' && !gable && p < 0.22);
      }
      const door = front && front.door.k === k ? front.door.c : 31, garage = front && front.garage && front.garage.k === k ? front.garage.c : 31;
      const w = { look: look.k, key, bNum, door, garage, balc, blank: Math.min(15, look.blank + (gable && style !== 4 ? 6 : 0) + (seen && !open && len > 2.6 ? 8 : 0)), closed: Math.min(15, look.closed), bw, fh, eaveRel, g0: shops ? -50 : ground[k] - foot, g1: shops ? -50 : ground[j] - foot };
      // (the box of the meter and that of the letters, beside the door of a house)
      const meter = door < 31 && style === 0 && bw > 2.7 && ((brnd * 5.7) % 1 < 0.55) && foot + w.g0 + ((w.g1 - w.g0) * (door + 0.5)) / nb > foot - 0.5 ? 4194304 : 0;
      wall.cur[0] = [fh, brnd, eaveRel, key / 4096 + (gable ? 2 : 0) + (balc ? 4 : 0)];
      wall.cur[1] = [look.c0, look.c1, look.c2 + meter + door + 32 * (door < 31 ? thing(look.door) : 31) + 1024 * garage + 32768 * (garage < 31 ? thing(look.garage) : 31), look.c3 + 32768 * w.blank + 524288 * w.closed];
      wall.cur[2] = [look.split, bw, len, Math.min(look.age, 1.99) + 2 * (balc ? deckOf(style, look, own) : 0)];
      wall.cur[3] = [w.g0, w.g1, peakAt, attic];
      if (open) {
        yield;
        fronts.on(ax, az, bx, bz, nrm);
        yield* dressFront(fronts, w, { style, look, nb, len, floors, own, foot, near: seen > 1 });
        if (door < 31 && seen > 1) steps(fronts, (door + 0.5) * bw, foot, foot + w.g0 + ((w.g1 - w.g0) * (door + 0.5) * bw) / len, look, own);
      }
      let y0 = base;
      if (dug && foot - gMin > 0.7) {
        y0 = foot;
        if (Math.min(ground[k], ground[j]) < foot - 0.1) {
          const cur = [...wall.cur], b0 = [ax, base, az], b1 = [bx, foot, bz], u0 = [0, base - foot], u1 = [len, 0], c = 0.82 + 0.25 * brnd;
          wall.cur = [[fh, brnd, 99, key / 4096], [look.rock * 33, 0, 0, 0], [0, len * 4, len, look.age], [w.g0, w.g1, -1, 0]];
          tmpCol.setRGB(c, c * 0.985, c * 0.96);
          wall.tri(b0, [bx, base, bz], b1, nrm, u0, [len, base - foot], u1, tmpCol);
          wall.tri(b0, b1, [ax, foot, az], nrm, u0, u1, [0, 0], tmpCol);
          wall.cur = cur;
        }
      }
      if (shops) {
        // shops on the ground floor, the flats above
        y0 = gMin + SHOP_H;
        yield;
        if (open) fronts.on(ax, az, bx, bz, nrm);
        shopFronts(shop, open ? fronts : null, { ax, az, bx, bz, nrm, len, nb, y: gMin, cx, cz, field, tint: wallCol, plaster: (brnd * 11.3) % 1 > 0.5, seed: (brnd + k * 0.0137) % 1, open: !seen || open });
      }
      const lo = [ax, y0, az], hi = [bx, yb, bz], uLo = [0, y0 - foot], uHi = [len, yb - foot];
      wall.tri(lo, [bx, y0, bz], hi, nrm, uLo, [len, y0 - foot], uHi, wallCol);
      if (peak) {
        wall.tri(lo, hi, peak[0], nrm, uLo, uHi, peak[1], wallCol);
        wall.tri(lo, peak[0], [ax, ya, az], nrm, uLo, peak[1], [0, ya - foot], wallCol);
      } else wall.tri(lo, hi, [ax, ya, az], nrm, uLo, uHi, [0, ya - foot], wallCol);
    }
    // ---- its roof
    yield;
    const rl = roofLook({ style, where, rc, flat: !roofShape, wide: Math.abs(area) > 500, rnd: own, force: b.lookRoof });
    if (roofShape) {
      pitchedRoof(roof, roofShape, pts, style === 1 ? 0.9 : style === 6 ? 0.7 : style === 3 ? 0.25 : 0.42, rl, gMin, style, style !== 4 ? own : null, brnd);
      if (dMin < 600 && style !== 3 && style !== 4) chimneys(roof, roofShape, pts, rl, look, brnd, own, seen);
      if (seen > 1 && (style === 0 || style === 2) && rise > 1.9 && own() < 0.4) skylights(roof, roofShape, pts, own);
    } else flatRoof(roof, pts, eave, rl, look, brnd);
    // ---- ground taken (trees stay away)
    markMask(mask, S, b.pts, x0, z0);
  }
  const group = new THREE.Group();
  for (const [b, mat] of [[wall, mats.walls[0]], [shop, mats.walls[1]], [roof, mats.roof]]) {
    const mesh = yield* b.mesh(mat);
    if (!mesh) continue;
    mesh.castShadow = mesh.receiveShadow = !!shadows;
    group.add(mesh);
    yield;
  }
  for (const mesh of yield* fronts.meshes(mats.fronts, shadows)) group.add(mesh);
  return { group, mask };
}

const WHITE = new THREE.Color(1, 1, 1);

// Where the door is, and the garage: on the side of the road, where the
// ground is level with the floor. { door: { k: wall, c: bay }, garage }
function entrance(pts, ground, foot, look, field, info, { cx, cz, mates, box, high, own }) {
  const m = pts.length / 2, all = [];
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % m, ax = pts[k * 2], az = pts[k * 2 + 1], dx = pts[j * 2] - ax, dz = pts[j * 2 + 1] - az, len = Math.hypot(dx, dz), nb = Math.round(len / look.bay);
    if (nb < 1 || nb > 30) continue;
    const n = [dz / len, 0, -dx / len], bw = len / nb;
    if (mates && faced(mates, ax + cx, az + cz, ax + dx + cx, az + dz + cz, n)) continue;
    let d = 0;
    if (mates) {
      field.height(ax + dx / 2 + n[0] * 3 + cx, az + dz / 2 + n[2] * 3 + cz, info);
      d = info.d;
    }
    const end = box && Math.abs(n[0] * box.ux + n[2] * box.uz) > 0.9;
    for (let c = 0; c < nb; c++) {
      const t = (c + 0.5) / nb, drop = foot - (ground[k] + (ground[j] - ground[k]) * t);
      all.push({ k, c, bw, drop, s: -d - 5 * Math.max(0, drop - 0.1) + Math.min(len, 12) * 0.3 - (end ? 2 : 0) - 1.4 * Math.abs(c - (nb - 1) / 2) * (nb % 2 ? 1 : 0.5) + own() * 1.5 });
    }
  }
  const best = (f) => all.reduce((a, q) => (f(q) && (!a || q.s > a.s) ? q : a), null);
  const door = best((q) => q.drop < 1.3 && q.drop > -0.3);
  if (!door) return null;
  const need = look.garage ? sizeOf(thing(look.garage)).w + 0.35 : 0;
  const garage = look.garage && high > sizeOf(thing(look.garage)).h + 0.1 ? best((q) => q.bw >= need && q.drop < 0.35 && q.drop > -0.3 && !(q.k === door.k && q.c === door.c)) : null;
  return { door, garage };
}

// The steps up to a door that is above the ground.
const STEP = [new THREE.Color(0.47, 0.44, 0.39), new THREE.Color(0.54, 0.49, 0.41), new THREE.Color(0.42, 0.395, 0.355)];
function steps(fr, at, foot, ground, look, own) {
  const drop = foot - ground, n = Math.min(7, Math.round(drop / 0.17));
  if (n < 1) return;
  const col = STEP[Math.floor(own() * STEP.length)], w = 0.72, h = drop / n;
  for (let i = 0; i < n; i++) fr.box(at - w, at + w, 0, 0.42 + 0.28 * i, foot - h * i - h, foot - h * i - 0.004, col, 0);
  fr.box(at - w, at + w, 0, 0.42 + 0.28 * (n - 1), ground - 0.3, ground, col, 0);
}

// Is there another building right in front of the wall?
function faced(mates, ax, az, bx, bz, n) {
  for (const t of [0.12, 0.5, 0.88]) {
    const x = ax + (bx - ax) * t + n[0] * 1.5, z = az + (bz - az) * t + n[2] * 1.5;
    if (mates.some((o) => inside(o.pts, x, z))) return true;
  }
  return false;
}

// What goes for the whole house: flowers or not, balconies all along or not.
const houseOf = (own, style) => own.house || (own.house = { garden: own() < (style === 1 ? 0.4 : style === 0 || style === 6 ? 0.24 : 0.08), whole: own() < 0.5 });
// Which balconies stand out of a wall (their shade: wlDeck in walls.js).
const deckOf = (style, look, own) => (style === 1 ? 1 : style === 6 ? 2 : style === 2 && look.kind !== 'modern' ? 3 : style === 0 || !houseOf(own, style).whole ? 4 : 5);

// Balconies and flowers on one wall, at the windows the shader draws there:
// the same sizes, the same ones left out.
// (a job)
function* dressFront(fr, w, { style, look, nb, len, floors, own, foot, near }) {
  const house = houseOf(own, style);
  const garden = near && house.garden;
  for (let f = 0; f < floors; f++) {
    if (f) yield;
    let whole = null, doors = [];
    for (let c = 0; c < nb; c++) {
      const o = opening(w, c, f);
      if (!o) continue;
      const mid = (o.x0 + o.x1) / 2;
      if (o.bal) {
        if (style === 2 && look.kind !== 'modern') fr.balcony(mid - 0.95, mid + 0.95, foot + o.y0 - 0.03, 0.55, 'stone', own);
        else if (style === 0 || (style === 2 && !house.whole)) fr.balcony(Math.max(0.1, mid - 1.35), Math.min(len - 0.1, mid + 1.35), foot + o.y0 - 0.03, 1.1, 'concrete', own);
        else {
          whole = foot + o.y0 - 0.03;
          doors.push(mid);
        }
      } else if (garden && o.sill && !o.closed && own() < 0.8) fr.flowers(o.x0 + 0.06, o.x1 - 0.06, 0.012, foot + o.y0 + 0.004, own);
    }
    if (whole === null) continue;
    // all along the wall
    const t0 = 0.12, t1 = len - 0.12;
    if (style === 1) fr.balcony(t0, t1, whole, 1.1, 'wood', own);
    else if (style === 6) fr.balcony(t0, t1, whole, 1.25, 'boards', own);
    else fr.balcony(t0, t1, whole, 1.15, 'concrete', own);
    if (garden && style !== 2) for (let t = t0 + 0.3; t < t1 - 1.3; t += 1.15 + own() * 0.9) if (doors.every((d) => Math.abs(t + 0.5 - d) > 0.5) || own() < 0.6) fr.flowers(t, t + 0.95, (style === 1 ? 1.1 : 1.25) - 0.02, whole + 0.62, own);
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

const GUTTER = [new THREE.Color(0.27, 0.285, 0.295), new THREE.Color(0.08, 0.045, 0.028), new THREE.Color(0.5, 0.5, 0.48), new THREE.Color(0.2, 0.1, 0.055), new THREE.Color(0.2, 0.21, 0.22)];

// A box along the local axes of a building (P maps a, b, y to the world):
// a0..a1 along the ridge, b0..b1 across, y0..y1; the faces seen from
// outside, and from below or from above.
function localBox(bld, P, ax, ay, bx, by, a0, a1, b0, b1, y0, y1, col, { top = false, foot = !top } = {}) {
  const A = a1 - a0, B = b1 - b0, H = y1 - y0;
  const f = (p0, p1, p2, p3, n, w, h) => bld.quad(p0, p1, p2, p3, n, [0, h], [w, h], [w, 0], [0, 0], col);
  f(P(a0, b0, y0), P(a1, b0, y0), P(a1, b0, y1), P(a0, b0, y1), [-bx, 0, -by], A, H);
  f(P(a0, b1, y0), P(a1, b1, y0), P(a1, b1, y1), P(a0, b1, y1), [bx, 0, by], A, H);
  f(P(a0, b0, y0), P(a0, b1, y0), P(a0, b1, y1), P(a0, b0, y1), [-ax, 0, -ay], B, H);
  f(P(a1, b0, y0), P(a1, b1, y0), P(a1, b1, y1), P(a1, b0, y1), [ax, 0, ay], B, H);
  if (foot) f(P(a0, b0, y0), P(a1, b0, y0), P(a1, b1, y0), P(a0, b1, y0), [0, -1, 0], A, B);
  if (top) f(P(a0, b0, y1), P(a1, b0, y1), P(a1, b1, y1), P(a0, b1, y1), [0, 1, 0], A, B);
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
  return { cx, cz, ux, uz, vx, vz, slope, ridge, across, along: (x, z) => (x - cx) * ux + (z - cz) * uz, at: (x, z) => ridge - slope * Math.abs(across(x, z)) };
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

// what is under the eaves and along the edges of a roof
const SOFFIT = [new THREE.Color(0.42, 0.37, 0.3), new THREE.Color(0.2, 0.125, 0.07), new THREE.Color(0.55, 0.54, 0.51), new THREE.Color(0.13, 0.085, 0.055)];
const ROOF_THICK = 0.13;

function pitchedRoof(roof, shape, pts, over, look, gMin, style, rnd = null, num = 0) {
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
  const soffit = SOFFIT[style === 1 || style === 6 ? (rnd && rnd() < 0.5 ? 3 : 1) : Math.floor(num * 13) % 3];
  const gutter = rnd && over > 0.2 ? GUTTER[Math.floor(rnd() * GUTTER.length)] : null;
  const rc = tmpCol.setRGB(...look.tint).clone(), edge = tmpCol.setRGB(...look.ridge).clone();
  const tiles = [look.id, num, look.moss, 0], plain = [PLAIN, num, 0, 0], row = [PLAIN, num, 0, look.clay ? 1 : 0];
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
    const uv = poly.map((p) => [shape.along(p[0], p[1]) * s, Math.abs(shape.across(p[0], p[1])) * nl]);
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
    } catch {
      continue;
    }
    for (const [a, b, c] of tris) {
      const P = (k, h) => [poly[k][0], Y[k] - h, poly[k][1]];
      roof.cur[0] = tiles;
      roof.tri(P(a, 0), P(b, 0), P(c, 0), nrm, uv[a], uv[b], uv[c], rc);
      roof.cur[0] = plain;
      roof.tri(P(a, ROOF_THICK), P(b, ROOF_THICK), P(c, ROOF_THICK), under, uv[a], uv[b], uv[c], soffit);
    }
    // the edges of the roof: a board under the eaves with its gutter, the
    // edge of the tiles on the gables
    for (let k = 0; k < poly.length; k++) {
      const j = (k + 1) % poly.length, p = poly[k], n = poly[j];
      const dx = n[0] - p[0], dz = n[1] - p[1], l = Math.hypot(dx, dz);
      if (Math.abs(shape.across(p[0], p[1])) + Math.abs(shape.across(n[0], n[1])) < 0.02) {
        // the ridge, once: a row of round tiles, or a folded sheet
        if (s < 0 || l < 0.3) continue;
        roof.near(true);
        roof.cur[0] = row;
        const w = look.clay ? 0.15 : 0.12, up = look.clay ? 0.075 : 0.035, tx = (dx / l) * 0.04, tz = (dz / l) * 0.04;
        const R = (q, e, o, h) => [q[0] + tx * e + vx * o, shape.ridge + h, q[1] + tz * e + vz * o], lo = -slope * w + 0.012;
        for (const q of [-1, 1]) {
          roof.quad(R(p, -1, q * w, lo), R(n, 1, q * w, lo), R(n, 1, q * w * 0.45, up * 0.8), R(p, -1, q * w * 0.45, up * 0.8), [vx * q * 0.75, 0.66, vz * q * 0.75], [0, 0], [l, 0], [l, 0.1], [0, 0.1], edge);
          roof.quad(R(p, -1, q * w * 0.45, up * 0.8), R(n, 1, q * w * 0.45, up * 0.8), R(n, 1, 0, up), R(p, -1, 0, up), [vx * q * 0.3, 0.95, vz * q * 0.3], [0, 0], [l, 0], [l, 0.1], [0, 0.1], edge);
        }
        roof.near(false);
        continue;
      }
      if (l < 0.05) continue;
      const nx = dz / l, nz = -dx / l, end = Math.abs(nx * ux + nz * uz) > 0.7;
      roof.cur[0] = end ? row : plain;
      roof.quad([p[0], Y[k] - ROOF_THICK, p[1]], [n[0], Y[j] - ROOF_THICK, n[1]], [n[0], Y[j], n[1]], [p[0], Y[k], p[1]], [nx, 0, nz], [0, 0.1], [l, 0.1], [l, 0], [0, 0], end ? edge : soffit);
      roof.cur[0] = plain;
      if (gutter && !end && l > 1 && Math.abs(Y[k] - Y[j]) < 0.5) {
        const H = (w, y, o, h) => [w[0] + nx * o, y + h, w[1] + nz * o], g = [0.4, 0.9];
        const face = (a, b, c, e, fn) => roof.quad(a, b, c, e, fn, g, g, g, g, gutter);
        roof.near(true);
        face(H(p, Y[k], 0.13, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(p, Y[k], 0.13, -0.03), [nx, 0, nz]);
        face(H(p, Y[k], 0, -0.16), H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(p, Y[k], 0.13, -0.16), [0, -1, 0]);
        face(H(p, Y[k], 0, -0.16), H(p, Y[k], 0.13, -0.16), H(p, Y[k], 0.13, -0.03), H(p, Y[k], 0, -0.03), [-dx / l, 0, -dz / l]);
        face(H(n, Y[j], 0, -0.16), H(n, Y[j], 0.13, -0.16), H(n, Y[j], 0.13, -0.03), H(n, Y[j], 0, -0.03), [dx / l, 0, dz / l]);
        roof.near(false);
      }
    }
    // a downpipe from the gutter to the ground, down the longest wall
    if (gutter) {
      let w = null;
      for (const e of sides) if (!e.end && (e.nx * vx + e.nz * vz) * s > 0 && (!w || e.l > w.l)) w = e;
      if (w && w.l > 2) {
        const P = (a, b, y) => [w.p[0] + w.tx * a + w.nx * b, y, w.p[1] + w.tz * a + w.nz * b];
        const at = rnd() < 0.5 ? 0.3 : w.l - 0.3, top = P(at, w.o, 0), yE = shape.at(top[0], top[2]);
        roof.near(true);
        localBox(roof, P, w.tx, w.tz, w.nx, w.nz, at - 0.045, at + 0.045, 0.06, 0.15, gMin - 0.2, yE - 0.3, gutter);
        // the elbow back to the gutter
        localBox(roof, P, w.tx, w.tz, w.nx, w.nz, at - 0.04, at + 0.04, 0.06, w.o + 0.06, yE - 0.3, yE - 0.15, gutter);
        roof.near(false);
      }
    }
  }
}

// Chimneys: rendered or in brick, through the roof near its ridge, with
// their cap and their pots.
const CLAY = new THREE.Color(0.27, 0.115, 0.07), CAP = [new THREE.Color(0.34, 0.33, 0.31), new THREE.Color(0.26, 0.25, 0.24)];
function chimneys(roof, shape, pts, look, house, num, rnd, seen) {
  let a0 = Infinity, a1 = -Infinity, w = 0;
  for (let k = 0; k < pts.length; k += 2) {
    const a = shape.along(pts[k], pts[k + 1]);
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    w = Math.max(w, Math.abs(shape.across(pts[k], pts[k + 1])));
  }
  const { ux, uz, vx, vz } = shape, L = a1 - a0;
  if (L < 4 || w < 1.8) return;
  const n = rnd() < 0.12 ? 0 : L > 13 && rnd() < 0.6 ? 2 : 1, brick = rnd() < 0.3, o = pts, ox = shape.cx, oz = shape.cz;
  for (let i = 0; i < n; i++) {
    const t = n === 2 ? (i ? 0.8 : 0.2) : rnd() < 0.5 ? 0.12 + 0.2 * rnd() : 0.68 + 0.2 * rnd(), a = a0 + Math.max(0.5, Math.min(L - 0.5, L * t)), b = (rnd() - 0.5) * Math.min(1.6, w * 0.5);
    const da = 0.24 + 0.05 * rnd(), db = 0.24 + (rnd() < 0.4 ? 0.28 : 0.08) * rnd();
    // (only where the house is: few outlines are true rectangles)
    if (!inside(o, ox + ux * a + vx * b, oz + uz * a + vz * b)) continue;
    const P = (p, q, y) => [ox + ux * p + vx * q, y, oz + uz * p + vz * q];
    const lo = shape.ridge - shape.slope * (Math.abs(b) + db) - 0.12, hi = shape.ridge + 0.55 + 0.5 * rnd();
    roof.cur[0] = [layerOf(brick ? 'brique' : 'crepi'), num, 0.06, 0];
    localBox(roof, P, ux, uz, vx, vz, a - da, a + da, b - db, b + db, lo, hi, brick ? tmpCol.setRGB(1, 0.95, 0.9) : house.a === 'crepi' || house.a === 'lisse' || house.a === 'tyrol' ? tmpCol.setRGB(...house.tint).multiplyScalar(0.92) : tmpCol.setRGB(0.42, 0.39, 0.33), { foot: false });
    roof.cur[0] = [PLAIN, num, 0, 0];
    roof.near(true);
    const cap = CAP[i % 2];
    localBox(roof, P, ux, uz, vx, vz, a - da - 0.05, a + da + 0.05, b - db - 0.05, b + db + 0.05, hi, hi + 0.075, cap, { top: true, foot: seen > 0 });
    const pots = db > 0.36 ? [-0.5, 0.5] : [0];
    if (seen && rnd() < 0.62) for (const q of pots) localBox(roof, P, ux, uz, vx, vz, a - 0.095, a + 0.095, b + q * db - 0.095, b + q * db + 0.095, hi + 0.075, hi + 0.34, CLAY, { top: true });
    else if (seen) {
      // four small posts and a slab
      for (const [p, q] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) localBox(roof, P, ux, uz, vx, vz, a + p * (da - 0.04) - 0.035, a + p * (da - 0.04) + 0.035, b + q * (db - 0.04) - 0.035, b + q * (db - 0.04) + 0.035, hi + 0.075, hi + 0.24, cap, { foot: false });
      localBox(roof, P, ux, uz, vx, vz, a - da - 0.03, a + da + 0.03, b - db - 0.03, b + db + 0.03, hi + 0.24, hi + 0.29, cap, { top: true, foot: true });
    }
    roof.near(false);
  }
}

// Windows in the slope of a roof.
function skylights(roof, shape, pts, rnd) {
  let a0 = Infinity, a1 = -Infinity, w = 0;
  for (let k = 0; k < pts.length; k += 2) {
    const a = shape.along(pts[k], pts[k + 1]);
    a0 = Math.min(a0, a);
    a1 = Math.max(a1, a);
    w = Math.max(w, Math.abs(shape.across(pts[k], pts[k + 1])));
  }
  const { ux, uz, vx, vz, slope, cx, cz } = shape, nl = Math.hypot(1, slope), n = 1 + Math.floor(rnd() * 2.4), h = 1.12, half = 0.39;
  if (a1 - a0 < 5 || w < 2.6) return;
  for (let i = 0; i < n; i++) {
    const s = rnd() < 0.5 ? -1 : 1, a = a0 + (a1 - a0) * ((i + 0.3 + 0.4 * rnd()) / n), b0 = w * 0.28 + 0.3 * rnd(), b1 = b0 + h / nl;
    if (b1 > w - 0.4) continue;
    if (![[-half, b0], [half, b0], [-half, b1], [half, b1]].every(([p, q]) => inside(pts, cx + ux * (a + p) + vx * s * q, cz + uz * (a + p) + vz * s * q))) continue;
    const nrm = [(vx * s * slope) / nl, 1 / nl, (vz * s * slope) / nl], up = 0.07;
    const Q = (p, b, o) => [cx + ux * (a + p) + vx * s * b + nrm[0] * o, shape.ridge - slope * b + nrm[1] * o, cz + uz * (a + p) + vz * s * b + nrm[2] * o];
    roof.cur[0] = [PLAIN, 0.3, 0, 2];
    roof.quad(Q(-half, b1, up), Q(half, b1, up), Q(half, b0, up), Q(-half, b0, up), nrm, [0, 1], [1, 1], [1, 0], [0, 0], WHITE);
    roof.cur[0] = [PLAIN, 0.3, 0, 0];
    const g = tmpCol.setRGB(0.11, 0.112, 0.115).clone(), uv = [0.4, 0.4];
    roof.near(true);
    roof.quad(Q(-half, b1, 0), Q(half, b1, 0), Q(half, b1, up), Q(-half, b1, up), [vx * s, 0, vz * s], uv, uv, uv, uv, g);
    roof.quad(Q(-half, b0, 0), Q(-half, b1, 0), Q(-half, b1, up), Q(-half, b0, up), [-ux, 0, -uz], uv, uv, uv, uv, g);
    roof.quad(Q(half, b0, 0), Q(half, b1, 0), Q(half, b1, up), Q(half, b0, up), [ux, 0, uz], uv, uv, uv, uv, g);
    roof.near(false);
  }
}

const RIM = 0.48; // height of the low wall around a flat roof
function flatRoof(roof, pts, eave, look, house, num) {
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
  const y = eave + RIM - 0.33, rc = tmpCol.setRGB(...look.tint).clone(), side = tmpCol.setRGB(0.36, 0.35, 0.33).clone(), zinc = tmpCol.setRGB(0.3, 0.31, 0.32).clone();
  roof.cur[0] = [look.id, num, look.moss, 0];
  for (const [a, b, c] of tris) {
    const U = (i) => [pts[i * 2], pts[i * 2 + 1]], Q = (i) => [pts[i * 2], y, pts[i * 2 + 1]];
    roof.tri(Q(a), Q(b), Q(c), up, U(a), U(b), U(c), rc);
  }
  // the low wall around it, with its cover of zinc
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % m;
    const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nx = (bz - az) / len, nz = -(bx - ax) / len, t = 0.24;
    const Q = (x, z, o, h) => [x + nx * o, h, z + nz * o];
    roof.cur[0] = [layerOf('crepi'), num, 0, 0];
    roof.quad(Q(ax, az, -t, y), Q(bx, bz, -t, y), Q(bx, bz, -t, y + 0.33), Q(ax, az, -t, y + 0.33), [-nx, 0, -nz], [0, 0.5], [len, 0.5], [len, 0], [0, 0], side);
    roof.cur[0] = [PLAIN, num, 0, 0];
    roof.quad(Q(ax, az, -t - 0.02, y + 0.33), Q(bx, bz, -t - 0.02, y + 0.33), Q(bx, bz, 0.035, y + 0.35), Q(ax, az, 0.035, y + 0.35), [0, 1, 0], [0, 0.3], [len, 0.3], [len, 0], [0, 0], zinc);
    roof.quad(Q(ax, az, 0.035, y + 0.29), Q(bx, bz, 0.035, y + 0.29), Q(bx, bz, 0.035, y + 0.35), Q(ax, az, 0.035, y + 0.35), [nx, 0, nz], [0, 0.1], [len, 0.1], [len, 0], [0, 0], zinc);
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
