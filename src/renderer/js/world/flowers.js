// The flowers of the window boxes, plant by plant (blooms.js: their shapes).
// From afar a plant is two small pictures of itself, at a slant one before the
// other (the second in two parts: the stems that hang throw no shade), lit as
// the round thing they stand for: they belong to the pieces with holes of their
// tile (fronts.js). Near the eye they give way, one plant after
// the other, to every leaf and every blossom: a shape of its own for the tile,
// with room for so many plants, where those that come near take the place of
// those left behind, a few at each picture. Same material: no other program.
import * as THREE from 'three';
import { photoLevel } from './photomats.js';
import { SUN_DIR } from './light.js';
import { plantShapes, AFAR, HUES, SORTS, WIDE, CELL_U, CELL_V, afarCell } from './blooms.js';

const KINDS = { 3: 0, 6: 1, 7: 2 }; // (of fronts.js: geraniums, petunias, ivy)
// (m) where the last plants give way, where the first ones do; up to where each
// leaf is bent, and for how many plants; how many there is room for, how many
// are made at a time
const NEAR = {
  low: { all: 14, some: 19, fine: 4.5, best: 6, room: 30, slice: 2 },
  medium: { all: 21, some: 28, fine: 7, best: 12, room: 56, slice: 3 },
  high: { all: 27, some: 36, fine: 12, best: 26, room: 100, slice: 4 },
};
// What a house has in its boxes: the colours, one plant after the other.
const THEMES = [
  [[0], [0, 0, 1], [0], [1], [0, 1]], // geraniums: red, pink
  [[0, 3, 2], [3, 1, 2], [0, 2, 3], [1, 0, 2, 3], [0, 2]], // petunias: violet, magenta, white, pink
  [[0], [0], [1]], // the small flowers in the ivy: white, blue
];
const level = () => (photoLevel().relief ? (photoLevel().lite ? NEAR.medium : NEAR.high) : NEAR.low);

const hash = (a, b) => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// The plants of one box: from t0 to t1 along the wall `on` (see Fronts.on), its
// middle o out of it, the earth at the height y. seed: a number of its own;
// house: one for all the boxes of the house (0..1).
export function plantsOf(on, t0, t1, o, y, kind, seed, house) {
  const k = KINDS[kind], of = THEMES[k], theme = of[Math.floor(house * of.length) % of.length], n = Math.max(1, Math.round((t1 - t0 - 0.02) / WIDE)), step = (t1 - t0) / n, out = [], first = Math.floor(hash(seed, 1) * 97);
  const [nx, , nz] = on.n, side = on.dx * nz - on.dz * nx > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const h = (j) => hash(seed + i * 1.37, j + 2), t = t0 + step * (i + 0.5) + (h(1) - 0.5) * 0.04;
    const hue = theme[(first + i) % theme.length];
    out.push({
      k, sort: (first + i * 3 + Math.floor(h(3) * 2)) % SORTS, hue, size: Math.min(1.12, step / WIDE) * (0.92 + 0.16 * h(4)),
      // (how far the box goes on, on each side)
      right: side > 0 ? t1 - t : t - t0, left: side > 0 ? t - t0 : t1 - t,
      // (those at the ends lean out of the box)
      turn: (h(5) - 0.5) * 0.4 + side * 0.3 * ((i === n - 1) - (i === 0)),
      x: on.ax + on.dx * t + nx * o, y, z: on.az + on.dz * t + nz * o, nx, nz, sun: on.rise > 0,
      at: 0, slot: -1, fine: false, d: 0, corner: [], first: 0, near: h(6),
    });
  }
  return out;
}

// Its pictures from afar. put(place, normal, u, v): one corner; four for each.
const STEMS = -0.16; // (m, from the earth of the box: below it stems only)
export function fromAfar(p, put) {
  const c = Math.cos(p.turn), s = Math.sin(p.turn);
  for (let q = 0; q < 3; q++) {
    const part = q ? 1 : 0, [x0, y0, x1, y1] = AFAR[p.k][part], cell = afarCell(p.k, p.sort, p.hue, part), a = p.turn * (part ? 0.3 : 0.6) + (part ? 0.2 : -0.38) * (p.near < 0.5 ? 1 : -1), ca = Math.cos(a), sa = Math.sin(a);
    const f = (STEMS - y0) / (y1 - y0), low = q === 1 ? f : 0, high = q === 2 ? f : 1;
    // (what stands up leans to the light, what hangs stays in front of the box)
    const z0 = part ? 0.12 : 0.02, z1 = part ? 0.13 : 0.10;
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const t = j ? high : low, x = (i ? x1 : x0) * p.size, h = (y0 + (y1 - y0) * t) * p.size, z = z0 + (z1 - z0) * t;
      const X = x * ca + z * s, Z = Math.max(part ? 0.095 : -0.08, z * c - x * sa), m = i ? 0.62 : -0.62, up = part ? 0.8 * t - 0.05 : 0.35 + 0.6 * t, l = Math.hypot(m, up, 0.8);
      const nx = m * ca + 0.8 * sa, nz = 0.8 * ca - m * sa;
      put([p.x + p.nz * X + p.nx * Z, p.y + h, p.z - p.nx * X + p.nz * Z], [(p.nz * nx + p.nx * nz) / l, up / l, (-p.nx * nx + p.nz * nz) / l], CELL_U * ((cell % 8) + (i ? 0.985 : 0.015)), CELL_V * (3 - (cell >> 3) + 0.015 + 0.97 * t));
    }
  }
}

