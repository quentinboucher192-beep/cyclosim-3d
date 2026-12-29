// The light of the sky, place by place. Between two rows of houses or under
// the trees only a part of the sky is seen; what hides it sends its own light
// instead: walls in the sun, warm; leaves, green and dim. A picture of the
// landscape from above says how much, in squares of 4 m, up to 1 km around.
// The materials ask for it at their points, not at each pixel (see weather.js).
//
//   const open = new OpenSky(terrain);   open.step(x, z, all) before each
//   picture of the landscape (a little of the work, or all of it at once)
import * as THREE from 'three';
import { shadeLeft, REF_DIR, SUN_COLOR } from './light.js';
import { RIDER_SKY } from './landlight.js';
import { TREE, kindOf } from './treepool.js';

const TILE = 250, N = 64, MANY = 8, SIDE = N * MANY, CELL = TILE / N; // squares of a tile; tiles of the picture
const FAR = 850; // (m) no more beyond: the picture begins again after 2 km
const half = THREE.DataUtils.toHalfFloat, whole = THREE.DataUtils.fromHalfFloat;

const blank = () => {
  const t = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.needsUpdate = true;
  return t;
};
export const OPEN = { value: null };

// What is lost of each colour where nothing of the sky is seen, between walls
// and under leaves (light on flat ground: the sky alone, then what comes back).
let LOST = null;
function lost() {
  if (LOST) return LOST;
  // (the light of the sky, from its share of the light in the sun)
  const k = shadeLeft(1, new THREE.Color()), sky = [k.r / (1 - k.r) * SUN_COLOR.r, k.g / (1 - k.g) * SUN_COLOR.g, k.b / (1 - k.b) * SUN_COLOR.b].map((x) => x * REF_DIR.y);
  const less = (c) => c.map((x, i) => 1 - Math.min(1, x / sky[i]));
  return (LOST = [less([0.55, 0.52, 0.5]), less([0.56, 0.68, 0.42])]);
}

const vec = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;
// at: the point in the world; out: the way it faces (a wall asks in front of it)
export const openHead = () => `uniform highp sampler2D uOpen;
varying vec3 vOpenSky;
vec3 openSky(vec3 p, vec2 out2) {
  vec4 o = textureLod(uOpen, (p.xz + out2 * 2.5) * ${(1 / (TILE * MANY)).toFixed(9)}, 0.0);
  float up = clamp(1.0 - (p.y - o.b) / max(o.a, 1.0), 0.0, 1.0) * clamp(${(FAR / 200).toFixed(2)} - distance(p.xz, cameraPosition.xz) * 0.005, 0.0, 1.0);
  return 1.0 - up * (o.r * ${vec(lost()[0])} + o.g * ${vec(lost()[1])});
}
`;

const mod = (a, n) => ((a % n) + n) % n;
const WAYS = Array.from({ length: 8 }, (_, k) => [Math.round(Math.cos((k * Math.PI) / 4) * 1.4), Math.round(Math.sin((k * Math.PI) / 4) * 1.4), k & 1 ? Math.SQRT2 : 1]);
const STEPS = [1, 2, 3, 5, 8], M = 8;

export class OpenSky {
  constructor(terrain) {
    this.terrain = terrain;
    this.data = new Uint16Array(SIDE * SIDE * 4); // (nothing hidden; what hides it is added)
    const t = (this.tex = new THREE.DataTexture(this.data, SIDE, SIDE, THREE.RGBAFormat, THREE.HalfFloatType));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    t.onUpdate = () => (this.sent = true); // (the whole of it the first time, then what changes)
    this.sent = false;
    this.raw = new WeakMap(); // a tile -> what stands on it
    this.begin();
    if (OPEN.value) OPEN.value.dispose();
    OPEN.value = t;
  }

  // (also when one goes back to a place left long ago: the picture begins again after 2 km)
  begin() {
    this.done = new WeakMap(); // a tile -> the tiles beside it that were there
    this.job = null;
    this.seen = -1;
    this.todo = [];
  }

  // (true: there is more to do)
  step(x, z, all = false) {
    const { terrain } = this;
    if (this.seen !== terrain.version) {
      this.seen = terrain.version;
      this.todo = null;
    }
    for (;;) {
      if (!this.job) {
        const t = this._next(x, z);
        if (!t) return false;
        this.job = this._tile(t);
      }
      const end = performance.now() + 0.7;
      try {
        do if (this.job.next().done) this.job = null;
        while (this.job && (all || performance.now() < end));
      } catch (e) {
        // (a ride never stops for this)
        console.warn('open sky', e);
        this.job = null;
      }
      if (!all) return true;
    }
  }

