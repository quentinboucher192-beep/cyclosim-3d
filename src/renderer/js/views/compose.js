// Makes the picture of a view from map tiles: tiles side by side at their own
// size (no seams), holes filled, light and colours brought up, one JPEG.
import { tileAt } from './frame.js';

export const PICTURE_WIDTH = 1440; // enough for the largest frame on a sharp screen

function canvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// Gives the hand back to the screen from time to time: a picture is made while
// the library is being used.
function breather(ms = 7) {
  let t = performance.now();
  return () => {
    if (performance.now() - t < ms) return null;
    return new Promise((go) => setTimeout(go)).then(() => (t = performance.now()));
  };
}

async function decode(bytes) {
  try {
    return await createImageBitmap(new Blob([bytes]));
  } catch {
    return null;
  }
}

// Blank zones count as holes when they come from the edge of the picture and
// are of some size: a glacier or a cloud is white too.
function dropBlank(blank, have, w, h) {
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !blank[i]) continue;
    const zone = [i];
    let edge = false;
    seen[i] = 1;
    for (let k = 0; k < zone.length; k++) {
      const c = zone[k], x = c % w, y = (c / w) | 0;
      if (!x || !y || x === w - 1 || y === h - 1) edge = true;
      for (const [q, ok] of [[c - 1, x > 0], [c + 1, x < w - 1], [c - w, y > 0], [c + w, y < h - 1]]) {
        if (!ok || seen[q] || !blank[q]) continue;
        seen[q] = 1;
        zone.push(q);
      }
    }
    if (edge && zone.length > 12) for (const c of zone) have[c] = 0;
  }
}

// Tiles of another zoom in place of those that did not come. They are often of
// another year or another aircraft: what the two pictures differ by around the
// gap is carried over it, so that neither its edges nor its colours show.
function standIn(ctx, spare, w, h) {
  const n = w * h, a = ctx.getImageData(0, 0, w, h), b = spare.getImageData(0, 0, w, h);
  const gap = new Uint8Array(n), off = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    gap[i] = a.data[i * 4 + 3] < 250 ? 1 : 0;
    off[i] = b.data[i * 4 + 3] < 250 ? 1 : 0;
  }
  const wide = new ImageData(new Uint8ClampedArray(b.data), w, h), diff = ctx.createImageData(w, h);
  fillHoles(wide, off);
  for (let i = 0; i < n; i++) if (!gap[i]) for (let o = i * 4; o < i * 4 + 3; o++) diff.data[o] = 128 + (a.data[o] - wide.data[o]) / 2;
  fillHoles(diff, gap);
  for (let i = 0; i < n; i++) {
    if (!gap[i] || off[i]) continue;
    for (let o = i * 4; o < i * 4 + 3; o++) a.data[o] = b.data[o] + (diff.data[o] - 128) * 2;
    a.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(a, 0, 0);
}

/**
 * Tiles drawn on the area of a plan (see frame.js). Those of another zoom than
 * the first one only stand in for the tiles that are not there.
 * layers: [[{z, x, y}, bytes | null]…]
 * -> { data: ImageData, hole: Uint8Array (1 = nothing there), missing (0..1),
 *      sea: the holes are all in open water }
 */
