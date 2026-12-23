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

const len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1;
const unit = (a) => {
  const l = len(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a + b k + c m + ...
const O = [0, 0, 0];
const go = (a, b, k, c = O, m = 0, d = O, q = 0, e = O, r = 0) => [a[0] + b[0] * k + c[0] * m + d[0] * q + e[0] * r, a[1] + b[1] * k + c[1] * m + d[1] * q + e[1] * r, a[2] + b[2] * k + c[2] * m + d[2] * q + e[2] * r];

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
      id.push(this.put(p, cross(go(O, S, 1, N, fold * i), go(O, T, 1, N, -2 * droop * b)), cell, 0.5 + i * half, v, deep));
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
      const a = turn + (k * Math.PI) / 2, D = go(O, A, Math.cos(a), B, Math.sin(a));
      id.push(this.put(go(c, D, size * 0.7071), go(N, D, round), cell, k === 0 || k === 3 ? 1 : 0, k < 2 ? 1 : 0, deep, hue));
    }
    // (turned round n: k = 0 is the upper right corner of the picture)
    for (const [on, list] of [[fine, this.fine], [plain, this.plain], [shade, this.shade]]) if (on) this.four(list, id[0], id[1], id[2], id[3]);
  }

  // What fills it: a tuft of many small leaves in one picture, behind the others.
  tuft(c, n, size, cell, turn, deep = 0.9) {
    this.star(c, n, size, cell, turn, { deep, shade: true, round: 0.7 });
  }

  // A trumpet: five round lobes, its rim in waves, its throat, the tube behind it.
  // R: half as wide as the flower
  trumpet(c, n, R, cell, turn, { deep = 0, tube = 12 } = {}) {
    const N = unit(n), A = unit(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), B = cross(N, A), H = 1, a = [], b = [];
    const D = (t) => go(O, A, Math.cos(turn + t), B, Math.sin(turn + t));
    const at = (t, r) => [0.5 + 0.5 * r * Math.sin(t), 0.5 + 0.5 * r * Math.cos(t)];
    const m = this.put(go(c, N, -0.36 * R), N, cell, 0.5, 0.5, deep, H);
    for (let k = 0; k < 10; k++) {
      const t = (k * Math.PI) / 5, d = D(t), lobe = k % 2 === 0;
      if (lobe) a.push(this.put(go(c, d, 0.52 * R, N, -0.03 * R), go(N, d, -0.22), cell, ...at(t, 0.44), deep, H));
      b.push(this.put(go(c, d, 1.13 * R, N, ((lobe ? -0.3 : -0.1) + 0.1 * Math.sin(k * 2.7 + turn * 5)) * R), go(N, d, lobe ? 0.5 : 0.12), cell, ...at(t, 0.95), deep, H));
    }
    for (let k = 0; k < 5; k++) {
      const q = (k + 1) % 5, i = 2 * k;
      this.fine.push(m, a[k], a[q], a[k], b[i], b[i + 1], a[k], b[i + 1], a[q], a[q], b[i + 1], b[(i + 2) % 10]);
    }
    // (from a few metres: its picture alone)
    this.star(go(c, N, -0.1 * R), N, 2.33 * R, cell, turn, { deep, hue: H, fine: false });
    // the tube
    const lo = [], hi = [], s = 1 / 8, end = go(c, N, -1.6 * R, [0, -1, 0], 0.25 * R);
    for (let k = 0; k < 3; k++) {
      const d = D(k * 2.0944);
      hi.push(this.put(go(c, d, 0.3 * R, N, -0.3 * R), go(d, N, -0.3), tube, s, 0.95, deep, 0.25));
      lo.push(this.put(go(end, d, 0.1 * R), go(d, N, -0.3), tube, s, 0.05, deep, 0.25));
    }
    for (let k = 0; k < 3; k++) this.four(this.fine, lo[k], lo[(k + 1) % 3], hi[(k + 1) % 3], hi[k]);
  }

  // A flower to come: a slender bud.
  bud(c, n, long, tube, { deep = 0 } = {}) {
    const N = unit(n), A = unit(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)), B = cross(N, A), lo = [], hi = [], s = 1 / 8;
    for (let k = 0; k < 3; k++) {
      const a = k * 2.0944, d = go(O, A, Math.cos(a), B, Math.sin(a));
      lo.push(this.put(go(c, d, 0.06 * long), go(d, N, -0.3), tube, s, 0.02, deep, 0.25));
      hi.push(this.put(go(c, N, 0.66 * long, d, 0.14 * long), go(d, N, 0.2), tube, s, 0.75, deep, 0.25));
    }
    const tip = this.put(go(c, N, long), N, tube, s, 0.97, deep, 0.25);
    for (let k = 0; k < 3; k++) {
      const q = (k + 1) % 3;
      this.four(this.fine, lo[k], lo[q], hi[q], hi[k]);
      this.fine.push(hi[k], hi[q], tip);
    }
  }

  // what was made since `from` belongs to that part of the picture from afar
  parts(from, part) {
    for (let k = from; k < this.size; k++) this.part[k] = part;
  }
}

