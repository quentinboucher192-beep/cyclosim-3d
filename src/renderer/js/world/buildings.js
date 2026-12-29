// Real buildings in 3D (IGN BD TOPO, France): each outline is raised to its
// real wall height, with a gable roof (most houses and chalets) or a flat
// roof, painted facades (house, chalet, block of flats, shed, church) and
// the roof colour read on the aerial photo.
import * as THREE from 'three';
import { Rows } from './rows.js';
import { mulberry32 } from './noise.js';
import { withCloudShadow } from './weather.js';
import { makeFacadeMaterials } from './facades.js';
import { makeRoofMaterial, forgetWalls, opening, thing, sizeOf } from './walls.js';
import { photoLevel } from './photomats.js';
import { country, houseLook, roofLook, PLAIN, layerOf } from './houselook.js';
import { Fronts, makeFrontMaterials, disposeFrontMaterials, ownRandom } from './fronts.js';
import { shopFronts, streetAt, landAt, CORNICE } from './shops.js';
import { layFeet, footAt } from './footing.js';
import { planRoof, buildRoof, innerWalls, polyArea, orientedBox, plainOutline, fewPoints } from './roofs.js';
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

// What the shader knows of the ground along a wall: at its start (cm; with how
// much higher it lies halfway: the fraction), at its end; the opening of its
// gable (cm: where, how high), with the pace and the start of a number that runs
// on all around the house: what the years did does not start again at a corner.
const along = (g0, g1, rise, at, y, pace, from) => [Math.round(g0 * 100) + 0.5 + rise * 0.6, g1, (at > 0 ? Math.round(at * 100) : 0) + pace / 2, (at > 0 ? Math.round(y * 100) : 0) + from];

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
  const rows = new Rows([wall, mats.walls[0]], [shop, mats.walls[1]], [roof, mats.roof], [fronts.solid, mats.fronts.solid], [fronts.cut, mats.fronts.cut]);
  const rnd = mulberry32((Math.floor(x0) * 73856093) ^ (Math.floor(z0) * 19349663));
  const info = {}, tints = []; // (tints: the colours of the houses done)
  for (const b of list) {
    yield;
    if (b.pts.length < 6) continue;
    // outline in tile-local coordinates, counter-clockwise (outward normals),
    // one wall where it only bends by a few centimetres
    const holy = b.use === 'E' || b.nat === 'e';
    let pts = holy ? fewPoints(b.pts, 0.6) : plainOutline(b.pts, 0.12);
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
    const ground = [], bed = []; // (it is laid out on the first; its walls go down to the second: see landAt)
    for (let k = 0; k < m; k++) {
      const h = landAt(field, pts[k * 2] + cx, pts[k * 2 + 1] + cz, info);
      ground.push(h);
      bed.push(field.height(pts[k * 2] + cx, pts[k * 2 + 1] + cz, info));
      dMin = Math.min(dMin, info.d);
      gMin = Math.min(gMin, h);
      gMax = Math.max(gMax, h);
      gSum += h;
    }
    // (where a shelf comes up against it, the house is raised with its land, all of a piece: nothing
    // else in it changes)
    let lift = 0, low = Math.min(...bed);
    for (let k = 0; k < m; k++) {
      lift = Math.max(lift, bed[k] - ground[k]);
      const j = (k + 1) % m, ex = pts[j * 2] - pts[k * 2], ez = pts[j * 2 + 1] - pts[k * 2 + 1], l = Math.hypot(ex, ez);
      if (dMin < 230 && l > 4) for (const t of [0.25, 0.5, 0.75]) {
        const x = pts[k * 2] + ex * t + (ez / l) * 0.2 + cx, z = pts[k * 2 + 1] + ez * t - (ex / l) * 0.2 + cz;
        const land = landAt(field, x, z, info), y = field.height(x, z, info);
        lift = Math.max(lift, y - land);
        if (y < land - 0.03) low = Math.min(low, y);
      }
    }
    if (lift < 0.1) lift = 0;
    for (let k = 0; k < m; k++) ground[k] += lift;
    gMin += lift;
    gMax += lift;
    // village streets are narrow: a wall may stand right at the verge, but
    // never on the asphalt (GPS tracks can be a few metres off)
    field.height(b.cx, b.cz, info);
    if (dMin < 4.0 || info.d < 4.0) continue;
    const deep = Math.max(0, gMin - low), base = gMin - 0.4 - deep, steep = gMax - gMin;
    // (a long building across a steep slope, away from the road: it would look
    // like a wedge stuck in the mountain. It is left out)
    b.out = dMin > 150 && steep > (Math.abs(area) < 260 ? 6.5 : 5);
    let wallH = Math.max(2.6, b.wall > 0 ? b.wall : b.use === 'X' ? 3 : 6.5);
    // (something small and very high, alone: the maps took the tree beside it)
    const most = Math.max(5, 2.3 * Math.sqrt(Math.abs(area)));
    if (!holy && wallH > most && Math.abs(area) < 60) wallH = Math.min(wallH, Math.max(most, 1.5 + list.reduce((h, o) => (o !== b && o.wall > h && Math.hypot(o.cx - b.cx, o.cz - b.cz) < 60 && touches(b, o) ? o.wall : h), 0)));
    // (the map gives the height of the eaves above the LOWEST ground. The houses of
    // a steep slope are dug into it: those seen from afar, from below, up to the roof)
    const eave = Math.max(gMin + wallH, gMax + (dMin < 230 ? Math.max(1.2, Math.min(2.3, 2.9 - 0.25 * steep)) : 1.2));
    const style = styleOf(b, gSum / m, rnd);
    // shops at the foot of town buildings (more often along the road)
    // (a small tower: a transformer, a stair)
    const tower = style !== 4 && Math.abs(area) < 26 && wallH > 1.5 * Math.sqrt(Math.abs(area));
    const shops = !tower && (style === 2 || style === 6) && eave - gMin > SHOP_H + 3 && (b.use === 'C' || rnd() < (dMin < 25 ? 0.7 : 0.25));
    const bNum = Math.floor(rnd() * 65536), brnd = bNum / 65536;
    if (b.out) {
      // (the next ones keep their own numbers all the same)
      roofColour(b, pixels, P, S, x0, z0, style, rnd);
      for (let k = 0; k < m; k++) if (Math.hypot(pts[((k + 1) % m) * 2] - pts[k * 2], pts[((k + 1) % m) * 2 + 1] - pts[k * 2 + 1]) >= 0.05) rnd();
      continue;
    }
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
    const row = !!box && box.A < 11 && terraced(box, list, b, cx, cz);
    if (row) box = { ...box, ux: -box.uz, uz: box.ux, A: box.B, B: box.A };
    let rise = b.roof >= 0 ? b.roof : wallH < 12 ? Math.min(4.4, 1.2 + (box ? box.B : 3) * 0.5) : 0;
    if (style === 1) rise = Math.max(rise, box ? box.B * 0.45 : 2);
    const [lat, lon] = field.geo && field.geo.latLon ? field.geo.latLon(b.cx, b.cz) : [45.2, 5.7];
    const where = country(lat, lon, gSum / m), over = style === 1 ? 0.9 : style === 6 ? 0.7 : style === 3 ? 0.25 : 0.42;
    const roofShape = roofOf(pts, { style, where, box, row, eave, rise, over, wallH, tower, num: brnd, taken: (x, z) => list.some((o) => o !== b && inside(o.pts, x + cx, z + cz)) });
    // ---- what it is made of. Its floors start at the highest ground around
    // it (on top of the shops): lower down the slope, a foot of masonry, and
    // windows of a lower floor where there is room for them. Where it is steep
    // they hang from the eaves, as many as there are in truth: below them, a
    // blind wall of the stone of the country
    const dug = !shops && (steep > 2.2 || eave - gMax < 2.25), foot = shops ? gMin + SHOP_H : dug ? eave - wallH : gMax, high = eave - foot;
    const rc = roofColour(b, pixels, P, S, x0, z0, style, rnd);
    const look = houseLook({ style, where, h: high, area: Math.abs(area), shops, tower, red: rc.r > rc.b * 1.45 + 0.012, rnd: own, by: tints.filter((t) => Math.hypot(t.cx - b.cx, t.cz - b.cz) < 38).map((t) => t.tint), force: b.look });
    tints.push({ cx: b.cx, cz: b.cz, tint: look.seen });
    const floors = style === 4 ? 1 : Math.max(1, Math.floor((high + 0.35) / (look.floor - 0.2)));
    const fh = style === 4 ? 12 : Math.min(high / floors, look.floor * 1.15), wallCol = tmpCol.setRGB(...look.tint).clone();
    const front = shops || (style === 1 && !seen) ? null : entrance(pts, ground, foot, look, field, info, { cx, cz, mates, box: roofShape && !roofShape.lean && box, high, own });
    // what lies along its walls, and how high the street is there
    layFeet(b, pts, cx, cz, style === 4 ? 'church' : style === 3 ? 'shed' : shops || style === 2 || style === 6 ? 'town' : 'house', brnd, { pixels, P, S, x0, z0 });
    b.gaps = [];
    b.steps = null;
    b.shopSides = [];
    if (dMin < 13) for (let k = 0; k < m; k++) {
      const x = pts[k * 2] + cx, z = pts[k * 2 + 1] + cz;
      ground[k] = Math.max(ground[k], streetAt(field, x, z, info, landAt(field, x, z, info)) + lift);
    }
    // (all around it, a whole number of the pictures of 8 m)
    const hang = []; let feet = 0; const ops = [], sunk = [], shopsAt = []; let doorAt = null;
    let around = 0, ran = 0;
    for (let k = 0; k < m; k++) around += Math.hypot(pts[((k + 1) % m) * 2] - pts[k * 2], pts[((k + 1) % m) * 2 + 1] - pts[k * 2 + 1]);
    const pace = Math.round(2048 * Math.min(1.9, (8 * Math.max(1, Math.round(around / 8))) / around)) / 2048;
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nrm = [(bz - az) / len, 0, -(bx - ax) / len], from = Math.floor((ran % 1) * 4096) / 4096;
      ran += (len / 8) * pace;
      // a whole number of bays, so that no window is cut by a corner (their
      // windows keep their true size: the wall between them makes up for it)
      const nb = Math.round(len / look.bay), bw = nb ? len / nb : len * 4;
      // the top of the wall: the eave, or the slopes of the roof above it, with
      // a point where the wall passes under a ridge
      // (flat: it goes on above the roof, a low wall around it)
      const top = roofShape ? roofShape.top(ax, az, bx, bz) : [[0, eave + RIM], [1, eave + RIM]], under = top.wing;
      let peakAt = -1, attic = 0, low = Infinity, peak = top[0];
      for (const p of top) {
        low = Math.min(low, p[1]);
        if (p[1] > peak[1]) peak = p;
      }
      const gEnd = !!under && !under.lean && Math.abs(nrm[0] * under.ux + nrm[2] * under.uz) > 0.9 && peak[1] > low + 0.4;
      const gable = (gEnd && box.B < 7) || (!roofShape && len < 4.5), key = Math.floor(rnd() * 4096), eaveRel = low - foot;
      if (gEnd && peak[0] > 0.02 && peak[0] < 0.98) {
        // (a small opening under the ridge)
        const y = Math.min(eaveRel + 0.3, peak[1] - foot - under.slope * 0.75 - 1.0);
        if (style !== 4 && !under.hips && y > eaveRel - 0.35 && y > 1.6 && brnd * 7 % 1 < 0.72) {
          peakAt = len * peak[0];
          attic = y;
        }
      }
      let balc = false, open = false, blind = false, half = false, shut = false, town = shops, trade = shops && !seen;
      if (seen && nb >= 1 && len > 2.6) {
        const next = faced(mates, ax + cx, az + cz, bx + cx, bz + cz, nrm);
        open = !next;
        // (a small house against a long wall hides a part of it)
        half = len > 12 && !!next && [0.12, 0.5, 0.88].filter((t) => mates.some((o) => inside(o.pts, ax + (bx - ax) * t + nrm[0] * 1.5 + cx, az + (bz - az) * t + nrm[2] * 1.5 + cz))).length < 2;
        shut = next > 0.62 * (eave - gMin);
        blind = !half && shut;
        // (its panes mirror the house opposite, or the open country)
        town ||= [9, 16, 23].some((d) => mates.some((o) => inside(o.pts, (ax + bx) / 2 + nrm[0] * d + cx, (az + bz) / 2 + nrm[2] * d + cz)));
        trade = shops && open;
        const p = own();
        balc = open && floors > 1 && look.floorDoor !== 'none' && (style === 1 ? p < (gEnd ? 0.85 : 0.3) : style === 2 ? !gable && p < (look.kind === 'modern' ? 0.85 : 0.3) * (box && box.A > box.B * 1.25 && Math.abs(nrm[0] * box.ux + nrm[2] * box.uz) > 0.8 ? 0.25 : 1) : style === 6 ? nb > 1 && p < (gable ? 0.3 : 0.9) : style === 0 && look.kind === 'modern' && !gable && p < 0.22);
      }
      trade &&= nb >= 1 && bw >= 1.75; // (shops at the foot of this wall)
      const door = front && front.door.k === k ? front.door.c : 31, garage = front && front.garage && front.garage.k === k ? front.garage.c : 31;
      // (on the road that is ridden a house has its windows: a whole wall without one, three or
      // four floors high beside the rider, was a grey screen)
      let street = false;
      if ((open || half) && !tower && (look.blank < 6 || floors > 1) && field.routeDistance((ax + bx) / 2 + cx, (az + bz) / 2 + cz) < 60 + len / 2) for (const t of [0.15, 0.5, 0.85]) {
        const x = ax + (bx - ax) * t + cx, z = az + (bz - az) * t + cz, q = field.roadQuery(x, z, 28), r = q && field.roadQuery(x + nrm[0] * 3, z + nrm[2] * 3, 28);
        if (r && r.d < q.d - 1.2) street = true;
      }
      const left = ((style === 2 || style === 6) && !tower && !shops ? 0 : look.blank) + (gable && style !== 4 ? 3 : 0), was = Math.min(15, left + (shut ? 8 : 0));
      const w = { look: look.k, key, bNum, door, garage, balc, blank: street ? (look.blank < 6 ? 0 : 3) : Math.min(15, left + (blind ? 8 : 0)), was, held: null, closed: Math.min(15, look.closed), bw, fh, eaveRel, g0: ground[k] - foot, g1: ground[j] - foot };
      if (street && globalThis.SHELF === 1) w.held = heldBy(mates, field, w, { ax: ax + cx, az: az + cz, dx: (bx - ax) / len, dz: (bz - az) / len, nrm, nb, floors, up: foot - gMin });
      { for (let c = 0; c < nb; c++) for (let f = 0; f < floors; f++) { const o = opening(w, c, f); if (o) { ops.push(k + ':' + c + ':' + f + (o.closed ? 'x' : '')); if (dMin < 60) { const t = (o.x0 + o.x1) / 2 / len, gx = ax + (bx - ax) * t + nrm[0] * 0.2 + cx, gz = az + (bz - az) * t + nrm[2] * 0.2 + cz, y = field.height(gx, gz, info) - foot; if (o.y0 < y - 0.1) sunk.push([+gx.toFixed(1), +gz.toFixed(1), +(y - o.y0).toFixed(2)]); } } } }
      if (door < 31) { const t = (door + 0.5) / nb, gx = ax + (bx - ax) * t + nrm[0] * 0.2 + cx, gz = az + (bz - az) * t + nrm[2] * 0.2 + cz; doorAt = [+gx.toFixed(1), +gz.toFixed(1), +(foot - field.height(gx, gz, info)).toFixed(2)]; }
      // (the ground between its corners, higher or lower than from one to the other)
      let swell = 0, dip = 0;
      if (seen > 1 && len > 5) for (const t of [0.25, 0.5, 0.75]) {
        const x = ax + (bx - ax) * t + nrm[0] * 0.2 + cx, z = az + (bz - az) * t + nrm[2] * 0.2 + cz, h = landAt(field, x, z, info) + lift, y = field.height(x, z, info);
        swell += ((h - ground[k] - (ground[j] - ground[k]) * t) * 4 * t * (1 - t)) / 2.125;
        dip = Math.min(dip, y - bed[k] - (bed[j] - bed[k]) * t);
      }
      // (near the road a wall follows its own ground, 1 m below: what is buried
      // is drawn too, for nothing)
      const [low0, low1] = seen > 1 ? [k, j].map((i) => Math.max(base, bed[i] - 1) + dip) : [base, base];
      swell = Math.max(-0.7, Math.min(0.7, swell));
      const lowAt = (t) => w.g0 + (w.g1 - w.g0) * t + swell * 4 * t * (1 - t);
      // (what stands before it leaves its doors free, see street.js)
      for (const c of [door, garage]) if (c < 31) b.gaps.push([ax + ((bx - ax) * (c + 0.5)) / nb + cx, az + ((bz - az) * (c + 0.5)) / nb + cz, c === garage ? 1.6 : 0.9]);
      let less = 0; // (how much lower a shelf has made the ground at the door)
      if (door < 31 && (seen > 1 || lift > 0.5)) {
        const t = (door + 0.5) / nb, x = ax + (bx - ax) * t + nrm[0] * 0.2 + cx, z = az + (bz - az) * t + nrm[2] * 0.2 + cz;
        less = Math.max(0, landAt(field, x, z, info) + lift - field.height(x, z, info));
      }
      if (door < 31 && seen > 1) b.door = { x: ax + cx + ((bx - ax) / nb) * (door + 0.5), z: az + cz + ((bz - az) / nb) * (door + 0.5), nx: nrm[0], nz: nrm[2], w: bw, drop: less - lowAt((door + 0.5) / nb) }; // (what stands beside it: street.js)
      const lies = 16 * footAt(b, nrm[0], nrm[2]);
      // (the box of the meter and that of the letters, beside the door of a house)
      const meter = door < 31 && style === 0 && bw > 2.7 && ((brnd * 5.7) % 1 < 0.55) && lowAt((door + 0.5) / nb) > -0.5 ? 4194304 : 0;
      // (what the roof hides from it of the sky: along the eaves, or up a gable
      // the same on both sides)
      const even = gEnd && Math.abs(peak[0] - 0.5) < 0.08 ? Math.round((40 * (peak[1] - low)) / len) : 0;
      const hung = roofShape && (peak[1] - low < 0.25 || (even > 0 && even < 32)) ? 16 * Math.min(15, Math.round(roofShape.over * 10)) + 256 * (peak[1] - low < 0.25 ? 0 : even) : 0;
      wall.cur[0] = [fh, brnd, eaveRel, key / 4096 + (gable ? 2 : 0) + (balc ? 4 : 0) + (town ? 8 : 0) + lies];
      wall.cur[1] = [look.c0, look.c1, look.c2 + meter + door + 32 * (door < 31 ? thing(look.door) : 31) + 1024 * garage + 32768 * (garage < 31 ? thing(look.garage) : 31), look.c3 + 32768 * w.blank + 524288 * w.closed];
      wall.cur[2] = [look.split, bw, len, Math.min(look.age, 1.99) + 2 * (balc ? deckOf(style, look, own) : 0) + hung];
      wall.cur[3] = along(w.g0, w.g1, swell, peakAt, attic, pace, from);
      if (open) {
        yield;
        fronts.on(ax, az, bx, bz, nrm);
        yield* dressFront(fronts, w, { style, look, nb, len, floors, own, foot, near: seen > 1 });
        if (door < 31 && seen === 1 && less > 0.5) steps(fronts, (door + 0.5) * bw, foot, foot + lowAt(((door + 0.5) * bw) / len), look, () => brnd, less);
        if (door < 31 && seen > 1) {
          const out = steps(fronts, (door + 0.5) * bw, foot, foot + lowAt(((door + 0.5) * bw) / len), look, own, less);
          if (out) b.steps = Float32Array.from([[-0.72, 0], [0.72, 0], [0.72, out], [-0.72, out]].flatMap(([s, o]) => [b.door.x + ((bx - ax) / len) * s + nrm[0] * o, b.door.z + ((bz - az) / len) * s + nrm[2] * o]));
        }
      }
      if (dMin < 230) for (const t of [0.02, 0.25, 0.5, 0.75, 0.98]) {
        const gx = ax + (bx - ax) * t + nrm[0] * 0.05 + cx, gz = az + (bz - az) * t + nrm[2] * 0.05 + cz, y = field.height(gx, gz, info), l = low0 + (low1 - low0) * t;
        const b0 = trade ? Math.max(l, base) : (dug || (lift > 0.5 && !shops)) && foot - gMin + lift > 0.7 ? (Math.min(ground[k], ground[j], bed[k], bed[j]) + dip < foot + 0.02 ? Math.min(l, foot) : foot) : l;
        feet++;
        if (b0 > y + 0.05) hang.push([+gx.toFixed(1), +gz.toFixed(1), +(b0 - y).toFixed(2)]);
      }
      const at = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], uv = (t, y) => [len * t, y - foot];
      let y0 = low0, y1 = low1;
      if ((dug || (lift > 0.5 && !shops)) && foot - gMin + lift > 0.7) {
        y0 = y1 = foot;
        if (Math.min(ground[k], ground[j], bed[k], bed[j]) + dip < foot + 0.02) {
          const d0 = Math.min(low0, foot), d1 = Math.min(low1, foot);
          const cur = [...wall.cur], b0 = [ax, d0, az], b1 = [bx, foot, bz], u0 = [0, d0 - foot], u1 = [len, 0], c = 0.6 + 0.22 * brnd;
          wall.cur = [[fh, brnd, 0, key / 4096 + lies], [look.rock * 33, 0, 0, 0], [0, len * 4, len, look.age], lift ? along(bed[k] - foot, bed[j] - foot, 0, 0, 0, pace, from) : along(w.g0, w.g1, swell, 0, 0, pace, from)];
          tmpCol.setRGB(c, c * 0.985, c * 0.96);
          wall.tri(b0, [bx, d1, bz], b1, nrm, u0, [len, d1 - foot], u1, tmpCol);
          wall.tri(b0, b1, [ax, foot, az], nrm, u0, u1, [0, 0], tmpCol);
          wall.cur = cur;
        }
      }
      if (trade) {
        // shops on the ground floor, the flats above
        y0 = y1 = gMin + CORNICE;
        const down = (t) => low0 + (low1 - low0) * t;
        yield;
        if (open) fronts.on(ax, az, bx, bz, nrm);
        const bare = shopFronts(shop, open ? fronts : null, { ax, az, bx, bz, nrm, len, nb, y: gMin, lift, deep, cx, cz, field, seed: (brnd + k * 0.0137) % 1 });
        if (bare.reduce((s, [a, b]) => s + b - a, 0) < 0.5 * len) b.shopSides.push([nrm[0], nrm[2]]);
        shopsAt.push(k + ':' + bare.map((q) => q.map((v) => v.toFixed(1))).join('/'));
        const whole = wall.cur[3];
        wall.cur[3] = along(w.g0, w.g1, swell, 0, 0, pace, from);
        for (const [a, b] of bare) wall.quad(at(a / len, down(a / len)), at(b / len, down(b / len)), at(b / len, y0), at(a / len, y0), nrm, [a, down(a / len) - foot], [b, down(b / len) - foot], [b, y0 - foot], [a, y0 - foot], wallCol);
        wall.cur[3] = whole; // (the same dirt on both: no line between them)
      }
      // (all its triangles from one corner, where that corner sees the whole top)
      const face = w.held ? parted(wall, w, look.c3 + 524288 * w.closed) : wall;
      let fan = true;
      for (let i = 0; fan && i + 1 < top.length; i++) fan = top[i + 1][0] * (top[i][1] - y0) - top[i][0] * (top[i + 1][1] - y0) > 1e-6;
      if (fan) face.tri(at(0, y0), at(1, y1), at(...top[top.length - 1]), nrm, uv(0, y0), uv(1, y1), uv(...top[top.length - 1]), wallCol);
      for (let i = 0; i + 1 < top.length; i++) {
        const p = top[i], q = top[i + 1], p0 = y0 + (y1 - y0) * p[0], q0 = y0 + (y1 - y0) * q[0];
        if (fan) face.tri(at(0, y0), at(...q), at(...p), nrm, uv(0, y0), uv(...q), uv(...p), wallCol);
        else if (q[0] - p[0] > 1e-4) face.quad(at(p[0], p0), at(q[0], q0), at(...q), at(...p), nrm, uv(p[0], p0), uv(q[0], q0), uv(...q), uv(...p), wallCol);
      }
    }
    // (the gable of a wing that stands above the roof of the next one)
    if (roofShape) for (const { n, l, strips } of innerWalls(roofShape)) {
      wall.cur = [[fh, brnd, 0, brnd], [look.c0, look.c1, 1048575, look.c3 + 32768 * 15], [look.split < 0 ? look.split : 0, l * 4, l, look.age], along(-50, -50, 0, 0, 0, 1, 0)];
      for (const q of strips) wall.quad([q.x0, q.lo0, q.z0], [q.x1, q.lo1, q.z1], [q.x1, q.hi1, q.z1], [q.x0, q.hi0, q.z0], n, [q.t0, q.lo0 - foot], [q.t1, q.lo1 - foot], [q.t1, q.hi1 - foot], [q.t0, q.hi0 - foot], wallCol);
    }
    // ---- its roof
    yield;
    const rl = roofLook({ style, where, rc, flat: !roofShape, wide: Math.abs(area) > 500, rnd: own, force: b.lookRoof });
    if (roofShape) {
      const soffit = SOFFIT[style === 1 || style === 6 ? (own() < 0.5 ? 3 : 1) : Math.floor(brnd * 13) % 3], gutter = seen && style !== 4 && over > 0.3 ? GUTTER[Math.floor(own() * GUTTER.length)] : null;
      buildRoof(roof, roofShape, rl, { soffit, gutter, near: seen > 0, foot: gMin - deep, at: own(), num: brnd, tint: tmpCol.setRGB(...rl.tint).clone(), edge: tmpCol.setRGB(...rl.ridge).clone(), box: localBox });
      if (dMin < 600 && style !== 3 && style !== 4) chimneys(roof, roofShape, roofShape.pts, rl, look, brnd, own, seen);
      if (seen > 1 && (style === 0 || style === 2) && rise > 1.9 && roofShape.hips < 1 && own() < 0.4) skylights(roof, roofShape, roofShape.pts, own);
    } else flatRoof(roof, pts, eave, rl, look, brnd);
    // ---- ground taken (trees stay away)
    markMask(mask, S, b.pts, x0, z0);
    (globalThis.SIG ||= new Map()).set(b.cx.toFixed(2) + ',' + b.cz.toFixed(2), { bNum, style, look: JSON.stringify(look.k) + look.blank, floors, eave: +(eave - foot).toFixed(3), roof: JSON.stringify(rl.tint) + rl.k, door: front ? front.door.k + ':' + front.door.c + (front.garage ? 'g' + front.garage.k + ':' + front.garage.c : '') : '-', openings: ops.join(), shops: shopsAt.join(), last: own(), far: +dMin.toFixed(0), foot, now: pts.reduce((v, _, i) => (i % 2 ? v : [...v, field.height(pts[i] + cx, pts[i + 1] + cz, info)]), []).map((v) => +v.toFixed(2)), sunk, doorAt, hang, feet, lift: +lift.toFixed(2), head: +Math.min(...bed.map((h) => eave - h)).toFixed(2), deep: +deep.toFixed(2) });
    rows.add(field.roadQuery(b.cx, b.cz));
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
    yield* rows.sort(group);
  fronts.grow(group, mats.fronts);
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
function steps(fr, at, foot, land, look, own, less) {
  // (less: how much lower than the land a shelf has made the ground)
  const p = Math.round((foot - land) / 0.17) < 1 ? 0 : own(), ground = land - less, drop = foot - ground;
  // (many of them: steeper, no longer)
  const n = less > 0.05 && drop > 1.4 ? Math.min(14, Math.round(drop / 0.2)) : Math.min(7, Math.round(drop / 0.17)), go = n > 7 ? 1.68 / (n - 1) : 0.28;
  if (n < 1) return;
  const col = STEP[Math.floor(p * STEP.length)], w = 0.72, h = drop / n;
  for (let i = 0; i < n; i++) fr.box(at - w, at + w, 0, 0.42 + go * i, foot - h * i - h, foot - h * i - 0.004, col, 0, 'flrt', [0.6, 0.6, 1, 1]);
  fr.box(at - w, at + w, 0, 0.42 + go * (n - 1), ground - 0.3, ground, col, 0);
  return 0.42 + go * (n - 1);
}