export async function drawTiles(plan, layers, width = PICTURE_WIDTH) {
  const [c, ctx] = canvas(plan.w, plan.h);
  ctx.imageSmoothingQuality = 'high';
  const cell = 8, gw = Math.ceil(plan.w / cell), gh = Math.ceil(plan.h / cell);
  const have = new Uint8Array(gw * gh);
  const mark = (x0, y0, x1, y1, v) => {
    for (let y = Math.max(0, y0); y < Math.min(gh, y1); y++) for (let x = Math.max(0, x0); x < Math.min(gw, x1); x++) have[y * gw + x] = v;
  };
  // one zoom after the other, the most detailed first: each has its own colours
  const base = layers[0][0].z, zooms = [base, ...[...new Set(layers.map((l) => l[0].z))].filter((z) => z !== base).sort((p, q) => q - p)];
  for (const z of zooms) {
    const on = z === base ? ctx : canvas(plan.w, plan.h)[1];
    on.imageSmoothingQuality = 'high';
    let drawn = 0;
    for (const [t, bytes] of layers) {
      const bmp = t.z === z && bytes && (await decode(bytes));
      if (!bmp) continue;
      const [x, y, S] = tileAt(plan, t);
      on.drawImage(bmp, x, y, S, S);
      bmp.close();
      drawn++;
      mark(Math.ceil(x / cell), Math.ceil(y / cell), Math.ceil((x + S) / cell), Math.ceil((y + S) / cell), 1);
    }
    if (drawn && on !== ctx) standIn(ctx, on, plan.w, plan.h);
  }
  // blank paper where the source stops: pure white, or nothing at all
  const rest = breather(), blankCell = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    const d = ctx.getImageData(0, gy * cell, plan.w, Math.min(cell, plan.h - gy * cell)).data, rows = d.length / 4 / plan.w;
    for (let gx = 0; gx < gw; gx++) {
      if (!have[gy * gw + gx]) continue;
      let blank = 0, all = 0;
      for (let y = 0; y < rows; y += 2) {
        for (let x = gx * cell; x < Math.min(plan.w, (gx + 1) * cell); x += 2) {
          const o = (y * plan.w + x) * 4, l = d[o] + d[o + 1] + d[o + 2];
          all++;
          if (d[o + 3] < 250 || l > 761 || l < 4) blank++;
        }
      }
      if (blank > all * 0.6) blankCell[gy * gw + gx] = 1;
    }
    const w = rest();
    if (w) await w;
  }
  dropBlank(blankCell, have, gw, gh);
  // to the size of the picture, by halves while it is much larger
  let src = c, w = plan.w, h = plan.h;
  const W = Math.min(plan.w, width), H = Math.max(1, Math.round((plan.h * W) / plan.w));
  while (w > W * 2) {
    const [c2, x2] = canvas((w = Math.ceil(w / 2)), (h = Math.ceil(h / 2)));
    x2.imageSmoothingQuality = 'high';
    x2.drawImage(src, 0, 0, w, h);
    src = c2;
  }
  let out = src;
  if (w !== W || h !== H) {
    const [c3, x3] = canvas(W, H);
    x3.imageSmoothingQuality = 'high';
    x3.drawImage(src, 0, 0, W, H);
    out = c3;
  }
  const data = out.getContext('2d').getImageData(0, 0, W, H);
  // the holes in the pixels of the picture, one cell wider
  const hole = new Uint8Array(W * H);
  let n = 0;
  const lack = (x, y) => x >= 0 && y >= 0 && x < gw && y < gh && !have[y * gw + x];
  const wide = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (lack(x + i, y + j)) wide[y * gw + x] = 1;
  for (const v of have) if (!v) n++;
  if (n) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) hole[y * W + x] = wide[Math.min(gh - 1, ((y * plan.h) / H / cell) | 0) * gw + Math.min(gw - 1, ((x * plan.w) / W / cell) | 0)];
  return { data, hole, missing: n / have.length, sea: n > 0 && inWater(data, wide, gw, gh) };
}

// Whether the ground around the holes is open water: dark and blue. There the
// colours can be carried on, on land it would show.
function inWater(img, wide, gw, gh) {
  let wet = 0, all = 0;
  const near = (x, y) => {
    for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) if (x + i >= 0 && y + j >= 0 && x + i < gw && y + j < gh && wide[(y + j) * gw + x + i]) return true;
    return false;
  };
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (wide[y * gw + x] || !near(x, y)) continue;
      const o = (Math.min(img.height - 1, (((y + 0.5) * img.height) / gh) | 0) * img.width + Math.min(img.width - 1, (((x + 0.5) * img.width) / gw) | 0)) * 4;
      const r = img.data[o], g = img.data[o + 1], b = img.data[o + 2];
      all++;
      if (r + g + b < 260 && b > r * 1.12 && b > g * 0.85) wet++;
    }
  }
  return all > 0 && wet > all * 0.9;
}

// Colours of the surroundings carried into the holes, from the coarse to the
// fine (a smooth sea, a haze over a border): never a black or white square.
// Worked out on a small copy: { w, h, a: r g b known… }.
export function fillHoles(img, hole) {
  const { width: W, height: H, data } = img, R = 4;
  const levels = [];
  const add = (w, h, each) => {
    const a = new Float32Array(w * h * 4);
    each((x, y, src, o) => {
      const q = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) a[q + k] += src[o + k];
      a[q + 3]++;
    });
    for (let q = 0; q < a.length; q += 4) {
      const n = a[q + 3];
      if (n) for (let k = 0; k < 4; k++) a[q + k] /= n; // (mean of what is known)
    }
    levels.push({ w, h, a });
  };
  add(Math.ceil(W / R), Math.ceil(H / R), (put) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!hole[y * W + x]) put((x / R) | 0, (y / R) | 0, data, (y * W + x) * 4);
  });
  for (let l = levels[0]; l.w > 1 || l.h > 1; l = levels[levels.length - 1]) {
    add((l.w + 1) >> 1, (l.h + 1) >> 1, (put) => {
      for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (l.a[(y * l.w + x) * 4 + 3]) put(x >> 1, y >> 1, l.a, (y * l.w + x) * 4);
    });
  }
  // colour of a level between its cells
  const c = [0, 0, 0];
  const sample = (l, u, v) => {
    const x = Math.max(0, Math.min(l.w - 1, u)), y = Math.max(0, Math.min(l.h - 1, v)), x0 = x | 0, y0 = y | 0;
    const x1 = Math.min(l.w - 1, x0 + 1), y1 = Math.min(l.h - 1, y0 + 1), fx = x - x0, fy = y - y0;
    for (let k = 0; k < 3; k++) {
      const p = l.a[(y0 * l.w + x0) * 4 + k] * (1 - fx) + l.a[(y0 * l.w + x1) * 4 + k] * fx;
      const q = l.a[(y1 * l.w + x0) * 4 + k] * (1 - fx) + l.a[(y1 * l.w + x1) * 4 + k] * fx;
      c[k] = p * (1 - fy) + q * fy;
    }
  };
  for (let i = levels.length - 2; i >= 0; i--) {
    const l = levels[i];
    for (let y = 0; y < l.h; y++) {
      for (let x = 0; x < l.w; x++) {
        const q = (y * l.w + x) * 4;
        if (l.a[q + 3]) continue;
        sample(levels[i + 1], (x - 0.5) / 2, (y - 0.5) / 2);
        for (let k = 0; k < 3; k++) l.a[q + k] = c[k];
      }
    }
    for (let q = 3; q < l.a.length; q += 4) l.a[q] = 1;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!hole[y * W + x]) continue;
      sample(levels[0], (x + 0.5) / R - 0.5, (y + 0.5) / R - 0.5);
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) data[o + k] = c[k];
      data[o + 3] = 255;
    }
  }
}

