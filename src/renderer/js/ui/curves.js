// The curves of a passage or of a ride: one small chart for each quantity, one
// under the other, on the same horizontal axis (distance or time), over the
// profile of the road in grey. One line follows the mouse through all of them.
//
// One canvas holds all the charts. It is drawn when it comes into view and when
// its size, its data or its axis change, never when the mouse moves: the line,
// the dots and the values are elements of the page put at their place.
import { fitCanvas } from './charts.js';
import { esc } from './dom.js';
import { fmtNum, fmtTime } from './format.js';

// (checked together on the dark surface, for every kind of colour vision)
export const QUANTITIES = [
  { id: 'power', name: 'Puissance', unit: 'W', digits: 0, color: '#338ced', span: 100 },
  { id: 'reserve', name: 'Réserve estimée', unit: '%', digits: 0, color: '#b8860b', span: 100, least: true },
  { id: 'hr', name: 'Fréquence cardiaque', unit: 'bpm', digits: 0, color: '#f2617a', span: 24 },
  { id: 'cad', name: 'Cadence', unit: 'rpm', digits: 0, color: '#ae6bcb', span: 24 },
  { id: 'speed', name: 'Vitesse', unit: 'km/h', digits: 1, color: '#64a03c', span: 6 },
];
const PALE = 'rgba(232, 236, 245, 0.42)';
export const PAD_L = 40, PAD_R = 10; // the same as the chart of the power of a ride
const HEAD = 24, PLOT = 54, FOOT = 26, ROW = HEAD + PLOT;
const nb = '\u00a0', FONT = '"Segoe UI", Inter, system-ui, sans-serif';

// Width of a text in the page, without asking the page for it.
let ruler = null;
function widthOf(text, font) {
  ruler ||= document.createElement('canvas').getContext('2d');
  ruler.font = `${font} ${FONT}`;
  return ruler.measureText(text).width;
}

const written = (q, v) => `${fmtNum(v, q.digits)}${nb}${q.unit}`;
const headHtml = (q, c, tip) => `<div class="crv-head" title="${tip}"><i class="crv-key" style="background:${q.color}"></i><b>${q.name}</b><span class="crv-stat"><i class="crv-dash"></i>moy.${nb}${written(q, c.mean)}</span><span class="crv-stat">${q.least ? 'mini' : 'max'}${nb}${written(q, c.max)}</span></div>`;

// The same head above the chart of the power of a ride, with a place for its value.
export const powerHead = (mean, max) => `<div class="crv-row">${headHtml(QUANTITIES[0], { mean, max }, 'Courbe lissée sur 5 secondes ; maximum sur une seconde')}<output class="crv-val"></output></div>`;

// ------------------------------------------------------------------ axis ---
const METRES = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
const SECONDS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const metres = (v, step = 10) => (step >= 1000 || v >= 1000 ? `${fmtNum(v / 1000, step >= 1000 ? 0 : step >= 100 ? 1 : 2)}${nb}km` : `${fmtNum(v)}${nb}m`);

// Where the samples are along the width, 0 to 1. X: distances or times, in order.
export class Axis {
  constructor(kind, X, end) {
    Object.assign(this, { kind, X, end: end > 0 ? end : 1 });
  }
  at(i) {
    return this.X[i] / this.end;
  }
  // the sample that is the nearest to a place
  index(f, X = this.X) {
    const v = f * this.end;
    let lo = 0, hi = X.length - 1;
    while (hi - lo > 1) {
      const q = (lo + hi) >> 1;
      if (X[q] <= v) lo = q;
      else hi = q;
    }
    return v - X[lo] <= X[hi] - v ? lo : hi;
  }
  // [place, text] of its marks. width: css pixels
  ticks(width) {
    const steps = this.kind === 'd' ? METRES : SECONDS, most = Math.max(2, Math.min(10, width / 92));
    const step = steps.find((s) => this.end / s <= most) || steps[steps.length - 1], out = [];
    // (none so near the end that its text would be cut)
    for (let v = 0; !v || (1 - v / this.end) * width > 14; v += step) out.push([v / this.end, this.kind === 'd' ? (v ? metres(v, step) : '0') : fmtTime(v)]);
    return out;
  }
}