// Does the building b stand against o?
function touches(b, o) {
  for (let k = 0; k < b.pts.length; k += 2) {
    const x = b.pts[k], z = b.pts[k + 1], d = Math.hypot(x - b.cx, z - b.cz) || 1, q = 1 + 1.5 / d;
    if (inside(o.pts, b.cx + (x - b.cx) * q, b.cz + (z - b.cz) * q)) return true;
  }
  return false;
}

// Is there another building right in front of the wall? How high (m)?
function faced(mates, ax, az, bx, bz, n) {
  let h = 0;
  for (const t of [0.12, 0.5, 0.88]) {
    const x = ax + (bx - ax) * t + n[0] * 1.5, z = az + (bz - az) * t + n[2] * 1.5, o = mates.find((q) => inside(q.pts, x, z));
    if (o) h = Math.max(h, o.wall > 0 ? o.wall : 6.5);
  }
  return h;
}

// Where a neighbour touches a wall that has got its windows back (see `street`), no new one:
// its corner would cut it. For each column, how many floors of it are left as they were; or null.
// (a neighbour that is drawn: neither too small nor on the road, see buildTileBuildings)
function heldBy(mates, field, w, { ax, az, dx, dz, nrm, nb, floors, up }) {
  const held = [], old = { ...w, blank: w.was }, at = {};
  const far = (x, z) => (field.height(x, z, at), at.d >= 4);
  const drawn = (q) => {
    const p = q.use === 'E' || q.nat === 'e' ? fewPoints(q.pts, 0.6) : plainOutline(q.pts, 0.12);
    return Math.abs(polyArea(p)) >= 6 && far(q.cx, q.cz) && p.every((x, i) => i % 2 || far(x, p[i + 1]));
  };
  for (let c = 0; c < nb; c++) for (let f = 0; f < floors; f++) {
    const o = opening(w, c, f);
    if (!o || opening(old, c, f)) continue;
    const met = [0, 0.25, 0.5, 0.75, 1].some((t) => {
      const s = o.x0 + (o.x1 - o.x0) * t, x = ax + dx * s + nrm[0] * 0.15, z = az + dz * s + nrm[2] * 0.15;
      return mates.some((q) => (q.wall > 0 ? q.wall : 6.5) > up + o.y0 && inside(q.pts, x, z) && drawn(q));
    });
    if (met) { held[c] = f + 1; const at5 = [0, 0.25, 0.5, 0.75, 1].map((t) => { const s = o.x0 + (o.x1 - o.x0) * t; return [ax + dx * s + nrm[0] * 0.15, az + dz * s + nrm[2] * 0.15]; }); (globalThis.MET ||= []).push({ at: at5, up: up + o.y0, mates }); }
  }
  return held.length ? held : null;
}

