// Real relief and aerial / satellite photos around a route: which map tiles
// to download, and use of the cached tiles (elevation, photos draped on the
// terrain). Tiles are standard web-mercator z/x/y tiles. Elevation tiles use
// the Terrarium encoding: metres = R * 256 + G + B / 256 - 32768.
import { api } from '../api.js';
import { perf } from '../perf/perf.js';
import { atOnce, turn } from './slices.js';

const DEG = Math.PI / 180;

// Elevation: detailed tiles along the road, coarse ones for the horizon.
// (the relief and the photos are used from that share of their tiles on)
export const RELIEF_PART = 0.97, PHOTO_PART = 0.8;
export const DEM_LEVELS = [
  { z: 13, radius: 1800 },
  { z: 12, radius: 8000 }, // the mountains around: 27 m grid
  { z: 10, radius: 22000 },
];

// Photos: the most detailed level only next to the road (20 cm per pixel for
// the IGN photos, seen from the saddle), then the slopes on either side, the
// hillsides and the horizon. `hd` levels are optional.
export const IMAGERY = {
  ign: {
    id: 'ign',
    name: 'Photos aériennes IGN (France)',
    levels: [
      { z: 19, radius: 30, hd: true },
      { z: 17, radius: 450, hd: true },
      { z: 15, radius: 1600 },
      { z: 14, radius: 8000, mid: true }, // the mountains around (7 m per pixel)
      { z: 12, radius: 22000 },
    ],
    credit: 'Photos aériennes : © IGN – BD ORTHO®, Licence Ouverte Etalab',
  },
  s2: {
    id: 's2',
    name: 'Sentinel-2 cloudless (EOX)',
    levels: [
      { z: 14, radius: 1600 },
      { z: 13, radius: 8000, mid: true },
      { z: 11, radius: 22000 },
    ],
    credit: 'Imagerie : Sentinel-2 cloudless par EOX IT Services GmbH (contient des données Copernicus Sentinel modifiées 2016)',
  },
  custom: {
    id: 'custom',
    name: 'Source personnalisée',
    levels: [
      { z: 19, radius: 30, hd: true },
      { z: 17, radius: 450, hd: true },
      { z: 15, radius: 1600 },
      { z: 14, radius: 8000, mid: true }, // the mountains around (7 m per pixel)
      { z: 12, radius: 22000 },
    ],
    credit: '',
  },
};

// Buildings and place names (IGN BD TOPO, France): zoom-14 tiles along the road.
export const VEC = { z: 14, radius: 450 };

export const CREDITS = {
  dem: 'Relief : Terrain Tiles (Mapzen, AWS Open Data) – SRTM, EU-DEM (Copernicus), GMTED, ETOPO1 et autres sources ouvertes',
  vec: 'Bâtiments, rivières et noms de lieux : © IGN – BD TOPO®, Licence Ouverte Etalab',
  img: `${IMAGERY.ign.credit} · ${IMAGERY.s2.credit}`,
};

export function mercator(lat, lon, z) {
  const n = 2 ** z;
  const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * DEG);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

// Metropolitan France and Corsica (IGN aerial photos).
function inFrance(route) {
  const step = Math.max(1, Math.floor(route.n / 60));
  for (let i = 0; i < route.n; i += step) {
    const [lat, lon] = route.latLon(route.x[i], route.z[i]);
    if (lat < 41.3 || lat > 51.15 || lon < -5.2 || lon > 9.6) return false;
  }
  return true;
}

// Which photos for this route: the rider's choice in Réglages, or IGN in
// France and Sentinel-2 elsewhere.
export function imagerySource(route, settings) {
  const t = (settings && settings.terrain) || {};
  if (t.imageryUrl) return 'custom';
  if (t.imagery === 'ign' || t.imagery === 's2') return t.imagery;
  return inFrance(route) ? 'ign' : 's2';
}

