// The aerial photo, made ready to be the ground seen from the road.
import { waterBox } from './waterways.js';
import { perf } from '../perf/perf.js';
import { atOnce } from './slices.js';

// ---------------------------------------------------------------- banks ---
// The shore of the rivers and lakes: a strip of gravel and earth along the
// outline (the photo is a few metres off at times, and its blue-green water
// would climb the bank).
export function paintBanks(ctx, C, geo, x0, z0, S) {
  if (!geo.water || !geo.water.length) return;
  const k = C / S;
  for (const w of geo.water) {
    const b = waterBox(w);
    if (b[2] < x0 - 8 || b[0] > x0 + S + 8 || b[3] < z0 - 8 || b[1] > z0 + S + 8) continue;
    const p = w.pts, lake = w.kind === 'l';
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo((p[0] - x0) * k, (p[1] - z0) * k);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo((p[i] - x0) * k, (p[i + 1] - z0) * k);
    ctx.closePath();
    ctx.strokeStyle = lake ? '#7a725d' : '#6c6754';
    for (const [m, a] of lake ? [[9, 0.3], [6, 0.45], [3.4, 0.6]] : [[4, 0.3], [2.4, 0.45], [1.2, 0.5]]) {
      ctx.globalAlpha = a;
      ctx.lineWidth = m * k;
      ctx.stroke();
    }
    ctx.restore();
  }
}

// -------------------------------------------------------------- streets ---
// Seen from the air a street is full of things that are not its ground: cars,
// awnings, the shadows of the houses, roofs that lean over it. Seen from the
// saddle they are stains lying on the pavement. In a town, near the road,
// they are painted over with the colour of the ground around them, and what
// is not a garden takes its hue. Between the houses the ground is paved: how
// much so is left in the alpha of the photo (1: not at all, 0.5: paved), for
// the ground's shader. far(x, z): the distance to the route.
const M = 15, STEP = 5, RAD = 9; // margin (m), grid of the ground colours (m), what they are read on (m)

export function isTown(geo, i, j) {
  let n = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) n += (geo.buildingsIn(i + a, j + b) || []).length * (a || b ? 0.2 : 1);
  return n > 10;
}

export async function streetsPhoto(geo, t, S, signal) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = S + 2 * M; // 1 m per pixel, the pixels of two neighbouring tiles falling in the same place
  const g = cv.getContext('2d', { willReadFrequently: true });
  return (await geo.drawPhotos(g, S + 2 * M, t.x0 - M, t.z0 - M, S + 2 * M, 17, signal)) ? g : null;
}

