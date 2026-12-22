// Facades of the 3D buildings: a few layouts per style (where the windows
// are, how big, with or without shutters, stone surrounds or a roller
// shutter box), painted once in a texture array, and a shader that makes
// every building different and lived-in:
// - its own render tint (vertex colour) and shutter colour,
// - windows: depth (shadow of the lintel, the sill), panes, the sky and
//   the street reflected (view dependent, stronger at grazing angles),
//   curtains, a roller blind half down, shutters closed here and there,
//   windows the eaves would cut left out, fewer windows on the gable ends,
// - the wear of real walls: mottled render, rising damp at the foot with
//   its tide mark, a plinth, dark streaks under the eaves and the sills,
//   render flaked off with the rubble stone showing through.
// Every texture repeats without a seam (u around the walls, v up the floors).
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { HORIZON } from './sky.js';
import { photoTex, meanColor, photoLevel } from './photomats.js';

export const STYLES = ['house', 'chalet', 'block', 'shed', 'church', 'shop', 'ablock'];
// u: metres / U_M, v: metres / V_M; BAY: the width of one window bay (the
// windows are in the middle of their bay); FLOOR: storey height
export const U_M = [6.4, 6.4, 6.4, 8, 6, 9.6, 6.4];
export const V_M = [6, 9, 12, 6, 12, 3.6, 12];
export const BAY = [3.2, 3.2, 3.2, 8 / 3, 6, 3.2, 3.2];
const FLOOR = [3, 3, 3, 6, 12, 3.6, 3];
export const VARIANTS = [4, 2, 3, 1, 1, 3, 2];
// per style: [flaking render, plinth, render up to (m), wear]
const OPTS = [
  [1, 1, 99, 1],
  [1, 1, 3.0, 0.7],
  [1, 1, 99, 0.8],
  [0, 0, 0, 0.45],
  [0, 0, 0, 0.5],
  [0, 0, 0, 0.35],
  [0.6, 1, 99, 0.7],
];

// the render of each layout (where a window is left out)
const BASES = [['#ece6da', '#efe7d6', '#e8e2d6', '#ebe3d3'], ['#ddd6c8'], ['#e2ddd2', '#e6dfd0', '#dcd8cf'], ['#b9bcbc'], ['#cfc6b4'], ['#d9d3c6'], ['#e9e3d7']];

// 1024 x 1024 colour (6 mm a texel on a house), the data at 512
const W = 1024, H = 1024, WI = 512;
const SHUTTER_GREY = '#8c8c8c'; // shutters are painted grey, tinted per building

function ctx2d() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  return g;
}

// One layout being painted: the colour, and the data the shader reads
// (painted as grey levels, packed later):
//   asm: the window assembly (0: wall; 64/192: around the opening, without /
//        with shutters; 128/255: inside the opening)
//   glass: 255 on the glass
//   top: metres from here up to the top of the assembly (x 50)
//   gv: on the glass, 0 at its bottom .. 255 at its top
//   mask: the shutters (in the assembly) / streaks of dirt (on the wall)
class Sheet {
  constructor(si, seed) {
    this.si = si;
    this.pxU = W / U_M[si];
    this.pxV = H / V_M[si];
    this.rnd = mulberry32(seed);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.c = c;
    this.g = c.getContext('2d');
    this.asm = ctx2d();
    this.glass = ctx2d();
    this.top = ctx2d();
    this.gv = ctx2d();
    this.mask = ctx2d();
    this.parts = []; // what goes with the windows
    this.shut = []; // the shutters
  }
  X(m) {
    return m * this.pxU;
  }
  Y(m) {
    return H - m * this.pxV;
  }
  // canvas rect [x, y, w, h] from metres (x0..x1 along, y0..y1 up)
  R(x0, y0, x1, y1) {
    return [this.X(x0), this.Y(y1), this.X(x1) - this.X(x0), this.Y(y0) - this.Y(y1)];
  }
  rect(g, style, x0, y0, x1, y1) {
    g.fillStyle = style;
    g.fillRect(...this.R(x0, y0, x1, y1));
  }
  // a vertical gradient over a rect, from `a` at its top to `b` at its bottom
  vgrad(g, x0, y0, x1, y1, a, b) {
    const gr = g.createLinearGradient(0, this.Y(y1), 0, this.Y(y0));
    gr.addColorStop(0, a);
    gr.addColorStop(1, b);
    g.fillStyle = gr;
    g.fillRect(...this.R(x0, y0, x1, y1));
  }
  // In a window's assembly the mask means 'shutter', on the wall 'dirt':
  // no streak from a window above may cross the assembly below it.
  finish() {
    for (const [x0, y0, x1, y1] of this.parts) this.rect(this.mask, '#000', x0 - 0.03, y0 - 0.03, x1 + 0.03, y1 + 0.03);
    for (const q of this.shut) this.rect(this.mask, '#fff', ...q);
    return this;
  }
  // render: base colour and a fine grain (wraps around)
  render(base, amp, count = 6000) {
    const g = this.g, rnd = this.rnd;
    // (a light grain: the photographed plaster gives the texture)
    count = Math.round(count * 0.6);
    amp *= 0.5;
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < count; i++) {
      const v = Math.round((rnd() - 0.5) * amp);
      g.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
      const x = rnd() * W, y = rnd() * H, dw = 1 + rnd() * 3, dh = 1 + rnd() * 3;
      for (const ox of [0, -W, W]) for (const oy of [0, -H, H]) if (x + ox + dw >= 0 && x + ox <= W && y + oy + dh >= 0 && y + oy <= H) g.fillRect(x + ox, y + oy, dw, dh);
    }
  }
  grey(v) {
    return `rgb(${v},${v},${v})`;
  }
}

