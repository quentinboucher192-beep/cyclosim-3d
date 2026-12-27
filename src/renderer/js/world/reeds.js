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

// What one sees of the stems where they stand in the water, drawn on its
// surface once it is there: their foot down to the bed, darker, shifted as the
// water shifts it, a few hands of their reflection, a ring around each.
const SEEN = 17; // (m)
const feetVert = `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aBit; // side, how far down (0..1), which of the three, half width
attribute vec3 aLean;
attribute vec3 aTint;
attribute float aDeep; // how deep the water is under the tuft
uniform float uTime;
varying vec3 vTint;
varying vec4 vBit; // across and its half width (m), down (0..1), which
varying vec4 vEye; // depth there, what is mirrored, a pixel (m), how near
void main() {
  mat4 M = modelMatrix * instanceMatrix;
  vec3 P = (M * vec4(position, 1.0)).xyz, L = mat3(M) * aLean;
  P.y += 0.02;
  L /= L.y;
  vec3 V = cameraPosition - P;
  float up = V.y, dist = length(V);
  V /= dist;
  float s = aBit.y, wide = aBit.w * length(M[0].xyz), px = dist / (450.0 * projectionMatrix[1][1]);
  vTint = aTint;
  vec3 A = P, side = normalize(vec3(V.z, 0.0, -V.x));
  float run = 0.0;
  if (aBit.z < 0.5) {
    run = aDeep * s;
    A -= vec3(L.x, 0.0, L.z) * run;
    A.y -= run * V.y / sqrt(0.7689 + V.y * V.y);
  } else if (aBit.z < 1.5) {
    run = 0.6 * s;
    A += vec3(L.x, -1.0, L.z) * run;
  }
  // (from the eye through that point, to the surface: it hides, and is hidden,
  // as the water is)
  vec3 W = cameraPosition + (A - cameraPosition) * ((up - 0.012) / max(up + P.y - A.y, 0.01));
  if (aBit.z < 1.5) {
    float w = wide + px;
    W += side * (aBit.x * w + (aBit.z < 0.5 ? 0.03 : 0.05) * run * sin(uTime * 1.9 + run * 21.0 + P.x * 5.0));
    vBit = vec4(aBit.x * w, wide, s, aBit.z);
  } else {
    W = P + vec3(aBit.x, 0.0, aBit.y) * 0.05;
    W.y += 0.012;
    vBit = vec4(aBit.xyy, 2.0);
  }
  vEye = vec4(run, 0.02 + 0.98 * pow(1.0 - max(V.y, 0.0), 5.0), px, (1.0 - smoothstep(${(SEEN * 0.6).toFixed(1)}, ${SEEN.toFixed(1)}, dist)) * smoothstep(0.03, 0.12, aDeep));
  gl_Position = up > 0.2 && aDeep > 0.03 && dist < ${SEEN.toFixed(1)} ? projectionMatrix * viewMatrix * vec4(W, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>
}`;
const feetFrag = `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uSunK;
varying vec3 vTint;
varying vec4 vBit;
varying vec4 vEye;
void main() {
  #include <logdepthbuf_fragment>
  vec3 lit = vec3(0.285, 0.327, 0.398) * dySkyK.rgb + vec3(0.764, 0.685, 0.564) * dySunK.rgb * (dySunK.w * 0.6 * uSunK);
  vec3 col;
  float a = vEye.w;
  if (vBit.w < 1.5) {
    a *= 1.0 - smoothstep(max(vBit.y - vEye.z, 0.0), vBit.y + vEye.z, abs(vBit.x));
    if (vBit.w < 0.5) {
      col = vTint * lit * exp(-vec3(1.9, 0.9, 1.1) * vEye.x) * 0.8;
      a *= (1.0 - vEye.y) * exp(-1.5 * vEye.x) * (1.0 - 0.7 * smoothstep(0.75, 1.0, vBit.z));
    } else {
      col = vTint * lit * 0.6;
      a *= min(2.2 * vEye.y, 0.45) * (1.0 - vBit.z) * (0.7 + 0.3 * sin(vEye.x * 34.0 - uTime * 2.3));
    }
  } else {
    float r = length(vBit.xy), at = 0.62 + 0.1 * sin(uTime * 1.7 + vTint.x * 90.0);
    col = lit * 0.75;
    a *= 0.3 * (1.0 - smoothstep(0.0, 0.2, abs(r - at))) * (1.0 - smoothstep(0.004, 0.014, vEye.z));
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function feet(stems) {
  const p = [], b = [], l = [], c = [], idx = [];
  for (const [x, z, lx, ly, lz, wide, col, k] of stems) {
    const put = (side, s, kind) => {
      p.push(x, FOOT, z);
      b.push(side, s, kind, wide);
      l.push(lx, ly, lz);
      c.push(col[0] * k, col[1] * k, col[2] * k);
    };
    for (const [kind, n] of [[0, 4], [1, 3]]) {
      const o = p.length / 3;
      for (let i = 0; i <= n; i++) put(-1, i / n, kind), put(1, i / n, kind);
      for (let i = 0; i < n; i++) idx.push(o + i * 2, o + i * 2 + 1, o + i * 2 + 2, o + i * 2 + 1, o + i * 2 + 3, o + i * 2 + 2);
    }
    const o = p.length / 3;
    put(-1, -1, 2), put(1, -1, 2), put(1, 1, 2), put(-1, 1, 2);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('aBit', new THREE.Float32BufferAttribute(b, 4));
  g.setAttribute('aLean', new THREE.Float32BufferAttribute(l, 3));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(idx);
  return g;
}

// (one that is not seen, to make the program ready, see warmup.js)
export function feetSample(material) {
  const g = feet([[0, 0, 0, 1, 0, 0.01, STEM, 1]]), m = new THREE.InstancedMesh(g, material, 1);
  g.setAttribute('aDeep', new THREE.InstancedBufferAttribute(new Float32Array(1), 1));
  m.setMatrixAt(0, new THREE.Matrix4());
  m.frustumCulled = false;
  return m;
}

const FOOT = -0.06; // where a tuft begins, of its height
// A tuft: stems with their long leaves, a plume on some of them. Both faces
// of each blade share their corners.
// (foot: how light it is down there)
function tuft(stems, wide, leaves, seed, foot = 0.32) {
  const p = [], n = [], c = [], idx = [], roots = [], rnd = mulberry32(seed);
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
    const s0 = at(x - wx, FOOT, z - wz, ox, oz, col, foot * k), s1 = at(x + wx, FOOT, z + wz, ox, oz, col, foot * k);
    const s2 = at(mx - wx, h * 0.5, mz - wz, ox, oz, col, 0.75 * k), s3 = at(mx + wx, h * 0.5, mz + wz, ox, oz, col, 0.75 * k), s4 = at(tx, h, tz, ox, oz, col, 1.05 * k);
    roots.push([x, z, mx - x, h * 0.5 - FOOT, mz - z, wide, col, 0.45 * k]);
    tri(s0, s1, s3);
    tri(s0, s3, s2);
    tri(s2, s3, s4);
    for (let j = 0; j < leaves; j++) {
      // (they start from the stem, go up, and fall over)
      const t = 0.3 + (0.6 * (j + rnd())) / leaves, e = rnd() * 6.283, L = (0.17 + 0.13 * rnd()) * (1.2 - 0.5 * t), dx = Math.cos(e) * L, dz = Math.sin(e) * L, bx = x + (tx - x) * t, bz = z + (tz - z) * t, by = h * t, v = foot < 0.5 ? Math.min(wide * 0.95, 0.0067) : wide * 0.95, l1 = (0.75 + 0.5 * rnd()) * (0.6 + 0.5 * t);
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
  g.userData.roots = roots;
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
    this.cells = new Map(); // the tufts of a cell: [x, y, z, yaw, wide, high, ...], and in .deep how deep each stands in the water (0: on the bank)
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
    this.a = lot(tuft(few ? 8 : 14, few ? 0.008 : 0.007, few ? 2 : 3, 3), few ? 70 : 220);
    // (from afar too they are thin, with leaves that fall over: a few wide ones look like dark sticks)
    this.b = lot(tuft(few ? 5 : 7, few ? 0.013 : 0.011, few ? 1 : 2, 8, 0.6), few ? 500 : 700);
    const seen = new THREE.ShaderMaterial({ name: 'reedfeet', uniforms: { uTime: { value: 0 }, uSunK: { value: 1 } }, vertexShader: feetVert, fragmentShader: feetFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.feet = [this.a, this.b].map((m) => {
      const g = feet(m.geometry.userData.roots), q = new THREE.InstancedMesh(g, seen, 1);
      g.setAttribute('aDeep', new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count), 1));
      q.instanceMatrix = m.instanceMatrix; // (they move with their tuft)
      q.count = 0;
      q.frustumCulled = false;
      q.renderOrder = 0.5; // (on the water)
      this.group.add(q);
      return q;
    });
    scene.add(this.group);
  }

  // The clock and the sun of the water.
  light(uTime, uSunK) {
    Object.assign(this.feet[0].material.uniforms, { uTime, uSunK });
  }

  // The tufts of a cell of the shores (a job).
  *_sow(key, ids) {
    const S = this.shores, f = this.field, out = [], D = new Float32Array(1), W = new Int16Array(1);
    out.deep = [];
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
        // (in the water a tuft begins at the surface: its feet are drawn apart; on
        // the bank it goes down into the ground)
        const tall = (1.35 + 0.75 * r4) * (0.75 + 0.35 * step(0.3, 0.8, bed)), wade = deep > 0.04, h = wade ? (tall + 0.02) / (1 - FOOT) : tall + Math.max(0, deep) + 0.2;
        out.push(x, wade ? y - 0.02 - FOOT * h : y - deep - 0.2, z, r2 * 6.283, 0.8 + 0.5 * r3, h);
        out.deep.push(wade ? deep : 0);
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
    // (only those one can look down at)
    this.feet.forEach((m, i) => {
      const l = i ? far : near, deep = m.geometry.attributes.aDeep;
      let n = 0;
      for (; n < l.length && l[n][0] < (SEEN + 9) ** 2; n++) deep.array[n] = l[n][1].deep[l[n][2] / 6];
      m.count = n;
      m.visible = n > 0;
      deep.needsUpdate = true;
    });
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
      // (its foot stays where it is)
      const f = l.deep[q / 6] ? -FOOT : 0;
      a[o + 12] = x - this.at[0] + f * a[o + 4];
      a[o + 13] = l[q + 1];
      a[o + 14] = z - this.at[1] + f * a[o + 6];
      a[o + 15] = 1;
    }
    m.instanceMatrix.clearUpdateRanges();
    m.instanceMatrix.addUpdateRange(0, list.length * 16);
    m.instanceMatrix.needsUpdate = true;
    m.visible = list.length > 0;
  }

  update(t, x, z, sync) {
    if (!this.busy && (!this.seen || Math.abs(x - this.seen[0]) + Math.abs(z - this.seen[1]) > 9)) {
      this.seen = [x, z];
      if (sync || !this.slices) atOnce(this._look(x, z));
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
    for (const m of this.feet) m.geometry.dispose();
    this.feet[0].material.dispose();
  }
}
