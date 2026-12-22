// The other roads around the route, from the IGN BD TOPO (France): drawn on
// the ground exactly where they are (asphalt, gravel tracks, edge lines), as
// a distance field per terrain tile that the ground shader turns into crisp
// edges at any distance. And the roundabouts: their ring, the raised island
// in the middle, and the route itself put back on the ring (a GPS track cuts
// across the island).
import * as THREE from 'three';
import { onceSent } from './sent.js';

const MARGIN = 4; // metres of distance field around a road (shoulder, edge)
const FILLET = 3; // radius of the rounded corners where roads meet (m)

// Squared Euclidean distance transform (Felzenszwalb & Huttenlocher): f is 0
// on the background and 1e20 on the shape; returns, for each pixel, the
// squared distance (pixels) to the nearest background pixel.
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
function* edt2d(grid, n) {
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < n; x++) {
    if (x % 32 === 0) yield;
    for (let y = 0; y < n; y++) f[y] = grid[y * n + x];
    edt1d(f, n, d, v, z);
    for (let y = 0; y < n; y++) grid[y * n + x] = d[y];
  }
  for (let y = 0; y < n; y++) {
    if (y % 32 === 0) yield;
    for (let x = 0; x < n; x++) f[x] = grid[y * n + x];
    edt1d(f, n, d, v, z);
    for (let x = 0; x < n; x++) grid[y * n + x] = d[x];
  }
  return grid;
}
const ASPHALT = new Set([1, 2, 3, 4, 5, 8]);

// Roundabouts: the BD TOPO ring segments, joined, as circles.
export function findRoundabouts(roads) {
  const rings = roads.filter((r) => r.kind === 3 && r.level === 0);
  if (!rings.length) return [];
  // join the segments that touch (union-find on the end points)
  const parent = rings.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const ends = rings.map((r) => [[r.pts[0], r.pts[1]], [r.pts[r.pts.length - 2], r.pts[r.pts.length - 1]]]);
  for (let a = 0; a < rings.length; a++) {
    for (let b = a + 1; b < rings.length; b++) {
      let near = false;
      for (const p of ends[a]) for (const q of ends[b]) if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 3) near = true;
      if (near) parent[find(a)] = find(b);
    }
  }
  const groups = new Map();
  rings.forEach((r, i) => {
    const k = find(i);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  });
  const out = [];
  for (const list of groups.values()) {
    const P = [];
    let w = 0;
    for (const r of list) {
      for (let k = 0; k < r.pts.length; k += 2) P.push([r.pts[k], r.pts[k + 1]]);
      w = Math.max(w, r.width);
    }
    if (P.length < 4) continue;
    let cx = 0, cz = 0;
    for (const p of P) {
      cx += p[0];
      cz += p[1];
    }
    cx /= P.length;
    cz /= P.length;
    const rs = P.map((p) => Math.hypot(p[0] - cx, p[1] - cz)).sort((a, b) => a - b);
    const R = rs[rs.length >> 1];
    if (R < 4 || R > 70 || (rs[rs.length - 1] - rs[0]) / R > 0.45) continue;
    // a closed ring: no big gap in the angles around the centre
    const ang = P.map((p) => Math.atan2(p[1] - cz, p[0] - cx)).sort((a, b) => a - b);
    let gap = ang[0] + Math.PI * 2 - ang[ang.length - 1];
    for (let k = 1; k < ang.length; k++) gap = Math.max(gap, ang[k] - ang[k - 1]);
    if (gap > 1.2) continue;
    out.push({ x: cx, z: cz, r: R, width: Math.max(5.5, Math.min(9, w || 7)) });
  }
  return out;
}

