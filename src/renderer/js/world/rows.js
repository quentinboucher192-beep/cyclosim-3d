// The houses of a tile are a few objects only for the graphics card (walls,
// roofs, balconies), and it would draw each of them whole as soon as a corner
// of the tile is in sight. Here the houses follow one another as they do along
// the road, and where each one is, is known: only what goes from the first to
// the last one in sight is drawn, by the eye as by the sun. And a corner that
// two triangles share is kept once: a third less to keep, read and compute.
import * as THREE from 'three';
import { photoLevel } from './photomats.js';

const ROAD = 60; // (m) the houses by the road come first: around the rider there are no others
const SMALL = 1.4; // the small things of a house: from how far, in photoLevel().gutters
const long = (l) => l.n ?? l.length; // (a plain list, or one that grows)

export class Rows {
  // shapes: [what holds the shape of the houses (Builder, Pieces), its material]
  constructor(...shapes) {
    this.shapes = shapes.map(([from, mat]) => ({ from, mat, at: [0, 0], houses: [] }));
  }

  // One more house is done. road: where it is along the road ({ d, i }, or null)
  add(road) {
    const key = !road ? Infinity : road.d < ROAD ? road.i : 1e9 + road.i;
    for (const s of this.shapes) {
      const { from } = s, now = from.order ? from.order.map((l) => l.length * 6) : [from.main, from.small].map((l) => long(l.p) / 3);
      if (now[0] > s.at[0] || now[1] > s.at[1]) s.houses.push({ key, a: s.at, b: now });
      s.at = now;
    }
  }

  // The objects of the tile, once they are made. (a job)
  *sort(group) {
    for (const mesh of group.children) {
      const s = this.shapes.find((q) => q.mat === mesh.material), g = mesh.geometry;
      if (!s || s.at[0] + s.at[1] !== (g.index || g.attributes.position).count) continue;
      s.houses.sort((p, q) => (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
      yield* inOrder(mesh, s.houses, s.at[0]);
    }
  }
}

// Are two corners the same, whatever goes with them?
const same = (lists, p, q) => {
  for (let l = 0; l < lists.length; l++) {
    const a = lists[l].array, k = lists[l].itemSize;
    for (let i = 0; i < k; i++) if (a[p * k + i] !== a[q * k + i]) return false;
  }
  return true;
};

// main: how many corners are not of small things (these come after)
function* inOrder(mesh, houses, main) {
  const g = mesh.geometry, old = g.index && g.index.array, lists = Object.values(g.attributes), P = g.attributes.position.array;
  const n = (g.index || g.attributes.position).count, H = houses.length, index = new Uint32Array(n), kept = old ? null : new Uint32Array(n);
  const box = new Float32Array(H * 6), at = new Uint32Array(H * 4); // (at: from which corner to which one; then its small things)
  let o = 0, m = 0, since = 0;
  for (let k = 0; k < 2; k++) for (let h = 0; h < H; h++) {
    const { a, b } = houses[h], q = h * 6, start = o, first = m;
    if (!k) box.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], q);
    for (let i = a[k] + k * main, e = b[k] + k * main; i < e; i++) {
      const c = old ? old[i] : i, x = P[c * 3], y = P[c * 3 + 1], z = P[c * 3 + 2];
      if (x < box[q]) box[q] = x;
      if (y < box[q + 1]) box[q + 1] = y;
      if (z < box[q + 2]) box[q + 2] = z;
      if (x > box[q + 3]) box[q + 3] = x;
      if (y > box[q + 4]) box[q + 4] = y;
      if (z > box[q + 5]) box[q + 5] = z;
      let j = c;
      if (kept) {
        // (one of the last four?)
        for (j = m - 1; j >= first && j > m - 5; j--) {
          const p = kept[j];
          if (P[p * 3] === x && P[p * 3 + 1] === y && P[p * 3 + 2] === z && same(lists, p, c)) break;
        }
        if (j < first || j <= m - 5) kept[(j = m++)] = c;
      }
      index[o++] = j;
    }
    at.set([start, o], (h + k * H) * 2);
    since += o - start;
    if (since > 5000) {
      since = 0;
      yield;
    }
  }
  if (kept) for (const [name, a] of Object.entries(g.attributes)) {
    yield;
    g.setAttribute(name, yield* smaller(name, a.array, a.itemSize, kept, m));
  }
  // (the main things a second time: see below)
  const all = new ((kept ? m : g.attributes.position.count) > 65535 ? Uint32Array : Uint16Array)(n + main);
  all.set(index);
  all.set(all.subarray(0, main), n);
  g.setIndex(new THREE.BufferAttribute(all, 1));
  yield;
  // ---- what is drawn of it
  const ball = new Float32Array(H * 8);
  for (let h = 0; h < 2 * H; h++) {
    const [a, b, c, d, e, f] = box.subarray((h % H) * 6, (h % H) * 6 + 6);
    ball.set([(a + d) / 2, (b + e) / 2, (c + f) / 2, Math.hypot(d - a, e - b, f - c) / 2], h * 4);
  }
  const runs = { at, ball };
  // (from this far, none of its small things is near)
  const { center: mid } = g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere);
  let reach = 0;
  for (let o = 0; o < H * 4; o += 4) if (ball[o + 3] < Infinity) reach = Math.max(reach, Math.hypot(ball[o] - mid.x, ball[o + 1] - mid.y, ball[o + 2] - mid.z) + ball[o + 3]);
  // (while the programs are asked for: all of it, see warmup.js)
  const whole = () => !mesh.frustumCulled && !g.setDrawRange(0, n);
  mesh.onBeforeRender = (renderer, scene, camera) => {
    if (whole()) return;
    // From near, with their small things: those of the houses behind are left
    // out, or those of the houses far ahead, whichever are the more
    sides(camera, mesh);
    const near = photoLevel().gutters * SMALL, [a, b] = sight(runs, 0, main), [c, d] = EYE.distanceTo(mid) > reach + near ? [n, main] : sight(runs, main, n, near);
    if (d <= c) range(g, a, b);
    else if (d - a < n + b - c) range(g, a, d);
    else range(g, c, n + b);
  };
  // (the small things: thinner than a point of the shadow maps)
  mesh.onBeforeShadow = (renderer, o, camera, sun) => whole() || inSight(mesh, runs, sun, 0, main);
}

