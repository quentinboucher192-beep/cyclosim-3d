// Reeds: here and there along a lake, a pond or a slow river, a bed of them
// stands in the shallow water at the foot of the bank. Real blades, drawn with
// the very same material as the posts of the road (nothing more to compile);
// the wind leans every tuft, through its matrix.
import * as THREE from 'three';
import { mulberry32, Noise2D } from './noise.js';
import { WIND } from './sky.js';
import { LAYER_TALL } from './terrain.js';
import { lakeLevel, riverY, riverWidth } from './waterways.js';
import { depthAt } from './shores.js';
import { postMaterial } from './bridges.js';
import { atOnce } from './slices.js';

const FAR = 150, CELL = 32; // (m)
const nz = new Noise2D(515);
const STEM = [0.13, 0.17, 0.055], LEAF = [0.085, 0.15, 0.036], DRY = [0.25, 0.2, 0.1], PLUME = [0.2, 0.145, 0.095];

// A tuft: stems with their long leaves, a plume on some of them. Both faces
// of each blade share their corners.
function tuft(stems, wide, leaves, seed) {
  const p = [], n = [], c = [], idx = [], rnd = mulberry32(seed);
  const at = (x, y, z, nx, nzz, col, k) => {
    const l = Math.hypot(nx, 1, nzz);
    p.push(x, y, z);
    n.push(nx / l, 1 / l, nzz / l);
    c.push(col[0] * k, col[1] * k, col[2] * k);
    return p.length / 3 - 1;
  };
  const tri = (a, b, d) => idx.push(a, b, d, a, d, b);
  for (let i = 0; i < stems; i++) {
    const a = rnd() * 6.283, r = 0.3 * Math.sqrt(rnd()), x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.62 + 0.38 * rnd();
    const lean = (0.04 + 0.16 * rnd()) * h, b = a + (rnd() - 0.5) * 2, tx = x + Math.cos(b) * lean, tz = z + Math.sin(b) * lean, q = rnd() * 3.14, wx = Math.cos(q) * wide, wz = Math.sin(q) * wide;
    const col = rnd() < 0.16 ? DRY : STEM, ox = Math.cos(a) * 0.45, oz = Math.sin(a) * 0.45, k = 0.8 + 0.4 * rnd();
    const mx = x + (tx - x) * 0.35, mz = z + (tz - z) * 0.35;
    const s0 = at(x - wx, -0.3, z - wz, ox, oz, col, 0.32 * k), s1 = at(x + wx, -0.3, z + wz, ox, oz, col, 0.32 * k);
    const s2 = at(mx - wx, h * 0.5, mz - wz, ox, oz, col, 0.75 * k), s3 = at(mx + wx, h * 0.5, mz + wz, ox, oz, col, 0.75 * k), s4 = at(tx, h, tz, ox, oz, col, 1.05 * k);
    tri(s0, s1, s3);
    tri(s0, s3, s2);
    tri(s2, s3, s4);
    for (let j = 0; j < leaves; j++) {
      // (they start from the stem, go up, and fall over)
      const t = 0.3 + (0.6 * (j + rnd())) / leaves, e = rnd() * 6.283, L = (0.17 + 0.13 * rnd()) * (1.2 - 0.5 * t), dx = Math.cos(e) * L, dz = Math.sin(e) * L, bx = x + (tx - x) * t, bz = z + (tz - z) * t, by = h * t, v = wide * 0.95, l1 = (0.75 + 0.5 * rnd()) * (0.6 + 0.5 * t);
      const f0 = at(bx, by, bz, dx, dz, LEAF, l1 * 0.8), f1 = at(bx + dx * 0.55 - dz * (v / L), by + L * 0.62, bz + dz * 0.55 + dx * (v / L), dx, dz, LEAF, l1 * 1.15), f2 = at(bx + dx * 0.55 + dz * (v / L), by + L * 0.62, bz + dz * 0.55 - dx * (v / L), dx, dz, LEAF, l1 * 1.15), f3 = at(bx + dx * 1.25, by + L * 0.52, bz + dz * 1.25, dx, dz, LEAF, l1 * 1.3);
      tri(f0, f1, f2);
      tri(f1, f3, f2);
    }
    if (rnd() < 0.45 && leaves) {
      const w = wide * 2.2, y0 = h * 0.93, y1 = h + 0.03, y2 = h + 0.12, g0 = at(tx, y0, tz, ox, oz, PLUME, 0.8), g1 = at(tx - wx * (w / wide), y1, tz - wz * (w / wide), ox, oz, PLUME, 1), g2 = at(tx + wx * (w / wide), y1, tz + wz * (w / wide), ox, oz, PLUME, 1), g3 = at(tx + Math.cos(b) * 0.05, y2, tz + Math.sin(b) * 0.05, ox, oz, PLUME, 1.15);
      tri(g0, g1, g2);
      tri(g1, g3, g2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(idx);
  return g;
}

const WL = Math.hypot(WIND.x, WIND.z), WX = WIND.x / WL, WZ = WIND.z / WL;
const step = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Reeds {
  // few: half as many blades
  constructor(scene, field, shores, slices, few) {
    Object.assign(this, { field, shores, slices });
    this.fine = few ? 24 : 38; // blade by blade up to there, then a few wide ones (m)
    this.cells = new Map(); // the tufts of a cell: [x, y, z, yaw, wide, high, ...]
    this.at = null;
    this.busy = false;
    this.near = [];
    this.far = [];
    this.group = new THREE.Group();
    const lot = (g, cap) => {
      const m = new THREE.InstancedMesh(g, postMaterial(), cap);
      m.count = 0;
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.layers.set(LAYER_TALL);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    };
    this.a = lot(tuft(few ? 8 : 14, few ? 0.0095 : 0.007, few ? 2 : 3, 3), few ? 70 : 220);
    this.b = lot(tuft(few ? 4 : 6, few ? 0.028 : 0.02, 0, 8), few ? 500 : 700);
    scene.add(this.group);
  }

  // The tufts of a cell of the shores (a job).
  *_sow(key, ids) {
    const S = this.shores, f = this.field, out = [], D = new Float32Array(1), W = new Int16Array(1);
    this.cells.set(key, out);
    for (const k of ids) {
      if (!S.isShore(k)) continue;
      const [ax, az, bx, bz, n] = S.sides.slice(k * 5, k * 5 + 5), w = S.list[n], lake = w.kind === 'l';
      if (!lake && riverWidth(w) < 26) continue;
      const l = Math.hypot(bx - ax, bz - az), rnd = mulberry32(k * 7919 + 11), tx = (bx - ax) / l, tz = (bz - az) / l, m = Math.ceil(l / 0.25);
      // (none where the water runs fast)
      const up = lake || !w.flow ? 0 : riverY(w, ax - tx * 12, az - tz * 12), down = up && riverY(w, bx + tx * 12, bz + tz * 12);
      const still = lake ? 1 : up == null || down == null ? 0 : 1 - step(0.0015, 0.004, Math.abs(up - down) / (l + 24));
      if (!still) continue;
      for (let i = 0; i < m; i++) {
        const s = rnd() * l, u = rnd(), r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), off = -0.5 + 3.4 * u;
        // (outwards is on the land)
        const x = ax + tx * s - tz * w.turn * off, z = az + tz * s + tx * w.turn * off;
        if (Math.floor(x / CELL) * 1048576 + Math.floor(z / CELL) !== key && Math.floor((ax + tx * s) / CELL) * 1048576 + Math.floor((az + tz * s) / CELL) !== key) continue;
        const bed = nz.noise(x / 31 + 7, z / 31) + 0.35 * nz.noise(x / 8, z / 8 - 5);
        if (r1 > step(0.3, 0.62, bed) * 0.95 * still) continue;
        if (!S.raster(x, z, 1, 1, 1, 8, D, W).next().value || !W[0]) continue;
        const d = D[0], deep = d > 0 ? depthAt(d, w, x, z) : -0.1 * -d;
        if (d < -0.7 || deep > 0.75) continue;
        const y = lake ? lakeLevel(f, w) : w.flow ? riverY(w, x, z) : null, road = f.roadQuery(x, z, 9);
        if (y == null || (road && road.d < 6.2)) continue;
        // (the ground rises above the water: a road, a wall)
        if (d <= 0 && f.height(x, z) > y + 1.2) continue;
        out.push(x, y - deep, z, r2 * 6.283, 0.8 + 0.5 * r3, (1.35 + 0.75 * r4) * (0.75 + 0.35 * step(0.3, 0.8, bed)) + Math.max(0, deep));
      }
      yield;
    }
  }

  *_look(x, z) {
    const r = Math.ceil(FAR / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), near = [], far = [];
    if (this.cells.size > 900) this.cells.clear();
    for (let i = ci - r; i <= ci + r; i++) {
      for (let j = cj - r; j <= cj + r; j++) {
        const key = i * 1048576 + j, ids = this.shores.cells.get(key);
        if (!ids) continue;
        if (!this.cells.has(key)) {
          yield* this._sow(key, ids);
          yield;
        }
        const l = this.cells.get(key);
        for (let q = 0; q < l.length; q += 6) {
          const d = (l[q] - x) ** 2 + (l[q + 2] - z) ** 2;
          if (d < this.fine * this.fine) near.push([d, l, q]);
          else if (d < FAR * FAR) far.push([d, l, q]);
        }
      }
    }
    const put = (list, m) => {
      list.sort((p, q) => p[0] - q[0]);
      const cap = m.instanceMatrix.count;
      const over = list.splice(cap);
      m.count = list.length;
      return over;
    };
    far.push(...put(near, this.a));
    put(far, this.b);
    this.near = near;
    this.far = far;
  }

  // Each frame: they lean with the gusts (the very wind of the trees and the
  // grass, see weather.js).
  _sway(list, m, t) {
    const a = m.instanceMatrix.array;
    for (let i = 0; i < list.length; i++) {
      const l = list[i][1], q = list[i][2], x = l[q], z = l[q + 2], u = x * WX + z * WZ, v = z * WX - x * WZ;
      const gust = step(0.08, 0.95, 0.5 + 0.24 * Math.sin(u * 0.14 - t * 0.84) + 0.17 * Math.sin(u * 0.061 + v * 0.048 - t * 0.366 + 1.7) + 0.13 * Math.sin(u * 0.03 + v * 0.09 - t * 0.18 + 4));
      const ph = u * 0.35 + (x * 12.9898 + z * 78.233) * 0.01, ts = t * 1.9, swing = Math.sin(ts - ph) * 0.7 + Math.sin(ts * 0.618 - ph * 0.7 + 2) * 0.3;
      const go = 0.16 * (0.12 + 0.55 * gust + (0.06 + 0.27 * gust) * swing), across = 0.16 * (0.03 + 0.09 * gust) * Math.sin(ts * 0.83 - ph * 1.3 + 1);
      const h = l[q + 5], w = l[q + 4], c = Math.cos(l[q + 3]) * w, s = Math.sin(l[q + 3]) * w, o = i * 16;
      a[o] = c;
      a[o + 1] = 0;
      a[o + 2] = -s;
      a[o + 3] = 0;
      a[o + 4] = (WX * go - WZ * across) * h;
      a[o + 5] = h;
      a[o + 6] = (WZ * go + WX * across) * h;
      a[o + 7] = 0;
      a[o + 8] = s;
      a[o + 9] = 0;
      a[o + 10] = c;
      a[o + 11] = 0;
      a[o + 12] = x - this.at[0];
      a[o + 13] = l[q + 1];
      a[o + 14] = z - this.at[1];
      a[o + 15] = 1;
    }
    m.instanceMatrix.clearUpdateRanges();
    m.instanceMatrix.addUpdateRange(0, list.length * 16);
    m.instanceMatrix.needsUpdate = true;
    m.visible = list.length > 0;
  }

  update(t, x, z, sync) {
    if (!this.busy && (!this.seen || Math.abs(x - this.seen[0]) + Math.abs(z - this.seen[1]) > 9)) {
      const first = !this.seen;
      this.seen = [x, z];
      if (sync || first || !this.slices) atOnce(this._look(x, z));
      else {
        this.busy = true;
        const end = () => (this.busy = false);
        this.slices.do(this._look(x, z), 'eau').then(end, end);
      }
    }
    if (!this.near.length && !this.far.length) return void (this.group.visible = false);
    this.group.visible = true;
    // (matrices near zero: the world is wide)
    this.at = [Math.round(x), Math.round(z)];
    this.group.position.set(this.at[0], 0, this.at[1]);
    this._sway(this.near, this.a, t);
    this._sway(this.far, this.b, t);
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of [this.a, this.b]) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}
