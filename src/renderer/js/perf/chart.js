// The course of one recording, two panels over the same axis (time or
// distance): the pictures a second, and under them the slowdowns, as tall as
// they were long. A low pace and jerks are two different troubles: they are
// seen apart.
import { BaseChart, SERIES } from '../ui/statcharts.js';
import { esc } from '../ui/dom.js';
import { fmtNum, fmtTime } from '../ui/format.js';
import { ETAT } from './recorder.js';
import { causeName, fmtMs } from './causes.js';

const INK2 = '#8f9bb8', GRID = '#26314f', AXIS = '#3a4a74', SURFACE = '#151d33';
const TOP = 26, PACE = 158, GAP = 34, SLOW = 56, FOOT = 28; // heights (px)
const PAD = { l: 52, r: 18 };
export const CHART_HEIGHT = TOP + PACE + GAP + SLOW + FOOT;

const TIMES = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200];
const METRES = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
const fmtPlace = (m) => `km ${fmtNum(m / 1000, 1)}`;

export class PaceChart extends BaseChart {
  constructor(box) {
    super(box, CHART_HEIGHT);
    this.rows = [];
  }

  // doc: a whole session; axis: 'temps' or 'distance'
  setData(doc, axis) {
    const ride = doc.meta.genre === 'sortie';
    this.low = doc.meta.bilan.seuil_lent || 36;
    this.axis = axis;
    // (a ride has its own time, without the pauses; a replay can be sped up)
    const place = axis === 'distance' ? (r) => r[7] : ride ? (r) => r[8] : (r, i) => i;
    this.rows = [];
    this.out = []; // the seconds that do not count: { x, cache }
    doc.lignes.forEach((r, i) => {
      if (r[11] & (ETAT.pause | ETAT.cache)) this.out.push({ x: place(r, i), cache: !!(r[11] & ETAT.cache) });
      else if (!(r[11] & ETAT.demarrage)) this.rows.push({ x: place(r, i), t: ride ? r[8] : i, m: r[7], fps: r[0], worst: r[1], card: r[3] });
    });
    this.events = doc.ralentis.map((e) => ({ ...e, x: axis === 'distance' ? e.m : ride ? e.temps : e.t }));
    this.hoverIndex = null;
    this.changed();
  }

  // One point every two pixels: the average, the slowest and the fastest second.
  bins(w) {
    let x0 = Infinity, x1 = -Infinity, top = this.low;
    for (const r of this.rows) {
      x0 = Math.min(x0, r.x);
      x1 = Math.max(x1, r.x);
      top = Math.max(top, r.fps);
    }
    for (const e of this.events) {
      x0 = Math.min(x0, e.x);
      x1 = Math.max(x1, e.x);
    }
    if (!(x1 - x0 > 0)) x1 = x0 + 1;
    if (x0 < (x1 - x0) * 0.04) x0 = 0; // (the first seconds are not counted)
    const n = Math.max(1, Math.min(Math.floor((w - PAD.l - PAD.r) / 2), this.rows.length));
    const at = (x) => Math.min(n - 1, Math.floor(((x - x0) / (x1 - x0)) * n));
    const out = Array.from({ length: n }, () => null);
    const box = (k) => out[k] || (out[k] = { k, n: 0, sum: 0, lo: Infinity, hi: 0, t: 0, m: 0, worst: 0, card: 0, cards: 0, events: [] });
    for (const r of this.rows) {
      const b = box(at(r.x));
      b.n++;
      b.sum += r.fps;
      b.lo = Math.min(b.lo, r.fps);
      b.hi = Math.max(b.hi, r.fps);
      b.t += r.t;
      b.m += r.m;
      b.worst = Math.max(b.worst, r.worst);
      if (r.card >= 0) {
        b.card += r.card;
        b.cards++;
      }
    }
    for (const e of this.events) box(at(e.x)).events.push(e);
    return { list: out.filter(Boolean), n, x0, x1, top };
  }

