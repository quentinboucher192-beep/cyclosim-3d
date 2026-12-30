// Road ribbon along the route + roadside props (start/finish arches, km signs).
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { routeMaterial, WEAR_LEN, ROAD_CYCLE } from './roadsurface.js';
import { ROAD_HALF } from './terrain.js';
import { wider } from './lanes.js';
import { mulberry32 } from './noise.js';
import { urbanJob } from './groundphoto.js';
import { atOnce } from './slices.js';
import { pavements, walkLevels } from './pavement.js';
import { LAYER_GROUND } from './blades.js';
import { bridgesOf, axisGap, wingLines } from './bridges.js';
import { atRing, turnsBack, turningPlace } from './turnback.js';
import { nearSignal, stopLines } from './signals.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const VERGE = 0.9;
const BROKEN = 0.35; // the ribbon goes that much beyond its edge (which is eaten unevenly)
export const ROAD_SURFACE = 0.06; // asphalt height above the route elevation
export const ROAD_VERGE = VERGE, ROAD_TEX_LEN = WEAR_LEN;

// (the asphalt itself is laid by roadsurface.js; this one only says that the
// other roads are wanted)
let shared = null;
export function sharedRoadTexture() {
  if (!shared) {
    shared = new THREE.DataTexture(new Uint8Array([98, 97, 94, 255]), 1, 1);
    shared.needsUpdate = true;
  }
  return shared;
}

// A roadside delineator post as French mountain roads have them: white, a
// black band near the top with a reflector (orange on the right of the
// road, white on the left), about a metre out of the ground. y = 0 is
// 0.3 m above the ground.
function postGeometry(reflector) {
  const box = (w, h, d, y, color) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0);
    const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  return mergeGeometries([
    box(0.11, 0.8, 0.08, -0.4, '#e9ebe6'),
    box(0.112, 0.22, 0.082, 0.4, '#16171a'),
    box(0.11, 0.08, 0.08, 0.62, '#e9ebe6'),
    box(0.05, 0.12, 0.09, 0.45, reflector),
  ]);
}

// Posts every 50 m on both sides (25 m in the bends), none in villages.
function* delineators(route, urban, roads, over) {
  const ds = route.ds, step = Math.max(1, Math.round(25 / ds)), look = Math.max(1, Math.round(15 / ds));
  const sides = [[], []];
  let next = Math.round(30 / ds);
  for (let i = next; i < route.n - Math.round(30 / ds); i++) {
    if (i < next) continue;
    const a = Math.max(0, i - look), b = Math.min(route.n - 1, i + look);
    const turn = Math.abs(Math.atan2(route.tx[a] * route.tz[b] - route.tz[a] * route.tx[b], route.tx[a] * route.tx[b] + route.tz[a] * route.tz[b]));
    next = i + (turn > 0.2 ? step : step * 2);
    if (urban[i] || (over && over.same[i]) || (route.bridge && route.bridge[i])) continue; // (a bridge has its railing)
    const rx = -route.tz[i], rz = route.tx[i], off = ROAD_HALF + wider(route, i) + VERGE + 0.35, rot = Math.atan2(route.tx[i], route.tz[i]);
    if (sides[0].length % 64 === 0) yield;
    for (let k = 0; k < 2; k++) {
      // (where a wall holds the road, on its edge and not beyond it)
      const sd = k ? -1 : 1, gone = off + 0.95, falls = roads && roads.field && roads.field.height(route.x[i] + rx * gone * sd, route.z[i] + rz * gone * sd) < route.y[i] - 1.2;
      // (over a hairpin just below: on what is left of the side of the road, if anything is)
      const under = roads && roads.field && roads.field.cuts && roads.field.cuts.below(route.x[i], route.z[i], rx * sd, rz * sd, route.y[i], off + 0.5);
      const at = Math.min(falls ? off - 0.3 : off, under ? under.far - 0.2 : off), x = route.x[i] + rx * at * sd, z = route.z[i] + rz * at * sd;
      if (at < ROAD_HALF + wider(route, i) + 0.1 || (roads && roads.field && roads.field.height(x, z) > route.y[i] + 0.35)) continue; // (nor up to its neck in a bank)
      // (none in the mouth of another road, nor on a roundabout)
      if ((!roads || roads.gapAt(x, z) > 0.8) && (!over || over.away(i, x, z) > 0.8) && !(k === 0 && nearSignal(route, x, z, 1.2))) sides[k].push([x, route.y[i] + 0.2, z, rot]);
    }
  }
  if (!sides[0].length) return [];
  const mat = withCloudShadow(new THREE.MeshLambertMaterial({ vertexColors: true }), 'post');
  const meshes = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  ['#ff7a1a', '#f2f2ea'].forEach((refl, k) => {
    const list = sides[k], geo = postGeometry(refl);
    // in pieces of ~2 km, so the ones out of sight are culled
    for (let c = 0; c < list.length; c += 40) {
      const part = list.slice(c, c + 40);
      const im = new THREE.InstancedMesh(geo, mat, part.length);
      part.forEach(([x, y, z, r], j) => im.setMatrixAt(j, m4.compose(v.set(x, y, z), q.setFromAxisAngle(up, r), one)));
      im.computeBoundingSphere();
      im.castShadow = true;
      im.receiveShadow = true;
      meshes.push(im);
    }
  });
  meshes.disposeAll = () => {
    mat.dispose();
    for (const m of meshes) m.geometry.dispose();
  };
  return meshes;
}