  // The same for the rider, all of him at once (see rider.js). now: no passing
  // from one value to the next (a jump, a film)
  rider(x, z, now) {
    const u = x / CELL - 0.5, v = z / CELL - 0.5, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, [house, tree] = lost();
    let h = 0, t = 0;
    for (let k = 0; k < 4; k++) {
      const q = (mod(j + (k >> 1), SIDE) * SIDE + mod(i + (k & 1), SIDE)) * 4, w = (k & 1 ? a : 1 - a) * (k >> 1 ? b : 1 - b);
      h += w * whole(this.data[q]);
      t += w * whole(this.data[q + 1]);
    }
    const s = RIDER_SKY.value, f = now ? 1 : 0.12, to = (c) => 1 - 0.85 * (h * house[c] + t * tree[c]);
    s.set(s.x + (to(0) - s.x) * f, s.y + (to(1) - s.y) * f, s.z + (to(2) - s.z) * f);
  }

  // the closest tile that is not done, or was done without one beside it
  _next(x, z) {
    const { terrain, done } = this;
    if (!this.todo) {
      this.todo = [];
      for (const t of terrain.tiles.values()) {
        if (!t.whole || Math.hypot(t.cx - x, t.cz - z) > FAR + 200) continue;
        const n = this._beside(t);
        if (done.get(t) !== n) this.todo.push(t);
      }
      this.todo.sort((a, b) => Math.hypot(b.cx - x, b.cz - z) - Math.hypot(a.cx - x, a.cz - z));
    }
    return this.todo.pop();
  }