// The route goes round the ring (anticlockwise seen from above, as in
// France) instead of cutting across the island. Only the drawn path moves:
// distances, altitudes and slopes stay those of the route.
export function snapRouteToRoundabouts(route, rounds, ribbonHalf = 0) {
  const X = route.x, Z = route.z, n = route.n, ds = route.ds;
  let moved = 0;
  route.onRing = new Uint8Array(n);
  route.ringId = new Int16Array(n).fill(-1);
  route.rings = rounds;
  for (const [ri, rb] of rounds.entries()) {
    // the ring as wide as the route's ribbon at least, its inner edge on
    // the island: the route rides it without covering the island
    rb.ri = rb.r - rb.width / 2;
    rb.ringHalf = Math.max(rb.width / 2, ribbonHalf);
    rb.ringR = rb.ri + rb.ringHalf;
    const zone = rb.r + rb.width / 2 + 5;
    let i = 0;
    while (i < n) {
      if (Math.hypot(X[i] - rb.x, Z[i] - rb.z) >= zone) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && Math.hypot(X[j + 1] - rb.x, Z[j + 1] - rb.z) < zone) j++;
      // angle measured anticlockwise on the map (x east, z south)
      const th = (k) => Math.atan2(-(Z[k] - rb.z), X[k] - rb.x);
      const a0 = th(i), a1 = th(j);
      let da = a1 - a0;
      while (da <= 0.05) da += Math.PI * 2;
      if (da > Math.PI * 2 - 0.05) da = Math.PI * 2;
      const steps = j - i;
      // nothing to do for a route that only brushes the ring
      if (steps >= 1) {
        const R = rb.ringR;
        const pts = [];
        for (let k = i; k <= j; k++) {
          const f = steps ? (k - i) / steps : 0;
          const a = a0 + da * f;
          pts.push([rb.x + Math.cos(a) * R, rb.z - Math.sin(a) * R]);
        }
        // approach and exit: drawn straight from the road to the ring
        const lead = Math.max(2, Math.round(20 / ds));
        const i0 = Math.max(0, i - lead), j1 = Math.min(n - 1, j + lead);
        const sx = X[i0], sz = Z[i0], ex = X[j1], ez = Z[j1];
        for (let k = i; k <= j; k++) {
          X[k] = pts[k - i][0];
          Z[k] = pts[k - i][1];
          route.onRing[k] = 1;
          route.ringId[k] = ri;
        }
        for (let k = i0 + 1; k < i; k++) {
          const f = (k - i0) / (i - i0);
          X[k] = sx + (X[i] - sx) * f;
          Z[k] = sz + (Z[i] - sz) * f;
        }
        for (let k = j + 1; k < j1; k++) {
          const f = (k - j) / (j1 - j);
          X[k] = X[j] + (ex - X[j]) * f;
          Z[k] = Z[j] + (ez - Z[j]) * f;
        }
        for (let k = Math.max(0, i0 - 1); k <= Math.min(n - 1, j1 + 1); k++) {
          const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
          const dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz) || 1;
          route.tx[k] = dx / l;
          route.tz[k] = dz / l;
        }
        rb.onRoute = true;
        moved++;
      }
      i = j + 1;
    }
  }
  return moved;
}

