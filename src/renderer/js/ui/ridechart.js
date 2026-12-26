// Ride timeline for the ride details: power (5 s smoothing) over the elevation,
// with markers ("balises") at the start and end of the portion where each
// selected best power was done.
import { fitCanvas } from './charts.js';
import { fmtTime } from './format.js';
import { durLabel } from '../stats/power.js';

const POWER = '#338ced';
const BAND = 'rgba(250, 204, 21, 0.10)';
const BAND_ON = 'rgba(250, 204, 21, 0.14)';
const MARK = '#facc15';

const key = (m) => m.id ?? m.d;
const nameOf = (m) => m.name || durLabel(m.d);

export class RideChart {
  constructor(container, samples) {
    this.el = container;
    this.S = samples || {};
    this.marks = []; // [{ d, start, watts, pr }] or, for a named portion, [{ id, name, d, start, watts }]
    this.focus = null;
    this.hover = null;
    // with other curves under it (see curves.js): their horizontal axis, what to
    // tell when the mouse moves (its place, 0 to 1, or null), and the mean in W
    this.axis = this.onPoint = this.mean = null;
    container.innerHTML = '<canvas class="ride-chart"></canvas><div class="ride-chart-tip" hidden></div><i class="crv-line" hidden></i><i class="crv-dot" hidden></i>';
    this.line = container.querySelector('.crv-line');
    this.dot = container.querySelector('.crv-dot');
    this.canvas = container.querySelector('canvas');
    this.tip = container.querySelector('.ride-chart-tip');
    const P = this.S.power || [];
    // 5 s rolling mean (raw 1 Hz power is too spiky to read)
    this.smooth = P.map((_, i) => {
      let s = 0, n = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(P.length - 1, i + 2); k++) (s += P[k] || 0), n++;
      return n ? s / n : 0;
    });
    this.onMove = (e) => {
      const r = this.canvas.getBoundingClientRect();
      if (this.onPoint) {
        const f = (e.clientX - r.left - 40) / (r.width - 50);
        return this.onPoint(f < 0 || f > 1 ? null : f);
      }
      this.hover = (e.clientX - r.left) / r.width;
      this.draw();
    };
    this.onLeave = () => {
      if (this.onPoint) return this.onPoint(null);
      this.hover = null;
      this.draw();
    };
    this.canvas.addEventListener('mousemove', this.onMove);
    this.canvas.addEventListener('mouseleave', this.onLeave);
    // (it says the size once at the start: that is the first drawing)
    this.ro = new ResizeObserver(([e]) => {
      const now = [Math.round(e.contentRect.width), Math.round(e.contentRect.height)].join();
      if (now === this.seen) return;
      this.seen = now;
      this.draw();
    });
    this.ro.observe(this.canvas);
  }

  setAxis(axis) {
    this.axis = axis;
    if (this.seen) this.draw();
  }

  // the line and the dot of the mouse at a sample, or nothing: elements of the
  // page, the chart is not drawn again
  point(i) {
    const at = i != null && this.where ? this.where(i) : null;
    this.line.hidden = this.dot.hidden = !at;
    if (!at) return;
    Object.assign(this.line.style, { top: at.top + 'px', height: at.height + 'px', transform: `translateX(${Math.round(at.x)}px)` });
    this.dot.style.transform = `translate(${at.x}px, ${at.y}px)`;
  }

  // names of the marks that hold a sample
  within(i) {
    return this.marks.filter((m) => i >= m.start && i < m.start + m.d).map(nameOf);
  }

  setMarks(marks, focus = null) {
    this.marks = marks;
    this.focus = focus;
    // one label row per marked record: the chart grows with them
    const height = 190 + Math.min(marks.length, 13) * 16 + 'px', same = this.canvas.style.height === height;
    this.canvas.style.height = height;
    if (this.seen && same) this.draw(); // (else: with its new size)
  }

  draw() {
    const c = this.canvas;
    if (!c.isConnected) return;
    const { w, h, dpr } = fitCanvas(c);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const P = this.smooth, A = this.S.alt || [];
    const n = P.length;
    if (n < 2) return;
    const padL = 40 * dpr, padR = 10 * dpr, padB = (this.axis ? 6 : 18) * dpr;
    const rows = Math.min(this.marks.length, 13);
    const padT = (10 + rows * 16) * dpr;
    const W = w - padL - padR, H = h - padT - padB;
    const X = (i) => padL + (this.axis ? this.axis.at(i) : i / (n - 1)) * W;
    let pMax = 100;
    for (const v of P) pMax = Math.max(pMax, v);
    pMax = Math.ceil((pMax * 1.08) / 50) * 50;
    const Y = (p) => padT + H - (p / pMax) * H;
    this.where = (i) => ({ x: X(i) / dpr, y: Y(P[i]) / dpr, top: padT / dpr, height: H / dpr });

    // elevation, in the background
    if (A.length === n) {
      let lo = Infinity, hi = -Infinity;
      for (const a of A) (lo = Math.min(lo, a)), (hi = Math.max(hi, a));
      const span = Math.max(20, hi - lo);
      const YA = (a) => padT + H - ((a - lo) / span) * H * 0.55;
      ctx.beginPath();
      ctx.moveTo(X(0), padT + H);
      for (let i = 0; i < n; i++) ctx.lineTo(X(i), YA(A[i]));
      ctx.lineTo(X(n - 1), padT + H);
      ctx.closePath();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fill();
    }

    // grid + axis labels
    ctx.font = `${11 * dpr}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = '#8f9bb8';
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const stepW = pMax > 600 ? 200 : 100;
    for (let p = 0; p <= pMax; p += stepW) {
      ctx.beginPath();
      ctx.moveTo(padL, Y(p));
      ctx.lineTo(padL + W, Y(p));
      ctx.stroke();
      ctx.fillText(`${p}`, padL - 6 * dpr, Y(p));
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const total = n - 1;
    const tick = [60, 300, 600, 900, 1800, 3600, 7200].find((t) => total / t <= 8) || 7200;
    if (this.axis) {
      // (written once, under the last of the curves)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
      for (const [f] of this.axis.ticks(W / dpr)) if (f) ctx.fillRect(Math.round(padL + f * W), padT, 1, H);
    } else for (let t = 0; t <= total; t += tick) ctx.fillText(fmtTime(t), X(t), padT + H + 4 * dpr);

    // shaded band behind the power line: the selected record only
    const order = [...this.marks].sort((a, b) => b.d - a.d).slice(0, 14);
    for (const m of order) {
      if (this.focus !== key(m) && !(this.focus == null && order.length === 1)) continue;
      const x0 = X(m.start), x1 = X(Math.min(n - 1, m.start + m.d - 1));
      ctx.fillStyle = this.focus === key(m) ? BAND_ON : BAND;
      ctx.fillRect(x0, padT, Math.max(2 * dpr, x1 - x0), H);
    }

    if (this.mean) {
      ctx.strokeStyle = 'rgba(143, 155, 184, 0.75)';
      ctx.lineWidth = dpr;
      ctx.setLineDash([5 * dpr, 5 * dpr]);
      ctx.beginPath();
      ctx.moveTo(padL, Math.round(Y(this.mean)) + 0.5);
      ctx.lineTo(padL + W, Math.round(Y(this.mean)) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // power
    ctx.beginPath();
    for (let i = 0; i < n; i++) (i ? ctx.lineTo(X(i), Y(P[i])) : ctx.moveTo(X(i), Y(P[i])));
    ctx.strokeStyle = POWER;
    ctx.lineWidth = 1.5 * dpr;
    ctx.stroke();

    // markers: dashed lines at the start and end, a flag and a label per row
    ctx.textBaseline = 'middle';
    order.forEach((m, k) => {
      const yl = (10 + k * 16 + 7) * dpr;
      const x0 = X(m.start), x1 = X(Math.min(n - 1, m.start + m.d - 1));
      const on = this.focus == null || this.focus === key(m);
      ctx.globalAlpha = on ? 1 : 0.35;
      ctx.strokeStyle = MARK;
      ctx.lineWidth = (this.focus === key(m) ? 2 : 1.2) * dpr;
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      for (const x of [x0, x1]) {
        ctx.beginPath();
        ctx.moveTo(x, yl);
        ctx.lineTo(x, padT + H);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // bracket joining the two markers
      ctx.beginPath();
      ctx.moveTo(x0, yl);
      ctx.lineTo(x1, yl);
      ctx.stroke();
      for (const x of [x0, x1]) {
        ctx.beginPath();
        ctx.arc(x, yl, 2.6 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = MARK;
        ctx.fill();
      }
      const label = `${m.pr ? '★ ' : ''}${m.name ? `${m.name} · ${fmtTime(m.d)}` : durLabel(m.d)} · ${m.watts} W`;
      ctx.font = `${(this.focus === key(m) ? 700 : 600)} ${11 * dpr}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(label).width;
      let lx = x1 + 6 * dpr;
      if (lx + tw > padL + W) lx = Math.max(padL, x0 - 6 * dpr - tw);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fde68a';
      ctx.fillText(label, lx, yl);
      ctx.globalAlpha = 1;
    });

    // hover read-out
    if (this.hover != null && this.hover * c.clientWidth * dpr >= padL) {
      const i = Math.max(0, Math.min(n - 1, Math.round(((this.hover * c.clientWidth * dpr - padL) / W) * (n - 1))));
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(i), padT);
      ctx.lineTo(X(i), padT + H);
      ctx.stroke();
      const S = this.S;
      const inMarks = this.within(i);
      this.tip.hidden = false;
      this.tip.innerHTML = `<b>${fmtTime(S.t ? S.t[i] : i)}</b> · ${Math.round((S.power || [])[i] || 0)} W${S.hr && S.hr[i] ? ` · ${S.hr[i]} bpm` : ''}${S.cad && S.cad[i] != null ? ` · ${S.cad[i]} rpm` : ''}${A[i] != null ? ` · ${Math.round(A[i])} m` : ''}${S.grade && S.grade[i] != null ? ` · pente ${String(S.grade[i]).replace('.', ',').replace('-', '−')} %` : ''}${inMarks.length ? ` · dans : ${inMarks.join(', ')}` : ''}`;
      const left = Math.min(c.clientWidth - this.tip.offsetWidth - 4, Math.max(0, X(i) / dpr + 10));
      this.tip.style.left = left + 'px';
    } else this.tip.hidden = true;
  }

  dispose() {
    this.ro.disconnect();
    this.canvas.removeEventListener('mousemove', this.onMove);
    this.canvas.removeEventListener('mouseleave', this.onLeave);
  }
}