// Tiles of zoom z within `radius` metres of the route.
export function tilesAround(route, z, radius) {
  const n = 2 ** z;
  const set = new Set();
  const out = [];
  const step = Math.max(1, Math.floor(Math.min(radius / 2, 2000) / route.ds));
  for (let i = 0; i < route.n; i += step) addAround(i);
  addAround(route.n - 1);
  function addAround(i) {
    const [lat, lon] = route.latLon(route.x[i], route.z[i]);
    const dLat = radius / 111320, dLon = radius / (111320 * Math.max(0.05, Math.cos(lat * DEG)));
    const a = mercator(lat + dLat, lon - dLon, z), b = mercator(lat - dLat, lon + dLon, z);
    for (let x = Math.floor(a.x); x <= Math.floor(b.x); x++) {
      for (let y = Math.floor(a.y); y <= Math.floor(b.y); y++) {
        const xx = ((x % n) + n) % n;
        if (y < 0 || y >= n) continue;
        const k = xx * n + y;
        if (set.has(k)) continue;
        set.add(k);
        out.push({ z, x: xx, y });
      }
    }
  }
  return out;
}

function imgLevels(src, hd) {
  return IMAGERY[src].levels.filter((L) => hd || !L.hd);
}

// Every tile of a route: elevation, then photos (source, high definition),
// then buildings and place names (with the IGN photos, in France).
export function routeTiles(route, { imagery = true, source = 's2', hd = true, vector = null } = {}) {
  const list = [];
  for (const L of DEM_LEVELS) for (const t of tilesAround(route, L.z, L.radius)) list.push({ s: 'dem', ...t });
  if (imagery) for (const L of imgLevels(source, hd)) for (const t of tilesAround(route, L.z, L.radius)) list.push({ s: source, ...t });
  if (vector ?? (imagery && source === 'ign')) for (const t of tilesAround(route, VEC.z, VEC.radius)) list.push({ s: 'vec', ...t });
  return list;
}

