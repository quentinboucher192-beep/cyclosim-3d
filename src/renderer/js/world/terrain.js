// Terrain generated around the route: a height field that follows the road
// exactly near the asphalt and blends into procedural hills and mountains,
// streamed as tiles around the rider, plus a coarse far-away horizon mesh.
import * as THREE from 'three';
import { Noise2D, mulberry32, smoothstep } from './noise.js';

export const ROAD_HALF = 3.2; // half width of the asphalt (m)

// ------------------------------------------------------------------ field ---
export class TerrainField {
  constructor(route, seed = 1234) {
    this.route = route;
    this.noise = new Noise2D(seed);
    this.noise2 = new Noise2D(seed + 77);
    const relief = route.stats.maxEle - route.stats.minEle;
    this.hillAmp = Math.max(10, Math.min(55, relief * 0.22 + 8));
    this.mountAmp = Math.max(160, Math.min(1200, relief * 1.6 + 120));
    this.snowLine = 2450;
    this.treeLine = 2050;
    this._buildIndex();
    this._buildCoarse();
  }

  _buildIndex() {
    const r = this.route;
    const C = (this.cell = 40);
    const idx = (this.idx = new Map());
    const key = (ix, iz) => (ix + 40000) * 80000 + (iz + 40000);
    this.key = key;
    for (let i = 0; i < r.n - 1; i++) {
      const ks = new Set([
        key(Math.floor(r.x[i] / C), Math.floor(r.z[i] / C)),
        key(Math.floor(r.x[i + 1] / C), Math.floor(r.z[i + 1] / C)),
      ]);
      for (const k of ks) {
        let a = idx.get(k);
        if (!a) idx.set(k, (a = []));
        a.push(i);
      }
    }
  }