// ------------------------------------------- hedges, fences, garden walls ---
const RUN = 240; // (corners)

// A shape that goes along the road: its list of corners is cut in short runs,
// put in the order of the road. The list has three parts (parts: how many
// corners each): what is drawn from afar, the big things, the small ones; it
// becomes: from afar, the big things, the big and the small ones together.
// along(x, z): where a place is along the road. (a job)
export function* inRuns(g, parts, along) {
  const I = g.index.array, p = g.attributes.position, P = p.isInterleavedBufferAttribute ? p.data.array : p.array, w = p.isInterleavedBufferAttribute ? p.data.stride : 3;
  const out = new I.constructor(I.length + parts[1]), at = [], ball = [], cut = [];
  let from = 0, o = 0;
  for (const n of parts) {
    const runs = [];
    for (let a = from; a < from + n; a += RUN) {
      const e = Math.min(from + n, a + RUN);
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let i = a; i < e; i++) {
        const c = I[i] * w, x = P[c], y = P[c + 1], z = P[c + 2];
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (z < z0) z0 = z;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
        if (z > z1) z1 = z;
      }
      const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
      runs.push([along(x, z), a, e, x, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2]);
      if (runs.length % 60 === 0) yield;
    }
    cut.push(runs);
    from += n;
    yield;
  }
  for (const runs of [cut[0], cut[1], [...cut[1], ...cut[2]]]) {
    runs.sort((a, b) => a[0] - b[0]);
    for (const [, a, e, ...b] of runs) {
      out.set(I.subarray(a, e), o);
      at.push(o, (o += e - a));
      ball.push(...b);
    }
    yield;
  }
  g.setIndex(new THREE.BufferAttribute(out, 1));
  return { at: new Uint32Array(at), ball: new Float32Array(ball) };
}