// A window: glass w x h metres, its bottom at y0, centred at cx.
//   frame: colour; fw: frame width; mull: 'fr' (two casements, three panes
//   each), 'two', 'one', 'alu'; shutters: null, 'louvre', 'planks';
//   surround: null, 'stone', 'band'; sill; box: a roller shutter box;
//   rail: a wrought-iron guard rail in front (french windows upstairs);
//   with: rectangles drawn around it that go with it (a balcony)
function windowAt(s, cx, y0, w, h, o = {}) {
  const { frame = '#efece4', fw = 0.07, mull = 'fr', shutters = null, surround = null, sill = true, box = false, rail = false, with: more = [] } = o;
  const g = s.g, rnd = s.rnd;
  const ox0 = cx - w / 2 - fw, ox1 = cx + w / 2 + fw, oy0 = y0 - fw;
  const oy1 = y0 + h + fw + (box ? 0.22 : 0);
  let top = oy1, bot = oy0, left = ox0, right = ox1;
  const parts = [[ox0, oy0, ox1, oy1]]; // what is drawn on the wall, for the mask
  // ---- surround
  if (surround === 'stone') {
    const sw = 0.18, lh = 0.24;
    const stone = () => {
      const t = Math.round(212 + (rnd() - 0.5) * 22);
      return `rgb(${t},${t - 7},${t - 20})`;
    };
    // jambs: blocks of alternating width, a lintel with its joints
    for (const side of [-1, 1]) {
      let y = oy0;
      let k = 0;
      while (y < oy1 - 0.01) {
        const bh = Math.min(0.3, oy1 - y);
        const bw = k % 2 ? sw * 0.7 : sw;
        const x0 = side < 0 ? ox0 - bw : ox1, x1 = side < 0 ? ox0 : ox1 + bw;
        s.rect(g, stone(), x0, y, x1, y + bh);
        s.rect(g, 'rgba(90,80,66,0.55)', x0, y + bh - 0.012, x1, y + bh);
        y += bh;
        k++;
      }
    }
    s.rect(g, stone(), ox0 - sw, oy1, ox1 + sw, oy1 + lh);
    const jx = [ox0 - sw + (ox1 - ox0 + 2 * sw) * 0.33, ox0 - sw + (ox1 - ox0 + 2 * sw) * 0.67];
    for (const x of jx) s.rect(g, 'rgba(90,80,66,0.55)', x - 0.008, oy1, x + 0.008, oy1 + lh);
    s.rect(g, 'rgba(255,255,255,0.25)', ox0 - sw, oy1 + lh - 0.02, ox1 + sw, oy1 + lh);
    top = oy1 + lh;
    left = ox0 - sw;
    right = ox1 + sw;
    parts.push([left, oy0, right, top]);
  } else if (surround === 'band') {
    const sw = 0.13;
    s.rect(g, 'rgba(255,255,255,0.22)', ox0 - sw, oy0, ox1 + sw, oy1 + sw);
    s.rect(g, 'rgba(0,0,0,0.08)', ox0 - sw, oy0, ox0 - sw + 0.015, oy1 + sw);
    top = oy1 + sw;
    left = ox0 - sw;
    right = ox1 + sw;
    parts.push([left, oy0, right, top]);
  }
  // ---- the opening: frame, glass (mid grey: the shader puts the
  // reflections and the room behind it), bars
  s.rect(g, frame, ox0, oy0, ox1, oy1);
  if (box) {
    s.rect(g, frame, ox0, y0 + h + fw, ox1, oy1);
    s.rect(g, 'rgba(0,0,0,0.12)', ox0, y0 + h + fw, ox1, y0 + h + fw + 0.02);
  }
  s.rect(g, '#808080', cx - w / 2, y0, cx + w / 2, y0 + h);
  s.rect(s.glass, '#fff', cx - w / 2, y0, cx + w / 2, y0 + h);
  s.vgrad(s.gv, cx - w / 2, y0, cx + w / 2, y0 + h, '#fff', '#000');
  const bars = [];
  const bar = 0.035;
  if (mull === 'fr' || mull === 'two' || mull === 'alu') bars.push([cx - (mull === 'alu' ? 0.025 : 0.05), y0, cx + (mull === 'alu' ? 0.025 : 0.05), y0 + h]);
  if (mull === 'fr') {
    const n = h > 1.8 ? 4 : 3;
    for (let k = 1; k < n; k++) bars.push([cx - w / 2, y0 + (h * k) / n - bar / 2, cx + w / 2, y0 + (h * k) / n + bar / 2]);
  }
  if (mull === 'two' && h > 1.3) bars.push([cx - w / 2, y0 + h * 0.72 - bar / 2, cx + w / 2, y0 + h * 0.72 + bar / 2]);
  for (const b of bars) {
    s.rect(g, frame, ...b);
    s.rect(s.glass, '#000', ...b);
  }
  // depth: the lintel's shadow across the top of the opening, the reveal
  // on one side
  s.vgrad(g, ox0, oy1 - 0.16 - (box ? 0.22 : 0), ox1, oy1 - (box ? 0.22 : 0), 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0)');
  const rv = g.createLinearGradient(s.X(ox0), 0, s.X(ox0 + 0.1), 0);
  rv.addColorStop(0, 'rgba(0,0,0,0.3)');
  rv.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rv;
  g.fillRect(...s.R(ox0, oy0, ox0 + 0.1, oy1));
  // inner edge of the frame against the glass
  s.rect(g, 'rgba(0,0,0,0.25)', cx - w / 2, y0 + h - 0.015, cx + w / 2, y0 + h);
  // ---- guard rail
  if (rail) {
    const ry = y0 + 0.95;
    s.rect(g, '#2a2b2c', ox0, ry - 0.04, ox1, ry);
    s.rect(g, '#2a2b2c', ox0, y0 + 0.08, ox1, y0 + 0.12);
    for (let x = ox0 + 0.06; x < ox1 - 0.03; x += 0.11) s.rect(g, '#2a2b2c', x, y0 + 0.08, x + 0.018, ry);
    s.rect(s.glass, '#000', ox0, y0 + 0.08, ox1, ry);
  }
  // ---- sill, its shadow, and the dirt it lets run down the wall
  if (sill) {
    const sy = oy0 - 0.07;
    s.vgrad(g, ox0 - 0.07, sy - 0.1, ox1 + 0.07, sy, 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0)');
    s.rect(g, '#e4dfd4', ox0 - 0.07, sy, ox1 + 0.07, oy0);
    s.rect(g, 'rgba(255,255,255,0.45)', ox0 - 0.07, oy0 - 0.015, ox1 + 0.07, oy0);
    // (its shadow is part of the window: it goes with it where the window
    // is left out)
    bot = sy - 0.1;
    parts.push([ox0 - 0.07, bot, ox1 + 0.07, oy0]);
    left = Math.min(left, ox0 - 0.07);
    right = Math.max(right, ox1 + 0.07);
    const n = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const x = ox0 + (k === 0 ? 0.02 : k === 1 ? ox1 - ox0 - 0.06 : rnd() * (ox1 - ox0));
      const len = 0.35 + rnd() * 1.1, wd = 0.03 + rnd() * 0.06, a = 0.35 + rnd() * 0.5;
      s.vgrad(s.mask, x, bot - len, x + wd, bot, `rgba(255,255,255,${a})`, 'rgba(255,255,255,0)');
    }
    s.vgrad(s.mask, ox0 - 0.05, bot - 0.35, ox1 + 0.05, bot, 'rgba(255,255,255,0.22)', 'rgba(255,255,255,0)');
  }
  // ---- shutters, folded back against the wall
  if (shutters) {
    const pw = w / 2 + fw, py0 = oy0 - 0.02, py1 = y0 + h + fw + 0.02;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? left - pw - 0.02 : right + 0.02, x1 = x0 + pw;
      s.rect(g, 'rgba(0,0,0,0.25)', x0 + (side < 0 ? -0.03 : 0.03), py0 - 0.03, x1 + (side < 0 ? -0.03 : 0.03), py1 - 0.03);
      s.rect(g, SHUTTER_GREY, x0, py0, x1, py1);
      if (shutters === 'louvre') {
        s.rect(g, 'rgba(255,255,255,0.12)', x0, py0, x0 + 0.06, py1);
        s.rect(g, 'rgba(255,255,255,0.12)', x1 - 0.06, py0, x1, py1);
        for (let y = py0 + 0.08; y < py1 - 0.06; y += 0.055) {
          s.rect(g, 'rgba(0,0,0,0.38)', x0 + 0.06, y, x1 - 0.06, y + 0.012);
          s.rect(g, 'rgba(255,255,255,0.18)', x0 + 0.06, y - 0.008, x1 - 0.06, y);
        }
      } else {
        for (let k = 1; k < 3; k++) s.rect(g, 'rgba(0,0,0,0.35)', x0 + (pw * k) / 3 - 0.006, py0, x0 + (pw * k) / 3 + 0.006, py1);
        for (const f of [0.15, 0.82]) {
          const y = py0 + (py1 - py0) * f;
          s.rect(g, 'rgba(0,0,0,0.3)', x0, y - 0.11, x1, y - 0.08);
          s.rect(g, 'rgba(255,255,255,0.14)', x0, y - 0.08, x1, y);
        }
        // the diagonal brace
        g.strokeStyle = 'rgba(255,255,255,0.12)';
        g.lineWidth = 0.07 * s.pxU;
        g.beginPath();
        g.moveTo(s.X(x0 + 0.04), s.Y(py0 + (py1 - py0) * 0.15));
        g.lineTo(s.X(x1 - 0.04), s.Y(py0 + (py1 - py0) * 0.75));
        g.stroke();
      }
      s.shut.push([x0, py0, x1, py1]);
      parts.push([x0 - (side < 0 ? 0.03 : 0), py0 - 0.03, x1 + (side < 0 ? 0 : 0.03), py1]);
    }
    left = Math.min(left, left - pw - 0.05);
    right = Math.max(right, right + pw + 0.05);
    bot = Math.min(bot, py0 - 0.03);
    top = Math.max(top, py1);
  }
  for (const q of more) {
    parts.push(q);
    left = Math.min(left, q[0]);
    right = Math.max(right, q[2]);
    bot = Math.min(bot, q[1]);
  }
  // ---- the data for the shader
  const hs = !!shutters;
  // (2 cm wider: nothing of a window left out shows around its edges)
  for (const [x0, y0, x1, y1] of parts) s.rect(s.asm, s.grey(hs ? 192 : 64), x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02);
  s.rect(s.asm, s.grey(hs ? 255 : 128), ox0, oy0, ox1, oy1);
  s.vgrad(s.top, left, bot, right, top, s.grey(0), s.grey(Math.min(255, Math.round((top - bot) * 50))));
  s.parts.push(...parts);
}

