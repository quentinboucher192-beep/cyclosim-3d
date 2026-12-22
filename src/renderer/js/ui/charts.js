// Canvas drawings shared by the live HUD, the replay and the video overlay:
// elevation profile, mini-map, workout chart.
import { zoneColor, workoutStats, stepWatts } from '../workout/workout.js';

export function gradeColor(g) {
  if (g < -2) return '#38bdf8';
  if (g < 2) return '#4ade80';
  if (g < 5) return '#facc15';
  if (g < 8) return '#fb923c';
  if (g < 11) return '#ef4444';
  return '#9f1239';
}

export function fitCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

// prof = {s[], e[], g[], length}; sNow = position (m) within the profile
export function drawProfile(ctx, x, y, w, h, prof, sNow, opts = {}) {
  const { s, e, g, length } = prof;
  const n = s.length;
  const from = opts.from ?? 0, to = opts.to ?? length;
  let i0 = 0, i1 = n - 1;
  while (i0 < n - 1 && s[i0 + 1] < from) i0++;
  while (i1 > 0 && s[i1 - 1] > to) i1--;
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) {
    lo = Math.min(lo, e[i]);
    hi = Math.max(hi, e[i]);
  }
  const minRange = opts.minRange ?? 40;
  if (hi - lo < minRange) {
    const c = (hi + lo) / 2;
    lo = c - minRange / 2;
    hi = c + minRange / 2;
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad * 0.6;
  const X = (sv) => x + ((sv - from) / Math.max(1, to - from)) * w;
  const Y = (ev) => y + h - ((ev - lo) / (hi - lo)) * h;

  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(x, y, w, h);
  }
  // filled columns coloured by gradient
  for (let i = i0; i < i1; i++) {
    const xa = X(s[i]), xb = X(s[i + 1]);
    const done = sNow != null && s[i + 1] <= sNow;
    ctx.fillStyle = gradeColor(g[i]);
    ctx.globalAlpha = done ? 0.35 : 0.9;
    ctx.beginPath();
    ctx.moveTo(xa, y + h);
    ctx.lineTo(xa, Y(e[i]));
    ctx.lineTo(xb + 0.5, Y(e[i + 1]));
    ctx.lineTo(xb + 0.5, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1, h / 90);
  ctx.beginPath();
  for (let i = i0; i <= i1; i++) {
    if (i === i0) ctx.moveTo(X(s[i]), Y(e[i]));
    else ctx.lineTo(X(s[i]), Y(e[i]));
  }
  ctx.stroke();

  // section boundaries (dashed lines) and the section being ridden
  if (opts.sections && opts.sections.length > 1) {
    const cur = opts.sections.find((q) => sNow != null && sNow >= q.start && sNow < q.end);
    if (cur) {
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(X(Math.max(from, cur.start)), y, X(Math.min(to, cur.end)) - X(Math.max(from, cur.start)), h);
    }
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (const q of opts.sections) {
      if (q.start <= from || q.start >= to) continue;
      ctx.beginPath();
      ctx.moveTo(Math.round(X(q.start)) + 0.5, y);
      ctx.lineTo(Math.round(X(q.start)) + 0.5, y + h);
      ctx.stroke();
    }
    ctx.restore();
  }

  // selection (ride setup)
  if (opts.selection) {
    const [a, b] = opts.selection;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x, y, X(a) - x, h);
    ctx.fillRect(X(b), y, x + w - X(b), h);
    ctx.strokeStyle = '#ff6a2b';
    ctx.lineWidth = 2;
    ctx.strokeRect(X(a), y + 1, X(b) - X(a), h - 2);
  }

  if (sNow != null && sNow >= from && sNow <= to) {
    // current position marker
    let k = i0;
    while (k < i1 && s[k + 1] < sNow) k++;
    const t = (sNow - s[k]) / Math.max(1e-6, s[k + 1] - s[k]);
    const ev = e[k] + (e[k + 1] - e[k]) * Math.max(0, Math.min(1, t));
    const px = X(sNow), py = Y(ev);
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.lineTo(px, y + h);
    ctx.stroke();
    const r = Math.max(4, h / 14);
    ctx.fillStyle = opts.markerColor || '#ff6a2b';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(1.5, r / 3);
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (opts.labels) {
    const fs = Math.max(10, Math.round(h / 7));
    ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(hi - pad * 0.6)} m`, x + 4, y + 3);
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${Math.round(lo + pad)} m`, x + 4, y + h - 3);
  }
}

