// What « Ma carte » lays on the map: départements, communes, roads, names. Hundreds of outlines
// are too much to draw at every move, so they are drawn once, beside the screen and a little
// wider than it, a few milliseconds at a time; a move only shifts that picture.
import { world } from '../gpxmap/slippy.js';
import { depShapes, inside, paint } from './franceart.js';

const WIDER = 0.3, SLICE = 6, UNIT = 1e4; // share of the screen kept around it; ms of work in one image
const now = () => performance.now();

/** polys: see main/townbook.js -> { rings: [Float64Array u, v, u, v…], box } in world units */
export function outline(polys) {
  const box = [Infinity, Infinity, -Infinity, -Infinity], rings = polys.flat().map((r) => {
    const out = new Float64Array(r.length);
    for (let i = 0; i + 1 < r.length; i += 2) {
      const [u, v] = world(r[i + 1] / UNIT, r[i] / UNIT);
      out[i] = u;
      out[i + 1] = v;
      if (u < box[0]) box[0] = u;
      if (v < box[1]) box[1] = v;
      if (u > box[2]) box[2] = u;
      if (v > box[3]) box[3] = v;
    }
    return out;
  });
  return { rings, box };
}
/** A road: Int32Array latitude, longitude… (stats/trace.js) -> { rings: [one line], box } */
function road(line) {
  const p = new Float64Array(line.length), box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    const [u, v] = world(line[i] / UNIT, line[i + 1] / UNIT);
    p[i] = u;
    p[i + 1] = v;
    box[0] = Math.min(box[0], u);
    box[1] = Math.min(box[1], v);
    box[2] = Math.max(box[2], u);
    box[3] = Math.max(box[3], v);
  }
  return { rings: [p], box };
}
/** Is a place of the world inside? (the rings of its holes count as outside) */
export function holds(t, u, v) {
  if (u < t.box[0] || u > t.box[2] || v < t.box[1] || v > t.box[3]) return false;
  let got = false;
  for (const r of t.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (r[i + 1] > v !== r[j + 1] > v && u < ((r[j] - r[i]) * (v - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) got = !got;
    }
  }
  return got;
}
// (points nearer than a pixel to the last one change nothing)
function follow(c, m, rings, close) {
  for (const r of rings) {
    let a = 0, b = 0;
    for (let i = 0; i < r.length; i += 2) {
      const x = m.x(r[i]), y = m.y(r[i + 1]);
      if (!i) c.moveTo(x, y);
      else if (Math.abs(x - a) + Math.abs(y - b) < 0.9 && i < r.length - 2) continue;
      else c.lineTo(x, y);
      a = x;
      b = y;
    }
    if (close) c.closePath();
  }
}
export function drawTown(c, m, t, { fill, stroke, width }) {
  c.beginPath();
  follow(c, m, t.rings, true);
  c.fillStyle = fill;
  c.fill('evenodd');
  if (!stroke) return;
  c.strokeStyle = stroke;
  c.lineWidth = width;
  c.stroke();
}

// The whole layer, in small steps
function* steps(c, m, { towns, lines, deps, drawn }) {
  const { z, view: w } = m, dark = m.base === 'none';
  c.lineJoin = 'round';
  // (their light outline would be wrong beside a real map seen from near)
  if (dark || z < 9) {
    for (const d of depShapes()) {
      if (!inside(d.box, w)) continue;
      paint(c, m, d, { fill: dark ? (deps.has(d.code) ? '#24335a' : '#1c2540') : null, stroke: dark ? '#41527f' : 'rgba(60,70,110,.55)', width: z > 8 ? 1.6 : 1 });
      yield;
    }
  }
  const look = { fill: dark ? 'rgba(255,106,43,.78)' : 'rgba(255,90,25,.42)', stroke: z > 8.5 ? (dark ? '#1c2540' : '#d9480f') : 'rgba(255,106,43,.8)', width: z > 8.5 ? 1.2 : 0.6 };
  let n = 0;
  for (const t of towns) {
    if (!inside(t.box, w)) continue;
    drawTown(c, m, t, look);
    if (++n % 8 === 0) yield;
  }
  if (z > 8.5) {
    c.strokeStyle = dark ? '#fff' : '#1d3fbf';
    c.lineWidth = z > 11 ? 2.4 : 1.4;
    n = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = (drawn[i] = drawn[i] || road(lines[i])); // (only once one comes this near)
      if (i % 400 === 399) yield;
      if (!inside(l.box, w)) continue;
      c.beginPath();
      follow(c, m, l.rings, false);
      c.stroke();
      if (++n % 12 === 0) yield;
    }
  }
  if (!dark) return;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 3;
  c.strokeStyle = 'rgba(14,20,40,.9)';
  c.font = '600 12px "Segoe UI", Inter, sans-serif';
  const say = (t, b, col) => {
    if ((b[2] - b[0]) * m.scale < c.measureText(t).width + 8) return;
    const px = m.x((b[0] + b[2]) / 2), py = m.y((b[1] + b[3]) / 2);
    c.strokeText(t, px, py);
    c.fillStyle = col;
    c.fillText(t, px, py);
  };
  n = 0;
  for (const t of z > 9.5 ? towns : z > 6.4 ? depShapes() : []) {
    if (!inside(t.box, w)) continue;
    if (z > 9.5) say(t.name, t.box, '#fff');
    else say(z > 7.6 ? t.name : t.code, t.box, '#b9c6ea');
    if (++n % 12 === 0) yield;
  }
}

