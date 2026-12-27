// Views from above on the cards of the library: the route seen from above with
// its elevation profile over the bottom of the picture.
//
// Drawing the list again (search, sort, favourites) moves the same elements to
// the new cards. A view is only drawn near the visible part of the screen, and
// gives its picture back when it is far from it: hundreds of routes scroll
// as smoothly as ten.
import { FlatView } from './flatview.js';
import { lookAt, onViews, setOnScreen, trackOf } from './manager.js';
import { fillProfile } from '../ui/charts.js';
import { attachProfileHover, hideProfileHover, miniToProfile } from '../ui/profilehover.js';

const pool = new Map(); // route id -> CardView
const byEl = new WeakMap();

// (in the pixels of the screen too: also told when the window goes to another
// screen, or when the zoom changes)
const sizes = new ResizeObserver((list) => {
  for (const e of list) {
    const { width: w, height: h } = e.contentRect, p = e.devicePixelContentBoxSize[0];
    if (w && h) byEl.get(e.target)?.resize(w, h, p.inlineSize, p.blockSize);
  }
});
// Two rings around the visible part (css pixels): drawn inside the small one,
// released outside the large one.
const AHEAD = 420, BEHIND = 1400;
let near = null, far = null, scroller = null;
function observers() {
  const root = document.getElementById('main');
  if (scroller === root && near) return;
  scroller = root;
  // (only a card that is in view fades in: a hundred fades would slow the scroll)
  const seen = ({ boundingClientRect: b, rootBounds: r }) => !r || (b.bottom > r.top + AHEAD && b.top < r.bottom - AHEAD);
  near = new IntersectionObserver((l) => l.forEach((e) => e.isIntersecting && byEl.get(e.target)?.show(seen(e))), { root, rootMargin: `${AHEAD}px 0px` });
  far = new IntersectionObserver((l) => l.forEach((e) => !e.isIntersecting && byEl.get(e.target)?.release()), { root, rootMargin: `${BEHIND}px 0px` });
}
onViews(() => pool.forEach((v) => v.view && v.view.busy()));

// (a summary can be damaged, or written by another version)
const list = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
const usable = (p) => (p && Array.isArray(p.e) && p.e.length > 1 && list(p.e, p.e.length) && list(p.g, p.e.length) ? p : null);

class CardView {
  // small: a day of the plan. The same picture, drawn larger than its place so
  // that everything in it gets smaller, and without the mouse.
  // loose: in a dialog, that does not scroll with the page: always drawn.
  constructor(meta, small = false, loose = false) {
    this.small = small;
    this.loose = loose;
    this.el = document.createElement('div');
    this.el.className = small ? 'cv small' : 'cv';
    byEl.set(this.el, this);
    this.size = [0, 0, 0, 0];
    this.on = false;
    this.set(meta);
    sizes.observe(this.el, { box: 'device-pixel-content-box' });
    if (!loose) far.observe(this.el);
  }

  set(meta) {
    // (kept apart: a summary is also completed in place, it would then be compared
    // with itself)
    const from = `${meta.trk}|${meta.distance}|${JSON.stringify(meta.prof)}|${meta.parts || ''}`;
    this.meta = meta;
    if (this.view) this.view.meta = meta;
    if (from === this.from) return;
    this.from = from;
    this.release();
    if (this.view) this.view.destroy();
    this.view = null;
    for (const e of this.inside || []) e.remove();
    this.mini = meta.distance > 0 ? usable(meta.prof) : null;
    this.prof = this.mini && miniToProfile(this.mini, meta.distance);
    // (where it is on the screen is asked again: observers only tell changes, and
    // the card it goes to is not in the page yet)
    if (this.loose) return void requestAnimationFrame(() => this.show(true));
    near.unobserve(this.el);
    near.observe(this.el);
  }

  resize(w, h, pw, ph) {
    const k = this.small ? SMALL : 1, size = [w * k, h * k, pw, ph];
    this.size = size;
    if (this.view) this.view.resize(...size);
  }

  show(soft) {
    if (this.on || !this.el.isConnected) return;
    this.on = true;
    setOnScreen(this.meta.id, true);
    if (!this.view) {
      this.view = new FlatView({ meta: this.meta, track: trackOf(this.meta), frame: this.small ? 'cell' : 'card', prof: this.mini, over: (ctx) => this.mini && this._strip(ctx) });
      this.el.prepend(this.view.el);
      if (this.prof && !this.small) this._hover();
    }
    this.view.resize(...this.size);
    this.view.show(soft);
    this.view.busy();
  }

  release() {
    if (!this.on) return;
    this.on = false;
    clearTimeout(this.rest);
    setOnScreen(this.meta.id, false);
    if (this.view) this.view.release();
  }

