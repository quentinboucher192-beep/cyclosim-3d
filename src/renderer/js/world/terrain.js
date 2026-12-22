// Terrain generated around the route: a height field that follows the road
// exactly near the asphalt and blends into procedural hills and mountains,
// streamed as tiles around the rider, plus a coarse far-away horizon mesh.
import * as THREE from 'three';
import { Noise2D, mulberry32, smoothstep } from './noise.js';
import { forestScore } from './geodata.js';
import { makeBuildingMaterials, disposeBuildingMaterials, buildTileBuildings } from './buildings.js';
import { withCloudShadow, withWind } from './weather.js';
import { makeGrass, disposeGrass, buildTileGrass } from './grass.js';

export const ROAD_HALF = 3.2; // half width of the asphalt (m)

// ------------------------------------------------------------------ field ---
export class TerrainField {
  constructor(route, seed = 1234, geo = null) {
    this.route = route;
    // real relief / imagery downloaded for this route (null: procedural)
    this.geo = geo && geo.hasDem ? geo : null;
    this.hasImagery = !!(this.geo && this.geo.hasImg);
    this._rgb = [0, 0, 0];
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
    // with the real relief: gap between the road (GPX) and the relief, so the
    // hillsides next to the road follow it
    const osum = this.geo ? new Float32Array(N) : null;
    const dist = new Float32Array(N).fill(1e9);
    const step = Math.max(1, Math.round(cs / 3 / r.ds));
    for (let i = 0; i < r.n; i += step) {
      let offs = 0;
      if (osum) {
        const g = this.geo.elevation(r.x[i], r.z[i]);
        offs = g == null || Number.isNaN(g) ? 0 : r.y[i] - g;
      }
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
          if (osum) osum[c] += w * offs;
          const dm = Math.sqrt(d2) * cs;
          if (dm < dist[c]) dist[c] = dm;
        }
      }
    }
    // base elevation: known cells, then flood-fill outwards, then blur
    const base = new Float32Array(N);
    const off = osum ? new Float32Array(N) : null;
    const def = new Uint8Array(N);
    const queue = new Int32Array(N);
    let qh = 0, qt = 0;
    for (let c = 0; c < N; c++) {
      if (wsum[c] > 0.05) {
        base[c] = sum[c] / wsum[c];
        if (off) off[c] = osum[c] / wsum[c];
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
          if (off) off[b] = off[c];
          queue[qt++] = b;
        }
      }
    }
    const tmp = new Float32Array(N);
    for (const arr of off ? [base, off] : [base]) {
      for (let pass = 0; pass < 5; pass++) {
        for (let z = 0; z < nz; z++) {
          for (let x = 0; x < nx; x++) {
            const c = z * nx + x;
            tmp[c] = (arr[x > 0 ? c - 1 : c] + 2 * arr[c] + arr[x < nx - 1 ? c + 1 : c]) / 4;
          }
        }
        for (let z = 0; z < nz; z++) {
          for (let x = 0; x < nx; x++) {
            const c = z * nx + x;
            arr[c] = (tmp[z > 0 ? c - nx : c] + 2 * tmp[c] + tmp[z < nz - 1 ? c + nx : c]) / 4;
          }
        }
      }
    }
    this.off = off;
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
    const g = this.geo ? this.geo.elevation(x, z) : null;
    if (g != null && !Number.isNaN(g)) {
      // real relief, shifted near the road where the GPX altitude differs,
      // with a little roughness the 10–30 m grid does not have
      let h = g + this._bilinear(this.off, x, z) * (1 - smoothstep(250, 1500, dc));
      // (none under the rivers and lakes: they lie flat)
      h += n.fbm(x / 70, z / 70, 3) * 1.4 * smoothstep(10, 120, d) * (1 - this.geo.waterAt(x, z));
      if (road) {
        const ry = road.y - 0.3;
        h = ry + (h - ry) * smoothstep(ROAD_HALF + 0.9, ROAD_HALF + 26, road.d);
      }
      if (info) info.d = d;
      return h;
    }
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