// ---------------------------------------------------------------- decode ---
async function bitmapOf(bytes) {
  return createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

function pixelsOf(bmp) {
  const w = bmp.width, h = bmp.height;
  let ctx;
  if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  else {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    ctx = c.getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(bmp, 0, 0);
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

function terrarium(img) {
  const { w, h, data } = img;
  const out = new Float32Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const e = data[p] * 256 + data[p + 1] + data[p + 2] / 256 - 32768;
    out[i] = e < -2 ? -2 : e; // no water rendering: the sea stays at sea level
  }
  return out;
}

// --------------------------------------------------------- pixel levels ---
// A zoom level kept in memory as pixels (elevation, or coarse photo colours).
class PixelLevel {
  constructor(z) {
    this.z = z;
    this.n = 2 ** z;
    this.w = 0;
    this.tiles = new Map();
    this._k = -1;
    this._t = null;
  }
  set(x, y, w, data) {
    if (!this.w) this.w = w;
    if (w !== this.w) return;
    this.tiles.set(x * this.n + y, data);
  }
  // Its tiles between these latitudes and longitudes only (for a thread beside the page).
  within(north, west, south, east) {
    const a = mercator(north, west, this.z), b = mercator(south, east, this.z), tiles = new Map(), m = 1 / (this.w || 1);
    for (let x = Math.floor(a.x - m); x <= Math.floor(b.x + m); x++) for (let y = Math.floor(a.y - m); y <= Math.floor(b.y + m); y++) {
      const t = this.tiles.get(x * this.n + y);
      if (t) tiles.set(x * this.n + y, t);
    }
    return { z: this.z, n: this.n, w: this.w, tiles };
  }
  _tile(tx, ty) {
    const k = tx * this.n + ty;
    if (k !== this._k) {
      this._k = k;
      this._t = this.tiles.get(k) || null;
    }
    return this._t;
  }
  // bilinear elevation, NaN outside the tiles
  elev(lat, lon) {
    const W = this.w;
    if (!W) return NaN;
    const m = mercator(lat, lon, this.z);
    const gx = m.x * W - 0.5, gy = m.y * W - 0.5;
    const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const a = this._px(ix, iy), b = this._px(ix + 1, iy), c = this._px(ix, iy + 1), d = this._px(ix + 1, iy + 1);
    const top = a + (b - a) * fx, bot = c + (d - c) * fx;
    return top + (bot - top) * fy;
  }
  _px(ix, iy) {
    const W = this.w;
    const tx = Math.floor(ix / W), ty = Math.floor(iy / W);
    const t = this._tile(tx, ty);
    return t ? t[(iy - ty * W) * W + (ix - tx * W)] : NaN;
  }
  // nearest sRGB colour (0–255) into out[0..2]; false outside the tiles
  rgb(lat, lon, out) {
    const W = this.w;
    if (!W) return false;
    const m = mercator(lat, lon, this.z);
    const px = Math.floor(m.x * W), py = Math.floor(m.y * W);
    const tx = Math.floor(px / W), ty = Math.floor(py / W);
    const t = this._tile(tx, ty);
    if (!t) return false;
    const o = ((py - ty * W) * W + (px - tx * W)) * 4;
    out[0] = t[o];
    out[1] = t[o + 1];
    out[2] = t[o + 2];
    return true;
  }
}

// ------------------------------------------------------------- GeoData ---
import { lanesOf } from './lanes.js';
// (told: the tile has the number of its lanes)
const roadOf = ([, code, w]) => {
  const lanes = lanesOf(code);
  return { kind: code % 10, width: lanes > 2 ? Math.max(w / 10, 2.9 * lanes) : w / 10, lanes, told: code > 9 };
};
export class GeoData {
  constructor(route) {
    this.route = route;
    this.dem = DEM_LEVELS.map((L) => new PixelLevel(L.z));
    this.hasDem = false;
    this.hasImg = false;
    this.source = null;
    this.photo = []; // photo levels, coarse first: { z, have:Set, bitmaps:Map, pending:Map }
    this.coarse = null; // PixelLevel of the coarsest photos (vertex colours, horizon)
    this._lru = [];
    this._old = []; // (off the list: to be closed)
    this._drawing = 0;
    this.buildings = new Map(); // "i,j" (250 m cells) -> [{ pts, wall, roof, use, nat, cx, cz }]
    this.nBuildings = 0;
    this.places = []; // { x, z, name, kind: 'lieu' | 'col', imp }
    this.water = []; // { kind: 'l' (lake) | 'r' (river), pts: Float32Array x,z }
    this._waterIds = new Set();
    this.roads = []; // { kind (see main/vectiles.js), width (m), level, pts: Float32Array x,z }
    this._roadIds = new Map(); // (id -> road)
    this.parcels = []; // { crop (a letter, see main/vectiles.js), pts: Float32Array x,z }
  }
  // IGN BD TOPO tile (see main/vectiles.js) -> local coordinates
  addVec(d) {
    if (!d || !(d.v >= 1 && d.v <= 4)) return; // (4: with the lanes of the roads)
    if (d.v < 2) this.vecOld = (this.vecOld || 0) + 1; // without the roads: an update brings them
    const r = this.route;
    const [w, nth] = d.o;
    const X = (lon) => (lon - r.lon0) * r.kx, Z = (lat) => -(lat - r.lat0) * r.kz;
    for (const b of d.b || []) {
      const m = (b.length - 4) >> 1;
      if (m < 3) continue;
      const pts = new Float32Array(m * 2);
      let cx = 0, cz = 0;
      for (let k = 0; k < m; k++) {
        const x = X(w + b[4 + k * 2] / 1e6), z = Z(nth - b[5 + k * 2] / 1e6);
        pts[k * 2] = x;
        pts[k * 2 + 1] = z;
        cx += x;
        cz += z;
      }
      cx /= m;
      cz /= m;
      const key = Math.floor(cx / 250) + ',' + Math.floor(cz / 250);
      let cell = this.buildings.get(key);
      if (!cell) this.buildings.set(key, (cell = []));
      cell.push({ pts, wall: b[0], roof: b[1], use: b[2], nat: b[3], cx, cz });
      this.nBuildings++;
    }
    for (const wt of d.w || []) {
      if (wt[0] && this._waterIds.has(wt[0])) continue;
      this._waterIds.add(wt[0]);
      const m = (wt.length - 2) >> 1;
      if (m < 3) continue;
      const pts = new Float32Array(m * 2);
      for (let k = 0; k < m; k++) {
        pts[k * 2] = X(w + wt[2 + k * 2] / 1e6);
        pts[k * 2 + 1] = Z(nth - wt[3 + k * 2] / 1e6);
      }
      // (the map has the glaciers among its rivers: they are snow, not water)
      const up = Array.from({ length: 9 }, (_, k) => this.elevation(pts[((k * m) / 9 | 0) * 2], pts[((k * m) / 9 | 0) * 2 + 1]) || 0).sort((a, b) => a - b);
      if (wt[1] === 'r' && up[4] > 2300) continue;
      this.water.push({ kind: wt[1], pts });
      this._wg = null;
    }
    for (const rd of d.r || []) {
      // (the same road in two tiles, one of them of before the lanes: those of the other,
      // whichever of the two comes first)
      const had = rd[0] && this._roadIds.get(rd[0]);
      if (had) {
        if (!had.told && rd[1] > 9) Object.assign(had, roadOf(rd));
        continue;
      }
      const m = (rd.length - 4) >> 1;
      if (m < 2) continue;
      const pts = new Float32Array(m * 2);
      for (let k = 0; k < m; k++) {
        pts[k * 2] = X(w + rd[4 + k * 2] / 1e6);
        pts[k * 2 + 1] = Z(nth - rd[5 + k * 2] / 1e6);
      }
      const road = { ...roadOf(rd), level: rd[3], pts };
      if (rd[0]) this._roadIds.set(rd[0], road);
      this.roads.push(road);
    }
    for (const f of d.f || []) {
      const pts = new Float32Array(f.length - 1);
      for (let k = 1; k + 1 < f.length; k += 2) {
        pts[k - 1] = X(w + f[k] / 1e6);
        pts[k] = Z(nth - f[k + 1] / 1e6);
      }
      if (pts.length >= 6) this.parcels.push({ crop: f[0], pts });
    }
    for (const [name, lat, lon, imp] of d.n || []) this.places.push({ x: X(lon), z: Z(lat), name, kind: 'lieu', imp });
    for (const [name, lat, lon] of d.c || []) this.places.push({ x: X(lon), z: Z(lat), name, kind: 'col', imp: 1 });
  }
  // 0..1: how much (x, z) is water (rivers, lakes), softened over ~20 m,
  // so the terrain can lie flat under them.
  // (its grid is made before that, a little at a time, see slices.js)
  *readyWater() {
    if (this.water.length && !this._wg) this._wg = yield* waterGrid(this.water, 10);
  }

  waterAt(x, z) {
    if (!this.water.length) return 0;
    if (!this._wg) this._wg = atOnce(waterGrid(this.water, 10));
    const g = this._wg;
    const fx = (x - g.x0) / g.cs - 0.5, fz = (z - g.z0) / g.cs - 0.5;
    if (!(fx >= 0 && fz >= 0 && fx < g.nx - 1 && fz < g.nz - 1)) return 0;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * g.nx + i;
    const a = g.v[o], b = g.v[o + 1], c = g.v[o + g.nx], d = g.v[o + g.nx + 1];
    return ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) / WET;
  }

  buildingsIn(i, j) {
    return this.buildings.get(i + ',' + j) || null;
  }
  // elevation at a latitude / longitude, from the most detailed tiles
  elevationLL(lat, lon) {
    for (const L of this.dem) {
      const e = L.elev(lat, lon);
      if (!Number.isNaN(e)) return e;
    }
    return null;
  }
  latLon(x, z) {
    const r = this.route;
    return [r.lat0 - z / r.kz, r.lon0 + x / r.kx];
  }
  // world coordinates (x east, z south, metres) of the route frame
  elevation(x, z) {
    const [lat, lon] = this.latLon(x, z);
    return this.elevationLL(lat, lon);
  }
  // coarse photo colour (sRGB 0–255), for the vertex colours
  color(x, z, out) {
    if (!this.coarse) return false;
    const [lat, lon] = this.latLon(x, z);
    return this.coarse.rgb(lat, lon, out);
  }

  // Decoded photo tile (ImageBitmap), loaded on demand and kept in a small LRU.
  async bitmap(L, x, y) {
    const k = x * 2 ** L.z + y;
    if (!L.have.has(k)) return null;
    const hit = L.bitmaps.get(k);
    if (hit) return hit;
    if (L.pending.has(k)) return L.pending.get(k);
    const p = (async () => {
      try {
        const bytes = await this._bytes({ s: this.source, z: L.z, x, y });
        if (!bytes) return null;
        const bmp = await bitmapOf(bytes);
        L.bitmaps.set(k, bmp);
        this._lru.push([L, k]);
        while (this._lru.length > 120) {
          const [l2, k2] = this._lru.shift();
          const b = l2.bitmaps.get(k2);
          l2.bitmaps.delete(k2);
          if (b) this._old.push(b);
        }
        this._sweep();
        return bmp;
      } catch (e) {
        console.warn('photo', L.z, x, y, e);
        return null;
      } finally {
        L.pending.delete(k);
      }
    })();
    L.pending.set(k, p);
    return p;
  }

  // The file of a tile. (All those asked for at the same moment are read in one
  // go, not one after the other.)
  _bytes(t) {
    return new Promise((res, rej) => {
      if (!this._asked) {
        this._asked = [];
        queueMicrotask(async () => {
          const all = this._asked;
          this._asked = null;
          try {
            const got = await api.tiles.read(all.map((a) => a.t));
            // (each one is then decoded: a few at a time)
            for (const [i, a] of all.entries()) {
              a.res(got[i]);
              if (i % 3 === 2) await turn();
            }
          } catch (e) {
            for (const a of all) a.rej(e);
          }
        });
      }
      this._asked.push({ t, res, rej });
    });
  }

  // (a picture taken off the list may still be waiting to be drawn)
  _sweep() {
    if (!this._drawing) for (const b of this._old.splice(0)) b.close && b.close();
  }

  // Draws the photos covering the square [x0, x0+S] x [z0, z0+S] (metres)
  // into a 2D context of C x C pixels, coarse levels first. `maxZ` limits
  // the detail (far terrain). Returns false when nothing was drawn.
  async drawPhotos(...args) {
    this._drawing++;
    try {
      return await this._draw(...args);
    } finally {
      this._drawing--;
      this._sweep();
    }
  }

  async _draw(ctx, C, x0, z0, S, maxZ = 99, signal = null) {
    const [latN, lonW] = this.latLon(x0, z0);
    const [latS, lonE] = this.latLon(x0 + S, z0 + S);
    let drawn = false;
    // (all the levels asked for at once, then drawn one over the other)
    const plan = this.photo.filter((L) => L.z <= maxZ).map((L) => {
      const a = mercator(latN, lonW, L.z), b = mercator(latS, lonE, L.z), jobs = [];
      for (let tx = Math.floor(a.x); tx <= Math.floor(b.x - 1e-9); tx++) {
        for (let ty = Math.floor(a.y); ty <= Math.floor(b.y - 1e-9); ty++) jobs.push([tx, ty, this.bitmap(L, tx, ty)]);
      }
      return [a, b, jobs];
    });
    for (const [a, b, jobs] of plan) {
      const sx = C / (b.x - a.x), sy = C / (b.y - a.y);
      for (const [tx, ty, pb] of jobs) {
        const bmp = await pb;
        if (signal && signal.aborted) return drawn;
        if (!bmp) continue;
        // a hair of overlap hides the seams between tiles
        perf.begin('photo');
        ctx.drawImage(bmp, (tx - a.x) * sx - 0.3, (ty - a.y) * sy - 0.3, sx + 0.6, sy + 0.6);
        perf.end('photo');
        drawn = true;
      }
    }
    return drawn;
  }

  dispose() {
    for (const L of this.photo) {
      for (const b of L.bitmaps.values()) b && b.close && b.close();
      L.bitmaps.clear();
    }
    this._lru.length = 0;
  }
}

// Likelihood (0–1) that a patch of photo is forest: dark, with the grain of
// tree crowns and their shadows (meadows, roads, roofs and water are smooth,
// light, red or blue). `px` is RGBA, C x C; the patch is 5 x 5 samples `step`
// pixels apart around (x, y).
export function forestScore(px, C, x, y, step) {
  let sl = 0, sl2 = 0, sr = 0, sg = 0, sb = 0;
  for (let j = -2; j <= 2; j++) {
    const yy = Math.max(0, Math.min(C - 1, y + j * step));
    for (let i = -2; i <= 2; i++) {
      const xx = Math.max(0, Math.min(C - 1, x + i * step));
      const o = (yy * C + xx) * 4;
      const r = px[o], g = px[o + 1], b = px[o + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      sl += l;
      sl2 += l * l;
      sr += r;
      sg += g;
      sb += b;
    }
  }
  const m = sl / 25, sd = Math.sqrt(Math.max(0, sl2 / 25 - m * m));
  const r = sr / 25, g = sg / 25, b = sb / 25;
  if (b - g > 14 || (b > g && sd < 6) || r > g * 1.12) return 0; // water, roofs, bare soil
  const dark = m < 72 ? 1 : m > 108 ? 0 : (108 - m) / 36;
  const grain = sd < 5 ? 0 : sd > 12 ? 1 : (sd - 5) / 7;
  return dark * grain;
}

// Loads the relief of a route and prepares its photos (loaded on demand while
// riding). Returns null when the relief was not downloaded (or only partly),
// so the 3D stays procedural.
// Reads the files of these tiles, some at a time, the next ones while the page
// works on the last ones. open(bytes): a promise (the pictures are decoded beside
// the page, several together); use(tile, what it gives): one after the other, in
// their order. after(n): so many are done.
const LOT = 24;
async function eachTile(list, what, open, use, after = () => {}) {
  const quiet = (p) => (p.catch(() => {}), p); // (what goes wrong is said when its turn comes)
  const read = async (i) => {
    const part = list.slice(i, i + LOT), bytes = part.length ? await api.tiles.read(part) : [];
    return part.map((t, k) => bytes[k] && [t, quiet(open(bytes[k]))]);
  };
  let at = performance.now();
  for (let i = 0, next = quiet(read(0)); i < list.length; i += LOT) {
    const lot = await next;
    next = quiet(read(i + LOT));
    for (const q of lot) {
      if (!q) continue;
      try {
        use(q[0], await q[1]);
      } catch (e) {
        console.warn(what, q[0], e);
      }
      if (performance.now() - at < 8) continue;
      await turn(); // (the progress bar moves)
      at = performance.now();
    }
    after(Math.min(list.length, i + LOT));
  }
}
const seen = (use) => (t, bmp) => {
  const img = pixelsOf(bmp);
  bmp.close();
  use(t, img);
};

export async function loadGeoData(route, { onProgress, settings } = {}) {
  if (!api.tiles || !route || route.n < 2) return null;
  try {
    const demTiles = routeTiles(route, { imagery: false });
    const nearDem = demTiles.filter((t) => t.z === DEM_LEVELS[0].z);
    const [first] = await api.tiles.read([nearDem[0]]);
    if (!first) return null;
    const geo = new GeoData(route);
    let demNear = 0;
    const source = imagerySource(route, settings);
    const photoTiles = routeTiles(route, { imagery: true, source, vector: false }).filter((t) => t.s === source);
    const coarseZ = IMAGERY[source].levels[IMAGERY[source].levels.length - 1].z;
    const coarseTiles = photoTiles.filter((t) => t.z === coarseZ);
    const total = demTiles.length + coarseTiles.length;
    await eachTile(demTiles, 'relief tile', bitmapOf, seen((t, img) => {
      geo.dem.find((L) => L.z === t.z).set(t.x, t.y, img.w, terrarium(img));
      if (t.z === DEM_LEVELS[0].z) demNear++;
    }), (n) => onProgress && onProgress(n, total));
    geo.hasDem = demNear >= nearDem.length * RELIEF_PART;
    if (!geo.hasDem) return null;

    // photos: which tiles are on the computer
    const have = api.tiles.has ? await api.tiles.has(photoTiles) : (await api.tiles.read(photoTiles)).map((b) => !!b);
    const levels = IMAGERY[source].levels.slice().reverse(); // coarse first
    geo.source = source;
    geo.photo = levels.map((L) => ({ z: L.z, hd: !!L.hd, have: new Set(), bitmaps: new Map(), pending: new Map() }));
    const count = {};
    photoTiles.forEach((t, i) => {
      if (!have[i]) return;
      const L = geo.photo.find((l) => l.z === t.z);
      L.have.add(t.x * 2 ** t.z + t.y);
      count[t.z] = (count[t.z] || 0) + 1;
    });
    const mid = levels.filter((L) => !L.hd && !L.mid && L.z !== coarseZ).pop() || levels[0];
    geo.midZ = (levels.find((L) => L.mid) || levels[0]).z;
    const midTotal = photoTiles.filter((t) => t.z === mid.z).length;
    geo.hasImg = midTotal > 0 && (count[mid.z] || 0) >= midTotal * PHOTO_PART;
    if (geo.hasImg) {
      // coarse photos in memory as pixels: ground colour far away and before
      // the detailed photos are draped
      geo.coarse = new PixelLevel(coarseZ);
      const got = coarseTiles.filter((t) => geo.photo[0].have.has(t.x * 2 ** t.z + t.y));
      await eachTile(got, 'photo tile', bitmapOf, seen((t, img) => geo.coarse.set(t.x, t.y, img.w, img.data)), (n) => onProgress && onProgress(demTiles.length + n, total));
    } else geo.photo = [];
    // buildings and place names
    const vecTiles = tilesAround(route, VEC.z, VEC.radius).map((t) => ({ s: 'vec', ...t }));
    const dec = new TextDecoder();
    await eachTile(vecTiles, 'map data', async (b) => b, (t, b) => geo.addVec(JSON.parse(dec.decode(b))));
    geo.counts = { demNear, photos: count, buildings: geo.nBuildings };
    return geo;
  } catch (e) {
    console.warn('relief', e);
    return null;
  }
}

// Elevation of the track points from the downloaded relief, filtered so that
// bridges, cuttings and the 30 m grid do not make false steps. Returns the
// new elevations (one per point) or null if the relief does not cover them.
export function demProfile(points, geo) {
  const n = points.length;
  const ele = new Float64Array(n);
  let miss = 0;
  for (let i = 0; i < n; i++) {
    const e = geo.elevationLL(points[i][0], points[i][1]);
    if (e == null || Number.isNaN(e)) {
      ele[i] = NaN;
      miss++;
    } else ele[i] = e;
  }
  if (miss > n * 0.02 || miss === n) return null;
  // fill holes
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(ele[i])) continue;
    if (last < 0) for (let k = 0; k < i; k++) ele[k] = ele[i];
    else for (let k = last + 1; k < i; k++) ele[k] = ele[last] + ((ele[i] - ele[last]) * (k - last)) / (i - last);
    last = i;
  }
  for (let k = last + 1; k < n; k++) ele[k] = ele[last];
  // distance along the track
  const dist = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const la = (points[i][0] + points[i - 1][0]) / 2;
    const dx = (points[i][1] - points[i - 1][1]) * 111320 * Math.cos(la * DEG), dz = (points[i][0] - points[i - 1][0]) * 110540;
    dist[i] = dist[i - 1] + Math.hypot(dx, dz);
  }
  const total = dist[n - 1];
  if (total < 20) return Array.from(ele);
  const ds = 5;
  const m = Math.floor(total / ds) + 1;
  const res = new Float64Array(m);
  for (let i = 0, j = 0; i < m; i++) {
    const s = i * ds;
    while (j < n - 2 && dist[j + 1] < s) j++;
    const seg = dist[j + 1] - dist[j];
    const f = seg > 1e-9 ? Math.min(1, (s - dist[j]) / seg) : 0;
    res[i] = ele[j] + (ele[j + 1] - ele[j]) * f;
  }
  // running median over ±30 m, then gaussian (σ 30 m): the 13 m grid of the
  // relief picks up the slope beside a road cut into a hillside
  const med = new Float64Array(m);
  const R = 6, win = [];
  for (let i = 0; i < m; i++) {
    win.length = 0;
    for (let k = Math.max(0, i - R); k <= Math.min(m - 1, i + R); k++) win.push(res[k]);
    win.sort((a, b) => a - b);
    med[i] = win[win.length >> 1];
  }
  const sig = 30 / ds, rr = Math.ceil(sig * 3);
  const sm = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    let s = 0, w = 0;
    for (let k = -rr; k <= rr; k++) {
      const j = i + k;
      if (j < 0 || j >= m) continue;
      const ww = Math.exp(-(k * k) / (2 * sig * sig));
      s += med[j] * ww;
      w += ww;
    }
    sm[i] = s / w;
  }
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = dist[i] / ds, a = Math.min(m - 1, Math.floor(f)), b = Math.min(m - 1, a + 1);
    out[i] = Math.round((sm[a] + (sm[b] - sm[a]) * (f - a)) * 10) / 10;
  }
  return out;
}