// The stations of the ribbon between the points i and i + 1 of the route:
// more of them in the bends (a curve, not facets), on a roundabout's ring (on
// the true circle) and where a road joins.
function stations(route, i, town, roads, last, over) {
  const P = (k) => [route.x[k], route.z[k]], [ax, az] = P(i), [bx, bz] = P(i + 1), len = Math.hypot(bx - ax, bz - az) || 1e-6;
  const at = (k) => (k > 0 && k < route.n - 1 ? (route.y[k + 1] - route.y[k - 1]) / (2 * route.ds) : 0), g0 = at(i), g1 = at(i + 1);
  const id = route.ringId ? route.ringId[i] : -1, ring = id >= 0 && route.ringId[i + 1] === id ? route.rings[id] : null;
  const wide = (k) => (route.onRing && route.onRing[k] ? route.rings[route.ringId[k]].ringHalf : ROAD_HALF + wider(route, k)) + BROKEN;
  const joins = roads ? roads.gapAt((ax + bx) / 2, (az + bz) / 2) < ROAD_HALF + wider(route, i) + 8 : false;
  const turn = Math.abs(Math.atan2(route.tx[i] * route.tz[i + 1] - route.tz[i] * route.tx[i + 1], route.tx[i] * route.tx[i + 1] + route.tz[i] * route.tz[i + 1]));
  if (turnsBack(route, i)) return deadEnd(route, i, { g: 0, w: wide(i), town: town[i], joins });
  let n = Math.max(1, Math.min(6, Math.ceil(turn / 0.06))), arc = null;
  const beside = over && (over.near[i] >= 0 || over.near[i + 1] >= 0);
  if (joins || beside) n = 10;
  if (ring) {
    const ang = (x, z) => Math.atan2(-(z - ring.z), x - ring.x), a0 = ang(ax, az);
    let da = ang(bx, bz) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    arc = [a0, da];
    n = Math.max(1, Math.ceil((Math.abs(da) * ring.ringR) / 0.6));
  }
  const out = [];
  for (let q = 0; q < n + (last ? 1 : 0); q++) {
    const f = q / n, f2 = f * f, f3 = f2 * f;
    const p = { y: route.y[i] + (route.y[i + 1] - route.y[i]) * f, s: (i + f) * route.ds, g: g0 + (g1 - g0) * f, w: wide(i) + (wide(i + 1) - wide(i)) * f, more: wider(route, i) + (wider(route, i + 1) - wider(route, i)) * f, town: town[i] + (town[i + 1] - town[i]) * f, joins, beside, f, i };
    if (arc && f > 0 && f < 1) {
      const a = arc[0] + arc[1] * f, sg = Math.sign(arc[1]) || 1;
      Object.assign(p, { x: ring.x + Math.cos(a) * ring.ringR, z: ring.z - Math.sin(a) * ring.ringR, tx: -Math.sin(a) * sg, tz: -Math.cos(a) * sg });
    } else {
      const h1 = 2 * f3 - 3 * f2 + 1, h2 = (f3 - 2 * f2 + f) * len, h3 = 3 * f2 - 2 * f3, h4 = (f3 - f2) * len;
      const tx = route.tx[i] + (route.tx[i + 1] - route.tx[i]) * f, tz = route.tz[i] + (route.tz[i + 1] - route.tz[i]) * f, l = Math.hypot(tx, tz) || 1;
      Object.assign(p, { x: h1 * ax + h2 * route.tx[i] + h3 * bx + h4 * route.tx[i + 1], z: h1 * az + h2 * route.tz[i] + h3 * bz + h4 * route.tz[i + 1], tx: tx / l, tz: tz / l });
    }
    out.push(p);
  }
  return out;
}