  // Nearest point of the road centre line within maxR -> {d, y} or null.
  // When another part of the route (e.g. the next hairpin) is also close, the
  // road elevations are blended so the slope between both is smooth.
  roadQuery(x, z, maxR = 150) {
    const r = this.route, C = this.cell;
    const X = r.x, Z = r.z, Y = r.y;
    const cx = Math.floor(x / C), cz = Math.floor(z / C), rr = Math.ceil(maxR / C);
    const max2 = maxR * maxR;
    const cd = this._cd || (this._cd = new Float64Array(4096));
    const ci = this._ci || (this._ci = new Int32Array(4096));
    const cy = this._cy || (this._cy = new Float64Array(4096));
    let nc = 0, best = max2, bk = -1;
    for (let dz = -rr; dz <= rr; dz++) {
      for (let dx = -rr; dx <= rr; dx++) {
        const arr = this.idx.get(this.key(cx + dx, cz + dz));
        if (!arr) continue;
        for (let k = 0; k < arr.length; k++) {
          const i = arr[k];
          const ax = X[i], az = Z[i];
          const vx = X[i + 1] - ax, vz = Z[i + 1] - az;
          const l2 = vx * vx + vz * vz || 1e-9;
          let t = ((x - ax) * vx + (z - az) * vz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + vx * t - x, pz = az + vz * t - z;
          const d2 = px * px + pz * pz;
          if (d2 >= max2 || nc >= 4096) continue;
          cd[nc] = d2;
          ci[nc] = i;
          cy[nc] = Y[i] + (Y[i + 1] - Y[i]) * t;
          if (d2 < best) {
            best = d2;
            bk = nc;
          }
          nc++;
        }
      }
    }
    if (bk < 0) return null;
    // closest candidate belonging to another part of the route
    const sep = 120 / r.ds;
    let b2 = max2, k2 = -1;
    for (let k = 0; k < nc; k++) {
      if (cd[k] < b2 && Math.abs(ci[k] - ci[bk]) > sep) {
        b2 = cd[k];
        k2 = k;
      }
    }
    let y = cy[bk];
    if (k2 >= 0) {
      const w1 = 1 / (best * best + 1e-6), w2 = 1 / (b2 * b2 + 1e-6); // 1/d^4
      y = (cy[bk] * w1 + cy[k2] * w2) / (w1 + w2);
    }
    return { d: Math.sqrt(best), y };
  }

  _buildCoarse() {
    const r = this.route;
    const margin = 10000;
    const ext = Math.max(r.maxX - r.minX, r.maxZ - r.minZ) + 2 * margin;
    const cs = (this.cs = Math.max(60, Math.ceil(ext / 420)));
    this.gx0 = r.minX - margin;
    this.gz0 = r.minZ - margin;
    const nx = (this.nx = Math.ceil((r.maxX - r.minX + 2 * margin) / cs) + 2);
    const nz = (this.nz = Math.ceil((r.maxZ - r.minZ + 2 * margin) / cs) + 2);
    const N = nx * nz;
    const sum = new Float32Array(N), wsum = new Float32Array(N);
    const dist = new Float32Array(N).fill(1e9);
    const step = Math.max(1, Math.round(cs / 3 / r.ds));
    for (let i = 0; i < r.n; i += step) {
      const fx = (r.x[i] - this.gx0) / cs, fz = (r.z[i] - this.gz0) / cs;
      const ix = Math.round(fx), iz = Math.round(fz);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const cx = ix + dx, cz = iz + dz;
          if (cx < 0 || cz < 0 || cx >= nx || cz >= nz) continue;
          const d2 = (cx - fx) ** 2 + (cz - fz) ** 2;
          const w = Math.exp(-d2 / 2);
          const c = cz * nx + cx;
          sum[c] += w * r.y[i];
          wsum[c] += w;
          const dm = Math.sqrt(d2) * cs;
          if (dm < dist[c]) dist[c] = dm;
        }
      }
    }
    // base elevation: known cells, then flood-fill outwards, then blur
    const base = new Float32Array(N);
    const def = new Uint8Array(N);
    const queue = new Int32Array(N);
    let qh = 0, qt = 0;
    for (let c = 0; c < N; c++) {
      if (wsum[c] > 0.05) {
        base[c] = sum[c] / wsum[c];
        def[c] = 1;
        queue[qt++] = c;
      }
    }
    while (qh < qt) {
      const c = queue[qh++];
      const cx = c % nx, cz = (c / nx) | 0;
      const nb = [cx > 0 ? c - 1 : -1, cx < nx - 1 ? c + 1 : -1, cz > 0 ? c - nx : -1, cz < nz - 1 ? c + nx : -1];
      for (const b of nb) {
        if (b >= 0 && !def[b]) {
          def[b] = 1;
          base[b] = base[c];
          queue[qt++] = b;
        }
      }
    }
    const tmp = new Float32Array(N);
    for (let pass = 0; pass < 5; pass++) {
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const c = z * nx + x;
          tmp[c] = (base[x > 0 ? c - 1 : c] + 2 * base[c] + base[x < nx - 1 ? c + 1 : c]) / 4;
        }
      }
      for (let z = 0; z < nz; z++) {
        for (let x = 0; x < nx; x++) {
          const c = z * nx + x;
          base[c] = (tmp[z > 0 ? c - nx : c] + 2 * tmp[c] + tmp[z < nz - 1 ? c + nx : c]) / 4;
        }
      }
    }
    // chamfer distance transform
    const D1 = cs, D2 = cs * Math.SQRT2;
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const c = z * nx + x;
        let d = dist[c];
        if (x > 0) d = Math.min(d, dist[c - 1] + D1);
        if (z > 0) {
          d = Math.min(d, dist[c - nx] + D1);
          if (x > 0) d = Math.min(d, dist[c - nx - 1] + D2);
          if (x < nx - 1) d = Math.min(d, dist[c - nx + 1] + D2);
        }
        dist[c] = d;
      }
    }
    for (let z = nz - 1; z >= 0; z--) {
      for (let x = nx - 1; x >= 0; x--) {
        const c = z * nx + x;
        let d = dist[c];
        if (x < nx - 1) d = Math.min(d, dist[c + 1] + D1);
        if (z < nz - 1) {
          d = Math.min(d, dist[c + nx] + D1);
          if (x < nx - 1) d = Math.min(d, dist[c + nx + 1] + D2);
          if (x > 0) d = Math.min(d, dist[c + nx - 1] + D2);
        }
        dist[c] = d;
      }
    }
    this.base = base;
    this.dist = dist;
  }

  _bilinear(arr, x, z) {
    let fx = (x - this.gx0) / this.cs, fz = (z - this.gz0) / this.cs;
    fx = Math.max(0, Math.min(this.nx - 1.001, fx));
    fz = Math.max(0, Math.min(this.nz - 1.001, fz));
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
    const c = iz * this.nx + ix;
    const a = arr[c] + (arr[c + 1] - arr[c]) * tx;
    const b = arr[c + this.nx] + (arr[c + this.nx + 1] - arr[c + this.nx]) * tx;
    return a + (b - a) * tz;
  }

  // Terrain height. `info` (optional) receives {d: distance to road}.
  height(x, z, info, far = false) {
    const base = this._bilinear(this.base, x, z);
    const dc = this._bilinear(this.dist, x, z);
    let d = dc, road = null;
    if (!far && dc < this.cs * 1.6 + 150) {
      road = this.roadQuery(x, z, 150);
      d = road ? road.d : Math.max(dc, 150);
    }
    const n = this.noise;
    const hills = (n.fbm(x / 430, z / 430, 4) * this.hillAmp + n.fbm(x / 1600 + 31.7, z / 1600 - 12.1, 3) * this.hillAmp * 2.4) * smoothstep(10, 150, d);
    const m = this.noise2.ridged(x / 4300, z / 4300, 4) - 0.38;
    const mount = Math.max(m, -0.12) * this.mountAmp * smoothstep(400, 3500, dc);
    let h = base + hills + mount;
    if (road) {
      const ry = road.y - 0.3;
      h = ry + (h - ry) * smoothstep(ROAD_HALF + 0.9, ROAD_HALF + 26, road.d);
    }
    if (info) info.d = d;
    return h;
  }
}