// A little more light, contrast and colour, as much as each picture needs: the
// satellite is dark and greenish, an aerial photo is often grey.
const MIDDLE = 0.345; // luminance of the median
export async function enhance(img, hole = null) {
  const d = img.data, n = d.length / 4, step = Math.max(1, Math.floor(n / 60000));
  const hist = [0, 1, 2].map(() => new Uint32Array(256));
  let seen = 0;
  for (let i = 0; i < n; i += step) {
    if (hole && hole[i]) continue;
    for (let k = 0; k < 3; k++) hist[k][d[i * 4 + k]]++;
    seen++;
  }
  if (!seen) return;
  const at = (h, q) => {
    let s = 0;
    for (let v = 0; v < 256; v++) if ((s += h[v]) >= q * seen) return v;
    return 255;
  };
  const lo = hist.map((h) => at(h, 0.004)), hi = hist.map((h) => at(h, 0.996)), mid = hist.map((h) => at(h, 0.5));
  // black point of each colour (the shadows are blue in the haze), white point
  // mostly common to the three (a yellow field stays yellow)
  const L = Math.min(...lo), U = Math.max(...hi);
  const curve = hist.map((_, k) => [Math.min(64, (L + (lo[k] - L) * 0.85) * 0.88), Math.max(140, 255 - (255 - (U + (hi[k] - U) * 0.3)) * 0.88)]);
  const m = mid.map((v, k) => Math.max(0.02, Math.min(0.98, (v - curve[k][0]) / (curve[k][1] - curve[k][0]))));
  const m0 = 0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2]; // middle grey after the stretch
  const gamma = Math.max(0.66, Math.min(1.15, Math.log(MIDDLE) / Math.log(m0)));
  const lut = curve.map(([a, b]) => {
    const t = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      const x = Math.max(0, Math.min(1, (v - a) / (b - a))) ** gamma;
      t[v] = 5 + 245 * (x + 0.18 * x * (1 - x) * (2 * x - 0.8)); // (gentle S: darker darks, lighter lights)
    }
    return t;
  });
  // how colourful it already is
  let sat = 0, c = 0;
  for (let i = 0; i < n; i += step * 4) {
    if (hole && hole[i]) continue;
    const r = lut[0][d[i * 4]], g = lut[1][d[i * 4 + 1]], b = lut[2][d[i * 4 + 2]], M = Math.max(r, g, b);
    sat += (M - Math.min(r, g, b)) / M;
    c++;
  }
  sat /= Math.max(1, c);
  const S = Math.max(0, Math.min(0.55, 0.4 / Math.max(0.05, sat) - 1));
  const rest = breather();
  for (let i = 0; i < n; i++) {
    const o = i * 4, r = lut[0][d[o]], g = lut[1][d[o + 1]], b = lut[2][d[o + 2]], y = 0.3 * r + 0.59 * g + 0.11 * b;
    const M = Math.max(r, g, b), q = (M - Math.min(r, g, b)) / M;
    // the dull colours gain the most, the loud ones calm down, the shadows stay neutral
    const k = (q < 0.62 ? 1 + S * (1 - q) : 1 - (q - 0.62) * 0.75 + S * (1 - q)) * (y < 58 ? 0.55 + (0.45 * y) / 58 : 1);
    d[o] = y + (r - y) * k;
    d[o + 1] = y + (g - y) * k;
    d[o + 2] = y + (b - y) * k;
    if (!(i & 8191)) {
      const w = rest();
      if (w) await w;
    }
  }
}

export async function toJpeg(img, quality = 0.82, type = 'image/jpeg') {
  const [c, ctx] = canvas(img.width, img.height);
  ctx.putImageData(img, 0, 0);
  return c.convertToBlob ? c.convertToBlob({ type, quality }) : new Promise((ok) => c.toBlob(ok, type, quality));
}

// Share of a tile that is blank paper (0..1).
export async function blankShare(bytes) {
  const bmp = await decode(bytes);
  if (!bmp) return 1;
  const [, ctx] = canvas(32, 32);
  ctx.drawImage(bmp, 0, 0, 32, 32);
  bmp.close();
  const d = ctx.getImageData(0, 0, 32, 32).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 250 || d[i] + d[i + 1] + d[i + 2] > 761 || d[i] + d[i + 1] + d[i + 2] < 4) n++;
  return n / 1024;
}