const mix = (a, b, t) => a + (b - a) * t;
const around = (rnd, k) => [(rnd() - 0.5) * k, (rnd() - 0.5) * k, (rnd() - 0.5) * k];
const GOLD = 2.39996;

// What falls over the front of its box: from the earth over the edge and down.
const FALL = [[-0.05, 0.07], [0.0, 0.125], [0.075, 0.115], [0.125, 0.03], [0.14, -0.08], [0.135, -0.19], [0.12, -0.29]];
function fall(s) {
  const q = Math.min(FALL.length - 1.001, s * (FALL.length - 1)), k = Math.floor(q), t = q - k, a = FALL[Math.max(0, k - 1)], b = FALL[k], c = FALL[k + 1], d = FALL[Math.min(FALL.length - 1, k + 2)];
  const at = (i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t * t + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t * t * t);
  const z = at(0), y = at(1), e = 0.02, z1 = z + (c[0] - b[0]) * e, y1 = y + (c[1] - b[1]) * e, l = Math.hypot(z1 - z, y1 - y) || 1;
  // (place, along, out)
  return { p: [0, y, z], t: [0, (y1 - y) / l, (z1 - z) / l], n: unit([0, (z1 - z) / l, -(y1 - y) / l]) };
}
// The k-th of n places spread over that curve, between two parts of it (s), so
// wide on each side, so far out of it.
function spread(rnd, k, n, from, to, wide, out, a0) {
  const s = mix(from, to, (k + 0.1 + 0.8 * rnd()) / n), f = fall(s), x = (((k * 0.618034 + a0) % 1) * 2 - 1) * wide + (rnd() - 0.5) * 0.02;
  return { s, x, f, c: go([x, f.p[1], f.p[2]], f.n, out) };
}

// (between two plants: no wood of the box to be seen)
function hem(M, rnd, cell) {
  for (let k = 0; k < 4; k++) {
    const f = fall(k < 2 ? 0.53 : 0.67), side = k % 2 ? 1 : -1, at = M.size;
    M.tuft(go([side * (0.125 + 0.015 * rnd()), f.p[1], f.p[2]], f.n, -0.03), go(f.n, [side * 0.35, 0.2, 0], 1, around(rnd, 0.4), 1), 0.14, cell, rnd() * 6.3);
    M.parts(at, 1);
  }
}

// Stems that hang in front of the box, each one as long as it likes, a little
// away from the wood: many leaves near the box, small and few ones at the end.
// cell: the picture of the stem; step: from leaf to leaf; leaf(place, side, how far
// along 0..1, k, the stem's own number); last(place, a little before) at its end.
function trails(M, rnd, lengths, step, cell, band, leaf, last) {
  const n = lengths.length;
  lengths.forEach((long, q) => {
    const L = long * (0.85 + 0.3 * rnd()), x0 = mix(-0.13, 0.13, (q + 0.15 + 0.7 * rnd()) / n), sway = (rnd() - 0.5) * 0.14, z0 = 0.105 + 0.035 * rnd(), phase = rnd() * 6.3;
    const at = (d) => [x0 + sway * (d / 0.5) + 0.011 * Math.sin(phase + d * 16), d < 0.05 ? 0.075 - 14 * d * d : 0.04 - (d - 0.05), z0 + 0.011 * Math.sin(phase * 2 + d * 11) - (d < 0.05 ? (0.05 - d) * 1.3 : 0) + 0.03 * Math.min(1, d * 5) - 0.03 * d];
    const steps = Math.max(3, Math.round(L / 0.09)), pts = [], from = M.size;
    for (let k = 0; k <= steps; k++) pts.push(at((k / steps) * L));
    M.stalk(pts, 0.0030, cell, band(), { plain: true, deep: 0.2 });
    const m = Math.round(L / step);
    for (let k = 0; k < m; k++) {
      const t = ((k + 0.6) / m) ** 1.35;
      leaf(at(t * L), k % 2 ? 1 : -1, t, k, q);
    }
    if (last) last(at(L), at(L * 0.9));
    M.parts(from, 1);
  });
}

