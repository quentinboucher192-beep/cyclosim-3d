// Page side of make-views.mjs: draws the pictures (canvas, same code as the app).
import * as THREE from 'three';
import { Route } from '../src/renderer/js/route/route.js';
import { COLS } from '../src/renderer/js/route/cols.js';
import { DEMO_ROUTES } from '../src/renderer/js/route/demo.js';
import { outlineOf } from '../src/renderer/js/route/outline.js';
import { TerrainField } from '../src/renderer/js/world/terrain.js';
import { metresPerUnit, otherZoom, viewPlan, wantedBox, worldTrack } from '../src/renderer/js/views/frame.js';
import { drawTiles, enhance, toJpeg } from '../src/renderer/js/views/compose.js';

const WIDTH = 1200;
const demos = DEMO_ROUTES.map((make) => ({ id: make.name.replace(/^demo/, 'demo-').toLowerCase(), make }));

function routeOf(id) {
  const c = COLS.find((x) => x.id === id), d = demos.find((x) => x.id === id);
  return new Route(c ? { id, name: c.name, points: c.points() } : { ...d.make(), id });
}
const trackOf = (route) => worldTrack(outlineOf(route));

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
async function base64(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}

// The grain of the woods costs more than it shows: smoothed, the edges kept.
function calm(img, range) {
  const { width: W, height: H, data: a } = img, out = new ImageData(W, H), b = out.data, L = new Float32Array(W * H), R = 2;
  for (let c = 0; c < W * H; c++) L[c] = 0.3 * a[c * 4] + 0.59 * a[c * 4 + 1] + 0.11 * a[c * 4 + 2];
  const near = Array.from({ length: 256 }, (_, d) => Math.exp(-(d * d) / (2 * range * range)));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = y * W + x;
      let r = 0, g = 0, v = 0, n = 0;
      for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) {
        for (let i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) {
          const q = j * W + i, w = near[Math.abs(L[q] - L[c]) | 0] * (Math.abs(i - x) + Math.abs(j - y) > 2 ? 0.5 : 1);
          r += a[q * 4] * w;
          g += a[q * 4 + 1] * w;
          v += a[q * 4 + 2] * w;
          n += w;
        }
      }
      b[c * 4] = r / n;
      b[c * 4 + 1] = g / n;
      b[c * 4 + 2] = v / n;
      b[c * 4 + 3] = 255;
    }
  }
  return out;
}

