// The pictures of the distant trees, all in one object for the view and one
// for each of the two shadow maps. (Drawn tile by tile and kind by kind they
// were 150 objects in every picture.)
//
//   const pool = new TreePool(set, { shadows });   scene.add(pool.group)
//   pool.addTile(key, trees);   removeTile(key)    trees: see packTrees
//   pool.update(camera);                           once per picture
//   pool.shade(k, x, y, z, R);                     before the shadow map k
//
// What the camera may see is copied into the buffer of the object, the nearest
// trees first: in a forest they hide most of the others. That is done again
// when the view has turned, after a few dozen metres, or for a new tile, never
// at every picture.
import * as THREE from 'three';
import { LAYER_SHADE, LAYER_SHADE_FAR } from './fuse.js';
import { DAY_GLSL, SUN_DIR, whenSun } from './light.js';

// A tree in numbers: x, height of the foot, z (from the middle of its tile),
// how much it is widened (negative: mirrored) and stretched, then its kind and
// its tint in one.
export const TREE = 6;
const CELLS = 4; // a tile is sorted in 4 x 4 squares
const TINTS = 127 / 1.6, BLUES = 63 / 1.6;
const SHADED = '0.24, 0.28, 0.35'; // what the sky alone gives a tree, of what it has in the sun

// (24 bits, all that a number of 32 holds: 4 for the kind, 7 for the red, 7 for
// the green, 6 for the blue)
const level = (v, of = TINTS, top = 127) => Math.max(0, Math.min(top, Math.round(v * of)));
export const look = (kind, r, g, b) => kind + 16 * (level(r) + 128 * (level(g) + 128 * level(b, BLUES, 63)));
export const kindOf = (v) => v & 15;
export const tintOf = (v, color) => color.setRGB(((v >> 4) & 127) / TINTS, ((v >> 11) & 127) / TINTS, ((v >> 18) & 63) / BLUES);

// The trees of a tile whose middle is at (cx, cz): `list` holds the numbers of
// all of them, one after the other. cast: they give a shadow.
export function packTrees(list, cx, cz, size, cast) {
  const n = list.length / TREE, C = CELLS * CELLS, cell = size / CELLS;
  const of = (i) => {
    const a = Math.floor((list[i * TREE] + size / 2) / cell), b = Math.floor((list[i * TREE + 2] + size / 2) / cell);
    return Math.max(0, Math.min(CELLS - 1, b)) * CELLS + Math.max(0, Math.min(CELLS - 1, a));
  };
  const from = new Uint32Array(C + 1), data = new Float32Array(list.length), low = new Float32Array(C).fill(1e9), high = new Float32Array(C).fill(-1e9);
  for (let i = 0; i < n; i++) from[of(i) + 1]++;
  for (let c = 0; c < C; c++) from[c + 1] += from[c];
  const at = from.slice();
  for (let i = 0; i < n; i++) {
    const c = of(i), o = at[c]++ * TREE, y = list[i * TREE + 1];
    for (let k = 0; k < TREE; k++) data[o + k] = list[i * TREE + k];
    if (y < low[c]) low[c] = y;
    if (y > high[c]) high[c] = y;
  }
  const cells = [];
  for (let c = 0; c < C; c++) {
    if (from[c] === from[c + 1]) continue;
    const x = cx + ((c % CELLS) + 0.5) * cell - size / 2, z = cz + (((c / CELLS) | 0) + 0.5) * cell - size / 2;
    cells.push({ data, cx, cz, x, z, a: from[c], b: from[c + 1], low: low[c], high: high[c], d: 0 });
  }
  return { cx, cz, n, data, cells, r: cell * Math.SQRT1_2, cast };
}

