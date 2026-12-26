// Route geometry: projects GPS points to a local metric frame, resamples at a
// fixed spacing, smooths the path and elevation and computes the gradient.
// World frame: x = east, z = south (north = -z), y = up (metres).
import { roadAltitude } from './elevation.js';
import { routeOutline } from './outline.js';

const EARTH_R = 6371008.8;
const DEG = Math.PI / 180;

function gaussianSmooth(src, sigmaSamples) {
  const n = src.length;
  if (sigmaSamples < 0.5 || n < 3) return Float64Array.from(src);
  const r = Math.ceil(sigmaSamples * 3);
  const w = new Float64Array(2 * r + 1);
  for (let k = -r; k <= r; k++) w[k + r] = Math.exp(-(k * k) / (2 * sigmaSamples * sigmaSamples));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    let ws = 0;
    for (let k = -r; k <= r; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      s += src[j] * w[k + r];
      ws += w[k + r];
    }
    out[i] = s / ws;
  }
  return out;
}

function cumulative(xs, zs) {
  const n = xs.length;
  const d = new Float64Array(n);
  for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
  return d;
}

// Linear resampling of parallel arrays along cumulative distance `dist`.
function resample(dist, arrays, ds) {
  const total = dist[dist.length - 1];
  const n = Math.max(2, Math.floor(total / ds) + 1);
  const out = arrays.map(() => new Float64Array(n));
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * ds, total);
    while (j < dist.length - 2 && dist[j + 1] < s) j++;
    const seg = dist[j + 1] - dist[j];
    const f = seg > 1e-9 ? (s - dist[j]) / seg : 0;
    for (let a = 0; a < arrays.length; a++) out[a][i] = arrays[a][j] + (arrays[a][j + 1] - arrays[a][j]) * f;
  }
  return out;
}

export class Route {
  constructor(src) {
    this.id = src.id;
    this.name = src.name || 'Parcours';
    this._build(src.points || []);
  }

