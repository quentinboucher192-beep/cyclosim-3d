// Invented landscapes: the hillside that carries the road. The coarse grid of the
// terrain only knows the mean height of the country: beside a mountain road it
// was up to 30 m too low or too high, and the road went along on a dam. Here the
// slope passes through the road, and goes straight from one leg of the climb to
// the next, like a sheet stretched between them. Where a climbing road is alone,
// it goes along a flank: the mountain on one side, the valley on the other.
//
//   field.hill = new Hillside(field);  yield* field.hill.build();
//   hill.at(x, z)    metres to be added to the coarse height
//   hill.lean(i)     which side of the road is the mountain (1: right, -1: left)
import { Noise2D, smoothstep } from './noise.js';

const B = 16, BB = B * B; // (blocks of 16 x 16 points)
const WIDE = 165; // how far from the road (m)
const key = (a, b) => (a + 40000) * 80000 + b + 40000;

export class Hillside {
  constructor(field) {
    this.field = field;
    this.h = field.route.length < 45000 ? 6.25 : 12.5; // between two points (m)
    this.blocks = new Map();
    this.last = this.lastKey = null;
    this.noise = new Noise2D(911 + (Math.round(field.route.length) % 997));
  }

  // (a job, see slices.js)
  *build() {
    yield* this._flank();
    yield* this._lay();
  }

  lean(i) {
    return this.leans[Math.min(this.leans.length - 1, Math.round(i / this.step))];
  }

  // (0 in the plain, 1 on a climb)
  climbs(i) {
    return this.steeps[Math.min(this.steeps.length - 1, Math.round(i / this.step))];
  }

  // The large forms: added to the coarse grid itself, so that all that is drawn
  // far away follows them too.
  *_flank() {
    const f = this.field, r = f.route, { cs, nx, nz, gx0, gz0, base } = f, gain = r.stats.maxEle - r.stats.minEle;
    const step = (this.step = Math.max(1, Math.round(Math.max(40, r.length / 1500) / r.ds))), m = Math.ceil(r.n / step), L = (this.leans = new Float32Array(m)), C = (this.steeps = new Float32Array(m)), w = Math.max(1, Math.round(300 / (step * r.ds)));
    if (gain < 60) return;
    for (let a = 0; a < m; a++) {
      if (a % 30 === 0) yield;
      const i = a * step, i0 = Math.max(0, i - w * step), i1 = Math.min(r.n - 1, i + w * step), climb = Math.abs(r.y[i1] - r.y[i0]) / Math.max(1, (i1 - i0) * r.ds);
      // (not where another leg of the road is near: the slope between them is known)
      let near = 1e9;
      for (let b = 0; b < m; b++) {
        if (Math.abs(b - a) * step * r.ds < 500) continue;
        const dx = r.x[b * step] - r.x[i], dz = r.z[b * step] - r.z[i], d = dx * dx + dz * dz;
        if (d < near) near = d;
      }
      C[a] = smoothstep(0.012, 0.04, climb);
      L[a] = smoothstep(0.02, 0.055, climb) * smoothstep(60, 160, gain) * smoothstep(200, 450, Math.sqrt(near)) * Math.tanh(3 * this.noise.noise((i * r.ds) / 1500, 3.7));
    }
    const N = nx * nz, F = new Float32Array(N), D = new Float32Array(N).fill(1e12), R = 1100, q = Math.ceil(R / cs);
    for (let a = 0; a < m; a++) {
      if (a % 12 === 0) yield;
      const i = a * step, u = Math.round((r.x[i] - gx0) / cs), v = Math.round((r.z[i] - gz0) / cs);
      for (let b = Math.max(0, v - q); b <= Math.min(nz - 1, v + q); b++) {
        for (let c = Math.max(0, u - q); c <= Math.min(nx - 1, u + q); c++) {
          const dx = gx0 + c * cs - r.x[i], dz = gz0 + b * cs - r.z[i], d = dx * dx + dz * dz, o = b * nx + c;
          if (d >= D[o]) continue;
          D[o] = d;
          const side = dz * r.tx[i] - dx * r.tz[i]; // (metres to the right)
          F[o] = L[a] * 48 * (side / (Math.abs(side) + 110)) * (1 - smoothstep(450, R, Math.sqrt(d)));
        }
      }
    }
    const T = new Float32Array(N);
    for (let pass = 0; pass < 3; pass++) {
      yield;
      for (let o = 1; o < N - 1; o++) T[o] = (F[o - 1] + 2 * F[o] + F[o + 1]) / 4;
      for (let o = nx; o < N - nx; o++) F[o] = (T[o - nx] + 2 * T[o] + T[o + nx]) / 4;
    }
    for (let o = 0; o < N; o++) base[o] += F[o];
  }