// ------------------------------------------------------------- shaders ---
// The outlines of the pictures (as many points for every kind) are in two
// lists, and each tree is made of six numbers: the shaders of three.js find a
// matrix of the instance as usual.
export const POOL_GLSL = (points, kinds) => `#define USE_INSTANCING
${DAY_GLSL}attribute vec4 aTree;
attribute vec2 aLook;
uniform vec4 uOutline[${points * kinds}];
uniform vec2 uWarp[${points * kinds}];
varying vec3 vTreeTint;
mat4 instanceMatrix;
int treePoint;
void treeInstance() {
  uint l = uint(aLook.y);
  // (8 times 0 to 15 is how much of the sun the mountains hide: see _dim)
  float high = mod(aLook.x, 8.0), dim = (aLook.x - high) / 120.0;
  treePoint = int(l & 15u) * ${points} + int(position.x + 0.5);
  vTreeTint = vec3(float((l >> 4) & 127u), float((l >> 11) & 127u), float((l >> 18) & 63u)) * vec3(${(1 / TINTS).toFixed(8)}, ${(1 / TINTS).toFixed(8)}, ${(1 / BLUES).toFixed(8)});
  // from as far as the land takes their shade (farWoods in farland.js)
  if (dim > 0.0) {
    // (against the sun we see the side that was in the shade already)
    vec3 to = cameraPosition - (modelMatrix * vec4(aTree.xyz, 1.0)).xyz;
    float back = 0.5 - 0.5 * dot(to.xz, normalize(SUN_AT.xz)) / max(length(to.xz), 1.0);
    vTreeTint *= mix(vec3(1.0), vec3(${SHADED}) * mix(vec3(1.0), vec3(1.65, 1.5, 2.0), back * back), dim * smoothstep(195.0, 268.0, length(to)));
  }
  instanceMatrix = mat4(aTree.w, 0.0, 0.0, 0.0, 0.0, high, 0.0, 0.0, 0.0, 0.0, abs(aTree.w), 0.0, aTree.xyz, 1.0);
}
`;

export function outlines(geos) {
  const n = geos[0].attributes.position.count, pts = new Float32Array(geos.length * n * 4), warp = new Float32Array(geos.length * n * 2);
  geos.forEach((g, k) => {
    const { position: P, uv: U, _warp: W } = g.attributes;
    for (let i = 0; i < n; i++) {
      pts.set([P.getX(i), P.getY(i), U.getX(i), U.getY(i)], (k * n + i) * 4);
      warp.set([W.getX(i), W.getY(i)], (k * n + i) * 2);
    }
  });
  return { count: n, uniforms: { uOutline: { value: pts }, uWarp: { value: warp } } };
}

// An object with room for `cap` trees.
function crowd(index, count, material, depth, layer, cap) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i % 3 ? 0 : i / 3)), 3));
  g.setIndex(index.clone());
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  const m = new THREE.Mesh(g, material);
  if (depth) m.customDepthMaterial = depth;
  m.frustumCulled = false;
  m.layers.set(layer);
  room(m, cap);
  return m;
}
function room(m, cap) {
  const g = m.geometry, b = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * TREE), TREE, 1);
  if (g.attributes.aTree) g.dispose(); // (its buffer on the card)
  b.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aTree', new THREE.InterleavedBufferAttribute(b, 4, 0));
  g.setAttribute('aLook', new THREE.InterleavedBufferAttribute(b, 2, 4));
  g._maxInstanceCount = undefined;
  g.instanceCount = 0;
  m.visible = false;
}

// ------------------------------------------------------------ the pool ---
const TURN = 0.2; // (radians) the view may turn this much before the next copy
const MOVE = 40; // (m) or move this much
const RANK = 4;
const CROWN = 9, TALL = 27; // (m) no tree is larger
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
// the axes of the shadow maps: their lines, then their columns
const SX = new THREE.Vector3(), SY = new THREE.Vector3();
whenSun(() => SY.crossVectors(SUN_DIR, SX.set(0, 1, 0).cross(SUN_DIR).normalize()));

