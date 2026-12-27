// The cover of a folder in the library: a small folder whose front shows its
// routes from above, one view or a mosaic of four at most.
//
// A cover is one small canvas, painted once, when its tile is about to be seen
// and one folder after the other. Drawing the list again (search, moves) puts
// the same canvas in the new tile. Nothing is downloaded for it: a route that
// has no picture yet shows its track on the drawn ground.
import { inTurn } from './flatview.js';
import { loadIndex, onViews, pictureBitmap, pictureOf, trackOf } from './manager.js';
import { metresPerUnit } from './frame.js';
import { paintGround } from './ground.js';

// The folder itself: its back with the tab, and its front, plain as long as
// there is nothing to show (the canvas goes exactly over it, see .fo-front).
export const FOLDER = `<span class="fo-cover" aria-hidden="true"><svg class="fo-glyph" viewBox="0 0 72 54">
  <path class="b" d="M2 48V7a5 5 0 0 1 5-5h16.4a5 5 0 0 1 3.5 1.5L31.5 8H65a5 5 0 0 1 5 5v35z"/>
  <g class="f"><path d="M4 11h64a4 4 0 0 1 4 4v32a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V15a4 4 0 0 1 4-4z"/><path class="m" d="m23 43 9.5-13.5 5.5 7.5 4-5L50 43z"/></g></svg></span>`;

export const AMONG = 12; // a cover is made from the first routes of its folder, those with a picture before the others
const CELLS = 4, KEPT = 200;
const LINE = '#ff7433', CASE = 'rgba(8,12,26,0.8)';

const pool = new Map(); // folder id -> Cover
const byEl = new WeakMap();
const sizes = new ResizeObserver((l) => {
  for (const e of l) {
    const p = e.devicePixelContentBoxSize[0];
    if (p.inlineSize && p.blockSize) byEl.get(e.target)?.resize(p.inlineSize, p.blockSize, p.inlineSize / e.contentRect.width);
  }
});
let near = null, scroller = null;
function observe(el) {
  const root = document.getElementById('main');
  if (scroller !== root) {
    scroller = root;
    near = new IntersectionObserver((l) => l.forEach((e) => byEl.get(e.target)?.seen(e.isIntersecting)), { root, rootMargin: '240px 0px' });
  }
  near.observe(el);
}
onViews((id) => id && pool.forEach((c) => c.routes.some((m) => m.id === id) && c.ask()));

// one folder at a time: at most four pictures in memory
const queue = new Set();
let working = false;
async function work() {
  if (working) return;
  working = true;
  await loadIndex();
  for (const c of queue) {
    queue.delete(c);
    try {
      if (c.near) await c.paint();
    } catch (e) {
      console.warn('cover of a folder', e);
    }
  }
  working = false;
}

class Cover {
  constructor() {
    this.el = document.createElement('canvas');
    this.el.className = 'fo-front';
    this.el.width = this.el.height = 0;
    this.near = false;
    this.key = '';
    byEl.set(this.el, this);
    sizes.observe(this.el, { box: 'device-pixel-content-box' });
    observe(this.el);
  }
  resize(w, h, k) {
    Object.assign(this, { w, h, k });
    this.ask();
  }
  seen(on) {
    this.near = on;
    this.ask();
  }
  ask() {
    if (!this.near || !this.w) return;
    queue.add(this);
    work();
  }

  // Routes with a picture first, never the same place twice (a route and its way
  // back).
  _what() {
    const all = this.routes.map((meta) => ({ meta, track: trackOf(meta) })).filter((r) => r.track);
    for (const r of all) r.pic = pictureOf(r.meta, r.track);
    const out = [];
    for (const r of [...all.filter((x) => x.pic), ...all.filter((x) => !x.pic)]) {
      if (out.length < CELLS && !out.some((o) => o.track.box.every((v, i) => Math.abs(v - r.track.box[i]) < 4e-6))) out.push(r);
    }
    return out;
  }

  async paint() {
    const what = this._what(), key = `${this.w}x${this.h} ${what.map((r) => `${r.meta.id}:${r.pic ? r.pic.key : ''}`).join(' ')}`;
    if (key === this.key || !what.length) return;
    const pics = await Promise.all(what.map((r) => r.pic && pictureBitmap(r.pic).catch(() => null)));
    await new Promise((go) => inTurn(false, go));
    // (small and painted once: not in the memory of the graphics card)
    const { el, w, h, k } = this, ctx = el.getContext('2d', { willReadFrequently: true });
    el.width = w;
    el.height = h;
    ctx.fillStyle = 'rgba(10,16,34,0.6)'; // (the colour of the folder is still seen between the views)
    ctx.fillRect(0, 0, w, h);
    cells(what, w, h, Math.max(1, Math.round(k))).forEach((at, i) => {
      cell(ctx, what[i], pics[i], at, k);
      if (pics[i]) pics[i].close();
    });
    // a light edge, along the corners of .fo-front
    ctx.beginPath();
    ctx.roundRect(k / 2, k / 2, w - k, h - k, [3.5 * k, 3.5 * k, 6.5 * k, 6.5 * k]);
    ctx.strokeStyle = 'rgba(195,210,255,0.24)';
    ctx.lineWidth = k;
    ctx.stroke();
    this.key = key;
    el.classList.add('in');
  }
}

