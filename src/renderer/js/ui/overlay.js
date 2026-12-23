// Data overlay drawn on a 2D canvas over the 3D view (replay preview and MP4).
import { drawProfile, drawMinimap, drawWorkout, gradeColor } from './charts.js';
import { zoneColor } from '../workout/workout.js';
import { fmtTime, fmtNum } from './format.js';

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function metricList(d, f) {
  const out = [];
  const add = (id, label, value, unit, color) => f[id] && out.push({ label, value, unit, color });
  add('power', 'PUISSANCE', fmtNum(d.power), 'W', zoneColor(d.power || 0, d.ftp));
  add('wkg', 'W/KG', fmtNum(d.wkg, 1), 'W/kg', '#ffffff');
  if (d.target != null) add('target', 'OBJECTIF', fmtNum(d.target), 'W', zoneColor(d.target, d.ftp));
  add('hr', 'CARDIO', d.hr ? fmtNum(d.hr) : '--', 'bpm', '#ff6b81');
  add('cadence', 'CADENCE', d.cadence != null ? fmtNum(d.cadence) : '--', 'rpm', '#ffffff');
  add('speed', 'VITESSE', fmtNum((d.speed || 0) * 3.6, 1), 'km/h', '#ffffff');
  add('distance', 'DISTANCE', fmtNum((d.distance || 0) / 1000, 2), 'km', '#ffffff');
  add('time', 'TEMPS', fmtTime(d.time), '', '#ffffff');
  add('grade', 'PENTE', fmtNum(d.grade, 1), '%', gradeColor(d.grade || 0));
  add('altitude', 'ALTITUDE', fmtNum(d.altitude), 'm', '#ffffff');
  add('ascent', 'D+', fmtNum(d.ascent), 'm', '#ffffff');
  return out;
}

