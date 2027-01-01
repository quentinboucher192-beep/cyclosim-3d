// Terrain generated around the route: a height field that follows the road
// exactly near the asphalt and blends into procedural hills and mountains,
// streamed as tiles around the rider, plus a coarse far-away horizon mesh.
import * as THREE from 'three';
import { DAY } from './day.js';
import { alongRoad } from './rows.js';
import { makeTreeSet, NearTrees, SIDES } from './trees3d.js';
import { dressed, seasoned } from './season.js';
import { Noise2D, TileNoise, mulberry32, smoothstep } from './noise.js';
import { forestScore } from './geodata.js';
import { makeBuildingMaterials, disposeBuildingMaterials, buildTileBuildings } from './buildings.js';
import { withCloudShadow, withWind } from './weather.js';
import { makeGrass, disposeGrass, buildTileGrass } from './grass.js';
import { FarTerrain, landMaterial, eachItsPhoto, farWoods, roundTop } from './farland.js';
import { patch, instance, casting } from './warmup.js';
import { SideRoads, noRoadTexture, sideRoadGLSL, waySample, bankTop } from './sideroads.js';
import { atRing, turnsBack, turningPlace } from './turnback.js';
import { waterBox, crossings, digWater } from './waterways.js';
import { roadsNear, roadGap } from './torrents.js';
import { boulderJob } from './boulders.js';
import { groundHead, groundLite, GROUND_GLSL, GROUND_LARGE, GROUND_OUT, groundUniforms, Cover, CLOSE, layerOf } from './ground.js';
import { Fields, landMap } from './land.js';
import { CROPS } from './crops.js';
import { sortWaters } from './waterways.js';
import { routeSpans, wide } from './bridges.js';
import { parcelMap } from './parcels.js';
import { LAYER_GROUND } from './blades.js';
import { touched } from './groundbands.js';
import { walkLevels, drawnGround } from './pavement.js';
import { Cars, carMaterial, parkCars, carShade } from './cars.js';
import { herdOf } from './animals.js';
import { hummocks } from './hummocks.js';
import { RockCuts, rockSample, rockSight, turned, ASIDE } from './cliffs.js';
import { Hillside } from './hillside.js';
import { paintBanks, isTown, cleanStreets, streetsPhoto } from './groundphoto.js';
import { Slices, atOnce, paint } from './slices.js';
import { onceSent, shapeOnceSent } from './sent.js';
import { pack } from './packed.js';
import { TreePool, poolSample, packTrees, look, kindOf, tintOf, TREE } from './treepool.js';
import { isBuilt, streetPlan, streetBuild, streetMaterial, streetSeen, streetShadow, disposeStreet, paintYards } from './street.js';
import { perf } from '../perf/perf.js';
import { wider } from './lanes.js';
import { firsAt, firstAt, toneAt } from './stands.js';
import { LAND } from './landlight.js';
import { footShade, spotShade } from './contact.js';
import { stonesAlong } from './footing.js';

export const ROAD_HALF = 3.2; // half width of the asphalt (m)
// layers of the scene: what the lakes mirror depends on the quality
export const LAYER_GRASS = 1, LAYER_TALL = 2;

// ------------------------------------------------------------------ field ---
export class TerrainField {
  // (slowly: the grids are left to who asked for it, see `job`)
  constructor(route, seed = 1234, geo = null, slowly = false) {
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
    this.sea = 0; // height of the sea in this world (m), see _buildCoarse
    this.snowLine = 2450;
    this.treeLine = 2050;
    this.job = this._build();
    if (!slowly) atOnce(this.job);
  }

  // (a job, see slices.js)
  *_build() {
    yield* this._buildIndex();
    yield* this._buildCoarse();
    if (!this.geo) yield* (this.hill = new Hillside(this)).build();
  }

  *_buildIndex() {
    const r = this.route;
    const C = (this.cell = 40);
    const idx = (this.idx = new Map());
    this._near = { cx: NaN, cz: NaN, m: 0, list: null, all: new Map() };
    const key = (ix, iz) => (ix + 40000) * 80000 + (iz + 40000);
    this.key = key;
    const put = (k, i) => {
      const a = idx.get(k);
      if (a) a.push(i);
      else idx.set(k, [i]);
    };
    for (let i = 0; i < r.n - 1; i++) {
      if (i % 4096 === 0) yield;
      const a = key(Math.floor(r.x[i] / C), Math.floor(r.z[i] / C)), b = key(Math.floor(r.x[i + 1] / C), Math.floor(r.z[i + 1] / C));
      put(a, i);
      if (b !== a) put(b, i);
    }
  }

  // The pieces of the route in the squares around this one, m on each side, row by
  // row. Kept: the next question comes from the same square, thousands of times.
  around(cx, cz, m) {
    const N = this._near;
    if (cx === N.cx && cz === N.cz && m === N.m) return N.list;
    const k = this.key(cx, cz) * 64 + m;
    let l = N.all.get(k);
    if (!l) {
      l = [];
      for (let b = -m; b <= m; b++) for (let a = -m; a <= m; a++) {
        const some = this.idx.get(this.key(cx + a, cz + b));
        if (some) for (let i = 0; i < some.length; i++) l.push(some[i]);
      }
      l = new Int32Array(l);
      if (N.all.size > 4000) N.all.clear();
      N.all.set(k, l);
    }
    N.cx = cx;
    N.cz = cz;
    N.m = m;
    return (N.list = l);
  }

  // Nearest point of the road centre line within maxR -> {d, y} or null.
  // When another part of the route (e.g. the next hairpin) is also close, the
  // road elevations are blended so the slope between both is smooth.
  // (d: as if the road had its usual width there: see lanes.js)
  roadQuery(x, z, maxR = 150) {
    const r = this.route, C = this.cell;
    const X = r.x, Z = r.z, Y = r.y;
    const cx = Math.floor(x / C), cz = Math.floor(z / C), rr = Math.ceil(maxR / C);
    const max2 = maxR * maxR;
    const cd = this._cd || (this._cd = new Float64Array(4096));
    const ci = this._ci || (this._ci = new Int32Array(4096));
    const cy = this._cy || (this._cy = new Float64Array(4096));
    let nc = 0, best = max2, bk = -1;
    const arr = this.around(cx, cz, rr);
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
    if (bk < 0) return null;
    // closest candidate belonging to another part of the route
    const sep = 50 / r.ds;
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
    // (own: its height there; d2, y2: the other leg)
    let d = Math.sqrt(best), d2 = k2 >= 0 ? Math.sqrt(b2) : maxR;
    if (r.extra) {
      d = Math.max(0, d - r.extra[ci[bk]]);
      if (k2 >= 0) d2 = Math.max(0, d2 - r.extra[ci[k2]]);
    }
    return { d, y, own: cy[bk], i: ci[bk], d2, y2: k2 >= 0 ? cy[k2] : 0 };
  }