// ------------------------------------------------------------ textures ---
function detailTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const rnd = mulberry32(99);
  const nz = new Noise2D(5);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const v = 200 + nz.fbm(x / 22, y / 22, 3) * 30 + (rnd() - 0.5) * 50;
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// --------------------------------------------------------------- colors ---
const C_GRASS1 = new THREE.Color('#5d8a35');
const C_GRASS2 = new THREE.Color('#7a9a3f');
const C_DRY = new THREE.Color('#9a9350');
const C_FOREST = new THREE.Color('#3f6b2a');
const C_ROCK = new THREE.Color('#7d776d');
const C_SNOW = new THREE.Color('#f3f6fa');
const C_VERGE = new THREE.Color('#7a6e55');
const tmpC = new THREE.Color();

function terrainColor(field, x, z, h, ny, d, out) {
  const n = field.noise;
  const v = n.noise(x / 90, z / 90) * 0.5 + 0.5;
  out.copy(C_GRASS1).lerp(C_GRASS2, v);
  const dry = smoothstep(0.35, 0.75, n.noise(x / 700 + 9, z / 700) * 0.5 + 0.5);
  out.lerp(C_DRY, dry * 0.45);
  const forest = smoothstep(0.05, 0.35, n.fbm(x / 650, z / 650, 2));
  out.lerp(C_FOREST, forest * 0.6);
  const alpine = smoothstep(field.treeLine - 150, field.treeLine + 250, h);
  out.lerp(C_ROCK, alpine * 0.35);
  const rock = smoothstep(0.86, 0.68, ny);
  out.lerp(C_ROCK, rock);
  const snow = smoothstep(field.snowLine - 80 + n.noise(x / 300, z / 300) * 120, field.snowLine + 120, h) * smoothstep(0.55, 0.75, ny);
  out.lerp(C_SNOW, snow);
  if (d < ROAD_HALF + 3) out.lerp(C_VERGE, smoothstep(ROAD_HALF + 3, ROAD_HALF + 0.8, d) * 0.7);
  return out;
}

