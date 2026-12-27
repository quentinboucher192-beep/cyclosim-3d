// A route seen from above: the ground (picture, or drawn when there is none),
// the track, its start and finish, a dot that follows the mouse on the profile
// and a light that travels along the track. As it is: the large view of the
// details sheet and of the window that starts a ride. In the cards: flatview.js.
import { padOf, placeTrack, metresPerUnit } from './frame.js';
import { loadIndex, onViews, pictureOf, pictureUrl, viewNeeds, VIEW_CREDITS } from './manager.js';
import { paintGround } from './ground.js';
import { gradeColor } from '../ui/charts.js';

const NS = 'http://www.w3.org/2000/svg';
// (chequered disc of the finish)
const checks = (r) => `<circle r="${r + 2}" class="rv-ring"/><circle r="${r}" fill="#fff"/><path d="M0 0H${-r}A${r} ${r} 0 0 1 0 ${-r}zM0 0H${r}A${r} ${r} 0 0 1 0 ${r}z" fill="#10172b"/><circle r="${r - 0.6}" fill="none" stroke="#fff" stroke-width="1.2"/>`;
const still = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

export const div = (cls, parent) => {
  const el = document.createElement('div');
  el.className = cls;
  if (parent) parent.appendChild(el);
  return el;
};

export class RouteView {
  /**
   * meta: summary of the route; track: in world units (frame.js); frame: name
   * of a frame of FRAMES; prof: { e, g } at regular steps along the track;
   * big: with arrows, scale and credit
   */
  constructor({ meta, track, frame, prof = null, big = false }) {
    Object.assign(this, { meta, track, frame, prof, big, w: 0, h: 0, on: false, known: false, pic: null, key: '', range: null });
    this.el = div('rv');
    this.off = onViews((id) => id === this.meta.id && this.refresh());
  }

  // Size in css pixels: everything is placed again.
  resize(w, h) {
    if (Math.abs(w - this.w) < 0.5 && Math.abs(h - this.h) < 0.5) return;
    this.w = w;
    this.h = h;
    if (this.on) this.draw();
  }

  // Draws, and loads the picture (soft: it fades in, for those that are
  // looked at). release() gives back what is heavy.
  show(soft = true) {
    if (this.on) return;
    this.on = true;
    this.soft = soft;
    this.draw();
  }
  release() {
    if (!this.on) return;
    this.on = false;
    this.light(false);
    this.point(null);
    this.key = '';
    for (const k of ['img', 'ground']) {
      if (this[k]) this[k].remove();
      if (k === 'ground' && this.ground) this.ground.width = 0;
      this[k] = null;
    }
  }
  destroy() {
    this.release();
    this.off();
    this.el.remove();
  }
  // the picture has arrived (or something else changed)
  refresh() {
    if (this.on) this.draw();
  }

  async draw() {
    await loadIndex();
    if (!this.on || !this.w || !this.h) return;
    const dpr = window.devicePixelRatio || 1, T = this.track;
    this.known = true;
    this.pic = T ? pictureOf(this.meta, T) : null;
    if (this.bad && this.pic && this.bad === this.pic.key) this.pic = null;
    if (T) {
      this.at = placeTrack(T, this.w, this.h, padOf(this.frame, T, this.w, this.h), this.pic, dpr);
      this._points();
    }
    const credit = this.pic ? VIEW_CREDITS[this.pic.src] : null;
    this.el.title = this.big || !credit ? '' : credit.long;
    this._show(credit);
    if (this.ondraw) this.ondraw();
  }

  _show(credit) {
    const pic = this.pic;
    this._svg();
    this._credit(credit);
    if (!pic) this._drawn();
    else if (this.key !== pic.key) this._load(pic);
    else if (this.img) this._place(this.img, pic); // (or it is on its way)
  }

  // screen position of every point of the track, and length along the line
  _points() {
    const { u, v, n } = this.track, { s, u0, v0 } = this.at;
    const x = (this.x = new Float32Array(n)), y = (this.y = new Float32Array(n)), l = (this.l = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      x[i] = (u[i] - u0) * s;
      y[i] = (v[i] - v0) * s;
      if (i) l[i] = l[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    }
  }

  // Position at a distance (m) along the route: [x, y, index]
  pos(d) {
    const D = this.track.d, n = D.length;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (D[m] <= d) lo = m;
      else hi = m;
    }
    const t = Math.max(0, Math.min(1, (d - D[lo]) / Math.max(1e-6, D[hi] - D[lo])));
    return [this.x[lo] + (this.x[hi] - this.x[lo]) * t, this.y[lo] + (this.y[hi] - this.y[lo]) * t, lo, t];
  }