const EYE = new THREE.Vector3(), AT = new THREE.Vector3();

/** The plants of a tile near the eye. */
export class Garden extends THREE.Object3D {
  // list: its plants, `first`: the first corners of their pictures in `cut`
  // (the pieces with holes of the tile); spare: shapes left by other tiles
  constructor(list, cut, spare) {
    super();
    // (three.js calls update() of such an object before it looks at what is in
    // it: what is written there is drawn in the same picture)
    this.isLOD = this.autoUpdate = true;
    this.list = list;
    this.cut = cut;
    this.spare = spare;
    this.mesh = null;
    this.eye = new THREE.Vector3(1e9, 0, 0);
    this.busy = true;
    const box = new THREE.Box3();
    for (const p of list) box.expandByPoint(AT.set(p.x, p.y, p.z));
    this.ball = box.getBoundingSphere(new THREE.Sphere());
    // where the corners of these pictures are, in the list of what is drawn
    // (kept: it is written again when a plant gives way)
    const of = new Map(), I = cut.geometry.index;
    for (const p of list) for (let q = 0; q < 3; q++) of.set(p.first + q * 4, p);
    for (let i = 0; i < I.array.length; i += 6) {
      const p = of.get(I.array[i]);
      if (p) p.corner.push(i, I.array[i]);
    }
    I.onUpload = () => I;
    cut.parent.add(this);
  }

  // Which plants are near, each time the eye has moved on.
  update(camera) {
    // (not from where the water sees them, its head down; nor in warmup.js)
    if (!camera.isPerspectiveCamera || camera.matrixWorld.elements[5] <= 0 || this.userData.warm) return;
    EYE.setFromMatrixPosition(camera.matrixWorld).sub(AT.setFromMatrixPosition(this.cut.matrixWorld));
    const moved = EYE.distanceTo(this.eye), L = level(), list = this.list;
    if (!this.busy && moved < 0.25) return;
    this.eye.copy(EYE);
    this.busy = false;
    if (!this.mesh && this.ball.distanceToPoint(EYE) > L.some) return;
    let some = 0;
    for (const p of list) {
      p.d = Math.hypot(p.x - EYE.x, p.y - EYE.y, p.z - EYE.z);
      if (p.d < L.some + 1) some++;
    }
    if (!some && !this.mesh) return;
    if (!this.mesh) this.open();
    // (too many of them: only the nearest ones)
    const reach = (p) => L.all + (L.some - L.all) * p.near;
    let k = 1, best = L.fine;
    for (let t = 0; t < 12; t++) {
      let n = 0;
      for (const p of list) if (p.d < best) n++;
      if (n <= L.best) break;
      best *= 0.9;
    }
    for (let t = 0; t < 14 && some > this.room; t++) {
      k *= 0.9;
      some = 0;
      for (const p of list) if (p.d < (reach(p) + 1) * k) some++;
    }
    let write = moved > 5 ? 1e9 : L.slice, again = false;
    for (const p of list) if (p.at && p.d > (reach(p) + 1) * k) {
      this.pictures(p, true);
      this.free.push(p.slot);
      p.at = 0;
      again = true;
    }
    for (const p of list) {
      const fine = p.d < best * (p.fine ? 1.07 : 1);
      if (!p.at && p.d < reach(p) * k) {
        if (write-- < 1 || !this.free.length) {
          this.busy = true;
          continue;
        }
        p.slot = this.free.pop();
        this.grow(p);
        this.pictures(p, false);
        p.at = 1;
        p.fine = fine;
        again = true;
      } else if (p.at && fine !== p.fine) {
        p.fine = fine;
        again = true;
      }
    }
    if (again) this.fill();
    if (this.free.length === this.room) this.close();
  }

  // A shape for them, from another tile that needs it no more if there is one.
  open() {
    const L = level(), { cut } = this;
    let m = this.spare.pop();
    if (!m) {
      const S = plantShapes().flat(), most = (f) => Math.max(...S.map(f)), size = most((s) => s.size), n = size * L.room, g = new THREE.BufferGeometry();
      const add = (name, a, k, norm) => g.setAttribute(name, new THREE.BufferAttribute(a, k, norm).setUsage(THREE.DynamicDrawUsage));
      add('position', new Float32Array(n * 3), 3);
      add('normal', new Int8Array(n * 4), 4, true);
      add('uv', new Float32Array(n * 2), 2);
      add('color', new Float32Array(n * 3).fill(1), 3);
      add('aKind', new Int16Array(n * 2), 2);
      g.setIndex(new THREE.BufferAttribute(new (n > 65535 ? Uint32Array : Uint16Array)(L.room * most((s) => s.plain.length + s.shade.length) + L.best * 1.5 * most((s) => s.fine.length - s.plain.length)), 1).setUsage(THREE.DynamicDrawUsage));
      g.boundingSphere = new THREE.Sphere();
      m = new THREE.Mesh(g, cut.material);
      m.userData = { size, room: L.room, main: 0, shade: 0 };
      m.onBeforeRender = () => g.setDrawRange(0, m.userData.main);
      m.onBeforeShadow = () => g.setDrawRange(m.userData.main, m.userData.shade);
    }
    this.mesh = m;
    this.room = m.userData.room;
    this.free = Array.from({ length: this.room }, (_, i) => i);
    m.visible = false;
    m.castShadow = cut.castShadow;
    m.receiveShadow = cut.receiveShadow;
    m.customDepthMaterial = cut.customDepthMaterial;
    m.layers.mask = cut.layers.mask;
    m.matrixWorld.copy(this.matrixWorld.copy(cut.matrixWorld));
    this.add(m);
  }
  close() {
    this.mesh.removeFromParent();
    this.spare.push(this.mesh);
    this.mesh = null;
  }

