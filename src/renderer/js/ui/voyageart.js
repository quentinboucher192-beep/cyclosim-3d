// « Le grand voyage » drawn: the road done and the road left on the map of France, its
// profile, and the picture to share.
import { world } from '../gpxmap/slippy.js';
import { DEPARTMENTS } from '../route/departments.js';
import { depShapes, paint } from './franceart.js';
import { fmtNum } from './format.js';

const DONE = '#ff7a3d', LEFT = '#8ea2d6';
const uvOf = (V) => (V.uv = V.uv || V.pts.map((p) => world(p[0], p[1])));
export function boxOf(V) {
  const l = uvOf(V), us = l.map((p) => p[0]), vs = l.map((p) => p[1]);
  return [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)];
}
/** m: { x(u), y(v), scale }, at: whereAmI(…) or null (the whole road, not begun) */
export function drawVoyage(c, m, V, at, { light = false, land = true, width = 4, names = true, px = 12 } = {}) {
  if (land) for (const d of depShapes()) paint(c, m, d, { fill: '#1c2540', stroke: '#3a4a75', width: 1 });
  const l = uvOf(V), k = at ? at.i : 0, here = at ? world(at.pos[0], at.pos[1]) : l[0], line = (pts, col, w, dash = []) => {
    c.beginPath();
    pts.forEach(([u, v], i) => c[i ? 'lineTo' : 'moveTo'](m.x(u), m.y(v)));
    Object.assign(c, { strokeStyle: col, lineWidth: w, lineJoin: 'round', lineCap: 'round' });
    c.setLineDash(dash);
    c.stroke();
    c.setLineDash([]);
  };
  if (light) line(l, 'rgba(255,255,255,.85)', width + 3);
  line([here, ...l.slice(k + 1)], light ? '#3b4f8f' : LEFT, width * 0.75);
  if (at) line([...l.slice(0, k + 1), here], DONE, width);
  // (no name over a stage, nor over where one is)
  const taken = V.places.map((p) => [l[p.i], width]).concat(at ? [[here, width * 1.7]] : []).map(([[u, v], r]) => [m.x(u) - r, m.y(v) - r, m.x(u) + r, m.y(v) + r]);
  c.font = `600 ${px}px "Segoe UI", Inter, sans-serif`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  // (the next one, both ends and those passed last have their name first)
  const next = at && at.next ? at.next.i : -1, order = [...V.places].sort((a, b) => rank(b) - rank(a));
  function rank(p) {
    return (p.i === next ? 4 : 0) + (p.i === 0 || p.i === V.pts.length - 1 ? 3 : 0) + (p.alt ? 1 : 0);
  }
  for (const p of order) {
    const [u, v] = l[p.i], x = m.x(u), y = m.y(v), on = at && p.km <= at.km + 0.05, r = width * 0.8 + (p.alt ? 1 : 0);
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fillStyle = on ? DONE : light ? '#fff' : '#0e1526';
    c.fill();
    Object.assign(c, { lineWidth: 1.6, strokeStyle: on ? '#fff' : light ? '#3b4f8f' : LEFT });
    c.stroke();
    if (!names) continue;
    const w = c.measureText(p.name).width, box = [width * 1.8, width * 3].flatMap((e) => [[x + e, y], [x - e - w, y], [x - w / 2, y - e - px * 0.5], [x - w / 2, y + e + px * 0.5], [x + e * 0.8, y - px * 0.8], [x + e * 0.8, y + px * 0.8], [x - e * 0.8 - w, y - px * 0.8], [x - e * 0.8 - w, y + px * 0.8]]).map(([a, b]) => [a - 2, b - px * 0.62, a + w + 2, b + px * 0.62]).find((b) => !taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]));
    if (!box) continue;
    taken.push(box);
    Object.assign(c, { lineWidth: 3.5, strokeStyle: light ? 'rgba(255,255,255,.92)' : 'rgba(10,15,31,.92)', fillStyle: light ? '#17213f' : on ? '#ffd9c6' : '#e6ecff' });
    c.strokeText(p.name, box[0] + 2, (box[1] + box[3]) / 2);
    c.fillText(p.name, box[0] + 2, (box[1] + box[3]) / 2);
  }
  if (!at) return;
  const x = m.x(here[0]), y = m.y(here[1]);
  for (const [r, col] of [[width * 3.2, 'rgba(255,122,61,.28)'], [width * 1.9, '#fff'], [width * 1.35, DONE]]) {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fillStyle = col;
    c.fill();
  }
}