// ------------------------------------------------------------- layouts ---
function paint(si, v) {
  const s = new Sheet(si, 101 + si * 31 + v * 7);
  const g = s.g, rnd = s.rnd;
  const style = STYLES[si];
  if (style === 'house') {
    s.render(BASES[0][v], 24);
    // traditional: render, louvred shutters, french panes
    // stone: dressed stone surrounds, plank shutters
    // modern: wide alu windows, roller shutter boxes
    // rural: small windows, a french window on the ground floor
    const L = [
      { g: [1.0, 1.3, 0.95], u: [1.0, 1.25, 3.95], o: { shutters: 'louvre', surround: 'band', mull: 'fr' } },
      { g: [0.9, 1.4, 1.0], u: [0.9, 1.3, 4.0], o: { shutters: 'planks', surround: 'stone', mull: 'fr', frame: '#f3f1ec' } },
      { g: [1.25, 1.2, 1.0], u: [1.2, 1.1, 4.0], o: { mull: 'alu', box: true, frame: '#d8d8d6', fw: 0.05 } },
      { g: [0.8, 1.0, 1.15], u: [0.8, 0.95, 4.15], o: { shutters: 'planks', mull: 'two', frame: '#e9e2d2' } },
    ][v];
    for (let b = 0; b < 2; b++) {
      const cx = (b + 0.5) * 3.2;
      if (v === 3 && b === 1) windowAt(s, cx, 0.12, 0.95, 2.05, { ...L.o, sill: false, mull: 'fr' });
      else windowAt(s, cx, L.g[2], L.g[0], L.g[1], L.o);
      windowAt(s, cx, L.u[2], L.u[0], L.u[1], L.o);
    }
    if (v === 1) {
      // a band of stone between the floors
      s.rect(g, '#d6ccb9', 0, 2.95, 6.4, 3.1);
    }
  } else if (style === 'chalet') {
    s.render('#ddd6c8', 30, 4000);
    const plank = v === 0 ? 3 : 2.7;
    s.rect(g, '#6b4a2e', 0, plank, 6.4, 9);
    for (let y = plank; y < 9; y += 0.2) {
      s.rect(g, `rgba(${rnd() < 0.5 ? '30,18,8' : '120,86,52'},${0.25 + rnd() * 0.3})`, 0, y, 6.4, y + 0.012);
      for (let k = 0; k < 6; k++) {
        const x = rnd() * 6.4, len = 0.4 + rnd() * 1.0;
        s.rect(g, 'rgba(40,24,10,0.25)', x, y + 0.05, x + len, y + 0.057);
        if (x + len > 6.4) s.rect(g, 'rgba(40,24,10,0.25)', x - 6.4, y + 0.05, x + len - 6.4, y + 0.057);
      }
    }
    // balcony with balusters on the first floor
    const by = 3.9;
    s.rect(g, '#4a321e', 0, by - 0.08, 6.4, by);
    s.rect(g, '#4a321e', 0, 3.0, 6.4, 3.12);
    const st = 6.4 / Math.round(6.4 / 0.16);
    for (let x = 0.02; x < 6.4; x += st) s.rect(g, '#5a3c22', x, 3.12, x + 0.08, by - 0.08);
    for (let fl = 0; fl < 3; fl++) {
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2;
        if (fl === 1 && b === 0) {
          windowAt(s, cx, 3.15, 0.95, 2.05, { frame: '#3f2a18', mull: 'two', sill: false });
          continue;
        }
        const wood = fl > 0;
        windowAt(s, cx, fl * 3 + 1.0, fl === 0 ? 1.0 : 0.95, 1.2, { frame: wood ? '#3f2a18' : '#efece4', mull: 'two', shutters: v === 1 && wood ? null : 'planks', sill: !wood });
      }
    }
  } else if (style === 'block') {
    s.render(BASES[2][v], 22, 5000);
    for (let fl = 0; fl < 4; fl++) {
      const f0 = fl * 3;
      // the floors' slabs / string courses
      s.rect(g, v === 1 ? '#d9d0bf' : 'rgba(0,0,0,0.1)', 0, f0 - (v === 1 ? 0.08 : 0.03), 6.4, f0 + (v === 1 ? 0.12 : 0.03));
      if (v === 1) s.rect(g, 'rgba(0,0,0,0.2)', 0, f0 - 0.1, 6.4, f0 - 0.08);
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2;
        if (v === 0) {
          const balcony = fl > 0 && b === 0;
          windowAt(s, cx, f0 + 0.9, 1.5, 1.4, { mull: 'alu', box: true, frame: '#d9d7d0', fw: 0.05, with: balcony ? [[cx - 1.0, f0 - 0.15, cx + 1.0, f0 + 1.1]] : [] });
          if (balcony) {
            // a small balcony: slab and railing
            s.rect(g, '#cfcac0', cx - 1.0, f0 + 0.05, cx + 1.0, f0 + 0.2);
            s.rect(g, 'rgba(0,0,0,0.3)', cx - 1.0, f0 - 0.15, cx + 1.0, f0 + 0.05);
            s.rect(g, '#3c4046', cx - 1.0, f0 + 1.05, cx + 1.0, f0 + 1.1);
            for (let x = cx - 0.98; x < cx + 1.0; x += 0.12) s.rect(g, '#3c4046', x, f0 + 0.2, x + 0.02, f0 + 1.05);
          }
        } else if (v === 1) {
          windowAt(s, cx, f0 + (fl === 0 ? 0.9 : 0.2), 1.0, fl === 0 ? 1.5 : 2.2, { mull: 'fr', shutters: 'louvre', surround: 'stone', rail: fl > 0, sill: fl === 0, frame: '#f2efe8' });
        } else {
          windowAt(s, cx, f0 + 0.95, 1.3, 1.4, { mull: 'two', shutters: 'louvre', surround: 'band', frame: '#efece4' });
        }
      }
    }
  } else if (style === 'ablock') {
    s.render('#e9e3d7', 20, 5000);
    for (let fl = 0; fl < 4; fl++) {
      const f0 = fl * 3;
      const fwx = v === 0 ? 1.6 : 4.8, wx = v === 0 ? 4.8 : 1.6;
      windowAt(s, fwx, f0 + 0.15, 1.1, 2.1, { frame: '#e4e1da', mull: 'fr', shutters: 'louvre', sill: false });
      windowAt(s, wx, f0 + 0.95, 1.3, 1.35, { frame: '#e4e1da', mull: 'two', shutters: 'louvre', sill: false });
      // the balcony slab casts a shadow on the wall below
      const sl = f0 + 0.15;
      s.vgrad(g, 0, sl - 0.5, 6.4, sl, 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0)');
      if (sl - 0.5 < 0) s.vgrad(g, 0, sl - 0.5 + 12, 6.4, sl + 12, 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0)');
      // wooden railing: top rail and boards, the full width
      const top = sl + 1.0;
      const st = 6.4 / Math.round(6.4 / 0.15);
      for (let x = (st - 0.11) / 2; x < 6.4 - 0.01; x += st) {
        const l = 70 + rnd() * 26;
        s.rect(g, `rgb(${l},${Math.round(l * 0.68)},${Math.round(l * 0.4)})`, x, sl, x + 0.11, top);
        s.rect(g, 'rgba(20,10,4,0.35)', x + 0.1, sl, x + 0.11, top);
      }
      s.rect(g, '#4c321c', 0, top, 6.4, top + 0.09);
      s.rect(g, '#d8d2c6', 0, sl - 0.16, 6.4, sl);
      s.rect(g, 'rgba(0,0,0,0.25)', 0, sl - 0.18, 6.4, sl - 0.16);
      // the railing is in front of the windows: not glass
      s.rect(s.glass, '#000', 0, sl, 6.4, top + 0.09);
      s.rect(s.asm, '#000', 0, sl - 0.18, 6.4, sl);
    }
  } else if (style === 'shed') {
    s.render('#b9bcbc', 14, 2000);
    const st = 8 / Math.round(8 / 0.25);
    for (let x = 0; x < 8 - 0.01; x += st) {
      s.rect(g, 'rgba(0,0,0,0.16)', x, 0, x + 0.04, 6);
      s.rect(g, 'rgba(255,255,255,0.18)', x + 0.05, 0, x + 0.075, 6);
    }
    for (let b = 0; b < 3; b++) windowAt(s, (b + 0.5) * (8 / 3), 4.1, 1.6, 0.5, { mull: 'one', frame: '#5b6166', fw: 0.04, sill: false });
  } else if (style === 'shop') {
    // painted wooden shop fronts: a panelled base, a large pane or a door
    // and two panes, the shop's trade on the fascia above
    s.render('#d9d3c6', 20, 2000);
    const paintC = ['#5a1a22', '#1d3f5e', '#24452f', '#2b2d30', '#6b4a1e', '#3d3a52', '#7c2f1f', '#30545a', '#4a4f45'];
    const names = ['BOULANGERIE', 'CAFÉ', 'PHARMACIE', 'FLEURISTE', 'COIFFEUR', 'ÉPICERIE', 'LIBRAIRIE', 'BOUCHERIE', 'RESTAURANT', 'FROMAGERIE', 'OPTIQUE', 'CYCLES'];
    const fonts = ['600 {}px Georgia, "Times New Roman", serif', '700 {}px "Trebuchet MS", Arial, sans-serif', '700 {}px Arial, sans-serif'];
    for (let k = 0; k < 3; k++) {
      const x0 = k * 3.2 + 0.12, x1 = x0 + 3.2 - 0.24, id = v * 3 + k;
      const wood = paintC[(id * 4 + 1) % paintC.length];
      const door = (k + v) % 3 === 1;
      s.rect(g, wood, x0 - 0.04, 0.02, x1 + 0.04, 3.32);
      s.rect(s.asm, s.grey(64), x0 - 0.06, 0, x1 + 0.06, 3.34);
      // the cornice, its shadow; the panels of the base
      s.rect(g, 'rgba(255,255,255,0.16)', x0 - 0.04, 3.26, x1 + 0.04, 3.32);
      s.rect(g, 'rgba(0,0,0,0.3)', x0 - 0.04, 3.22, x1 + 0.04, 3.26);
      s.rect(g, 'rgba(255,255,255,0.12)', x0 - 0.04, 2.74, x1 + 0.04, 2.77);
      s.rect(g, 'rgba(0,0,0,0.35)', x0 - 0.04, 2.69, x1 + 0.04, 2.74);
      const panel = (a, b, c, d) => {
        s.rect(g, 'rgba(0,0,0,0.3)', a, b, c, d);
        s.rect(g, 'rgba(255,255,255,0.13)', a + 0.02, b, c, d - 0.02);
        s.rect(g, wood, a + 0.02, b + 0.02, c - 0.02, d - 0.02);
      };
      // the trade, painted in pale letters
      g.fillStyle = ['#efe6cf', '#f4f2ec', '#e3c67a'][id % 3];
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let px = Math.round(0.27 * s.pxV);
      const font = fonts[id % fonts.length];
      const name = [...names[id % names.length]].join('\u200a');
      g.font = font.replace('{}', px);
      const w = g.measureText(name).width, max = 2.5 * s.pxU;
      // (seen from the street the walls run from right to left: written
      // backwards; and the picture has fewer pixels per metre along than up)
      g.save();
      g.translate(s.X((x0 + x1) / 2), s.Y(2.99));
      const kx = s.pxU / s.pxV;
      g.scale(-Math.min(kx, max / Math.max(1, w)), 1);
      g.fillText(name, 0, 0);
      g.restore();
      // the panes: the shader shows the room behind them and the street in them
      const pane = (a, b, c, d) => {
        s.rect(g, 'rgba(0,0,0,0.45)', a - 0.02, b - 0.02, c + 0.02, d + 0.02);
        s.rect(g, '#808080', a, b, c, d);
        s.rect(s.glass, '#fff', a, b, c, d);
      };
      s.vgrad(s.gv, x0, 0.2, x1, 2.65, '#fff', '#000');
      s.rect(s.asm, s.grey(128), x0 - 0.04, 0.02, x1 + 0.04, 2.69);
      s.vgrad(s.top, x0 - 0.04, 0.02, x1 + 0.04, 2.69, s.grey(0), s.grey(134));
      if (door) {
        const d0 = x0 + 1.02, d1 = x0 + 1.94;
        for (const [a, b] of [[x0 + 0.08, d0 - 0.08], [d1 + 0.08, x1 - 0.08]]) {
          panel(a, 0.1, b, 0.5);
          pane(a, 0.58, b, 2.6);
        }
        s.rect(g, 'rgba(0,0,0,0.4)', d0 - 0.03, 0.02, d0, 2.66);
        s.rect(g, 'rgba(0,0,0,0.4)', d1, 0.02, d1 + 0.03, 2.66);
        panel(d0 + 0.1, 0.12, d1 - 0.1, 0.5);
        pane(d0 + 0.1, 0.58, d1 - 0.1, 2.1);
        pane(d0 + 0.04, 2.24, d1 - 0.04, 2.6);
        s.rect(g, '#c9c4b6', d1 - 0.08, 1.0, d1 - 0.05, 1.35);
      } else {
        const mid = (x0 + x1) / 2;
        panel(x0 + 0.08, 0.1, mid - 0.04, 0.5);
        panel(mid + 0.04, 0.1, x1 - 0.08, 0.5);
        if (v % 2) {
          pane(x0 + 0.08, 0.58, mid - 0.03, 2.6);
          pane(mid + 0.03, 0.58, x1 - 0.08, 2.6);
        } else pane(x0 + 0.08, 0.58, x1 - 0.08, 2.6);
      }
    }
  } else {
    // church: stone courses, a tall arched window
    g.fillStyle = '#cfc6b4';
    g.fillRect(0, 0, W, H);
    const rh = H / Math.round(H / (0.42 * s.pxV));
    for (let y = 0; y < H - 1; y += rh) {
      let x = (Math.round(y / rh) % 2) * 0.45 * s.pxU;
      let t = 0;
      const ws = [];
      while (t < W) {
        const w = (0.6 + rnd() * 0.6) * s.pxU;
        ws.push(w);
        t += w;
      }
      for (const w0 of ws) {
        const w = (w0 * W) / t;
        const c = Math.round(185 + (rnd() - 0.5) * 40);
        g.fillStyle = `rgb(${c},${c - 8},${c - 22})`;
        g.fillRect(x + 1, y + 1, w - 2, rh - 2);
        if (x + w > W) g.fillRect(x - W + 1, y + 1, w - 2, rh - 2);
        x += w;
      }
    }
    const cx = s.X(3), ww = 1.1 * s.pxU, top = s.Y(8.5), bot = s.Y(3.5);
    g.fillStyle = '#e9e2d2';
    g.beginPath();
    g.moveTo(cx - ww / 2 - 6, bot + 6);
    g.lineTo(cx - ww / 2 - 6, top);
    g.arc(cx, top, ww / 2 + 6, Math.PI, 0);
    g.lineTo(cx + ww / 2 + 6, bot + 6);
    g.fill();
    // stained glass: coloured, lit by the light behind it, not a mirror
    const gr = g.createLinearGradient(0, top, 0, bot);
    gr.addColorStop(0, '#3c5a7a');
    gr.addColorStop(1, '#5e3a52');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(cx - ww / 2, bot);
    g.lineTo(cx - ww / 2, top);
    g.arc(cx, top, ww / 2, Math.PI, 0);
    g.lineTo(cx + ww / 2, bot);
    g.fill();
  }
  return s.finish();
}