// (jobs, see slices.js; g: the photo above)
// What has to be known for it, only numbers: they may go to a thread beside the page.
// stands(house): is it built?
export function* streetsToClean(geo, t, S, g, far, stands = () => true) {
  const N = S + 2 * M, G = N / STEP + 1, near = [];
  const px = g.getImageData(0, 0, N, N).data;
  yield;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(t.i + a, t.j + b) || []) near.push(h);
  // (each house: how many numbers, is it built; its outline)
  const many = new Int32Array(near.length * 2), pts = new Float32Array(near.reduce((n, h) => n + h.pts.length, 0));
  for (let k = 0, o = 0; k < near.length; k++) {
    if (k % 40 === 39) yield;
    many[k * 2] = near[k].pts.length;
    many[k * 2 + 1] = stands(near[k]) ? 1 : 2;
    pts.set(near[k].pts, o);
    o += near[k].pts.length;
  }
  yield;
  // (paving fades out away from the route, and towards the tiles that are not
  // in the town: these keep their photo as it is)
  const road = new Float32Array(G * G);
  for (let j = 0; j < G; j++) {
    if (j % 4 === 3) yield;
    for (let i = 0; i < G; i++) road[j * G + i] = 1 - step(35, 55, far(t.x0 - M + i * STEP, t.z0 - M + j * STEP));
  }
  const open = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => !isTown(geo, t.i + a, t.j + b));
  return { px, many, pts, road, open, S, x0: t.x0, z0: t.z0 };
}
const step = (a, b, x) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
// done: what cleaned() gave, if it was done elsewhere
export function* cleanStreets(ctx, C, geo, t, S, hx, g, far, stands, done) {
  const E = S + 2 * M, N = E, cv = g.canvas;
  const { px, tp, paved } = done || (yield* cleaned(yield* streetsToClean(geo, t, S, g, far, stands)));
  const k = C / (S + 2 * hx), img = new ImageData(px, N, N), tint = new ImageData(tp, N, N);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const lay = (data, op) => {
    g.putImageData(data, 0, 0);
    ctx.globalCompositeOperation = op;
    ctx.drawImage(cv, (hx - M) * k, (hx - M) * k, E * k, E * k);
  };
  lay(tint, 'color');
  yield;
  lay(img, 'source-over');
  yield;
  for (let o = 0; o < N * N; o++) tp[o * 4 + 3] = paved[o];
  lay(tint, 'destination-out');
  ctx.restore();
}
// The photo cleaned (px), its hue where it changes (tp) and how much each place is
// paved: from numbers only.
export function* cleaned({ px, many, pts, road, open, S, x0, z0 }) {
  const E = S + 2 * M, N = E, t = { x0, z0 };
  // ---- the houses, 1 on their footprints
  // (2: on the photo only)
  const house = new Uint8Array(N * N), xs = [];
  let gone = false;
  for (let e = 0, from = 0; e < many.length; from += many[e], e += 2) {
    if (e % 60 === 0) yield;
    {
      const p = pts.subarray(from, from + many[e]), m = p.length, is = many[e + 1];
      let z0 = Infinity, z1 = -Infinity;
      if (is === 2) gone = true;
      for (let k = 1; k < m; k += 2) {
        z0 = Math.min(z0, p[k]);
        z1 = Math.max(z1, p[k]);
      }
      for (let r = Math.max(0, Math.floor(z0 - t.z0 + M)); r < Math.min(N, Math.ceil(z1 - t.z0 + M)); r++) {
        const z = t.z0 - M + r + 0.5;
        xs.length = 0;
        for (let k = 0, j = m - 2; k < m; j = k, k += 2) {
          const az = p[k + 1], bz = p[j + 1];
          if (az > z !== bz > z) xs.push(((p[j] - p[k]) * (z - az)) / (bz - az) + p[k] - t.x0 + M);
        }
        xs.sort((u, v) => u - v);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          for (let c = Math.max(0, Math.floor(xs[q])); c < Math.min(N, Math.ceil(xs[q + 1])); c++) house[r * N + c] = is;
        }
      }
    }
  }
  yield;
  // (how many house pixels in a square around each one)
  const sums = function* (is) {
    const sum = new Int32Array((N + 1) * (N + 1));
    for (let r = 0; r < N; r++) for (let c = 0, s = 0; c < N; c++) {
      if (c === 0 && r % 24 === 0) yield;
      s += is[house[r * N + c]];
      sum[(r + 1) * (N + 1) + c + 1] = sum[r * (N + 1) + c + 1] + s;
    }
    return sum;
  };
  const all = yield* sums([0, 1, 1]), walls = gone ? yield* sums([0, 1, 0]) : all;
  const near = (r, c, d, sum = all) => {
    const a = Math.max(0, r - d), b = Math.min(N, r + d + 1), e = Math.max(0, c - d), f = Math.min(N, c + d + 1);
    return sum[b * (N + 1) + f] - sum[a * (N + 1) + f] - sum[b * (N + 1) + e] + sum[a * (N + 1) + e];
  };
  // ---- the colour of the ground, every 5 m: around the median brightness of
  // what is neither a house, nor in the shade (dark and bluish), nor around a
  // vivid colour (cars, awnings, pools)
  const L = new Float32Array(N * N), odd = new Uint8Array(N * N), not = new Uint8Array(N * N);
  for (let o = 0; o < N * N; o++) {
    if (o % (N * 48) === 0) yield;
    const r = px[o * 4], v = px[o * 4 + 1], b = px[o * 4 + 2];
    L[o] = 0.3 * r + 0.59 * v + 0.11 * b;
    const mx = Math.max(r, v, b), mn = Math.min(r, v, b);
    odd[o] = (b > r * 1.22 && b > 70 && mx - mn > 26) || (r > v * 1.55 && r > 90) ? 1 : 0;
    if (house[o] || L[o] < 26 || (L[o] < 80 && b > r * 0.98)) not[o] = 1;
  }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (c === 0 && r % 24 === 0) yield;
    const o = r * N + c;
    if (!not[o] && near(r, c, 1)) not[o] = 1;
    if (!odd[o]) continue;
    for (let a = Math.max(0, r - 3); a <= Math.min(N - 1, r + 3); a++) for (let b = Math.max(0, c - 3); b <= Math.min(N - 1, c + 3); b++) not[a * N + b] = 1;
  }
  yield;
  const G = E / STEP + 1, col = new Float32Array(G * G * 3), ok = new Uint8Array(G * G);
  const cnt = new Float32Array(32), cr = new Float32Array(32), cg = new Float32Array(32), cb = new Float32Array(32);
  // (a column of them comes in, by = 1, or goes out, -1)
  const column = (c, r0, r1, by) => {
    let n = 0;
    for (let r = r0, o = r0 * N + c; r < r1; r++, o += N) {
      if (not[o]) continue;
      const k = L[o] >> 3;
      cnt[k] += by;
      cr[k] += by * px[o * 4];
      cg[k] += by * px[o * 4 + 1];
      cb[k] += by * px[o * 4 + 2];
      n += by;
    }
    return n;
  };
  for (let j = 0; j < G; j++) {
    yield;
    cnt.fill(0);
    cr.fill(0);
    cg.fill(0);
    cb.fill(0);
    const r0 = Math.max(0, j * STEP - RAD), r1 = Math.min(N, j * STEP + RAD);
    let n = 0, c0 = 0, c1 = 0;
    for (let i = 0; i < G; i++) {
      for (const end = Math.min(N, i * STEP + RAD); c1 < end; c1++) n += column(c1, r0, r1, 1);
      for (const end = Math.max(0, i * STEP - RAD); c0 < end; c0++) n += column(c0, r0, r1, -1);
      if (n < 24) continue;
      let acc = 0, w = 0, R = 0, V = 0, B = 0;
      for (let k = 0; k < 32; k++) {
        const lo = acc / n, hi = (acc + cnt[k]) / n;
        acc += cnt[k];
        // (a little above the middle: the shadows are not the ground)
        const part = cnt[k] ? Math.max(0, Math.min(hi, 0.75) - Math.max(lo, 0.4)) / (hi - lo) : 0;
        if (part <= 0) continue;
        w += cnt[k] * part;
        R += cr[k] * part;
        V += cg[k] * part;
        B += cb[k] * part;
      }
      const q = (j * G + i) * 3;
      col[q] = R / w;
      col[q + 1] = V / w;
      col[q + 2] = B / w;
      ok[j * G + i] = 1;
    }
  }
  // where nothing could be read, the ground around it
  for (let pass = 0, left = 1; pass < 12 && left; pass++) {
    left = 0;
    const was = ok.slice();
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      if (was[j * G + i]) continue;
      let n = 0, R = 0, V = 0, B = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const jj = j + a, ii = i + b;
        if (jj < 0 || ii < 0 || jj >= G || ii >= G || !was[jj * G + ii]) continue;
        const q = (jj * G + ii) * 3;
        R += col[q];
        V += col[q + 1];
        B += col[q + 2];
        n++;
      }
      if (!n) {
        left = 1;
        continue;
      }
      const q = (j * G + i) * 3;
      col[q] = R / n;
      col[q + 1] = V / n;
      col[q + 2] = B / n;
      ok[j * G + i] = 1;
    }
  }
  // ---- what does not look like it is painted over
  const lush = (r, v, b) => step(1.0, 1.05, v / (r + 1)) * step(1.02, 1.1, v / (b + 1));
  const A = new Float32Array(N * N), P = new Float32Array(N * N), paved = new Uint8Array(N * N);
  const tp = new Uint8ClampedArray(N * N * 4);
  const edge = (k, a, b) => Math.min(a ? step(M, M + 25, k) : 1, b ? step(M, M + 25, N - 1 - k) : 1);
  // (paved up to some 8 m from the walls: beyond, what is not a road is grass,
  // or the whole town would lie on one car park. Its hue changes slowly)
  // (known for each column: how far in the town, a part of that hue)
  const inTown = new Float64Array(N), across = new Float64Array(N);
  for (let c = 0; c < N; c++) {
    inTown[c] = edge(c, open[0], open[1]);
    across[c] = 1.1 * Math.sin((t.x0 - M + c) * 0.041);
  }
  for (let r = 0; r < N; r++) {
    yield;
    const fj = Math.min(G - 1.001, (r + 0.5) / STEP), j = fj | 0, v = fj - j, z = t.z0 - M + r, down = 1.3 * Math.sin(z * 0.037), here = edge(r, open[2], open[3]);
    for (let c = 0; c < N; c++) {
      const fi = Math.min(G - 1.001, (c + 0.5) / STEP), i = fi | 0, u = fi - i, o = r * N + c, q = o * 4;
      const a = (j * G + i) * 3, b = a + 3, d = a + G * 3, e = d + 3;
      if (!ok[j * G + i] || !ok[j * G + i + 1] || !ok[(j + 1) * G + i] || !ok[(j + 1) * G + i + 1]) continue;
      let R = (col[a] * (1 - u) + col[b] * u) * (1 - v) + (col[d] * (1 - u) + col[e] * u) * v;
      let V = (col[a + 1] * (1 - u) + col[b + 1] * u) * (1 - v) + (col[d + 1] * (1 - u) + col[e + 1] * u) * v;
      let B = (col[a + 2] * (1 - u) + col[b + 2] * u) * (1 - v) + (col[d + 2] * (1 - u) + col[e + 2] * u) * v;
      const l = 0.3 * R + 0.59 * V + 0.11 * B;
      const pr = px[q], pv = px[q + 1], pb = px[q + 2], ps = pr + pv + pb + 1, s = R + V + B + 1;
      const k = (L[o] + 4) / (l + 4);
      const green = pv > pr * 1.03 && pv > pb * 1.08;
      const hue = Math.abs(pr / ps - R / s) + Math.abs(pb / ps - B / s);
      const by = near(r, c, 1) ? 1 : near(r, c, 3) ? 0.8 : 0;
      A[o] = Math.max(by, green ? 1 - step(0.4, 0.62, k) : Math.max(1 - step(0.6, 0.8, k), step(1.25, 1.55, k), step(0.03, 0.07, hue)), odd[o]);
      const town1 = Math.min(inTown[c], here)
        * ((road[j * G + i] * (1 - u) + road[j * G + i + 1] * u) * (1 - v) + (road[(j + 1) * G + i] * (1 - u) + road[(j + 1) * G + i + 1] * u) * v), hard = town1 > 0 ? step(0.1, 0.24, near(r, c, 13, walls) / 729) : 0;
      if (town1 > 0.01) {
        const q1 = 0.5 + 0.25 * Math.sin((t.x0 - M + c) * 0.061 + down) + 0.25 * Math.sin(z * 0.053 - across[c]), w1 = 0.7 * town1 * hard, w2 = town1 * (1 - hard), old = q1 < 0.45;
        // (what is paved: old asphalt, paler than that of the road, or gravel)
        R += ((old ? 152 : 160) - R) * w1;
        V += ((old ? 151 : 149) - V) * w1;
        B += ((old ? 152 : 130) - B) * w1;
        // (the rest: a lawn)
        R += (92 + 26 * q1 - R) * w2;
        V += (111 + 8 * q1 - V) * w2;
        B += (60 + 10 * q1 - B) * w2;
        A[o] = Math.max(A[o], 0.6 * w1, 0.6 * w2);
      }
      // a garden keeps its green, the rest takes the hue of the ground here
      const garden = lush(pr, pv, pb), w = A[o];
      tp[q] = R;
      tp[q + 1] = V;
      tp[q + 2] = B;
      tp[q + 3] = Math.round(255 * (1 - garden));
      P[o] = hard > 0 ? (1 - lush(pr + (R - pr) * w, pv + (V - pv) * w, pb + (B - pb) * w)) * hard * town1 : 0;
      px[q] = R;
      px[q + 1] = V;
      px[q + 2] = B;
    }
  }
  // (soft edges, one metre)
  for (let r = 0; r < N; r++) {
    yield;
    for (let c = 0; c < N; c++) {
      let s = 0, p = 0, n = 0;
      for (let a = Math.max(0, r - 1); a <= Math.min(N - 1, r + 1); a++) for (let b = Math.max(0, c - 1); b <= Math.min(N - 1, c + 1); b++) {
        s += A[a * N + b];
        p += P[a * N + b];
        n++;
      }
      const o = r * N + c;
      px[o * 4 + 3] = Math.min(255, Math.round(Math.max(A[o], (s / n) * 1.3) * 255));
      paved[o] = Math.round((p / n) * 127);
    }
  }
  return { px, tp, paved };
}

