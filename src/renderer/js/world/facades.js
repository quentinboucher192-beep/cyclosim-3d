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
import { paint as painted } from './slices.js';
import { mulberry32 } from './noise.js';
import { onceSent } from './sent.js';
import { HORIZON } from './sky.js';
import { photoTex, meanColor, photoLevel, roomsTex } from './photomats.js';
import { SUN_E, SUN_COLOR, SKY_E } from './light.js';

export const STYLES = ['house', 'chalet', 'block', 'shed', 'church', 'shop', 'ablock'];
// u: metres / U_M, v: metres / V_M; BAY: the width of one window bay (the
// windows are in the middle of their bay); FLOOR: storey height
export const U_M = [6.4, 6.4, 6.4, 8, 6, 9.6, 6.4];
export const V_M = [6, 9, 12, 6, 12, 3.6, 12];
export const BAY = [3.2, 3.2, 3.2, 8 / 3, 6, 3.2, 3.2];
export const FLOOR = [3, 3, 3, 6, 12, 3.6, 3];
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
const WINS = 36; // windows of all the layouts of a style, at most
const SHUTTER_GREY = '#8c8c8c'; // shutters are painted grey, tinted per building

// (these pictures are read again by the page: painted by the processor, or each
// reading waits for the graphics card)
const READ = { willReadFrequently: true };
function ctx2d() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', READ);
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
    this.g = c.getContext('2d', READ);
    this.asm = ctx2d();
    this.glass = ctx2d();
    this.top = ctx2d();
    this.gv = ctx2d();
    this.mask = ctx2d();
    this.parts = []; // what goes with the windows
    this.shut = []; // the shutters
    this.wins = []; // sizes of the windows (of the panes of the shops)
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
//   balcony: opens on a balcony where the wall has some (fronts.js), and
//   then without a rail;
//   with: rectangles drawn around it that go with it (a balcony)
function windowAt(s, cx, y0, w, h, o = {}) {
  const { frame = '#efece4', fw = 0.07, mull = 'fr', shutters = null, surround = null, sill = true, box = false, rail = false, balcony = false, with: more = [] } = o;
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
  // (how deep it lies, what stands out of the wall and the shadows: the
  // shader finds them, from the sizes given below; the guard rail too)
  // ---- sill, and the dirt it lets run down the wall
  if (sill) {
    const sy = oy0 - 0.07;
    s.rect(g, '#d9d3c7', ox0 - 0.07, sy, ox1 + 0.07, oy0);
    bot = sy;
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
  const gap = ox0 - left + 0.02;
  if (shutters) {
    const pw = w / 2 + fw, py0 = oy0 - 0.02, py1 = y0 + h + fw + 0.02;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? left - pw - 0.02 : right + 0.02, x1 = x0 + pw;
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
      parts.push([x0, py0, x1, py1]);
    }
    left = Math.min(left, left - pw - 0.02);
    right = Math.max(right, right + pw + 0.02);
    bot = Math.min(bot, py0);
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
  // ---- its sizes: the opening; gap to the shutters (0: none), width of the
  // surround, top of the whole above the opening, 1 sill + 2 rail + 4 stone
  // + 8 something painted around it + 16 opens on a balcony
  const open = [ox0, oy0, ox1, oy1 - (box ? 0.22 : 0)];
  s.wins.push({ cx, y: (y0 + h / 2), open, more: [shutters ? gap : 0, surround === 'stone' ? 0.18 : surround === 'band' ? 0.13 : 0, top - open[3], (sill ? 1 : 0) + (rail ? 2 : 0) + (surround === 'stone' ? 4 : 0) + (box || more.length ? 8 : 0) + (balcony ? 16 : 0)] });
}

// ------------------------------------------------------------- layouts ---
function* paint(si, v) {
  const s = new Sheet(si, 101 + si * 31 + v * 7);
  yield s;
  const g = s.g, rnd = s.rnd;
  const style = STYLES[si];
  if (style === 'house') {
    s.render(BASES[0][v], 24);
    yield;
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
      yield;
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
    yield;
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
    for (let fl = 0; fl < 3; fl++) {
      yield;
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2;
        if (fl === 1 && b === 0) {
          windowAt(s, cx, 3.2, 0.95, 2.05, { frame: '#3f2a18', mull: 'two', sill: false, rail: true, balcony: true });
          continue;
        }
        const wood = fl > 0;
        windowAt(s, cx, fl * 3 + 1.0, fl === 0 ? 1.0 : 0.95, 1.2, { frame: wood ? '#3f2a18' : '#efece4', mull: 'two', shutters: v === 1 && wood ? null : 'planks', sill: !wood });
      }
    }
  } else if (style === 'block') {
    s.render(BASES[2][v], 22, 5000);
    yield;
    for (let fl = 0; fl < 4; fl++) {
      yield;
      const f0 = fl * 3;
      // the floors' slabs / string courses
      s.rect(g, v === 1 ? '#d9d0bf' : 'rgba(0,0,0,0.1)', 0, f0 - (v === 1 ? 0.08 : 0.03), 6.4, f0 + (v === 1 ? 0.12 : 0.03));
      if (v === 1) s.rect(g, 'rgba(0,0,0,0.2)', 0, f0 - 0.1, 6.4, f0 - 0.08);
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2;
        if (v === 0) {
          if (fl > 0 && b === 0) windowAt(s, cx, f0 + 0.2, 1.5, 2.1, { mull: 'alu', box: true, frame: '#d9d7d0', fw: 0.05, sill: false, rail: true, balcony: true });
          else windowAt(s, cx, f0 + 0.9, 1.5, 1.4, { mull: 'alu', box: true, frame: '#d9d7d0', fw: 0.05 });
        } else if (v === 1) {
          windowAt(s, cx, f0 + (fl === 0 ? 0.9 : 0.2), 1.0, fl === 0 ? 1.5 : 2.2, { mull: 'fr', shutters: 'louvre', surround: 'stone', rail: fl > 0, balcony: fl === 2, sill: fl === 0, frame: '#f2efe8' });
        } else {
          windowAt(s, cx, f0 + 0.95, 1.3, 1.4, { mull: 'two', shutters: 'louvre', surround: 'band', frame: '#efece4' });
        }
      }
    }
  } else if (style === 'ablock') {
    s.render('#e9e3d7', 20, 5000);
    yield;
    for (let fl = 0; fl < 4; fl++) {
      yield;
      const f0 = fl * 3;
      const fwx = v === 0 ? 1.6 : 4.8, wx = v === 0 ? 4.8 : 1.6;
      windowAt(s, fwx, f0 + 0.2, 1.1, 2.1, { frame: '#e4e1da', mull: 'fr', shutters: 'louvre', sill: false, rail: fl > 0, balcony: fl > 0 });
      windowAt(s, wx, f0 + 0.95, 1.3, 1.35, { frame: '#e4e1da', mull: 'two', shutters: 'louvre' });
    }
  } else if (style === 'shed') {
    s.render('#b9bcbc', 14, 2000);
    yield;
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
    yield;
    const paintC = ['#5a1a22', '#1d3f5e', '#24452f', '#2b2d30', '#6b4a1e', '#3d3a52', '#7c2f1f', '#30545a', '#4a4f45'];
    const names = ['BOULANGERIE', 'CAFÉ', 'PHARMACIE', 'FLEURISTE', 'COIFFEUR', 'ÉPICERIE', 'LIBRAIRIE', 'BOUCHERIE', 'RESTAURANT', 'FROMAGERIE', 'OPTIQUE', 'CYCLES'];
    const fonts = ['600 {}px Georgia, "Times New Roman", serif', '700 {}px "Trebuchet MS", Arial, sans-serif', '700 {}px Arial, sans-serif'];
    for (let k = 0; k < 3; k++) {
      yield;
      const x0 = k * 3.2 + 0.12, x1 = x0 + 3.2 - 0.24, id = v * 3 + k;
      const wood = paintC[(id * 4 + 1) % paintC.length];
      const door = (k + v) % 3 === 1;
      s.rect(g, wood, x0 - 0.04, 0.02, x1 + 0.04, 3.32);
      s.rect(s.asm, s.grey(64), x0 - 0.06, 0, x1 + 0.06, 3.34);
      // the cornice, its shadow; the panels of the base
      s.rect(g, 'rgba(255,255,255,0.12)', x0 - 0.04, 2.74, x1 + 0.04, 2.77);
      s.rect(g, 'rgba(0,0,0,0.25)', x0 - 0.04, 2.72, x1 + 0.04, 2.74);
      const panel = (a, b, c, d) => {
        s.rect(g, 'rgba(0,0,0,0.3)', a, b, c, d);
        s.rect(g, 'rgba(255,255,255,0.13)', a + 0.02, b, c, d - 0.02);
        s.rect(g, wood, a + 0.02, b + 0.02, c - 0.02, d - 0.02);
      };
      // the trade, once painted on the fascia: only where it was (the
      // shader keeps it on very few shops, faded and flaking off)
      const m = s.mask;
      m.fillStyle = '#fff';
      m.textAlign = 'center';
      m.textBaseline = 'middle';
      const name = [...names[id % names.length]].join('\u200a');
      m.font = fonts[id % fonts.length].replace('{}', Math.round(0.25 * s.pxV));
      const w = m.measureText(name).width, max = 2.3 * s.pxU;
      // (seen from the street the walls run from right to left: written
      // backwards; and the picture has fewer pixels per metre along than up)
      m.save();
      m.beginPath(); // (a blur works on all that it may touch)
      m.rect(s.X(x0), s.Y(3.36), (x1 - x0) * s.pxU, 0.74 * s.pxV);
      m.clip();
      m.filter = 'blur(1.6px)'; // (as soft as the wall around it)
      m.translate(s.X((x0 + x1) / 2), s.Y(2.99));
      m.scale(-Math.min(s.pxU / s.pxV, max / Math.max(1, w)), 1);
      m.fillText(name, 0, 0);
      m.restore();
      // the panes: the shader shows the room behind them and the street in them
      const pane = (a, b, c, d) => {
        s.wins.push({ cx: (x0 + x1) / 2, y: 1, open: [a - 0.02, b - 0.02, c + 0.02, d + 0.02], more: [0, 0, 0, 0] });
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
      yield;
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
    yield;
    // (an arch: as wide as high, though the picture has fewer pixels up)
    const cx = s.X(3), top = s.Y(8.5), bot = s.Y(3.5);
    const arch = (q, style, pad) => {
      const rx = 0.55 * s.pxU + pad * s.pxU, ry = 0.55 * s.pxV + pad * s.pxV;
      q.fillStyle = style;
      q.beginPath();
      q.moveTo(cx - rx, bot + pad * s.pxV);
      q.lineTo(cx - rx, top);
      q.ellipse(cx, top, rx, ry, 0, Math.PI, 2 * Math.PI);
      q.lineTo(cx + rx, bot + pad * s.pxV);
      q.fill();
    };
    arch(g, '#dcd3c0', 0.2);
    arch(g, '#8f8776', 0.03);
    arch(g, '#808080', 0);
    arch(s.asm, s.grey(64), 0.2);
    arch(s.asm, s.grey(128), 0.03);
    arch(s.glass, '#fff', 0);
    s.vgrad(s.gv, 2, 3.5, 4, 9.2, '#fff', '#000');
    s.vgrad(s.top, 2, 3.3, 4, 9.25, s.grey(0), s.grey(255));
    s.wins.push({ cx: 3, y: 5, open: [3 - 0.58, 3.5 - 0.03, 3 + 0.58, 8.5], more: [0, 0, 0.78, 0] });
  }
  yield;
  return s.finish();
}

// --------------------------------------------------------------- arrays ---
// (the textures are there at once, still empty: they are painted one after the
// other, a little at a time, see paint() in slices.js)
function arrays() {
  const out = STYLES.map((_, si) => {
    const n = VARIANTS[si];
    // the sizes of the windows, in the order the shader looks for them:
    // layout, floor, bay (shops: layout, bay, pane)
    const NB = Math.round(U_M[si] / BAY[si]), NF = Math.max(1, Math.round(V_M[si] / FLOOR[si]));
    const win = [], more = [];
    for (let k = 0; k < WINS; k++) {
      win.push(new THREE.Vector4(1, 1, 0, 0));
      more.push(new THREE.Vector4());
    }
    const mk = (srgb, size) => {
      const tex = new THREE.DataArrayTexture(null, size, size, n);
      tex.format = THREE.RGBAFormat;
      tex.type = THREE.UnsignedByteType;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = si === 1 || si === 4 || si === 5 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 8;
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      return onceSent(tex);
    };
    return { colour: mk(true, W), info: mk(false, WI), win, more, NB, NF };
  });
  out.row = { value: null };
  painted(paintAll(out), 'batiments');
  return out;
}
// (what is drawn on such a canvas is only painted once it is read: a little each
// time, or all of it would come at once)
function* drawn(job) {
  for (let s = null; ; ) {
    const r = job.next();
    if (r.done) return r.value;
    s = r.value || s;
    s.g.getImageData(0, 0, 1, 1);
    s.mask.getImageData(0, 0, 1, 1);
    yield;
  }
}
function* paintAll(out) {
  const houses = [];
  for (let si = 0; si < STYLES.length; si++) {
    const n = VARIANTS[si], { win, more, NB, NF } = out[si], PER = si === 5 ? 4 : NF;
    const col = new Uint8Array(W * H * 4 * n), inf = new Uint8Array(WI * WI * 4 * n), col4 = new Uint32Array(col.buffer);
    for (let v = 0; v < n; v++) {
      yield;
      const s = yield* drawn(paint(si, v));
      if (si === 0) houses.push(s);
      const seen = {};
      for (const w of s.wins) {
        const b = Math.min(NB - 1, Math.floor(w.cx / BAY[si])), f = Math.min(NF - 1, Math.floor(w.y / FLOOR[si]));
        const k = si === 5 ? (v * NB + b) * PER + (seen[b] = (seen[b] ?? -1) + 1) : (v * NF + f) * NB + b;
        win[k].set(...w.open);
        more[k].set(...w.more);
      }
      // (canvas row 0 is the top of the patch: v = 1, rows flipped; so many
      // rows at a time)
      const m = s.mask, N = 128;
      for (let y0 = 0; y0 < H; y0 += N) {
        yield;
        const c = new Uint32Array(s.g.getImageData(0, y0, W, N).data.buffer), d = new Uint32Array(m.getImageData(0, y0, W, N).data.buffer);
        for (let y = 0; y < N; y++) {
          let i = y * W, o = W * H * v + (H - 1 - y0 - y) * W;
          for (const e = i + W; i < e; i++, o++) col4[o] = (c[i] & 0xffffff) | ((255 - (d[i] & 255)) << 24);
        }
      }
      // the data at half the size
      const small = document.createElement('canvas');
      small.width = small.height = WI;
      const h = small.getContext('2d', READ), data = [s.asm, s.glass, s.top, s.gv];
      h.imageSmoothingQuality = 'high';
      for (let k = 0; k < 4; k++) {
        yield;
        h.clearRect(0, 0, WI, WI);
        h.drawImage(data[k].canvas, 0, 0, WI, WI);
        const a = h.getImageData(0, 0, WI, WI).data;
        for (let y = 0; y < WI; y++) {
          const src = y * WI * 4, dst = WI * WI * 4 * v + (WI - 1 - y) * WI * 4 + k;
          for (let x = 0; x < WI * 4; x += 4) inf[dst + x] = a[src + x];
        }
      }
      // (their memory, 24 MB, at once and not when the page thinks of it; the
      // houses are painted once more, across the street)
      for (const g of [s.asm, s.top, s.gv, s.mask, ...(si ? [s.g, s.glass] : [])]) g.canvas.width = g.canvas.height = 0;
    }
    out[si].colour.image.data = col;
    out[si].info.image.data = inf;
    out[si].colour.needsUpdate = out[si].info.needsUpdate = true;
  }
  yield;
  out.row.value = yield* streetRow(houses);
}

// What the panes mirror: a row of houses across the street, 64 m long and
// 16 m high, painted from the same layouts (transparent: the sky).
const ROW_L = 64, ROW_H = 16;
function* streetRow(houses) {
  const w = 2048, h = 512, k = w / ROW_L, rnd = mulberry32(77);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const pics = [];
  for (const s of houses) {
    yield;
    const d = document.createElement('canvas');
    d.width = d.height = 512;
    const q = d.getContext('2d', { willReadFrequently: true });
    q.drawImage(s.glass.canvas, 0, 0, 512, 512);
    const gl = q.getImageData(0, 0, 512, 512).data;
    yield;
    q.drawImage(s.c, 0, 0, 512, 512);
    const im = q.getImageData(0, 0, 512, 512), p = im.data;
    for (let i = 0; i < p.length; i += 4) {
      const a = gl[i] / 255; // (the panes over there are dark)
      p[i] += (44 - p[i]) * a;
      p[i + 1] += (52 - p[i + 1]) * a;
      p[i + 2] += (62 - p[i + 2]) * a;
    }
    q.putImageData(im, 0, 0);
    pics.push(d);
  }
  const rect = (x, y0, y1, l, style) => {
    g.fillStyle = style;
    g.fillRect(x * k, h - y1 * k, l * k, (y1 - y0) * k);
  };
  const tints = ['#f3e9d8', '#e6d9c2', '#d9cdbb', '#f0e2c4', '#cfc6b8', '#e9d3bd', '#ddd8cf'], tiles = ['#6a4334', '#4a4a50', '#5b4338', '#3f4249'];
  // (length, floors; 0 floors: a garden)
  let x = 0;
  for (const [l, fl] of [[6.4, 2], [9.6, 3], [6.4, 2], [3.2, 0], [9.6, 2], [6.4, 3], [6.4, 2], [3.2, 0], [12.8, 3]]) {
    yield;
    if (!fl) {
      for (let i = 0; i < 90; i++) {
        const y = 0.4 + rnd() * 6.4, r = 0.35 + rnd() * 0.8, v = 0.55 + 0.6 * rnd() * (0.5 + y / 9);
        g.fillStyle = `rgb(${62 * v},${92 * v},${36 * v})`;
        g.beginPath();
        g.arc((x + l * (0.1 + 0.8 * rnd())) * k, h - y * k, r * k, 0, 7);
        g.fill();
      }
    } else {
      const top = fl * 3 - 0.35 + rnd() * 0.5, pic = pics[Math.floor(rnd() * pics.length)];
      g.save();
      g.beginPath();
      g.rect(x * k, h - top * k, l * k, top * k);
      g.clip();
      for (let a = 0; a < l; a += 6.4) for (let b = 0; b < top; b += 6) g.drawImage(pic, (x + a) * k, h - (b + 6) * k, 6.4 * k, 6 * k);
      g.globalCompositeOperation = 'multiply';
      rect(x, 0, top, l, tints[Math.floor(rnd() * tints.length)]);
      g.restore();
      // its roof, a chimney or two
      const rf = 1.8 + rnd() * 1.1, col = tiles[Math.floor(rnd() * tiles.length)];
      for (let i = 0; i < 1 + rnd() * 2; i++) rect(x + 0.6 + rnd() * (l - 1.8), top + rf * 0.4, top + rf + 0.5 + rnd() * 0.5, 0.6, '#8a6a58');
      rect(x - 0.1, top - 0.08, top + rf, l + 0.2, col);
      for (let y = top; y < top + rf; y += 0.16) rect(x - 0.1, y, y + 0.05, l + 0.2, 'rgba(0,0,0,0.22)');
      rect(x - 0.1, top - 0.16, top - 0.04, l + 0.2, 'rgba(30,30,32,0.8)');
      rect(x, 0, top, 0.12, 'rgba(0,0,0,0.16)');
    }
    x += l;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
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
uniform sampler2D uRooms; // photographed rooms, laid on the inside of a box
uniform sampler2D uRow; // the houses across the street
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
// (windowHash() below: the same number for the same window)
float fcWh(ivec2 c, int key, int b) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(key) * 1103515245u + uint(b) * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  h = (h ^ (h >> 15)) * 2654435761u;
  return float((h ^ (h >> 16)) & 65535u) / 65536.0;
}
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

// The depth of a front: every window has its place in the thickness of the
// wall, its sill, its shutters and its stones stand out of it. No picture
// can show that: for each point of the wall the ray of the eye goes on until
// it meets something, and from there another one goes to the sun. Four rays
// a pixel, so that the edges are clean.
const FACADE_DEPTH = `
#define FC_PART_WALL 0.0
#define FC_PART_PANE 1.0
#define FC_PART_SHUT 2.0
#define FC_PART_OUT 3.0
#define FC_PART_SIDE 4.0
uniform vec4 uWin[${WINS}]; // the opening: from, to (along, up)
uniform vec4 uWinB[${WINS}]; // gap to the shutters, width of the surround, top above the opening, flags
vec4 tO = vec4(0.0), tM = vec4(0.0);
float tRec = 0.0, tHs = 0.0, tFade = 1.0;
bool tAny = false;
#ifdef FC_SHOP
int tK = 0;
vec4 tF = vec4(0.0), tC = vec4(0.0);
#endif
// a block standing out of the wall by h over the rectangle r
void fcBlock(vec2 p, vec2 k, vec4 r, float h, float part, inout vec4 H, inout float best) {
  vec2 a = p - k * h, t1 = (r.xy - a) / k, t2 = (r.zw - a) / k, lo = min(t1, t2), hi = max(t1, t2);
  float en = max(max(lo.x, lo.y), 0.0), ex = min(min(hi.x, hi.y), h);
  if (en <= ex && en - h < best) {
    best = en - h;
    H = vec4(clamp(a + k * en, r.xy + 0.012, r.zw - 0.012), best, part + (en <= 0.0 ? 0.0 : lo.x > lo.y ? 8.0 : 16.0));
  }
}
bool fcHid(vec2 w, vec2 s, vec4 r, float h) {
  vec2 t1 = (r.xy - w) / s, t2 = (r.zw - w) / s, lo = min(t1, t2), hi = max(t1, t2);
  return h > 0.0 && max(max(lo.x, lo.y), 0.0) <= min(min(hi.x, hi.y), h);
}
bool fcIn(vec2 p, vec4 r) { return p.x > r.x && p.y > r.y && p.x < r.z && p.y < r.w; }
vec4 tShut(float side) {
  float pw = 0.5 * (tO.z - tO.x);
  return side < 0.0 ? vec4(tO.x - tM.x - pw, tO.y - 0.02, tO.x - tM.x, tO.w + 0.02) : vec4(tO.z + tM.x, tO.y - 0.02, tO.z + tM.x + pw, tO.w + 0.02);
}
vec4 tSill() { return vec4(tO.x - 0.07, tO.y - 0.075, tO.z + 0.07, tO.y); }
vec4 tRing() { return vec4(tO.x - tM.y, tO.y, tO.z + tM.y, tO.w + max(tM.z, 0.02)); }
// into the opening O, from its edge at the depth z0 to the pane at z1:
// where the picture is to be read (its sides go on with the wall around it)
vec4 fcInto(vec2 a, vec2 k, vec4 O, float z0, float z1) {
  vec2 t = ((vec2(k.x > 0.0 ? O.z : O.x, k.y > 0.0 ? O.w : O.y)) - a) / k;
  float d = z1 - z0;
#ifdef FC_HOLY
  // (an arch above)
  vec2 c = vec2(0.5 * (O.x + O.z), O.w), q = a - c;
  float R = 0.5 * (O.z - O.x), A = dot(k, k), B2 = dot(q, k), C = dot(q, q) - R * R, ta = (-B2 + sqrt(max(B2 * B2 - A * C, 0.0))) / A;
  t.y = k.y > 0.0 ? 1e3 : t.y;
  if ((a + k * ta).y > O.w) t = vec2(1e3, ta);
#endif
  float m = min(t.x, t.y);
  if (m >= d) return vec4(a + k * d, z1, FC_PART_PANE);
  vec2 q2 = a + k * m;
  if (t.x < t.y) return vec4(k.x > 0.0 ? O.z + m : O.x - m, q2.y, z0 + m, FC_PART_SIDE + 8.0);
  return vec4(q2.x, k.y > 0.0 ? O.w + m : O.y - min(m, 0.06), z0 + m, FC_PART_SIDE + 16.0);
}
bool fcOpen(vec2 a, vec4 O) {
#ifdef FC_HOLY
  if (a.y > O.w) { vec2 q = a - vec2(0.5 * (O.x + O.z), O.w); return dot(q, q) < 0.25 * (O.z - O.x) * (O.z - O.x); }
#endif
  return fcIn(a, O);
}
#ifdef FC_SHOP
#define SHOP_OUT (0.11 * tFade)
#define SHOP_TOP (0.25 * tFade)
#define SHOP_REC (0.1 * tFade)
vec4 fcTrace(vec2 p, vec2 k) {
  vec4 H = vec4(p, 0.0, FC_PART_WALL);
  float best = 1e3;
  fcBlock(p, k, tC, SHOP_TOP, FC_PART_OUT, H, best);
  vec2 a = p - k * SHOP_OUT;
  if (fcIn(a, tF)) {
    if (best > -SHOP_OUT) {
      H = vec4(a, -SHOP_OUT, FC_PART_OUT);
      for (int j = 0; j < 4; j++) {
        vec4 O = uWin[tK + j] + tM;
        if (O.z > O.x && fcIn(a, O)) H = fcInto(a, k, O, -SHOP_OUT, -SHOP_OUT + SHOP_REC);
      }
    }
  } else fcBlock(p, k, tF, SHOP_OUT, FC_PART_OUT, H, best);
  return H;
}
float fcLit(vec4 H, vec2 k, vec2 s) {
  if (H.z < -SHOP_OUT - 1e-3) return 1.0;
  if (H.w < 0.5) return fcHid(H.xy, s, tF, SHOP_OUT) || fcHid(H.xy, s, tC, SHOP_TOP) ? 0.0 : 1.0;
  vec2 w = H.xy;
  if (H.z > -SHOP_OUT + 1e-3) {
    bool out1 = true;
    for (int j = 0; j < 4; j++) {
      vec4 O = uWin[tK + j] + tM;
      if (O.z > O.x && fcIn(clamp(H.xy, O.xy + 1e-3, O.zw - 1e-3), O) && H.x > O.x - SHOP_REC && H.x < O.z + SHOP_REC && H.y > O.y - SHOP_REC && H.y < O.w + SHOP_REC) {
        vec2 q = clamp(H.xy, O.xy + 1e-3, O.zw - 1e-3) + s * (H.z + SHOP_OUT);
        if (fcIn(q, O)) { out1 = false; w = q; }
      }
    }
    if (out1) return 0.0;
  }
  return fcHid(w, s, tC, SHOP_TOP - SHOP_OUT) ? 0.0 : 1.0;
}
#else
#define SHUT_H (0.045 * tFade)
#define SILL_H (0.06 * tFade)
vec4 fcTrace(vec2 p, vec2 k) {
  vec4 H = vec4(p, 0.0, FC_PART_WALL);
  if (!tAny) return H;
  float best = 1e3;
  if (tM.x > 0.0) {
    fcBlock(p, k, tShut(-1.0), SHUT_H, FC_PART_SHUT, H, best);
    fcBlock(p, k, tShut(1.0), SHUT_H, FC_PART_SHUT, H, best);
  }
  if (mod(tM.w, 2.0) > 0.5) fcBlock(p, k, tSill(), SILL_H, FC_PART_OUT, H, best);
  if (best < 0.0) return H;
  vec2 a = p - k * tHs;
  if (fcOpen(a, tO)) return fcInto(a, k, tO, -tHs, tRec);
  if (tHs > 0.0) fcBlock(p, k, tRing(), tHs, FC_PART_OUT, H, best);
  return H;
}
float fcLit(vec4 H, vec2 k, vec2 s) {
  if (!tAny) return 1.0;
  vec2 w = H.xy;
  float z = 0.0;
  if (H.z > 1e-4 || H.w == FC_PART_PANE) {
    // (out of the opening, by its edge)
    w = clamp(w, tO.xy + 1e-3, vec2(tO.z, H.y > tO.w && fcOpen(H.xy, tO) ? 1e6 : tO.w) - 1e-3) + s * (H.z + tHs);
    if (!fcOpen(w, tO)) return 0.0;
    z = tHs;
  } else if (H.w > 0.5) {
    if (H.w >= 8.0 || H.z < -tHs - 1e-3) return 1.0;
    z = tHs;
  } else if (tHs > 0.0 && !fcOpen(w, tO) && fcHid(w, s, tRing(), tHs)) return 0.0;
  if (tM.x > 0.0 && (fcHid(w, s, tShut(-1.0), SHUT_H - z) || fcHid(w, s, tShut(1.0), SHUT_H - z))) return 0.0;
  if (mod(tM.w, 2.0) > 0.5 && fcHid(w, s, tSill(), SILL_H - z)) return 0.0;
  return 1.0;
}
// the bars of a guard rail in front of a french window (p: in its plane)
float fcRail(vec2 p, vec2 px) {
  float y0 = tO.y + 0.15, y1 = tO.y + 1.02;
  vec2 e = clamp(vec2(min(p.x - tO.x, tO.z - p.x) / px.x, min(p.y - y0, y1 - p.y) / px.y) + 0.5, 0.0, 1.0);
  float d = abs(fract((p.x - tO.x) / 0.11) - 0.5) * 0.11, bar = clamp((0.009 - d) / px.x + 0.5, 0.0, 1.0) * min(1.0, 0.018 / px.x);
  float hz = max(clamp((0.02 - abs(p.y - y1 + 0.02)) / px.y + 0.5, 0.0, 1.0), clamp((0.015 - abs(p.y - y0 - 0.02)) / px.y + 0.5, 0.0, 1.0));
  return e.x * e.y * max(bar, hz);
}
#endif
// how much of the sky is left at a point (0 to 1)
float fcSkyAt(vec4 H) {
  float part = mod(H.w, 8.0);
#ifdef FC_SHOP
  if (H.w < 0.5) return 1.0 - 0.45 * exp(-max(max(tF.x - H.x, H.x - tF.z), 0.0) / 0.07);
  float z = H.z + SHOP_OUT, under = 1.0 - 0.5 * exp(-max(tC.y - H.y, 0.0) / 0.16) * step(H.y, tC.y);
  if (z < 1e-3) return under;
  return under * (part == FC_PART_PANE ? 0.72 : 1.0 - 0.5 * z / SHOP_REC);
#else
  if (!tAny) return 1.0;
  if (H.w < 0.5) {
    // next to what stands out
    float a = 1.0;
    if (tM.x > 0.0) for (float q = -1.0; q < 2.0; q += 2.0) {
      vec4 r = tShut(q);
      vec2 d = max(max(r.xy - H.xy, H.xy - r.zw), 0.0);
      a *= 1.0 - 0.4 * exp(-length(d) / 0.03);
    }
    if (mod(tM.w, 2.0) > 0.5) { vec4 r = tSill(); vec2 d = max(max(r.xy - H.xy, H.xy - r.zw), 0.0); a *= 1.0 - (H.y < r.y ? 0.5 : 0.25) * exp(-length(d) / 0.05); }
    return a;
  }
  if (H.z < 1e-4 && part != FC_PART_PANE) return H.w >= 16.0 ? 0.8 : 1.0;
  float D = tRec + tHs, z = H.z + tHs;
  vec2 c = clamp(H.xy, tO.xy, vec2(tO.z, 1e6));
  float top = max(tO.w - c.y, 0.0), l = min(c.x - tO.x, tO.z - c.x), b = c.y - tO.y;
  float sky = (0.3 + 0.7 * top / sqrt(top * top + z * z + 1e-5)) * (0.65 + 0.35 * l / sqrt(l * l + z * z * 0.5 + 1e-5)) * (0.8 + 0.2 * b / sqrt(b * b + z * z * 0.5 + 1e-5));
  return part == FC_PART_PANE ? sky : H.w >= 16.0 ? 1.0 - 0.45 * z / D : (1.0 - 0.45 * z / D) * (0.45 + 0.55 * top / sqrt(top * top + z * z + 1e-5));
#endif
}
`;

const FACADE_FRAG_BODY = `
float fcGlass = 0.0; // share of the pixel that is glass
float fcCurt = 0.0; // curtains behind it
vec3 fcGShade = vec3(1.0);
float fcWid = 0.0;
float fcH = 0.0; // relief of the wall here (m): lights it like a bump map
float fcMU = 0.0, fcMV = 0.0, fcGV = 0.0;
vec3 fcN = vec3(0.0, 0.0, 1.0); // tangent-space normal (photo materials)
float fcSun = 1.0, fcSky = 1.0; // what the depth of the front leaves of the light
float fcPart = 0.0; // what is seen here (another number next to it: an edge)
vec4 fcHole = vec4(-1e4, -1e4, 1e4, 1e4); // the opening around the pane, how far behind
float fcDeep = 0.0;
{
  float layer = vBld.x, rnd = vBld.y, eaveRel = vBld.z;
  float wkey = fract(vBld.w), balc = step(3.5, vBld.w), gableSide = step(1.5, vBld.w - 4.0 * balc);
  float mu0 = vFUv.x * uFStyle.x, mv0 = vFUv.y * uFStyle.y;
  vec2 gx = dFdx(vFUv), gy = dFdy(vFUv);
  fcGX = dFdx(vec2(mu0, mv0));
  fcGY = dFdy(vec2(mu0, mv0));
  fcFW = abs(fcGX.x) + abs(fcGY.x); // fwidth(mu), safe in branches
  float bay = uFStyle.z;
  float r1 = fract(rnd * 13.7), r2 = fract(rnd * 7.31), r3 = fract(rnd * 3.17), r4 = fract(rnd * 5.93);
  // ---- the wall seen from the eye and from the sun, in its own frame
  vec3 Nw = normalize(inverseTransformDirection(vNormal, viewMatrix)), Tw = normalize(cross(Nw, vec3(0.0, 1.0, 0.0))), Vw = normalize(inverseTransformDirection(vViewPosition, viewMatrix));
  vec3 V3 = vec3(dot(Vw, Tw), Vw.y, max(dot(Vw, Nw), 0.03)), S3 = vec3(dot(SUN_AT, Tw), SUN_AT.y, max(dot(SUN_AT, Nw), 0.03));
  vec2 kv = clamp(-V3.xy / V3.z, -9.0, 9.0), ks = clamp(S3.xy / S3.z, -9.0, 9.0);
  kv += vec2(kv.x < 0.0 ? -1e-3 : 1e-3, kv.y < 0.0 ? -1e-3 : 1e-3);
  ks += vec2(ks.x < 0.0 ? -1e-3 : 1e-3, ks.y < 0.0 ? -1e-3 : 1e-3);
  // (too far for it to be seen: flat)
  float fade = 1.0 - smoothstep(0.05, 0.13, fcFW * V3.z);
  tFade = max(fade, 0.02);
  // ---- its window
  vec2 cell = floor(vec2(mu0 / bay, mv0 / uFStyle.w));
  vec2 patch0 = vec2(floor(mu0 / uFStyle.x) * uFStyle.x, floor(mv0 / uFStyle.y) * uFStyle.y);
  fcWid = cell.x * 7.13 + cell.y * 3.71 + wkey * 51.3 + rnd * 97.1;
  float wh = fcWh(ivec2(cell), int(wkey * 4096.0 + 0.5), int(rnd * 65536.0 + 0.5));
  bool gone = false, closed = false;
#ifdef FC_SHOP
  tK = int(layer + 0.5) * 12 + int(mod(cell.x, 3.0)) * 4;
  tM = patch0.xyxy; // (the panes: from the patch to the wall)
  tM.yw = vec2(0.0);
  tF = vec4(cell.x * bay + 0.08, -1.0, (cell.x + 1.0) * bay - 0.08, 3.32);
  tC = vec4(tF.x - 0.05, 3.2, tF.z + 0.05, 3.34);
#else
  int wi = int(layer + 0.5) * FC_NF * FC_NB + int(mod(cell.y, float(FC_NF))) * FC_NB + int(mod(cell.x, float(FC_NB)));
  tO = uWin[wi];
  tAny = tO.z > tO.x;
  tO += patch0.xyxy;
  tM = uWinB[wi];
  // windows the eaves would cut, a few blind walls (more on the gables)
  bool onBalc = balc > 0.5 && tM.w > 15.5;
  gone = tAny && uFOpt.w > 0.4 && (eaveRel - tO.w - tM.z < 0.3 || (!onBalc && wh < 0.04 + gableSide * 0.45));
#ifdef FC_ONCE
  if (patch0.y > 0.5) { gone = tAny; } // (above the picture)
#endif
  closed = tM.x > 0.0 && wh < 0.12 + 0.35 * r4;
  if (gone) tAny = false;
  // (closed shutters: nearly flush with the wall, none beside the window)
  if (closed) tM.x = 0.0;
  tRec = (closed ? 0.05 : FC_REC + 0.07 * r2) * fade;
  tHs = (mod(floor(tM.w * 0.25), 2.0) > 0.5 ? 0.022 : tM.y > 0.0 ? 0.01 : 0.0) * fade;
#endif
  // ---- the rays
  float wA = 0.0, wB = 0.0, cA = -1.0, cB = -1.0, lA = 0.0, lB = 0.0;
  vec4 HA = vec4(0.0), HB = vec4(0.0);
  if (fade > 0.0) {
    for (int i = 0; i < FC_RAYS; i++) {
      vec2 o = FC_RAYS == 1 ? vec2(0.0) : i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
      vec4 H = fcTrace(vec2(mu0, mv0) + fcGX * o.x + fcGY * o.y, kv);
      float l = fcLit(H, kv, ks);
      if (cA < 0.0) cA = H.w;
      if (H.w == cA) { HA += H; wA += 1.0; lA += l; }
      else {
        if (cB < 0.0) cB = H.w;
        if (H.w == cB) { HB += H; wB += 1.0; lB += l; }
      }
    }
    HA /= wA;
    HB /= max(wB, 1.0);
    lA /= wA;
    lB /= max(wB, 1.0);
  } else {
    HA = fcTrace(vec2(mu0, mv0), vec2(1e-3));
    wA = lA = 1.0;
  }
  float age = r1 * uFOpt.w;
  vec3 shCol = mix(fcShutter(r3), vec3(dot(fcShutter(r3), vec3(0.33))), 0.25 * r1);
  vec3 colAll = vec3(0.0), nAll = vec3(0.0);
  float sunAll = 0.0, skyAll = 0.0;
  vec3 sunL = normalize(S3);
  // ---- what is there: one thing in most pixels, two at an edge
  for (int pass = 0; pass < 2; pass++) {
    vec4 H = pass == 0 ? HA : HB;
    float share = (pass == 0 ? wA : wB) / (wA + wB);
    if (share <= 0.0) break;
    float part = mod(H.w, 8.0), mu = H.x, mv = H.y;
    vec2 uv = H.xy / uFStyle.xy;
    fcN = vec3(0.0, 0.0, 1.0);
    vec4 info = textureGrad(uFInfo, vec3(uv, layer), gx, gy);
    // no window here, or its shutters are closed: the wall between two
    // windows, at the same height; where that is a window too, plain render
    bool plain = false;
    if ((gone || (closed && part != FC_PART_PANE && part != FC_PART_OUT)) && info.r > 0.12) {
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
    bool inAsm = info.r > 0.125, inOpen = part == FC_PART_PANE;
#ifdef FC_SHOP
    inAsm = part != FC_PART_WALL;
#else
    // (what is painted on the wall itself: the box of a shutter, a balcony)
    if (part == FC_PART_WALL && tAny && mod(floor(tM.w * 0.125), 2.0) < 0.5) inAsm = false;
#endif
    float mk = 1.0 - tex.a;
    vec3 col = tex.rgb;
    float glass = 0.0;
    // the relief of the render: hand-trowelled waves, the roughcast grain
    // (faded where it would shimmer)
    float fgr = 1.0 - smoothstep(0.35, 1.0, (fcFW * 120.0));
    float rough = 0.004 * fcNoise(vec2(mu, mv) * 5.0) + 0.0012 * fgr * fcNoise(vec2(mu, mv) * 120.0) + 0.0006 * fgr * fcNoise(vec2(mu, mv) * 300.0), hh = 0.0;
    if (!inAsm && !inOpen) {
      bool isRender = mv < uFOpt.z;
      hh = rough;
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
#ifdef FC_HOLY
      {
        // a church: the photographed stone, in blocks of slightly other tones
        vec3 sn, d = fcPhoto(uSt, uStN, uStM, vec2(mu, mv) + rnd * 9.0, 2.0, sn);
        col = d * fcLin(vec3(0.75, 0.7, 0.61)) * mix(vec3(1.0), tex.rgb / vec3(0.462, 0.427, 0.352), 0.3) * vColor.rgb * (0.85 + 0.3 * fcNoise(vec2(mu, mv) * 0.5 + rnd * 7.0));
        fcN = sn;
      }
#endif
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
        hh = r2 < 0.68 ? rough * 1.6 : rough;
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
    } else if (part == FC_PART_SHUT || (!inOpen && info.r > 0.62 && mk > 0.5)) {
      // an open shutter, in the building's colour
      col = shCol * (tex.rgb / 0.262);
      col *= 0.9 + 0.12 * fcNoise(vec2(mu, mv) * 6.0 + rnd);
      hh = rough * 0.15 + 0.002 * dot(tex.rgb, vec3(0.33)) / 0.262;
    } else if (inOpen && closed) {
      // shutters closed
      float sl = fract(mv / 0.055), px = (abs(fcGX.y) + abs(fcGY.y)) / 0.055, thin = smoothstep(0.2, 0.55, px);
      float slat = 0.8 + 0.28 * smoothstep(0.15, 0.7, sl) - 0.3 * (1.0 - smoothstep(0.13 - px * 0.5, 0.13 + px * 0.5, sl));
      col = shCol * mix(slat, 0.86, thin);
      hh = rough * 0.15 + 0.0016 * smoothstep(0.1, 0.75, sl) * (1.0 - smoothstep(0.75, 1.0, sl)) * (1.0 - thin);
      col *= 1.0 - 0.6 * step(abs(fract(mu / bay) - 0.5) * bay, 0.012);
    } else if (inOpen && info.g > 0.03) {
      // the glass: the shader lights it after the lights (reflections)
      float gv = info.a;
      fcMU = mu;
      fcMV = mv;
      fcGV = gv;
      float kind = fcHash(vec2(fcWid, 5.3)), gk = min(info.g, 1.0);
      // (at its edges, or from far away, a pixel is partly glass, partly frame)
      fcGShade = gk > 0.9 ? min(tex.rgb / 0.216, vec3(1.2)) : vec3(0.85);
      vec3 fcFrame = max(tex.rgb - 0.216 * gk * fcGShade, 0.0) * vColor.rgb;
      glass = gk;
      hh = rough * (1.0 - gk);
      col = fcFrame + 0.012 * gk;
      float bf = 0.15 + 0.75 * fcHash(vec2(fcWid, 8.1));
      // (shop windows: no curtains, now and then the metal shutter down)
      bool shopw = uFOpt.w < 0.4, holy = uFStyle.z > 5.5, hasSh = info.r > 0.75;
      if (shopw) bf = 1.1;
      if (!hasSh && !holy && kind > (shopw ? 0.93 : 0.72) && gv > 1.0 - bf) {
        // roller shutter half down
        float sl = fract(mv / 0.045), thin = smoothstep(0.2, 0.55, (abs(fcGX.y) + abs(fcGY.y)) / 0.045);
        col = fcLin(vec3(0.78, 0.77, 0.74)) * mix(0.82 + 0.2 * smoothstep(0.1, 0.6, sl) * (1.0 - smoothstep(0.88, 1.0, sl)), 0.92, thin);
        col *= 1.0 - 0.4 * smoothstep(0.03, 0.0, gv - (1.0 - bf));
        col = col * gk + fcFrame;
        glass = 0.0;
      } else if (!shopw && !holy && (kind < 0.22 || (kind < 0.38 && gv < 0.55))) {
        // net curtains behind the glass
        vec3 fab = fcLin(kind < 0.12 ? vec3(0.93, 0.92, 0.88) : vec3(0.9, 0.86, 0.78));
        float fold = 0.5 + 0.5 * sin(mu * 26.0 + sin(mv * 3.0) + fcWid);
        float fw = (fcFW * 26.0);
        col = fab * (0.84 + 0.16 * mix(fold, 0.5, smoothstep(0.5, 2.0, fw))) * 0.6;
        col = col * gk + fcFrame;
        fcCurt = 1.0;
      }
    } else {
      // frames, bars, sills, surrounds: in the building's tint, weathered
      col *= vColor.rgb * (0.92 + 0.1 * fcNoise(vec2(mu, mv) * 9.0 + rnd));
      hh = rough * 0.15;
      if (uFOpt.w < 0.4) {
        // painted wood: its grain, the paint gone dull and flaking off
        vec2 p = vec2(mu, mv);
        float wg = 1.0 - smoothstep(0.3, 1.2, fcFW * 60.0);
        float grain = fcNoise(p * vec2(5.0, 95.0) + rnd * 31.0) - 0.5;
        float worn = fcNoise(p * 6.0 + rnd * 19.0) * 0.55 + fcNoise(p * 27.0 + rnd * 7.0) * 0.45;
        vec3 dull = mix(col, vec3(dot(col, vec3(0.33))), 0.25 + 0.3 * r1) * (0.8 + 0.4 * worn) * (1.0 + 0.35 * wg * grain);
        float bare = smoothstep(0.72 - 0.12 * r1, 0.8, worn) * wg;
        col = mix(dull, fcLin(vec3(0.5, 0.45, 0.38)) * (0.85 + 0.5 * grain), bare * 0.75);
        // one shop in nine still shows its trade, a ghost of old letters
        float own = fcHash(vec2(floor(mu / bay) + 5.0, wkey * 51.3 + rnd * 97.1));
        if (own < 0.11) col = mix(col, fcLin(vec3(0.74, 0.7, 0.6)) * (0.75 + 0.4 * worn), mk * 0.62 * (1.0 - smoothstep(0.42, 0.66, worn)));
      }
    }
    if (glass == 0.0 && !inOpen) {
      // the wear of the whole wall: mottled, rising damp at the foot with its
      // tide mark, splashes, the shade and the rain streaks under the eaves
      col *= 0.88 + 0.14 * fcNoise(vec2(mu, mv) * 0.3 + rnd * 40.0) + 0.06 * fcNoise(vec2(mu, mv) * 1.4 + rnd * 17.0);
      float dh = 0.25 + 0.75 * age + 0.2 * (fcNoise(vec2(mu * 0.9, rnd * 30.0)) - 0.5);
      float dk = smoothstep(dh + 0.05, dh - 0.3, mv);
      col *= mix(vec3(1.0), vec3(0.7, 0.72, 0.68), dk * (0.5 + 0.5 * uFOpt.w));
      { float tm = (mv - dh) / 0.035; col *= 1.0 - 0.14 * uFOpt.w * exp(-tm * tm); }
      col *= 1.0 - 0.28 * smoothstep(0.35, 0.0, mv) * (0.6 + 0.4 * fcNoise(vec2(mu, mv) * 8.0));
      float be = eaveRel - mv;
      if (be > -0.05 && gableSide < 0.5) {
        float st = fcNoise(vec2(mu * 6.5, mv * 0.35 + rnd * 9.0));
        col *= 1.0 - (0.08 + 0.25 * age) * smoothstep(1.4, 0.0, be) * smoothstep(0.4, 0.85, st);
        col *= 1.0 - 0.15 * smoothstep(0.7, 0.0, be);
      }
    }
    // the sides of what stands out or lies in: they face another way
    if (H.w >= 16.0) { fcN = normalize(vec3(fcN.x * 0.3, kv.y > 0.0 ? -1.0 : 1.0, fcN.y * 0.3)); hh = 0.0; }
    else if (H.w >= 8.0) { fcN = normalize(vec3(kv.x > 0.0 ? -1.0 : 1.0, fcN.y * 0.3, fcN.x * 0.3)); hh = 0.0; }
    // a rail in front of it
    float lit = pass == 0 ? lA : lB, sky = fcSkyAt(H);
    colAll += share * col;
    nAll += share * fcN;
    fcGlass += share * glass;
    fcH += share * hh;
    // (each thing in this pixel faces the sun its own way)
    sunAll += share * lit * max(dot(fcN, sunL), 0.0);
    skyAll += share * sky;
  }
  fcN = normalize(nAll);
#ifndef FC_SHOP
  fcHole = tO;
  fcDeep = tRec + tHs;
  if (tAny && !closed && !onBalc && mod(floor(tM.w * 0.5), 2.0) > 0.5) {
    // a guard rail in front of a french window, and its shadow behind it
    vec2 px = abs(fcGX) + abs(fcGY) + 1e-4;
    float rl = fcRail(vec2(mu0, mv0) - kv * 0.03, px);
    if (HA.z > -0.01) sunAll *= 1.0 - fcRail(HA.xy + ks * (HA.z + 0.03), px);
    colAll = mix(colAll, vec3(0.022, 0.023, 0.025), rl);
    fcGlass *= 1.0 - rl;
    sunAll = mix(sunAll, max(dot(fcN, sunL), 0.02), rl);
    skyAll = mix(skyAll, 1.0, rl);
  }
#else
  fcDeep = 0.0;
#endif
  sunAll = min(sunAll / max(dot(fcN, sunL), 0.02), 3.0);
  fcPart = cA + (wB > 0.0 ? 40.0 + wB : 0.0) + (closed ? 0.5 : 0.0);
  fcSun = sunAll;
  fcSky = skyAll;
  diffuseColor.rgb *= colAll;
}
`;

// The glass: the room behind it, a photograph laid on the walls, floor and
// ceiling of a box and seen along the ray that goes on through the pane; and
// what the pane mirrors: the houses across the street, the road, the sky.
const v3 = (r, g, b) => `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
const FACADE_GLASS = `
if (fcGlass > 0.0) {
  // (a pane is flat: not the relief of the wall around it)
  vec3 Nw = normalize(inverseTransformDirection(nonPerturbedNormal, viewMatrix));
  vec3 Vw = normalize(inverseTransformDirection(vViewPosition, viewMatrix));
  vec3 Tw = normalize(cross(Nw, vec3(0.0, 1.0, 0.0))); // (along mu)
  float eye = length(vViewPosition), pa = fcFW * 0.7 * max(dot(Nw, Vw), 0.05) / eye; // (angle of a pixel)
  // each pane hangs a little differently, and glass is never quite flat
  vec2 tl = (vec2(fcHash(vec2(fcWid, 2.0)), fcHash(vec2(fcWid, 3.0))) - 0.5) * 0.03
    + (vec2(fcNoise(vec2(fcMU, fcMV) * 1.6 + fcWid), fcNoise(vec2(fcMU, fcMV) * 1.6 + fcWid + 9.0)) - 0.5) * 0.014;
  vec3 Np = normalize(Nw + Tw * tl.x + vec3(0.0, tl.y, 0.0));
  float F = 0.095 + 0.905 * pow(1.0 - clamp(dot(Np, Vw), 0.0, 1.0), 5.0);
  vec3 R = reflect(-Vw, Np);
  // ---- what it mirrors
  const vec3 sunC = ${v3(SUN_COLOR.r * SUN_E, SUN_COLOR.g * SUN_E, SUN_COLOR.b * SUN_E)};
  const vec3 SUN_F = SUN_AT;
  float over = 8.5 + 3.0 * fcHash(vec2(vBld.y * 91.0, 4.0)); // (across the street, m)
  float rz = max(dot(R, Nw), 0.03), t = over / rz, y = fcMV + R.y * t, sh = dot(Nw, SUN_F) / SUN_F.y;
  vec3 mir;
  if (y < 0.0) {
    // the pavement and the road, in the shadow of the houses
    float z = rz * fcMV / max(-R.y, 1e-3);
    float lit = sh < 0.0 ? smoothstep(-0.3, 0.3, z + 7.0 * sh) : smoothstep(-0.3, 0.3, over - z - 7.0 * sh);
    mir = mix(vec3(0.24, 0.23, 0.215), vec3(0.085), smoothstep(1.5, 1.6, z) * smoothstep(over - 1.5, over - 1.6, z)) * (sunC * SUN_F.y * lit + ${v3(SKY_E * 0.88, SKY_E, SKY_E * 1.14)}) * 0.3183;
  } else {
    vec3 up = normalize(vec3(R.x, max(R.y, 0.0), R.z));
    vec3 sky = skyColor(up);
    vec2 cq = up.xz / (up.y + 0.14) * 1.3 + 3.0;
    float cl = smoothstep(0.5, 0.76, fcNoise(cq) * 0.55 + fcNoise(cq * 2.3 + 4.0) * 0.3 + fcNoise(cq * 5.1) * 0.15);
    sky = mix(sky, vec3(0.95, 0.92, 0.87), cl * 0.8 * smoothstep(0.02, 0.2, up.y));
    float lod = max(log2((eye + t) * pa / max(rz, 0.15) * 32.0), 0.0);
    vec4 row = textureLod(uRow, vec2((fcMU + vBld.y * 640.0 + dot(R, Tw) * t) / 64.0, min(y / 16.0, 0.996)), lod);
    float low = 7.0 - over / max(-sh, 0.05); // (the shadow of this side of the street)
    mir = row.rgb * (sunC * max(-dot(Nw, SUN_F), 0.0) * smoothstep(low - 0.3, low + 0.3, y) + ${v3(SKY_E * 0.62, SKY_E * 0.66, SKY_E * 0.7)}) * 0.3183 + sky * (1.0 - row.a);
  }
  {
    // (near its edges, the sides of its own opening)
    vec2 e = vec2(fcMU, fcMV) + vec2(dot(R, Tw), R.y) / rz * fcDeep;
    if (e.x < fcHole.x || e.x > fcHole.z || e.y < fcHole.y || e.y > fcHole.w) mir = vec3(0.1, 0.092, 0.08);
  }
  // the sun itself, where it reaches the pane
  float lit = clamp(reflectedLight.directDiffuse.g / (0.012 * fcGlass * sunC.g * 0.3183 * max(dot(Nw, SUN_F), 0.05)), 0.0, 1.0) * step(fcCurt, 0.5);
  float gs = max(dot(R, SUN_F), 0.0);
  mir += vec3(1.0, 0.9, 0.74) * lit * (pow(gs, 1800.0) * 30.0 + pow(gs, 90.0) * 0.35);
  // ---- the room behind it
  vec3 room = vec3(0.0);
  if (uFStyle.z > 5.5) {
    // leaded glass, nearly black from outside
    vec2 g = vec2(fcMU, fcMV) / vec2(0.15, 0.19), c = floor(g), f = abs(fract(g) - 0.5);
    float h = fcHash(c + 3.0), far = smoothstep(0.02, 0.08, fcFW);
    room = mix(h < 0.3 ? vec3(0.06, 0.012, 0.012) : h < 0.55 ? vec3(0.05, 0.035, 0.012) : h < 0.8 ? vec3(0.014, 0.03, 0.055) : vec3(0.015, 0.036, 0.022), vec3(0.034, 0.027, 0.03), far);
    float lead = mix(smoothstep(0.41, 0.46, max(f.x, f.y)), 0.2, far);
    room *= 1.0 - 0.85 * lead;
    F *= 0.55 * (0.4 + 1.2 * fcHash(c + 11.0)) * (1.0 - lead);
  } else if (fcCurt < 0.5) {
    bool shopw = uFOpt.w < 0.4;
    float bw = uFStyle.z, ht = shopw ? 2.9 : 2.75,  id = floor(fcMU / bw) * 3.1 + vBld.w * 7.0 + floor(fcMV / uFStyle.w) * 1.7;
    vec3 r = vec3(dot(Vw, Tw), -Vw.y, max(dot(Vw, Nw), 0.03));
    vec3 o = vec3(bw - mod(fcMU, bw), clamp(mod(fcMV, uFStyle.w), 0.02, ht - 0.02), 0.0);
    bool flip = fcHash(vec2(id, 8.0)) > 0.5;
    if (flip) { o.x = bw - o.x; r.x = -r.x; }
    vec3 sg = vec3(r.x < 0.0 ? -1.0 : 1.0, r.y < 0.0 ? -1.0 : 1.0, 1.0);
    vec3 tt = (vec3(r.x < 0.0 ? 0.0 : bw, r.y < 0.0 ? 0.0 : ht, 4.5) - o) / (sg * max(abs(r), vec3(1e-3)));
    float d = min(tt.x, min(tt.y, tt.z));
    vec3 h = o + r * d;
    vec2 q; float face, cs;
    if (d == tt.z) { q = vec2(h.x / bw, h.y / ht); face = 0.0; cs = r.z; }
    else if (d == tt.x) { q = vec2(h.z / 4.5, h.y / ht); face = r.x < 0.0 ? 1.0 : 2.0; cs = abs(r.x); }
    else { q = vec2(h.x / bw, h.z / 4.5); face = r.y < 0.0 ? 3.0 : 4.0; cs = abs(r.y); }
    float lod = clamp(log2((eye + d) * pa / max(cs, 0.2) * 75.0), 0.0, 6.0), m = exp2(ceil(lod)) * 0.5 / 256.0;
    q = clamp(q, m, 1.0 - m);
    // (two neighbours never have the same room)
    float nx = floor(fcMU / bw) * 3.0 + floor(fcHash(vec2(vBld.y * 97.0, vBld.w * 13.0)) * 8.0) + floor(fcMV / uFStyle.w);
    float k = (shopw ? mod(nx, 8.0) : 8.0 + mod(nx, 4.0)) * 5.0 + face, kr = floor(k / 8.0);
    room = textureLod(uRooms, vec2(k - kr * 8.0 + q.x, 8.0 - kr - 1.0 + q.y) / 8.0, lod).rgb;
    // (in full daylight a room looks dark: its lamps stay, its colours fade;
    // the light of the street comes in a little way)
    float rl = dot(room, vec3(0.2126, 0.7152, 0.0722));
    room = mix(vec3(rl) * vec3(1.0, 0.97, 0.92), room, 0.62) * (shopw ? 0.105 * (1.0 + 1.6 * rl * rl) : 0.055) * (0.5 + 1.5 * exp(-h.z * 0.8)) * mix(vec3(1.0), fcGShade, 0.4);
  }
  outgoingLight += (room * (1.0 - F) * 0.88 + mir * F) * fcGlass;
}
if (!(dot(outgoingLight, vec3(1.0)) < 1e4)) outgoingLight = vec3(0.12, 0.115, 0.1);
outgoingLight = max(outgoingLight, vec3(0.0));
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
  vec3 nn = T * (fcN.x * sc) + B * (fcN.y * sc) + normal * fcN.z;
  float nl = dot(nn, nn);
  if (nl > 1e-6 && nl < 1e6) normal = nn * inversesqrt(nl);
}
{
  vec2 dH = clamp(vec2(dFdx(fcH), dFdy(fcH)), -0.22 * fcFW, 0.22 * fcFW); // (no bright dots along an edge)
  // (from one thing to another: not a slope)
  dH *= step(abs(dFdx(fcPart)) + abs(dFdy(fcPart)), 0.01);
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
  vec3 nn = abs(det) * normal - grad;
  float nl = dot(nn, nn);
  if (nl > 1e-20 && nl < 1e20) normal = nn * inversesqrt(nl);
}
`;

/** The number the shader gives to a window: under some value it is left out,
 * under another its shutters are closed. c, f: its column and its floor; key
 * and b: the numbers of the wall (out of 4096) and of the building (65536). */
export function windowHash(c, f, key, b) {
  let h = (Math.imul(c, 374761393) + Math.imul(f, 668265263) + Math.imul(key, 1103515245) + Math.imul(b, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2654435761);
  return ((h ^ (h >>> 16)) & 65535) / 65536;
}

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
      uRooms: { value: roomsTex() },
      uRow: arr.row,
      uWin: { value: arr[si].win },
      uWinB: { value: arr[si].more },
      uSkyH: { value: skyH },
      uSkyZ: { value: skyZ },
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = FACADE_VERT_HEAD + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n  vBld = aBld;\n  vFUv = uv;');
      const lv = photoLevel();
      sh.fragmentShader = (lv.two ? '#define FC_TWO\n' : '') + (lv.relief ? '#define FC_RELIEF\n' : '') + `#define FC_NB ${arr[si].NB}\n#define FC_NF ${arr[si].NF}\n#define FC_RAYS ${lv.relief ? 4 : 1}\n#define FC_REC ${name === 'church' ? '0.3' : name === 'shed' ? '0.06' : '0.15'}\n` + (name === 'shop' ? '#define FC_SHOP\n' : name === 'church' ? '#define FC_HOLY\n' : '') + (si === 1 || si === 4 ? '#define FC_ONCE\n' : '') + FACADE_FRAG_HEAD + FACADE_DEPTH + sh.fragmentShader
        .replace('#include <color_fragment>', FACADE_FRAG_BODY)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FACADE_BUMP)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= fcSun;\n  {\n    // (what faces down is lit by the street, and a street is grey)\n    float down = clamp(-inverseTransformDirection(normal, viewMatrix).y, 0.0, 1.0);\n    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(0.3, 0.55, 0.15))) * (0.4 + 0.6 * diffuseColor.rgb / max(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)), 1e-3)), 0.8 * down) * fcSky;\n  }')
        .replace('#include <opaque_fragment>', FACADE_GLASS + '#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => 'facade2-' + name;
    mat.userData.arrays = arr[si];
    return withCloudShadow(mat, 'w' + si);
  });
}