// --------------------------------------------------------------- arrays ---
function arrays() {
  const out = [];
  for (let si = 0; si < STYLES.length; si++) {
    const n = VARIANTS[si];
    const col = new Uint8Array(W * H * 4 * n), inf = new Uint8Array(WI * WI * 4 * n);
    for (let v = 0; v < n; v++) {
      const s = paint(si, v);
      const get = (g) => g.getImageData(0, 0, W, H).data;
      // the data at half the size
      const half = (g) => {
        const d = document.createElement('canvas');
        d.width = d.height = WI;
        const h = d.getContext('2d');
        h.imageSmoothingQuality = 'high';
        h.drawImage(g.canvas, 0, 0, WI, WI);
        return h.getImageData(0, 0, WI, WI).data;
      };
      const c = get(s.g), m = get(s.mask);
      const a = half(s.asm), gl = half(s.glass), t = half(s.top), gv = half(s.gv);
      // canvas row 0 is the top of the patch: v = 1 (rows flipped)
      for (let y = 0; y < H; y++) {
        const src = y * W * 4, dst = W * H * 4 * v + (H - 1 - y) * W * 4;
        for (let x = 0; x < W * 4; x += 4) {
          const i = src + x, o = dst + x;
          col[o] = c[i];
          col[o + 1] = c[i + 1];
          col[o + 2] = c[i + 2];
          col[o + 3] = 255 - m[i];
        }
      }
      for (let y = 0; y < WI; y++) {
        const src = y * WI * 4, dst = WI * WI * 4 * v + (WI - 1 - y) * WI * 4;
        for (let x = 0; x < WI * 4; x += 4) {
          const i = src + x, o = dst + x;
          inf[o] = a[i];
          inf[o + 1] = gl[i];
          inf[o + 2] = t[i];
          inf[o + 3] = gv[i];
        }
      }
    }
    const mk = (data, srgb, size) => {
      const tex = new THREE.DataArrayTexture(data, size, size, n);
      tex.format = THREE.RGBAFormat;
      tex.type = THREE.UnsignedByteType;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = si === 1 || si === 4 || si === 5 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 8;
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    };
    out.push({ colour: mk(col, true, W), info: mk(inf, false, WI) });
  }
  return out;
}