  draw() {
    const { ctx, w, h } = this.setup();
    if (!this.rows || !this.rows.length) {
      ctx.fillStyle = INK2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Pas assez de mesures pour tracer la courbe', w / 2, h / 2);
      this.list = [];
      return;
    }
    const { list, n, x0, x1, top } = this.bins(w);
    const right = w - PAD.r, span = right - PAD.l;
    const X = (k) => PAD.l + ((k + 0.5) / n) * span, Xv = (x) => PAD.l + ((x - x0) / (x1 - x0)) * span;
    this.list = list;
    this.X = X;

    // ---- the pace
    const step = top <= 45 ? 10 : top <= 90 ? 20 : top <= 150 ? 30 : 60;
    const hi = Math.max(step * 2, Math.ceil((top * 0.97) / step) * step); // (61 pictures a second do not need a scale up to 80)
    const y0 = TOP + PACE, Y = (v) => Math.max(TOP - 3, y0 - (v / hi) * PACE);
    this.title(ctx, 'Images par seconde', PAD.l, 12);
    ctx.textBaseline = 'middle';
    for (let v = 0; v <= hi; v += step) this.grid(ctx, Y(v), right, String(v), v === 0);
    const run = list.filter((b) => b.n);
    // (a pause of the replay cuts the line)
    const far = this.axis === 'temps' ? Math.max(2, Math.ceil((3 * n) / (x1 - x0))) : Infinity;
    const parts = [];
    for (const b of run) {
      const last = parts[parts.length - 1];
      if (!last || b.k - last[last.length - 1].k > far) parts.push([b]);
      else last.push(b);
    }
    const mean = (b) => b.sum / b.n;
    const wide = this.rows.length > n * 1.5; // several seconds in each point
    for (const p of parts) {
      ctx.fillStyle = SERIES[0] + '1a';
      ctx.beginPath();
      ctx.moveTo(X(p[0].k), y0);
      for (const b of p) ctx.lineTo(X(b.k), Y(mean(b)));
      ctx.lineTo(X(p[p.length - 1].k), y0);
      ctx.fill();
      if (wide) {
        ctx.fillStyle = SERIES[0] + '40';
        ctx.beginPath();
        for (const b of p) ctx.lineTo(X(b.k), Y(b.hi));
        for (const b of p.slice().reverse()) ctx.lineTo(X(b.k), Y(b.lo));
        ctx.fill();
      }
      ctx.strokeStyle = SERIES[0];
      ctx.lineWidth = 2;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      for (const b of p) ctx.lineTo(X(b.k), Y(mean(b)));
      if (p.length === 1) ctx.lineTo(X(p[0].k) + 0.1, Y(mean(p[0])));
      ctx.stroke();
    }
    // what the holes are
    ctx.textAlign = 'center';
    ctx.fillStyle = INK2;
    parts.slice(1).forEach((p, i) => {
      const last = parts[i][parts[i].length - 1], a = X(last.k), b = X(p[0].k);
      const why = this.out.filter((o) => Xv(o.x) >= a && Xv(o.x) <= b), text = why.filter((o) => o.cache).length > why.length / 2 ? 'fenêtre cachée' : 'pause';
      if (why.length && ctx.measureText(text).width < b - a - 8) ctx.fillText(text, (a + b) / 2, y0 - PACE / 4);
    });
    // below this line the picture is no longer smooth
    ctx.strokeStyle = INK2;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(PAD.l, Y(this.low));
    ctx.lineTo(right, Y(this.low));
    ctx.stroke();
    ctx.setLineDash([]);
    // (its words on the side where the curve is not)
    const end = run.filter((b) => X(b.k) > right - 120), under = end.length && end.reduce((s, b) => s + mean(b), 0) / end.length < this.low;
    this.note(ctx, `trop lent sous ${this.low}`, right - 4, Y(this.low) + (under ? -9 : 10));

    // ---- the slowdowns
    const s0 = TOP + PACE + GAP + SLOW, longest = this.events.reduce((m, e) => Math.max(m, e.ms), 0);
    const top2 = [100, 200, 300, 500, 800, 1000, 1500, 2000, 3000, 5000, 10000, 20000].find((v) => v >= longest) || longest;
    this.title(ctx, 'Durée des ralentissements', PAD.l, TOP + PACE + GAP - 14);
    ctx.textBaseline = 'middle';
    this.grid(ctx, s0, right, '0', true);
    if (longest) {
      this.grid(ctx, s0 - SLOW, right, `${String(top2 / 1000).replace('.', ',')} s`, false);
      ctx.fillStyle = SERIES[1];
      const bw = 3;
      for (const b of list) {
        if (!b.events.length) continue;
        const ms = b.events.reduce((m, e) => Math.max(m, e.ms), 0), bh = Math.max(3, (ms / top2) * SLOW);
        ctx.beginPath();
        ctx.roundRect(X(b.k) - bw / 2, s0 - bh, bw, bh, [1.5, 1.5, 0, 0]);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = INK2;
      ctx.textAlign = 'left';
      ctx.fillText('Aucun ralentissement', PAD.l + 8, s0 - SLOW / 2);
    }

    // ---- the axis
    ctx.fillStyle = INK2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const steps = this.axis === 'distance' ? METRES : TIMES;
    const every = steps.find((v) => (v / (x1 - x0)) * span >= 74) || steps[steps.length - 1];
    for (let v = Math.ceil(x0 / every) * every; v <= x1 + 1e-6; v += every) {
      const text = this.axis === 'distance' ? `${fmtNum(v / 1000, every < 1000 ? (every % 100 ? 2 : 1) : 0)} km` : fmtTime(v);
      const tw = ctx.measureText(text).width / 2;
      ctx.fillText(text, Math.min(w - tw - 2, Xv(v)), h - FOOT + 8);
    }

    // ---- under the mouse
    if (this.hoverIndex == null || !list[this.hoverIndex]) return;
    const b = list[this.hoverIndex], x = Math.round(X(b.k)) + 0.5;
    ctx.strokeStyle = AXIS;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, TOP);
    ctx.lineTo(x, s0);
    ctx.stroke();
    if (b.n) {
      ctx.beginPath();
      ctx.arc(X(b.k), Y(mean(b)), 4, 0, Math.PI * 2);
      ctx.fillStyle = SERIES[0];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = SURFACE;
      ctx.stroke();
    }
  }