// Mini-map of the route (north up). `pathRange` = [d0, d1] highlighted portion.
export function drawMinimap(ctx, x, y, w, h, route, dNow, opts = {}) {
  const pad = Math.min(w, h) * 0.08;
  const sx = route.maxX - route.minX || 1, sz = route.maxZ - route.minZ || 1;
  const sc = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sz);
  const ox = x + (w - sx * sc) / 2, oz = y + (h - sz * sc) / 2;
  const P = (i) => [ox + (route.x[i] - route.minX) * sc, oz + (route.z[i] - route.minZ) * sc];
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.08) : ctx.rect(x, y, w, h);
    ctx.fill();
  }
  const step = Math.max(1, Math.floor(route.n / 1500));
  const line = (i0, i1, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = i0; i <= i1; i += step) {
      const [px, py] = P(Math.min(i, i1));
      if (i === i0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const [ex, ey] = P(i1);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  };
  const lw = Math.max(2, Math.min(w, h) / 60);
  line(0, route.n - 1, 'rgba(255,255,255,0.35)', lw);
  if (opts.range) {
    const a = Math.round(opts.range[0] / route.ds), b = Math.round(opts.range[1] / route.ds);
    line(Math.max(0, a), Math.min(route.n - 1, b), opts.color || '#ff6a2b', lw * 1.4);
  }
  if (dNow != null) {
    const i = Math.max(0, Math.min(route.n - 1, Math.round(dNow / route.ds)));
    const [px, py] = P(i);
    const r = Math.max(4, Math.min(w, h) / 22);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, r * 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = opts.color || '#ff6a2b';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Workout bar chart; tNow = workout elapsed time (s)
// opts.steps / opts.total: live steps of the running workout (ramp test cut at exhaustion)
export function drawWorkout(ctx, x, y, w, h, workout, ftp, tNow = null, opts = {}) {
  const { steps, total } = opts.steps ? { steps: opts.steps, total: opts.total } : workoutStats(workout, ftp);
  if (!total) return;
  let maxW = ftp * 1.3;
  for (const st of steps) {
    const a = stepWatts(st, 0, ftp), b = stepWatts(st, 1, ftp);
    if (a != null) maxW = Math.max(maxW, a, b);
  }
  maxW *= 1.08;
  const intensity = (opts.intensity ?? 100) / 100;
  const X = (t) => x + (t / total) * w;
  const Y = (p) => y + h - (p / maxW) * h;
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(x, y, w, h);
  }
  for (const st of steps) {
    const xa = X(st.start), xb = X(st.start + st.duration);
    if (st.from == null) {
      ctx.fillStyle = 'rgba(160,170,190,0.35)';
      ctx.fillRect(xa, Y(ftp * 0.6), xb - xa, h - (Y(ftp * 0.6) - y));
      continue;
    }
    const pa = stepWatts(st, 0, ftp) * intensity, pb = stepWatts(st, 1, ftp) * intensity;
    const gr = ctx.createLinearGradient(xa, 0, xb, 0);
    gr.addColorStop(0, zoneColor(pa, ftp));
    gr.addColorStop(1, zoneColor(pb, ftp));
    ctx.fillStyle = gr;
    ctx.globalAlpha = tNow != null && st.start + st.duration <= tNow ? 0.4 : 0.95;
    ctx.beginPath();
    ctx.moveTo(xa, y + h);
    ctx.lineTo(xa, Y(pa));
    ctx.lineTo(xb - 0.6, Y(pb));
    ctx.lineTo(xb - 0.6, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // FTP line
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x, Y(ftp));
  ctx.lineTo(x + w, Y(ftp));
  ctx.stroke();
  ctx.setLineDash([]);
  if (opts.actual) {
    // actual power trace [{t, p}]
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    opts.actual.forEach((pt, i) => {
      const px = X(pt.t), py = Y(Math.min(maxW, pt.p));
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
  }
  if (tNow != null) {
    const px = X(Math.min(total, tNow));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, y);
    ctx.lineTo(px, y + h);
    ctx.stroke();
  }
}
