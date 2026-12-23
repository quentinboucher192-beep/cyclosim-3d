// Interactive canvas charts for the statistics and profile screens:
// a line chart (crosshair + tooltip, optional log X) and a column chart
// (per-column hover). Text uses the UI inks, marks carry the series colours.
import { esc } from './dom.js';

export const SERIES = ['#338ced', '#e76624']; // categorical slots 1-2 (validated on the dark surface)
const INK = '#e8ecf5', INK2 = '#8f9bb8', GRID = '#26314f', AXIS = '#3a4a74', SURFACE = '#151d33';
const FONT = '12px "Segoe UI", Inter, system-ui, sans-serif';

function niceStep(range, target) {
  const raw = range / Math.max(1, target);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function niceAxis(lo, hi, target = 5, zero = true) {
  if (zero) lo = Math.min(0, lo);
  if (hi <= lo) hi = lo + 1;
  const step = niceStep(hi - lo, target);
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo: a, hi: b, ticks };
}

export class BaseChart {
  constructor(container, height) {
    this.box = container;
    this.box.classList.add('chart-box');
    this.box.style.height = height + 'px';
    this.canvas = document.createElement('canvas');
    this.tip = document.createElement('div');
    this.tip.className = 'chart-tip';
    this.box.replaceChildren(this.canvas, this.tip);
    // It says the size once when the chart comes into the page, then at each
    // change: the chart is drawn then, once, without asking for a layout itself.
    this.ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      if (w === this.w && h === this.h) return;
      Object.assign(this, { w, h });
      this.draw();
    });
    this.ro.observe(this.box);
    this.canvas.addEventListener('pointermove', (e) => this.hover(e));
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverIndex = null;
      this.tip.style.display = 'none';
      this.draw();
    });
  }
  setup() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.w ?? this.box.clientWidth, h = this.h ?? this.box.clientHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = FONT;
    return { ctx, w, h };
  }
  showTip(x, y, htmlStr) {
    this.tip.innerHTML = htmlStr;
    this.tip.style.display = 'block';
    const bw = this.box.clientWidth;
    const tw = this.tip.offsetWidth;
    let left = x + 14;
    if (left + tw > bw - 4) left = x - tw - 14;
    this.tip.style.left = Math.max(4, left) + 'px';
    this.tip.style.top = Math.max(4, y - 10) + 'px';
  }
  // new data: drawn now, or with the size when it is not known yet
  changed() {
    if (this.w) this.draw();
  }
  dispose() {
    this.ro.disconnect();
  }
}

// series: [{ name, color, points: [[x, y], ...] }]
// opts: { logX, xTicks: [x], xFmt, yFmt, tipTitle(x), yLabel, zero }
export class LineChart extends BaseChart {
  constructor(container, opts = {}) {
    super(container, opts.height || 280);
    this.opts = opts;
    this.series = [];
  }
  setData(series) {
    this.series = series.filter((s) => s.points.length);
    this.xs = [...new Set(this.series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
    this.changed();
  }
  draw() {
    const { ctx, w, h } = this.setup();
    const o = this.opts;
    const pad = { l: 52, r: 18, t: 14, b: 28 };
    this.pad = pad;
    if (!this.series.length) {
      ctx.fillStyle = INK2;
      ctx.textAlign = 'center';
      ctx.fillText(o.empty || 'Pas encore de données', w / 2, h / 2);
      return;
    }
    const xs = this.xs;
    const tx = o.logX ? Math.log : (v) => v;
    let x0 = tx(xs[0]), x1 = tx(xs[xs.length - 1]);
    if (!(x1 - x0 > 1e-9)) {
      x0 -= 1; // a single point sits in the middle
      x1 += 1;
    }
    let ylo = Infinity, yhi = -Infinity;
    for (const s of this.series) for (const p of s.points) { ylo = Math.min(ylo, p[1]); yhi = Math.max(yhi, p[1]); }
    const ax = niceAxis(ylo, yhi, 5, o.zero !== false);
    const X = (v) => pad.l + ((tx(v) - x0) / Math.max(1e-9, x1 - x0)) * (w - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - ax.lo) / (ax.hi - ax.lo)) * (h - pad.t - pad.b);
    this.X = X;
    // grid + y ticks
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of ax.ticks) {
      const y = Math.round(Y(t)) + 0.5;
      ctx.strokeStyle = t === ax.lo ? AXIS : GRID;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.fillStyle = INK2;
      ctx.fillText((o.yFmt || String)(t), pad.l - 8, y);
    }
    // x ticks
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let lastRight = -Infinity;
    for (const t of o.xTicks || xs) {
      if (t < xs[0] || t > xs[xs.length - 1]) continue;
      const lab = (o.xFmt || String)(t);
      const x = X(t), tw = ctx.measureText(lab).width;
      if (x - tw / 2 < lastRight + 8) continue;
      ctx.fillStyle = INK2;
      ctx.fillText(lab, Math.min(w - pad.r - tw / 2, Math.max(pad.l + tw / 2, x)), h - pad.b + 8);
      lastRight = x + tw / 2;
    }
    // crosshair
    if (this.hoverIndex != null) {
      const x = Math.round(X(xs[this.hoverIndex])) + 0.5;
      ctx.strokeStyle = AXIS;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, h - pad.b);
      ctx.stroke();
    }
    // lines (series 1 on top)
    for (const s of this.series.slice().reverse()) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.setLineDash(s.dash || []);
      ctx.beginPath();
      s.points.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.noDot) continue;
      const pts = this.hoverIndex != null ? s.points.filter((p) => p[0] === xs[this.hoverIndex]) : [s.points[s.points.length - 1]];
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(X(p[0]), Y(p[1]), 4, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = SURFACE;
        ctx.stroke();
      }
    }
  }
  hover(e) {
    if (!this.series.length) return;
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    let best = 0, bd = Infinity;
    this.xs.forEach((x, i) => {
      const d = Math.abs(this.X(x) - mx);
      if (d < bd) { bd = d; best = i; }
    });
    if (best !== this.hoverIndex) {
      this.hoverIndex = best;
      this.draw();
    }
    const x = this.xs[best];
    const o = this.opts;
    const rows = this.series
      .map((s) => {
        const p = s.points.find((q) => q[0] === x);
        if (!p) return '';
        return `<div class="tip-row"><span class="key" style="background:${s.color}"></span><b>${esc((o.yFmt || String)(p[1]))}${o.yUnit ? ' ' + esc(o.yUnit) : ''}</b><span>${esc(s.name)}${p[2] ? ' · ' + esc(p[2]) : ''}</span></div>`;
      })
      .join('');
    this.showTip(this.X(x), e.clientY - r.top, `<div class="tip-title">${esc((o.tipTitle || o.xFmt || String)(x))}</div>${rows}`);
  }
}