// The choice « Distance | Temps » is the same for all the curves of a kind.
const chosen = { segment: 'd', ride: 't' };
const shown = new Set();
const seg = (kind) => `<div class="seg crv-axis" role="group" aria-label="Axe horizontal">${[['d', 'Distance'], ['t', 'Temps']].map(([k, name]) => `<button type="button" data-x="${k}" class="${chosen[kind] === k ? 'on' : ''}" aria-pressed="${chosen[kind] === k}">${name}</button>`).join('')}</div>`;

// ----------------------------------------------------------------- scale ---
// Lowest, highest and marks of a chart 54 px high. A quantity that comes near 0
// starts from 0; else only what it covers is shown, or nothing would be seen.
function scaleOf(q, lo, hi) {
  if (q.id !== 'hr' && lo < hi * 0.45) lo = 0;
  if (hi - lo < q.span) {
    const mid = (hi + lo) / 2;
    lo = Math.max(0, mid - q.span / 2);
    hi = lo + q.span;
  }
  const span = hi - lo, step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => span / s <= 2.6) || 2000;
  const a = lo && lo - span * 0.08, b = hi + span * 0.08, marks = [];
  for (let v = Math.ceil(a / step) * step; v <= b; v += step) marks.push(v);
  return { a, b, marks };
}

// A line through the measures V, cut where there are none. More than one sample
// in a column of pixels: its lowest and its highest, nothing is lost.
function trace(ctx, V, X, Y, dense) {
  let pen = false, col = null, first = 0, last = 0, lo = 0, hi = 0;
  const to = (x, v) => {
    if (pen) ctx.lineTo(x, Y(v));
    else ctx.moveTo(x, Y(v));
    pen = true;
  };
  const column = () => {
    if (col == null) return;
    to(col, first);
    if (hi > lo) for (const v of [lo, hi, last]) to(col, v);
    col = null;
  };
  ctx.beginPath();
  for (let i = 0; i < V.length; i++) {
    const v = V[i];
    if (v !== v) {
      column();
      pen = false;
    } else if (!dense) {
      if (!pen) ctx.moveTo(X(i) - 0.01, Y(v));
      pen = true;
      ctx.lineTo(X(i), Y(v));
    } else {
      const x = Math.round(X(i));
      if (x !== col) {
        column();
        col = x;
        first = lo = hi = v;
      } else if (v < lo) lo = v;
      else if (v > hi) hi = v;
      last = v;
    }
  }
  column();
}