// ---------------------------------------------------------------- trees ---
function makeTreeGeometries() {
  const paint = (g, color) => {
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const merge = (parts) => {
    let total = 0;
    for (const p of parts) total += p.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
    let o = 0;
    for (const p of parts) {
      pos.set(p.attributes.position.array, o * 3);
      nor.set(p.attributes.normal.array, o * 3);
      col.set(p.attributes.color.array, o * 3);
      o += p.attributes.position.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  };
  const trunk = (h, r) => paint(new THREE.CylinderGeometry(r * 0.7, r, h, 5).translate(0, h / 2, 0), '#5a4030');
  const conifer = merge([
    trunk(1.6, 0.22),
    paint(new THREE.ConeGeometry(1.9, 3.6, 7).translate(0, 3.0, 0), '#2f5a2c'),
    paint(new THREE.ConeGeometry(1.45, 3.0, 7).translate(0, 4.6, 0), '#356630'),
    paint(new THREE.ConeGeometry(0.95, 2.4, 7).translate(0, 6.0, 0), '#3b7035'),
  ]);
  const leafy = merge([
    trunk(2.4, 0.26),
    paint(new THREE.IcosahedronGeometry(2.2, 0).translate(0, 4.0, 0), '#4f7f2f'),
    paint(new THREE.IcosahedronGeometry(1.5, 0).translate(0.9, 5.0, 0.4), '#5b8c34'),
  ]);
  return { conifer, leafy };
}

// ---------------------------------------------------------------- tiles ---
export class TerrainTiles {
  constructor(scene, field, opts = {}) {
    this.scene = scene;
    this.field = field;
    this.size = 250;
    this.segs = 50;
    this.radius = opts.radius || 1300;
    this.treeDensity = opts.treeDensity ?? 1;
    this.shadows = !!opts.shadows;
    this.tiles = new Map();
    this.detail = detailTexture();
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.detail });
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.treeGeo = makeTreeGeometries();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.far = new FarTerrain(scene, field, this.detail, this.radius);
  }

  _key(i, j) {
    return i + ',' + j;
  }

  _wanted(x, z, radius) {
    const S = this.size;
    const out = [];
    const ci = Math.floor(x / S), cj = Math.floor(z / S), rr = Math.ceil(radius / S) + 1;
    for (let j = cj - rr; j <= cj + rr; j++) {
      for (let i = ci - rr; i <= ci + rr; i++) {
        const tx = (i + 0.5) * S, tz = (j + 0.5) * S;
        const d = Math.hypot(tx - x, tz - z);
        if (d < radius) out.push({ i, j, d });
      }
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  // Load missing tiles within the time budget, drop distant ones.
  update(x, z, budgetMs = 6) {
    const t0 = performance.now();
    const wanted = this._wanted(x, z, this.radius);
    for (const w of wanted) {
      const k = this._key(w.i, w.j);
      if (this.tiles.has(k)) continue;
      this._build(w.i, w.j);
      if (performance.now() - t0 > budgetMs) break;
    }
    const maxD = this.radius + this.size * 1.5;
    for (const [k, t] of this.tiles) {
      if (Math.hypot(t.cx - x, t.cz - z) > maxD) {
        this._dispose(t);
        this.tiles.delete(k);
      }
    }
    this.far.update(x, z);
  }

  // Synchronously load everything around a point (start, teleport, export).
  ensure(x, z, radius = this.radius) {
    for (const w of this._wanted(x, z, radius)) {
      if (!this.tiles.has(this._key(w.i, w.j))) this._build(w.i, w.j);
    }
    this.far.update(x, z);
  }

  _build(i, j) {
    const S = this.size, N = this.segs, sp = S / N;
    const x0 = i * S, z0 = j * S, cx = x0 + S / 2, cz = z0 + S / 2;
    const f = this.field;
    const W = N + 3; // with a one-vertex border for normals
    const hs = new Float32Array(W * W);
    const ds = new Float32Array(W * W);
    const info = {};
    for (let b = 0; b < W; b++) {
      for (let a = 0; a < W; a++) {
        const x = x0 + (a - 1) * sp, z = z0 + (b - 1) * sp;
        hs[b * W + a] = f.height(x, z, info);
        ds[b * W + a] = info.d;
      }
    }
    const V = (N + 1) * (N + 1);
    const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2);
    let v = 0;
    for (let b = 0; b <= N; b++) {
      for (let a = 0; a <= N; a++) {
        const gi = (b + 1) * W + (a + 1);
        const x = x0 + a * sp, z = z0 + b * sp, h = hs[gi];
        pos[v * 3] = x - cx;
        pos[v * 3 + 1] = h;
        pos[v * 3 + 2] = z - cz;
        let nx = hs[gi - 1] - hs[gi + 1], ny = 2 * sp, nz = hs[gi - W] - hs[gi + W];
        const l = Math.hypot(nx, ny, nz);
        nx /= l; ny /= l; nz /= l;
        nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
        terrainColor(f, x, z, h, ny, ds[gi], tmpC);
        tmpC.toArray(col, v * 3);
        uv[v * 2] = x / 14;
        uv[v * 2 + 1] = z / 14;
        v++;
      }
    }
    const idx = new Uint16Array(N * N * 6);
    let o = 0;
    for (let b = 0; b < N; b++) {
      for (let a = 0; a < N; a++) {
        const p = b * (N + 1) + a;
        idx[o++] = p; idx[o++] = p + N + 1; idx[o++] = p + 1;
        idx[o++] = p + 1; idx[o++] = p + N + 1; idx[o++] = p + N + 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = this.shadows;
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    group.add(mesh);
    this._trees(group, i, j, x0, z0, cx, cz);
    this.group.add(group);
    this.tiles.set(this._key(i, j), { group, cx, cz });
  }

  _trees(group, i, j, x0, z0, cx, cz) {
    if (this.treeDensity <= 0) return;
    const f = this.field;
    const rnd = mulberry32((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995);
    const cand = Math.round(110 * this.treeDensity);
    const con = [], leaf = [];
    const info = {};
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < cand; k++) {
      const x = x0 + rnd() * this.size, z = z0 + rnd() * this.size;
      const forest = f.noise.fbm(x / 650, z / 650, 2);
      if (forest < -0.15 && rnd() > 0.08) continue;
      if (forest < 0.1 && rnd() > 0.45) continue;
      const h = f.height(x, z, info);
      if (info.d < ROAD_HALF + 5.5) continue;
      if (h > f.treeLine + (rnd() - 0.5) * 120) continue;
      const sc = 0.75 + rnd() * 0.75;
      q.setFromAxisAngle(up, rnd() * Math.PI * 2);
      s.set(sc, sc * (0.85 + rnd() * 0.35), sc);
      p.set(x - cx, h - 0.2, z - cz);
      m.compose(p, q, s);
      const coniferP = h > 1200 ? 0.9 : h > 700 ? 0.55 : 0.3;
      (rnd() < coniferP ? con : leaf).push(m.clone());
    }
    for (const [list, geo] of [[con, this.treeGeo.conifer], [leaf, this.treeGeo.leafy]]) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(geo, this.treeMat, list.length);
      list.forEach((mm, n) => im.setMatrixAt(n, mm));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
  }

  _dispose(t) {
    this.group.remove(t.group);
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh) o.geometry.dispose();
    });
  }

  get loadedCount() {
    return this.tiles.size;
  }

  dispose() {
    for (const t of this.tiles.values()) this._dispose(t);
    this.tiles.clear();
    this.scene.remove(this.group);
    this.far.dispose();
    this.material.dispose();
    this.treeMat.dispose();
    this.detail.dispose();
    this.treeGeo.conifer.dispose();
    this.treeGeo.leafy.dispose();
  }
}