export class SideRoads {
  /**
   * @param {object[]} roads  geo.roads (local x,z)
   * @param {object} field    TerrainField (distance to the route)
   * @param {number} roadHalf half width of the route's asphalt
   */
  constructor(roads, field, roadHalf, rounds = []) {
    this.field = field;
    this.cell = 125;
    this.grid = new Map(); // "i,j" -> segments [ax, az, bx, bz, half, surface, edge]
    this.count = 0;
    this.rounds = rounds;
    this.texLen = 48; // metres of the road texture (set by the terrain)
    this.junctions = []; // where a road joins the route: {x, z, half}
    for (const r of roads) {
      if (r.level < 0 || r.pts.length < 4) continue;
      // only around the route (the near ground, 1.3 km): further away the
      // aerial photo shows them
      let near = false;
      for (let k = 0; k < r.pts.length && !near; k += 2) near = field._bilinear(field.dist, r.pts[k], r.pts[k + 1]) < 1600;
      if (!near) continue;
      const half = Math.max(1, r.width / 2);
      const keep = this._clip(r.pts, half, roadHalf);
      const surface = ASPHALT.has(r.kind) ? 1 : r.kind === 6 ? 0.5 : 0.3;
      const edge = (r.kind <= 2 || r.kind === 4 || r.kind === 5) && r.width >= 5.4 ? 1 : 0;
      for (const run of keep) {
        let sa = 0;
        for (let k = 0; k + 1 < run.length; k++) {
          const [ax, az, ah] = run[k], [bx, bz, bh] = run[k + 1];
          this._add(ax, az, bx, bz, (ah + bh) / 2, surface, edge, sa);
          sa += Math.hypot(bx - ax, bz - az);
        }
      }
    }
    // the rings of the roundabouts, as circles (the BD TOPO ring is coarse)
    for (const rb of rounds) {
      const m = Math.max(16, Math.round((rb.r * Math.PI * 2) / 3));
      for (let k = 0; k < m; k++) {
        const a0 = (k / m) * Math.PI * 2, a1 = ((k + 1) / m) * Math.PI * 2;
        const R = rb.ringR || rb.r, hw = rb.ringHalf || rb.width / 2;
        this._add(rb.x + Math.cos(a0) * R, rb.z + Math.sin(a0) * R, rb.x + Math.cos(a1) * R, rb.z + Math.sin(a1) * R, hw, 1, 0, a0 * R);
      }
    }
  }