  // Elevation profile, coloured by the slope, over the bottom of the picture.
  _strip(ctx) {
    const [w, h] = this.size, { e, g } = this.mini, n = e.length, X = (i) => (i / (n - 1)) * w, Y = (i) => this._y(e[i]);
    this.lo = Math.min(...e);
    this.span = Math.max(30, Math.max(...e) - this.lo); // (a flat route stays flat)
    ctx.save();
    ctx.globalAlpha = 0.86;
    fillProfile(ctx, 0, n - 1, X, Y, (i) => g[i], h);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < n; i++) ctx.lineTo(X(i), Y(i));
    for (const [color, width] of [['rgba(7,11,24,0.5)', 3.4], ['rgba(255,255,255,0.92)', 1.4]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.restore();
  }
  _y(ele) {
    return this.size[1] - 3 - ((ele - this.lo) / this.span) * (STRIP - 21);
  }

  // The values under the mouse, the same place on the track, and the light that
  // rides it while the mouse is on the card.
  _hover() {
    // (nothing to paint: the profile is in the picture)
    const strip = document.createElement('canvas');
    strip.width = strip.height = 0;
    strip.className = 'mini-prof';
    this.mark = document.createElement('i');
    this.mark.className = 'cv-mark';
    this.el.append(strip, this.mark);
    attachProfileHover(strip, () => ({ prof: this.prof }));
    strip.addEventListener('mousemove', (ev) => {
      const r = strip.getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), g = this.mini.g;
      this.view.quiet = true; // (the mouse leads: no travelling light meanwhile)
      this.view.point(f * this.meta.distance, g[Math.round(f * (g.length - 1))]);
    });
    strip.addEventListener('mouseleave', () => {
      this.view.quiet = false;
      this.view.point(null);
    });
    this.inside = [strip, this.mark];
  }
  // (not for a card that only passes under the mouse while the list moves)
  hover(on) {
    clearTimeout(this.rest);
    if (!on) {
      if (!this.view) return;
      this.view.quiet = false;
      this.view.light(false);
      return void this.view.point(null);
    }
    this.rest = setTimeout(() => this.on && this.prof && this.view.light(true, (d) => this._markAt(d)), 140);
  }
  _markAt(d) {
    const m = this.mark;
    if (d == null || this.span == null) return void (m.style.opacity = '');
    const e = this.mini.e, f = Math.max(0, Math.min(e.length - 1.0001, (d / this.meta.distance) * (e.length - 1))), i = f | 0;
    m.style.opacity = '1';
    m.style.transform = `translate(${((f / (e.length - 1)) * this.size[0]).toFixed(1)}px, ${this._y(e[i] + (e[i + 1] - e[i]) * (f - i)).toFixed(1)}px)`;
  }

  destroy() {
    this.release();
    if (this.view) this.view.destroy();
    for (const o of [sizes, near, far]) o.unobserve(this.el);
    this.el.remove();
  }
}
const SMALL = 1.7;
const STRIP = 54; // css pixels: the profile (33 at most) and some room above it for the mouse

// Puts the view of a route in its card. open(): a click on the picture.
export function mountCardView(card, meta, open) {
  observers();
  const host = card.querySelector('.prof-wrap');
  let v = pool.get(meta.id);
  if (v) v.set(meta);
  else pool.set(meta.id, (v = new CardView(meta)));
  if (v.el.parentElement !== host) host.prepend(v.el);
  v.hover(false); // (the card that was there went without a word from the mouse)
  mouse(card, v, open);
}
function mouse(card, v, open) {
  if (open) v.el.onclick = () => open();
  // (said again for a card that has stayed: not once more)
  card.onmouseenter = () => v.hover(true);
  card.onmousemove = () => v.view && v.view.stir();
  card.onmouseleave = () => v.hover(false);
}

// A full card out of the library (routes of the group). -> { set(meta), destroy() }
export function freeView(card, meta, open) {
  observers();
  const v = new CardView(meta, false, !card.closest('#main'));
  card.querySelector('.prof-wrap').prepend(v.el);
  mouse(card, v, open);
  return v;
}

// The same picture somewhere else than in the library. -> { destroy() }
export function cellView(host, meta) {
  observers();
  const v = new CardView(meta, true);
  host.prepend(v.el);
  return v;
}

// The library has been drawn with these routes: the views of others go, the
// missing pictures are looked for.
export function cardsShown(list) {
  hideProfileHover();
  const ids = new Set(list.map((r) => r.id));
  for (const [id, v] of pool) {
    if (ids.has(id)) continue;
    v.destroy();
    pool.delete(id);
  }
  lookAt(list).catch((e) => console.warn('views of the routes', e));
}