export function drawHeights(c, x, y, w, h, V, at) {
  const top = Math.max(...V.alt, 300), px = (i) => x + (w * i) / (V.alt.length - 1), py = (z) => y + h - (Math.max(0, z) / top) * (h - 8), here = at ? x + w * at.share : x;
  const fill = (col) => {
    c.beginPath();
    c.moveTo(x, y + h);
    V.alt.forEach((z, i) => c.lineTo(px(i), py(z)));
    c.lineTo(x + w, y + h);
    c.closePath();
    c.fillStyle = col;
    c.fill();
  };
  fill('#2b3a66');
  if (!at) return;
  c.save();
  c.beginPath();
  c.rect(x, y, here - x, h);
  c.clip();
  fill(DONE);
  c.restore();
  c.fillStyle = '#fff';
  c.fillRect(here - 1, y, 2, h);
}

// a part of the world in a window of a picture
export function pane([x, y, w, h], b, pad = 40) {
  const scale = Math.min((w - 2 * pad) / Math.max(1e-9, b[2] - b[0]), (h - 2 * pad) / Math.max(1e-9, b[3] - b[1])), cu = (b[0] + b[2]) / 2, cv = (b[1] + b[3]) / 2;
  return { scale, x: (u) => x + w / 2 + (u - cu) * scale, y: (v) => y + h / 2 + (v - cv) * scale };
}

/** The picture to share, 1080 × 1350 */
export function voyageCard(c, V, at, { when, name }) {
  const W = 1080, H = 1350, S = 64, FONT = '"Segoe UI", Inter, sans-serif', g = c.createLinearGradient(0, 0, 0, H), dep = (DEPARTMENTS.find((d) => d[0] === at.dep) || [])[1];
  g.addColorStop(0, '#111a33');
  g.addColorStop(1, '#0a0f1f');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const text = (t, x, y, px, w = 800, col = '#fff', wide = W - 2 * S, align = 'left') => {
    Object.assign(c, { textAlign: align, textBaseline: 'alphabetic', fillStyle: col });
    do c.font = `${w} ${px}px ${FONT}`;
    while (c.measureText(t).width > wide && (px -= 2) > 18);
    c.fillText(t, x, y);
  };
  text(V.name, S, 118, 62);
  text(`${name ? `${name} · ` : ''}${when}`, S, 170, 31, 600, '#9fb0d8');
  c.save();
  c.beginPath();
  c.roundRect(S, 205, W - 2 * S, 690, 28);
  c.clip();
  c.fillStyle = '#0d1428';
  c.fillRect(S, 205, W - 2 * S, 690);
  drawVoyage(c, pane([S, 205, W - 2 * S, 690], boxOf(V), 80), V, at, { width: 8, px: 23 });
  c.restore();
  drawHeights(c, S, 915, W - 2 * S, 90, V, at);
  text(at.done ? 'Arrivé au bout !' : at.town, S, 1088, 58, 800, DONE);
  if (!at.done && dep) text(dep, W - S, 1086, 30, 600, '#9fb0d8', 330, 'right');
  [[`${fmtNum(at.km)} km`, `sur ${fmtNum(V.km)}`], [`${fmtNum(at.share * 100)} %`, 'du voyage'], [fmtNum(at.towns), at.towns > 1 ? 'communes passées' : 'commune passée']].forEach(([a, b], i) => {
    const x = S + (i * (W - 2 * S)) / 3;
    text(a, x, 1186, 62, 800, '#fff', 300);
    text(b, x, 1226, 27, 600, '#9fb0d8', 300);
  });
  text('CycloSim 3D', S, 1300, 34, 700, 'rgba(255,255,255,.75)');
  text('Routes et contours : IGN', W - S, 1300, 24, 500, 'rgba(255,255,255,.45)', 400, 'right');
}