  // The parts of a road that are not the route itself (BD TOPO has the road
  // being ridden too, a few metres off the GPS track): kept where the road
  // is clear of the route's asphalt, and stretched up to its edge where it
  // joins it, so that the junction is closed. A road that leaves the route
  // at a slight angle (the other lane, at a roundabout) starts as a point.
  // Returns runs of [x, z, half width].
  _clip(pts, half, roadHalf) {
    const f = this.field;
    const dense = [];
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], az = pts[k + 1], bx = pts[k + 2], bz = pts[k + 3];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let s = 0; s < n; s++) dense.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n]);
    }
    dense.push([pts[pts.length - 2], pts[pts.length - 1]]);
    const clear = roadHalf + half + 1.5, N = dense.length;
    const d = dense.map(([x, z]) => {
      const q = f.roadQuery(x, z, clear + 2);
      return q && Number.isFinite(q.d) ? q.d : Infinity;
    });
    const reach = Math.ceil((clear + 6) / 2); // at most this many 2 m steps toward the route
    // the way from the clear point next to k (outside the run) to the route
    const join = (k, dir) => {
      const way = [];
      if (k < 0 || k >= N) return way;
      let e = k;
      for (let n = 0; n < 3 && e + dir >= 0 && e + dir < N; n++) e += dir;
      const steep = e !== k && (d[k] - d[e]) / (2 * Math.abs(e - k)) > 0.45;
      const end = steep ? roadHalf - 0.6 : Math.max(0.5, roadHalf - half);
      let b = k;
      for (; b >= 0 && b < N && way.length < (steep ? reach : 14) && d[b] > end; b += dir) way.push([dense[b][0], dense[b][1], half]);
      const there = b >= 0 && b < N && d[b] <= end;
      if (steep) {
        if (there && way.length) this.junctions.push({ x: way[way.length - 1][0], z: way[way.length - 1][1], half });
      } else if (d[k] < Infinity) way.forEach((p, i) => (p[2] = Math.max(0.05, half * (1 - (i + 1) / way.length))));
      return way;
    };
    const runs = [];
    let cur = null, len = 0, cut = false;
    // (a short bulge of the road being ridden is not another road)
    const close = (joined) => {
      if (cur && cur.length >= 2 && !(joined && cut && len < 12)) runs.push(cur);
      cur = null;
    };
    for (let k = 0; k < N; k++) {
      if (d[k] >= clear) {
        if (!cur) {
          cur = join(k - 1, -1).reverse();
          cut = cur.length > 0;
          len = 0;
        }
        cur.push([dense[k][0], dense[k][1], half]);
        len++;
      } else if (cur) {
        for (const p of join(k, 1)) cur.push(p);
        close(true);
      }
    }
    close(false);
    return runs;
  }

  _add(ax, az, bx, bz, half, surface, edge, s0 = 0) {
    const C = this.cell, m = half + MARGIN;
    const i0 = Math.floor((Math.min(ax, bx) - m) / C), i1 = Math.floor((Math.max(ax, bx) + m) / C);
    const j0 = Math.floor((Math.min(az, bz) - m) / C), j1 = Math.floor((Math.max(az, bz) + m) / C);
    const seg = [ax, az, bx, bz, half, surface, edge, s0];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = i + ',' + j;
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(seg);
      }
    }
    this.count++;
  }

  // RGBA texture of a terrain tile (C x C pixels over S metres from x0, z0),
  // or null when no road crosses it. R: distance to the road's edge
  // (-4..4 m), G: surface (1 asphalt, 0.5 gravel, 0.3 dirt track),
  // B: edge lines, A: distance to the centre line of the ring (islands).
  // (a job, see slices.js)
  *tileTexture(x0, z0, S, C) {
    const cs = this.cell;
    const segs = new Set();
    for (let j = Math.floor(z0 / cs); j <= Math.floor((z0 + S) / cs); j++) {
      for (let i = Math.floor(x0 / cs); i <= Math.floor((x0 + S) / cs); i++) {
        const a = this.grid.get(i + ',' + j);
        if (a) for (const s of a) segs.add(s);
      }
    }
    if (!segs.size) return null;
    // texel u at x0 + u * px: the first and last texels lie on the tile's
    // edges, shared with the neighbouring tiles (no seam between tiles).
    // Computed on a grid padded by the fillet radius (the rounding of a
    // corner near the edge must see past it), then the tile is cut out.
    const px = S / (C - 1);
    const pad = Math.ceil(FILLET / px) + 2, P = C + 2 * pad;
    const gx0 = x0 - pad * px, gz0 = z0 - pad * px;
    const dist = new Float32Array(P * P).fill(MARGIN);
    const attr = new Uint8Array(P * P * 2);
    const uvP = new Uint8Array(P * P * 3);
    const L = this.texLen;
    let any = false, work = 0;
    for (const [ax, az, bx, bz, half, surface, edge, s0] of segs) {
      const m = half + MARGIN;
      const u0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - gx0) / px)), u1 = Math.min(P - 1, Math.ceil((Math.max(ax, bx) + m - gx0) / px));
      const v0 = Math.max(0, Math.floor((Math.min(az, bz) - m - gz0) / px)), v1 = Math.min(P - 1, Math.ceil((Math.max(az, bz) + m - gz0) / px));
      if (u0 > u1 || v0 > v1) continue;
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz || 1e-9, len = Math.sqrt(l2);
      for (let v = v0; v <= v1; v++) {
        if ((work += u1 - u0) > 12000) {
          work = 0;
          yield;
        }
        const z = gz0 + v * px;
        for (let u = u0; u <= u1; u++) {
          const x = gx0 + u * px;
          let t = ((x - ax) * vx + (z - az) * vz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = ax + vx * t - x, dz = az + vz * t - z;
          const d = Math.sqrt(dx * dx + dz * dz) - half;
          const o = v * P + u;
          if (d < dist[o]) {
            dist[o] = d;
            attr[o * 2] = Math.round(surface * 255);
            attr[o * 2 + 1] = edge ? 255 : 0;
            // along the road (two phases: one of them is always far from
            // its wrap) and across it (-1 left edge .. 1 right edge)
            const sa = (s0 + ((x - ax) * vx + (z - az) * vz) / len) / L;
            const lat = ((x - ax) * vz - (z - az) * vx) / len / half;
            uvP[o * 3] = Math.round((sa - Math.floor(sa)) * 255);
            uvP[o * 3 + 1] = Math.round((sa + 0.5 - Math.floor(sa + 0.5)) * 255);
            uvP[o * 3 + 2] = Math.round((Math.max(-1.2, Math.min(1.2, lat)) / 2.4 + 0.5) * 255);
            any = true;
          }
        }
      }
    }
    if (!any) return null;
    // rounded corners where roads meet (a closing of the roads' shape: grown
    // by FILLET then shrunk back, which fills the inner corners with arcs)
    const inX = new Float64Array(P * P);
    for (let o = 0; o < P * P; o++) inX[o] = dist[o] < FILLET ? 1e20 : 0;
    yield;
    const e2 = yield* edt2d(inX, P);
    const data = new Uint8Array(C * C * 4);
    const uvd = new Uint8Array(C * C * 4);
    for (let v = 0; v < C; v++) {
      if (v % 24 === 0) yield;
      for (let u = 0; u < C; u++) {
        const o = (v + pad) * P + u + pad, q = v * C + u;
        let d = dist[o];
        if (d < FILLET) d = Math.min(d, FILLET - Math.sqrt(e2[o]) * px);
        data[q * 4] = Math.round(((Math.max(-MARGIN, Math.min(MARGIN, d)) + MARGIN) / (2 * MARGIN)) * 255);
        data[q * 4 + 1] = attr[o * 2];
        data[q * 4 + 2] = attr[o * 2 + 1];
        data[q * 4 + 3] = 255;
        uvd[q * 4] = uvP[o * 3];
        uvd[q * 4 + 1] = uvP[o * 3 + 1];
        uvd[q * 4 + 2] = uvP[o * 3 + 2];
        uvd[q * 4 + 3] = 255;
      }
    }
    // the islands of the roundabouts: distance to their edge, in A (-4..4 m)
    for (const rb of this.rounds) {
      const ri = rb.ri != null ? rb.ri : rb.r - rb.width / 2;
      if (rb.x + ri + MARGIN < x0 || rb.x - ri - MARGIN > x0 + S || rb.z + ri + MARGIN < z0 || rb.z - ri - MARGIN > z0 + S) continue;
      yield;
      for (let v = 0; v < C; v++) {
        const z = z0 + v * px;
        for (let u = 0; u < C; u++) {
          const x = x0 + u * px;
          const d = Math.hypot(x - rb.x, z - rb.z) - ri;
          if (d > MARGIN) continue;
          const o = v * C + u;
          const enc = Math.round(((Math.max(-MARGIN, Math.min(MARGIN, d)) + MARGIN) / (2 * MARGIN)) * 255);
          data[o * 4 + 3] = Math.min(data[o * 4 + 3], enc);
        }
      }
    }
    const mk = (d) => {
      const tex = new THREE.DataTexture(d, C, C, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      return onceSent(tex);
    };
    return { tex: mk(data), uv: mk(uvd), C };
  }

  // Per point of the route, 0..1 where a road joins it on the left and on
  // the right (the route's verge and edge line give way to the asphalt).
  junctionsAlong(route) {
    const n = route.n, left = new Float32Array(n), right = new Float32Array(n);
    // the route's points by 40 m cells
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(route.x[i] / 40) + ',' + Math.floor(route.z[i] / 40);
      let a = cells.get(k);
      if (!a) cells.set(k, (a = []));
      a.push(i);
    }
    for (const j of this.junctions) {
      // nearest point of the route
      let bi = -1, bd = Infinity;
      const ci = Math.floor(j.x / 40), cj = Math.floor(j.z / 40);
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const list = cells.get(ci + a + ',' + (cj + b));
          if (!list) continue;
          for (const i of list) {
            const dx = route.x[i] - j.x, dz = route.z[i] - j.z, d = dx * dx + dz * dz;
            if (d < bd) {
              bd = d;
              bi = i;
            }
          }
        }
      }
      if (bi < 0 || bd > 15 * 15) continue;
      const side = (j.x - route.x[bi]) * -route.tz[bi] + (j.z - route.z[bi]) * route.tx[bi];
      const arr = side > 0 ? right : left;
      const w = Math.ceil((j.half + 3) / route.ds);
      for (let k = -w; k <= w; k++) {
        const i = bi + k;
        if (i < 0 || i >= n) continue;
        const f = 1 - Math.max(0, Math.abs(k * route.ds) - j.half - 1) / 2;
        arr[i] = Math.max(arr[i], Math.max(0, Math.min(1, f)));
      }
    }
    // on a roundabout's ring: no verge, no line at all
    if (route.onRing) {
      for (let i = 0; i < n; i++) {
        if (!route.onRing[i]) continue;
        for (let k = -2; k <= 2; k++) {
          const q = i + k;
          if (q < 0 || q >= n) continue;
          const v = k === 0 || (route.onRing[q] && Math.abs(k) === 1) ? 2 : 1;
          left[q] = Math.max(left[q], v);
          right[q] = Math.max(right[q], v);
        }
      }
    }
    return { left, right };
  }
}