// Coarse horizon terrain (mountains in the distance), hidden where the
// detailed tiles are.
class FarTerrain {
  constructor(scene, field, detail, nearRadius) {
    this.scene = scene;
    this.field = field;
    this.extent = 22000;
    this.res = 110;
    this.center = null;
    this.uniforms = { uCenter: { value: new THREE.Vector2() }, uRadius: { value: nearRadius - 230 } };
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, map: detail });
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uCenter = this.uniforms.uCenter;
      sh.uniforms.uRadius = this.uniforms.uRadius;
      sh.vertexShader = 'varying vec2 vWorldXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform vec2 uCenter;\nuniform float uRadius;\nvarying vec2 vWorldXZ;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n if (length(vWorldXZ - uCenter) < uRadius) discard;');
    };
    this.mesh = null;
  }

  update(x, z) {
    this.uniforms.uCenter.value.set(x, z);
    if (this.center && Math.hypot(this.center[0] - x, this.center[1] - z) < 2500) return;
    const step = 1000;
    const cx = Math.round(x / step) * step, cz = Math.round(z / step) * step;
    this.center = [cx, cz];
    const N = this.res, E = this.extent, sp = E / N;
    const V = (N + 1) * (N + 1);
    const pos = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2);
    const hs = new Float32Array(V);
    for (let b = 0, v = 0; b <= N; b++) {
      for (let a = 0; a <= N; a++, v++) {
        const wx = cx - E / 2 + a * sp, wz = cz - E / 2 + b * sp;
        hs[v] = this.field.height(wx, wz, null, true) - 6;
        pos[v * 3] = wx - cx;
        pos[v * 3 + 1] = hs[v];
        pos[v * 3 + 2] = wz - cz;
        uv[v * 2] = wx / 14;
        uv[v * 2 + 1] = wz / 14;
      }
    }
    for (let b = 0, v = 0; b <= N; b++) {
      for (let a = 0; a <= N; a++, v++) {
        const hl = hs[b * (N + 1) + Math.max(0, a - 1)], hr = hs[b * (N + 1) + Math.min(N, a + 1)];
        const hu = hs[Math.max(0, b - 1) * (N + 1) + a], hd = hs[Math.min(N, b + 1) * (N + 1) + a];
        const nx = hl - hr, ny = 4 * sp, nz = hu - hd;
        const ny1 = ny / Math.hypot(nx, ny, nz);
        terrainColor(this.field, cx - E / 2 + a * sp, cz - E / 2 + b * sp, hs[v], ny1, 1e4, tmpC);
        tmpC.toArray(col, v * 3);
      }
    }
    const idx = new Uint32Array(N * N * 6);
    let o = 0;
    for (let b = 0; b < N; b++) {
      for (let a = 0; a < N; a++) {
        const p = b * (N + 1) + a;
        idx[o++] = p; idx[o++] = p + N + 1; idx[o++] = p + 1;
        idx[o++] = p + 1; idx[o++] = p + N + 1; idx[o++] = p + N + 2;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
    } else {
      this.mesh = new THREE.Mesh(g, this.material);
      this.scene.add(this.mesh);
    }
    this.mesh.position.set(cx, 0, cz);
  }

  dispose() {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.material.dispose();
  }
}