  _build(rawPts) {
    // 1. clean
    const pts = [];
    for (const p of rawPts) {
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) continue;
      pts.push([p[0], p[1], Number.isFinite(p[2]) ? p[2] : null]);
    }
    if (pts.length < 2) throw new Error('Parcours trop court');

    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const p of pts) {
      minLat = Math.min(minLat, p[0]);
      maxLat = Math.max(maxLat, p[0]);
      minLon = Math.min(minLon, p[1]);
      maxLon = Math.max(maxLon, p[1]);
    }
    this.lat0 = (minLat + maxLat) / 2;
    this.lon0 = (minLon + maxLon) / 2;
    this.kx = EARTH_R * Math.cos(this.lat0 * DEG) * DEG;
    this.kz = EARTH_R * DEG;

    // 2. elevation fill (linear interpolation over gaps)
    const known = pts.map((p, i) => (p[2] !== null ? i : -1)).filter((i) => i >= 0);
    this.hasElevation = known.length > 0;
    if (!known.length) for (const p of pts) p[2] = 0;
    else {
      for (let i = 0; i < known[0]; i++) pts[i][2] = pts[known[0]][2];
      for (let i = known[known.length - 1] + 1; i < pts.length; i++) pts[i][2] = pts[known[known.length - 1]][2];
      for (let k = 0; k < known.length - 1; k++) {
        const a = known[k], b = known[k + 1];
        for (let i = a + 1; i < b; i++) pts[i][2] = pts[a][2] + ((pts[b][2] - pts[a][2]) * (i - a)) / (b - a);
      }
    }

    // 3. project + dedupe
    let xs = [], zs = [], es = [];
    for (const p of pts) {
      const x = (p[1] - this.lon0) * this.kx;
      const z = -(p[0] - this.lat0) * this.kz;
      const n = xs.length;
      if (n && Math.hypot(x - xs[n - 1], z - zs[n - 1]) < 0.5) continue;
      xs.push(x);
      zs.push(z);
      es.push(p[2]);
    }
    if (xs.length < 2) throw new Error('Parcours trop court');

    // 4. uniform resampling, path smoothing, resampling again
    let dist = cumulative(xs, zs);
    const total0 = dist[dist.length - 1];
    if (total0 < 50) throw new Error('Parcours trop court (moins de 50 m)');
    const ds = Math.max(5, Math.ceil(total0 / 50000));
    this.ds = ds;
    [xs, zs, es] = resample(dist, [xs, zs, es], ds);
    const sx = gaussianSmooth(xs, 1.4);
    const sz = gaussianSmooth(zs, 1.4);
    sx[0] = xs[0]; sz[0] = zs[0];
    sx[sx.length - 1] = xs[xs.length - 1]; sz[sz.length - 1] = zs[zs.length - 1];
    dist = cumulative(sx, sz);
    [xs, zs, es] = resample(dist, [sx, sz, es], ds);
    const n = xs.length;
    this.n = n;
    this.length = (n - 1) * ds;
    this.x = xs;
    this.z = zs;

    // 5. altitude of the road, without the noise of the file, and gradient
    this.y = this.hasElevation ? roadAltitude(es, ds) : es;
    const k = Math.max(1, Math.round(10 / ds));
    this.grade = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - k), b = Math.min(n - 1, i + k);
      const g = b > a ? ((this.y[b] - this.y[a]) / ((b - a) * ds)) * 100 : 0;
      this.grade[i] = Math.max(-30, Math.min(30, g));
    }

    // 6. tangents
    this.tx = new Float64Array(n);
    this.tz = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let dx = xs[b] - xs[a], dz = zs[b] - zs[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }

    // 7. stats
    let up = 0, down = 0, minE = Infinity, maxE = -Infinity;
    for (let i = 0; i < n; i++) {
      if (i) {
        const dy = this.y[i] - this.y[i - 1];
        if (dy > 0) up += dy;
        else down -= dy;
      }
      minE = Math.min(minE, this.y[i]);
      maxE = Math.max(maxE, this.y[i]);
    }
    this.stats = { length: this.length, ascent: up, descent: down, minEle: minE, maxEle: maxE, maxGrade: this.steepest() };
    this.minX = Infinity; this.maxX = -Infinity; this.minZ = Infinity; this.maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      if (xs[i] < this.minX) this.minX = xs[i];
      if (xs[i] > this.maxX) this.maxX = xs[i];
      if (zs[i] < this.minZ) this.minZ = zs[i];
      if (zs[i] > this.maxZ) this.maxZ = zs[i];
    }
    this.closed = Math.hypot(xs[0] - xs[n - 1], zs[0] - zs[n - 1]) < 60;
  }

  latLon(x, z) {
    return [this.lat0 - z / this.kz, this.lon0 + x / this.kx];
  }

  // Interpolated state at distance d (metres from start).
  sample(d, out = {}) {
    const f = Math.max(0, Math.min(this.length, d)) / this.ds;
    const i = Math.min(this.n - 2, Math.floor(f));
    const t = f - i;
    const lerp = (arr) => arr[i] + (arr[i + 1] - arr[i]) * t;
    out.x = lerp(this.x);
    out.z = lerp(this.z);
    out.y = lerp(this.y);
    out.grade = lerp(this.grade);
    let tx = lerp(this.tx), tz = lerp(this.tz);
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l;
    out.tz = tz / l;
    return out;
  }

  elevationAt(d) {
    const f = Math.max(0, Math.min(this.length, d)) / this.ds;
    const i = Math.min(this.n - 2, Math.floor(f));
    return this.y[i] + (this.y[i + 1] - this.y[i]) * (f - i);
  }

  gradeAt(d) {
    const f = Math.max(0, Math.min(this.length, d)) / this.ds;
    const i = Math.min(this.n - 2, Math.floor(f));
    return this.grade[i] + (this.grade[i + 1] - this.grade[i]) * (f - i);
  }

  // Average gradient between two distances (%).
  meanGrade(d0, d1) {
    return d1 - d0 > 1 ? ((this.elevationAt(d1) - this.elevationAt(d0)) / (d1 - d0)) * 100 : this.gradeAt(d0);
  }

  // Steepest gradient between two distances (%): the greatest of those that the
  // profile gives under the mouse and that the trainer makes felt (gradeAt), so
  // that nothing steeper than the « max » of a road is ever read on it.
  steepest(d0 = 0, d1 = this.length) {
    let max = Math.max(this.gradeAt(d0), this.gradeAt(d1));
    for (let i = Math.ceil(d0 / this.ds), n = Math.min(this.n - 1, Math.floor(d1 / this.ds)); i <= n; i++) max = Math.max(max, this.grade[i]);
    return max;
  }

  // Ascent between two distances (d0 < d1)
  ascentBetween(d0, d1) {
    const a = Math.max(0, Math.floor(d0 / this.ds)), b = Math.min(this.n - 1, Math.ceil(d1 / this.ds));
    let up = 0;
    for (let i = a + 1; i <= b; i++) {
      const dy = this.y[i] - this.y[i - 1];
      if (dy > 0) up += dy;
    }
    return up;
  }
}

// Raised when the figures of the summaries are computed in another way: the
// library brings the older ones up to date.
// 2: altitude without its noise. 3: outline of the track, for its view from above.
// 4: steepest gradient.
export const ROUTE_META_VERSION = 4;

export function routeMeta(route, extra = {}) {
  return {
    rv: ROUTE_META_VERSION,
    id: route.id,
    name: route.name,
    distance: route.length,
    ascent: Math.round(route.stats.ascent),
    maxEle: Math.round(route.stats.maxEle),
    minEle: Math.round(route.stats.minEle),
    maxGrade: Math.round(route.stats.maxGrade * 10) / 10,
    closed: route.closed,
    hasElevation: route.hasElevation,
    trk: routeOutline(route),
    ...extra,
  };
}

// Small elevation / gradient profile for the route cards.
export function miniProfile(route, n = 120) {
  const e = [], g = [];
  for (let i = 0; i < n; i++) {
    const d = (route.length * i) / (n - 1);
    e.push(Math.round(route.elevationAt(d)));
    // (the average over the column, not the gradient at one point of it)
    const h = route.length / (n - 1) / 2;
    g.push(Math.round(route.meanGrade(Math.max(0, d - h), Math.min(route.length, d + h)) * 10) / 10);
  }
  return { e, g };
}