const FACADE_VERT_HEAD = `attribute vec4 aBld;
flat varying vec4 vBld;
varying vec2 vFUv;
`;

const FACADE_FRAG_HEAD = `uniform highp sampler2DArray uFacade;
uniform highp sampler2DArray uFInfo;
uniform vec4 uFStyle;
uniform vec4 uFOpt;
uniform vec3 uFBase[4];
// photographed plasters (smooth paint, weathered grey, rubble showing) and
// the old stone wall: colour, normal, mean colour
uniform sampler2D uPl0, uPl1, uPl2, uPlN0, uPlN1, uPlN2, uSt, uStN;
uniform vec3 uPlM[3];
uniform vec3 uStM;
uniform vec3 uSkyH;
uniform vec3 uSkyZ;
flat varying vec4 vBld;
varying vec2 vFUv;
// (a hash without sin: stable for the large window ids)
float fcHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float fcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fcHash(i), fcHash(i + vec2(1.0, 0.0)), f.x), mix(fcHash(i + vec2(0.0, 1.0)), fcHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 fcLin(vec3 c) { return pow(c, vec3(2.2)); }
float fcSH = 0.0; // relief of the last stone drawn (m)
// a photo material at metric coordinates p (size m): colour / mean, and
// its tangent-space normal; two offsets joined by a slow noise hide the
// repeat (one look at the photo away from the joins, its relief only from
// near: far away it is smaller than a pixel)
vec2 fcGX = vec2(0.0), fcGY = vec2(0.0);
float fcFW = 0.0; // screen gradients of (mu, mv), taken in uniform control flow
vec3 fcPhoto(sampler2D c, sampler2D n, vec3 mean, vec2 p, float m, out vec3 nrm) {
  vec2 q = p / m, q1 = q + vec2(0.43, 0.71), gx = fcGX / m, gy = fcGY / m;
#ifdef FC_TWO
  float b = smoothstep(0.42, 0.58, fcNoise(p * 0.21 + 3.7));
#else
  float b = 0.0;
#endif
  vec3 cc = vec3(0.0), nn = vec3(0.0);
  if (b < 1.0) cc += textureGrad(c, q, gx, gy).rgb * (1.0 - b);
  if (b > 0.0) cc += textureGrad(c, q1, gx, gy).rgb * b;
  nrm = vec3(0.0, 0.0, 1.0);
#ifdef FC_RELIEF
  float nf = 1.0 - smoothstep(0.06, 0.15, fcFW);
  if (nf > 0.0) {
    if (b < 1.0) nn += textureGrad(n, q, gx, gy).xyz * (1.0 - b);
    if (b > 0.0) nn += textureGrad(n, q1, gx, gy).xyz * b;
    nrm = normalize(mix(nrm, nn * 2.0 - 1.0, nf));
  }
#endif
  return cc / mean;
}
// rubble stone and its mortar (p in metres)
vec3 fcStone(vec2 p, float seed) {
  float row = floor(p.y / 0.23);
  float ry = fract(p.y / 0.23);
  float len = 0.3 + 0.16 * fcHash(vec2(row, seed + 1.0));
  float cx = (p.x + fcHash(vec2(row, seed)) * 0.5) / len;
  float col = floor(cx), rx = fract(cx);
  float h = fcHash(vec2(col, row + seed * 7.0));
  float e = min(min(rx, 1.0 - rx) * len / 0.23, min(ry, 1.0 - ry)) + (fcNoise(p * 11.0) - 0.5) * 0.12;
  float mortar = 1.0 - smoothstep(0.05, 0.13, e);
  vec3 c = mix(fcLin(vec3(0.74, 0.69, 0.6)), fcLin(vec3(0.85, 0.81, 0.73)), h);
  c = mix(c, fcLin(vec3(0.64, 0.61, 0.56)), step(0.75, fcHash(vec2(row * 3.1 + col, seed))) * 0.6);
  c *= 0.82 + 0.3 * fcNoise(p * 16.0);
  c *= 1.0 - 0.18 * smoothstep(0.35, 0.05, ry); // each stone a little shaded at its foot
  // relief: each stone bulges, the joints are hollow
  fcSH = (1.0 - mortar) * (0.01 + 0.012 * sin(rx * 3.14159) * sin(ry * 3.14159) + 0.004 * fcNoise(p * 25.0));
  return mix(c, fcLin(vec3(0.7, 0.68, 0.63)) * 0.85, mortar);
}
vec3 fcShutter(float k) {
  k = floor(k * 10.0);
  return fcLin(k < 1.0 ? vec3(0.49, 0.58, 0.47) : k < 2.0 ? vec3(0.54, 0.64, 0.71) : k < 3.0 ? vec3(0.37, 0.48, 0.55)
    : k < 4.0 ? vec3(0.48, 0.18, 0.16) : k < 5.0 ? vec3(0.42, 0.29, 0.2) : k < 6.0 ? vec3(0.72, 0.72, 0.7)
    : k < 7.0 ? vec3(0.9, 0.89, 0.86) : k < 8.0 ? vec3(0.6, 0.62, 0.75) : k < 9.0 ? vec3(0.24, 0.35, 0.27) : vec3(0.31, 0.5, 0.65));
}
`;