function resized(img, w) {
  if (w >= img.width) return img;
  const h = Math.round((img.height * w) / img.width), from = new OffscreenCanvas(img.width, img.height), to = new OffscreenCanvas(w, h), ctx = to.getContext('2d');
  from.getContext('2d').putImageData(img, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(from, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

// The largest picture that stays under the weight at a quality without visible
// blocks; the grain is only touched when there is no other way.
const WIDTHS = [WIDTH, 1100, 1000, 920], GOOD = 42;
async function packed(img, max, info, widths = WIDTHS) {
  for (const grain of [0, 14, 24, 34]) {
    const src = grain ? calm(img, grain) : img;
    for (const w of widths) {
      const pic = resized(src, w);
      for (let q = 88; q >= GOOD; q -= 2) {
        const blob = await toJpeg(pic, q / 100, 'image/webp');
        if (blob.size <= max) return { data: await base64(blob), quality: q, grain, info: { ...info, w: pic.width, h: pic.height } };
        if (blob.size > max * 2.2) break;
      }
    }
  }
  throw new Error('too heavy');
}

const facts = (track, src, box) => ({ src, w: 0, h: 0, box, track: track.box, length: Math.round(track.length) });

function planOf(track, source, dz) {
  const p = viewPlan(track, source);
  return dz ? otherZoom(p, dz) : p;
}

// ------------------------------------------------------------ the 3D world ---
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const toSrgb = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * clamp(c) ** (1 / 2.4) - 0.055);

function blurred(a, w, h, r) {
  let src = a;
  for (const [step, len, other] of [[1, w, h], [w, h, w]]) {
    const out = new Float32Array(w * h);
    for (let k = 0; k < other; k++) {
      const o = step === 1 ? k * w : k, at = (i) => src[o + clamp(i, 0, len - 1) * step];
      let s = 0;
      for (let i = -r; i <= r; i++) s += at(i);
      for (let i = 0; i < len; i++) {
        out[o + i * step] = s / (2 * r + 1);
        s += at(i + r + 1) - at(i - r);
      }
    }
    src = out;
  }
  return src;
}

// Rivers at work on a relief (heights in pixels) that keeps rising (lift, at
// each step): every point drains to its lowest neighbour, and the more water
// passes, the deeper the bed. Lumps become ridges and branching valleys.
function rivers(h, lift, w, g, steps, power) {
  const n = w * g, to = new Int32Array(n), area = new Float32Array(n), order = new Int32Array(n), seen = new Uint8Array(n), heap = new Int32Array(n + 1);
  const next = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => [y * w + x, Math.hypot(x, y)]);
  for (let step = 0; step < steps; step++) {
    // from the edges upwards, the lowest point first: no water stays in a hole
    let size = 0, done = 0;
    const push = (c) => {
      let i = ++size;
      for (; i > 1 && h[heap[i >> 1]] > h[c]; i >>= 1) heap[i] = heap[i >> 1];
      heap[i] = c;
      seen[c] = 1;
    };
    seen.fill(0);
    for (let c = 0; c < n; c++) if (c < w || c >= n - w || c % w === 0 || c % w === w - 1) push(c);
    while (size) {
      const c = heap[1], last = heap[size--];
      let i = 1;
      for (let k = 2; k <= size; k = i * 2) {
        if (k < size && h[heap[k + 1]] < h[heap[k]]) k++;
        if (h[heap[k]] >= h[last]) break;
        heap[i] = heap[k];
        i = k;
      }
      heap[i] = last;
      order[done++] = c;
      if (c < w || c >= n - w || c % w === 0 || c % w === w - 1) {
        to[c] = c;
        for (const [o] of next) if (c + o >= 0 && c + o < n && !seen[c + o] && Math.abs(((c + o) % w) - (c % w)) < 2) push(c + o);
        continue;
      }
      let best = 0;
      to[c] = c;
      for (const [o, l] of next) {
        if (!seen[c + o]) {
          h[c + o] = Math.max(h[c + o], h[c] + 1e-3);
          push(c + o);
        } else if ((h[c] - h[c + o]) / l > best) {
          best = (h[c] - h[c + o]) / l;
          to[c] = c + o;
        }
      }
    }
    area.fill(1);
    for (let i = n - 1; i >= 0; i--) if (to[order[i]] !== order[i]) area[to[order[i]]] += area[order[i]];
    for (const c of order) {
      if (to[c] === c) continue;
      const f = (power * Math.sqrt(area[c])) / (Math.abs(to[c] - c) === 1 || Math.abs(to[c] - c) === w ? 1 : 1.414);
      h[c] = (h[c] + lift[c] + f * h[to[c]]) / (1 + f);
    }
  }
}

// A field of heights at half the size, and back at twice the size.
function halved(a, w, h) {
  const W = w >> 1, H = h >> 1, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = (a[2 * y * w + 2 * x] + a[2 * y * w + 2 * x + 1] + a[(2 * y + 1) * w + 2 * x] + a[(2 * y + 1) * w + 2 * x + 1]) / 4;
  return out;
}
function doubled(a, w, h) {
  const W = w * 2, H = h * 2, out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = clamp((x - 0.5) / 2, 0, w - 1), v = clamp((y - 0.5) / 2, 0, h - 1), i = Math.min(w - 2, u | 0), j = Math.min(h - 2, v | 0), s = u - i, t = v - j, c = j * w + i;
      out[y * W + x] = (a[c] * (1 - s) + a[c + 1] * s) * (1 - t) + (a[c + w] * (1 - s) + a[c + w + 1] * s) * t;
    }
  }
  return out;
}