  title(ctx, text, x, y) {
    ctx.fillStyle = INK2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  // A few words in the drawing, with a thin rim that keeps them readable over a line.
  note(ctx, text, x, y) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = SURFACE;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = INK2;
    ctx.fillText(text, x, y);
  }

  grid(ctx, y, right, label, base) {
    y = Math.round(y) + 0.5;
    ctx.strokeStyle = base ? AXIS : GRID;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.l, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = INK2;
    ctx.textAlign = 'right';
    ctx.fillText(label, PAD.l - 8, y);
  }

  hover(e) {
    if (!this.list || !this.list.length) return;
    const r = this.canvas.getBoundingClientRect(), mx = e.clientX - r.left;
    let best = 0, bd = Infinity;
    this.list.forEach((b, i) => {
      // (a slowdown is easier to reach than an ordinary second)
      const d = Math.abs(this.X(b.k) - mx) - (b.events.length ? 4 : 0);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best !== this.hoverIndex) {
      this.hoverIndex = best;
      this.draw();
    }
    const b = this.list[best], ev = b.events.slice().sort((x, y) => y.ms - x.ms);
    const t = b.n ? b.t / b.n : ev[0].x, m = b.n ? b.m / b.n : ev[0].m;
    const row = (color, value, text) => `<div class="tip-row"><i class="key" style="background:${color}"></i><b>${value}</b><span>${text}</span></div>`;
    this.showTip(
      this.X(b.k), e.clientY - r.top,
      `<div class="tip-title">${this.axis === 'distance' ? `${fmtPlace(m)} · ${fmtTime(t)}` : `${fmtTime(t)} · ${fmtPlace(m)}`}</div>` +
        (b.n ? row(SERIES[0], Math.round(b.sum / b.n), 'images/s') + `<div class="tip-row"><i class="key"></i><span>image la plus longue : ${fmtMs(b.worst)}</span></div>` : '') +
        (b.cards && b.n ? `<div class="tip-row"><i class="key"></i><span>carte graphique occupée à ${Math.min(100, Math.round(((b.card / b.cards) * b.sum) / b.n / 10))} %</span></div>` : '') +
        ev.slice(0, 3).map((x) => row(SERIES[1], fmtMs(x.ms), esc(causeName(x.cause)))).join('') +
        (ev.length > 3 ? `<div class="tip-row"><i class="key"></i><span>et ${ev.length - 3} autre${ev.length > 4 ? 's' : ''}</span></div>` : '')
    );
  }
}