const FACADE_FRAG_BODY = `
float fcGlass = 0.0;
vec3 fcGShade = vec3(1.0);
float fcWid = 0.0;
float fcH = 0.0; // relief of the wall here (m): lights it like a bump map
float fcMU = 0.0, fcMV = 0.0, fcGV = 0.0;
vec3 fcN = vec3(0.0, 0.0, 1.0); // tangent-space normal (photo materials)
{
  float layer = vBld.x, rnd = vBld.y, eaveRel = vBld.z;
  float wkey = fract(vBld.w), gableSide = step(1.5, vBld.w);
  vec2 uv = vFUv;
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  vec4 info = textureGrad(uFInfo, vec3(uv, layer), gx, gy);
  float mu = uv.x * uFStyle.x, mv = uv.y * uFStyle.y;
  fcMU = mu;
  fcMV = mv;
  fcGX = dFdx(vec2(mu, mv));
  fcGY = dFdy(vec2(mu, mv));
  fcFW = abs(fcGX.x) + abs(fcGY.x); // fwidth(mu), safe in branches
  float bay = uFStyle.z;
  fcWid = floor(mu / bay) * 7.13 + floor(mv / uFStyle.w) * 3.71 + wkey * 51.3 + rnd * 97.1;
  float wh = fcHash(vec2(fcWid, 1.7));
  float topD = info.b * 255.0 / 50.0;
  // windows the eaves would cut, a few blind walls (more on the gables)
  bool plain = false;
  if (info.r > 0.12 && uFOpt.w > 0.4 && (eaveRel - mv - topD < 0.3 || wh < 0.04 + gableSide * 0.45)) {
    // the wall between two windows, at the same height; where that is a
    // window too (wide shutters), the bare render
    uv.x += 0.5 * bay / uFStyle.x;
    info = textureGrad(uFInfo, vec3(uv, layer), gx, gy);
    plain = info.r > 0.12;
    if (plain) info = vec4(0.0);
  }
  vec4 tex = textureGrad(uFacade, vec3(uv, layer), gx, gy);
  if (plain) {
    int li = int(layer + 0.5);
    vec3 base = li == 0 ? uFBase[0] : li == 1 ? uFBase[1] : li == 2 ? uFBase[2] : uFBase[3];
    float fw = (fcFW * 40.0);
    tex = vec4(base * (1.0 + 0.05 * (fcNoise(vec2(mu, mv) * 40.0) - 0.5) * (1.0 - smoothstep(0.5, 1.5, fw))), 1.0);
    // (above the render, the larch planks of a chalet)
    if (mv > uFOpt.z && uFOpt.z > 0.5) tex.rgb = fcLin(vec3(0.42, 0.29, 0.18)) * (1.0 - 0.35 * step(fract(mv / 0.2), 0.06));
  }
  float lvl = floor(info.r * 4.0 + 0.5);
  bool inAsm = lvl > 0.5;
  bool hasSh = lvl > 2.5;
  bool inOpen = lvl > 1.5 && (lvl < 2.5 || lvl > 3.5);
  float mk = 1.0 - tex.a;
  vec3 col = tex.rgb;
  float r1 = fract(rnd * 13.7), r2 = fract(rnd * 7.31), r3 = fract(rnd * 3.17), r4 = fract(rnd * 5.93);
  float age = r1 * uFOpt.w;
  vec3 shCol = mix(fcShutter(r3), vec3(dot(fcShutter(r3), vec3(0.33))), 0.25 * r1);
  // the relief of the render: hand-trowelled waves, the roughcast grain
  // (faded where it would shimmer)
  float fgr = 1.0 - smoothstep(0.35, 1.0, (fcFW * 120.0));
  float rough = 0.004 * fcNoise(vec2(mu, mv) * 5.0) + 0.0012 * fgr * fcNoise(vec2(mu, mv) * 120.0) + 0.0006 * fgr * fcNoise(vec2(mu, mv) * 300.0);
  if (!inAsm) {
    bool isRender = mv < uFOpt.z;
    fcH = rough;
    // the building's own render: a photographed plaster, in its tint
    col *= vColor.rgb;
    if (isRender) {
      float pk = fract(rnd * 11.3);
      vec2 pp = vec2(mu, mv) + rnd * 17.0;
      vec3 det;
      float k = 0.85;
      if (uFOpt.x > 0.5 && pk > 0.86) det = fcPhoto(uPl2, uPlN2, uPlM[2], pp, 2.3, fcN);
      else if (pk > 0.5) { det = fcPhoto(uPl1, uPlN1, uPlM[1], pp, 2.2, fcN); k = 0.5; }
      else det = fcPhoto(uPl0, uPlN0, uPlM[0], pp, 2.0, fcN);
      col *= mix(vec3(1.0), det, k);
      fcN = normalize(mix(vec3(0.0, 0.0, 1.0), fcN, k));
    }
    // the dirt run down from the sills
    col *= 1.0 - mk * (0.2 + 0.5 * age);
    // plinth: cement render or stone
    float ph = uFOpt.y * step(0.3, r2) * (0.45 + 0.5 * r4);
    if (mv < ph) {
      // (roughcast: a fine grain, faded out where it would shimmer)
      float fg = 1.0 - smoothstep(0.4, 1.2, (fcFW * 90.0));
      vec3 pc = r2 < 0.68
        ? fcLin(vec3(0.6, 0.59, 0.56)) * (0.84 + 0.2 * fcNoise(vec2(mu, mv) * 14.0)) * (0.9 + 0.15 * fcNoise(vec2(mu, mv) * 2.0)) * (1.0 + 0.22 * fg * (fcNoise(vec2(mu, mv) * 90.0) - 0.5) + 0.14 * fg * (fcNoise(vec2(mu, mv) * 220.0) - 0.5))
        : vec3(0.0);
      vec3 sn;
      if (r2 >= 0.68) pc = fcPhoto(uSt, uStN, uStM, vec2(mu, mv) + rnd * 9.0, 2.0, sn) * fcLin(vec3(0.74, 0.69, 0.61));
      col = pc;
      fcH = r2 < 0.68 ? rough * 1.6 : rough;
      if (r2 >= 0.68) fcN = sn;
    }
    col *= 1.0 + 0.28 * smoothstep(0.03, 0.0, abs(mv - ph + 0.02)) * step(0.01, ph);
    col *= 1.0 - 0.3 * smoothstep(0.06, 0.0, mv - ph) * step(ph, mv) * step(0.01, ph);
    // render flaked off: the rubble stone shows through
    float fa = uFOpt.x * smoothstep(0.55, 1.0, r1);
    if (fa > 0.0 && isRender && mv > ph + 0.05) {
      // ragged patches, mostly low on the wall where the damp rises
      float f = fcNoise(vec2(mu, mv) * 0.7 + rnd * 23.0) * 0.5 + fcNoise(vec2(mu, mv) * 2.9 + rnd * 5.0) * 0.3 + fcNoise(vec2(mu, mv) * 9.0 + rnd) * 0.2;
      f += 0.12 * smoothstep(1.5, 0.0, mv - ph) * fcNoise(vec2(mu * 1.7, rnd * 9.0)) - 0.06;
      float th = 1.0 - fa * 0.26;
      float inside = smoothstep(th, th + 0.01, f);
      float rim = smoothstep(th - 0.02, th, f) * (1.0 - inside);
      if (inside > 0.0) {
        vec3 sn;
        vec3 sc = fcPhoto(uSt, uStN, uStM, vec2(mu, mv) + rnd * 13.0, 2.0, sn) * fcLin(vec3(0.74, 0.69, 0.61));
        col = mix(col, sc, inside);
        fcN = normalize(mix(fcN, sn, inside));
      }
      col *= 1.0 + 0.1 * rim;
      col *= 1.0 - 0.2 * inside * smoothstep(th + 0.025, th + 0.01, f);
    }
  } else if (hasSh && !inOpen && mk > 0.5) {
    // an open shutter, in the building's colour
    col = shCol * (tex.rgb / 0.262);
    col *= 0.9 + 0.12 * fcNoise(vec2(mu, mv) * 6.0 + rnd);
    // (the relief of the planks fades to nothing at the edge: no step)
    float inS = smoothstep(0.5, 1.0, mk);
    fcH = mix(rough, rough * 0.15 + 0.002 * dot(tex.rgb, vec3(0.33)) / 0.262, inS);
  } else if (inOpen && hasSh && wh < 0.12 + 0.35 * r4) {
    // shutters closed
    float sl = fract(mv / 0.055);
    col = shCol * (0.8 + 0.28 * smoothstep(0.15, 0.7, sl) - 0.3 * step(sl, 0.13));
    fcH = mix(rough, rough * 0.15 + 0.003 * smoothstep(0.15, 0.7, sl), smoothstep(0.875, 0.95, info.r));
    col *= 1.0 - 0.6 * step(abs(fract(mu / bay) - 0.5) * bay, 0.012);
    col *= 1.0 - 0.35 * smoothstep(0.2, 0.0, topD - 0.04 * step(lvl, 3.5));
  } else if (info.g > 0.5) {
    // the glass: the shader lights it after the lights (reflections)
    float gv = info.a;
    fcMU = mu;
    fcMV = mv;
    fcGV = gv;
    float kind = fcHash(vec2(fcWid, 5.3));
    fcGShade = tex.rgb / 0.216;
    fcGlass = 1.0;
    fcH = 0.0;
    col = vec3(0.0);
    float bf = 0.15 + 0.75 * fcHash(vec2(fcWid, 8.1));
    // (shop windows: no curtains, now and then the metal shutter down)
    bool shopw = uFOpt.w < 0.4;
    if (shopw) bf = 1.1;
    if (!hasSh && kind > (shopw ? 0.9 : 0.72) && gv > 1.0 - bf) {
      // roller shutter half down
      float sl = fract(mv / 0.045);
      col = fcLin(vec3(0.78, 0.77, 0.74)) * (0.82 + 0.2 * smoothstep(0.1, 0.6, sl)) * fcGShade;
      col *= 1.0 - 0.4 * smoothstep(0.03, 0.0, gv - (1.0 - bf));
      fcGlass = 0.0;
    } else if (!shopw && (kind < 0.22 || (kind < 0.38 && gv < 0.55))) {
      // net curtains behind the glass
      vec3 fab = fcLin(kind < 0.12 ? vec3(0.93, 0.92, 0.88) : vec3(0.9, 0.86, 0.78));
      float fold = 0.5 + 0.5 * sin(mu * 26.0 + sin(mv * 3.0) + fcWid);
      float fw = (fcFW * 26.0);
      col = fab * (0.84 + 0.16 * mix(fold, 0.5, smoothstep(0.5, 2.0, fw))) * fcGShade * 0.75;
      fcGlass = 0.5;
    }
  } else {
    // frames, bars, sills, surrounds: in the building's tint, weathered
    col *= vColor.rgb * (0.92 + 0.1 * fcNoise(vec2(mu, mv) * 9.0 + rnd));
    fcH = rough;
  }
  if (fcGlass == 0.0) {
    // the wear of the whole wall: mottled, rising damp at the foot with its
    // tide mark, splashes, the shade and the rain streaks under the eaves
    col *= 0.88 + 0.14 * fcNoise(vec2(mu, mv) * 0.3 + rnd * 40.0) + 0.06 * fcNoise(vec2(mu, mv) * 1.4 + rnd * 17.0);
    float dh = 0.25 + 0.75 * age + 0.2 * (fcNoise(vec2(mu * 0.9, rnd * 30.0)) - 0.5);
    float dk = smoothstep(dh + 0.05, dh - 0.3, mv);
    col *= mix(vec3(1.0), vec3(0.7, 0.72, 0.68), dk * (0.5 + 0.5 * uFOpt.w));
    col *= 1.0 - 0.14 * uFOpt.w * exp(-pow((mv - dh) / 0.035, 2.0));
    col *= 1.0 - 0.28 * smoothstep(0.35, 0.0, mv) * (0.6 + 0.4 * fcNoise(vec2(mu, mv) * 8.0));
    float be = eaveRel - mv;
    if (be > -0.05 && gableSide < 0.5) {
      float st = fcNoise(vec2(mu * 6.5, mv * 0.35 + rnd * 9.0));
      col *= 1.0 - (0.08 + 0.25 * age) * smoothstep(1.4, 0.0, be) * smoothstep(0.4, 0.85, st);
      col *= 1.0 - 0.15 * smoothstep(0.7, 0.0, be);
    }
  }
  diffuseColor.rgb *= col;
}
`;