// The rectangles of a mosaic, g pixels apart: a long half for a wide track, a
// high one for the others.
function cells(what, w, h, g) {
  const a = (w - g) >> 1, b = (h - g) >> 1, x = a + g, y = b + g, c = w - x, d = h - y;
  const wide = ({ track: { box: t } }) => t[2] - t[0] > (t[3] - t[1]) * 1.6;
  if (what.length === 1) return [[0, 0, w, h]];
  if (what.length === 2) return what.every(wide) ? [[0, 0, w, b], [0, y, w, d]] : [[0, 0, a, h], [x, 0, c, h]];
  if (what.length === 3) return wide(what[0]) ? [[0, 0, w, b], [0, y, a, d], [x, y, c, d]] : [[0, 0, a, h], [x, 0, c, b], [x, y, c, d]];
  return [[0, 0, a, b], [x, 0, c, b], [0, y, a, d], [x, y, c, d]];
}

// Scales and corner of the piece of the world a cell shows. The picture always
// fills it: rather than cut a wide track, the view is squeezed a little, which
// cannot be seen at this size.
const SQUEEZE = 1.35;
function place(track, w, h, pad, pic) {
  const t = track.box;
  let x = Math.min((w - pad * 2) / Math.max(1e-9, t[2] - t[0]), (h - pad * 2) / Math.max(1e-9, t[3] - t[1])), y = x;
  if (!pic) x = y = Math.min(x, w / (300 / metresPerUnit(t[1]))); // (at least 300 m wide)
  const p = pic ? pic.box : null;
  if (p) {
    x = Math.max(x, w / (p[2] - p[0]));
    y = Math.max(y, h / (p[3] - p[1]));
    x = Math.max(x, y / SQUEEZE);
    y = Math.max(y, x / SQUEEZE);
  }
  let u = (t[0] + t[2]) / 2 - w / 2 / x, v = (t[1] + t[3]) / 2 - h / 2 / y;
  if (p) {
    u = Math.max(p[0], Math.min(p[2] - w / x, u));
    v = Math.max(p[1], Math.min(p[3] - h / y, v));
  }
  return { x, y, u, v };
}

// k: pixels of the screen for one css pixel
function cell(ctx, { meta, track: T, pic }, bmp, [x, y, w, h], k) {
  const small = w < ctx.canvas.width || h < ctx.canvas.height, at = place(T, w, h, (small ? 3.5 : 5.5) * k, bmp && pic);
  const X = (i) => (T.u[i] - at.u) * at.x, Y = (i) => (T.v[i] - at.v) * at.y;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  if (bmp) {
    const b = pic.box;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, (b[0] - at.u) * at.x, (b[1] - at.v) * at.y, (b[2] - b[0]) * at.x, (b[3] - b[1]) * at.y);
  } else {
    // (drawn twice as large: finer lines; then in the blue of the folders, or it
    // would be lost on the dark tile)
    const e = (meta.prof && meta.prof.e) || [0], q = 2 / k, pts = [];
    for (let i = 0; i < T.n; i += Math.ceil(T.n / 24)) pts.push({ x: X(i) * q, y: Y(i) * q, e: e[Math.round((T.d[i] / T.length) * (e.length - 1))] || 0 });
    ctx.save();
    ctx.scale(1 / q, 1 / q);
    paintGround(ctx, w * q, h * q, pts, meta.id);
    ctx.restore();
    ctx.fillStyle = 'rgba(104,132,212,0.38)';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.beginPath();
  let px = X(0), py = Y(0);
  ctx.moveTo(px, py);
  for (let i = 1; i < T.n; i++) {
    if (i < T.n - 1 && Math.hypot(X(i) - px, Y(i) - py) < 1.5 * k) continue;
    ctx.lineTo((px = X(i)), (py = Y(i)));
  }
  ctx.lineJoin = ctx.lineCap = 'round';
  const line = (small ? 1.4 : 1.8) * k;
  for (const [color, width] of [[CASE, line + 1.6 * k], [LINE, line]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.restore();
}

// Puts its cover on the folder of a tile (FOLDER); routes: the first ones of
// this folder and of those inside it, the most important first.
export function dress(host, id, routes) {
  const good = routes.filter((m) => m.trk);
  if (!good.length) return;
  const c = pool.get(id) || new Cover();
  pool.delete(id);
  pool.set(id, c); // (the last ones used stay)
  c.routes = good;
  host.append(c.el);
  c.ask();
  for (const [old, o] of pool) {
    if (pool.size <= KEPT) break;
    if (o.el.isConnected) continue;
    near.unobserve(o.el);
    sizes.unobserve(o.el);
    pool.delete(old);
  }
}