// Where a place of a tile (from its middle) is along the road, roughly.
export function alongRoad(field, cx, cz, S) {
  const r = field.route, C = field.cell, h = S / 2 + 40, X = [], Z = [], I = [];
  for (let b = Math.floor((cz - h) / C); b <= (cz + h) / C; b++) for (let a = Math.floor((cx - h) / C); a <= (cx + h) / C; a++) {
    for (const i of field.idx.get(field.key(a, b)) || []) if (i % 3 === 0) {
      X.push(r.x[i] - cx);
      Z.push(r.z[i] - cz);
      I.push(i);
    }
  }
  return (x, z) => {
    let best = Infinity, at = 0;
    for (let k = 0; k < I.length; k++) {
      const d = (X[k] - x) ** 2 + (Z[k] - z) ** 2;
      if (d < best) {
        best = d;
        at = I[k];
      }
    }
    return at;
  };
}

// ---------------------------------------------------------- what is drawn ---
// Of the corners from..to of an object, those from the first to the last run
// that is in sight (of the camera given to sides()), and nearer to it than that.
function sight({ at, ball }, from, to, near = Infinity) {
  // (they come one after the other: the first from the start, the last from the end)
  let a = to, b = from, h = 0, l = at.length - 2;
  for (; h <= l; h += 2) if (at[h] >= from && at[h + 1] <= to && shown(at, ball, h, near)) {
    a = at[h];
    b = at[h + 1];
    break;
  }
  for (; l > h; l -= 2) if (at[l] >= from && at[l + 1] <= to && shown(at, ball, l, near)) {
    b = at[l + 1];
    break;
  }
  return [a, b];
}
function shown(at, ball, h, near) {
  if (at[h] === at[h + 1]) return false;
  const o = h * 2, x = ball[o], y = ball[o + 1], z = ball[o + 2], r = ball[o + 3];
  for (let s = 0; s < 16; s += 4) if (!(SIDES[s] * x + SIDES[s + 1] * y + SIDES[s + 2] * z + SIDES[s + 3] > -r)) return false;
  return !(Math.hypot(x - EYE.x, y - EYE.y, z - EYE.z) - r > near);
}
// (fewer than nothing: three.js leaves it)
const range = (g, a, b) => g.setDrawRange(a, b > a ? b - a : -1);

export function inSight(mesh, runs, camera, from, to) {
  sides(camera, mesh);
  range(mesh.geometry, ...sight(runs, from, to));
  return true;
}
const EYE = new THREE.Vector3(), AT = new THREE.Vector3(), TO = new THREE.Matrix4();

// The four sides of what a camera sees, and where it is, in the metres of the object.
const SIDES = new Float32Array(16);
function sides(camera, mesh) {
  const e = TO.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld).elements;
  EYE.setFromMatrixPosition(camera.matrixWorld).sub(AT.setFromMatrixPosition(mesh.matrixWorld));
  for (let i = 0; i < 4; i++) {
    const r = i >> 1, s = i & 1 ? -1 : 1, x = e[3] + s * e[r], y = e[7] + s * e[4 + r], z = e[11] + s * e[8 + r], l = Math.hypot(x, y, z) || 1;
    SIDES[i * 4] = x / l;
    SIDES[i * 4 + 1] = y / l;
    SIDES[i * 4 + 2] = z / l;
    SIDES[i * 4 + 3] = (e[15] + s * e[12 + r]) / l;
  }
}

// What goes with the corners that are kept, in fewer bytes where nothing is lost. (a job)
function* smaller(name, a, k, kept, m) {
  const normal = name === 'normal', colour = name === 'color' && !a.some((v) => v > 1);
  const size = normal ? 4 : k, times = normal ? 32767 : colour ? 65535 : 0, to = new (normal ? Int16Array : colour ? Uint16Array : Float32Array)(m * size);
  for (let i = 0; i < m; i++) {
    for (let j = 0, p = kept[i] * k, q = i * size; j < k; j++) to[q + j] = times ? Math.round(a[p + j] * times) : a[p + j];
    if (i % 8000 === 7999) yield;
  }
  return new THREE.BufferAttribute(to, size, times > 0);
}