// Shrinks the font (down to 60 %) then truncates with an ellipsis so `text` fits in maxW.
function fitText(ctx, text, maxW, size, weight, font) {
  let s = size;
  ctx.font = font(s, weight);
  while (s > size * 0.6 && ctx.measureText(text).width > maxW) {
    s -= 1;
    ctx.font = font(s, weight);
  }
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

export function drawOverlay(ctx, W, H, d, opts) {
  // scale on the short side so portrait (stories) videos keep readable proportions
  const k = (Math.min(W, H) / 1080) * ((opts.scale || 100) / 100);
  const font = (size, weight = 700) => `${weight} ${Math.round(size * k)}px "Segoe UI", "Inter", system-ui, sans-serif`;
  const metrics = metricList(d, opts.fields || {});
  const layout = opts.layout || 'bottom';
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  const hasMap = !!(opts.minimap && d.route);
  // title (kept clear of the mini-map)
  if (opts.title && d.title) {
    const tx = 40 * k, ty = 40 * k;
    const maxW = W - tx - 40 * k - (hasMap ? 290 * k : 0) - 18 * k;
    const title = fitText(ctx, d.title, maxW, 34, 800, font);
    const titleFont = ctx.font;
    const titleW = ctx.measureText(title).width;
    let sub = '', subFont = '', subW = 0;
    if (d.subtitle) {
      sub = fitText(ctx, d.subtitle, maxW, 22, 600, font);
      subFont = ctx.font;
      subW = ctx.measureText(sub).width;
    }
    const tw = Math.max(titleW, subW);
    const bh = (d.subtitle ? 92 : 62) * k;
    ctx.fillStyle = 'rgba(10,14,26,0.55)';
    rounded(ctx, tx - 18 * k, ty - 14 * k, tw + 36 * k, bh, 14 * k);
    ctx.fill();
    ctx.fillStyle = '#ff6a2b';
    ctx.fillRect(tx - 18 * k, ty - 14 * k, 6 * k, bh);
    ctx.fillStyle = '#fff';
    ctx.font = titleFont;
    ctx.fillText(title, tx, ty + 30 * k);
    if (sub) {
      ctx.font = subFont;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillText(sub, tx, ty + 64 * k);
    }
  }

  // mini-map
  if (hasMap) {
    const s = 250 * k;
    drawMinimap(ctx, W - s - 40 * k, 40 * k, s, s, d.route, d.dRoute, { background: 'rgba(10,14,26,0.55)', range: d.range });
  }

  // workout chart (top left, under the title)
  if (opts.fields?.target && d.workout) {
    const ww = Math.min(460 * k, W - 80 * k - (hasMap ? 290 * k : 0)), wh = 80 * k;
    const wx = 40 * k, wy = (opts.title && d.title ? 150 : 40) * k;
    ctx.fillStyle = 'rgba(10,14,26,0.55)';
    rounded(ctx, wx - 10 * k, wy - 10 * k, ww + 20 * k, wh + 20 * k, 12 * k);
    ctx.fill();
    drawWorkout(ctx, wx, wy, ww, wh, d.workout, d.ftp, d.workoutT);
  }

  // elevation profile
  let bottomY = H;
  if (layout === 'bottom') {
    // tiles wrap onto several balanced rows when the frame is narrow (vertical video)
    const tileH = 120 * k, gap = 12 * k, maxW = W - 80 * k;
    const n = metrics.length;
    const fitCols = Math.max(1, Math.floor((maxW + gap) / (165 * k + gap)));
    const rows = n ? Math.ceil(n / fitCols) : 0;
    const cols = rows ? Math.ceil(n / rows) : 0;
    bottomY = H - 30 * k - rows * tileH - Math.max(0, rows - 1) * gap;
    if (n) bottomY = Math.min(bottomY, H - tileH - 30 * k);
    const tw = cols ? Math.min(230 * k, (maxW - gap * (cols - 1)) / cols) : 0;
    for (let r = 0; r < rows; r++) {
      const row = metrics.slice(r * cols, (r + 1) * cols);
      const totalW = tw * row.length + gap * (row.length - 1);
      let x = (W - totalW) / 2;
      const y = bottomY + r * (tileH + gap);
      for (const m of row) {
        drawTile(ctx, x, y, tw, tileH, m, k, font);
        x += tw + gap;
      }
    }
    if (!n) bottomY = H - 30 * k;
    if (opts.profile && d.profile) {
      const ph = 110 * k;
      const py = bottomY - ph - 18 * k;
      ctx.fillStyle = 'rgba(10,14,26,0.45)';
      rounded(ctx, 40 * k, py - 8 * k, W - 80 * k, ph + 16 * k, 12 * k);
      ctx.fill();
      drawProfile(ctx, 52 * k, py, W - 104 * k, ph, d.profile, d.sProfile, { labels: true });
    }
  } else {
    // left column
    const tw = 260 * k, th = 104 * k, gap = 12 * k;
    let y = ((opts.title ? 140 : 20) + (opts.fields?.target && d.workout ? 120 : 20)) * k;
    for (const m of metrics) {
      if (y + th > H - (opts.profile ? 190 : 40) * k) break;
      drawTile(ctx, 40 * k, y, tw, th, m, k, font);
      y += th + gap;
    }
    if (opts.profile && d.profile) {
      const ph = 110 * k;
      const py = H - ph - 40 * k;
      ctx.fillStyle = 'rgba(10,14,26,0.45)';
      rounded(ctx, 40 * k, py - 8 * k, W - 80 * k, ph + 16 * k, 12 * k);
      ctx.fill();
      drawProfile(ctx, 52 * k, py, W - 104 * k, ph, d.profile, d.sProfile, { labels: true });
    }
  }

  // watermark (under the mini-map, or top-right corner)
  ctx.font = font(18, 700);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.textAlign = 'right';
  ctx.fillText('CycloSim 3D', W - 40 * k, (hasMap ? 318 : 40) * k);
  ctx.restore();
}

function drawTile(ctx, x, y, w, h, m, k, font) {
  ctx.fillStyle = 'rgba(10,14,26,0.62)';
  rounded(ctx, x, y, w, h, 14 * k);
  ctx.fill();
  ctx.fillStyle = m.color;
  ctx.fillRect(x, y + 14 * k, 5 * k, h - 28 * k);
  ctx.textAlign = 'left';
  ctx.font = font(19, 700);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(m.label, x + 20 * k, y + 34 * k);
  ctx.font = font(52, 800);
  ctx.fillStyle = m.color;
  let size = 52;
  while (size > 26 && ctx.measureText(m.value).width > w - 40 * k - (m.unit ? 50 * k : 0)) {
    size -= 2;
    ctx.font = font(size, 800);
  }
  ctx.fillText(m.value, x + 18 * k, y + h - 22 * k);
  if (m.unit) {
    const vw = ctx.measureText(m.value).width;
    ctx.font = font(20, 600);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(m.unit, x + 24 * k + vw, y + h - 24 * k);
  }
}