function deadEnd(route, i, common) {
  const { ahead, y } = turningPlace(route, i), out = [], n = Math.max(1, Math.ceil(ahead)), { w } = common;
  const put = (d, cap, half) => out.push({ ...common, y: y(d), s: i * route.ds + d, w: half, cap, beside: false, i, f: Math.min(1, d / route.ds), x: route.x[i] + route.tx[i] * d, z: route.z[i] + route.tz[i] * d, tx: route.tx[i], tz: route.tz[i] });
  for (let q = 0; q <= n; q++) put((ahead * q) / n, 0, w);
  for (let a = 1; a <= 7; a++) put(ahead + w * Math.sin((a * Math.PI) / 14), w * Math.sin((a * Math.PI) / 14), Math.max(0.02, w * Math.cos((a * Math.PI) / 14)));
  return out;
}

// Where the route comes back over itself, at the same height: out and back on
// one road, laps, a figure of eight. Per point:
//   same: 1 where it lies on an earlier passage (that one is the road; this
//         one is not laid a second time);
//   near: a point of another passage whose asphalt touches this one (-1: none)
//   side: on which side that one is, 1 right, -1 left
//   away(i, x, z): metres from there to the edge of the other passage
const TOUCH = 2 * ROAD_HALF + 1;
function* passages(route) {
  const { x: X, y: Y, z: Z, tx, tz, n, ds } = route, C = route.extra ? 14 : 10, G = new Map(), key = (a, b) => (a + 40000) * 80000 + b + 40000;
  const same = new Uint8Array(n), near = new Int32Array(n).fill(-1), side = new Int8Array(n);
  const dist = (q, x, z) => {
    const vx = X[q + 1] - X[q], vz = Z[q + 1] - Z[q], u = Math.max(0, Math.min(1, ((x - X[q]) * vx + (z - Z[q]) * vz) / (vx * vx + vz * vz || 1e-9)));
    return Math.hypot(X[q] + vx * u - x, Z[q] + vz * u - z);
  };
  for (let i = 0; i < n; i++) {
    if (i % 4096 === 0) yield;
    const k = key(Math.floor(X[i] / C), Math.floor(Z[i] / C));
    if (!G.has(k)) G.set(k, []);
    G.get(k).push(i);
  }
  const around = (i, f) => {
    const cx = Math.floor(X[i] / C), cz = Math.floor(Z[i] / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of G.get(key(cx + a, cz + b)) || []) if (j + 1 < n && Math.abs(Y[i] - Y[j]) < 0.5) f(j);
  };
  let any = false;
  for (let i = 0; i < n; i++) {
    if (i % 512 === 0) yield;
    around(i, (j) => {
      if ((i - j) * ds < 8 || same[j] || Math.abs(Y[i] - Y[j]) > 0.25) return;
      const dot = tx[i] * tx[j] + tz[i] * tz[j];
      if ((dot < -0.9 || (dot > 0.9 && (i - j) * ds > 60)) && Math.min(dist(j, X[i], Z[i]), j ? dist(j - 1, X[i], Z[i]) : 99) < 0.3) same[i] = any = true;
    });
  }
  // (just after a half-turn, too close along the route to be seen above)
  for (let i = 0; i + 1 < n; i++) {
    if (i % 4096 === 0) yield;
    if (turnsBack(route, i) && turningPlace(route, i).aside < 0.3) same[i + 1] = any = true;
  }
  for (let i = 0; i < n; i++) {
    let best = TOUCH + 2 * wider(route, i);
    if (i % 512 === 0) yield;
    if (!same[i]) around(i, (j) => {
      const d = Math.abs(i - j) * ds < 60 || same[j] ? 99 : dist(j, X[i], Z[i]);
      if (d < best) {
        best = d;
        near[i] = j;
        side[i] = (Z[j] - Z[i]) * tx[i] - (X[j] - X[i]) * tz[i] > 0 ? 1 : -1;
        any = true;
      }
    });
  }
  if (!any) return null;
  return { same, near, side, away: (i, x, z) => {
    let d = 99;
    if (near[i] >= 0) for (let q = Math.max(0, near[i] - 4); q < Math.min(n - 1, near[i] + 5); q++) d = Math.min(d, dist(q, x, z) - wider(route, q));
    return d - ROAD_HALF;
  } };
}