// Round leaves in a dome and over the edge, heads of flowers on their stalks above
// it, a few stems that hang.
function geranium(rnd, sort) {
  const M = new Model(), C = [0, 0.045, 0.02], G = [0.165, 0.14, 0.14], a0 = rnd() * 6.3, b0 = rnd();
  const dir = (k, n, low) => {
    const y = 1 - ((k + 0.5) / n) * (1 + low), r = Math.sqrt(Math.max(0, 1 - y * y)), a = a0 + k * GOLD;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  const on = (d, k) => [C[0] + d[0] * G[0] * k, C[1] + d[1] * G[1] * k, C[2] + d[2] * G[2] * k];
  const part = (at, c) => M.parts(at, c[1] < 0.045 ? 1 : 0);
  // (the dark ones in the middle)
  for (let k = 0; k < 11; k++) {
    const d = dir(k, 11, 0.5);
    if (d[2] < -0.7) continue;
    const c = on(d, 0.68 + 0.1 * rnd()), at = M.size;
    M.tuft(c, go(d, [0, 0.35, 0.25], 1, around(rnd, 0.5), 1), 0.165 + 0.02 * rnd(), 3, rnd() * 6.3);
    part(at, c);
  }
  for (let k = 0; k < 7; k++) {
    const { c, f, x } = spread(rnd, k, 7, 0.44, 0.7, 0.13, -0.012, b0), at = M.size;
    M.tuft(c, go(f.n, [x * 3, 0.3, 0], 1, around(rnd, 0.4), 1), 0.15, 3, rnd() * 6.3);
    part(at, c);
  }
  for (let k = 0; k < 46; k++) {
    const d = dir(k, 46, 0.45), low = d[1] < 0.2;
    if (d[2] < -0.5 || (low && d[2] < 0)) continue;
    const c = on(d, 0.9 + 0.28 * rnd()), at = M.size, size = 0.044 + 0.032 * rnd();
    const face = go([d[0] * 0.75, d[1] * 0.75 + 0.42, d[2] * 0.75 + 0.18], around(rnd, 0.6), 1), tone = low ? (rnd() < 0.6 ? 1 : 2) : rnd() < 0.55 ? 0 : 1;
    M.leaf(c, go(d, [0, -1, 0], 0.55, around(rnd, 0.9), 1), face, size, tone + (rnd() < 0.5 ? 0 : 4), { rows: size > 0.058 ? 3 : 2, fold: 0.12 + 0.3 * rnd(), droop: 0.15 + 0.45 * rnd(), deep: low ? 0.35 : 0.1, plain: k % 5 > 1, shade: k % 4 === 1 });
    if (rnd() < 0.3) M.stalk([[c[0] * 0.3, 0, 0.02], go(c, unit(face), -0.004)], 0.0030, 7, rnd() < 0.5 ? 1 : 2, { deep: 0.6 });
    part(at, c);
  }
  hem(M, rnd, 3);
  // (those that hide the edge of the box)
  for (let k = 0; k < 20; k++) {
    const { c, f, x } = spread(rnd, k, 20, 0.42, 0.72, 0.145, 0.006 + 0.022 * rnd(), b0 + 0.4), at = M.size;
    M.leaf(c, go(f.t, [x * 4, 0, 0], 1, around(rnd, 1.1), 1), go(f.n, [x * 2, 0.45, 0], 1, around(rnd, 0.7), 1), 0.038 + 0.026 * rnd(), (rnd() < 0.5 ? 1 : 0) + (rnd() < 0.5 ? 0 : 4), { rows: 2, fold: 0.12 + 0.3 * rnd(), droop: 0.4, deep: 0.25, plain: k % 3 > 0, shade: k % 4 === 1 });
    part(at, c);
  }
  const head = (H, U, r, foot) => {
    const at = M.size;
    if (foot) M.stalk([foot, go(foot, [H[0] - foot[0], H[1] - foot[1], H[2] - foot[2]], 0.55, [0, 0.02, 0], 1), go(H, U, -r * 0.8)], 0.0036, 7, 1, { both: true, plain: true });
    const n = Math.round(11 + r * 260), S = unit(cross(Math.abs(U[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], U)), W = cross(U, S), t0 = rnd() * 6.3;
    for (let k = 0; k < n; k++) {
      const y = 1 - ((k + 0.4) / n) * 1.42, e = Math.sqrt(Math.max(0, 1 - y * y)), a = t0 + k * GOLD, d = go(O, U, y, S, e * Math.cos(a), W, e * Math.sin(a));
      const under = y < 0.05;
      M.star(go(H, d, r * (0.86 + 0.24 * rnd())), go(d, U, 0.25, around(rnd, 0.5), 1), 0.0255 + 0.007 * rnd(), under ? 10 : rnd() < 0.6 - 0.4 * (1 - y) ? 8 : 9, rnd() * 6.3, { hue: 3, deep: under ? 0.6 : 0, plain: false });
    }
    // (five of them at once: from a few metres, and between the others)
    for (let k = 0; k < 5; k++) {
      const a = t0 + k * 1.571, d = k > 3 ? U : go(O, U, 0.42, S, 0.9 * Math.cos(a), W, 0.9 * Math.sin(a));
      M.star(go(H, d, r * (k > 3 ? 0.72 : 0.62)), d, r * 1.6, 14, a, { hue: 1, deep: 0.3, shade: k > 2 });
    }
    // (what carries them, from below)
    for (let k = 0; k < 3; k++) {
      const a = t0 + k * 2.09;
      M.stalk([go(H, U, -r * 0.85), go(H, U, -r * 0.1, S, r * 0.8 * Math.cos(a), W, r * 0.8 * Math.sin(a))], 0.0022, 7, 0, { deep: 0.3 });
    }
    M.parts(at, H[1] < 0.06 ? 1 : 0);
  };
  const heads = 5 + (rnd() < 0.4 ? 1 : 0);
  for (let q = 0; q < heads; q++) {
    const x = mix(-0.135, 0.135, (((q * 2) % heads) + 0.2 + 0.6 * rnd()) / heads), front = q % 3 === 1;
    const H = [x, front ? 0.10 + 0.08 * rnd() : 0.19 + 0.11 * rnd(), front ? 0.15 + 0.03 * rnd() : 0.02 + 0.09 * rnd()];
    head(H, unit(go([0, 0.75, front ? 0.75 : 0.3], [x, 0, 0], 2.5, around(rnd, 0.25), 1)), 0.026 + 0.015 * rnd(), [x * 0.55, 0.04, 0.02]);
  }
  trails(M, rnd, [[0.34, 0.23, 0.29], [0.25, 0.38, 0.2], [0.2, 0.28, 0.42], [0.3, 0.2, 0.24]][sort], 0.021, 7, () => (rnd() < 0.5 ? 1 : 2), (p, side, t, k, q) => {
    const size = mix(0.058, 0.024, t) * (0.8 + 0.4 * rnd());
    if (q === sort % 3 && k === 6) head(go(p, [side * 0.2, 0.35, 1], 0.055), unit(go([side * 0.2, 0.55, 1], around(rnd, 0.5), 1)), 0.022 + 0.006 * rnd(), p);
    M.leaf(go(p, [side, -0.2, 0.3], size * 0.45), go([side * 0.8, -1, 0.1], around(rnd, 0.8), 1), go([side * 0.45, 0.45, 1], around(rnd, 0.8), 1), size, (rnd() < 0.3 ? 1 : 0) + (rnd() < 0.5 ? 0 : 4), { rows: 2, fold: 0.15 + 0.25 * rnd(), droop: 0.4, deep: 0.1, plain: k % 2 === 0, shade: k % 3 === 0 });
  });
  return M;
}

// Egg-shaped leaves and trumpets, in a cushion that spills over, then in stems.
function petunia(rnd, sort) {
  const M = new Model(), a0 = rnd(), b0 = rnd(), c0 = rnd();
  const part = (at, s) => M.parts(at, s > 0.5 ? 1 : 0);
  for (let k = 0; k < 18; k++) {
    const { c, f, x, s } = spread(rnd, k, 18, 0.02, 0.73, 0.125, -0.018 - 0.012 * rnd(), a0), at = M.size;
    M.tuft(c, go(f.n, [x * 4, 0.25, 0], 1, around(rnd, 0.5), 1), 0.15 + 0.02 * rnd(), 3, rnd() * 6.3);
    part(at, s);
  }
  hem(M, rnd, 3);
  // (a dark layer, flat, then those in the light: of all sizes)
  for (let k = 0; k < 24; k++) {
    const { c, f, x, s } = spread(rnd, k, 24, 0.1, 0.74, 0.145, -0.012 + 0.014 * rnd(), b0), at = M.size;
    M.leaf(c, go(f.t, [x * 4, 0, 0], 1, around(rnd, 1.8), 1), go(f.n, [x * 2, 0.25, 0], 1, around(rnd, 0.9), 1), 0.034 + 0.018 * rnd(), rnd() < 0.5 ? 14 : 2, { rows: 2, half: 0.31, fold: 0.15, droop: 0.4, deep: 0.6, plain: k % 3 === 0, shade: k % 3 === 0 });
    part(at, s);
  }
  const leaf = (c, tip, face, size, on) => {
    const young = size < 0.036 && rnd() < 0.45;
    M.leaf(c, tip, face, size, young ? 13 : rnd() < 0.62 ? 0 : 1, { rows: 2, half: 0.31, fold: 0.2 + 0.35 * rnd(), droop: 0.4 + 0.5 * rnd(), deep: 0.1, ...on });
  };
  for (let k = 0; k < 50; k++) {
    const { c, f, x, s } = spread(rnd, k, 50, 0.02, 0.76, 0.15, 0.004 + 0.02 * rnd(), c0), at = M.size;
    leaf(c, go(f.t, [x * 4, 0, 0], 1, around(rnd, 1.6), 1), go(f.n, [x * 2, 0.35, 0], 1, around(rnd, 0.8), 1), 0.026 + 0.03 * rnd() ** 1.3, { plain: k % 7 > 0, shade: k % 5 === 1 });
    part(at, s);
  }
  // the flowers, two or three side by side, each one its own way; some of them
  // are seen from the side, or from behind
  const flower = (c, n, small = 1) => {
    const back = rnd() < 0.3;
    M.trumpet(c, n, (0.0235 + 0.0065 * rnd()) * small, back ? 8 : 4, rnd() * 6.3, { deep: back ? 0.25 : 0 });
  };
  for (let g = 0; g < 6; g++) {
    const { f, x, s } = spread(rnd, g, 6, 0.1, 0.76, 0.115, 0, a0 + 0.5), m = rnd() < 0.5 ? 3 : 2, t0 = rnd() * 6.3, at = M.size;
    for (let q = 0; q < m; q++) {
      const a = t0 + (q * 6.283) / m, r = m === 3 ? 0.034 : 0.028, ex = r * Math.cos(a), es = r * Math.sin(a), side = (g * 3 + q) % 6 === 4 ? 2.4 : 1;
      const c = go([x + ex, f.p[1], f.p[2]], f.t, es, f.n, 0.03 + 0.014 * rnd());
      flower(c, go(f.n, [1, 0, 0], (x * 2.5 + ex * 13) * side, f.t, es * 13 * side, [0, 0.25, 0.3], 1, around(rnd, 0.5), 1));
    }
    part(at, s);
  }
  for (let k = 0; k < 5; k++) {
    const { c, f, x, s } = spread(rnd, k, 5, 0.06, 0.7, 0.13, 0.012, b0 + 0.3), at = M.size;
    M.bud(c, go(f.n, [x * 3, 0.5, 0.1], 1, around(rnd, 1.1), 1), 0.030 + 0.012 * rnd(), 12);
    part(at, s);
  }
  trails(M, rnd, [[0.46, 0.27, 0.37, 0.22], [0.25, 0.42, 0.20, 0.34, 0.27], [0.33, 0.23, 0.50, 0.28], [0.21, 0.36, 0.26, 0.44, 0.24]][sort], 0.0195, 15, () => (rnd() < 0.5 ? 1 : 2), (p, side, t, k) => {
    const size = mix(0.052, 0.024, t) * (0.8 + 0.4 * rnd());
    leaf(go(p, [side, -0.2, 0.25], size * 0.45), go([side * 0.8, -1, 0.1], around(rnd, 0.9), 1), go([side * 0.45, 0.35, 1], around(rnd, 0.9), 1), size, { plain: k % 2 === 0, shade: k % 3 === 0 });
    if ((k === 5 || k === 9 || k === 14) && rnd() < 0.7) flower(go(p, [side * -0.5, 0, 1], 0.026), go([side * -0.5, 0.15, 1], around(rnd, 0.8), 1), 0.95 - 0.2 * t);
  }, (p, before) => {
    M.bud(p, go([p[0] - before[0], (p[1] - before[1]) * 0.6, 0.02], around(rnd, 0.02), 1), 0.028, 12);
  });
  return M;
}

// Leaves with five points, on stems that fall as far as they like; small white
// flowers here and there.
function ivy(rnd, sort) {
  const M = new Model(), rim = sort === 3, a0 = rnd(), b0 = rnd(), tone = (d) => (rim ? (d ? 5 : 4) : d ? (rnd() < 0.6 ? 2 : 1) : rnd() < 0.5 ? 0 : rnd() < 0.6 ? 1 : 6);
  const part = (at, s) => M.parts(at, s > 0.52 ? 1 : 0);
  for (let k = 0; k < 15; k++) {
    const { c, f, x, s } = spread(rnd, k, 15, 0.03, 0.71, 0.125, -0.024 - 0.012 * rnd(), a0), at = M.size;
    M.tuft(c, go(f.n, [x * 4, 0.35, 0], 1, around(rnd, 0.5), 1), 0.15 + 0.02 * rnd(), rim ? 13 : 12, rnd() * 6.3);
    part(at, s);
  }
  hem(M, rnd, rim ? 13 : 12);
  for (let k = 0; k < 46; k++) {
    const { c, f, x, s } = spread(rnd, k, 46, 0.02, 0.66, 0.15, -0.012 + 0.026 * rnd(), b0), at = M.size;
    M.leaf(c, go([x * 4, -0.5, 0.6], around(rnd, 1.3), 1), go(f.n, [x * 2, 0.5, 0.1], 1, around(rnd, 0.7), 1), 0.034 + 0.024 * rnd(), tone(rnd() < 0.3), { rows: 2, fold: 0.18 + 0.2 * rnd(), droop: 0.5, deep: 0.1, plain: k % 5 > 1, shade: k % 5 === 1 });
    part(at, s);
  }
  const flower = (c, n) => M.star(c, go(n, around(rnd, 0.6), 1), 0.019 + 0.005 * rnd(), rnd() < 0.75 ? 8 : 9, rnd() * 6.3, { hue: 2 });
  for (let k = 0; k < 5; k++) {
    const { c, f, s } = spread(rnd, k, 5, 0.08, 0.6, 0.14, 0.022, a0 + 0.3), at = M.size;
    flower(c, go(f.n, [0, 0.4, 0.2], 1));
    part(at, s);
  }
  trails(M, rnd, [[0.55, 0.28, 0.42, 0.2, 0.34, 0.48], [0.3, 0.5, 0.22, 0.6, 0.36, 0.26], [0.24, 0.38, 0.62, 0.3, 0.45, 0.2], [0.44, 0.24, 0.34, 0.56, 0.28, 0.38]][sort], 0.021, 7, () => (rnd() < 0.5 ? 5 : 3), (p, side, t, k) => {
    const size = mix(0.052, 0.024, t) * (0.8 + 0.4 * rnd());
    M.leaf(go(p, [side, -0.25, 0.25], size * 0.42), go([side * 0.75, -1, 0.1], around(rnd, 0.7), 1), go([side * 0.45, 0.35, 1], around(rnd, 0.9), 1), size, !rim && t > 0.7 ? 6 : tone(rnd() < 0.25), { rows: 2, fold: 0.15 + 0.25 * rnd(), droop: 0.55, deep: 0.05, plain: k % 3 > 0, shade: k % 3 === 0 });
    if (rnd() < 0.07) flower(go(p, [side * -0.4, 0, 1], 0.02), [side * -0.3, 0.3, 1]);
  });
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
  [[-0.2, 0.0, 0.2, 0.36], [-0.2, -0.36, 0.2, 0.15]],
  [[-0.2, -0.02, 0.2, 0.22], [-0.2, -0.42, 0.2, 0.12]],
  [[-0.2, -0.04, 0.2, 0.19], [-0.2, -0.58, 0.2, 0.1]],
];
export const HUES = [2, 4, 2]; // (colours of each kind)
export const afarCell = (kind, sort, hue, part) => 16 + (kind === 1 ? hue * 4 + (sort % 2) * 2 : hue * 8 + sort * 2) + part;