  // Distance (m) of the point of the track closest to a place of the screen,
  // null when it is further than `within` pixels.
  nearest(x, y, within) {
    if (!this.x) return null;
    let best = within * within, d = null;
    for (let i = 1; i < this.x.length; i++) {
      const ax = this.x[i - 1], ay = this.y[i - 1], dx = this.x[i] - ax, dy = this.y[i] - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-6, dx * dx + dy * dy)));
      const r = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2;
      if (r >= best) continue;
      best = r;
      d = this.track.d[i - 1] + (this.track.d[i] - this.track.d[i - 1]) * t;
    }
    return d;
  }

  // Position and altitude of n + 1 points at regular distances.
  along(n) {
    const out = [], T = this.track, e = this.prof && this.prof.e;
    for (let i = 0; T && i <= n; i++) {
      const p = this.pos((T.length * i) / n);
      out.push({ x: p[0], y: p[1], e: e ? e[Math.round((i / n) * (e.length - 1))] : 0 });
    }
    return out;
  }

  // Share of the usual thickness (0.66 to 1) that keeps the bends apart: thinner
  // when the line turns back on itself every few pixels (Alpe d'Huez).
  fine() {
    const { x, y } = this, l = this.l[this.l.length - 1];
    let turns = 0, px = x[0], py = y[0], was = null;
    for (let i = 1; i < x.length; i++) {
      const dx = x[i] - px, dy = y[i] - py;
      if (dx * dx + dy * dy < 9) continue; // (3 pixels: what the eye sees)
      const a = Math.atan2(dy, dx);
      if (was != null) turns += Math.abs(Math.atan2(Math.sin(a - was), Math.cos(a - was)));
      was = a;
      px = x[i];
      py = y[i];
    }
    return Math.max(0.66, Math.min(1, 1.3 - (3.4 * turns) / Math.max(40, l)));
  }

  // (the finish on the start: one mark for both)
  closes(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1]) < 9;
  }

  // svg path between two distances (points too close to each other are left out)
  _path(d0 = 0, d1 = this.track.length) {
    const D = this.track.d, a = this.pos(d0), b = this.pos(d1);
    let px = a[0], py = a[1], s = `M${px.toFixed(1)} ${py.toFixed(1)}`;
    for (let i = a[2] + 1; i <= b[2]; i++) {
      if (D[i] <= d0 || D[i] >= d1 || Math.abs(this.x[i] - px) + Math.abs(this.y[i] - py) < 0.9) continue;
      px = this.x[i];
      py = this.y[i];
      s += `L${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return `${s}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
  }

  _svg() {
    if (!this.svg) {
      this.shade = div('rv-shade', this.el);
      this.svg = document.createElementNS(NS, 'svg');
      this.svg.setAttribute('class', 'rv-track');
      this.svg.innerHTML = `<path class="rv-case"/><path class="rv-line"/><path class="rv-hot"/><g class="rv-ways"></g>
        <g class="rv-b">${checks(6)}</g><g class="rv-a"><circle r="7" class="rv-ring"/><circle r="5" class="rv-go"/></g>
        <g class="rv-l">${checks(7.4)}<circle r="3.6" class="rv-go"/></g>`;
      this.shade.after(this.svg);
    }
    const q = (c) => this.svg.querySelector(c);
    this.svg.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
    this.svg.style.display = this.track ? '' : 'none';
    if (!this.track) return;
    this.svg.style.setProperty('--fine', this.fine().toFixed(2));
    const full = this._path();
    q('.rv-case').setAttribute('d', full);
    q('.rv-line').setAttribute('d', full);
    q('.rv-line').classList.toggle('dim', !!this.range);
    q('.rv-hot').setAttribute('d', this.range ? (this.parts || [this.range]).map((r) => this._path(...r)).join('') : '');
    const [d0, d1] = this.range || [0, this.track.length];
    const a = this.pos(d0), b = this.pos(d1), put = (g, p) => g.setAttribute('transform', `translate(${p[0].toFixed(1)} ${p[1].toFixed(1)})`);
    put(q('.rv-a'), a);
    put(q('.rv-b'), b);
    put(q('.rv-l'), a);
    this.svg.classList.toggle('loop', this.closes(a, b));
    if (this.big) q('.rv-ways').innerHTML = this._ways(d0, d1);
  }

  // Small arrows on the line, which way it is ridden: only where it is straight
  // enough to read them.
  _ways(d0, d1) {
    const l = this.l, last = l.length - 1;
    const at = (q, from) => {
      let i = from;
      while (i < last - 1 && l[i + 1] < q) i++;
      const t = Math.max(0, Math.min(1, (q - l[i]) / Math.max(1e-6, l[i + 1] - l[i])));
      return [this.x[i] + (this.x[i + 1] - this.x[i]) * t, this.y[i] + (this.y[i + 1] - this.y[i]) * t, i];
    };
    const a = this.pos(d0), b = this.pos(d1), len = (p) => l[p[2]] + (l[Math.min(last, p[2] + 1)] - l[p[2]]) * p[3], l0 = len(a), l1 = len(b);
    let out = '', i = a[2], next = l0 + 34;
    for (let q = l0 + 20; q < l1 - 20; q += 6) {
      const p = at(q - 7, i), c = at(q, p[2]), n = at(q + 7, c[2]), dx = n[0] - p[0], dy = n[1] - p[1];
      i = p[2];
      if (q < next || Math.hypot(dx, dy) < 13.4 || Math.min(Math.hypot(c[0] - a[0], c[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) < 15) continue;
      out += `<path d="M-1.7-2.5 1.5 0-1.7 2.5" transform="translate(${c[0].toFixed(1)} ${c[1].toFixed(1)}) rotate(${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(0)})"/>`;
      next = q + 80;
    }
    return out;
  }

  _place(img, pic) {
    const { s, u0, v0 } = this.at, b = pic.box;
    img.style.left = `${(b[0] - u0) * s}px`;
    img.style.top = `${(b[1] - v0) * s}px`;
    img.style.width = `${(b[2] - b[0]) * s}px`;
    img.style.height = `${(b[3] - b[1]) * s}px`;
  }

  async _load(pic) {
    const mine = (this.loading = {});
    this.key = pic.key;
    const img = document.createElement('img');
    img.className = 'rv-pic';
    img.alt = '';
    img.draggable = false;
    let url = null, ok = false;
    try {
      url = await pictureUrl(pic);
      if (url) {
        img.src = url;
        await img.decode();
        ok = true;
      }
    } catch {
      /* unreadable: the drawn ground */
    }
    if (url && url.startsWith('blob:')) URL.revokeObjectURL(url); // (the image has it)
    if (!this.on || this.loading !== mine || this.key !== pic.key) return;
    if (!ok) {
      this.bad = pic.key;
      this.key = '';
      return this.draw();
    }
    this._place(img, pic);
    const old = [this.img, this.ground].filter(Boolean), soft = this.soft || old.length > 0;
    this.img = img;
    this.ground = null;
    img.classList.toggle('soft', soft);
    this.el.prepend(img);
    for (const e of old) this.el.prepend(e); // (under the new one until it is there)
    // (read once, so that the fade starts from nothing)
    if (soft) void img.offsetWidth;
    img.classList.add('in');
    this.el.classList.add('photo');
    this.el.classList.remove('drawn');
    if (soft) setTimeout(() => (img.classList.remove('soft'), old.forEach((e) => e.remove())), 600);
  }

  _drawn() {
    this.key = '';
    if (this.img) this.img.remove();
    this.img = null;
    if (!this.ground) {
      this.ground = document.createElement('canvas');
      this.ground.className = 'rv-ground';
      this.el.prepend(this.ground);
    }
    const c = this.ground, dpr = window.devicePixelRatio || 1, ctx = c.getContext('2d');
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.h * dpr);
    ctx.scale(dpr, dpr);
    paintGround(ctx, this.w, this.h, this.along(44), this.meta.id);
    this.el.classList.add('drawn');
    this.el.classList.remove('photo');
  }

  _credit(c) {
    if (!this.pill) {
      this.pill = div('rv-credit', this.el);
      this.bar = div('rv-scale', this.el);
    }
    this.pill.textContent = c ? c.short : '';
    this.pill.title = c ? c.long : '';
    this.pill.hidden = !c;
    // a round length, as long as fits
    const m = this.track ? metresPerUnit((this.track.box[1] + this.track.box[3]) / 2) / this.at.s : 0;
    const len = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05].find((k) => (k * 1000) / m <= 96) || 0;
    this.bar.hidden = !len || !m;
    this.bar.style.width = `${(len * 1000) / m}px`;
    this.bar.textContent = len >= 1 ? `${len} km` : `${len * 1000} m`;
  }

  // Highlights a portion (m), the rest of the track dimmed. null: the whole.
  setRange(d0, d1) {
    const T = this.track;
    this.range = T && (d0 > 1 || d1 < T.length - 1) ? [Math.max(0, d0), Math.min(T.length, d1)] : null;
    this.parts = null;
    if (this.on && this.at) this._svg();
  }

  // The same with several portions [[d0, d1], …]: what was ridden (stats/parts-ridden.js).
  setParts(parts) {
    this.setRange(parts[0][0], parts[parts.length - 1][1]);
    if (this.range) this.parts = parts;
    if (this.on && this.at) this._svg();
  }

  // Dot at a distance (m), coloured like the slope there; null: none.
  point(d, grade = 0) {
    if (d == null || !this.at || !this.track) return void (this.dot && this.dot.classList.remove('in'));
    if (!this.dot) this.dot = div('rv-dot', this.el);
    const p = this.pos(d);
    this.dot.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px)`;
    this.dot.style.color = gradeColor(grade);
    this.dot.classList.add('in');
  }

  // A light that rides the track: slower uphill, faster down. It goes round
  // again as long as the mouse moves (stir()); under a still mouse it stops at
  // the finish: nothing is drawn any more.
  // tell(d | null): where it is, for the profile
  light(on, tell = null) {
    if (!on) {
      this._dark();
      this.tour = null;
      return;
    }
    if (this.tour || still.matches || !this.on || !this.at || !this.track) return;
    this.tour = { tell, when: this._times(), t0: 0, moved: false };
    this.stir();
  }

  // The mouse has moved on the view.
  stir() {
    const T = this.tour;
    if (!T) return;
    T.moved = true;
    if (!this.raf && !this.wait && !this.quiet) this.raf = requestAnimationFrame((now) => this._ride(now));
  }

  _dark() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.wait);
    this.raf = this.wait = 0;
    if (this.glow) this.glow.remove();
    this.glow = null;
    if (this.tour && this.tour.tell) this.tour.tell(null);
  }

  _ride(now) {
    const T = this.tour, when = T.when, total = when[when.length - 1], len = this.track.length;
    const time = Math.max(4, Math.min(8, 3.2 + this.l[this.l.length - 1] / 110)), pause = 0.7; // s
    this.raf = 0;
    if (this.quiet) return this._dark(); // (the mouse leads: it goes on afterwards)
    let t = T.t0 ? (now - T.t0) / 1000 : Infinity;
    if (t >= time + pause) {
      if (T.t0 && !T.moved) {
        T.t0 = 0;
        return this._dark();
      }
      T.t0 = now;
      T.moved = false;
      t = 0;
    }
    const dpr = window.devicePixelRatio || 1;
    if (!this.glow) {
      this.glow = document.createElement('canvas');
      this.glow.className = 'rv-light';
      this.glow.width = Math.round(this.w * dpr);
      this.glow.height = Math.round(this.h * dpr);
      this.el.appendChild(this.glow);
    }
    const c = this.glow, ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.scale(dpr, dpr);
    // distance at this moment
    const k = Math.min(1, t / time) * total;
    let i = 1;
    while (i < when.length - 1 && when[i] < k) i++;
    const d = (len * (i - 1 + Math.min(1, (k - when[i - 1]) / Math.max(1e-9, when[i] - when[i - 1])))) / (when.length - 1);
    const fade = Math.min(1, t / 0.25) * (t > time ? Math.max(0, 1 - (t - time) / 0.4) : 1);
    this._comet(ctx, d, fade);
    if (T.tell) T.tell(fade > 0.05 ? d : null);
    // (30 pictures per second are enough for it)
    this.wait = setTimeout(() => {
      this.wait = 0;
      this.raf = requestAnimationFrame((at) => this._ride(at));
    }, 22);
  }

  // Time to reach each step of the profile, on the scale of a rider.
  _times() {
    const g = (this.prof && this.prof.g) || [0, 0], out = [0];
    for (let i = 1; i < g.length; i++) {
      const s = (g[i] + g[i - 1]) / 2;
      out.push(out[i - 1] + (s > 0 ? 1 + 0.17 * Math.min(14, s) : 1 / (1 + 0.11 * Math.min(8, -s))));
    }
    return out;
  }

  _comet(ctx, d, fade) {
    const [x, y, i0, t] = this.pos(d), tail = 64;
    let px = x, py = y, i = i0 + (t > 0 ? 0 : -1), gone = 0;
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    while (i >= 0 && gone < tail) {
      // (long pieces cut, for an even tail)
      let qx = this.x[i], qy = this.y[i], l = Math.hypot(qx - px, qy - py);
      if (l > 5) {
        qx = px + ((qx - px) * 5) / l;
        qy = py + ((qy - py) * 5) / l;
        l = 5;
      } else i--;
      const a = (1 - gone / tail) * fade;
      ctx.strokeStyle = `rgba(255,214,150,${(0.75 * a * a).toFixed(3)})`;
      ctx.lineWidth = 1.5 + 3 * a;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(qx, qy);
      ctx.stroke();
      gone += Math.max(0.2, l);
      px = qx;
      py = qy;
    }
    const halo = ctx.createRadialGradient(x, y, 0, x, y, 15);
    halo.addColorStop(0, `rgba(255,236,200,${0.95 * fade})`);
    halo.addColorStop(0.22, `rgba(255,190,110,${0.6 * fade})`);
    halo.addColorStop(1, 'rgba(255,130,40,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(255,255,255,${fade})`;
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // shimmer while the picture is being downloaded
  busy() {
    const n = this.on && !this.pic ? viewNeeds(this.meta.id) : null;
    this.el.classList.toggle('busy', !!(n && n.busy));
  }
}
