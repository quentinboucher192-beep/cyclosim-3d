// Radar chart: one spoke per duration, all on the same scale (share of what is possible, 0 at the
// centre). The outer polygon is 100 %, the filled shape is what was done.
import { BaseChart, SERIES } from './statcharts.js';

const INK = '#e8ecf5', INK2 = '#8f9bb8', GRID = '#26314f', SURFACE = '#151d33';
const FONT = '"Segoe UI", Inter, system-ui, sans-serif';
const TOP = 1.1; // the end of the spokes: what is above goes no further

// rows: [{ label, share (null: nothing), tip }]
export class RadarChart extends BaseChart {
  constructor(container, opts = {}) {
    super(container, opts.height || 400);
    this.opts = opts;
    this.rows = [];
  }
  setData(rows) {
    this.rows = rows;
    this.changed();
  }
  draw() {
    const { ctx, w, h } = this.setup(), n = this.rows.length;
    if (!n) return;
    const cx = w / 2, cy = h / 2, R = Math.max(20, Math.min(w / 2 - 62, h / 2 - 34));
    const at = (i, s) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2, r = (Math.min(TOP, s) / TOP) * R;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, a];
    };
    const ring = (s) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) ctx.lineTo(...at(i, s).slice(0, 2));
      ctx.closePath();
    };
    this.geom = { cx, cy, R };
    ctx.lineWidth = 1;
    ctx.strokeStyle = GRID;
    for (const s of [0.25, 0.5, 0.75]) {
      ring(s);
      ctx.stroke();
    }
    this.rows.forEach((_, i) => {
      const [x, y] = at(i, TOP);
      ctx.strokeStyle = i === this.hoverIndex ? INK2 : GRID;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.stroke();
    });
    // what was done; over a spoke without a value, the two around it are joined by a dotted line
    const has = (i) => this.rows[(i + n) % n].share != null, pts = this.rows.map((r, i) => (r.share == null ? null : at(i, r.share)));
    ctx.fillStyle = SERIES[0] + '40';
    ctx.strokeStyle = SERIES[0];
    ctx.lineWidth = 2;
    ctx.lineJoin = ctx.lineCap = 'round';
    const some = pts.filter(Boolean);
    if (some.length > 2) {
      ctx.beginPath();
      for (const p of some) ctx.lineTo(p[0], p[1]);
      ctx.fill();
    }
    for (let i = 0; i < n; i++) {
      if (!has(i)) continue;
      let k = 1;
      while (k < n && !has(i + k)) k++;
      if (k === n) break; // (one value alone)
      const a = pts[i], b = pts[(i + k) % n];
      ctx.setLineDash(k > 1 ? [2, 6] : []);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // what is possible
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = INK;
    ring(1);
    ctx.stroke();
    ctx.setLineDash([]);
    pts.forEach((p, i) => {
      if (!p) return;
      ctx.beginPath();
      ctx.arc(p[0], p[1], i === this.hoverIndex ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = SERIES[0];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = SURFACE;
      ctx.stroke();
    });
    // names of the spokes, with the share under them
    ctx.textBaseline = 'middle';
    this.rows.forEach((r, i) => {
      const [x, y, a] = at(i, TOP), c = Math.cos(a), s = Math.sin(a);
      ctx.textAlign = Math.abs(c) < 0.2 ? 'center' : c > 0 ? 'left' : 'right';
      const tx = x + c * 10, ty = y + s * 18;
      ctx.font = `600 13px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.fillText(r.label, tx, ty - 8);
      ctx.font = `12px ${FONT}`;
      ctx.fillStyle = INK2;
      ctx.fillText(r.share == null ? '—' : `${Math.round(r.share * 100)} %`, tx, ty + 8);
    });
    // the scale, between the first two spokes
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'center';
    for (const s of [0.25, 0.5, 0.75, 1]) {
      const a = Math.PI / n - Math.PI / 2, r = (s / TOP) * R * Math.cos(Math.PI / n), t = `${s * 100} %`, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, tw = ctx.measureText(t).width;
      ctx.fillStyle = SURFACE + 'cc';
      ctx.fillRect(x - tw / 2 - 3, y - 7, tw + 6, 14);
      ctx.fillStyle = s === 1 ? INK : INK2;
      ctx.fillText(t, x, y);
    }

  }
  hover(e) {
    const n = this.rows.length;
    if (!n || !this.geom) return;
    const b = this.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    const a = Math.atan2(y - this.geom.cy, x - this.geom.cx) + Math.PI / 2, i = (Math.round((a / (Math.PI * 2)) * n) + n) % n;
    if (i !== this.hoverIndex) {
      this.hoverIndex = i;
      this.draw();
    }
    this.showTip(x, y, this.rows[i].tip);
  }
}