// The relief of a demonstration route from above, like a photo on a clear
// morning: the heights of the 3D world, its lumps worn into ridges and valleys,
// its patches of woods and grass, its colours as they look from very high up.
const paint = (list) => list.map((c) => new THREE.Color(c));
const [GREEN, FRESH, DRY, WOOD, STONE, SCREE] = paint(['#77814e', '#5c7240', '#978a60', '#2c3f26', '#8d8478', '#b9ad99']);
function relief(route, asked, width) {
  // (drawn with a margin, cut off at the end: the rain does not reach the edges)
  const per = (asked[2] - asked[0]) / width, height = Math.round((asked[3] - asked[1]) / per), W = Math.ceil((width + 80) / 16) * 16, H = Math.ceil((height + 80) / 16) * 16, N = W * H;
  const mx = (W - width) >> 1, my = (H - height) >> 1, box = [asked[0] - mx * per, asked[1] - my * per], field = new TerrainField(route, 1234, null), n = field.noise;
  const px = per * metresPerUnit((asked[1] + asked[3]) / 2); // metres per pixel
  const raw = new Float32Array(N), X = new Float64Array(N), Z = new Float64Array(N);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let j = 0; j < H; j++) {
    const v = box[1] + (j + 0.5) * per, lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180) / Math.PI;
    for (let i = 0; i < W; i++) {
      const c = j * W + i, lon = (box[0] + (i + 0.5) * per) * 360 - 180;
      X[c] = (lon - route.lon0) * route.kx;
      Z[c] = -(lat - route.lat0) * route.kz;
      raw[c] = field.height(X[c], Z[c]);
    }
  }
  const soft = (a, r) => blurred(blurred(blurred(a, W, H, r), W, H, r), W, H, r), base = soft(raw, 9);
  let lo = Infinity, hi = -Infinity;
  for (const v of base) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  // it rises where the 3D world is high; the large valleys are made first, then
  // the finer and finer ones
  const at = [base.map((v, c) => ((v - lo) / (hi - lo)) ** 1.3 * 0.9 + 0.1 + 0.25 * n.fbm(X[c] / (px * 90), Z[c] / (px * 90), 4))];
  for (let f = 1; f < 3; f++) at.push(halved(at[f - 1], W >> (f - 1), H >> (f - 1)));
  let h = at[2].map((v) => v * 6 + rnd() * 0.5);
  for (const [f, steps] of [[2, 70], [1, 12], [0, 3]]) {
    if (f < 2) h = doubled(h, W >> (f + 1), H >> (f + 1)).map((v) => v * 2 + rnd() * 0.3);
    rivers(h, at[f].map((v) => Math.max(0.02, v) * 0.5), W >> f, H >> f, steps, 0.32);
  }
  // as high as the place is, the gentle ones raised to be seen
  let top = 0;
  for (const v of h) top = Math.max(top, v);
  const peak = clamp((hi - lo) / px / 130, 0.05, 1) ** 0.4 * 105, bare = ease(100, 800, hi - lo);
  for (let c = 0; c < N; c++) h[c] *= peak / top;
  h = blurred(h, W, H, 1);
  const gentle = soft(h, 3), around = soft(h, 8), wide = soft(h, 34), out = new ImageData(W, H), col = new THREE.Color(), tree = new THREE.Color();
  const slope = new Float32Array(N);
  for (let c = 2 * W; c < N - 2 * W; c++) slope[c] = 1 - 1 / Math.hypot((gentle[c - 2] - gentle[c + 2]) / 4, 1, (gentle[c - 2 * W] - gentle[c + 2 * W]) / 4);
  const blurSteep = soft(slope, 4); // (woods do not stop at each little crest)
  const sun = [-0.62, 0.62, -0.48].map((v) => v / Math.hypot(0.62, 0.62, 0.48));
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const c = j * W + i, y = (p, q) => h[clamp(q, 0, H - 1) * W + clamp(p, 0, W - 1)];
      const nx = (y(i - 1, j) - y(i + 1, j)) / 2, nz = (y(i, j - 1) - y(i, j + 1)) / 2, nl = Math.hypot(nx, 1, nz), steep = slope[c];
      const ridge = clamp((h[c] - around[c]) / 6, -1, 1), high = clamp((h[c] - wide[c]) / 30, -1, 1), up = h[c] / peak;
      // the patches of grass, dry grass and woods of the 3D world, at the same
      // size on every picture; woods on the slopes, crests and valleys open
      const m = Math.max(1, px / 6.35), x0 = X[c] / m, z0 = Z[c] / m;
      col.copy(FRESH).lerp(GREEN, ease(0.1, 0.9, n.noise(x0 / 260, z0 / 260) * 0.4 + 0.5 + high * 0.45)).lerp(DRY, clamp(ease(0.3, 1, n.noise(x0 / 700 + 9, z0 / 700) * 0.4 + 0.45 + high * 0.35) * 0.6 + ease(0.45, 0.95, up) * 0.35));
      col.multiplyScalar(1 + 0.16 * n.fbm(x0 / 45, z0 / 45 + 7, 3));
      const woods = n.fbm(x0 / 650, z0 / 650, 2) * 0.55 + n.fbm(x0 / 95 + 5, z0 / 95, 4) * 0.4 + ease(0.004, 0.06, blurSteep[c]) * 0.75 - Math.max(0, high) * 0.16 - ease(0.55, 0.95, up) * 0.8 - 0.3;
      tree.copy(WOOD).multiplyScalar(1 + 0.5 * n.fbm(x0 / 15, z0 / 15 + 3, 2) + 0.35 * n.fbm(x0 / 240, z0 / 240 + 3, 2));
      col.lerp(tree, ease(-0.04, 0.12, woods) * 0.92);
      col.lerp(tree.copy(STONE).lerp(SCREE, ease(-0.4, 0.4, n.fbm(x0 / 60, z0 / 60, 3))), ease(0.04, 0.2, steep + high * 0.05 + n.fbm(x0 / 80, z0 / 80 + 2, 3) * 0.1) * ease(0.42, 0.8, up + n.fbm(x0 / 200, z0 / 200 + 4, 3) * 0.2) * 0.9 * bare);
      const open = clamp(1 + ridge * 0.14 + high * 0.24, 0.6, 1.3), direct = (Math.max(0, nx * sun[0] + sun[1] + nz * sun[2]) / nl) * 1.75 * (0.6 + 0.4 * open), sky = 0.3 * open, d = out.data;
      d[c * 4] = toSrgb(col.r * (direct * 1.1 + sky * 0.8) + 0.006);
      d[c * 4 + 1] = toSrgb(col.g * (direct * 1.02 + sky * 0.98) + 0.008);
      d[c * 4 + 2] = toSrgb(col.b * (direct * 0.88 + sky * 1.35) + 0.013);
      d[c * 4 + 3] = 255;
    }
  }
  const cut = new OffscreenCanvas(W, H), ctx = cut.getContext('2d');
  ctx.putImageData(out, 0, 0);
  return ctx.getImageData(mx, my, width, height);
}