  _beside(t) {
    let n = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const o = this.terrain.tiles.get(this.terrain._key(t.i + a, t.j + b));
      n = n * 2 + (o && o.whole ? 1 : 0);
    }
    return n;
  }

  // What stands on a tile: the height of its houses, that of its trees and how
  // much of each square they cover.
  *_raw(t) {
    let r = this.raw.get(t);
    if (r) return r;
    r = { house: new Float32Array(N * N), tree: new Float32Array(N * N), cover: new Float32Array(N * N) };
    let n = 0;
    for (const [pts, high] of t.houses || []) {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let q = 0; q < pts.length; q += 2) {
        a = Math.min(a, pts[q]);
        b = Math.max(b, pts[q]);
        c = Math.min(c, pts[q + 1]);
        d = Math.max(d, pts[q + 1]);
      }
      const i0 = Math.max(0, Math.floor((a - t.x0) / CELL)), i1 = Math.min(N - 1, Math.floor((b - t.x0) / CELL)), j0 = Math.max(0, Math.floor((c - t.z0) / CELL)), j1 = Math.min(N - 1, Math.floor((d - t.z0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = t.x0 + (i + 0.5) * CELL, z = t.z0 + (j + 0.5) * CELL, o = j * N + i;
        let isIn = false;
        for (let q = 0, p = pts.length - 2; q < pts.length; p = q, q += 2) {
          if (pts[q + 1] > z !== pts[p + 1] > z && x < ((pts[p] - pts[q]) * (z - pts[q + 1])) / (pts[p + 1] - pts[q + 1]) + pts[q]) isIn = !isIn;
        }
        if (isIn) r.house[o] = Math.max(r.house[o], high);
      }
      if (++n % 24 === 0) yield;
    }
    const kinds = this.terrain.trees.kinds, crowd = this.terrain.crowd && this.terrain.crowd.tiles.get(t);
    if (crowd) {
      const T = crowd.data;
      for (let k = 0; k < T.length; k += TREE) {
        const kind = kinds[kindOf(T[k + 5])], R = (Math.abs(T[k + 3]) * kind.width) / 2, high = T[k + 4] * kind.height, x = T[k] + TILE / 2, z = T[k + 2] + TILE / 2, w = R + CELL / 2;
        for (let j = Math.max(0, Math.floor((z - w) / CELL)); j <= Math.min(N - 1, Math.floor((z + w) / CELL)); j++) for (let i = Math.max(0, Math.floor((x - w) / CELL)); i <= Math.min(N - 1, Math.floor((x + w) / CELL)); i++) {
          const s = Math.min(1, (w - Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z)) / CELL), o = j * N + i;
          if (s <= 0) continue;
          r.cover[o] = 1 - (1 - r.cover[o]) * (1 - 0.8 * s);
          r.tree[o] = Math.max(r.tree[o], high);
        }
        if (++n % 200 === 0) yield;
      }
    }
    this.raw.set(t, r);
    return r;
  }

  *_tile(t) {
    const { terrain } = this, W = N + 2 * M, house = new Float32Array(W * W), tree = new Float32Array(W * W), cover = new Float32Array(W * W);
    this.done.set(t, this._beside(t));
    // ---- the tile and the edges of those beside it
    let any = false;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const o = terrain.tiles.get(terrain._key(t.i + a, t.j + b));
      if (!o || !o.whole) continue;
      const r = yield* this._raw(o);
      for (let j = Math.max(-M, b * N); j < Math.min(N + M, (b + 1) * N); j++) for (let i = Math.max(-M, a * N); i < Math.min(N + M, (a + 1) * N); i++) {
        const p = (j - b * N) * N + (i - a * N), q = (j + M) * W + i + M;
        house[q] = r.house[p];
        tree[q] = r.tree[p] * Math.min(1, r.cover[p] * 1.3);
        cover[q] = r.cover[p];
        if (house[q] || cover[q]) any = true;
      }
    }
    yield;
    // ---- the heights of the ground, more widely
    const G = 17, g = new Float32Array(G * G), f = terrain.field;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) g[j * G + i] = f.height(t.x0 + (i * TILE) / (G - 1), t.z0 + (j * TILE) / (G - 1));
    yield;
    // ---- what is hidden, by houses and by trees
    const H = new Float32Array(N * N), L = new Float32Array(N * N), T = new Float32Array(N * N);
    for (let j = 0; j < N && any; j++) {
      for (let i = 0; i < N; i++) {
        const c = (j + M) * W + i + M, o = j * N + i;
        if (house[c] > 0) {
          H[o] = -1;
          continue;
        }
        let h = 0, l = 0, tall = 0;
        for (const [dx, dz, far] of WAYS) {
          let mh = 0, ml = 0;
          for (const s of STEPS) {
            const q = c + (dz * W + dx) * s, d = s * far * CELL - 0.35 * CELL;
            if (house[q] > mh * d) mh = house[q] / d;
            if (tree[q] > ml * d) ml = tree[q] / d;
            if (s < 4) tall = Math.max(tall, house[q], tree[q]);
          }
          mh = (mh * mh) / (1 + mh * mh);
          ml = 0.6 * ((ml * ml) / (1 + ml * ml));
          h += mh;
          l += Math.max(0, ml - mh);
        }
        const over = 0.5 * (0.4 * cover[c] + 0.15 * (cover[c - 1] + cover[c + 1] + cover[c - W] + cover[c + W]));
        h /= 8;
        l /= 8;
        H[o] = h * (1 - over);
        L[o] = l + (1 - l - h) * over;
        T[o] = Math.max(tall, tree[c]);
      }
      if (j % 8 === 7) yield;
    }
    // ---- a house: what is around it goes on under it (its walls ask there too)
    for (let n = 0; n < 3 && any; n++) {
      const old = H.slice();
      let left = false;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const o = j * N + i;
        if (old[o] >= 0) continue;
        let k = 0, h = 0, l = 0, tall = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(N - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(N - 1, i + 1); a++) {
          const q = b * N + a;
          if (old[q] < 0) continue;
          k++;
          h += old[q];
          l += L[q];
          tall += T[q];
        }
        if (!k) {
          left = true;
          continue;
        }
        H[o] = h / k;
        L[o] = l / k;
        T[o] = tall / k;
      }
      if (!left) break;
    }
    yield;
    // ---- into the picture
    const x0 = mod(t.i, MANY) * N, y0 = mod(t.j, MANY) * N;
    for (let j = 0; j < N; j++) {
      let q = ((y0 + j) * SIDE + x0) * 4;
      const v = ((j + 0.5) / N) * (G - 1), v0 = Math.floor(v), fv = v - v0;
      for (let i = 0; i < N; i++, q += 4) {
        const o = j * N + i, u = ((i + 0.5) / N) * (G - 1), u0 = Math.floor(u), fu = u - u0, k = v0 * G + u0;
        this.data[q] = half(Math.max(0, H[o]));
        this.data[q + 1] = half(L[o]);
        this.data[q + 2] = half((g[k] * (1 - fu) + g[k + 1] * fu) * (1 - fv) + (g[k + G] * (1 - fu) + g[k + G + 1] * fu) * fv);
        this.data[q + 3] = half(Math.max(3, T[o]));
      }
      if (this.sent) this.tex.addUpdateRange(((y0 + j) * SIDE + x0) * 4, N * 4);
    }
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose();
    this.job = null;
    RIDER_SKY.value.set(1, 1, 1);
    if (OPEN.value === this.tex) OPEN.value = blank();
  }
}
OPEN.value = blank();
