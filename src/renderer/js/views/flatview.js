// The view of a card, painted once: photo (or drawn ground), shade, track,
// start and finish, profile, all in one picture made of the very pixels of the
// screen. A photo, gradients and an svg laid over each other are painted again
// each time the list moves, which costs five times more.
import { RouteView } from './routeview.js';
import { pictureBitmap } from './manager.js';
import { paintGround } from './ground.js';

const DARK = '#0e1730', CASE = 'rgba(10,15,31,0.85)', LINE = '#ff7433', GO = '#22c55e';
const LATE = 140; // ms: a photo that takes longer comes on top of the drawn track

// One card at a time, those on the screen first, and a breath in between: the
// scroll never waits for them.
const first = [], next = [];
let painting = false;
export function inTurn(urgent, paint) {
  (urgent ? first : next).push(paint);
  if (painting) return;
  painting = true;
  const go = () => {
    const f = first.shift() || next.shift();
    if (!f) return void (painting = false);
    try {
      f();
    } catch (e) {
      console.warn('view of a card', e);
    }
    setTimeout(go);
  };
  setTimeout(go);
}

export class FlatView extends RouteView {
  // the same as RouteView, and over(ctx): what the card draws on top, in css
  // pixels (its profile)
  constructor({ over, ...o }) {
    super(o);
    this.over = over;
    this.face = null; // the canvas on the screen
  }

  // w, h: css pixels; pw, ph: the pixels of the screen they stand on
  resize(w, h, pw, ph) {
    if (Math.abs(w - this.w) < 0.5 && Math.abs(h - this.h) < 0.5 && pw === this.pw && ph === this.ph) return;
    Object.assign(this, { w, h, pw, ph });
    if (!this.on) return;
    clearTimeout(this.again);
    // (the window is being resized: the picture is stretched meanwhile)
    if (this.face) this.again = setTimeout(() => this.draw(), 120);
    else this.draw();
  }

  release() {
    if (!this.on) return;
    super.release();
    clearTimeout(this.again);
    this.job = this.face = null;
    for (const c of this.el.querySelectorAll('.rv-face')) drop(c);
    this.el.classList.remove('photo', 'drawn');
  }

  _show() {
    const pic = this.pic, key = `${pic ? pic.key : ''}|${this.pw}x${this.ph}`;
    if (this.face && this.face.key === key) return void (this.job = null);
    const job = (this.job = {}), mine = () => this.on && this.job === job;
    const put = (bmp, wait) =>
      inTurn(this.soft, () => {
        if (mine() && !(wait && this.face)) this._put(bmp, wait ? '' : key, wait);
        if (bmp) bmp.close();
      });
    if (!pic) return put(null, false);
    const late = this.soft && !this.face ? setTimeout(() => mine() && put(null, true), LATE) : 0;
    pictureBitmap(pic).then(
      (bmp) => {
        clearTimeout(late);
        put(bmp, false);
      },
      () => {
        // unreadable: the drawn ground
        clearTimeout(late);
        if (!mine()) return;
        this.bad = pic.key;
        this.draw();
      },
    );
  }

  // wait: the photo is on its way
  _put(bmp, key, wait) {
    const c = this._paint(bmp, wait), old = this.face, fade = bmp && old && !old.photo && this._seen();
    Object.assign(c, { key, photo: !!bmp });
    this.face = c;
    this.el.classList.toggle('photo', !!bmp);
    this.el.classList.toggle('drawn', !bmp && !wait);
    if (!old) return void this.el.prepend(c);
    old.after(c);
    if (!fade) return void drop(old);
    // (read once, so that the fade starts from nothing)
    c.classList.add('soft');
    void c.offsetWidth;
    c.classList.add('in');
    setTimeout(() => {
      c.classList.remove('soft', 'in');
      drop(old);
    }, 500);
  }

  _seen() {
    const r = this.el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight;
  }

  _paint(bmp, wait) {
    const { w, h, pw, ph } = this, c = document.createElement('canvas');
    c.className = 'rv-face';
    c.width = pw;
    c.height = ph;
    // (opaque and drawn by the processor: a picture of the page, not one more
    // layer for the graphics card)
    const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true });
    ctx.scale(pw / w, ph / h);
    ctx.fillStyle = DARK;
    ctx.fillRect(0, 0, w, h);
    if (bmp) {
      const { s, u0, v0 } = this.at, b = this.pic.box;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, (b[0] - u0) * s, (b[1] - v0) * s, (b[2] - b[0]) * s, (b[3] - b[1]) * s);
    } else if (!wait) paintGround(ctx, w, h, this.along(44), this.meta.id);
    shade(ctx, w, h);
    if (this.track) this._ink(ctx);
    if (this.over) this.over(ctx);
    return c;
  }

  // The track on its dark casing, thinner where the bends touch each other, and
  // its two ends.
  _ink(ctx) {
    const line = new Path2D(this._path()), k = this.fine();
    ctx.lineJoin = ctx.lineCap = 'round';
    // (parts: what a ride did of it, the rest in grey; see stats/parts-ridden.js)
    const parts = this.meta.parts, rode = parts && new Path2D(parts.map((r) => this._path(...r)).join(''));
    for (const [color, width, path] of [[CASE, 3 * k + 3.4, line], [parts ? '#aab4cc' : LINE, (parts ? 2.2 : 3) * k, line], [LINE, 3.4 * k, rode]]) {
      if (!path) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    const end = (d) => this.pos(d).slice(0, 2), a = end(parts ? parts[0][0] : 0), b = end(parts ? parts[parts.length - 1][1] : this.track.length);
    if (this.closes(a, b)) {
      finish(ctx, ...a, 7.4);
      disc(ctx, ...a, 3.6 + 0.8, '#fff');
      disc(ctx, ...a, 3.6 - 0.8, GO);
      return;
    }
    finish(ctx, ...b, 6);
    disc(ctx, ...a, 7, CASE);
    disc(ctx, ...a, 5.8, '#fff');
    disc(ctx, ...a, 4.2, GO);
  }
}

// (its pixels go at once, not when the page gets round to it)
function drop(c) {
  c.width = c.height = 0;
  c.remove();
}

function disc(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

// (chequered disc)
function finish(ctx, x, y, r) {
  disc(ctx, x, y, r + 2, CASE);
  disc(ctx, x, y, r, '#fff');
  ctx.fillStyle = '#10172b';
  for (const a of [Math.PI, 0]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r - 1.2, a, a + Math.PI / 2);
    ctx.fill();
  }
}

// Darker towards the edges, and much more under the profile.
function shade(ctx, w, h) {
  const veil = (x0, y0, x1, y1, rgb, stops) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [at, a] of stops) g.addColorStop(at, `rgba(${rgb},${a})`);
    ctx.fillStyle = g;
    ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) || w, Math.abs(y1 - y0) || h);
  };
  const edge = [[0, 0.35], [0.36, 0.1], [1, 0]], side = w * 0.07;
  veil(0, 0, side, 0, '5,10,26', edge);
  veil(w, 0, w - side, 0, '5,10,26', edge);
  veil(0, 0, 0, h * 0.14, '5,10,26', edge);
  veil(0, h, 0, h * 0.52, '10,16,34', [[0, 0.9], [0.083, 0.9], [0.417, 0.63], [1, 0]]);
}