const FACADE_GLASS = `
if (fcGlass > 0.0) {
  vec3 Nw = normalize(inverseTransformDirection(normal, viewMatrix));
  // each pane at a slightly different angle: the reflections differ
  Nw = normalize(Nw + (vec3(fcHash(vec2(fcWid, 2.0)), fcHash(vec2(fcWid, 3.0)), fcHash(vec2(fcWid, 4.0))) - 0.5) * vec3(0.08, 0.04, 0.08));
  vec3 Vw = normalize(inverseTransformDirection(vViewPosition, viewMatrix));
  float ct = clamp(dot(Nw, Vw), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - ct, 5.0);
  vec3 R = reflect(-Vw, Nw);
  vec3 env = mix(uSkyH, uSkyZ, smoothstep(0.0, 0.55, R.y)) * 2.0;
  // the houses across the street: their roof line, their windows
  float az = atan(R.x, R.z) * 5.0, hid = floor(az);
  float hh = 0.1 + 0.26 * fcHash(vec2(hid, 11.0));
  vec2 hw = vec2(fract(az * 3.0), fract(R.y / 0.085 + 0.2));
  float win = step(0.32, hw.x) * step(hw.x, 0.66) * step(0.22, hw.y) * step(hw.y, 0.78) * step(0.02, R.y) * step(R.y, hh - 0.06);
  vec3 across = uSkyH * mix(vec3(0.72, 0.66, 0.55), vec3(0.36, 0.35, 0.33), fcHash(vec2(hid, 12.0)));
  across = mix(across, uSkyH * vec3(0.2, 0.19, 0.2), step(hh - 0.05, R.y)); // the roof
  across = mix(across, vec3(0.07, 0.08, 0.1), 0.8 * win);
  float mist = smoothstep(0.25, 1.2, fcFW * 6.0); // (far away: the average)
  across = mix(across, uSkyH * vec3(0.48, 0.45, 0.4), mist);
  float far = 0.012 + 0.2 * mist;
  env = mix(env, across, smoothstep(hh + far, hh - far, R.y));
  env = mix(env, vec3(0.13, 0.13, 0.125), smoothstep(0.01, -0.03, R.y));
  vec3 room = vec3(0.012, 0.013, 0.015) * (0.5 + fcHash(vec2(fcWid, 6.0)));
  if (uFOpt.w < 0.4) {
    // a shop: the ray goes on into the room behind the pane, 3.2 m wide and
    // 4 m deep, lit by its ceiling lamps
    vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
    vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
    vec3 T = normalize(q1p * fcGX.x + q0p * fcGY.x), B = normalize(q1p * fcGX.y + q0p * fcGY.y);
    vec3 rd = -normalize(vViewPosition);
    vec3 r = vec3(dot(rd, T), dot(rd, B), max(-dot(rd, normal), 0.02));
    vec3 o = vec3(mod(fcMU, uFStyle.z), fcMV, 0.0);
    float id = floor(fcMU / uFStyle.z) * 3.1 + vBld.w * 7.0 + fcWid;
    vec3 sg = vec3(r.x < 0.0 ? -1.0 : 1.0, r.y < 0.0 ? -1.0 : 1.0, 1.0);
    vec3 box = vec3(r.x < 0.0 ? 0.0 : uFStyle.z, r.y < 0.0 ? 0.12 : 2.85, 4.0);
    vec3 tt = (box - o) / (sg * max(abs(r), vec3(1e-3)));
    float t = min(tt.x, min(tt.y, tt.z));
    vec3 h = o + r * t;
    vec3 tint = mix(vec3(0.6, 0.52, 0.4), vec3(0.5, 0.53, 0.52), fcHash(vec2(id, 9.0)));
    float px = fcFW * (1.0 + t);
    if (t == tt.y) {
      vec2 lg = abs(fract(vec2(h.x / 1.07, h.z / 1.3)) - 0.5) * vec2(1.07, 1.3);
      room = r.y > 0.0 ? tint * 0.1 + vec3(1.0, 0.86, 0.66) * 0.9 * smoothstep(0.13 + px, 0.09 - px, length(lg)) : vec3(0.07, 0.055, 0.042) * (0.8 + 0.4 * fcNoise(h.xz * vec2(9.0, 1.5)));
    } else {
      // shelves and what stands on them
      float a = t == tt.z ? h.x : h.z;
      vec2 c = vec2(floor(a / 0.17), floor(h.y / 0.46)), f = vec2(fract(a / 0.17), fract(h.y / 0.46));
      float g = fcHash(c + id);
      vec3 goods = mix(vec3(0.5, 0.45, 0.36), vec3(fcHash(c + 3.1), fcHash(c + 5.7), fcHash(c + 7.3)), 0.24) * (0.5 + 0.8 * fcHash(c + 1.9)) * step(f.y, 0.25 + 0.6 * g) * step(0.08, f.x) * step(0.22, g);
      goods = mix(goods, vec3(0.2, 0.18, 0.15), smoothstep(0.04, 0.16, px));
      room = mix(tint * 0.09, goods * 0.13, step(0.3, h.y) * step(h.y, 2.3) * step(0.06, f.y));
    }
    room *= 1.0 / (1.0 + 0.05 * h.z * h.z);
    // what is shown just behind the pane, in the daylight
    float td = 0.4 / r.z;
    vec3 d = o + r * td;
    if (td < t) {
      float cx = floor(d.x / 0.32), gh = fcHash(vec2(cx, id + 2.0));
      vec2 e = vec2(abs(fract(d.x / 0.32) - 0.5) * 0.32, d.y);
      float top = 0.72 + 0.62 * gh * step(0.3, gh);
      float on = (1.0 - smoothstep(0.11 - px, 0.11 + px, e.x)) * (1.0 - smoothstep(top - px, top + px, e.y));
      vec3 oc = mix(vec3(0.42, 0.36, 0.27), vec3(fcHash(vec2(cx, id + 4.0)), fcHash(vec2(cx, id + 5.0)), fcHash(vec2(cx, id + 6.0))), 0.22) * (0.5 + 0.7 * fcHash(vec2(cx, id + 7.0)));
      room = mix(room, oc * 0.17 * (0.6 + 0.4 * (e.y - 0.5)), max(on, 1.0 - smoothstep(0.72 - px, 0.72 + px, d.y)));
    }
    F = max(F, 0.06);
  }
  vec3 refl = env * F * fcGShade;
  // clear glass: the room behind and the reflection; curtains: lit
  // fabric behind the reflection
  outgoingLight = fcGlass > 0.75 ? room * (1.0 - F) * fcGShade + refl : outgoingLight + refl;
}
`;