// Draws such a wall: those parts of it apart, with the number of windows left out that they had.
function parted(wall, w, look3) {
  const cut = (P, k, at, s) => {
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], p = (a.u[k] - at) * s, q = (b.u[k] - at) * s;
      if (p >= 0) out.push(a);
      if (p * q < 0) out.push({ v: a.v.map((e, n) => e + ((b.v[n] - e) * p) / (p - q)), u: a.u.map((e, n) => e + ((b.u[n] - e) * p) / (p - q)) });
    }
    return out;
  };
  const draw = (P, nrm, col) => {
    for (let i = 1; i + 1 < P.length; i++) wall.tri(P[0].v, P[i].v, P[i + 1].v, nrm, P[0].u, P[i].u, P[i + 1].u, col);
  };
  const go = (P, nrm, col) => {
    let rest = [P];
    const now = wall.cur[1];
    w.held.forEach((n, c) => {
      const next = [];
      for (const q of rest) {
        const m = cut(cut(q, 0, c * w.bw, 1), 0, (c + 1) * w.bw, -1);
        next.push(cut(q, 0, c * w.bw, -1), cut(q, 0, (c + 1) * w.bw, 1), cut(m, 1, n * w.fh, 1));
        wall.cur[1] = [now[0], now[1], now[2], look3 + 32768 * w.was];
        draw(cut(m, 1, n * w.fh, -1), nrm, col);
        wall.cur[1] = now;
      }
      rest = next.filter((q) => q.length > 2);
    });
    for (const q of rest) draw(q, nrm, col);
  };
  const V = (v, u) => ({ v, u });
  return {
    tri: (a, b, c, nrm, ua, ub, uc, col) => go([V(a, ua), V(b, ub), V(c, uc)], nrm, col),
    quad: (a, b, c, d, nrm, ua, ub, uc, ud, col) => go([V(a, ua), V(b, ub), V(c, uc), V(d, ud)], nrm, col),
  };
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