export class TownLayer {
  /** ready(): a new picture can be shown */
  constructor(ready) {
    Object.assign(this, { ready, what: { towns: [], lines: [], deps: new Map(), drawn: [] }, turn: 0, front: null, spare: null, job: null, frame: 0 });
  }

  /** what: { towns, lines, deps }; lines: as stats/trace.js gives them */
  set(what) {
    this.what = { ...what, drawn: [] };
    this.turn++;
  }

  // on the canvas of the map; asks for a new picture when this one no longer fits
  show(c, map) {
    const f = this.front;
    if (f) {
      const k = map.scale / f.m.scale, same = Math.abs(k - 1) < 1e-6, dpr = window.devicePixelRatio || 1, at = (v) => (same ? Math.round(v * dpr) / dpr : v);
      c.drawImage(f.canvas, at(map.x(f.m.view[0])), at(map.y(f.m.view[1])), f.m.w * k, f.m.h * k);
    }
    if (!this._fits(f, map) && !(this.job && this.job.turn === this.turn && this.job.m.base === map.base)) this._start(map);
  }

  _fits(f, map) {
    if (!f || f.turn !== this.turn || f.m.base !== map.base || Math.abs(map.scale / f.m.scale - 1) > 1e-6) return false;
    const [a, b, p, q] = map.view(), w = f.m.view;
    return a >= w[0] && b >= w[1] && p <= w[2] && q <= w[3];
  }

  _start(map) {
    const dpr = window.devicePixelRatio || 1, w = Math.round(map.w * (1 + 2 * WIDER)), h = Math.round(map.h * (1 + 2 * WIDER)), scale = map.scale, u0 = map.u - w / 2 / scale, v0 = map.v - h / 2 / scale;
    const m = { scale, z: map.z, base: map.base, w, h, view: [u0, v0, u0 + w / scale, v0 + h / scale], x: (u) => (u - u0) * scale, y: (v) => (v - v0) * scale };
    // (drawn by the processor: hundreds of outlines hold up a small graphics card for half a second)
    const canvas = (this.job && this.job.canvas) || this.spare || document.createElement('canvas'), c = canvas.getContext('2d', { willReadFrequently: true });
    this.spare = null;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.job = { canvas, c, m, turn: this.turn, steps: steps(c, m, this.what) };
    if (!this.frame) this.frame = requestAnimationFrame(() => this._work());
  }

  _work() {
    this.frame = 0;
    const j = this.job;
    if (!j) return;
    const end = now() + SLICE;
    let done = false;
    while (!done && now() < end) {
      done = !!j.steps.next().done;
      j.c.getImageData(0, 0, 1, 1); // (drawn now, not all at once when it is shown)
    }
    if (!done) return void (this.frame = requestAnimationFrame(() => this._work()));
    this.job = null;
    if (this.front) this.spare = this.front.canvas;
    this.front = j;
    this.ready();
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.job = this.front = this.spare = null;
  }
}