// The lines where one gives way (see marks() in sideroads.js) lie on the route
// as it is drawn, where it is under them. By squares of 12 m, those near.
const squareOf = (x, z) => (Math.floor(x / 12) + 40000) * 80000 + Math.floor(z / 12) + 40000;
function linesAround(lines) {
  const out = new Map();
  for (const P of lines) for (const [x, , z] of P) for (const a of [-5, 5]) for (const b of [-5, 5]) {
    const k = squareOf(x + a, z + b);
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(P);
  }
  return out;
}
// (the piece of the route between the stations k - 1 and k, here p0 and p1)
function layLine(P, pos, k, p0, p1, ox, oz) {
  const Q = ACROSS.length;
  for (const m of P) {
    if ((m[0] - p1.x) * p1.tx + (m[2] - p1.z) * p1.tz > 0.02 || (m[0] - p0.x) * p0.tx + (m[2] - p0.z) * p0.tz < -0.02) continue;
    for (let c = 1; c < Q; c++) for (let half = 0; half < 2; half++) {
      const v = k * Q + c, A = (v - Q - 1 + half) * 3, B = (half ? v : v - Q) * 3, C = (v - 1) * 3;
      const ux = pos[B] - pos[A], uz = pos[B + 2] - pos[A + 2], vx = pos[C] - pos[A], vz = pos[C + 2] - pos[A + 2], d = ux * vz - uz * vx;
      if (Math.abs(d) < 1e-7) continue;
      const x = m[0] - ox - pos[A], z = m[2] - oz - pos[A + 2], s = (x * vz - z * vx) / d, t = (ux * z - uz * x) / d;
      if (s > -1e-3 && t > -1e-3 && s + t < 1.001) m[1] = Math.max(m[1], pos[A + 1] + (pos[B + 1] - pos[A + 1]) * s + (pos[C + 1] - pos[A + 1]) * t + 0.02);
    }
  }
}