// The relief: the normal bent by the slopes of fcH (as a bump map does).
const FACADE_BUMP = `{
  // the photo materials' normal, in the frame of the wall (u along, v up)
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 st0 = fcGX, st1 = fcGY;
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * st0.x + q0p * st1.x;
  vec3 B = q1p * st0.y + q0p * st1.y;
  float dt = max(dot(T, T), dot(B, B));
  float sc = dt == 0.0 ? 0.0 : faceDirection * inversesqrt(dt);
  normal = normalize(T * (fcN.x * sc) + B * (fcN.y * sc) + normal * fcN.z);
}
{
  vec2 dH = vec2(dFdx(fcH), dFdy(fcH));
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  normal = normalize(abs(det) * normal - grad);
}
`;

// The materials of the walls: one per style, every layout in its array.
export function makeFacadeMaterials(withCloudShadow) {
  const arr = arrays();
  const skyH = new THREE.Color(HORIZON);
  const skyZ = new THREE.Color('#6f93c4');
  return STYLES.map((name, si) => {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const u = {
      uFacade: { value: arr[si].colour },
      uFInfo: { value: arr[si].info },
      uFStyle: { value: new THREE.Vector4(U_M[si], V_M[si], BAY[si], FLOOR[si]) },
      uFOpt: { value: new THREE.Vector4(...OPTS[si]) },
      uFBase: { value: [0, 1, 2, 3].map((v) => new THREE.Color(BASES[si][Math.min(v, BASES[si].length - 1)])) },
      uPl0: { value: photoTex('painted_plaster_wall') },
      uPl1: { value: photoTex('grey_plaster_02') },
      uPl2: { value: photoTex('plaster_stone_wall_01') },
      uPlN0: { value: photoTex('painted_plaster_wall', 'nrm') },
      uPlN1: { value: photoTex('grey_plaster_02', 'nrm') },
      uPlN2: { value: photoTex('plaster_stone_wall_01', 'nrm') },
      uPlM: { value: [meanColor('painted_plaster_wall'), meanColor('grey_plaster_02'), meanColor('plaster_stone_wall_01')] },
      uSt: { value: photoTex('old_stone_wall') },
      uStN: { value: photoTex('old_stone_wall', 'nrm') },
      uStM: { value: meanColor('old_stone_wall') },
      uSkyH: { value: skyH },
      uSkyZ: { value: skyZ },
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = FACADE_VERT_HEAD + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vBld = aBld;\n  vFUv = uv;');
      const lv = photoLevel();
      sh.fragmentShader = (lv.two ? '#define FC_TWO\n' : '') + (lv.relief ? '#define FC_RELIEF\n' : '') + FACADE_FRAG_HEAD + sh.fragmentShader
        .replace('#include <color_fragment>', FACADE_FRAG_BODY)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FACADE_BUMP)
        .replace('#include <opaque_fragment>', FACADE_GLASS + '#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => 'facade-' + name;
    mat.userData.arrays = arr[si];
    return withCloudShadow(mat, 'w' + si);
  });
}