export class TreePool {
  constructor(set, { shadows = true, layer = 0 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'tree pictures';
    this.tiles = new Map();
    this.total = 0;
    this.fresh = true;
    this.at = null; // where the view was when it was filled, and what it covers
    this.cells = [];
    this.ranks = new Uint32Array(257);
    this.rank = new Uint8Array(4096);
    const make = (l, cap, cast) => {
      const m = crowd(set.geos[0].index, set.outline.count, set.material, cast ? set.depth : null, l, cap);
      m.castShadow = cast;
      this.group.add(m);
      return m;
    };
    this.view = make(layer, 4096, false);
    this.shades = shadows ? [make(LAYER_SHADE, 1024, true), make(LAYER_SHADE_FAR, 4096, true)] : [];
    this.shaded = [null, null];
    this.sun = null; // (x, z): how much of it the mountains leave there, 0 to 1
    this.lit = 0;
  }

  // The shade of the mountains has changed.
  relight() {
    this.lit++;
    this.fresh = true;
  }

  // How much of the sun they hide from each tree of a square, 0 to 15 (null: nothing).
  _dim(c) {
    if (c.lit === this.lit) return c.dim;
    c.lit = this.lit;
    c.dim = null;
    if (this.sun) for (let i = c.a, o = c.a * TREE; i < c.b; i++, o += TREE) {
      const q = Math.round(15 * (1 - this.sun(c.data[o] + c.cx, c.data[o + 2] + c.cz)));
      if (q > 0) (c.dim ??= new Uint8Array(c.b - c.a))[i - c.a] = q;
    }
    return c.dim;
  }

  addTile(key, trees) {
    if (!trees.n) return;
    this.tiles.set(key, trees);
    this.total += trees.n;
    this.fresh = true;
    if (trees.cast) this.shaded[0] = null;
  }

  // Another season (dress: dressed, in season.js).
  redress(dress) {
    for (const t of this.tiles.values()) dress(t);
    this.shaded.fill(null);
    this.fresh = true;
  }

  removeTile(key) {
    const t = this.tiles.get(key);
    if (!t) return;
    this.tiles.delete(key);
    this.total -= t.n;
    this.fresh = true;
  }

  // Copies the trees of these squares, in that order. (x, z): the middle of
  // the object, so that nothing is lost far from the start of the route.
  _fill(mesh, cells, x, z, keep) {
    let n = 0;
    for (const c of cells) n += c.b - c.a;
    let b = mesh.geometry.attributes.aTree.data;
    if (n > b.count) {
      room(mesh, Math.ceil(Math.max(n * 1.25, mesh === this.view ? this.total * 0.5 : 0)));
      b = mesh.geometry.attributes.aTree.data;
    }
    const to = b.array;
    if (mesh === this.view) return this._ranked(mesh, cells, n, x, z);
    let o = 0;
    for (const c of cells) {
      const from = c.data, dx = c.cx - x, dz = c.cz - z;
      for (let i = c.a * TREE, e = c.b * TREE; i < e; i += TREE) {
        if (keep && !keep(from[i] + c.cx, from[i + 1], from[i + 2] + c.cz)) continue;
        to[o] = from[i] + dx;
        to[o + 1] = from[i + 1];
        to[o + 2] = from[i + 2] + dz;
        to[o + 3] = from[i + 3];
        to[o + 4] = from[i + 4];
        to[o + 5] = from[i + 5];
        o += TREE;
      }
    }
    this._sent(mesh, o, x, z);
  }

  // The same for the view, tree by tree from the nearest to the furthest, by
  // steps of RANK metres (counted, not compared: a forest is 20 000 trees).
  _ranked(mesh, cells, n, x, z) {
    const to = mesh.geometry.attributes.aTree.data.array, at = this.ranks.fill(0);
    if (this.rank.length < n) this.rank = new Uint8Array(Math.ceil(n * 1.25));
    const { rank } = this;
    let k = 0;
    for (const c of cells) {
      const from = c.data, dx = c.cx - x, dz = c.cz - z;
      for (let i = c.a * TREE, e = c.b * TREE; i < e; i += TREE) {
        const X = from[i] + dx, Z = from[i + 2] + dz, r = Math.min(255, Math.sqrt(X * X + Z * Z) / RANK) | 0;
        rank[k++] = r;
        at[r + 1]++;
      }
    }
    for (let r = 0; r < 256; r++) at[r + 1] += at[r];
    k = 0;
    for (const c of cells) {
      const from = c.data, dx = c.cx - x, dz = c.cz - z, dim = this._dim(c);
      for (let i = c.a * TREE, e = c.b * TREE; i < e; i += TREE) {
        const o = at[rank[k++]]++ * TREE;
        to[o] = from[i] + dx;
        to[o + 1] = from[i + 1];
        to[o + 2] = from[i + 2] + dz;
        to[o + 3] = from[i + 3];
        to[o + 4] = dim ? from[i + 4] + 8 * dim[i / TREE - c.a] : from[i + 4];
        to[o + 5] = from[i + 5];
      }
    }
    this._sent(mesh, n * TREE, x, z);
  }

  _sent(mesh, o, x, z) {
    const b = mesh.geometry.attributes.aTree.data;
    b.clearUpdateRanges();
    b.addUpdateRange(0, o);
    b.needsUpdate = o > 0;
    mesh.geometry.instanceCount = o / TREE;
    mesh.visible = o > 0;
    mesh.position.set(x, 0, z);
    mesh.updateMatrixWorld();
  }

  // Once per picture, when the camera is in its place.
  update(camera) {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements, P = camera.projectionMatrix.elements, x = e[12], z = e[14];
    // the directions of the corners of the picture, seen from above
    const fx = -e[8], fz = -e[10], base = Math.atan2(fz, fx), w = 1 / P[0], h = 1 / P[5];
    let lo = 0, hi = 0, all = Math.hypot(fx, fz) < 0.05;
    for (let k = 0; k < 4 && !all; k++) {
      const a = k & 1 ? w : -w, b = k & 2 ? h : -h;
      const dx = fx + a * e[0] + b * e[4], dz = fz + a * e[2] + b * e[6], d = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
      if (Math.abs(d) > 1.35) all = true;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    const A = this.at;
    if (!this.fresh && A && Math.hypot(x - A.x, z - A.z) < MOVE) {
      const turn = wrap(base - A.base);
      if (A.all ? all : !all && turn + lo > A.lo && turn + hi < A.hi) return;
    }
    this.fresh = false;
    lo -= TURN;
    hi += TURN;
    this.at = { x, z, base, lo, hi, all };
    // the squares between the two sides of that view (its place may move by
    // MOVE before the next time)
    const list = this.cells, cl = Math.cos(base + lo), sl = Math.sin(base + lo), ch = Math.cos(base + hi), sh = Math.sin(base + hi);
    list.length = 0;
    for (const t of this.tiles.values()) {
      const r = -(t.r + CROWN + MOVE);
      for (const c of t.cells) {
        const X = c.x - x, Z = c.z - z;
        if (!all && (cl * Z - sl * X < r || sh * X - ch * Z < r)) continue;
        c.d = X * X + Z * Z;
        list.push(c);
      }
    }
    list.sort((a, b) => a.d - b.d);
    this._fill(this.view, list, x, z, null);
  }

  // The trees whose shadow falls on the map k (0: around the rider, 1: the
  // wide one), R metres around (x, y, z). ahead: the map may move by so much
  // before the next copy.
  shade(k, x, y, z, R, ahead = 0) {
    const A = this.shaded[k], mesh = this.shades[k];
    if (!mesh || (ahead && A && Math.hypot(x - A.x, y - A.y, z - A.z) < ahead)) return;
    this.shaded[k] = { x, y, z };
    const r = R + CROWN + ahead, list = [];
    for (const t of this.tiles.values()) {
      if (!t.cast) continue;
      for (const c of t.cells) {
        const X = c.x - x, Z = c.z - z, v = X * SY.x + Z * SY.z;
        if (Math.abs(X * SX.x + Z * SX.z) > r + t.r || v + (c.high + TALL - y) * SY.y < -r - t.r || v + (c.low - y) * SY.y > r + t.r) continue;
        list.push(c);
      }
    }
    this._fill(mesh, list, x, z, (X, Y, Z) => {
      const v = (X - x) * SY.x + (Y - y) * SY.y + (Z - z) * SY.z;
      return Math.abs((X - x) * SX.x + (Z - z) * SX.z) < r && v < r && v + TALL * SY.y > -r;
    });
  }

  dispose() {
    for (const m of this.group.children) m.geometry.dispose();
    this.group.clear();
    this.tiles.clear();
    this.cells.length = 0;
  }
}

// Room for `cap` trees as the sun sees them (the still shadows: landshade.js).
export const sunTrees = (set, cap) => crowd(set.geos[0].index, set.outline.count, set.depth, null, 0, cap);

// One tree, for the warm-up: the materials of the pool with their programs.
export function poolSample(set) {
  const m = crowd(set.geos[0].index, set.outline.count, set.material, set.depth, 0, 1), b = m.geometry.attributes.aTree.data;
  b.array.set([0, 0, 0, 1, 1, look(0, 1, 1, 1)]);
  m.geometry.instanceCount = 1;
  m.visible = true;
  return m;
}