// satellite colour -> linear vertex colour, brightened to make up for the
// detail texture and the view from above
const SAT_GAIN = 1.55;
function terrainColor(field, x, z, h, ny, d, out) {
  const n = field.noise;
  if (field.hasImagery && field.geo.color(x, z, field._rgb)) {
    const c = field._rgb;
    out.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
    // a touch more saturation, slight variation for texture
    const l = (out.r + out.g + out.b) / 3;
    const v = 0.94 + n.noise(x / 40, z / 40) * 0.08;
    out.setRGB((l + (out.r - l) * 1.18) * SAT_GAIN * v, (l + (out.g - l) * 1.18) * SAT_GAIN * v, (l + (out.b - l) * 1.18) * SAT_GAIN * v);
    if (d < ROAD_HALF + 3) out.lerp(C_VERGE, smoothstep(ROAD_HALF + 3, ROAD_HALF + 0.8, d) * 0.7);
    return out;
  }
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
// Painted trees (billboards: two crossed quads): two spruces and two
// broadleaves in one atlas. TREE_REF: their mean colour (sRGB), to tint the
// trees with the colour of the forest in the photo.
const TREE_REF = [[40, 60, 40], [40, 60, 40], [60, 90, 45], [60, 90, 45]];
// size of each tree (metres): spruces 21–23 m and narrow, broadleaves 16–17 m
const TREE_W = [10, 9.5, 14, 13];
const TREE_H = [23, 21, 16, 17];
export function paintTreeAtlas() {
  const W = 256, H = 512, c = document.createElement('canvas');
  c.width = W * 4;
  c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(4242);
  const col = (base, light, t, a = 1) => `rgba(${base.map((v, i) => Math.round(v + (light[i] - v) * Math.max(0, Math.min(1, t)))).join(',')},${a})`;
  const blob = (x, y, r, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.6 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  };
  const trunk = (ox, top, w, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(ox + W / 2 - w, H);
    g.lineTo(ox + W / 2 + w, H);
    g.lineTo(ox + W / 2 + w * 0.3, top);
    g.lineTo(ox + W / 2 - w * 0.3, top);
    g.fill();
  };
  // spruces: tiers of drooping branches. Each branch is a dark mass of
  // foliage (it keeps the outline solid once mipmapped far away) combed with
  // needles: short ones on top, longer ones hanging under the branch like a
  // curtain, the fresh tips lighter; the side away from the sun and the
  // branches behind the trunk in shade.
  const needle = (x, y, ang, len, fill) => {
    g.strokeStyle = fill;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    g.stroke();
  };
  g.lineCap = 'round';
  for (let v = 0; v < 2; v++) {
    const ox = v * W, cx = ox + W / 2;
    const dark = v ? [10, 27, 22] : [14, 31, 20], light = v ? [86, 118, 78] : [98, 126, 62];
    trunk(ox, 40, 9, '#3b2c22');
    const tiers = 34;
    // one branch: out from x0 on `side`, drooping, shaded by `base`
    const spray = (x0, yb, side, len, droop, base) => {
      const P = (u) => [x0 + side * u * len, yb + droop * u * u * (1.15 - 0.35 * u)];
      // the mass: thin at the tip, hanging deeper near the trunk
      g.fillStyle = col(dark, light, base - 0.08);
      g.beginPath();
      for (let i = 0; i <= 12; i++) {
        const [x, y] = P(i / 12);
        g.lineTo(x, y - 1.5 - 2.5 * (1 - i / 12));
      }
      for (let i = 12; i >= 0; i--) {
        const [x, y] = P(i / 12);
        g.lineTo(x, y + 4 + 9 * (1 - i / 12));
      }
      g.fill();
      // the needles
      const n = Math.max(6, Math.round(len / 1.5));
      const out = side < 0 ? Math.PI : 0;
      for (let i = 1; i <= n; i++) {
        const u = i / n;
        const [x, y] = P(u);
        const tip = u * 0.34; // the outer growth is fresh and light
        g.lineWidth = 1.1 + (1 - u) * 0.5;
        // hanging needles, longer near the trunk
        for (let j = 0; j < 2; j++) {
          needle(x, y, out + side * (0.7 + rnd() * 0.75), (4 + rnd() * 7) * (1 - u * 0.45), col(dark, light, base + tip - 0.04 + (rnd() - 0.5) * 0.3));
        }
        // needles on top, catching the light
        needle(x, y, out - side * (0.25 + rnd() * 0.6), (2.5 + rnd() * 3.5) * (1 - u * 0.3), col(dark, light, base + tip + 0.16 + (rnd() - 0.5) * 0.3));
      }
    };
    for (let k = 0; k < tiers; k++) {
      const t = k / (tiers - 1); // 0 bottom .. 1 top
      const y0 = H - 46 - t * (H - 70) + (rnd() - 0.5) * 6;
      const half = (1 - t) ** 0.9 * (v ? 92 : 104) + 8;
      // branches behind the trunk, then the ones on each side
      for (const back of [1, 0]) {
        for (const side of [-1, 1]) {
          if (!back && rnd() < 0.08) continue; // a missing branch here and there
          const len = half * (0.6 + rnd() * 0.5) * (back ? 0.82 : 1);
          const droop = (12 + rnd() * 16) * (0.4 + 0.6 * (1 - t));
          const sun = (side < 0 ? 0.16 : -0.08) - back * 0.12;
          spray(cx, y0 - back * 6 + (rnd() - 0.5) * 7, side, len, droop, 0.08 + t * 0.16 + sun);
        }
      }
      // branches pointing at the viewer: short, foreshortened sprays over
      // the trunk, lit like the outside of the crown
      const m = 1 + Math.floor(rnd() * 2 + (1 - t) * 1.5);
      for (let j = 0; j < m; j++) {
        const side = rnd() < 0.5 ? -1 : 1;
        const x0 = cx + (rnd() - 0.5) * half * 0.7;
        spray(x0, y0 + 2 + rnd() * 6, side, half * (0.2 + rnd() * 0.25) + 4, 6 + rnd() * 8, 0.14 + t * 0.16 + (side < 0 ? 0.1 : -0.02));
      }
      // shadow cast by the tier on the one under it
      g.fillStyle = 'rgba(6,16,10,0.12)';
      g.beginPath();
      g.ellipse(cx + (rnd() - 0.5) * 10, y0 + 12, half * 0.42, 4, (rnd() - 0.5) * 0.2, 0, Math.PI * 2);
      g.fill();
    }
    // the leader at the tip, needles all round
    g.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) {
      const y = 22 + i * 1.2;
      needle(cx, y, Math.PI / 2 + (rnd() - 0.5) * 2.6, 3 + rnd() * 3 + i * 0.12, col(dark, light, 0.35 + (rnd() - 0.5) * 0.3));
    }
  }
  // broadleaves: a trunk, branches, and a crown of leaf clumps lit from
  // above-left, with gaps where the sky shows through
  for (let v = 0; v < 2; v++) {
    const ox = (2 + v) * W;
    const dark = v ? [26, 46, 18] : [30, 50, 22], light = v ? [140, 160, 76] : [118, 150, 64];
    trunk(ox, 280, 12, '#4a3a2c');
    g.strokeStyle = '#4a3a2c';
    for (let bI = 0; bI < 7; bI++) {
      g.lineWidth = 6 - bI * 0.6;
      g.beginPath();
      g.moveTo(ox + W / 2, 330 - bI * 24);
      g.quadraticCurveTo(ox + W / 2 + (rnd() - 0.5) * 60, 260 - bI * 24, ox + W / 2 + (rnd() - 0.5) * 100, 200 - bI * 18);
      g.stroke();
    }
    const cx = ox + W / 2, cy = v ? 215 : 228, rx = v ? 100 : 114, ry = v ? 182 : 168;
    // the shaded inside of the crown (seen through the gaps between clumps)
    // (small dark leaves, not discs: round blobs showed through the gaps)
    for (let i = 0; i < 2600; i++) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 0.62;
      g.fillStyle = col(dark, light, 0.02 + rnd() * 0.14);
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 1.6 + rnd() * 2.4, 1 + rnd() * 1.2, rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    const clumps = [];
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 0.86;
      clumps.push([cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 15 + rnd() * 20, (rnd() - 0.5) * 0.25]);
    }
    clumps.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
    clumps.reverse(); // back and bottom first, top clumps painted over them
    for (const [x, y, r, hue] of clumps) {
      const lit0 = 0.42 - ((x - cx) / rx) * 0.24 - ((y - cy) / ry) * 0.3;
      const tone = hue > 0 ? [dark, [light[0] + 30 * hue * 4, light[1] + 12 * hue * 4, light[2]]] : [dark, light];
      for (let i = 0; i < 150; i++) {
        const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * r;
        const lx = x + Math.cos(a) * d, ly = y + Math.sin(a) * d * 0.8;
        // inside a clump: lit on top, shaded underneath and inside
        const lit = lit0 + (-(ly - y) / r) * 0.38 + (d / r) * 0.12 - 0.06 + (rnd() - 0.5) * 0.34;
        // a leaf: small, pointed, at any angle
        g.fillStyle = col(tone[0], tone[1], lit);
        g.beginPath();
        g.ellipse(lx, ly, 1.6 + rnd() * 2.6, 1 + rnd() * 1.3, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
    // gaps in the crown, more toward its edge (a ragged outline)
    g.globalCompositeOperation = 'destination-out';
    // ragged holes: clusters of tiny bites, not round punches
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2, rr = 0.62 + rnd() * 0.4;
      const hx = cx + Math.cos(a) * rx * rr, hy = cy + Math.sin(a) * ry * rr;
      for (let k = 0; k < 7; k++) blob(hx + (rnd() - 0.5) * 12, hy + (rnd() - 0.5) * 12, 1.2 + rnd() * 2.4, 'rgba(0,0,0,1)');
    }
    for (let i = 0; i < 8; i++) {
      const hx = cx + (rnd() - 0.5) * rx, hy = cy + (rnd() - 0.5) * ry;
      for (let k = 0; k < 5; k++) blob(hx + (rnd() - 0.5) * 8, hy + (rnd() - 0.5) * 8, 1 + rnd() * 2, 'rgba(0,0,0,1)');
    }
    g.globalCompositeOperation = 'source-over';
  }
  // mean colour of each tree, for the tint
  const data = g.getImageData(0, 0, W * 4, H).data;
  for (let cell = 0; cell < 4; cell++) {
    let r = 0, gg = 0, b = 0, n = 0;
    for (let y = 0; y < H; y += 3) {
      for (let x = cell * W; x < (cell + 1) * W; x += 3) {
        const o = (y * W * 4 + x) * 4;
        if (data[o + 3] < 200) continue;
        r += data[o];
        gg += data[o + 1];
        b += data[o + 2];
        n++;
      }
    }
    if (n) TREE_REF[cell] = [r / n, gg / n, b / n];
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Two crossed quads per tree, uv into the atlas cell `cell` (0–3).
function treeBillboard(cell, width, height) {
  const pos = [], uv = [], nor = [], idx = [];
  const u0 = cell / 4, u1 = (cell + 1) / 4;
  for (let q = 0; q < 2; q++) {
    const a = q * (Math.PI / 2) + Math.PI / 4;
    const dx = (Math.cos(a) * width) / 2, dz = (Math.sin(a) * width) / 2;
    const b = pos.length / 3;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, height, dz, -dx, height, -dz);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    // normals mostly up: even lighting on both faces, like a real crown
    for (let k = 0; k < 4; k++) nor.push(-Math.sin(a) * 0.3, 0.95, Math.cos(a) * 0.3);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function makeTrees(antialias) {
  const atlas = paintTreeAtlas();
  // the atlas is painted with flipY: row 0 (top of the tree) at v = 1
  const material = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: 0.45, side: THREE.DoubleSide, alphaToCoverage: !!antialias });
  // both faces keep the upward normal (no black back faces)
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      // volume: the lower and inner branches are in the shade of the crown
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= mix(0.6, 1.08, smoothstep(0.02, 0.8, vMapUv.y));');
  };
  material.customProgramCacheKey = () => 'tree-up3';
  // the trees move in the wind (and so do their shadows)
  withCloudShadow(withWind(material, 20, 0.55, 1.0));
  const depth = withWind(new THREE.MeshDepthMaterial({ map: atlas, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), 20, 0.55, 1.0, 'd');
  const geos = TREE_W.map((w, i) => treeBillboard(i, w, TREE_H[i]));
  return { atlas, material, depth, geos };
}

// ------------------------------------------------------------- shaders ---
// Photo draped on the terrain (uv1), with a fine grain near the camera so
// the ground stays sharp from the saddle.
function photoMaterial(texture, detail, extra = null) {
  const m = new THREE.MeshLambertMaterial({ map: texture });
  m.userData.photo = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDetail = { value: detail };
    sh.vertexShader = 'varying vec2 vWorldXZ;\nvarying float vViewDist;\nvarying float vWorldY;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec4 wp = modelMatrix * vec4(transformed, 1.0); vWorldXZ = wp.xz; vWorldY = wp.y; vViewDist = length((viewMatrix * wp).xyz); }');
    let fs = 'uniform sampler2D uDetail;\nvarying vec2 vWorldXZ;\nvarying float vViewDist;\nvarying float vWorldY;\n' + (extra ? extra.fragHead : '') + sh.fragmentShader;
    fs = fs.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        vec3 dW = texture2D(uDetail, vWorldXZ / 3.2).rgb * texture2D(uDetail, vWorldXZ / 23.0).rgb;
        float fd = 1.0 - smoothstep(20.0, 260.0, vViewDist);
        diffuseColor.rgb *= mix(vec3(1.0), dW / 0.34, fd * 0.8);
        // grass close to the road: a finer, stronger grain where the photo is green
        float grass = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 12.0, 0.0, 1.0);
        float fn = 1.0 - smoothstep(8.0, 90.0, vViewDist);
        vec3 d3 = texture2D(uDetail, vWorldXZ / 9.0 + 0.37).rgb / 0.58;
        diffuseColor.rgb *= mix(vec3(1.0), d3, fn * (0.42 + 0.43 * grass));
        // aerial photos carry a blue haze: warm them up, more in the shadows
        // (a forest floor is brown-green, not blue)
        float l0 = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float sh = 1.0 - smoothstep(0.02, 0.09, l0);
        diffuseColor.rgb *= mix(vec3(1.03, 1.04, 0.88), vec3(1.12, 1.08, 0.66), sh);
        // seen from the road, the floor of a forest is brown needles and moss,
        // not the black shade of the canopy the photo was taken above
        float nearF = 1.0 - smoothstep(70.0, 220.0, vViewDist);
        diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb, vec3(0.064, 0.047, 0.025)), sh * nearF);
        float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        // livelier mid-tones, but light gravel and roofs must not turn to snow
        diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 1.12 + 0.2 * grass) * mix(1.12, 0.9, smoothstep(0.18, 0.5, l));
        // pale grey ground (gravel, dry soil, courtyards) reads as snow once
        // lit: bring it to a warm, slightly darker earth tone
        // the cars parked in the photo: bright red or blue blobs that no
        // ground has (soil, roofs and water stay below these ratios)
        float carR = smoothstep(4.5, 8.0, diffuseColor.r / max(diffuseColor.g, 1e-3));
        float carB = smoothstep(1.7, 3.0, diffuseColor.b / max(max(diffuseColor.r, diffuseColor.g), 1e-3));
        // (blurred by a coarser photo they turn pink or purple: green is then
        // the weakest channel, which no soil, grass or rock shows)
        float mx0 = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float carM = smoothstep(0.02, 0.12, (min(diffuseColor.r, diffuseColor.b) - diffuseColor.g) / max(mx0, 1e-3));
        float carU = smoothstep(1.15, 1.6, diffuseColor.b / max(max(diffuseColor.r, diffuseColor.g), 1e-3));
        // (pink: red well above green while blue stays close to green; soil
        // and red roofs have far less blue than green)
        carM = max(carM, smoothstep(1.6, 2.4, diffuseColor.r / max(diffuseColor.g, 1e-3)) * smoothstep(0.68, 0.88, diffuseColor.b / max(diffuseColor.g, 1e-3)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(l) * vec3(1.02, 1.0, 0.92), max(max(carR, carB), max(carM, carU * 0.8)) * (1.0 - smoothstep(1900.0, 2300.0, vWorldY)));
        // no purple ground: lift green where red and blue both exceed it
        diffuseColor.g += max(min(diffuseColor.r, diffuseColor.b) - diffuseColor.g, 0.0) * 0.85;
        float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float sat = (mx - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))) / max(mx, 1e-3);
        // (car parks, courtyards and gravel are mid-grey in reality; only the
        // glaciers and snow up high stay white)
        float pale = smoothstep(0.1, 0.26, l) * (1.0 - smoothstep(0.18, 0.4, sat)) * (1.0 - smoothstep(1900.0, 2300.0, vWorldY));
        float tgt = clamp(0.1 / max(l, 1e-3), 0.2, 1.0);
        // keep their hue (a mown hay field stays straw-coloured), half of
        // their saturation and a warm earth tint
        vec3 pc = mix(vec3(l), diffuseColor.rgb, 0.5) * vec3(1.05, 1.0, 0.84);
        diffuseColor.rgb = mix(diffuseColor.rgb, pc * tgt, pale);
        // near the road that smooth grey must read as gravel or worn
        // asphalt, not a blurred photo: a coarse speckle on it
        vec3 d4 = texture2D(uDetail, vWorldXZ / 1.7 + 0.71).rgb / 0.58;
        diffuseColor.rgb *= mix(vec3(1.0), d4, fn * pale * 0.55);
      }`,
    );
    if (extra) fs = fs.replace('void main() {', 'void main() {\n' + extra.fragMain);
    sh.fragmentShader = fs;
    if (extra && extra.uniforms) Object.assign(sh.uniforms, extra.uniforms);
  };
  m.customProgramCacheKey = () => 'photo' + (extra ? extra.key : '');
  return withCloudShadow(m);
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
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
    this.material = withCloudShadow(new THREE.MeshLambertMaterial({ vertexColors: true, map: this.detail }));
    this.trees = makeTrees(opts.antialias);
    this.grassDensity = opts.grass ?? 0.6;
    this.grass = this.grassDensity > 0 ? makeGrass(opts.antialias) : null;
    // sharp photos at grazing angles: as much anisotropic filtering as the GPU has
    this.anisotropy = opts.anisotropy || 8;
    this.photoRes = opts.photoRes || 1024;
    this.detail.anisotropy = this.anisotropy;
    // photos draped on the terrain (aerial / satellite), when downloaded
    this.photos = field.hasImagery ? field.geo : null;
    this.drapeQueue = [];
    this.draping = 0;
    this._pos = { x: 0, z: 0 };
    this._waiters = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    // with the real relief: a middle ring for the mountains around
    this.mid = field.geo ? new FarTerrain(scene, field, this.detail, this.radius - 230, this.anisotropy, { extent: 15000, res: 250, drop: 3, photoZ: field.geo.midZ, recenter: 1500 }) : null;
    this.far = new FarTerrain(scene, field, this.detail, this.mid ? 5600 : this.radius - 230, this.anisotropy, { drop: this.mid ? 12 : 6 });
    // real buildings (IGN BD TOPO), when downloaded
    this.bmats = field.geo && field.geo.nBuildings ? makeBuildingMaterials() : null;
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
    this._pos.x = x;
    this._pos.z = z;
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
      const d = Math.hypot(t.cx - x, t.cz - z);
      if (d > maxD) {
        this._dispose(t);
        this.tiles.delete(k);
      } else if (t.grass) {
        // grass is only worth drawing near the rider
        const vis = d < 420;
        if (t.grass[0].visible !== vis) for (const im of t.grass) im.visible = vis;
      }
    }
    this.far.update(x, z);
    if (this.mid) this.mid.update(x, z);
    this._pump();
  }

  // Synchronously load everything around a point (start, teleport, export).
  ensure(x, z, radius = this.radius) {
    this._pos.x = x;
    this._pos.z = z;
    for (const w of this._wanted(x, z, radius)) {
      if (!this.tiles.has(this._key(w.i, w.j))) this._build(w.i, w.j);
    }
    this.far.update(x, z);
    if (this.mid) this.mid.update(x, z);
    this._pump();
  }

  // Resolves once the photos of the loaded tiles are draped (video export).
  whenDraped(timeoutMs = 20000) {
    if (!this.photos || (!this.drapeQueue.length && !this.draping && this.far.ready && (!this.mid || this.mid.ready))) return Promise.resolve();
    return new Promise((res) => {
      const t = setTimeout(res, timeoutMs);
      this._waiters.push(() => {
        clearTimeout(t);
        res();
      });
    });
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
    const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2), uv1 = new Float32Array(V * 2);
    let v = 0, dMin = Infinity;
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
        uv1[v * 2] = a / N;
        uv1[v * 2 + 1] = b / N;
        if (ds[gi] < dMin) dMin = ds[gi];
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
    g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = this.shadows;
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    group.add(mesh);
    const tile = { i, j, x0, z0, cx, cz, group, mesh, dRoad: dMin, draped: false, disposed: false, ctl: null, photo: null };
    if (this.photos) this.drapeQueue.push(tile);
    else {
      this._buildings(tile, null, 0);
      this._water(tile);
      this._trees(tile, null, 0);
      this._grass(tile, null, 0);
    }
    this.group.add(group);
    this.tiles.set(this._key(i, j), tile);
  }

  // Drapes the photos on the nearest waiting tiles, a few at a time.
  _pump() {
    if (!this.photos) return;
    while (this.draping < 3 && this.drapeQueue.length) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < this.drapeQueue.length; k++) {
        const t = this.drapeQueue[k];
        const d = Math.hypot(t.cx - this._pos.x, t.cz - this._pos.z);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      const t = this.drapeQueue.splice(best, 1)[0];
      if (t.disposed) continue;
      this.draping++;
      this._drape(t)
        .catch((e) => console.warn('drape', e))
        .finally(() => {
          this.draping--;
          this._pump();
          if (!this.draping && !this.drapeQueue.length && this.far.ready && (!this.mid || this.mid.ready)) this._waiters.splice(0).forEach((f) => f());
        });
    }
  }

  async _drape(t) {
    const S = this.size;
    const geo = this.photos;
    // 4 px per metre on the road (20 cm photos), 2 px beside it, 1 px further
    const C = t.dRoad < 60 ? this.photoRes : t.dRoad < 400 ? 512 : 256;
    const cv = newCanvas(C, C);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#6f7d52';
    ctx.fillRect(0, 0, C, C);
    t.ctl = new AbortController();
    const ok = await geo.drawPhotos(ctx, C, t.x0, t.z0, S, 99, t.ctl.signal);
    if (t.disposed) return;
    let pixels = null;
    if (ok) {
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.channel = 1;
      tex.flipY = false;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = this.anisotropy;
      t.photo = photoMaterial(tex, this.detail);
      t.mesh.material = t.photo;
      // the forests are read on a 1 m grid (enough, and fast)
      const P = Math.min(C, 256);
      if (P === C) pixels = ctx.getImageData(0, 0, C, C).data;
      else {
        const small = newCanvas(P, P).getContext('2d', { willReadFrequently: true });
        small.drawImage(cv, 0, 0, P, P);
        pixels = small.getImageData(0, 0, P, P).data;
      }
      t.draped = true;
      this._buildings(t, pixels, P);
      this._water(t);
      this._trees(t, pixels, P);
      this._grass(t, pixels, P);
      return;
    }
    t.draped = true;
    this._buildings(t, null, 0);
    this._water(t);
    this._trees(t, null, 0);
    this._grass(t, null, 0);
  }

  // Grass in 3D on the tiles along the road.
  _grass(t, pixels, P) {
    if (!this.grass || t.dRoad > 30) return;
    const list = buildTileGrass(this.grass, this.field, t, pixels, P, { density: this.grassDensity, roadHalf: ROAD_HALF, shadows: this.shadows });
    if (!list.length) return;
    const vis = Math.hypot(t.cx - this._pos.x, t.cz - this._pos.z) < 420;
    for (const im of list) {
      im.visible = vis;
      t.group.add(im);
    }
    t.grass = list;
  }

  // Real buildings standing on this tile (roof colours from its photo).
  _buildings(t, pixels, P) {
    if (!this.bmats) return;
    const list = this.field.geo.buildingsIn(t.i, t.j);
    if (!list || !list.length) return;
    try {
      const { group, mask } = buildTileBuildings(list, this.field, this.bmats, { cx: t.cx, cz: t.cz, x0: t.x0, z0: t.z0, S: this.size, pixels, P, shadows: this.shadows && t.dRoad < 250 });
      t.group.add(group);
      t.bmask = mask;
    } catch (e) {
      console.warn('buildings', e);
    }
  }

  // No trees nor grass in the rivers and lakes: their outlines (2 m wider)
  // join the buildings in the tile's mask.
  _water(t) {
    const geo = this.field.geo;
    if (!geo || !geo.water || !geo.water.length) return;
    const S = this.size, x0 = t.x0, z0 = t.z0;
    for (const w of geo.water) {
      const p = w.pts, m = p.length / 2;
      if (!w.bb) {
        const bb = [Infinity, Infinity, -Infinity, -Infinity];
        for (let k = 0; k < m; k++) {
          bb[0] = Math.min(bb[0], p[k * 2]);
          bb[1] = Math.min(bb[1], p[k * 2 + 1]);
          bb[2] = Math.max(bb[2], p[k * 2]);
          bb[3] = Math.max(bb[3], p[k * 2 + 1]);
        }
        w.bb = bb;
      }
      if (w.bb[2] < x0 - 2 || w.bb[0] > x0 + S + 2 || w.bb[3] < z0 - 2 || w.bb[1] > z0 + S + 2) continue;
      const mask = t.bmask || (t.bmask = new Uint8Array(S * S));
      const xs = [];
      for (let r = Math.max(0, Math.floor(w.bb[1] - z0) - 2); r < Math.min(S, Math.ceil(w.bb[3] - z0) + 2); r++) {
        xs.length = 0;
        for (const dz of [-1.5, 0.5, 2.5]) {
          const z = z0 + r + dz;
          for (let k = 0; k < m; k++) {
            const k2 = (k + 1) % m;
            const az = p[k * 2 + 1], bz = p[k2 * 2 + 1];
            if (az <= z !== bz <= z) xs.push(p[k * 2] + ((z - az) / (bz - az)) * (p[k2 * 2] - p[k * 2]));
          }
          if (xs.length % 2) xs.pop();
          const part = xs.splice(0).sort((a, b) => a - b);
          for (let q = 0; q + 1 < part.length; q += 2) {
            const c0 = Math.max(0, Math.floor(part[q] - x0 - 2)), c1 = Math.min(S - 1, Math.ceil(part[q + 1] - x0 + 2));
            for (let c = c0; c <= c1; c++) mask[r * S + c] = 1;
          }
        }
      }
    }
  }

  // Trees: where the photo shows forest (crowns and their shadows), as
  // dense as a real forest next to the road; otherwise procedural.
  _trees(t, pixels, C) {
    if (this.treeDensity <= 0) return;
    const f = this.field;
    const { i, j, x0, z0, cx, cz, group } = t;
    const rnd = mulberry32((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995);
    const S = this.size;
    // a real forest has a tree every 5–6 m: full density next to the road,
    // less further away (the photo shows the forest there)
    const base = pixels ? (t.dRoad < 150 ? 2600 : t.dRoad < 500 ? 1100 : 420) : 120;
    const cand = Math.round(base * this.treeDensity);
    const step = pixels ? Math.max(1, Math.round((1.5 * C) / S)) : 0;
    const lists = [[], [], [], []];
    const tints = [[], [], [], []];
    const info = {};
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    for (let k = 0; k < cand; k++) {
      const x = x0 + rnd() * S, z = z0 + rnd() * S;
      const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd(), r7 = rnd();
      let pr = 0, pg = 0, pb = 0;
      if (pixels) {
        const px = Math.min(C - 1, ((x - x0) / S) * C) | 0, py = Math.min(C - 1, ((z - z0) / S) * C) | 0;
        if (r1 > forestScore(pixels, C, px, py, step)) continue;
        const o = (py * C + px) * 4;
        pr = pixels[o];
        pg = pixels[o + 1];
        pb = pixels[o + 2];
      } else {
        const forest = f.noise.fbm(x / 650, z / 650, 2);
        if (forest < -0.15 && r1 > 0.08) continue;
        if (forest < 0.1 && r1 > 0.45) continue;
      }
      if (t.bmask && t.bmask[Math.min(S - 1, (z - z0) | 0) * S + Math.min(S - 1, (x - x0) | 0)]) continue;
      const h = f.height(x, z, info);
      const sc = 0.75 + r3 * 0.55;
      const v = (r6 < (h > 1300 ? 0.92 : h > 800 ? 0.72 : 0.3) ? 0 : 2) + (r7 < 0.5 ? 0 : 1);
      // the crown stays off the road (and out of the camera's way)
      if (info.d < ROAD_HALF + 2.5 + TREE_W[v] * 0.36 * sc) continue;
      if (h > f.treeLine + (r2 - 0.5) * 120) continue;
      q.setFromAxisAngle(up, r4 * Math.PI);
      s.set(sc, sc * (0.85 + r5 * 0.35), sc);
      p.set(x - cx, h - 0.3, z - cz);
      m.compose(p, q, s);
      lists[v].push(m.clone());
      // colour: a little of the photo's own colour, so that the trees blend
      // with the forest seen from afar
      const l = 0.8 + rnd() * 0.3;
      tint.setRGB(l * (0.95 + rnd() * 0.1), l, l * (0.92 + rnd() * 0.1));
      if (pixels) {
        const ref = TREE_REF[v];
        const k2 = (c, r) => Math.max(0.6, Math.min(1.45, Math.pow((c + 6) / (r + 6), 1.6)));
        tint.r *= 0.55 + 0.45 * k2(pr, ref[0]);
        tint.g *= 0.55 + 0.45 * k2(pg, ref[1]);
        tint.b *= 0.55 + 0.45 * k2(pb, ref[2]);
      }
      tints[v].push(tint.clone());
    }
    lists.forEach((list, v) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(this.trees.geos[v], this.trees.material, list.length);
      im.customDepthMaterial = this.trees.depth;
      list.forEach((mm, n) => {
        im.setMatrixAt(n, mm);
        im.setColorAt(n, tints[v][n]);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = this.shadows && t.dRoad < 60;
      group.add(im);
    });
  }

  _dispose(t) {
    t.disposed = true;
    if (t.ctl) t.ctl.abort();
    this.group.remove(t.group);
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh) o.geometry.dispose();
    });
    if (t.photo) {
      t.photo.map && t.photo.map.dispose();
      t.photo.dispose();
    }
  }

  get loadedCount() {
    return this.tiles.size;
  }

  dispose() {
    for (const t of this.tiles.values()) this._dispose(t);
    this.tiles.clear();
    this.drapeQueue.length = 0;
    this.scene.remove(this.group);
    this.far.dispose();
    if (this.mid) this.mid.dispose();
    this.material.dispose();
    this.trees.material.dispose();
    this.trees.depth.dispose();
    if (this.grass) disposeGrass(this.grass);
    this.trees.atlas.dispose();
    this.trees.geos.forEach((g) => g.dispose());
    this.detail.dispose();
    if (this.bmats) disposeBuildingMaterials(this.bmats);
    if (this.photos) this.photos.dispose();
  }
}

// Coarse horizon terrain (mountains in the distance), hidden where the
// detailed tiles are. With photos, the coarse photos are draped on it.
// Terrain beyond the tiles, in one mesh around the rider: a middle ring
// (real relief every 60 m, 7 m photos: the mountains around) and the far
// horizon (up to 22 km away). Each hides itself inside `inner` metres,
// where the finer terrain is, and sits a little lower (`drop`) so the finer
// one always wins where they overlap.
class FarTerrain {
  constructor(scene, field, detail, inner, anisotropy = 8, { extent = null, res = null, drop = 6, photoZ = null, recenter = 2500, tex = 2048 } = {}) {
    this.scene = scene;
    this.anisotropy = anisotropy;
    this.field = field;
    this.detail = detail;
    // with the real relief, the horizon goes further (distant mountains)
    this.extent = extent || (field.geo ? 44000 : 22000);
    this.res = res || (field.geo ? 170 : 110);
    this.drop = drop;
    this.photoZ = photoZ;
    this.recenter = recenter;
    this.texSize = tex;
    this.center = null;
    this.ready = true;
    this.uniforms = { uCenter: { value: new THREE.Vector2() }, uRadius: { value: inner } };
    const discard = {
      fragHead: 'uniform vec2 uCenter;\nuniform float uRadius;\n',
      fragMain: ' if (length(vWorldXZ - uCenter) < uRadius) discard;\n',
      uniforms: this.uniforms,
      key: 'far',
    };
    this.discard = discard;
    this.material = withCloudShadow(new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
    this.material.onBeforeCompile = (sh) => {
      sh.uniforms.uCenter = this.uniforms.uCenter;
      sh.uniforms.uRadius = this.uniforms.uRadius;
      sh.vertexShader = 'varying vec2 vWorldXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'uniform vec2 uCenter;\nuniform float uRadius;\nvarying vec2 vWorldXZ;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n if (length(vWorldXZ - uCenter) < uRadius) discard;');
    };
    this.photoMat = null;
    this._gen = 0;
    this.mesh = null;
  }

  update(x, z) {
    this.uniforms.uCenter.value.set(x, z);
    if (this.center && Math.hypot(this.center[0] - x, this.center[1] - z) < this.recenter) return;
    const step = Math.min(1000, this.recenter / 2);
    const cx = Math.round(x / step) * step, cz = Math.round(z / step) * step;
    this.center = [cx, cz];
    const N = this.res, E = this.extent, sp = E / N;
    const V = (N + 1) * (N + 1);
    const pos = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2), uv1 = new Float32Array(V * 2);
    const hs = new Float32Array(V);
    for (let b = 0, v = 0; b <= N; b++) {
      for (let a = 0; a <= N; a++, v++) {
        const wx = cx - E / 2 + a * sp, wz = cz - E / 2 + b * sp;
        hs[v] = this.field.height(wx, wz, null, true) - this.drop;
        pos[v * 3] = wx - cx;
        pos[v * 3 + 1] = hs[v];
        pos[v * 3 + 2] = wz - cz;
        uv[v * 2] = wx / 14;
        uv[v * 2 + 1] = wz / 14;
        uv1[v * 2] = a / N;
        uv1[v * 2 + 1] = b / N;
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
    g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
      this.mesh.material = this.material;
    } else {
      this.mesh = new THREE.Mesh(g, this.material);
      this.scene.add(this.mesh);
    }
    this.mesh.position.set(cx, 0, cz);
    if (this.field.hasImagery) this._drape(cx, cz);
  }

  // coarse photos over the whole horizon (one texture)
  async _drape(cx, cz) {
    const gen = ++this._gen;
    this.ready = false;
    const E = this.extent, C = this.texSize;
    const cv = newCanvas(C, C);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#6f7d52';
    ctx.fillRect(0, 0, C, C);
    const geo = this.field.geo;
    const coarseZ = this.photoZ || (geo.photo.length ? geo.photo[0].z : 0);
    try {
      await geo.drawPhotos(ctx, C, cx - E / 2, cz - E / 2, E, coarseZ);
    } catch (e) {
      console.warn('horizon photos', e);
    }
    if (gen !== this._gen || !this.mesh) return;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.channel = 1;
    tex.flipY = false;
    tex.anisotropy = this.anisotropy;
    const old = this.photoMat;
    this.photoMat = photoMaterial(tex, this.detail, this.discard);
    this.mesh.material = this.photoMat;
    if (old) {
      old.map && old.map.dispose();
      old.dispose();
    }
    this.ready = true;
  }

  dispose() {
    this._gen++;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.material.dispose();
    if (this.photoMat) {
      this.photoMat.map && this.photoMat.map.dispose();
      this.photoMat.dispose();
    }
  }
}
