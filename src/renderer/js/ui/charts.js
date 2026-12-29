// Canvas drawings shared by the live HUD, the replay and the video overlay:
// elevation profile, mini-map, workout chart.
import { zoneColor, workoutStats, stepWatts } from '../workout/workout.js';
import { drawSign } from './signmark.js';

// Colour of a gradient (%): blue downhill, green on the flat, then yellow,
// orange, red and crimson, blending from one to the next (7.9 % and 8.1 % look
// alike). Ready-made in steps of 0.1 %.
const GRADES = [[-5, 0x38bdf8], [-1.5, 0x4ade80], [1, 0x4ade80], [3.5, 0xfacc15], [6.5, 0xfb923c], [9.5, 0xef4444], [13.5, 0x9f1239]];
const G0 = GRADES[0][0], G1 = GRADES[GRADES.length - 1][0];
const RAMP = Array.from({ length: Math.round((G1 - G0) * 10) + 1 }, (_, i) => {
  const g = G0 + i / 10;
  let k = 0;
  while (k < GRADES.length - 2 && g > GRADES[k + 1][0]) k++;
  const [ga, ca] = GRADES[k], [gb, cb] = GRADES[k + 1], t = Math.max(0, Math.min(1, (g - ga) / (gb - ga)));
  const mix = [16, 8, 0].map((sh) => Math.round(((ca >> sh) & 255) * (1 - t) + ((cb >> sh) & 255) * t));
  return '#' + mix.map((v) => v.toString(16).padStart(2, '0')).join('');
});
export const gradeColor = (g) => RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(((+g || 0) - G0) * 10)))];

// Area under a profile, in one piece (no seams between columns), coloured by
// the gradient along its length. X, Y: canvas position of the sample i.
export function fillProfile(ctx, i0, i1, X, Y, G, base) {
  const xa = X(i0), xb = X(i1);
  if (!(xb > xa)) return;
  const paint = ctx.createLinearGradient(xa, 0, xb, 0);
  let last = -Infinity;
  for (let i = i0; i <= i1; i++) {
    const px = X(i);
    if (px - last < 1 && i < i1) continue;
    last = px;
    paint.addColorStop(Math.max(0, Math.min(1, (px - xa) / (xb - xa))), gradeColor(G(i)));
  }
  ctx.fillStyle = paint;
  ctx.beginPath();
  ctx.moveTo(xa, base);
  for (let i = i0; i <= i1; i++) ctx.lineTo(X(i), Y(i));
  ctx.lineTo(xb, base);
  ctx.closePath();
  ctx.fill();
}