  *_buildCoarse() {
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
    // (a track that is too low or too high all along, or has no altitude at all: the
    // whole land moves and keeps its shape; only what is left bends it near the road)
    const gap = (i) => {
      const g = this.geo.elevation(r.x[i], r.z[i]);
      return g == null || Number.isNaN(g) ? null : r.y[i] - g;
    };
    if (osum) {
      const all = Array.from({ length: 400 }, (_, k) => gap(Math.floor((k * r.n) / 400))).filter((v) => v !== null).sort((a, b) => a - b);
      this.sea = all.length ? all[all.length >> 1] : 0;
    }
    // (a bridge stands high above the relief, which has only its river: there the
    // gap goes straight from one bank to the other, or the river would rise with it)
    let flat = null;
    if (osum && this.geo.water) for (const q of yield* routeSpans(r, this.geo.water.filter(wide))) {
      const a = Math.max(0, Math.floor((q.a - 90) / r.ds)), b = Math.min(r.n - 1, Math.ceil((q.b + 90) / r.ds)), ga = gap(a), gb = gap(b);
      if (ga === null || gb === null) continue;
      flat ??= new Map();
      for (let i = a; i <= b; i++) flat.set(i, ga + ((gb - ga) * (i - a)) / Math.max(1, b - a));
    }
    const dist = new Float32Array(N).fill(1e9);
    const step = Math.max(1, Math.round(cs / 3 / r.ds));
    for (let i = 0; i < r.n; i += step) {
      if (i % (512 * step) === 0) yield;
      let offs = 0;
      if (osum) {
        const v = flat && flat.has(i) ? flat.get(i) : gap(i);
        offs = v === null ? 0 : v - this.sea;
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
    yield;
    for (let c = 0; c < N; c++) {
      if (wsum[c] > 0.05) {
        base[c] = sum[c] / wsum[c];
        if (off) off[c] = osum[c] / wsum[c];
        def[c] = 1;
        queue[qt++] = c;
      }
    }
    while (qh < qt) {
      if (qh % 32768 === 0) yield;
      const c = queue[qh++];
      const cx = c % nx, cz = (c / nx) | 0;
      for (let e = 0; e < 4; e++) {
        const b = e === 0 ? (cx > 0 ? c - 1 : -1) : e === 1 ? (cx < nx - 1 ? c + 1 : -1) : e === 2 ? (cz > 0 ? c - nx : -1) : cz < nz - 1 ? c + nx : -1;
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
        yield;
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
    yield;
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
    if (this.geo) yield* sortWaters(this);
    if (this.geo) yield* this.geo.readyWater();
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

  // Shift of the relief at (x, z), where the GPX altitude differs from it.
  shift(x, z) {
    return this.off ? this.sea + this._bilinear(this.off, x, z) * (1 - smoothstep(250, 1500, this._bilinear(this.dist, x, z))) : 0;
  }

  // Roughly how far the route is from (x, z).
  routeDistance(x, z) {
    return this._bilinear(this.dist, x, z);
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
      let h = g + this.shift(x, z);
      // (none under the rivers and lakes: they lie flat)
      h += n.fbm(x / 70, z / 70, 3) * 1.4 * smoothstep(10, 120, d) * (1 - this.geo.waterAt(x, z));
      if (road) {
        const ry = road.y - 0.3 + 0.2 * smoothstep(ROAD_HALF + 0.6, ROAD_HALF + 3.5, road.d), nat = h;
        h = Math.min(bankTop(road), ry + (h - ry) * smoothstep(ROAD_HALF + 0.9, ROAD_HALF + 26, road.d));
        if (this.cuts) h = this.cuts.level(x, z, h, nat, road); // (cut in the rock)
        if (this.roads) h = this.roads.level(x, z, h, road); // (junctions, roundabouts)
      }
      if (info) info.d = d;
      return h;
    }
    const hills = (n.fbm(x / 430, z / 430, 4) * this.hillAmp + n.fbm(x / 1600 + 31.7, z / 1600 - 12.1, 3) * this.hillAmp * 2.4) * smoothstep(10, 150, d);
    const mount = roundTop(this.noise2.ridged(x / 4300, z / 4300, 4) - 0.38, dc) * this.mountAmp * smoothstep(400, 3500, dc);
    let h = base + hills + mount;
    if (this.hill) h += this.hill.at(x, z);
    if (road) {
      const ry = road.y - 0.3 + 0.2 * smoothstep(ROAD_HALF + 0.6, ROAD_HALF + 3.5, road.d), nat = h;
      h = Math.min(bankTop(road), ry + (h - ry) * smoothstep(ROAD_HALF + 0.9, ROAD_HALF + (this.hill ? 13 : 26), road.d));
      if (this.cuts) h = this.cuts.level(x, z, h, nat, road);
    }
    if (info) info.d = d;
    return h;
  }
}

// ------------------------------------------------------------ textures ---
export function detailTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const t = new THREE.CanvasTexture(c);
  t.version = 0; // (sent once it is painted)
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  paint(paintDetail(t, c), 'tuile');
  return t;
}
function* paintDetail(t, c) {
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const rnd = mulberry32(99);
  const nz = new TileNoise(5, 12, 3);
  for (let y = 0; y < 256; y++) {
    if (y % 24 === 0) yield;
    for (let x = 0; x < 256; x++) {
      const v = 200 + nz.fbm(x / 256, y / 256) * 30 + (rnd() - 0.5) * 50;
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  t.needsUpdate = true;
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
const BED_COL = [0.24, 0.23, 0.2]; // stones, before the photo arrives (like the satellite colours, brightened)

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
  const rock = smoothstep(0.7, 0.54, ny + n.noise(x / 23, z / 23) * 0.1); // (grass holds on to 50 degrees, as in ground.js)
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
  withCloudShadow(withWind(material, 20, 0.34, 1.4, '', { flutter: 0.0014, flutterAspect: 2 }));
  const depth = withWind(new THREE.MeshDepthMaterial({ map: atlas, alphaTest: 0.45, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), 20, 0.34, 1.4, 'd');
  const geos = TREE_W.map((w, i) => treeBillboard(i, w, TREE_H[i]));
  const kinds = TREE_W.map((w, i) => ({ group: i < 2 ? 'conifer' : 'broadleaf', width: w, height: TREE_H[i], ref: TREE_REF[i] }));
  return { atlas, material, depth, geos, kinds, dispose: () => [atlas, material, depth, ...geos].forEach((o) => o.dispose()) };
}

// ------------------------------------------------------------- shaders ---
// The ground of a tile: ground.js, told what lies there by the aerial photo
// (without photos: the colours of the vertices), with the other roads on it.
// C (tiles): the photo's texels sit exactly on the tile's edges (its first
// and last texels are those edges), so that two neighbouring tiles meet
// without a seam; likewise the roads' fields (roads.C).
const UNDER = 140; // (m from the road: the shade of the plants on the ground)
// What is sown at (x, z), as it is seen from afar (farland.js): its colour, the
// metres to its border; or null.
export function sownAt(fields) {
  const out = [0, 0, 0, 0];
  return (x, z) => {
    const o = fields.at(x, z);
    if (!o.kind || o.edge < 0.9) return null;
    const { id, color } = CROPS[o.kind - 1], t = o.tone, c = color || (id === 'hay' ? [0.115, 0.138, 0.046] : id === 'sand' ? [0.4, 0.335, 0.235] : [0.135 + 0.035 * t, 0.1 + 0.015 * t, 0.066 + 0.004 * t]), v = 0.88 + 0.24 * t;
    for (let e = 0; e < 3; e++) out[e] = c[e] * v;
    out[3] = o.edge;
    return out;
  };
}
// beyond DETAIL_END, a tile is made of what lies beyond the tiles (farland.js)
const DETAIL_END = 260;
const GROUND_VARS = 'varying vec2 vWorldXZ;\nvarying vec2 vTileXZ;\nvarying float vViewDist;\nvarying float vWorldY;\nvarying vec3 vNat;\n';
// The depth of the ground alone, before all the rest: the trees and the grass
// behind a hill are not shaded, nor the ground behind itself. (Of the tiles near
// the eye: those beyond hide next to nothing. A hair further
// than the ground, whose own program may round otherwise.)
const depthFirst = () => {
  const m = new THREE.ShaderMaterial({
    vertexShader: 'void main() {\n  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);\n  gl_Position = projectionMatrix * mvPosition;\n}',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 0.1,
    polygonOffsetUnits: 512, // (0.6 mm at 10 m. Direct3D needs none; for a card that would round the two otherwise)
  });
  m.name = 'depth first';
  return m;
};
function groundMaterial({ map = null, C = 0, roads = null, cover = null, land = null, far = false, woods = null, key = '' } = {}) {
  const m = new THREE.MeshLambertMaterial(map ? { map } : { vertexColors: true });
  const lite = groundLite(); // (few readings: for a modest graphics card)
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundUniforms(cover, land));
    if (C) sh.uniforms.uPhotoC = { value: C };
    if (roads) {
      Object.assign(sh.uniforms, { uRoads: { value: roads.tex }, uRoadsC: { value: roads.C || 1 }, uTownRoads: { value: roads.town ? 1 : 0 } });
    }
    sh.vertexShader =
      'attribute vec2 aBed;\nvarying vec2 vBed;\n' + (lite ? 'uniform sampler2D uNz;\nvarying vec3 vLarge;\n' : '') + GROUND_VARS +
      sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec4 wp = modelMatrix * vec4(transformed, 1.0); vWorldXZ = wp.xz; vTileXZ = transformed.xz; vWorldY = wp.y; vViewDist = length((viewMatrix * wp).xyz); vNat = normal; vBed = aBed;${lite ? ' ' + GROUND_LARGE : ''} }`);
    let fs = sh.fragmentShader;
    if (C) {
      // (near the rider the photo only gives the large variations: what it
      // shows below a metre is a blur)
      fs = fs.replace('#include <map_fragment>', far ? 'diffuseColor *= texture2D(map, (vMapUv * (uPhotoC - 1.0) + 0.5) / uPhotoC);' : `{
        vec2 pu = (vMapUv * (uPhotoC - 1.0) + 0.5) / uPhotoC, px = dFdx(pu), py = dFdy(pu);
        px *= max(1.0, 0.0045 / max(length(px), 1e-9));
        py *= max(1.0, 0.0045 / max(length(py), 1e-9));
        // (no border drawn with a ruler: they wander by a metre)
        n0 = texture2D(uNz, vTileXZ / 6.25);
        n1 = texture2D(uNz, vWorldXZ / 50.0);
        pu += ((n0.rg - 0.5) * 3.4 + (n1.br - 0.5) * 3.0) * clamp((124.5 - max(abs(vTileXZ.x), abs(vTileXZ.y))) * 0.3, 0.0, 1.0) / 250.0;
        diffuseColor *= textureGrad(map, pu, px, py);
      }`);
    }
    fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
      // (between the houses of a town: see cleanStreets)
      float paved = ${map ? 'clamp(2.0 - 2.0 * diffuseColor.a, 0.0, 1.0)' : '0.0'};
      diffuseColor.a = 1.0;
      vec3 raw = diffuseColor.rgb;
      ${roads ? roads.glsl.pre : ''}
      ${GROUND_GLSL}
      ${roads ? roads.glsl.draw : ''}
      ${GROUND_OUT}`);
    fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + (viewMatrix * vec4(reliefN, 0.0)).xyz);`);
    if (!far || lite) fs = fs.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directDiffuse *= gdSun * (1.0 - 0.12 * gdShade);
reflectedLight.indirectDiffuse *= gdSky * (1.0 - 0.38 * gdShade);${lite ? `
#if NUM_DIR_LIGHTS > 0
// (plants let the light through: the far side of a hummock is not black)
reflectedLight.indirectDiffuse *= 1.0 + 0.9 * (1.0 - gdShade) * (1.0 - smoothstep(0.0, 0.5, dot(normal, directionalLights[0].direction)));
#endif` : ''}`);
    sh.fragmentShader =
      GROUND_VARS + '#define BED\nvarying vec2 vBed;\n' + (cover ? '#define COVER\n' : '') + (C ? 'uniform float uPhotoC;\n' + (far ? '' : '#define WARPED\n') : '') +
      (roads ? '#define ROADS\nuniform sampler2D uRoads;\nuniform float uRoadsC;\nuniform float uTownRoads;\n' : '') +
      groundHead(!far, lite) + fs;
    if (lite && !far) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\nif (uFine.w > 1.5 && gdTold >= 0 && gdMuch > 0.15) gl_FragColor.a = fineTell(1 + gdTold, (gTwo ? 8 : 0) + int(3.0 * min(gdMuch, 1.0) + 0.5) * 2, gl_FragColor.a);');
    if (!far) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>' + steepTell);
    if (woods) farWoods(sh, woods);
  };
  m.customProgramCacheKey = () => 'ground3' + (woods ? 'w' : '') + (map ? 'm' : '') + (roads ? 'r' : '') + (cover ? 'k' : '') + (C ? 'c' : '') + (far ? 'F' : '') + (lite ? 'L' : '');
  return seasoned(withCloudShadow(m, key), 'ground');
}

// (a steep face says so in the rain, or its slivers mirrored the sky as a wet roof does: wetland.js
// reads it there, and nobody after it)
const steepTell = `
if (uFine.w > 2.01 && uFine.w < 2.1 && gSteep && gl_FragColor.a >= 0.0 && gl_FragColor.a < 0.9) gl_FragColor.a = fineTell(${1 + layerOf('CLIFF')}, 0, gl_FragColor.a);`;

// a picture of one colour
function dot(r, g, b, a = 255) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// (two reasons to go up or down)
const both = (f, g) => (g ? (x, z) => f(x, z) + g(x, z) : f);

// The side of the road: the ground comes up to the asphalt and dives gently
// under the terrain, in the very sections of the road's ribbon (no step, no
// gap along its edge). Points per section and side: metres from the middle
// of the road, height above it; the last two lie on the terrain.
const SIDE = [[ROAD_HALF - 0.45, 0.035], [ROAD_HALF + 0.35, 0.035], [ROAD_HALF + 1.05, -0.05], [ROAD_HALF + 2.2, null], [ROAD_HALF + 4.2, null]];
// (a job)
// (fine: are squares of the ground cut finer there, see RockCuts.squares())
function* shoulder(field, x0, z0, S, fine) {
  const route = field.route, walks = walkLevels(route), Q = SIDE.length, P = [], I = [];
  const R = SIDE[Q - 1][0] + route.ds + (route.extraMost || 0);
  const inside = (i) => {
    const x = (route.x[i] + route.x[i + 1]) / 2 - x0, z = (route.z[i] + route.z[i + 1]) / 2 - z0;
    // (nor on a bridge, see bridges.js)
    return x >= -R && z >= -R && x < S + R && z < S + R && !(route.onRing && (route.onRing[i] || route.onRing[i + 1])) && !(route.bridge && route.bridge[i]);
  };
  let last = -2, base = 0;
  const section = (i) => {
    const tx = route.tx[i], tz = route.tz[i], X = route.x[i], Y = route.y[i], Z = route.z[i], more = wider(route, i);
    for (const e of [-1, 1]) {
      const pt = SIDE.map(([d, y]) => [X - tz * (d + more) * e, y == null ? 0 : Y + y, Z + tx * (d + more) * e]);
      // (it ends in the ground, before a roundabout)
      if (atRing(route, i)) for (let c = 0; c < 3; c++) pt[c][1] = Math.min(pt[c][1], field.height(pt[c][0], pt[c][2]) - 0.02);
      // (the terrain there: never more than a gentle bank above or below)
      const cut = !!fine && fine(X, Z, -tz * e, tx * e, more), ground = (x, z) => (cut ? field.cuts.bent(x, z, field.height(x, z)) : field.height(x, z));
      const far = ground(pt[4][0], pt[4][2]) - 0.22, mid = ground(pt[3][0], pt[3][2]);
      pt[4][1] = Math.min(far, Y - 0.35);
      pt[3][1] = Math.min((pt[2][1] + pt[4][1]) / 2 + 0.04, mid + 0.12);
      // (inside a tight bend the ground is one slope, without an edge: see RockCuts.bent())
      const even = cut && [5.4, 5.8, 6.2, 7].some((o) => { const x = X - tz * (o + more) * e, z = Z + tx * (o + more) * e; return Math.abs(ground(x, z) - field.height(x, z)) > 0.05; });
      // (beside squares cut fine, level and then a drop: the grass goes as far as the edge, whose bare top would stand out of it here and there)
      let turf = false;
      if (cut && !even && pt[4][1] < Y - 1) {
        let d = 0, h = 0, g;
        for (let o = 4.6; o < 6.9; o += 0.2) if ((g = ground(X - tz * (o + more) * e, Z + tx * (o + more) * e)) > Y - 0.7) (d = o), (h = g);
        const y = Math.min(h + 0.06, Y - 0.03);
        if (d && y > pt[3][1]) {
          turf = true;
          d += 0.2 + more;
          pt[3] = [X - tz * d * e, y, Z + tx * d * e];
        }
      }
      // (behind a pavement the ground is as high as it is)
      const up = walks ? (e > 0 ? walks.right : walks.left)[i] : 0;
      if (up > 0) {
        pt[2][1] += (Y + 0.165 - pt[2][1]) * up;
        pt[3][1] += (Y + 0.17 - pt[3][1]) * up;
      }
      // (over a hairpin just below: they stop before its road, and go down there like a wall)
      const under = field.cuts && field.cuts.below(X, Z, -tz * e, tx * e, Y, SIDE[Q - 1][0] + more, ASIDE);
      if (under) {
        for (let c = 1; c < Q; c++) {
          const d = Math.min(c > 2 ? 99 : SIDE[c][0] + more, under.far - (Q - 1 - c) * 0.12);
          pt[c][0] = X - tz * d * e;
          pt[c][2] = Z + tx * d * e;
        }
        pt[3][1] = Y - 0.3;
        pt[4][1] = under.low - 0.3;
      }
      for (let c = 0; c < Q; c++) {
        // normals: from the slope across the road
        const a = pt[Math.max(0, c - 1)], b = pt[Math.min(Q - 1, c + 1)], w = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, sl = Math.max((b[1] - a[1]) / w, turf && !under ? -0.6 : -Infinity); // (grass, however steep)
        const nx = (-tz * e) * -sl, nz = tx * e * -sl, l = Math.hypot(nx, 1, nz);
        P.push(pt[c][0], pt[c][1], pt[c][2], nx / l, 1 / l, nz / l);
      }
    }
    return P.length / 6 - 2 * Q;
  };
  // (a half-turn on the spot: along its last metres and round the end of the
  // road, from one side to the other)
  const round = (i) => {
    const { ahead: end, y } = turningPlace(route, i), tx = route.tx[i], tz = route.tz[i], N = 12;
    let was = -1;
    for (let q = -1; q <= N + 1; q++) {
      const ahead = q < 0 || q > N ? 0 : end, x = route.x[i] + tx * ahead, z = route.z[i] + tz * ahead, a = (Math.max(0, Math.min(N, q)) / N - 0.5) * Math.PI, dx = tx * Math.cos(a) - tz * Math.sin(a), dz = tz * Math.cos(a) + tx * Math.sin(a), first = P.length / 6;
      const pt = SIDE.map(([d, up]) => [x + dx * d, up == null ? 0 : y(ahead + d * Math.cos(a)) + up, z + dz * d]), Y = y(ahead + 3 * Math.cos(a));
      pt[4][1] = Math.min(field.height(pt[4][0], pt[4][2]) - 0.22, Y - 0.35);
      pt[3][1] = Math.min((pt[2][1] + pt[4][1]) / 2 + 0.04, field.height(pt[3][0], pt[3][2]) + 0.12);
      for (let c = 0; c < Q; c++) {
        const e = pt[Math.max(0, c - 1)], b = pt[Math.min(Q - 1, c + 1)], sl = (b[1] - e[1]) / (Math.hypot(b[0] - e[0], b[2] - e[2]) || 1), l = Math.hypot(sl, 1);
        P.push(pt[c][0], pt[c][1], pt[c][2], (-dx * sl) / l, 1 / l, (-dz * sl) / l);
      }
      if (was >= 0) for (let c = 0; c + 1 < Q; c++) I.push(was + c, first + c, was + c + 1, was + c + 1, first + c, first + c + 1);
      was = first;
    }
  };
  let done = 0;
  for (let i = 0; i + 1 < route.n; i++) {
    if (!inside(i)) continue;
    if (++done % 16 === 0) yield;
    if (turnsBack(route, i)) {
      round(i);
      continue;
    }
    const a = last === i ? base : section(i), b = section(i + 1);
    last = i + 1;
    base = b;
    for (let k = 0; k < 2; k++) {
      for (let c = 0; c + 1 < Q; c++) {
        const p = a + k * Q + c, q = b + k * Q + c;
        if (k) I.push(p, p + 1, q, p + 1, q + 1, q);
        else I.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
  }
  yield;
  return cutToTile(P, I, x0, z0, S);
}

// Triangles (6 numbers a vertex, x y z first) cut at the borders of a tile:
// each tile shows its own photo and its own map, none reads past its edge.
function cutToTile(P, I, x0, z0, S) {
  const n = P.length / 6, out = [], J = [], at = new Int32Array(n).fill(-1), side = new Uint8Array(n);
  // (which borders a vertex lies beyond)
  for (let v = 0; v < n; v++) {
    const x = P[v * 6] - x0, z = P[v * 6 + 2] - z0;
    side[v] = (x < 0 ? 1 : 0) | (x > S ? 2 : 0) | (z < 0 ? 4 : 0) | (z > S ? 8 : 0);
  }
  const keep = (v) => {
    if (at[v] < 0) {
      at[v] = out.length / 6;
      for (let c = 0; c < 6; c++) out.push(P[v * 6 + c]);
    }
    return at[v];
  };
  const borders = [[0, x0, 1], [0, x0 + S, -1], [2, z0, 1], [2, z0 + S, -1]];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (side[a] & side[b] & side[c]) continue;
    if (!(side[a] | side[b] | side[c])) {
      J.push(keep(a), keep(b), keep(c));
      continue;
    }
    let poly = [a, b, c].map((v) => P.slice(v * 6, v * 6 + 6));
    for (const [q, lim, e] of borders) {
      const next = [];
      poly.forEach((v, k) => {
        const w = poly[(k + 1) % poly.length], d = (v[q] - lim) * e, g = (w[q] - lim) * e;
        if (d >= 0) next.push(v);
        if (d >= 0 !== g >= 0) next.push(v.map((y, i) => y + ((w[i] - y) * d) / (d - g)));
      });
      poly = next;
    }
    const base = out.length / 6;
    for (const v of poly) out.push(...v);
    for (let k = 1; k + 1 < poly.length; k++) J.push(base, base + k, base + k + 1);
  }
  return J.length ? { P: out, I: J } : null;
}

// ---------------------------------------------------------------- tiles ---
// (what a drawing sees of the tiles; things stand that high on them, at most)
const SIGHT = new THREE.Frustum(), VIEW = new THREE.Matrix4(), BALL = new THREE.Sphere(), HIGH = 60;

export class TerrainTiles {
  // (slowly: the work is left to who asked for it, see `job` and slices.js)
  constructor(scene, field, opts = {}) {
    this.job = this._build(scene, field, opts);
    if (!opts.slowly) atOnce(this.job);
  }

  *_build(scene, field, opts) {
    this.scene = scene;
    this.field = field;
    this.size = 250;
    this.segs = 50;
    this.radius = opts.radius || 1300;
    this.version = 0; // (goes up when the ground changes)
    this.touched = []; // (where it did, lately)
    this.torrents = opts.torrents || null; // (the beds of the streams)
    this.stones = opts.stones || 0; // along the road: how many
    this.bumpCuts = opts.bumps || 4; // in how many parts the squares along the road are cut
    this.treeDensity = opts.treeDensity ?? 1;
    this.shadows = !!opts.shadows;
    CLOSE.value = this.shadows ? 0 : 1;
    this.casts = this.shadows || LAND.on; // (one kind of shadow map or the other)
    this.tiles = new Map();
    this.detail = detailTexture();
    yield;
    this.trees = makeTreeSet({ antialias: opts.antialias }) || makeTrees(opts.antialias);
    yield;
    // the trees around the camera are real meshes
    this.near = this.trees.fine ? new NearTrees(this.trees, { quality: opts.quality, shadows: this.shadows, layer: LAYER_TALL }) : null;
    if (this.near) scene.add(this.near.group);
    this.crowd = this.trees.fine ? new TreePool(this.trees, { shadows: this.shadows, layer: LAYER_TALL }) : null;
    if (this.crowd) scene.add(this.crowd.group);
    // the cars that stand along the road, all in one object
    this.cars = new Cars({ shadows: this.shadows, layer: LAYER_TALL, low: opts.quality === 'low' });
    scene.add(this.cars.mesh);
    yield;
    this.grassDensity = opts.grass ?? 0.6;
    this.blades = !!opts.blades; // (the grass of the meadows is drawn elsewhere: blades.js)
    this.grass = this.grassDensity > 0 ? makeGrass(opts.antialias) : null;
    // sharp photos at grazing angles: as much anisotropic filtering as the GPU has
    this.anisotropy = opts.anisotropy || 8;
    this.photoRes = opts.photoRes || 1024;
    this.detail.anisotropy = this.anisotropy;
    // photos draped on the terrain (aerial / satellite), when downloaded
    this.photos = field.hasImagery ? field.geo : null;
    this.fields = new Fields(field); // (what is sown along an invented route)
    this.drapeQueue = [];
    this.draping = 0;
    this.slices = new Slices(); // (the long work, a little in each picture)
    this.failed = new Set(); // tiles that could not be built
    this._asked = null; // where the tiles were last looked up, and which ones
    this._way = null; // the way one goes
    this._haste = 1; // less than 1: nothing is missing nearby
    this._late = 0; // up to 1: something is missing very near
    this._pace = 0; // how far one goes for each millisecond given to the landscape (m), lately
    this._later = []; // the tiles whose gardens were put off, when it was late
    this._film = false; // (nothing is put off in a film)
    this._pos = { x: 0, z: 0 };
    this._waiters = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    this._hidden = [];
    this.apart = false; // (true: who draws the shadows asks for their tiles, see nearshade.js)
    scene.onBeforeRender = (renderer, scene, camera) => {
      this._hide(camera);
      // (the photos of the far ones are on the card before they are drawn: see eachItsPhoto)
      if (this.blank) for (const t of this.tiles.values()) {
        const map = t.lod && t.group.visible && (t.photo || this.blank).map;
        if (map && renderer.properties.get(map).__version !== map.version && t.mesh.visible && SIGHT.intersectsObject(t.mesh)) renderer.initTexture(map);
      }
    };
    scene.onAfterRender = () => this._unhide();
    // with the real relief: a middle ring for the mountains around
    // where the near tiles are built (32 x 32 tiles around the rider): the
    // coarser terrain is cut out exactly there, and nowhere else (no hole
    // where a tile is not built yet, no overlap where it is)
    this.nearMask = { data: new Uint8Array(32 * 32), oi: null, oj: null, dirty: true };
    const land = { reach: this.radius + this.size * 1.5 + 20, anisotropy: this.anisotropy, slices: this.slices, sown: sownAt(this.fields) };
    this.mid = field.geo ? new FarTerrain(scene, field, 'mid', { ...land, mask: this.nearMask }) : null;
    this.far = new FarTerrain(scene, field, this.mid ? 'far' : 'all', { ...land, mask: this.mid ? null : this.nearMask, inside: this.mid });
    // (the trees of the tiles lie in the shade of the mountains, as the land there does)
    const land0 = this.mid || this.far;
    if (this.crowd) this.crowd.sun = (x, z) => land0.sunAt(x, z) * (1 - DAY.off) + DAY.off; // (it was worked out for the afternoon)
    land0.onShow = () => {
      if (this.mid) this.far.cut();
      if (this.crowd) this.crowd.relight();
    };
    this.woods = (this.mid || this.far).uniforms;
    for (const f of [this.mid, this.far]) if (f) f.onReady = () => this._settled();
    yield;
    // real buildings (IGN BD TOPO), when downloaded
    this.bmats = field.geo && field.geo.nBuildings ? makeBuildingMaterials(opts.antialias) : null;
    // the other roads (and roundabouts), drawn on the draped ground
    this.sideRoads = null;
    this.blank = null; // (what a tile looks like before its photo)
    this.roadMap = opts.roadMap || null;
    if (this.roadMap && field.geo && field.geo.roads && field.geo.roads.length) {
      try {
        this.sideRoads = opts.sideRoads || new SideRoads(field.geo.roads, field, ROAD_HALF, field.geo.rounds || []);
        field.roads = this.sideRoads;
        this.sideGLSL = sideRoadGLSL();
      } catch (e) {
        console.warn('side roads', e);
      }
    }
    try {
      field.cuts = new RockCuts(field); // (the road is cut in the rock of the slopes)
    } catch (e) {
      console.warn('rock', e);
    }
    // a tile that waits for its photo has the same programs as the others:
    // nothing to prepare on the road
    if (this.photos) this.blank = this._blank();
    this.material = groundMaterial(this.blank ? { ...this.blank, woods: this.woods } : { key: 'near', woods: this.woods });
    this.first = opts.depthFirst ? depthFirst() : null;
    this.materialFar = landMaterial(this.woods, this.blank ? { map: this.blank.map, C: 2 } : { tile: true });
  }

  // An even photo, without other roads.
  _blank() {
    const map = dot(110, 122, 80), none = noRoadTexture();
    map.colorSpace = THREE.SRGBColorSpace;
    map.channel = 1;
    return { map, C: 2, roads: this.sideRoads ? { tex: none, C: 1, town: false, glsl: this.sideGLSL } : null };
  }

  _key(i, j) {
    return i + ',' + j;
  }

  _updateMask(x, z) {
    const M = this.nearMask, S = this.size;
    const oi = Math.floor(x / S) - 16, oj = Math.floor(z / S) - 16;
    if (!M.dirty && oi === M.oi && oj === M.oj) return;
    M.oi = oi;
    M.oj = oj;
    M.data.fill(0);
    const shown = (i, j) => {
      const t = this.tiles.get(this._key(i, j));
      return !!t && t.mesh.visible;
    };
    for (const t of this.tiles.values()) {
      if (!t.mesh.visible) continue;
      const a = t.i - oi, b = t.j - oj;
      if (a >= 0 && b >= 0 && a < 32 && b < 32) M.data[b * 32 + a] = 255;
      // the skirt only where the finer ground ends: between two tiles it is
      // never seen, yet the graphics card would shade all of it (with the
      // logarithmic depth nothing hidden is skipped)
      const inside = shown(t.i - 1, t.j) && shown(t.i + 1, t.j) && shown(t.i, t.j - 1) && shown(t.i, t.j + 1);
      t.mesh.geometry.setDrawRange(0, inside ? t.nGround : Infinity);
    }
    M.dirty = false;
    (this.mid || this.far).cut();
  }

  // Before drawing: the trees that the camera sees, and the fine detail of the
  // ground only on the tiles where it can be seen from there.
  lod(camera) {
    const cam = camera.position;
    if (this.near && this.near.update(camera)) this.crowd.fresh = true; // (trees turned round, see trees3d.js)
    if (this.crowd) this.crowd.update(camera);
    this.cars.update(camera, this._film);
    if (this.animals) this.animals.show(camera);
    if (this.nearMask.dirty) this._updateMask(this._pos.x, this._pos.z);
    const h = this.size / 2;
    for (const t of this.tiles.values()) {
      const d = Math.hypot(Math.max(0, Math.abs(cam.x - t.cx) - h), Math.max(0, Math.abs(cam.z - t.cz) - h));
      const k = d < DETAIL_END + 5 ? 0 : 1;
      if (k === t.lod) continue;
      t.lod = k;
      t.mesh.material = k ? this.materialFar : t.photo || t.plain || this.material;
      if (t.ways) t.ways.visible = !k;
      if (this.first) t.mesh.children[0].visible = !k;
    }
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

  // Works on the missing tiles for a few milliseconds, drops the distant ones.
  // most: when they are late (rather a slower picture than a hole in the landscape)
  update(x, z, budgetMs = 4, most = 2 * budgetMs) {
    const start = performance.now(), A = this._asked;
    this._pace += (Math.min(10, Math.hypot(x - this._pos.x, z - this._pos.z)) / budgetMs - this._pace) * 0.1;
    this._pos.x = x;
    this._pos.z = z;
    // (which ones: looked up every few metres)
    if (!A || Math.hypot(x - A.x, z - A.z) > 8) {
      this._ask(x, z, A);
      this._leave(x, z);
    }
    // (more of it for each other work that waits)
    const list = this._asked.list, part = Math.min(1, this._haste + 0.2 * Math.max(0, this.slices.jobs.length - 1));
    const end = start + budgetMs * part + this._late * Math.max(0, most - budgetMs);
    do {
      if (!this.slices.busy) {
        while (list.length && this.tiles.has(this._key(list[0].i, list[0].j))) list.shift();
        if (list.length) {
          const { i, j } = list.shift();
          this.slices.do(this._make(i, j), 'tuile').catch((e) => this._broken(i, j, e));
        } else if (this.draping || this.drapeQueue.length || !this._garden()) break;
      }
      this.slices.run(end - performance.now());
    } while (performance.now() < end);
    this._updateMask(x, z);
    // (in a fast replay the mountains are made again half as often: they reach 7 km)
    const often = this.mid && this._pace > 0.1 && !this._film ? 2 : 1;
    this.far.update(x, z, false, often);
    if (this.mid) this.mid.update(x, z, false, often);
    this._pump();
  }

  // The gardens that were put off: those of the nearest tile. False: none is left.
  _garden() {
    const { x, z } = this._pos, list = (this._later = this._later.filter((t) => !t.disposed));
    if (!list.length) return false;
    list.sort((a, b) => Math.hypot(b.cx - x, b.cz - z) - Math.hypot(a.cx - x, a.cz - z));
    const t = list.pop(), end = () => {
      this._changed(t);
      this._settled();
    };
    this.slices.do(this._street(t), 'jardins', () => t.disposed).catch((e) => console.warn('jardins', e)).then(end);
    return true;
  }

  // How soon a tile is needed: as far as it is (m), those ahead before the others,
  // those along the route before those on its sides, only seen from far.
  _rank(cx, cz, x, z) {
    const d = Math.hypot(cx - x, cz - z), w = this._way;
    return w ? d - 0.35 * ((cx - x) * w.x + (cz - z) * w.z) + 0.6 * Math.max(0, this.field.routeDistance(cx, cz) - this.size) : d;
  }

  // Which tiles to make, the most needed first. Most often what is missing is a row of
  // them far ahead, and a small part of each picture is enough: it grows when it comes
  // near, when much is missing (just after the start), or in a fast replay.
  _ask(x, z, A) {
    const l = A ? Math.hypot(x - A.x, z - A.z) : 0;
    if (l > 60) this._way = null; // (a jump)
    else if (l) this._way = { x: (x - A.x) / l, z: (z - A.z) / l };
    let near = Infinity;
    const S = this.size, list = [];
    for (const w of this._wanted(x, z, this.radius)) {
      const k = this._key(w.i, w.j), t = this.tiles.get(k);
      if (this.failed.has(k) || (t && t.whole)) continue;
      w.d = this._rank((w.i + 0.5) * S, (w.j + 0.5) * S, x, z);
      near = Math.min(near, w.d);
      if (!t) list.push(w);
    }
    list.sort((a, b) => a.d - b.d);
    this._asked = { x, z, list };
    const need = Math.max(2 - near / (0.3 * this.radius), (list.length * S) / (2 * this.radius) - 1.5, this._pace / 0.05 - 1);
    this._haste = this._way ? 0.4 + 0.6 * Math.max(0, Math.min(1, need)) : 1;
    this._late = this._way ? Math.max(0, 1 - near / (0.3 * this.radius)) : 0;
  }

  // Before a drawing: the tiles that its camera does not see are passed over as a
  // whole, with all that stands on them. (Those around it stay where their
  // shadows are drawn with it: see `apart`.)
  _hide(camera) {
    const e = camera.matrixWorld.elements;
    this.only(SIGHT.setFromProjectionMatrix(VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), THREE.WebGLCoordinateSystem, camera.reversedDepth), e[12], e[14], this.size / 2 + (this.shadows && !this.apart ? 300 : 0));
  }

  // The tiles in these sides, and those less than `near` from (x, z).
  only(sides, x = 0, z = 0, near = 0) {
    this._unhide();
    for (const t of this.tiles.values()) {
      const b = t.mesh.geometry.boundingSphere;
      if (!b || !t.group.visible || (Math.abs(x - t.cx) < near && Math.abs(z - t.cz) < near)) continue;
      BALL.center.set(b.center.x + t.cx, b.center.y, b.center.z + t.cz);
      BALL.radius = b.radius + HIGH;
      if (sides.intersectsSphere(BALL)) continue;
      t.group.visible = false;
      this._hidden.push(t.group);
    }
  }

  _unhide() {
    for (const g of this._hidden) g.visible = true;
    this._hidden.length = 0;
  }

  // Drops the tiles that are far behind; grass and stones are only worth
  // drawing near the rider.
  _leave(x, z) {
    const maxD = this.radius + this.size * 1.5;
    for (const [k, t] of this.tiles) {
      const d = Math.hypot(t.cx - x, t.cz - z);
      if (d > maxD) {
        this._dispose(t);
        this.tiles.delete(k);
        this.nearMask.dirty = true;
      } else {
        const vis = d < 420;
        if (t.street) streetSeen(t.street, d);
        if (t.grass && t.grass[0].visible !== vis) for (const im of t.grass) im.visible = vis;
        if (t.stones) t.stones.visible = d < 210 + 120 * this.stones;
        if (t.rock) t.rock.userData.near(x, z, d);
      }
    }
  }

  // Another ride begins at (x, z): as after a jump, and nothing is late.
  begin(x, z) {
    this._asked = this._way = null;
    this._haste = 1;
    this._late = this._pace = 0;
    this._film = false;
    this.failed.clear();
    if (this.near) this.near.time = 0; // (the trees in 3D: as far as they go at once)
    this._pos.x = x;
    this._pos.z = z;
  }

  // Synchronously load everything around a point (start, teleport, export).
  ensure(x, z, radius = this.radius) {
    this._pos.x = x;
    this._pos.z = z;
    this._asked = this._way = null;
    this._late = 0;
    this.slices.run(Infinity); // (what was begun)
    this._leave(x, z);
    for (const { i, j } of this._wanted(x, z, radius)) {
      const k = this._key(i, j);
      if (this.tiles.has(k) || this.failed.has(k)) continue;
      perf.begin('tuile');
      try {
        atOnce(this._make(i, j));
      } catch (e) {
        this._broken(i, j, e);
      }
      perf.end('tuile');
    }
    this._updateMask(x, z);
    this.far.update(x, z, true);
    if (this.mid) this.mid.update(x, z, true);
    this._pump();
  }

  // Is all of the ground within r metres of (x, z) there?
  there(x, z, r) {
    return this._wanted(x, z, r).every(({ i, j }) => {
      const key = this._key(i, j), t = this.tiles.get(key);
      return this.failed.has(key) || (t && t.whole);
    });
  }

  // How much of the landscape within r metres of (x, z) is there, 0 to 1.
  share(x, z, r) {
    let n = 0, k = 0;
    for (const { i, j } of this._wanted(x, z, r)) {
      const key = this._key(i, j), t = this.tiles.get(key);
      n++;
      k += this.failed.has(key) || (t && t.whole) ? 1 : t ? 0.4 : 0;
    }
    for (const f of [this.mid, this.far]) {
      if (!f) continue;
      n += 3;
      if (f._asked && f.ready) k += 3;
    }
    return n ? k / n : 1;
  }

  // An object of each of the materials that may come further on the route (see
  // warmup.js): the graphics card has them all before the start.
  samples() {
    const out = [], cover = dot(0, 0, 255);
    if (this.photos) {
      if (this.sideRoads) out.push(patch(waySample()));
      for (const c of [cover, null]) out.push(patch(groundMaterial({ ...this.blank, cover: c, woods: this.woods })));
    } else out.push(patch(groundMaterial({ cover, key: 'near', woods: this.woods })), patch(this.material));
    out.push(patch(this.materialFar), patch(this.far.material));
    if (this.first) out.push(patch(this.first));
    if (this.animals) out.push(...this.animals.samples());
    if (this.field.cuts) for (const k of this.field.cuts.walls ? [this.field.cuts.kind, 'wall'] : [this.field.cuts.kind]) out.push(casting(rockSample(k)));
    out.push(this.crowd ? poolSample(this.trees) : instance(this.trees.geos[0], this.trees.material, this.trees.depth));
    if (this.trees.fineMaterial) out.push(instance(this.trees.fine[0], this.trees.fineMaterial), instance(this.trees.light[0], this.trees.lightMaterial, this.trees.meshDepth));
    if (this.bmats) {
      const { walls, roof, fronts } = this.bmats;
      for (const m of [...walls, roof, fronts.solid]) out.push(casting(patch(m)));
      out.push(patch(fronts.cut, fronts.depth), casting(patch(streetMaterial())), patch(carMaterial()));
    }
    return out;
  }

  _broken(i, j, e) {
    console.warn('tile', e);
    this.failed.add(this._key(i, j));
    this._asked = null;
  }

  get _idle() {
    return !this.drapeQueue.length && !this.draping && !this.slices.busy && !this._later.length && this.far.ready && (!this.mid || this.mid.ready);
  }

  _settled() {
    if (this._waiters.length && this._idle) this._waiters.splice(0).forEach((f) => f());
  }

  // Resolves once the photos of the loaded tiles are draped (video export).
  whenDraped(timeoutMs = 20000) {
    this._film = true;
    if (this._idle) return Promise.resolve();
    // (nothing else to do meanwhile)
    this.slices.now = true;
    this.slices.run(Infinity);
    while (this._garden());
    this._pump();
    return new Promise((res) => {
      const done = () => {
        clearTimeout(t);
        this.slices.now = false;
        res();
      };
      const t = setTimeout(done, timeoutMs);
      this._waiters.push(done);
      this._settled();
    });
  }

  // The ground has changed: what is drawn from it is drawn again, if near.
  _changed(t) {
    if (Math.hypot(t.cx - this._pos.x, t.cz - this._pos.z) < 420) touched(this.touched, ++this.version, t.cx, t.cz, this.size / 2);
  }

  // Makes a tile (a job, see slices.js).
  *_make(i, j) {
    perf.count('tuiles', 1);
    const S = this.size, N = this.segs, sp = S / N;
    const x0 = i * S, z0 = j * S, cx = x0 + S / 2, cz = z0 + S / 2;
    const f = this.field;
    const W = N + 3; // with a one-vertex border for normals
    const hs = new Float32Array(W * W);
    const ds = new Float32Array(W * W);
    const info = {};
    if (f.cuts) yield* f.cuts.ready(x0, z0, S);
    for (let b = 0; b < W; b++) {
      if (b % 4 === 0) yield;
      for (let a = 0; a < W; a++) {
        const x = x0 + (a - 1) * sp, z = z0 + (b - 1) * sp;
        hs[b * W + a] = f.height(x, z, info);
        ds[b * W + a] = info.d;
      }
    }
    yield;
    yield* digWater(f, hs, ds, x0 - sp, z0 - sp, W, sp);
    yield;
    // the squares crossed by the bed of a stream are cut finer
    const beds = this.torrents ? yield* this.torrents.tile(x0, z0, N, sp, hs, W) : null;
    // and those along the road, for the hummocks of the ground
    const skip = beds ? beds.skip : new Uint8Array(N * N), fine = beds ? beds.squares.slice() : [];
    const cut = f.cuts ? yield* f.cuts.squares(x0, z0, N, sp, hs, ds, W, this.bumpCuts || 4, skip) : null;
    if (cut) {
      for (const q of cut) {
        fine.push(q);
        skip[q.b * N + q.a] = 1;
      }
    }
    const bumps = this.bumpCuts ? yield* hummocks(f, i, j, x0, z0, N, sp, hs, ds, W, this.bumpCuts, skip) : null;
    if (bumps) {
      for (const q of bumps.squares) {
        fine.push(q);
        skip[q.b * N + q.a] = 1;
      }
    }
    let extra = 0, cuts = 0;
    for (const q of fine) {
      extra += (q.F + 1) * (q.F + 1);
      cuts += q.F * q.F;
    }
    yield;
    const sides = Math.min(...ds) < SIDE[SIDE.length - 1][0] + sp ? yield* shoulder(f, x0, z0, S, cut && cut.beside) : null;
    yield;
    if (sides) extra += sides.P.length / 6;
    // + a skirt hanging 25 m under the edges: no crack with the coarser
    // terrain around (which is a little lower)
    const V0 = (N + 1) * (N + 1), V1 = V0 + 4 * N, V = V1 + extra;
    const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2), uv1 = new Float32Array(V * 2);
    let v = 0, dMin = Infinity;
    for (let b = 0; b <= N; b++) {
      if (b % 8 === 0) yield;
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
    // the edge vertices, in order around the tile
    const ring = [];
    for (let a = 0; a < N; a++) ring.push(a);
    for (let b = 0; b < N; b++) ring.push(b * (N + 1) + N);
    for (let a = N; a > 0; a--) ring.push(N * (N + 1) + a);
    for (let b = N; b > 0; b--) ring.push(b * (N + 1));
    for (let k = 0; k < ring.length; k++, v++) {
      const q = ring[k];
      for (let c = 0; c < 3; c++) {
        pos[v * 3 + c] = pos[q * 3 + c];
        nor[v * 3 + c] = nor[q * 3 + c];
        col[v * 3 + c] = col[q * 3 + c];
      }
      pos[v * 3 + 1] -= 25;
      uv[v * 2] = uv[q * 2];
      uv[v * 2 + 1] = uv[q * 2 + 1];
      uv1[v * 2] = uv1[q * 2];
      uv1[v * 2 + 1] = uv1[q * 2 + 1];
    }
    {
      const why = new Uint8Array(N * N), P9 = (globalThis.__P ??= new Map());
      for (const q of fine) why[q.b * N + q.a] = q.why || (beds && beds.squares.includes(q) ? 2 : cut && [...cut].includes(q) ? 3 : 4);
      for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) {
        const k = (b + 1) * W + a + 1, A = hs[k], B = hs[k + 1], C = hs[k + W], D = hs[k + W + 1], y = why[b * N + a];
        if (!y && !turned(A, B, C, D, sp) && !(Math.max(A, B, C, D) - Math.min(A, B, C, D) > 1.5 * sp)) { globalThis.__N = (globalThis.__N || 0) + 1; continue; }
        P9.set((i * N + a) + ',' + (j * N + b), { y, t: turned(A, B, C, D, sp), h: [A, B, C, D], d: ds[k], wet: !!(hs.who && (hs.who[k] || hs.who[k + 1] || hs.who[k + W] || hs.who[k + W + 1])), q: y ? fine.find((q) => q.a === a && q.b === b) : null });
      }
    }
    const idx = new (V > 65535 ? Uint32Array : Uint16Array)((N * N - fine.length + cuts) * 6 + (sides ? sides.I.length : 0) + ring.length * 12);
    let o = 0;
    // (the sides of the road first: the ground they hide is not drawn)
    if (sides) for (const k of sides.I) idx[o++] = V - sides.P.length / 6 + k;
    let fold = null; // (beside the road: how much those cut the other way leave the plain mean of their corners, for the stones)
    for (let b = 0; b < N; b++) {
      for (let a = 0; a < N; a++) {
        if (skip[b * N + a]) continue;
        const p = b * (N + 1) + a, k = (b + 1) * W + a + 1;
        if (turned(hs[k], hs[k + 1], hs[k + W], hs[k + W + 1], sp)) {
          if (dMin <= 30) (fold ??= new Float32Array(N * N))[b * N + a] = hs[k] + hs[k + W + 1] - hs[k + 1] - hs[k + W];
          idx[o++] = p; idx[o++] = p + N + 1; idx[o++] = p + N + 2;
          idx[o++] = p; idx[o++] = p + N + 2; idx[o++] = p + 1;
          continue;
        }
        idx[o++] = p; idx[o++] = p + N + 1; idx[o++] = p + 1;
        idx[o++] = p + 1; idx[o++] = p + N + 1; idx[o++] = p + N + 2;
      }
    }
    const bed = new Float32Array(V * 2);
    if (fine.length) {
      let k = 0;
      for (const q of fine) {
        if (++k % 24 === 0) yield;
        const F = q.F, M = F + 3, d = sp / F, base = v, at = q.b * (N + 1) + q.a;
        for (let m = 0; m <= F; m++) {
          for (let l = 0; l <= F; l++, v++) {
            const k = (m + 1) * M + l + 1, a = q.a + l / F, b = q.b + m / F;
            let nx = q.H[k - 1] - q.H[k + 1], ny = 2 * d, nz = q.H[k - M] - q.H[k + M];
            const len = Math.hypot(nx, ny, nz);
            pos[v * 3] = a * sp - S / 2;
            pos[v * 3 + 1] = q.H[k];
            pos[v * 3 + 2] = b * sp - S / 2;
            nor[v * 3] = nx / len; nor[v * 3 + 1] = ny / len; nor[v * 3 + 2] = nz / len;
            for (let c = 0; c < 3; c++) {
              const u = l / F, w = m / F, e = (i) => col[i * 3 + c];
              const g = (e(at) * (1 - u) + e(at + 1) * u) * (1 - w) + (e(at + N + 1) * (1 - u) + e(at + N + 2) * u) * w;
              col[v * 3 + c] = g + (BED_COL[c] - g) * Math.min(1, q.B[k] + Math.abs(q.C[k]));
            }
            uv[v * 2] = (x0 + a * sp) / 14;
            uv[v * 2 + 1] = (z0 + b * sp) / 14;
            uv1[v * 2] = a / N;
            uv1[v * 2 + 1] = b / N;
            bed[v * 2] = q.B[k];
            bed[v * 2 + 1] = q.C[k];
          }
        }
        for (let m = 0; m < F; m++) {
          for (let l = 0; l < F; l++) {
            if (q.gone && q.gone[m * F + l]) continue; // (well under the water, see shores.js)
            const p = base + m * (F + 1) + l;
            idx[o++] = p; idx[o++] = p + F + 1; idx[o++] = p + 1;
            idx[o++] = p + 1; idx[o++] = p + F + 1; idx[o++] = p + F + 2;
          }
        }
      }
    }
    if (sides) {
      const { P } = sides, n = P.length / 6;
      for (let k = 0; k < n; k++, v++) {
        const x = P[k * 6], z = P[k * 6 + 2];
        pos.set([x - cx, P[k * 6 + 1], z - cz], v * 3);
        nor.set([P[k * 6 + 3], P[k * 6 + 4], P[k * 6 + 5]], v * 3);
        terrainColor(f, x, z, P[k * 6 + 1], 1, 99, tmpC).toArray(col, v * 3);
        uv.set([x / 14, z / 14], v * 2);
        uv1.set([Math.max(0, Math.min(1, (x - x0) / S)), Math.max(0, Math.min(1, (z - z0) / S))], v * 2);
      }
    }
    yield;
    const nGround = o;
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k], q = ring[(k + 1) % ring.length], ps = V0 + k, qs = V0 + ((k + 1) % ring.length);
      // both faces (the skirt is seen from outside, whatever the winding)
      idx[o++] = p; idx[o++] = ps; idx[o++] = q;
      idx[o++] = q; idx[o++] = ps; idx[o++] = qs;
      idx[o++] = p; idx[o++] = q; idx[o++] = ps;
      idx[o++] = q; idx[o++] = qs; idx[o++] = ps;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    g.setAttribute('aBed', new THREE.BufferAttribute(bed, 2));
    g.setIndex(new THREE.BufferAttribute(idx.subarray(0, o), 1));
    shapeOnceSent(g);
    const mesh = new THREE.Mesh(g, this.material);
    if (this.blank) eachItsPhoto(mesh, this.materialFar, this.blank);
    mesh.receiveShadow = this.shadows;
    mesh.layers.enable(LAYER_GROUND);
    mesh.renderOrder = 2; // (after all that stands on it: what they hide of it is not drawn)
    if (this.first) {
      const m = new THREE.Mesh(g, this.first); // (seen when the ground is, and as much of it)
      m.layers.set(LAYER_TALL); // (drawn in the first go: see twospeed.js)
      m.renderOrder = -10;
      m.visible = false; // (see lod)
      mesh.add(m);
    }
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    group.add(mesh);
    const tile = { i, j, sp, x0, z0, cx, cz, group, mesh, nGround, fold, shape: this.sideRoads ? { P: pos, I: idx } : null, beds: beds && beds.squares, lift: cut && cut.down ? both(cut.down, hs.lift ? hs.lift(bumps && bumps.at) : bumps && bumps.at) : hs.lift ? hs.lift(bumps && bumps.at) : bumps && bumps.at, dRoad: dMin, cover: null, plain: null, draped: false, disposed: false, ctl: null, photo: null };
    // (away from the road, the coarser terrain and its photo stay until this
    // tile has its own photo: no patchwork of plain greens in the distance)
    mesh.visible = !this.photos || !this.mid || dMin < 130;
    // (without shadow maps the shade of the trees is laid there too: further)
    if (dMin < (this.casts ? 60 : UNDER)) {
      yield 'routes';
      tile.cover = new Cover(x0, z0, S, dMin < 60 ? 512 : 256);
      yield;
      yield* tile.cover.route(f.route, ROAD_HALF);
      yield;
      this._walks(tile);
      yield 'tuile';
      if (!this.photos) mesh.material = tile.plain = groundMaterial({ cover: tile.cover.tex, key: 'near', woods: this.woods });
    }
    if (f.cuts && dMin < 170) {
      yield 'falaises';
      try {
        if (tile.cover) yield* f.cuts.foots(tile, S, this.casts, sp);
        const rock = yield* f.cuts.faces(tile, { shadows: this.shadows, tone: (x, z, y) => terrainColor(f, x, z, y, 1, 99, tmpC), at: this._pos, grid: sp, ...rockSight(this.bumpCuts) });
        if (rock) {
          for (const m of rock.children) m.layers.enable(LAYER_GROUND);
          group.add(rock);
          tile.rock = rock;
        }
      } catch (e) {
        console.warn('rock', e);
      }
      yield 'tuile';
    }
    if (this.photos) this.drapeQueue.push(tile);
    else {
      yield 'champs';
      tile.land = yield* landMap(x0, z0, (x, z) => this.fields.at(x, z), (x, z) => this._bySpan(ds, W, (x - x0) / sp + 1, (z - z0) / sp + 1));
      if (tile.land) {
        mesh.material = tile.plain = groundMaterial({ cover: tile.cover && tile.cover.tex, land: tile.land, key: 'near', woods: this.woods });
      }
      yield* this._things(tile, null, 0);
      tile.whole = true;
    }
    this.group.add(group);
    this.tiles.set(this._key(i, j), tile);
    this.nearMask.dirty = true;
    this._changed(tile);
  }

