// The plants of the window boxes, leaf by leaf: geraniums, petunias, ivy that
// hangs down. Each leaf is bent and has its own way of facing, each blossom its
// true shape: a round head of small flowers, a trumpet. Here only their shapes
// (metres: x along the box, y up from its earth, z away from the wall); where
// they stand and what is drawn of them: flowers.js. The pictures of a leaf, of a
// blossom: scripts/make-flowers.py (three sheets of 8 x 4 cells).
import { mulberry32 } from './noise.js';

export const CELL_U = 0.15, CELL_V = 0.12; // a cell of a sheet, in the numbers of the shader (fronts.js)
export const SORTS = 4; // plants of each kind
export const WIDE = 0.27; // (m) the room of a plant in its box

const len = (a) => Math.hypot(a[0], a[1], a[2]) || 1;
const unit = (a) => {
  const l = len(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a + b k + c m + ...
const go = (a, ...more) => {
  const o = [a[0], a[1], a[2]];
  for (let i = 0; i < more.length; i += 2) for (let k = 0; k < 3; k++) o[k] += more[i][k] * more[i + 1];
  return o;
};

class Model {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.hue = []; // how far along the sheet the next colour is
    this.deep = []; // 0: outside, 1: in the middle of the plant
    this.fine = []; // every leaf bent
    this.plain = []; // a few metres away: the same corners, fewer of them
    this.shade = []; // for the shadow maps
    this.part = []; // (for the pictures from afar: 0 what stands up, 1 what hangs)
  }
  get size() {
    return this.p.length / 3;
  }
  put(p, n, cell, s, t, deep = 0, hue = 0) {
    const l = len(n);
    this.p.push(p[0], p[1], Math.max(-0.085, p[2]));
    this.n.push(n[0] / l, n[1] / l, n[2] / l);
    this.uv.push(CELL_U * ((cell % 8) + s), CELL_V * (3 - (cell >> 3) + t));
    this.hue.push(hue);
    this.deep.push(deep);
    this.part.push(0);
    return this.size - 1;
  }

  // A leaf: where its middle is, where its tip points, what it faces; folded
  // along its vein, its tip bent back. half: how much of the cell it takes across.
  leaf(c, tip, face, size, cell, { fold = 0.25, droop = 0.5, half = 0.5, deep = 0, rows = 3, plain = true, shade = true } = {}) {
    const N = unit(face), T = unit(go(tip, N, -dot(tip, N))), S = cross(T, N), w = size * half, id = [];
    for (let j = 0; j < rows; j++) for (let i = -1; i <= 1; i++) {
      const v = j / (rows - 1), b = Math.max(0, v - 0.25);
      const p = go(c, S, i * w, T, (v - 0.5) * size, N, fold * Math.abs(i) * w - droop * size * b * b);
      id.push(this.put(p, cross(go([0, 0, 0], S, 1, N, fold * i), go([0, 0, 0], T, 1, N, -2 * droop * b)), cell, 0.5 + i * half, v, deep));
    }
    for (let j = 0; j + 1 < rows; j++) for (let i = 0; i < 2; i++) this.four(this.fine, id[j * 3 + i], id[j * 3 + i + 1], id[j * 3 + i + 4], id[j * 3 + i + 3]);
    for (const [on, list] of [[plain, this.plain], [shade, this.shade]]) if (on) this.four(list, id[0], id[2], id[rows * 3 - 1], id[rows * 3 - 3]);
  }
  four(list, a, b, c, d) {
    list.push(a, b, c, a, c, d);
  }

  // A stalk through a few places; both: seen from the side as well.
  stalk(points, w, cell, band, { both = false, deep = 0, plain = false } = {}) {
    const s = (band + 0.5) / 8, e = 0.02;
    for (const side of both ? [[1, 0, 0], [0, 0, -1]] : [[1, 0, 0]]) {
      const id = [], n = both ? unit(side[0] ? [0, 0.2, 1] : [1, 0.2, 0]) : [0, 0.2, 1];
      points.forEach((p, k) => {
        const t = k / (points.length - 1), h = (w / 2) * (1 - 0.3 * t);
        id.push(this.put(go(p, side, -h), n, cell, s - e, 0.1 + 0.8 * t, deep), this.put(go(p, side, h), n, cell, s + e, 0.1 + 0.8 * t, deep));
      });
      for (let k = 0; k + 3 < id.length; k += 2) this.four(this.fine, id[k], id[k + 1], id[k + 3], id[k + 2]);
      if (plain && side[0]) this.four(this.plain, id[0], id[1], id[id.length - 1], id[id.length - 2]);
    }
  }

  // A small open flower: one picture, facing n.
  // (fine, plain, shade: in which lists)
  star(c, n, size, cell, turn, { deep = 0, hue = 0, fine = true, plain = true, shade = false, round = 0.35 } = {}) {
    const N = unit(n), A = unit(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), B = cross(N, A), id = [];
    for (let k = 0; k < 4; k++) {
      const a = turn + (k * Math.PI) / 2, D = go([0, 0, 0], A, Math.cos(a), B, Math.sin(a));
      id.push(this.put(go(c, D, size * 0.7071), go(N, D, round), cell, k === 0 || k === 3 ? 1 : 0, k < 2 ? 1 : 0, deep, hue));
    }
    // (turned round n: k = 0 is the upper right corner of the picture)
    for (const [on, list] of [[fine, this.fine], [plain, this.plain], [shade, this.shade]]) if (on) this.four(list, id[0], id[1], id[2], id[3]);
  }

  // What fills it: a tuft of many leaves in one picture, behind the others.
  tuft(c, n, size, cell, turn, deep = 0.9) {
    this.star(c, n, size, cell, turn, { deep, shade: true, round: 0.7 });
  }

  // A trumpet: its frill bent back, its throat, the tube behind it.
  trumpet(c, n, R, cell, turn, { deep = 0, tube = 12, green = null } = {}) {
    const K = 6, N = unit(n), A = unit(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), B = cross(N, A), H = 1;
    const D = (k) => {
      const a = turn + (k * 2 * Math.PI) / K;
      return go([0, 0, 0], A, Math.cos(a), B, Math.sin(a));
    };
    const at = (d, r) => [0.5 + 0.49 * r * dot(d, A), 0.5 + 0.49 * r * dot(d, B)];
    const m = this.put(go(c, N, -0.5 * R), N, cell, 0.5, 0.5, deep, H), a = [], b = [];
    for (let k = 0; k < K; k++) {
      const d = D(k), wave = 0.12 * Math.sin(k * 2.1 + turn * 3);
      a.push(this.put(go(c, d, 0.6 * R, N, -0.05 * R), go(N, d, -0.5), cell, ...at(d, 0.5), deep, H));
      b.push(this.put(go(c, d, 1.2 * R, N, (-0.16 + wave) * R), go(N, d, 0.55), cell, ...at(d, 1), deep, H));
    }
    for (let k = 0; k < K; k++) {
      const q = (k + 1) % K;
      this.fine.push(m, a[k], a[q]);
      this.four(this.fine, a[k], b[k], b[q], a[q]);
    }
    this.four(this.plain, b[0], b[1], b[2], b[3]);
    this.four(this.plain, b[0], b[3], b[4], b[5]);
    // the tube
    const lo = [], hi = [], s = 1 / 8, end = go(c, N, -1.5 * R, [0, -1, 0], 0.25 * R);
    for (let k = 0; k < 3; k++) {
      const d = D(k * 2);
      hi.push(this.put(go(c, d, 0.3 * R, N, -0.42 * R), go(d, N, -0.3), tube, s, 0.95, deep, 0.25));
      lo.push(this.put(go(end, d, 0.09 * R), go(d, N, -0.3), tube, s, 0.1, deep, 0.25));
    }
    for (let k = 0; k < 3; k++) this.four(this.fine, lo[k], lo[(k + 1) % 3], hi[(k + 1) % 3], hi[k]);
  }

  // what was made since `from` belongs to that part of the picture from afar
  parts(from, part) {
    for (let k = from; k < this.size; k++) this.part[k] = part;
  }
}

const mix = (a, b, t) => a + (b - a) * t;
const around = (rnd, k) => [(rnd() - 0.5) * k, (rnd() - 0.5) * k, (rnd() - 0.5) * k];

// Round leaves in a dome, a few heads of flowers on their stalks above it.
function geranium(rnd) {
  const M = new Model(), C = [0, 0.05, 0.02], G = [0.17, 0.15, 0.14], GOLD = 2.39996, a0 = rnd() * 6.3;
  const dir = (k, n, low) => {
    const y = 1 - ((k + 0.5) / n) * (1 + low), r = Math.sqrt(Math.max(0, 1 - y * y)), a = a0 + k * GOLD;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  const on = (d, k) => [C[0] + d[0] * G[0] * k, C[1] + d[1] * G[1] * k, C[2] + d[2] * G[2] * k];
  // (the dark ones in the middle)
  for (let k = 0; k < 11; k++) {
    const d = dir(k, 11, 0.6);
    if (d[2] < -0.7) continue;
    const c = on(d, 0.66 + 0.1 * rnd()), at = M.size;
    M.tuft(c, go(d, [0, 0.35, 0.25], 1, around(rnd, 0.5), 1), 0.17 + 0.02 * rnd(), 3, rnd() * 6.3);
    M.parts(at, c[1] < 0.045 ? 1 : 0);
  }
  for (let k = 0; k < 40; k++) {
    const d = dir(k, 40, 0.66), low = d[1] < 0.15;
    if (d[2] < -0.45 || (low && d[2] < 0)) continue;
    const c = on(d, 0.92 + 0.26 * rnd()), at = M.size, size = 0.066 + 0.026 * rnd();
    const face = go([d[0] * 0.75, d[1] * 0.75 + 0.42, d[2] * 0.75 + 0.18], around(rnd, 0.55), 1), tone = low ? (rnd() < 0.6 ? 1 : 2) : rnd() < 0.55 ? 0 : 1;
    M.leaf(c, go(d, [0, -1, 0], 0.55, around(rnd, 0.9), 1), face, size, tone + (rnd() < 0.5 ? 0 : 4), { fold: 0.12 + 0.3 * rnd(), droop: 0.15 + 0.45 * rnd(), deep: low ? 0.35 : 0.1, plain: k % 4 > 0, shade: k % 4 === 1 });
    if (rnd() < 0.4) M.stalk([[c[0] * 0.3, 0, 0.02], go(c, unit(face), -0.004)], 0.0032, 7, rnd() < 0.5 ? 1 : 2, { deep: 0.6 });
    M.parts(at, c[1] < 0.045 ? 1 : 0);
  }
  const heads = 3 + Math.floor(rnd() * 1.5);
  for (let q = 0; q < heads; q++) {
    const at = M.size, x = mix(-0.115, 0.115, (q + 0.25 + 0.5 * rnd()) / heads), front = q === 1 || rnd() < 0.25;
    const H = [x, front ? 0.16 + 0.07 * rnd() : 0.235 + 0.095 * rnd(), front ? 0.14 + 0.05 * rnd() : 0.03 + 0.07 * rnd()], foot = [x * 0.55, 0.04, 0.02], r = 0.033 + 0.012 * rnd();
    const U = unit(go([0, 0.75, front ? 0.65 : 0.3], [x, 0, 0], 2.5, around(rnd, 0.2), 1));
    M.stalk([foot, go(foot, [H[0] - foot[0], H[1] - foot[1], H[2] - foot[2]], 0.55, [0, 0.02, 0], 1), go(H, U, -r * 0.8)], 0.0042, 7, 1, { both: true, plain: true });
    const n = 19, S = unit(cross(Math.abs(U[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], U)), W = cross(U, S), t0 = rnd() * 6.3;
    for (let k = 0; k < n; k++) {
      const y = 1 - ((k + 0.4) / n) * 1.38, e = Math.sqrt(1 - y * y), a = t0 + k * GOLD, d = go([0, 0, 0], U, y, S, e * Math.cos(a), W, e * Math.sin(a));
      const under = y < 0.05;
      M.star(go(H, d, r * (0.88 + 0.26 * rnd())), go(d, U, 0.25, around(rnd, 0.45), 1), 0.0265 + 0.006 * rnd(), under ? 10 : rnd() < 0.62 - 0.4 * (1 - y) ? 8 : 9, rnd() * 6.3, { hue: 3, deep: under ? 0.6 : 0, plain: false });
    }
    // (from a few metres: five of them at once)
    for (let k = 0; k < 5; k++) {
      const a = t0 + k * 1.571, d = k > 3 ? U : go([0, 0, 0], U, 0.42, S, 0.9 * Math.cos(a), W, 0.9 * Math.sin(a));
      M.star(go(H, d, r * (k > 3 ? 0.95 : 0.72)), d, r * 1.55, 14, a, { hue: 1, fine: false, shade: k > 2 });
    }
    // (what carries them, from below)
    for (let k = 0; k < 4; k++) {
      const a = t0 + k * 1.57;
      M.stalk([go(H, U, -r * 0.85), go(H, U, -r * 0.1, S, r * 0.8 * Math.cos(a), W, r * 0.8 * Math.sin(a))], 0.0022, 7, 0, { deep: 0.3 });
    }
    M.parts(at, 0);
  }
  return M;
}

// What falls over the front of its box: from the earth over the edge and down.
const FALL = [[-0.05, 0.07], [0.0, 0.125], [0.075, 0.115], [0.125, 0.03], [0.14, -0.08], [0.135, -0.19], [0.12, -0.29]];
function fall(s) {
  const q = Math.min(FALL.length - 1.001, s * (FALL.length - 1)), k = Math.floor(q), t = q - k, a = FALL[Math.max(0, k - 1)], b = FALL[k], c = FALL[k + 1], d = FALL[Math.min(FALL.length - 1, k + 2)];
  const at = (i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t);
  const z = at(0), y = at(1), e = 0.02, z1 = z + (c[0] - b[0]) * e, y1 = y + (c[1] - b[1]) * e, l = Math.hypot(z1 - z, y1 - y) || 1;
  // (place, along, out)
  return { p: [0, y, z], t: [0, (y1 - y) / l, (z1 - z) / l], n: unit([0, (z1 - z) / l, -(y1 - y) / l]) };
}

// Egg-shaped leaves and trumpets, in a cushion that spills over.
function petunia(rnd) {
  const M = new Model(), reach = 0.78 + 0.22 * rnd();
  const place = (k, n, out) => {
    const s = ((k + 0.15 + 0.7 * rnd()) / n) * reach, f = fall(s), half = 0.15 * (1 - 0.42 * s * s), x = (((k * 0.618034 + 0.13) % 1) * 2 - 1) * half + (rnd() - 0.5) * 0.02;
    return { s, x, f, c: go([x, f.p[1], f.p[2]], f.n, out) };
  };
  for (let k = 0; k < 11; k++) {
    const s = ((k + 0.3 + 0.4 * rnd()) / 11) * reach * 0.97, f = fall(s), x = (k % 2 ? 1 : -1) * (0.055 + 0.02 * rnd()) * (1 - 0.6 * s * s), at = M.size;
    M.tuft(go([x, f.p[1], f.p[2]], f.n, -0.016 - 0.012 * rnd()), go(f.n, [x * 5, 0.25, 0], 1, around(rnd, 0.5), 1), 0.165 - 0.045 * s, 3, rnd() * 6.3);
    M.parts(at, s > 0.42 ? 1 : 0);
  }
  for (let k = 0; k < 46; k++) {
    const { x, f, c, s } = place(k, 46, 0.002 + 0.018 * rnd()), at = M.size, young = rnd() < 0.18;
    M.leaf(c, go(f.t, [x * 4, 0, 0], 1, around(rnd, 1.5), 1), go(f.n, [x * 2, 0.35, 0], 1, around(rnd, 0.75), 1), 0.045 + 0.018 * rnd(), young ? 13 : rnd() < 0.5 ? 0 : rnd() < 0.6 ? 1 : 14, { rows: 2, half: 0.31, fold: 0.2 + 0.35 * rnd(), droop: 0.6, deep: 0.15, plain: k % 4 > 0, shade: k % 5 === 1 });
    M.parts(at, s > 0.42 ? 1 : 0);
  }
  const n = 13 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const { x, f, c, s } = place(k * 1.0 + 0.2, n + 0.4, 0.034 + 0.012 * rnd()), at = M.size, back = rnd() < 0.3;
    M.trumpet(c, go(f.n, [x * 2.5, 0.3, 0.35], 1, around(rnd, 0.55), 1), 0.027 + 0.008 * rnd(), back ? 8 : 4, rnd() * 6.3, { deep: back ? 0.25 : 0 });
    M.parts(at, s > 0.42 ? 1 : 0);
  }
  return M;
}

// Leaves with five points, on stems that fall as far as they like; small white
// flowers here and there.
function ivy(rnd, sort) {
  const M = new Model(), rim = sort === 3, tone = (d) => (rim ? (d ? 5 : 4) : d ? (rnd() < 0.6 ? 2 : 1) : rnd() < 0.5 ? 0 : rnd() < 0.55 ? 1 : 6);
  for (let k = 0; k < 9; k++) {
    const f = fall(0.03 + 0.52 * ((k + rnd()) / 9)), x = (((k * 0.618034) % 1) * 2 - 1) * 0.085;
    M.tuft(go([x, f.p[1] - 0.012, f.p[2]], f.n, -0.02 - 0.01 * rnd()), go(f.n, [x * 5, 0.4, 0], 1, around(rnd, 0.5), 1), 0.16, rim ? 13 : 12, rnd() * 6.3);
  }
  for (let k = 0; k < 26; k++) {
    const f = fall(0.02 + 0.46 * ((k + rnd()) / 26)), x = (((k * 0.618034 + 0.3) % 1) * 2 - 1) * 0.15, c = go([x, f.p[1] - 0.012, f.p[2]], f.n, 0.004 + 0.02 * rnd());
    M.leaf(c, go([x * 4, -0.5, 0.6], around(rnd, 1.3), 1), go(f.n, [x * 2, 0.5, 0.1], 1, around(rnd, 0.7), 1), 0.05 + 0.02 * rnd(), tone(rnd() < 0.25), { rows: 2, fold: 0.18 + 0.2 * rnd(), droop: 0.5, deep: 0.1, plain: k % 4 > 0, shade: k % 5 === 1 });
  }
  const stems = 3 + (rnd() < 0.5 ? 1 : 0), flower = (c, n, d = 0) => M.star(c, go(n, around(rnd, 0.6), 1), 0.021 + 0.005 * rnd(), rnd() < 0.75 ? 8 : 9, rnd() * 6.3, { hue: 2, deep: d });
  for (let k = 0; k < 4; k++) {
    const f = fall(0.08 + 0.36 * rnd()), x = (rnd() - 0.5) * 0.28;
    flower(go([x, f.p[1], f.p[2]], f.n, 0.028), go(f.n, [0, 0.4, 0.2], 1));
  }
  const hang = M.size;
  for (let q = 0; q < stems; q++) {
    const x0 = mix(-0.125, 0.125, (q + 0.2 + 0.6 * rnd()) / stems), L = [0.52, 0.24, 0.40, 0.17][(q + sort) % 4] * (0.85 + 0.3 * rnd()), sway = (rnd() - 0.5) * 0.12, z0 = 0.11 + 0.025 * rnd(), phase = rnd() * 6.3;
    // (over the edge, then down, a little away from the wood)
    const at = (d) => [x0 + sway * (d / 0.5) + 0.012 * Math.sin(phase + d * 16), d < 0.05 ? 0.075 - 14 * d * d : 0.075 - 0.035 - (d - 0.05), z0 + 0.012 * Math.sin(phase * 2 + d * 11) - (d < 0.05 ? (0.05 - d) * 1.3 : 0) + 0.03 * Math.min(1, d * 5) - 0.03 * d];
    const steps = Math.max(3, Math.round(L / 0.085)), pts = [];
    for (let k = 0; k <= steps; k++) pts.push(at((k / steps) * L));
    M.stalk(pts, 0.0032, 7, rnd() < 0.5 ? 5 : 3, { plain: true, deep: 0.2 });
    const n = Math.round(L / 0.027);
    for (let k = 0; k < n; k++) {
      const d = ((k + 0.7) / n) * L, p = at(d), side = k % 2 ? 1 : -1, end = k / n, size = (0.06 - 0.024 * end) * (0.85 + 0.3 * rnd()), young = !rim && end > 0.72;
      const F = go([side * 0.45, 0.35, 1], around(rnd, 0.9), 1), c = go(p, [side, -0.25, 0.25], size * 0.42);
      M.leaf(c, go([side * 0.75, -1, 0.1], around(rnd, 0.7), 1), F, size, young ? 6 : tone(rnd() < 0.22), { rows: 2, fold: 0.15 + 0.25 * rnd(), droop: 0.55, deep: 0.05, shade: k % 2 === 0 });
      if (rnd() < 0.13) flower(go(p, [side * -0.4, 0, 1], 0.02), [side * -0.3, 0.3, 1]);
    }
  }
  M.parts(hang, 1);
  return M;
}

let shapes = null;
/** The plants: [kind 0 geranium, 1 petunia, 2 ivy][sort], ready to be put down. */
export function plantShapes() {
  if (shapes) return shapes;
  shapes = [geranium, petunia, ivy].map((make, k) => Array.from({ length: SORTS }, (_, s) => {
    const M = make(mulberry32(977 * (k + 1) + 31 * s), s);
    return { size: M.size, p: new Float32Array(M.p), n: new Float32Array(M.n), uv: new Float32Array(M.uv), hue: new Float32Array(M.hue), deep: new Float32Array(M.deep), part: M.part, fine: new Uint16Array(M.fine), plain: new Uint16Array(M.plain), shade: new Uint16Array(M.shade) };
  }));
  return shapes;
}

// From afar: two pictures of it. Which cell, and what they show: [x0, y0, x1, y1].
export const AFAR = [
  [[-0.19, 0.0, 0.19, 0.37], [-0.19, -0.13, 0.19, 0.15]],
  [[-0.19, -0.02, 0.19, 0.22], [-0.19, -0.33, 0.19, 0.12]],
  [[-0.19, -0.04, 0.19, 0.19], [-0.2, -0.53, 0.2, 0.1]],
];
export const HUES = [2, 4, 2]; // (colours of each kind)
export const afarCell = (kind, sort, hue, part) => 16 + (kind === 1 ? hue * 4 + (sort % 2) * 2 : hue * 8 + sort * 2) + part;