// size: [width, height] in css pixels when they were read already (several
// canvases: all the sizes first, then the drawings, for a single layout)
export function fitCanvas(canvas, size = [canvas.clientWidth, canvas.clientHeight]) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(size[0] * dpr)), h = Math.max(1, Math.round(size[1] * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { w, h, dpr };
}

// Where another rider of a comparison is, on a profile or a small map
function otherDot(ctx, x, y, r, color) {
  ctx.fillStyle = 'rgba(10,14,26,0.85)';
  ctx.beginPath();
  ctx.arc(x, y, r * 1.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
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
  // area coloured by gradient; the part already ridden is dimmed
  const area = (alpha) => {
    ctx.globalAlpha = alpha;
    fillProfile(ctx, i0, i1, (i) => X(s[i]), (i) => Y(e[i]), (i) => g[i], y + h);
    ctx.globalAlpha = 1;
  };
  if (sNow == null || sNow <= from || opts.whole) area(0.9); // (whole: nothing is behind, see screens/preview.js)
  else {
    const xn = Math.max(x, Math.min(x + w, X(sNow)));
    for (const [xa, xb, alpha] of [[x, xn, 0.35], [xn, x + w, 0.9]]) {
      if (xb - xa < 0.5) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(xa, y, xb - xa, h);
      ctx.clip();
      area(alpha);
      ctx.restore();
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1, h / 90);
  ctx.beginPath();
  for (let i = i0; i <= i1; i++) {
    if (i === i0) ctx.moveTo(X(s[i]), Y(e[i]));
    else ctx.lineTo(X(s[i]), Y(e[i]));
  }
  ctx.stroke();

  // the portions: their limits (dashed lines), their colour along the base, and
  // the one being ridden (the last one entered when some overlap)
  if (opts.sections && opts.sections.length) {
    const cur = sNow == null ? null : opts.sections.findLast((q) => sNow >= q.start && sNow < q.end);
    if (cur) {
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(X(Math.max(from, cur.start)), y, X(Math.min(to, cur.end)) - X(Math.max(from, cur.start)), h);
    }
    const marks = new Set();
    for (const q of opts.sections) for (const d of [q.start, q.end]) if (d > from + 1 && d < to - 1) marks.add(Math.round(X(d)));
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (const px of marks) {
      ctx.beginPath();
      ctx.moveTo(px + 0.5, y);
      ctx.lineTo(px + 0.5, y + h);
      ctx.stroke();
    }
    ctx.restore();
    const foot = opts.foot ?? 0;
    for (const q of foot ? opts.sections : []) {
      const a = X(Math.max(from, q.start)), b = X(Math.min(to, q.end));
      if (b <= a) continue;
      ctx.globalAlpha = !cur || q === cur ? 1 : 0.55;
      ctx.fillStyle = KIND_COLOR[q.kind] || KIND_COLOR.none;
      ctx.fillRect(a, y + h - foot, Math.max(1, b - a - 1), foot);
      ctx.globalAlpha = 1;
    }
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

  const line = (v) => {
    let k = i0;
    while (k < i1 && s[k + 1] < v) k++;
    const t = (v - s[k]) / Math.max(1e-6, s[k + 1] - s[k]);
    return Y(e[k] + (e[k + 1] - e[k]) * Math.max(0, Math.min(1, t)));
  };
  const dots = []; // [x, y, r]
  // the traffic lights and the stops: [{ s, kind }], along the top; only a line where they are many
  if (opts.signs && opts.signs.length) {
    const r = opts.signSize || Math.max(3.2, Math.min(8, h / 16)), room = [], top = y + (opts.labels ? (opts.labelSize || 11) * 1.5 : 0);
    for (const q of opts.signs) {
      if (q.s < from || q.s > to) continue;
      const px = X(q.s);
      ctx.fillStyle = 'rgba(255,90,90,.55)';
      ctx.fillRect(px - 0.5, top + 2 * r, 1, Math.max(0, line(q.s) - top - 2 * r));
      if (room.length && px - room.at(-1) < r * 1.5) continue;
      room.push(px);
      drawSign(ctx, px, top + r + 1, r, q.kind);
    }
  }
  // the others of a comparison: [{ s, color }]
  for (const o of opts.others || []) {
    if (o.s < from || o.s > to) continue;
    const r = Math.max(3.5, h / 18);
    dots.push([X(o.s), line(o.s), r * 1.35]);
    otherDot(ctx, X(o.s), line(o.s), r, o.color);
  }
  if (sNow != null && sNow >= from && sNow <= to) {
    // current position marker
    const px = X(sNow), py = line(sNow);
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
    dots.push([px, py, r + ctx.lineWidth / 2]);
  }
  if (opts.labels) {
    const fs = opts.labelSize || Math.max(10, Math.round(h / 7));
    ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const most = `${Math.round(hi - pad * 0.6)} m`, least = `${Math.round(lo + pad)} m`;
    let top = y + 3, foot = y + h - 3;
    if (opts.labelSize) {
      // readable over the profile, and beside its line and its dots, not under them
      // (« 96 m » that begins on the line looks like « −96 m »)
      const over = [], wide = Math.max(ctx.measureText(most).width, ctx.measureText(least).width) + 8;
      for (let px = 0; px < wide; px += 2) over.push(line(from + (px / w) * (to - from)));
      for (const [px, py, r] of dots) {
        const beside = Math.max(0, px - x - wide), half = beside < r ? Math.sqrt(r * r - beside * beside) : 0;
        if (half) over.push(py - half, py + half);
      }
      const a = Math.min(...over), b = Math.max(...over);
      if (a < top + fs + 1 && b + 2 * fs + 6 < y + h) top = Math.max(top, b + 1);
      if (b > foot - fs - 1 && a - 2 * fs - 6 > y) foot = Math.min(foot, a - 1);
      ctx.strokeStyle = 'rgba(11,16,32,0.6)';
      ctx.lineWidth = fs / 4;
      ctx.lineJoin = 'round';
      ctx.strokeText(most, x + 4, top);
      ctx.textBaseline = 'bottom';
      ctx.strokeText(least, x + 4, foot);
      ctx.textBaseline = 'top';
    }
    ctx.fillText(most, x + 4, top);
    ctx.textBaseline = 'bottom';
    ctx.fillText(least, x + 4, foot);
  }
}

// Colours of the kinds of portions (the same as .sec-k in styles.css).
export const KIND_COLOR = { climb: '#dc2626', up: '#ea580c', descent: '#2563eb', down: '#0891b2', rolling: '#7c3aed', flat: '#16a34a', none: '#64748b' };

// Rows of a ribbon of portions: one, or more where some of them overlap.
export function portionRows(list) {
  const ends = [];
  const row = list.map((q) => {
    let k = ends.findIndex((e) => e <= q.start + 1);
    if (k < 0) k = ends.length < 3 ? ends.length : 2;
    ends[k] = Math.max(ends[k] || 0, q.end);
    return k;
  });
  return { row, count: Math.max(1, ends.length) };
}

// The portions as a ribbon under a profile. opts: { dpr, background, numbers,
// on (id of the selected one), over (id of the one under the mouse) }
export function drawPortions(ctx, x, y, w, h, list, length, opts = {}) {
  const dpr = opts.dpr || 1, { row, count } = portionRows(list), rh = h / count;
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(x, y, w, h);
  }
  ctx.save();
  ctx.font = `700 ${Math.round(Math.min(12, rh / dpr - 5) * dpr)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  list.forEach((q, i) => {
    const a = x + (q.start / length) * w, b = x + (q.end / length) * w, top = y + row[i] * rh;
    const lit = opts.on == null || q.id === opts.on || q.id === opts.over;
    ctx.globalAlpha = lit ? 1 : 0.42;
    ctx.fillStyle = KIND_COLOR[q.kind] || KIND_COLOR.none;
    ctx.beginPath();
    ctx.roundRect(a + 0.5 * dpr, top + dpr, Math.max(1.5 * dpr, b - a - dpr), rh - 2 * dpr, Math.min(4 * dpr, (b - a) / 3));
    ctx.fill();
    if (q.id != null && q.id === opts.over && q.id !== opts.on) {
      ctx.strokeStyle = '#ffffffb0';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    }
    if (opts.numbers && b - a > ctx.measureText('0'.repeat(String(i + 1).length)).width + 5 * dpr) {
      ctx.fillStyle = '#fff';
      ctx.fillText(String(i + 1), (a + b) / 2, top + rh / 2 + 0.5 * dpr);
    }
  });
  ctx.restore();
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
  const near = (d) => P(Math.max(0, Math.min(route.n - 1, Math.round(d / route.ds)))), r = Math.max(4, Math.min(w, h) / 22);
  // the traffic lights and the stops: [{ d, kind }]
  for (const q of opts.signs || []) drawSign(ctx, ...near(q.d), Math.max(2, Math.min(w, h) / 75), q.kind);
  // the others of a comparison: [{ d, color }]
  for (const o of opts.others || []) otherDot(ctx, ...near(o.d), r * 0.8, o.color);
  if (dNow != null) {
    const [px, py] = near(dNow);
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