// Raster of the water polygons (cells of `cs` metres whose centre is inside),
// widened by one cell and blurred: 1 on the water, fading to 0 around it.
// (in 81sts: two blurs of 3 x 3 cells)
const WET = 81;
function* waterGrid(list, cs) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const { pts: p } of list) {
    yield;
    for (let k = 0; k < p.length; k += 2) {
      const x = p[k], z = p[k + 1];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
  }
  x0 -= 4 * cs;
  z0 -= 4 * cs;
  const nx = Math.min(4000, Math.ceil((x1 - x0) / cs) + 5), nz = Math.min(4000, Math.ceil((z1 - z0) / cs) + 5);
  const raw = new Uint8Array(nx * nz);
  const xs = [], some = Math.max(1, Math.round(1.5e5 / nx)); // (rows at a time)
  for (const w of list) {
    yield;
    const p = w.pts, m = p.length / 2;
    let wz0 = Infinity, wz1 = -Infinity;
    for (let k = 1; k < p.length; k += 2) {
      wz0 = Math.min(wz0, p[k]);
      wz1 = Math.max(wz1, p[k]);
    }
    for (let r = Math.max(0, Math.floor((wz0 - z0) / cs)), work = 0; r < Math.min(nz, Math.ceil((wz1 - z0) / cs) + 1); r++) {
      if ((work += m) > 2e5) yield (work = 0);
      const z = z0 + (r + 0.5) * cs;
      xs.length = 0;
      for (let k = 0; k < m; k++) {
        const k2 = (k + 1) % m, az = p[k * 2 + 1], bz = p[k2 * 2 + 1];
        if (az <= z !== bz <= z) xs.push(p[k * 2] + ((z - az) / (bz - az)) * (p[k2 * 2] - p[k * 2]));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        // (a river narrower than a cell still marks the cell it crosses)
        const c0 = Math.max(0, Math.floor((xs[q] - x0) / cs)), c1 = Math.min(nx - 1, Math.floor((xs[q + 1] - x0) / cs));
        for (let c = c0; c <= c1; c++) raw[r * nx + c] = 1;
      }
    }
  }
  // widen by one cell, then two box blurs
  const n = nx * nz, row = new Uint8Array(n), v = new Uint8Array(n);
  // the sum of the 3 x 3 cells around each one (nothing outside)
  const around = function* (a) {
    for (let r = 0; r < nz; r++) {
      if (r % some === 0) yield;
      const o = r * nx, e = o + nx - 1;
      row[o] = a[o] + a[o + 1];
      for (let k = o + 1; k < e; k++) row[k] = a[k - 1] + a[k] + a[k + 1];
      row[e] = a[e - 1] + a[e];
    }
    for (let k = 0; k < nx; k++) {
      v[k] = row[k] + row[k + nx];
      v[n - nx + k] = row[n - nx + k] + row[n - 2 * nx + k];
    }
    for (let r = 1; r < nz - 1; r++) {
      if (r % some === 0) yield;
      for (let k = r * nx, e = k + nx; k < e; k++) v[k] = row[k - nx] + row[k] + row[k + nx];
    }
  };
  yield* around(raw);
  for (let k = 0; k < n; ) {
    yield;
    for (const e = Math.min(n, k + 3e5); k < e; k++) v[k] = v[k] ? 1 : 0;
  }
  yield* around(v);
  yield* around(v);
  // full strength on the water itself
  for (let k = 0; k < n; ) {
    yield;
    for (const e = Math.min(n, k + 3e5); k < e; k++) if (raw[k]) v[k] = WET;
  }
  return { x0, z0, cs, nx, nz, v };
}