// Points of the route that go through a village or a town (houses on
// both sides within ~35 m), smoothed over ±60 m.
const towns = new WeakMap();
export function urbanPoints(route, geo) {
  return towns.get(route) || atOnce(urbanJob(route, geo));
}
// (a job, see slices.js)
export function* urbanJob(route, geo) {
  if (towns.has(route)) return towns.get(route);
  const n = route.n, raw = new Uint8Array(n), out = new Uint8Array(n);
  for (let i = 0; i < n && geo && geo.nBuildings; i++) {
    if (i % 128 === 0) yield;
    const x = route.x[i], z = route.z[i];
    const ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    let c = 0;
    for (let a = -1; a <= 1 && c < 3; a++) {
      for (let b = -1; b <= 1 && c < 3; b++) {
        const list = geo.buildingsIn(ci + a, cj + b);
        if (!list) continue;
        for (const bl of list) if (Math.abs(bl.cx - x) < 35 && Math.abs(bl.cz - z) < 35 && ++c >= 3) break;
      }
    }
    raw[i] = c >= 3 ? 1 : 0;
  }
  const w = Math.max(2, Math.round(60 / route.ds));
  let sum = 0;
  for (let i = 0; i < Math.min(n, w); i++) sum += raw[i];
  for (let i = 0; i < n; i++) {
    if (i + w < n) sum += raw[i + w];
    if (i - w - 1 >= 0) sum -= raw[i - w - 1];
    const cnt = Math.min(n - 1, i + w) - Math.max(0, i - w) + 1;
    out[i] = sum >= cnt * 0.4 ? 1 : 0;
  }
  towns.set(route, out);
  return out;
}