  // The sheet: at the height of the road where the road is, nothing far from it,
  // each other point the mean of its neighbours.
  *_lay() {
    const f = this.field, r = f.route, h = this.h, S = B * h, id = new Map(), X = [], Z = [];
    for (let i = 0, step = Math.max(1, Math.floor(25 / r.ds)); i < r.n; i += step) {
      if (i % (128 * step) === 0) yield;
      for (let b = Math.floor((r.z[i] - WIDE) / S); b <= Math.floor((r.z[i] + WIDE) / S); b++) {
        for (let a = Math.floor((r.x[i] - WIDE) / S); a <= Math.floor((r.x[i] + WIDE) / S); a++) {
          const k = key(a, b), dx = Math.max(a * S - r.x[i], 0, r.x[i] - (a + 1) * S), dz = Math.max(b * S - r.z[i], 0, r.z[i] - (b + 1) * S);
          if (dx * dx + dz * dz > WIDE * WIDE || id.has(k)) continue;
          id.set(k, X.length);
          X.push(a);
          Z.push(b);
        }
      }
    }
    const m = X.length, V = new Float32Array(m * BB), D = new Float32Array(m * BB).fill(30), fix = new Uint8Array(m * BB), near = new Int32Array(m * 4);
    for (let q = 0; q < m; q++) [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([a, b], k) => (near[q * 4 + k] = id.get(key(X[q] + a, Z[q] + b)) ?? -1));
    const w = Math.ceil(25 / h);
    for (let i = 0; i < r.n; i++) {
      if (i % 96 === 0) yield;
      const u = Math.round(r.x[i] / h), v = Math.round(r.z[i] / h);
      for (let b = v - w; b <= v + w; b++) {
        for (let a = u - w; a <= u + w; a++) {
          const d = Math.hypot(a * h - r.x[i], b * h - r.z[i]);
          if (d >= 30) continue;
          const q = id.get(key(a >> 4, b >> 4));
          if (q === undefined) continue;
          const o = q * BB + (b & 15) * B + (a & 15);
          if (d >= D[o]) continue;
          D[o] = d;
          if (d < 0.75 * h) {
            fix[o] = 1;
            V[o] = r.y[i] - 0.15 - f._bilinear(f.base, a * h, b * h);
          }
        }
      }
    }
    const om = h < 10 ? 1.86 : 1.76, c = 1 / (4 + (h / 90) ** 2);
    let work = 0;
    for (let t = h < 10 ? 46 : 28; t > 0; t--) {
      for (let q = 0; q < m; q++) {
        if (++work % 160 === 0) yield;
        const at = q * BB, l = near[q * 4] * BB, g = near[q * 4 + 1] * BB, up = near[q * 4 + 2] * BB, dn = near[q * 4 + 3] * BB;
        for (let b = 0, o = at; b < B; b++) {
          for (let a = 0; a < B; a++, o++) {
            if (fix[o]) continue;
            const s = (a ? V[o - 1] : l < 0 ? 0 : V[l + b * B + B - 1]) + (a < B - 1 ? V[o + 1] : g < 0 ? 0 : V[g + b * B]) + (b ? V[o - B] : up < 0 ? 0 : V[up + BB - B + a]) + (b < B - 1 ? V[o + B] : dn < 0 ? 0 : V[dn + a]);
            V[o] += om * (s * c - V[o]);
          }
        }
      }
    }
    // spurs and hollows, higher where it is steep
    const E = new Float32Array(m * BB), n = this.noise;
    for (let q = 0; q < m; q++) {
      if (q % 6 === 0) yield;
      const at = q * BB, l = near[q * 4] * BB, g = near[q * 4 + 1] * BB, up = near[q * 4 + 2] * BB, dn = near[q * 4 + 3] * BB;
      for (let b = 0, o = at; b < B; b++) {
        for (let a = 0; a < B; a++, o++) {
          const x = (X[q] * B + a) * h, z = (Z[q] * B + b) * h, open = smoothstep(7, 25, D[o]);
          if (open <= 0) continue;
          const v0 = a ? V[o - 1] : l < 0 ? 0 : V[l + b * B + B - 1], v1 = a < B - 1 ? V[o + 1] : g < 0 ? 0 : V[g + b * B], v2 = b ? V[o - B] : up < 0 ? 0 : V[up + BB - B + a], v3 = b < B - 1 ? V[o + B] : dn < 0 ? 0 : V[dn + a];
          const gx = (v1 - v0 + f._bilinear(f.base, x + h, z) - f._bilinear(f.base, x - h, z)) / (2 * h), gz = (v3 - v2 + f._bilinear(f.base, x, z + h) - f._bilinear(f.base, x, z - h)) / (2 * h);
          const steep = Math.min(0.55, Math.max(0, Math.hypot(gx, gz) - 0.1)), edge = l < 0 || g < 0 || up < 0 || dn < 0 ? 0.4 : 1;
          E[o] = open * edge * steep * (6.5 * n.fbm(x / 44, z / 44, 3) + 2.2 * n.noise(x / 17 + 40, z / 17));
        }
      }
    }
    for (let o = 0; o < V.length; o++) V[o] += E[o];
    // (each block with the first row and column of the next ones: read alone)
    for (let q = 0; q < m; q++) {
      if (q % 60 === 0) yield;
      const P = new Float32Array((B + 1) * (B + 1)), g = near[q * 4 + 1], dn = near[q * 4 + 3], x = id.get(key(X[q] + 1, Z[q] + 1));
      for (let b = 0; b < B; b++) {
        for (let a = 0; a < B; a++) P[b * (B + 1) + a] = V[q * BB + b * B + a];
        if (g >= 0) P[b * (B + 1) + B] = V[g * BB + b * B];
        if (dn >= 0) P[B * (B + 1) + b] = V[dn * BB + b];
      }
      if (x !== undefined) P[(B + 1) * (B + 1) - 1] = V[x * BB];
      this.blocks.set(key(X[q], Z[q]), P);
    }
  }

  at(x, z) {
    const u = x / this.h, v = z / this.h, i = Math.floor(u), j = Math.floor(v), k = key(i >> 4, j >> 4);
    if (k !== this.lastKey) {
      this.lastKey = k;
      this.last = this.blocks.get(k);
    }
    const P = this.last;
    if (!P) return 0;
    const o = (j & 15) * (B + 1) + (i & 15), p = u - i, q = v - j;
    return (P[o] * (1 - p) + P[o + 1] * p) * (1 - q) + (P[o + B + 1] * (1 - p) + P[o + B + 2] * p) * q;
  }
}