window.makeViews = {
  list: () => [...COLS.map((c) => ({ id: c.id, kind: 'classic', small: !c.first })), ...demos.map((d) => ({ id: d.id, kind: 'demo' }))],
  tiles: (id, source, dz) => planOf(trackOf(routeOf(id)), source, dz).tiles,
  async photo(id, source, dz, tiles, max, widths) {
    const track = trackOf(routeOf(id)), plan = planOf(track, source, dz);
    const big = dz > 0 ? { ...plan, z: plan.z + dz, x0: plan.x0 * 2 ** dz, y0: plan.y0 * 2 ** dz, w: plan.w * 2 ** dz, h: plan.h * 2 ** dz } : plan; // (drawn at the size of its tiles, then reduced)
    const r = await drawTiles(big, plan.tiles.map((t, i) => [t, bytes(tiles[i])]), WIDTH);
    // (snow and clouds are white too in the satellite pictures)
    if (r.missing > (source === 's2' ? 0.01 : 0)) throw new Error(`${id}: ${(r.missing * 100).toFixed(1)} % of the picture is blank`);
    await enhance(r.data);
    return packed(r.data, max, facts(track, source, plan.box), widths || undefined);
  },
  async demo(id, max) {
    const route = routeOf(id), track = trackOf(route), box = wantedBox(track, 'ign'), img = relief(route, box, WIDTH), was = img.data.slice();
    await enhance(img);
    for (let i = 0; i < was.length; i++) img.data[i] = was[i] + (img.data[i] - was[i]) * 0.42; // (a drawing: gently)
    return packed(img, max, facts(track, 'demo', box));
  },
};