// bars: [{ label, value, tip }]; opts: { color, yFmt, labelEvery }
export class ColumnChart extends BaseChart {
  constructor(container, opts = {}) {
    super(container, opts.height || 220);
    this.opts = opts;
    this.bars = [];
  }
  setData(bars) {
    this.bars = bars;
    this.changed();
  }
  draw() {
    const { ctx, w, h } = this.setup();
    const o = this.opts;
    const pad = { l: 52, r: 12, t: 14, b: 28 };
    const n = this.bars.length;
    if (!n) return;
    const ax = niceAxis(0, Math.max(...this.bars.map((b) => b.value), 1e-9), 4);
    const Y = (v) => pad.t + (1 - (v - ax.lo) / (ax.hi - ax.lo)) * (h - pad.t - pad.b);
    const slot = (w - pad.l - pad.r) / n;
    const bw = Math.min(24, slot * 0.6);
    this.geom = { pad, slot, bw };
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of ax.ticks) {
      const y = Math.round(Y(t)) + 0.5;
      ctx.strokeStyle = t === 0 ? AXIS : GRID;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.fillStyle = INK2;
      ctx.fillText((o.yFmt || String)(t), pad.l - 8, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let lastRight = -Infinity;
    this.bars.forEach((b, i) => {
      const cx = pad.l + slot * (i + 0.5);
      if (b.value > 0) {
        const y = Y(b.value), y0 = Y(0);
        const r = Math.min(4, (y0 - y) / 2, bw / 2);
        ctx.fillStyle = o.color || SERIES[0];
        ctx.globalAlpha = this.hoverIndex == null || this.hoverIndex === i ? 1 : 0.55;
        ctx.beginPath();
        ctx.moveTo(cx - bw / 2, y0);
        ctx.lineTo(cx - bw / 2, y + r);
        ctx.quadraticCurveTo(cx - bw / 2, y, cx - bw / 2 + r, y);
        ctx.lineTo(cx + bw / 2 - r, y);
        ctx.quadraticCurveTo(cx + bw / 2, y, cx + bw / 2, y + r);
        ctx.lineTo(cx + bw / 2, y0);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const tw = ctx.measureText(b.label).width;
      if (cx - tw / 2 > lastRight + 8) {
        ctx.fillStyle = INK2;
        ctx.fillText(b.label, cx, h - pad.b + 8);
        lastRight = cx + tw / 2;
      }
    });
  }
  hover(e) {
    if (!this.bars.length || !this.geom) return;
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const { pad, slot } = this.geom;
    const i = Math.floor((mx - pad.l) / slot);
    if (i < 0 || i >= this.bars.length) {
      this.hoverIndex = null;
      this.tip.style.display = 'none';
      this.draw();
      return;
    }
    if (i !== this.hoverIndex) {
      this.hoverIndex = i;
      this.draw();
    }
    const b = this.bars[i];
    this.showTip(pad.l + slot * (i + 0.5), e.clientY - r.top, b.tip);
  }
}

export function legendHtml(series) {
  return `<div class="chart-legend">${series.map((s) => `<span><i class="key" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}
