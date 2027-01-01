// Seeded 2D simplex noise + fractal helpers.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = [
  [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1],
];

export class Noise2D {
  constructor(seed = 1) {
    const rnd = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    this.perm = new Uint8Array(512);
    this.gx = new Float32Array(512);
    this.gy = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
      const g = GRAD[this.perm[i] & 7];
      this.gx[i] = g[0];
      this.gy[i] = g[1];
    }
  }

  noise(x, y) {
    const perm = this.perm, gx = this.gx, gy = this.gy;
    const s = (x + y) * F2;
    const i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = perm[ii + perm[jj]];
      t0 *= t0;
      n += t0 * t0 * (gx[g] * x0 + gy[g] * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = perm[ii + i1 + perm[jj + j1]];
      t1 *= t1;
      n += t1 * t1 * (gx[g] * x1 + gy[g] * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) {
      const g = perm[ii + 1 + perm[jj + 1]];
      t2 *= t2;
      n += t2 * t2 * (gx[g] * x2 + gy[g] * y2);
    }
    return 70 * n; // ~[-1, 1]
  }

  fbm(x, y, octaves = 4) {
    let a = 1, f = 1, s = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      s += a * this.noise(x * f, y * f);
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  }

  ridged(x, y, octaves = 4) {
    let a = 1, f = 1, s = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      const v = 1 - Math.abs(this.noise(x * f, y * f));
      s += a * v * v;
      norm += a;
      a *= 0.5;
      f *= 2.1;
    }
    return s / norm; // [0, 1]
  }
}

export function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Tileable fractal noise for textures: value noise on a lattice that wraps
// (cells x cells at the first octave, doubling each octave), so the texture
// repeats without a seam. fbm(u, v) with u, v in [0, 1); result in ~[-1, 1].
export class TileNoise {
  constructor(seed = 1, cells = 8, octaves = 4) {
    const rnd = mulberry32(seed);
    this.oct = [];
    for (let o = 0, n = cells; o < octaves; o++, n *= 2) {
      const v = new Float32Array(n * n);
      for (let k = 0; k < n * n; k++) v[k] = rnd() * 2 - 1;
      this.oct.push({ n, v });
    }
  }

  _value(L, u, v) {
    const n = L.n, x = u * n, y = v * n;
    const i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const i0 = ((i % n) + n) % n, j0 = ((j % n) + n) % n, i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
    const a = L.v[j0 * n + i0], b = L.v[j0 * n + i1], c = L.v[j1 * n + i0], d = L.v[j1 * n + i1];
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }

  fbm(u, v, octaves = this.oct.length) {
    let a = 1, s = 0, norm = 0;
    for (let o = 0; o < Math.min(octaves, this.oct.length); o++) {
      s += a * this._value(this.oct[o], u, v);
      norm += a;
      a *= 0.5;
    }
    return (s / norm) * 1.6;
  }
}