  // (between the points of a grid W wide)
  _bySpan(d, W, a, b) {
    const i = Math.min(W - 2, Math.floor(a)), j = Math.min(W - 2, Math.floor(b)), u = a - i, v = b - j, o = j * W + i;
    return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + W] * (1 - u) + d[o + W + 1] * u) * v;
  }

  // What stands on a tile (its photo: P x P pixels, or none).
  *_things(t, pixels, P) {
    yield 'batiments';
    yield* this._buildings(t, pixels, P);
    yield 'eau';
    yield* this._water(t);
    yield 'jardins';
    // (late, in a fast replay on a slow computer: once nothing else is missing)
    if (this._late > 0.25 && !this._film) this._later.push(t);
    else yield* this._street(t);
    yield 'arbres';
    yield* this._trees(t, pixels, P);
    yield 'herbe';
    this._grass(t, pixels, P);
    yield 'pierres';
    yield* this._stones(t, pixels, P);
    if (this.animals && !t.disposed) {
      yield 'animaux';
      this.animals.addTile(t, yield* herdOf(t, this.field, this.size, { pixels, P, trunks: t.trunks, sown: !pixels && t.land ? (x, z) => this.fields.sown(x, z) : null, few: this.animals.quality === 'low' }, 1));
    }
    t.trunks = null;
  }

  // Behind a pavement: bare soil and weeds, no lawn cut with a ruler.
  _walks(t) {
    const r = this.field.route, W = walkLevels(r), S = this.size;
    if (!W) return;
    for (let i = 0; i + 1 < r.n; i++) {
      if (r.x[i] < t.x0 - 8 || r.x[i] > t.x0 + S + 8 || r.z[i] < t.z0 - 8 || r.z[i] > t.z0 + S + 8) continue;
      for (const e of [-1, 1]) {
        const wd = (e > 0 ? W.wideRight : W.wideLeft)[i];
        if ((e > 0 ? W.right : W.left)[i] < 0.3 || wd > 1.7) continue;
        for (let s = 0; s < r.ds; s += 0.6) {
          const n = Math.sin(i * 12.9898 + s * 78.233 + e) * 43758.5453, q = n - Math.floor(n), d = (ROAD_HALF + wider(r, i) + wd + 0.1 + 0.35 * q) * e;
          t.cover.plant(r.x[i] + r.tx[i] * s - r.tz[i] * d, r.z[i] + r.tz[i] * s + r.tx[i] * d, { crown: 0.5, litter: 0.35 * q, foot: 0.5 + 0.55 * q, soil: 0.75 });
        }
      }
    }
  }

  // Drapes the photos on the nearest waiting tiles, a few at a time.
  _pump() {
    if (!this.photos) return;
    while (this.draping < 3 && this.drapeQueue.length) {
      let best = 0, bd = Infinity;
      for (let k = 0; k < this.drapeQueue.length; k++) {
        const t = this.drapeQueue[k];
        const d = this._rank(t.cx, t.cz, this._pos.x, this._pos.z);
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
          t.whole = true;
          this.draping--;
          this._pump();
          this._settled();
        });
    }
  }

  async _drape(t) {
    const S = this.size, geo = this.photos;
    // 4 px per metre on the road (20 cm photos), 2 px beside it, 1 px further
    const C = t.dRoad < 60 ? this.photoRes : t.dRoad < 400 ? 512 : 256;
    // The forests, the roofs... are read on a 1 m grid (enough, and fast), in a
    // picture of its own kept by the processor: reading the large one back from
    // the graphics card would hold up the picture being drawn.
    const P = Math.min(C, 256), read = newCanvas(P, P).getContext('2d', { willReadFrequently: true });
    const ctx = P === C ? read : newCanvas(C, C).getContext('2d');
    for (const [c, n] of [[ctx, C], [read, P]]) {
      c.fillStyle = '#6f7d52';
      c.fillRect(0, 0, n, n);
    }
    t.ctl = new AbortController();
    // (the canvas spans half a texel more on each side: its edge texels are
    // centred on the tile's edges)
    const hx = S / (2 * (C - 1)), signal = t.ctl.signal;
    let ok = false, streets = null;
    try {
      ok = await geo.drawPhotos(ctx, C, t.x0 - hx, t.z0 - hx, S + 2 * hx, 99, signal);
      if (ok && read !== ctx) await geo.drawPhotos(read, P, t.x0 - hx, t.z0 - hx, S + 2 * hx, 17, signal);
      if (ok && t.dRoad < 60 && isTown(geo, t.i, t.j)) streets = await streetsPhoto(geo, t, S, signal);
    } catch (e) {
      console.warn('drape', e);
    }
    if (!t.disposed) await this.slices.do(this._dress(t, ok ? ctx : null, read, streets, hx), 'photo', () => t.disposed);
  }

  // Lays its photo on a tile and builds what stands there (a job).
  *_dress(t, ctx, read, streets, hx) {
    const S = this.size, geo = this.photos;
    let pixels = null;
    if (ctx) {
      const C = ctx.canvas.width, P = read.canvas.width;
      paintBanks(ctx, C, geo, t.x0 - hx, t.z0 - hx, S + 2 * hx);
      if (read !== ctx) paintBanks(read, P, geo, t.x0 - hx, t.z0 - hx, S + 2 * hx);
      yield 'lecturePhoto';
      pixels = read.getImageData(0, 0, P, P).data;
      if (streets) {
        yield 'rues';
        yield* cleanStreets(ctx, C, geo, t, S, hx, streets, (x, z) => this.field.routeDistance(x, z), (h) => isBuilt(h, this.field));
      }
      if (t.dRoad < 45 && this.bmats) {
        yield 'jardins';
        t.yards = yield* streetPlan(this.field, t, S);
        if (t.yards) yield* paintYards(ctx, C, t, S, hx, t.yards, this.field);
      }
      yield 'routes';
      t.roadTex = this.sideRoads ? yield* this.sideRoads.tileTexture(t.x0, t.z0, S, t.dRoad < 400 ? 512 : 256) : null;
      yield 'photo';
      const tex = new THREE.CanvasTexture(ctx.canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.channel = 1;
      tex.flipY = false;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = this.anisotropy;
      pack(onceSent(tex), streets ? 'both' : 'colour', true);
      const none = noRoadTexture();
      // (in a village: the town's pavements and kerbs, as on the route)
      const town = this.field.geo.nBuildings && (this.field.geo.buildingsIn(t.i, t.j) || []).length > 12;
      const roads = this.sideRoads ? { tex: t.roadTex ? t.roadTex.tex : none, C: t.roadTex ? t.roadTex.C : 1, town, glsl: this.sideGLSL } : null;
      yield 'champs';
      const land = yield* parcelMap(t.x0, t.z0, geo, t.dRoad < 60 ? (x, z) => this.field.routeDistance(x, z) : () => 99, this.field.noise);
      if (land) {
        t.land = land.tex;
        t.sown = land.sown;
      }
      t.photo = groundMaterial({ map: tex, C, roads, land: t.land, cover: t.cover && t.cover.tex, woods: this.woods });
      t.mesh.userData.photo = { map: tex, C };
      if (!t.lod) t.mesh.material = t.photo;
      yield 'routes';
      t.ways = this.sideRoads ? yield* this.sideRoads.ways(t.mesh.geometry, t.shape, t.nGround, t.roadTex, S) : null;
      if (t.ways) {
        t.ways.visible = !t.lod;
        t.group.add(t.ways);
      }
      perf.count('photosPosees', 1);
    }
    t.shape = null;
    if (!t.mesh.visible) {
      t.mesh.visible = true;
      this.nearMask.dirty = true;
    }
    t.draped = true;
    this._changed(t);
    yield* this._things(t, pixels, pixels ? read.canvas.width : 0);
    this._changed(t);
  }

  // Grass in 3D on the tiles along the road.
  _grass(t, pixels, P) {
    if (!this.grass || this.blades || t.dRoad > 30) return;
    const list = buildTileGrass(this.grass, this.field, t, pixels, P, { density: this.grassDensity, roadHalf: ROAD_HALF, shadows: this.shadows });
    if (!list.length) return;
    const vis = Math.hypot(t.cx - this._pos.x, t.cz - this._pos.z) < 420;
    for (const im of list) {
      im.visible = vis;
      im.layers.set(LAYER_GRASS);
      t.group.add(im);
    }
    t.grass = list;
  }

  // Stones along the road, half sunk in the ground, by small families: many
  // under the trees and on bare soil, few in the meadows, none in a village.
  *_stones(t, pixels, P) {
    const f = this.field, geo = f.geo, route = f.route, S = this.size;
    if (!this.stones || t.dRoad > 30 || (geo && isTown(geo, t.i, t.j))) return;
    const rnd = mulberry32((t.i * 73856093) ^ (t.j * 19349663) ^ 0x51f3), info = {}, list = [], near = ROAD_HALF + 1.7;
    const roads = roadsNear((geo && geo.roads) || [], t.x0, t.z0, t.x0 + S, t.z0 + S);
    const put = (x, z, s) => {
      const u = x - t.x0, v = z - t.z0;
      if (u < 0 || v < 0 || u >= S || v >= S) return false;
      if (t.bmask && t.bmask[(v | 0) * S + (u | 0)]) return false;
      const o = (((v / S) * P) | 0) * P * 4 + (((u / S) * P) | 0) * 4, r = pixels[o], g = pixels[o + 1], b = pixels[o + 2], l = (r + g + b) / 3;
      const grey = Math.max(r, g, b) - Math.min(r, g, b) < 0.09 * Math.max(r, g, b);
      if ((grey && l > 70) || rnd() > (l < 62 ? 0.8 : g > r * 1.03 ? 0.16 : 0.42)) return false;
      const y = f.height(x, z, info) + (t.lift ? t.lift(x, z) : 0);
      if (info.d < near + s * 0.5 || roadGap(roads, x, z) < 0.5 + s || (f.cuts && f.cuts.inside(x, z))) return false;
      list.push({ x, y, z, s, seed: (rnd() * 1e9) | 0 });
      return true;
    };
    for (let i = 0; pixels && i < route.n; i++) {
      const rx = route.x[i], rz = route.z[i];
      if (rx < t.x0 - 30 || rx > t.x0 + S + 30 || rz < t.z0 - 30 || rz > t.z0 + S + 30) continue;
      for (let k = 0.7 * route.ds * this.stones; k > 0; k--) {
        if (rnd() > k) continue;
        const off = (near + wider(route, i) + 32 * rnd() ** 1.5) * (rnd() < 0.5 ? -1 : 1), al = (rnd() - 0.5) * route.ds, s = 0.1 + 0.6 * rnd() ** 5 + 0.12 * rnd();
        const x = rx - route.tz[i] * off + route.tx[i] * al, z = rz + route.tx[i] * off + route.tz[i] * al;
        if (!put(x, z, s)) continue;
        for (let m = Math.floor(3.4 * rnd() * rnd()); m > 0; m--) {
          const a = rnd() * 6.283, d = s * 0.6 + 0.9 * rnd();
          put(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.08 + s * 0.6 * rnd());
        }
      }
    }
    // (a few at the foot of the houses: footing.js)
    const more = mulberry32((t.i * 19349663) ^ (t.j * 73856093) ^ 0x2b7);
    for (const b of (geo && geo.buildingsIn(t.i, t.j)) || []) if (b.feet && f.routeDistance(b.cx, b.cz) < 40) for (const [x, z, s] of stonesAlong(b, more)) if (x > t.x0 && z > t.z0 && x < t.x0 + S && z < t.z0 + S) {
      const y = f.height(x, z, info) + (t.lift ? t.lift(x, z) : 0);
      if (info.d > near + 0.3) list.push({ x, y, z, s, seed: (more() * 1e9) | 0 });
    }
    const lots = [], N = this.segs, fold = t.fold && ((x, z) => {
      const u = (x - t.x0) / t.sp, v = (z - t.z0) / t.sp, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b;
      return a < 0 || b < 0 || a >= N || b >= N ? 0 : t.fold[b * N + a] * Math.min(p, q) * (1 - Math.max(p, q));
    });
    if (list.length) lots.push(yield* boulderJob(list, { shadows: this.shadows, ground: (x, z) => f.height(x, z), lift: t.lift && fold ? both(t.lift, fold) : t.lift || fold }));
    // (those that have fallen from the rock beside the road: sharp)
    const fell = f.cuts ? yield* f.cuts.fallen(t, S, this.stones, this.shadows, t.sp) : [];
    // (two lots: the nearest stone of a lot decides how fine all of it is drawn)
    for (const some of [fell.filter((b) => !b.bank), fell.filter((b) => b.bank)]) if (some.length) lots.push(yield* boulderJob(some, { shadows: this.shadows, ground: f.cuts.foot(t.sp), lift: fold, cell: 0.625, worn: 0, one: true, most: this.stones < 1 || some[0].bank ? 1 : 2, shade: this.shadows ? 0.24 : 0.32 }));
    // (those of a bank: the shade around them is enough)
    if (fell.length && fell.some((b) => b.bank)) lots[lots.length - 1].traverse((o) => (o.castShadow = false));
    if (!lots.length) return;
    const g = new THREE.Group();
    for (const l of lots) {
      l.position.x -= t.cx; // (in the tile)
      l.position.z -= t.cz;
      g.add(l);
    }
    g.visible = Math.hypot(t.cx - this._pos.x, t.cz - this._pos.z) < 210 + 120 * this.stones;
    t.group.add(g);
    t.stones = g;
  }

  // Real buildings standing on this tile (roof colours from its photo).
  *_buildings(t, pixels, P) {
    if (!this.bmats) return;
    const list = this.field.geo.buildingsIn(t.i, t.j);
    if (!list || !list.length) return;
    try {
      const { group, mask } = yield* buildTileBuildings(list, this.field, this.bmats, { cx: t.cx, cz: t.cz, x0: t.x0, z0: t.z0, S: this.size, pixels, P, shadows: this.casts && t.dRoad < 250 });
      group.traverse((o) => {
        o.layers.set(LAYER_TALL);
        if (o.isMesh && !o.isInstancedMesh) shapeOnceSent(o.geometry);
      });
      t.group.add(group);
      t.bmask = mask;
      // (those that are built: buildings.js leaves out the ones on the road)
      const f = this.field, info = {}, off = (x, z) => f.routeDistance(x, z) > 40 || (f.height(x, z, info), info.d >= 4);
      const built = (b) => {
        let ok = b.pts.length >= 6 && off(b.cx, b.cz);
        for (let k = 0; ok && k < b.pts.length; k += 2) ok = off(b.pts[k], b.pts[k + 1]);
        return ok;
      };
      t.houses = [];
      for (let q = 0; q < list.length; q++) {
        if (q % 8 === 0) yield;
        const b = list[q];
        if (built(b) && !b.out) t.houses.push([b.pts, Math.max(2.6, b.wall > 0 ? b.wall : b.use === 'X' ? 3 : 6.5) + 1.2, b]);
        if (b.steps) t.houses.push([b.steps, 0.8]);
      }
    } catch (e) {
      console.warn('buildings', e);
    }
  }

  // The hedges, the walls and the gates of the gardens (street.js).
  *_street(t) {
    // (without a photo: not planned yet)
    if (!t.yards && !t.photo && t.dRoad < 45 && this.bmats) t.yards = yield* streetPlan(this.field, t, this.size);
    // (no garden here: what lies along the houses all the same)
    if (!t.yards && t.dRoad < 45 && t.houses && t.houses.length) t.yards = { fronts: [], sides: [], bare: [] };
    if (!t.yards) return;
    const { solid, cut, marks, posts, trees, cars } = yield* streetBuild(t.yards, this.field, t, this.size);
    t.yards = null;
    t.planted = trees;
    t.posts = posts;
    t.street = [];
    const along = alongRoad(this.field, t.cx, t.cz, this.size);
    for (const s of [solid, cut]) {
      const g = yield* s.geometry(along);
      if (!g) continue;
      const m = new THREE.Mesh(shapeOnceSent(g), streetMaterial());
      m.receiveShadow = this.shadows;
      m.castShadow = this.shadows && s === solid;
      streetShadow(m, t.cx, t.cz, this.size, s === solid);
      m.layers.set(LAYER_TALL);
      t.group.add(m);
      t.street.push(m);
    }
    // (the cars: what gives their shadow is here, they are drawn all together)
    if (cars.length) {
      yield;
      const parked = parkCars(cars, drawnGround(this.field)), shade = this.casts ? carShade(parked, t.cx, t.cz, streetMaterial()) : null;
      this.cars.addTile(t, parked);
      if (shade) t.group.add(shade);
    }
    if (t.houses) t.houses.push(...marks);
  }

  // No trees nor grass in the rivers and lakes: their outlines (2 m wider)
  // join the buildings in the tile's mask.
  // (a job, like the others)
  *_water(t) {
    const geo = this.field.geo;
    if (!geo || !geo.water || !geo.water.length) return;
    const S = this.size, x0 = t.x0, z0 = t.z0;
    if (t.beds) {
      const mask = t.bmask || (t.bmask = new Uint8Array(S * S)), sp = S / this.segs;
      for (const q of t.beds) {
        for (let m = 0; m < sp; m++) {
          for (let l = 0; l < sp; l++) {
            const k = (Math.round(((m + 0.5) / sp) * q.F) + 1) * (q.F + 3) + Math.round(((l + 0.5) / sp) * q.F) + 1;
            if (q.B[k] + Math.abs(q.C[k]) > 0.12) mask[(q.b * sp + m) * S + q.a * sp + l] = 1;
          }
        }
      }
      t.beds = null;
    }
    const xs = [];
    for (const w of geo.water) {
      const bb = waterBox(w);
      if (bb[2] < x0 - 2 || bb[0] > x0 + S + 2 || bb[3] < z0 - 2 || bb[1] > z0 + S + 2) continue;
      yield;
      const mask = t.bmask || (t.bmask = new Uint8Array(S * S));
      // (2 m of bank on each side: a line counts for the rows around it)
      for (let k = Math.max(-2, Math.floor(bb[1] - z0) - 1); k <= Math.min(S + 1, Math.ceil(bb[3] - z0)); k++) {
        crossings(w.pts, z0 + k + 0.5, xs);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          const c0 = Math.max(0, Math.floor(xs[q] - x0 - 2)), c1 = Math.min(S - 1, Math.ceil(xs[q + 1] - x0 + 2));
          if (c0 <= c1) for (const r of [k - 2, k, k + 2]) if (r >= 0 && r < S) mask.fill(1, r * S + c0, r * S + c1 + 1);
        }
      }
    }
  }

  // Trees: where the photo shows forest (crowns and their shadows), as
  // dense as a real forest next to the road; otherwise procedural.
  *_trees(t, pixels, C) {
    if (this.treeDensity <= 0) return;
    const f = this.field;
    const { i, j, x0, z0, cx, cz, group } = t;
    const rnd = mulberry32((i * 73856093) ^ (j * 19349663) ^ 0x5bd1e995);
    const S = this.size;
    // a real forest has a tree every 5–6 m: full density next to the road,
    // less further away. One place per cell of a grid (no holes, no heaps),
    // the one of a few that looks most like trees in the photo: hedges and
    // lone trees, a few metres wide, are found as well.
    const cell = (t.dRoad < 150 ? 5 : t.dRoad < 500 ? 6.6 : t.dRoad < 900 ? 8.4 : 10) / Math.sqrt(this.treeDensity), side = Math.max(1, Math.round(S / cell));
    const cand = pixels ? side * side : Math.round(120 * this.treeDensity), tries = t.dRoad < 150 ? 2 : 4;
    const step = pixels ? Math.max(1, Math.round((1.5 * C) / S)) : 0;
    const kinds = this.trees.kinds;
    const list = [], single = []; // (see treepool.js)
    const shrubs = kinds.flatMap((k, i) => (k.group === 'shrub' ? [i] : []));
    const info = {}, marks = [];
    const tint = new THREE.Color(), OAK = kinds.findIndex((k) => k.name === 'oak');
    // no wood around, in the photo
    const lonely = (x, z) => {
      if (OAK < 0) return false;
      let n = 0;
      for (const [a, b] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) {
        const u = x + a - x0, w = z + b - z0;
        n += u < 0 || w < 0 || u >= S || w >= S ? 0.12 : forestScore(pixels, C, ((u / S) * C) | 0, ((w / S) * C) | 0, step);
      }
      return n < 0.3;
    };
    for (let k = 0; k < cand; k++) {
      if (k % 48 === 47) yield;
      let x = x0 + rnd() * S, z = z0 + rnd() * S;
      const r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd(), r7 = rnd();
      let pr = 0, pg = 0, pb = 0;
      if (pixels) {
        let best = -1, px = 0, py = 0;
        for (let q = 0; q < tries && best < 0.99; q++) {
          const u = (((k % side) + 0.08 + 0.84 * rnd()) / side) * S, v = ((((k / side) | 0) + 0.08 + 0.84 * rnd()) / side) * S;
          const a = Math.min(C - 1, (u / S) * C) | 0, b = Math.min(C - 1, (v / S) * C) | 0, sc = forestScore(pixels, C, a, b, step);
          if (sc <= best) continue;
          best = sc;
          px = a;
          py = b;
          x = x0 + u;
          z = z0 + v;
        }
        if (r1 > best) continue;
        const o = (py * C + px) * 4;
        pr = pixels[o];
        pg = pixels[o + 1];
        pb = pixels[o + 2];
        if (t.sown && t.sown(x, z)) continue;
      } else {
        const forest = f.noise.fbm(x / 650, z / 650, 2);
        if (forest < -0.15 && r1 > 0.08) continue;
        if (forest < 0.1 && r1 > 0.45) continue;
        if (t.land && this.fields.sown(x, z)) continue;
      }
      if (t.bmask && t.bmask[Math.min(S - 1, (z - z0) | 0) * S + Math.min(S - 1, (x - x0) | 0)]) continue;
      const h = f.height(x, z, info);
      if (info.d < 24 && f.cuts && f.cuts.inside(x, z)) continue; // (rock)
      // (young ones and old ones; those of a kind stand together, by groups of 50 to
      // 100 m, as they sow themselves; more birches higher up)
      // (from 40 m of the road on, by whole stands, and of one age: see stands.js)
      const far = smoothstep(30, 90, info.d), tone = far * toneAt(f.noise, x, z);
      const sc = (0.62 + 0.82 * r3 ** 1.2) * (1 - 0.13 * tone), sy = Math.min(1.6, sc * (0.82 + r5 * 0.42));
      const firs = f.noise.fbm(x / 170 + 9.3, z / 170, 2), pale = f.noise.fbm(x / 120, z / 120 + 5.1, 2);
      const p6 = (h > 1300 ? 0.92 : h > 800 ? 0.72 : 0.3) + 0.8 * firs, p7 = (h > 900 ? 0.42 : 0.5) + 0.9 * pale;
      let v = (r6 < p6 + (firsAt(f.noise, x, z, h) - p6) * far ? 0 : 2) + (r7 < p7 + (firstAt(f.noise, x, z, h) - p7) * far ? 0 : 1);
      // the trunk stays off the road, and so do the leaves that hang low (out
      // of the way of the camera beside the rider: roadGap in trees3d.js);
      // where it has no room, and here and there under the trees, a shrub
      const gap = (k, a = sc, b = sy) => (this.trees.roadGap ? this.trees.roadGap(k, a, b) : ROAD_HALF + 2.5 + kinds[k].width * 0.36 * a);
      const tight = info.d < gap(v);
      if (tight || (shrubs.length && info.d < 60 && r7 * 7.3 % 1 < (info.d < 26 ? 0.15 : 0.12))) {
        if (!shrubs.length || (tight && r5 < 0.35)) continue;
        v = shrubs[(r6 * 5.7) % 1 < (h > 1300 ? 0.2 : 0.6) ? 0 : 1];
        if (info.d < gap(v)) continue;
      }
      // (in the open, away from the others: broad and round, on a thick trunk)
      let wide = sc, tall = sy;
      if (pixels && !tight && kinds[v].group !== 'shrub' && r6 * 3.7 % 1 < 0.85 && h < 1300 && info.d < 900 && lonely(x, z)) {
        const w = 0.88 + 0.36 * r3, k = info.d > gap(OAK, w, 0.72 * w) ? OAK : -1;
        if (k >= 0) {
          v = k;
          wide = w;
          tall = 0.72 * w;
        }
      }
      if (kinds[v + SIDES] && (r4 * 17.3) % 1 < 0.5) v += SIDES; // (seen from its other side)
      if (h > f.treeLine + (r2 - 0.5) * 120) continue;
      const bush = kinds[v].group === 'shrub', crown = kinds[v].width * 0.5 * wide, alone = tall < 0.75 * wide;
      list.push(x - cx, h + (t.lift ? t.lift(x, z) : 0) - (bush ? 0.12 : 0.18), z - cz, r4 > 0.5 ? -wide : wide, tall);
      // what lies under it: dead leaves, bare soil at its foot, its shade
      if (info.d < UNDER) marks.push({ x, z, r4, bush, crown, alone, foot: 0.5 + 0.5 * r2 + (alone ? 0.7 : 0), cone: kinds[v].group === 'conifer', high: kinds[v].height * tall * (alone ? 1.2 : 1), k: 1 - Math.max(0, (info.d - UNDER + 35) / 35) });
      // colour: a little of the photo's own colour, so that the trees blend
      // with the forest seen from afar
      const l = (0.74 + rnd() * 0.4) * (1 + 0.27 * tone);
      tint.setRGB(l * (0.92 + rnd() * 0.17) * (1 + 0.07 * tone), l, l * (0.9 + rnd() * 0.14) * (1 - 0.06 * tone));
      // (one conifer in a hundred has dried up where it stands)
      if (kinds[v].group === 'conifer' && r2 * 31.7 % 1 < 0.01 && info.d > 14) tint.setRGB(1.3, 0.86, 1.15);
      if (pixels) {
        const ref = kinds[v].ref;
        const k2 = (c, r) => Math.max(0.6, Math.min(1.45, Math.pow((c + 6) / (r + 6), 1.6)));
        tint.r *= 0.55 + 0.45 * k2(pr, ref[0]);
        tint.g *= 0.55 + 0.45 * k2(pg, ref[1]);
        tint.b *= 0.55 + 0.45 * k2(pb, ref[2]);
      }
      list.push(look(v, tint.r, tint.g, tint.b));
      if (!pixels && !bush && OAK >= 0 && this.trees.roadGap && h < 1300) single.push([list.length - TREE, info.d < UNDER ? marks[marks.length - 1] : null, info.d, r3, r6 * 3.7 % 1]);
    }
    // (the same in the invented land: those that have no other within 9 m)
    for (const [o, mark, d, r3, r] of single) {
      const w = 0.88 + 0.36 * r3, tall = 0.72 * w;
      if (r > 0.85 || d < this.trees.roadGap(OAK, w, tall)) continue;
      if (single.some(([q]) => q !== o && (list[q] - list[o]) ** 2 + (list[q + 2] - list[o + 2]) ** 2 < 81)) continue;
      const v = OAK + (kindOf(list[o + 5]) >= SIDES ? SIDES : 0);
      list[o + 3] = list[o + 3] < 0 ? -w : w;
      list[o + 4] = tall;
      list[o + 5] += v - kindOf(list[o + 5]);
      if (mark) Object.assign(mark, { crown: kinds[v].width * 0.5 * w, alone: true, foot: mark.foot + 0.7, cone: false, high: kinds[v].height * tall * 1.2 });
    }
    // (and those of the gardens and of the squares, see street.js)
    for (const [x, z, kind, sc, r] of t.planted || []) {
      const v = kinds[kind + SIDES] && (r * 17.3) % 1 < 0.5 ? kind + SIDES : kind;
      const h = f.height(x, z, info), crown = kinds[v] ? kinds[v].width * 0.5 * sc : 0;
      if (!crown || info.d < ROAD_HALF + 0.6 + crown) continue;
      list.push(x - cx, h + (t.lift ? t.lift(x, z) : 0) - 0.18, z - cz, r > 0.5 ? -sc : sc, sc * (0.9 + r * 0.25), look(v, 1, 1, 1));
      marks.push({ x, z, r4: r, bush: false, crown, foot: 0.6, cone: kinds[v].group === 'conifer', high: kinds[v].height * sc, k: 1 });
    }
    yield;
    if (this.animals) t.trunks = list; // (no animal in a tree)
    const trees = dressed(packTrees(list, cx, cz, S, this.casts && t.dRoad < 250));
    yield;
    if (this.crowd) {
      this.crowd.addTile(t, trees);
      this.near.addTile(t, trees);
    } else if (trees.n) this._painted(group, trees);
    // its ground, and the one of the tiles beside it as far as they reach:
    // nothing is cut at a border
    t.marks = marks;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const o = a || b ? this.tiles.get(this._key(i + a, j + b)) : t;
      if (!o || !o.marks) continue;
      yield* this._under(o, t, t);
      if (o !== t) yield* this._under(t, o, t);
    }
  }

  // What the plants of a tile do to the ground of another (or its own): always its own
  // first, then the eight around in the same order, whichever is ready first. (Leaves do
  // not fall where a house lies: the other way round, it would be another ground.)
  // by: the tile that is being dressed
  *_under(from, to, by) {
    const key = this._key(from.i, from.j);
    if (!to.cover || !to.cover.d || (to.fed || (to.fed = new Map())).has(key)) return;
    // (only its lists: it may be gone when its turn comes)
    to.fed.set(key, { posts: from.posts, houses: from.houses, marks: from.marks });
    if (to.feeding && !to.feeding.disposed) return; // (that one takes it too)
    to.feeding = by;
    for (let q; (q = to.painted || 0) < 9; ) {
      // (0: its own; then row by row)
      const k = q ? (q <= 4 ? q - 1 : q) : 4, at = this._key(to.i + (k % 3) - 1, to.j + ((k / 3) | 0) - 1), next = to.fed.get(at);
      if (!next) break;
      yield* this._feed(next, to, !q);
      to.fed.set(at, null);
    }
    to.feeding = null;
  }

  *_feed(from, to, own) {
    const c = to.cover, S = this.size;
    let n = 0;
    // (the low quality: no pass of the picture darkens what touches the ground)
    const close = this.shadows ? 0 : 255;
    if (close) for (const [x, z, r] of from.posts || []) if (spotShade(c, x, z, r, close * 0.8)) n++;
    for (const [pts, high, b0] of from.houses || []) {
      let a = Infinity, b = -Infinity, e = Infinity, g = -Infinity;
      for (let q = 0; q < pts.length; q += 2) {
        a = Math.min(a, pts[q]);
        b = Math.max(b, pts[q]);
        e = Math.min(e, pts[q + 1]);
        g = Math.max(g, pts[q + 1]);
      }
      const R = high * 1.5;
      if (b < to.x0 - R || a > to.x0 + S + R || g < to.z0 - R || e > to.z0 + S + R) continue;
      c.house(pts, high, !this.casts, b0);
      footShade(c, pts, high, close);
      n++;
      yield;
    }
    for (const p of from.marks) {
      const R = Math.max(p.crown * 1.3 + 1, this.casts ? 0 : p.high * 1.5 + p.crown);
      if (p.x < to.x0 - R || p.x > to.x0 + S + R || p.z < to.z0 - R || p.z > to.z0 + S + R) continue;
      const { x, z, crown, k } = p;
      c.plant(x, z, p.bush ? { crown, litter: 0.4 * k, foot: crown * 0.7, soil: 0.75 * k, shade: (this.casts ? 0.75 : 0.9) * k } : { crown: crown * 0.95, litter: (p.alone ? 0.12 : 0.36) * k, foot: p.foot, soil: 0.9 * k, shade: (p.alone ? 0.55 : 0.22) * k });
      if (close && !p.bush) spotShade(c, x, z, 0.3, close);
      if (!this.casts) c.cast(x, z, { crown: crown * 0.92, lo: p.bush ? 0 : p.high * (p.cone ? 0.1 : 0.28), hi: p.high * 0.97, cone: p.cone, k: 0.92 * k });
      if (++n % 12 === 0) yield;
    }
    // (the blocks under the arches, see props.js: nothing grows through them)
    const R1 = this.field.route, side1 = ROAD_HALF + 1.65;
    for (const i of [0, R1.n - 1]) for (const e of [-side1, side1]) if (c.clear(R1.x[i] - R1.tz[i] * e, R1.z[i] + R1.tx[i] * e, 1.5)) n++;
    // (1 MB for the graphics card: not each time)
    if (n) to.stale = true;
    to.painted = (to.painted || 0) + 1;
    if (to.stale && (own || to.painted % 3 === 0)) {
      to.stale = false;
      c.tex.needsUpdate = true;
    }
    // (its own plants and those of the eight tiles around: nothing more comes)
    if (to.painted === 9) {
      c.across = null;
      if (c.done) c.done();
    }
  }

  // The painted trees, when the others could not be read: an object for each
  // kind.
  _painted(group, { n, data, cast }) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    this.trees.geos.forEach((g, v) => {
      const mine = Array.from({ length: n }, (_, i) => i * TREE).filter((o) => kindOf(data[o + 5]) === v);
      if (!mine.length) return;
      const im = new THREE.InstancedMesh(g, this.trees.material, mine.length);
      im.customDepthMaterial = this.trees.depth;
      mine.forEach((o, i) => {
        s.set(Math.abs(data[o + 3]), data[o + 4], Math.abs(data[o + 3]));
        im.setMatrixAt(i, m.compose(p.set(data[o], data[o + 1], data[o + 2]), q.setFromAxisAngle(up, i * 2.4), s));
        im.setColorAt(i, tintOf(data[o + 5], c));
      });
      im.computeBoundingSphere();
      im.castShadow = cast;
      im.layers.set(LAYER_TALL);
      group.add(im);
    });
  }

  _dispose(t) {
    t.disposed = true;
    if (this.near) this.near.removeTile(t);
    if (this.crowd) this.crowd.removeTile(t);
    this.cars.removeTile(t);
    if (this.animals) this.animals.removeTile(t);
    if (t.ctl) t.ctl.abort();
    this.group.remove(t.group);
    t.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh) o.geometry.dispose();
    });
    if (t.photo) {
      const { map } = t.photo;
      if (this.materialFar.map === map) this.materialFar.map = this.blank.map;
      map.dispose();
      t.photo.dispose();
    }
    if (t.plain) t.plain.dispose();
    if (t.land) t.land.dispose();
    if (t.cover) t.cover.dispose();
    if (t.ways) t.ways.material.dispose();
    if (t.roadTex) {
      t.roadTex.tex.dispose();
      t.roadTex.uv.dispose();
    }
  }

  get loadedCount() {
    return this.tiles.size;
  }

  // Taken apart one tile after the other (see World.release).
  *ending() {
    this.slices.clear();
    this.drapeQueue.length = 0;
    for (const [key, t] of [...this.tiles]) {
      this._dispose(t);
      this.tiles.delete(key);
      yield;
    }
    this.scene.remove(this.group);
    this.far.dispose();
    if (this.mid) this.mid.dispose();
    this.material.dispose();
    this.materialFar.dispose();
    if (this.first) this.first.dispose();
    if (this.blank) this.blank.map.dispose();
    if (this.near) {
      this.scene.remove(this.near.group, this.crowd.group);
      this.near.dispose();
      this.crowd.dispose();
    }
    this.scene.remove(this.cars.mesh);
    this.cars.dispose();
    this.trees.dispose();
    if (this.grass) disposeGrass(this.grass);
    this.detail.dispose();
    if (this.bmats) disposeBuildingMaterials(this.bmats);
    disposeStreet();
    if (this.photos) this.photos.dispose();
  }
}