// Its roof: two slopes for most; four for some of the houses that stand alone,
// or their ends cut at half height, as the country goes; a spire on the tower
// of a church. Null: flat.
const HIPS = { dauphine: [0.3, 0.1], alps: [0.05, 0.28], east: [0.08, 0.3], normandy: [0.2, 0.2], west: [0.2, 0.04], north: [0.1, 0.06], south: [0.26, 0], southwest: [0.36, 0], massif: [0.2, 0.05] };
function roofOf(pts, { style, where, box, row, eave, rise, over, wallH, tower, num, taken }) {
  if (!box) return null;
  if (tower) return planRoof(pts, { eave, rise: box.B * (0.55 + 0.6 * ((num * 7.7) % 1)), form: 'spire', over: 0.28, least: 0.5 });
  // (a low roof, for a house whose slope the maps do not tell)
  const size = box.A * box.B * 4, home = style < 3 || style === 6;
  if (home && rise <= 0.6 && size < 420 && (size > 60 || wallH > 7) && (num * 5.3) % 1 < (wallH < 9 ? 0.9 : 0.75)) rise = Math.max(0.7, Math.min(2.6, box.B * 0.36));
  if (style === 4 && box.A < 6 && wallH > box.B * 2.6) return planRoof(pts, { eave, rise: box.B * (1.7 + 1.5 * ((num * 7.7) % 1)), form: 'spire', over: 0.3 });
  // (a shed or a garage: one slope, away from the house it leans on)
  if (rise <= 0.6) {
    if (box.A * box.B > 15 || box.B > 3.2 || wallH > 7 || style === 2 || style === 6) return null;
    const vx = -box.uz, vz = box.ux, at = (s) => taken(box.cx + vx * s * (box.B + 0.7), box.cz + vz * s * (box.B + 0.7)), s = at(1) ? -1 : at(-1) ? 1 : num < 0.5 ? 1 : -1;
    return planRoof(pts, { eave, rise: Math.max(rise, box.B * 0.34), form: 'lean', down: [vx * s, vz * s], over: 0.16 });
  }
  if (style === 4) rise = Math.max(rise, box.B * 0.66);
  rise = Math.min(rise, box.B * 1.2);
  const o = { eave, rise, over, taken };
  if (row) return planRoof(pts, { ...o, axis: [box.ux, box.uz] }) || planRoof(pts, o);
  if (style === 4) return planRoof(pts, { ...o, form: 'apse' });
  const [hip, half] = HIPS[where] || [0.2, 0.08], q = (num * 17.3) % 1, form = style > 2 ? 'gable' : q < (box.B > 7.5 && style !== 1 ? 0.85 : hip * (box.A < box.B * 1.7 ? 1.3 : 0.6)) ? 'hip' : q > 1 - half ? 'half' : 'gable';
  return planRoof(pts, { ...o, form });
}

// what is under the eaves and along the edges of a roof
const SOFFIT = [new THREE.Color(0.42, 0.37, 0.3), new THREE.Color(0.2, 0.125, 0.07), new THREE.Color(0.55, 0.54, 0.51), new THREE.Color(0.13, 0.085, 0.055)];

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
    const t = n === 2 ? (i ? 0.8 : 0.2) : rnd() < 0.5 ? 0.12 + 0.2 * rnd() : 0.68 + 0.2 * rnd(), hip = shape.hips * w * 0.9, a = a0 + Math.max(0.5 + hip, Math.min(L - 0.5 - hip, L * t)), b = (rnd() - 0.5) * Math.min(1.6, w * 0.5);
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
