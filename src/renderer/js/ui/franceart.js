// « Ma carte » drawn: the départements and the communes ridden, on the map of the page and
// on the picture to share. A shape keeps its own origin, so that it stays exact when near.
import { world } from '../gpxmap/slippy.js';
import { DEPARTMENTS } from '../route/departments.js';
import { linesOf } from '../stats/trace.js';
import { fmtNum } from './format.js';

const UNIT = 1e7;
// rings: [[lat, lon], …] each -> { path, u, v, box in world units }
export function shapeOf(rings) {
  const path = new Path2D(), box = [Infinity, Infinity, -Infinity, -Infinity];
  let u = 0, v = 0, first = true;
  for (const r of rings) {
    r.forEach(([la, lo], i) => {
      const p = world(la, lo);
      if (first) ([u, v] = p), (first = false);
      box[0] = Math.min(box[0], p[0]);
      box[1] = Math.min(box[1], p[1]);
      box[2] = Math.max(box[2], p[0]);
      box[3] = Math.max(box[3], p[1]);
      path[i ? 'lineTo' : 'moveTo']((p[0] - u) * UNIT, (p[1] - v) * UNIT);
    });
    path.closePath();
  }
  return { path, u, v, box };
}
// (g: see main/townbook.js)
export const townShape = (polys) => shapeOf(polys.flat().map((r) => Array.from({ length: r.length / 2 }, (_, i) => [r[i * 2 + 1] / 1e4, r[i * 2] / 1e4])));
let deps = null;
export const depShapes = () => (deps = deps || DEPARTMENTS.filter((d) => d[3]).map(([code, name, many, text]) => ({ code, name, many, ...shapeOf(linesOf(text, 1e3)) })));

export const inside = (b, w) => b[0] < w[2] && b[2] > w[0] && b[1] < w[3] && b[3] > w[1];
export const joined = (list) => list.reduce((a, { box: b }) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
/** m: { x(u), y(v), scale } ; a line stays `width` pixels wide */
export function paint(c, m, shape, { fill, stroke, width = 1 }) {
  const k = m.scale / UNIT;
  c.save();
  c.translate(m.x(shape.u), m.y(shape.v));
  c.scale(k, k);
  if (fill) (c.fillStyle = fill), c.fill(shape.path, 'evenodd');
  if (stroke) (c.strokeStyle = stroke), (c.lineWidth = width / k), (c.lineJoin = 'round'), c.stroke(shape.path);
  c.restore();
}

// a window [x, y, w, h] of the picture onto a piece of the world
function pane([x, y, w, h], box) {
  const scale = Math.min(w / (box[2] - box[0]), h / (box[3] - box[1])), cu = (box[0] + box[2]) / 2, cv = (box[1] + box[3]) / 2;
  return { scale, x: (u) => x + w / 2 + (u - cu) * scale, y: (v) => y + h / 2 + (v - cv) * scale };
}

/** The picture (1080 × 1350). what: { towns: [{ box, path… }], deps: Map, road (m), when } ; no road is drawn on it: it would show where one lives */
export function drawFrance(c, { towns, deps: got, road, when, name }) {
  const W = 1080, H = 1350, S = 64, FONT = '"Segoe UI", Inter, sans-serif', g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#111a33');
  g.addColorStop(1, '#0a0f1f');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const all = depShapes(), text = (t, x, y, px, w = 800, col = '#fff', align = 'left', wide = W - 2 * S) => {
    c.textAlign = align;
    c.fillStyle = col;
    do c.font = `${w} ${px}px ${FONT}`;
    while (c.measureText(t).width > wide && (px -= 2) > 18);
    c.fillText(t, x, y);
  };
  const map = (rect, box, thin) => {
    const m = pane(rect, box);
    for (const d of all) paint(c, m, d, { fill: got.has(d.code) ? '#26365f' : '#18213c', stroke: '#3a4a75', width: thin ? 1 : 2 });
    for (const t of towns) paint(c, m, t, { fill: '#ff7a3d', stroke: thin ? '#ff7a3d' : '#ffb38f', width: thin ? 1.5 : 1 });
  };
  // the part of the country ridden, never closer than some sixty kilometres
  let near = towns.length ? joined(towns) : joined(all);
  const least = 0.0022, cu = (near[0] + near[2]) / 2, cv = (near[1] + near[3]) / 2, hu = Math.max(least, (near[2] - near[0]) * 1.12) / 2, hv = Math.max(least, (near[3] - near[1]) * 1.12) / 2, whole = joined(all);
  near = hu * 2 > (whole[2] - whole[0]) * 0.6 || hv * 2 > (whole[3] - whole[1]) * 0.6 ? whole : [cu - hu, cv - hv, cu + hu, cv + hv];
  c.save();
  c.beginPath();
  c.roundRect(S, 210, W - 2 * S, 780, 28);
  c.clip();
  c.fillStyle = '#0d1428';
  c.fillRect(S, 210, W - 2 * S, 780);
  map([S, 210, W - 2 * S, 780], near, false);
  c.restore();
  if (near !== whole) {
    c.fillStyle = 'rgba(10,15,31,.86)';
    c.beginPath();
    c.roundRect(W - S - 262, 728, 246, 246, 20);
    c.fill();
    map([W - S - 250, 740, 222, 222], whole, true);
  }
  text(name ? `La carte de ${name}`.replace(/de (?=[aeiouyàâéèêëîïôöùûüh])/i, 'd’') : 'Ma carte à vélo', S, 118, 64);
  text(when, S, 172, 32, 600, '#9fb0d8');
  [[fmtNum(towns.length), towns.length > 1 ? 'communes traversées' : 'commune traversée'], [fmtNum(got.size), got.size > 1 ? 'départements' : 'département'], [fmtNum(road / 1000), 'km de routes différentes']].forEach(([a, b], i) => {
    const x = S + (i * (W - 2 * S)) / 3;
    text(a, x, 1120, 92, 800, i ? '#fff' : '#ff7a3d', 'left', 290);
    text(b, x, 1168, 27, 600, '#9fb0d8', 'left', 290);
  });
  text('CycloSim 3D', S, 1290, 34, 700, 'rgba(255,255,255,.75)');
  text('Contours : IGN', W - S, 1290, 24, 500, 'rgba(255,255,255,.45)', 'right', 400);
}