export class Curves {
  /**
   * @param {HTMLElement} box empty element of the page
   * @param {object} o
   *   kind: 'segment' | 'ride'
   *   data, ghost: see stats/passage.js (ghost: the passage to compare with)
   *   title: html, on the left above the curves; names: [of the passage, of the ghost]
   *   choice: false when the choice of the axis is elsewhere (see axisChoice)
   *   above: { el, chart } the chart of the power of a ride (a RideChart) when it is
   *     above these curves, and its head (see powerHead): same axis, same line
   */
  constructor(box, { kind = 'segment', data, ghost = null, title = '', names = null, choice = true, above = null }) {
    Object.assign(this, { box, kind, data, ghost, names, above });
    this.rows = QUANTITIES.filter((q) => data.q[q.id]);
    const n = kind === 'ride' ? 5 : 3;
    const tip = (q) => (q.id === 'reserve' ? 'Ce qu’il vous restait à dépenser au-dessus du seuil, d’après la puissance' : q.id === 'hr' ? 'Mesure de votre ceinture, telle quelle' : `Courbe lissée sur ${n}${nb}secondes${q.id === 'cad' ? ' ; moyenne sans les moments où vous ne pédalez pas' : ''}`);
    box.classList.add('crv');
    box.innerHTML = `${title || choice ? `<div class="crv-top"><div class="crv-title">${title}</div><div class="crv-legend" hidden></div>${choice ? seg(kind) : ''}</div>` : ''}
      <div class="crv-rows" tabindex="0" role="group" aria-label="Courbes : ${this.rows.map((q) => `${q.name}, moyenne ${written(q, data.q[q.id].mean)}, maximum ${written(q, data.q[q.id].max)}`).join(' ; ')}. Flèches gauche et droite pour lire les valeurs." style="height:${this.rows.length * ROW + FOOT}px">
        <canvas></canvas>
        ${this.rows.map((q) => `<div class="crv-row" style="height:${ROW}px">${headHtml(q, data.q[q.id], tip(q))}<output class="crv-val"></output><i class="crv-dot" style="background:${q.color}"></i></div>`).join('')}
        <div class="crv-ticks"></div><i class="crv-line"></i><output class="crv-at"></output>
      </div>`;
    const $ = (s) => box.querySelector(s);
    this.area = $('.crv-rows');
    this.canvas = $('canvas');
    this.vals = [...box.querySelectorAll('.crv-val')];
    this.dots = [...box.querySelectorAll('.crv-dot')];
    this.line = $('.crv-line');
    this.where = $('.crv-at');
    this.foot = $('.crv-ticks');
    this.ticks = []; // of the axis: { el, x, half }
    this.place = null; // of the mouse, 0 to 1
    this.legend();
    this.setAxis(chosen[kind]);
    if (choice) wireChoice(box, kind);

    this.area.addEventListener('pointermove', (e) => {
      const r = this.area.getBoundingClientRect(), f = (e.clientX - r.left - PAD_L) / (r.width - PAD_L - PAD_R);
      this.point(f < -0.01 || f > 1.01 ? null : Math.max(0, Math.min(1, f)));
    });
    for (const ev of ['pointerleave', 'blur']) this.area.addEventListener(ev, () => this.point(null));
    this.area.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      this.point(this.place == null ? (dir > 0 ? 0 : 1) : Math.max(0, Math.min(1, this.place + dir * (e.shiftKey ? 0.05 : 0.005))));
    });
    // (it says the size once at the start: that is the first drawing, if in view)
    this.ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (!w || w === this.w) return;
      this.w = w;
      this.changed();
    });
    this.ro.observe(this.area);
    this.io = new IntersectionObserver((list) => {
      this.seen = list[list.length - 1].isIntersecting;
      if (this.seen && this.late) this.changed();
    }, { root: box.closest('.modal-body, #main'), rootMargin: '150px 0px' });
    this.io.observe(this.area);
    shown.add(this);
  }

  get height() {
    return this.rows.length * ROW;
  }

  legend() {
    const el = this.box.querySelector('.crv-legend');
    if (!el || !this.names) return;
    el.hidden = !this.ghost;
    if (this.ghost) el.innerHTML = `<span><i class="crv-key"></i>${this.names[0]}</span><span><i class="crv-key pale"></i>${this.names[1]}</span>`;
  }

  // the passage to compare with, once it has been read
  setGhost(ghost) {
    const f = this.place;
    this.ghost = ghost;
    this.legend();
    this.setAxis(this.axis.kind);
    if (f != null) this.point(f);
  }

  setAxis(kind) {
    const { data, ghost } = this;
    // (in time, the axis goes to the end of the longer of the two)
    this.axis = kind === 'd' ? new Axis('d', data.d, data.length) : new Axis('t', data.t, Math.max(data.sec, ghost ? ghost.sec : 0));
    this.box.querySelectorAll('.crv-axis button').forEach((b) => {
      const on = b.dataset.x === kind;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    });
    this.point(null);
    this.changed();
    if (this.above) this.above.chart.setAxis(this.axis);
  }

  changed() {
    this.late = !(this.w && this.seen);
    if (!this.late) this.draw();
  }

  draw() {
    const { data, ghost, axis } = this, { w, h, dpr } = fitCanvas(this.canvas, [this.w, this.height + FOOT]);
    const ctx = this.canvas.getContext('2d'), x0 = PAD_L * dpr, W = w - (PAD_L + PAD_R) * dpr, base = this.height * dpr;
    const X = (i) => x0 + axis.at(i) * W, dense = data.n > W * 1.5;
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.font = `${11 * dpr}px ${FONT}`;

    // the marks of the axis, written once for all the charts
    const marks = axis.ticks(W / dpr);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (const [f] of marks) if (f) this.rows.forEach((_, k) => ctx.fillRect(Math.round(x0 + f * W), (k * ROW + HEAD) * dpr, 1, PLOT * dpr));
    this.foot.innerHTML = marks.map(([f, text]) => `<span style="left:${PAD_L + (f * W) / dpr}px">${text}</span>`).join('');
    this.ticks = marks.map(([f, text], i) => ({ el: this.foot.children[i], x: PAD_L + (f * W) / dpr, half: widthOf(text, '11px') / 2 }));
    ctx.textBaseline = 'middle';

    // the road, the same behind each chart
    const road = this.road(X, W, dense);
    this.scales = this.rows.map((q, k) => {
      const V = data.q[q.id].v, G = ghost && ghost.q[q.id] && ghost.q[q.id].v;
      const top = (k * ROW + HEAD) * dpr, H = PLOT * dpr;
      let lo = Infinity, hi = -Infinity;
      for (const A of G ? [V, G] : [V]) for (const v of A) (v < lo && (lo = v)), v > hi && (hi = v);
      const s = scaleOf(q, lo, hi), Y = (v) => top + H - ((v - s.a) / (s.b - s.a)) * H;
      if (road) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.13)';
        ctx.save();
        ctx.translate(0, top);
        ctx.fill(road);
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      for (const v of s.marks) ctx.fillRect(x0, Math.round(Y(v)), W, 1);
      ctx.fillRect(x0, Math.round(top + H), W, 1);
      ctx.fillStyle = '#8f9bb8';
      ctx.textAlign = 'right';
      for (const v of s.marks) ctx.fillText(fmtNum(v), x0 - 7 * dpr, Y(v));
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, top - 2 * dpr, W + 2 * dpr, H + 4 * dpr);
      ctx.clip();
      if (G) {
        ctx.strokeStyle = PALE;
        ctx.lineWidth = 1.5 * dpr;
        const A = axis.kind === 'd' ? ghost.d : ghost.t;
        trace(ctx, G, (i) => x0 + (A[i] / axis.end) * W, Y, ghost.n > W * 1.5);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(143, 155, 184, 0.75)';
      ctx.lineWidth = dpr;
      ctx.setLineDash([5 * dpr, 5 * dpr]);
      ctx.beginPath();
      ctx.moveTo(x0, Math.round(Y(data.q[q.id].mean)) + 0.5);
      ctx.lineTo(x0 + W * axis.at(data.n - 1), Math.round(Y(data.q[q.id].mean)) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = q.color;
      ctx.lineWidth = (dense ? 1.4 : 2) * dpr;
      trace(ctx, V, X, Y, dense);
      ctx.stroke();
      ctx.restore();
      return s;
    });
    if (this.place != null) this.point(this.place);
  }

  // Profile of the road, from the foot of a chart up to two thirds of it.
  road(X, W, dense) {
    const A = this.data.alt, dpr = window.devicePixelRatio || 1, H = PLOT * dpr;
    if (!A) return null;
    let lo = Infinity, hi = -Infinity;
    for (const a of A) (a < lo && (lo = a)), a > hi && (hi = a);
    if (!(hi >= lo)) return null;
    const span = Math.max(15, hi - lo), path = new Path2D(), step = dense ? Math.max(1, Math.floor(A.length / W)) : 1, n = A.length;
    path.moveTo(X(0), H);
    for (let i = 0; i < n; i = i === n - 1 ? n : Math.min(n - 1, i + step)) if (A[i] === A[i]) path.lineTo(X(i), H - (0.06 + ((A[i] - lo) / span) * 0.6) * H);
    path.lineTo(X(n - 1), H);
    path.closePath();
    return path;
  }

  // The line, the dots and the values at a place (0 to 1), or nothing.
  point(f) {
    this.place = f;
    const { data, ghost, axis, w } = this;
    for (const el of this.above ? [this.area, this.above.el] : [this.area]) el.classList.toggle('crv-on', f != null && !!w);
    if (f == null || !w) {
      for (const m of this.ticks) m.el.style.visibility = '';
      if (this.above) this.above.chart.point(null);
      return;
    }
    const W = w - PAD_L - PAD_R, last = axis.at(data.n - 1), i = axis.index(Math.min(f, last)), out = f > last + 0.002; // (after the end, in time)
    const x = PAD_L + (out ? f : axis.at(i)) * W, right = f > 0.5;
    const A = ghost && (axis.kind === 'd' ? ghost.d : ghost.t), j = A && f * axis.end <= A[ghost.n - 1] + 0.5 ? axis.index(f, A) : -1;
    const side = right ? `translateX(${Math.min(x - 9, w - 222)}px) translateX(-100%)` : `translateX(${Math.max(x + 9, 186)}px)`;
    this.rows.forEach((q, k) => {
      const v = out ? NaN : data.q[q.id].v[i], g = j >= 0 && ghost.q[q.id] ? ghost.q[q.id].v[j] : NaN, s = this.scales && this.scales[k];
      this.vals[k].innerHTML = `${v === v ? `<b>${written(q, v)}</b>` : `<b class="none">${out ? 'arrivé' : '—'}</b>`}${g === g ? `<span><i class="crv-key pale"></i>${written(q, g)}</span>` : ''}`;
      this.vals[k].style.transform = side;
      this.dots[k].hidden = !(v === v && s);
      if (v === v && s) this.dots[k].style.transform = `translate(${x}px, ${HEAD + PLOT - ((v - s.a) / (s.b - s.a)) * PLOT}px)`;
    });
    if (this.above) {
      const el = this.above.el.querySelector('.crv-val');
      el.innerHTML = `<b>${written(QUANTITIES[0], this.above.chart.smooth[i] || 0)}</b>`;
      el.style.transform = side;
      this.above.chart.point(i);
    }
    this.line.style.transform = `translateX(${Math.round(x)}px)`;
    // once for all: time, distance, altitude, gradient, and the time on the record
    const d = data.d[i], t = data.t[i], g = data.grade ? data.grade[i] : NaN, alt = data.alt ? data.alt[i] : NaN, ride = this.kind === 'ride';
    const far = `<b>${data.length < 1000 ? `${fmtNum(d)}${nb}m` : `${fmtNum(d / 1000, 2)}${nb}km`}</b>`, parts = [];
    if (out) parts.push(`<b>${fmtTime(f * axis.end)}</b>`);
    else {
      parts.push(...(ride ? [`<b>${fmtTime(t)}</b>`, far] : [far, `<b>${fmtTime(t)}</b>`]));
      if (ride && alt === alt) parts.push(`${fmtNum(alt)}${nb}m`);
      if (g === g) parts.push(`pente ${fmtNum(g, 1).replace('-', '−')}${nb}%`);
      if (ghost) {
        const late = Math.round(t - timeAt(ghost, d));
        parts.push(late ? `${Math.abs(late)}${nb}s ${late > 0 ? 'derrière' : 'devant'} votre record` : 'à égalité avec votre record');
      }
      const inside = this.above ? this.above.chart.within(i) : [];
      if (inside.length) parts.push(`dans : ${inside.map(esc).join(', ')}`);
    }
    // under the line, whole, in the place of the marks of the axis that it touches
    const text = parts.join(' · '), wide = Math.min(w - 8, Math.ceil(widthOf(text.replace(/<[^>]*>/g, ''), '600 12px')) + 22), left = Math.round(Math.max(4, Math.min(w - wide - 4, x - wide / 2)));
    this.where.innerHTML = text;
    this.where.style.width = wide + 'px';
    this.where.style.transform = `translateX(${left}px)`;
    for (const m of this.ticks) m.el.style.visibility = m.x + m.half > left - 6 && m.x - m.half < left + wide + 6 ? 'hidden' : '';
  }

  dispose() {
    this.ro.disconnect();
    this.io.disconnect();
    shown.delete(this);
    this.box.replaceChildren();
  }
}

// Time of a passage at a distance from its start.
function timeAt(c, d) {
  let lo = 0, hi = c.n - 1;
  while (hi - lo > 1) {
    const q = (lo + hi) >> 1;
    if (c.d[q] <= d) lo = q;
    else hi = q;
  }
  const step = c.d[hi] - c.d[lo];
  return c.t[lo] + (step > 0 ? Math.max(0, Math.min(1, (d - c.d[lo]) / step)) * (c.t[hi] - c.t[lo]) : 0);
}

function wireChoice(box, kind) {
  box.querySelectorAll('.crv-axis button').forEach((b) => (b.onclick = () => {
    chosen[kind] = b.dataset.x;
    for (const c of shown) if (c.kind === kind) c.setAxis(chosen[kind]);
    box.querySelectorAll('.crv-axis button').forEach((x) => x.classList.toggle('on', x === b));
  }));
}

// The choice of the axis put elsewhere than above the curves.
export function axisChoice(box, kind) {
  box.innerHTML = seg(kind);
  wireChoice(box, kind);
}