// Across the ribbon: the axis, the wheels, the edge of the asphalt and a
// little beyond it.
const smooth01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ACROSS = [-1, -0.86, -0.5, 0, 0.5, 0.86, 1];
export const buildRoad = (...a) => atOnce(roadJob(...a));
// (a job, see slices.js)
export function* roadJob(scene, route, geo = null, junc = null) {
  const group = new THREE.Group(), mat = routeMaterial(ROAD_HALF), urban = yield* urbanJob(route, geo), roads = (junc && junc.roads) || null;
  // how much of a town it is at each point (a hamlet: no lines at the edges; a
  // town: more of it, see roadsurface.js). Once: it goes through the houses around
  const town = Float32Array.from(urban, (u) => u * 0.45);
  for (let k = 0; roads && k < town.length; k++) {
    if (k % 64 === 0) yield;
    town[k] = Math.max(urban[k] * 0.45, roads.townAt(route.x[k], route.z[k]));
  }
  const over = yield* passages(route), walks = yield* pavements(route, geo, junc, over, roads && town), kerbs = walkLevels(route);
  const CH = 300, Q = ACROSS.length, lines = roads ? [...(yield* roads.marks()), ...(yield* wingLines(roads.field)), ...stopLines(route, roads)] : stopLines(route, null), under = linesAround(lines);
  for (let s0 = 0, s1; s0 < route.n - 1; s0 = s1) {
    s1 = Math.min(route.n - 1, s0 + CH);
    const ox = route.x[s0], oz = route.z[s0], st = [];
    // (cut: nothing between it and the one before)
    for (let i = s0, cut = true; i < s1; i++) {
      if (i % 64 === 0) yield;
      if (over && over.same[i] && over.same[i + 1]) {
        cut = true;
        continue;
      }
      const part = stations(route, i, town, roads, i === s1 - 1 || (over && over.same[i + 1] && over.same[Math.min(route.n - 1, i + 2)]), over);
      part[0].cut = cut;
      cut = part[part.length - 1].cap > 0; // (the end of a road)
      for (const p of part) st.push(p);
    }
    if (!st.length) continue;
    const wings = roads ? bridgesOf(roads.field).filter((q) => q.wing && q.b > (s0 * route.ds) - 8 && q.a < st[st.length - 1].s + 8) : [];
    // (metres along and on the ground counted from a round place nearby: exact
    // 100 km from the start)
    const cnt = st.length, from = Math.floor((s0 * route.ds) / ROAD_CYCLE) * ROAD_CYCLE, gx = Math.floor(ox / 250) * 250, gz = Math.floor(oz / 250) * 250;
    const pos = new Float32Array(cnt * Q * 3), nor = new Float32Array(cnt * Q * 3), rd = new Float32Array(cnt * Q * 4), gr = new Float32Array(cnt * Q * 4), idx = [];
    for (let k = 0; k < cnt; k++) {
      if (k % 128 === 0) yield;
      const p = st[k], l = Math.hypot(p.g, 1), by = p.beside ? (over.near[p.i] >= 0 ? p.i : p.i + 1) : -1;
      // (on a roundabout the edge goes down into the ground: no step around it)
      const sunk = roads ? atRing(route, p.i) + (atRing(route, p.i + 1) - atRing(route, p.i)) * p.f : 0;
      for (let c = 0; c < Q; c++) {
        const v = k * Q + c, off = ACROSS[c] * p.w * (sunk && (c === 1 || c === Q - 2) ? 1 - 0.3 * sunk : 1), x = p.x - p.tz * off, z = p.z + p.tx * off, own = (p.cap ? Math.hypot(off, p.cap) : Math.abs(off)) - ROAD_HALF - (p.more || 0);
        const rim = c === 0 || c === Q - 1 || p.cap > 0.97 * (ROAD_HALF + BROKEN);
        // (two passages side by side are one sheet, the first one on top)
        pos.set([x - ox, p.y + ROAD_SURFACE - (rim ? 0.012 : 0) - (by >= 0 && over.near[by] < by ? 0.014 : 0), z - oz], v * 3);
        nor.set([(-p.g * p.tx) / l, 1 / l, (-p.g * p.tz) / l], v * 3);
        if (rim && sunk) pos[v * 3 + 1] += (roads.field.height(x, z) - 0.02 - pos[v * 3 + 1]) * sunk;
        let e = p.joins ? roads.edgeAt(x, z, own) : own;
        if (by >= 0) e = Math.min(e, over.away(by, x, z));
        // (on a bridge as wide as the road of the map: no edge between the two)
        for (const q of wings) if (p.s > q.a - 8 && p.s < q.b + 8) e = Math.min(e, axisGap(q.wing, x, z) - q.wing.half);
        // (along a kerb it goes on under it)
        if (rim && kerbs) {
          const up = c ? kerbs.right : kerbs.left;
          e -= 0.35 * smooth01((up[p.i] + (up[Math.min(route.n - 1, p.i + 1)] - up[p.i]) * p.f) * 2);
        }
        rd.set([e, off, p.s - from, p.town], v * 4);
        gr.set([x - gx, z - gz, p.more || 0, (route.lanes ? route.lanes[p.f < 0.5 ? p.i : Math.min(route.n - 1, p.i + 1)] - 1 : 1) + ((route.bridge && route.bridge[p.i]) || (route.onRing && route.onRing[p.i]) ? 0 : 0.25)], v * 4);
        if (k && c && !p.cut) {
          const b = v - Q;
          idx.push(b - 1, b, v - 1, b, v, v - 1);
        }
      }
      if (k && !p.cut && under.size) for (const P of under.get(squareOf(p.x, p.z)) || []) layLine(P, pos, k, st[k - 1], p, ox, oz);
    }
    yield;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aRoad', new THREE.BufferAttribute(rd, 4));
    g.setAttribute('aGround', new THREE.BufferAttribute(gr, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(ox, 0, oz);
    m.receiveShadow = true;
    m.renderOrder = -2; // (first of all: the ground it hides costs nothing)
    m.layers.enable(LAYER_GROUND);
    group.add(m);
  }
  const posts = yield* delineators(route, urban, roads, over);
  for (const p of posts) group.add(p);
  for (const p of walks) group.add(p);
  // where one gives way, painted on that same asphalt (one mesh per square km)
  const cells = new Map();
  for (const P of lines) {
    const gx = Math.floor(P[0][0] / 1000) * 1000, gz = Math.floor(P[0][2] / 1000) * 1000, k = gx + ',' + gz;
    if (!cells.has(k)) cells.set(k, { gx, gz, pos: [], nor: [], rd: [], gr: [], idx: [] });
    const c = cells.get(k), n = c.pos.length / 3, [a, b, d] = P, from = P.dash ? Math.floor(P[0][4] / ROAD_CYCLE) * ROAD_CYCLE : 0;
    for (const [x, y, z, r, s] of P) {
      c.pos.push(x - gx, y, z - gz);
      c.nor.push(0, 1, 0);
      // (a dash like those of the route: on its own frame)
      if (P.dash) c.rd.push(Math.min(-0.4, r - ROAD_HALF - 0.1), r, s - from, 0);
      else c.rd.push(-3, r, s, P.paint || 2);
      c.gr.push(x - gx, z - gz);
    }
    // (seen from above, whichever way the line goes)
    const up = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]) > 0;
    for (let q = 0; q + 3 < P.length; q += 2) for (const t of up ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3]) c.idx.push(n + q + t);
  }
  for (const c of cells.values()) {
    const g = new THREE.BufferGeometry(), set = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    set('position', c.pos, 3);
    set('normal', c.nor, 3);
    set('aRoad', c.rd, 4);
    set('aGround', c.gr, 2);
    g.setIndex(c.idx);
    const m = new THREE.Mesh(g, mat);
    m.position.set(c.gx, 0, c.gz);
    m.renderOrder = -1.5;
    m.receiveShadow = true;
    group.add(m);
  }
  scene.add(group);
  return {
    group,
    dispose() {
      scene.remove(group);
      group.traverse((o) => o.isMesh && !o.isInstancedMesh && o.geometry.dispose());
      if (posts.disposeAll) posts.disposeAll();
      mat.dispose();
      if (walks.length) walks[0].material.dispose();
    },
  };
}