  // The corners of a plant, where it stands.
  grow(p) {
    const M = plantShapes()[p.k][p.sort], g = this.mesh.geometry, { size } = this.mesh.userData, v0 = p.slot * size, A = g.attributes, c = Math.cos(p.turn), s = Math.sin(p.turn);
    const P = A.position.array, N = A.normal.array, U = A.uv.array, K = A.aKind.array, kind = p.k === 0 ? 3 : p.k === 1 ? 6 : 7;
    // (the sun as the plant sees it: for the qualities without a shadow map)
    const sx = SUN_DIR.x * p.nz - SUN_DIR.z * p.nx, sy = SUN_DIR.y, sz = SUN_DIR.x * p.nx + SUN_DIR.z * p.nz;
    for (let i = 0, a = v0 * 3, b = v0 * 4, e = v0 * 2; i < M.size; i++, a += 3, b += 4, e += 2) {
      const x = M.p[i * 3], y = M.p[i * 3 + 1], z = M.p[i * 3 + 2], X = (x * c + z * s) * p.size;
      // (never in the wall, nor beside the box in the shutter)
      const Z = Math.max(Math.min(-0.005, 1.8 * Math.max(0, X - p.right, -X - p.left) - 0.085), (z * c - x * s) * p.size);
      const m = M.n[i * 3], o = M.n[i * 3 + 2], nx = m * c + o * s, nz = o * c - m * s;
      P[a] = p.x + p.nz * X + p.nx * Z;
      P[a + 1] = p.y + y * p.size;
      P[a + 2] = p.z - p.nx * X + p.nz * Z;
      N[b] = (p.nz * nx + p.nx * nz) * 127;
      N[b + 1] = M.n[i * 3 + 1] * 127;
      N[b + 2] = (p.nz * nz - p.nx * nx) * 127;
      U[e] = M.uv[i * 2] + M.hue[i] * p.hue * CELL_U;
      U[e + 1] = M.uv[i * 2 + 1];
      K[e] = kind;
      const lit = X * sx * 4 + (y - 0.05) * sy * 4 + (Z - 0.03) * sz * 7 + 0.95 - 1.45 * M.deep[i];
      K[e + 1] = p.sun ? Math.max(-2, Math.min(2, Math.round(lit * 2))) : -2;
    }
    for (const [a, k] of [[A.position, 3], [A.normal, 4], [A.uv, 2], [A.aKind, 2]]) {
      a.addUpdateRange(v0 * k, M.size * k);
      a.needsUpdate = true;
    }
  }

  // What is drawn: each plant that is ready, and all of them once more, plainer,
  // for the shadow maps.
  fill() {
    const m = this.mesh, g = m.geometry, I = g.index.array, S = plantShapes(), { size } = m.userData, ball = g.boundingSphere, shadows = m.castShadow;
    let o = 0, x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    const add = (p, list) => {
      const v = p.slot * size;
      if (o + list.length <= I.length) for (let i = 0; i < list.length; i++) I[o++] = v + list[i];
    };
    for (const p of this.list) {
      if (!p.at) continue;
      const M = S[p.k][p.sort];
      add(p, p.fine ? M.fine : M.plain);
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      z0 = Math.min(z0, p.z);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
      z1 = Math.max(z1, p.z);
    }
    m.userData.main = o;
    if (shadows) for (const p of this.list) if (p.at) add(p, S[p.k][p.sort].shade);
    m.userData.shade = o - m.userData.main;
    g.index.clearUpdateRanges();
    g.index.addUpdateRange(0, o);
    g.index.needsUpdate = true;
    m.visible = o > 0;
    ball.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    ball.radius = Math.max(0, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2) + 0.7;
  }

  // Its pictures from afar: drawn, or not.
  pictures(p, on) {
    const I = this.cut.geometry.index;
    for (let q = 0; q < p.corner.length; q += 2) {
      const i = p.corner[q], v = p.corner[q + 1];
      for (let k = 0; k < 6; k++) I.array[i + k] = on ? v + [0, 1, 2, 0, 2, 3][k] : 0;
      I.addUpdateRange(i, 6);
    }
    I.needsUpdate = true;
  }
}