// The default texture: no road anywhere (R and A at "far"); its uv twin.
let empty = null;
export function noRoadTexture() {
  if (empty) return empty;
  empty = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
  empty.needsUpdate = true;
  return empty;
}

// Shader code for the ground: the roads drawn from the tile's distance field
// (uRoads, sampled at the photo's uv). `pre` measures them (ground.js needs
// to know how far the asphalt is: gravel, soil, then grass); `draw` lays the
// asphalt, the very texture of the route (uRoadMap), along the road with
// uRoadUV. Tracks are the ground's own gravel or earth.
export function sideRoadGLSL({ texLen, roadHalf }) {
  const RH = roadHalf.toFixed(4);
  return {
    pre: `
  vec2 rtc = (vMapUv * (uRoadsC - 1.0) + 0.5) / uRoadsC;
  vec4 rd = texture2D(uRoads, rtc);
  float de = rd.r * 8.0 - 4.0, raa = clamp(fwidth(de) * 0.75, 0.015, 0.6);
  bool rdAsphalt = rd.g > 0.75;
  // (their borders: no straight cut)
  #ifdef GROUND_NEAR
  float rag0 = (texture2D(uNz, vTileXZ / 3.125 + 0.2).g - 0.5) * 0.5 + (texture2D(uNz, vTileXZ / 0.78125).r - 0.5) * 0.3;
  #else
  float rag0 = 0.0;
  #endif
  float rdE = rd.r > 0.996 ? 99.0 : de;
  float rdTrack = rdAsphalt ? 0.0 : 1.0 - smoothstep(-raa - 0.15, raa + 0.15, de + rag0 * 1.4);
  float rdGravel = rd.g > 0.4 ? 1.0 : 0.0, rdMid = (1.0 - smoothstep(-1.4, -0.9, de + rag0)) * (1.0 - 0.45 * rdGravel);
  float di = rd.a * 8.0 - 4.0, rdIsl = 1.0 - smoothstep(-raa, raa, di);
`,
    draw: `
  float onA = uTownRoads > 0.5 ? 1.0 - smoothstep(-raa, raa, de) : 1.0 - smoothstep(-0.02 - raa, 0.02 + raa, de + rag0 * 0.7 - 0.04);
  vec2 rwx = dFdx(vWorldXZ), rwy = dFdy(vWorldXZ);
  // (read only where there is a road: most of the ground has none)
  if (rdAsphalt && onA > 0.0) {
    // asphalt laid over the whole shape, crossings and rounded corners
    // included: no grain that follows one road or the other, no seam where
    // two of them meet. Its tone is the one of the route's own asphalt.
    vec3 tar = textureLod(uRoadMap, vec2(0.36, (vWorldXZ.x + 0.7 * vWorldXZ.y) / 960.0), 6.0).rgb;
    #ifdef GROUND_NEAR
    tar *= (0.86 + 0.28 * n1.r) * (0.9 + 0.2 * n0.r);
    vec2 look = roadLookG(vWorldXZ, rwx, rwy);
    tar *= roadPhoto(look, 0.0, ${RH}, 0.0, 1.0);
    {
      // cracks sealed with tar, here and there; older and newer coats
      vec4 k1 = textureGrad(uNz, vWorldXZ / 37.0, rwx / 37.0, rwy / 37.0), k2 = textureGrad(uNz, vWorldXZ / 23.0 + 0.3, rwx / 23.0, rwy / 23.0);
      float line = max((1.0 - smoothstep(0.003, 0.009, abs(k1.r - 0.5))) * smoothstep(0.5, 0.56, k2.g), (1.0 - smoothstep(0.003, 0.008, abs(k2.r - 0.47))) * smoothstep(0.52, 0.58, k1.b));
      tar *= 1.0 - 0.55 * line * (1.0 - smoothstep(0.02, 0.12, raa));
      tar *= 1.0 - 0.14 * smoothstep(0.5, 0.66, k2.b);
      // polished under the wheels (as the crow flies from its edge: the same
      // through a crossing), stained and worn between them
      vec4 k3 = textureGrad(uNz, vWorldXZ / 4.3, rwx / 4.3, rwy / 4.3);
      float w1 = (de + 0.85) / 0.33, w2 = (de + 2.35) / 0.4, w3 = (de + 1.6) / 0.35;
      tar *= (0.83 + 0.34 * k3.g) * (1.0 + 0.13 * (exp(-w1 * w1) + exp(-w2 * w2)) - 0.09 * exp(-w3 * w3) * (0.4 + 1.2 * k3.b));
    }
    #endif
    // then what is painted on it: the lines at its sides and in its middle
    if (rd.b > 0.5) {
      vec4 rc = textureLod(uRoadUV, rtc, 0.0);
      float lat = (rc.b * 2.0 - 1.0) * 1.2, along = rc.r > 0.15 && rc.r < 0.85 ? rc.r : fract(rc.g + 0.5);
      float mid = abs(lat) * max(-de, 0.2), pw = max(raa, 0.012), thin = min(1.0, 0.15 / (2.0 * pw));
      float line = uTownRoads > 0.5 ? 0.0 : (1.0 - smoothstep(0.075 - pw * 0.5, 0.075 + pw, abs(-de - 0.195)));
      if (de < -1.2 && de > -3.75) line = max(line, (1.0 - smoothstep(0.075 - pw * 0.5, 0.075 + pw, mid)) * step(fract(along * ${(texLen / 12).toFixed(1)}), 0.25));
      float worn = 0.75;
      #ifdef GROUND_NEAR
      worn = clamp(0.35 + 1.1 * n0.r + 0.5 * (look.x * 3.0 - 1.0), 0.15, 0.92);
      #endif
      tar = mix(tar, vec3(0.6, 0.6, 0.56), clamp(line * thin * worn, 0.0, 1.0));
    }
    #ifdef GROUND_NEAR
    // sand along its edge
    if (uTownRoads < 0.5) tar = mix(tar, vec3(0.17, 0.138, 0.098) * clamp(look.y * 3.0, 0.4, 1.9), clamp(smoothstep(-0.55, 0.02, de + rag0 * 1.6) * (0.3 + 0.7 * n0.b) * 0.85, 0.0, 1.0));
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, tar, onA);
  }
  // roundabout islands: the grass inside a light kerb
  if (rdIsl > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.38) * (0.8 + 0.4 * n0.g), rdIsl * smoothstep(-0.45 - raa, -0.45, di));
  float flat0 = max(rdIsl, rdAsphalt ? onA : 0.0);
  reliefN *= 1.0 - flat0; // (a road is flat)
  gdSun = mix(gdSun, 1.0, flat0);
  gdSky = mix(gdSky, 1.0, flat0);
  gdBlades *= 1.0 - (rdAsphalt ? onA : 0.0);
`,
  };
}
