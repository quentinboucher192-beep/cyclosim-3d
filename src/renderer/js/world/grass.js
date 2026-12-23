// What grows along the road, in 3D: thousands of tufts bending in the wind.
// Grass where the photo shows some (meadows, verges), coloured like it; ferns
// and low plants under the trees; dry tufts on bare soil. None on the road,
// on roofs, on paths nor in the water.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow, withWind } from './weather.js';
import { paint, painting } from './slices.js';

// ---------------------------------------------- the tufts of the meadows ---
// Eight kinds of tufts in one picture, for blades.js: a hundred blades each, as
// they stand (the picture of a cell is so wide and so high, in metres). A tuft
// drawn as one small picture costs the graphics card less than its blades one
// by one, and is dense like a real one. The colour is only told as a factor:
// the ground gives it.
export const TUFTS = [
  { w: 0.46, h: 0.17 }, // a pasture, grazed
  { w: 0.5, h: 0.32 }, // a meadow
  { w: 0.56, h: 0.52 }, // grass in ear
  { w: 0.5, h: 0.4 }, // dry grass
  { w: 0.44, h: 0.17 }, // broad leaves among the grass
  { w: 0.5, h: 0.14 }, // clover and small leaves
  { w: 0.86, h: 0.43 }, // ferns, in the woods
  { w: 0.56, h: 0.13 }, // dead leaves and twigs
];
export const TUFT_GAIN = 3; // (a factor of 3 at most)
const CW = 256, CH = 128, COLS = 2, ROWS = 4, CALM = [1, 0.92, 0.75, 0.55, 0.4, 0.3], LEVELS = CALM.length;
const LIN = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
let tufts = null;

// The pixels of one cell of a picture W x H: f(where, how far down it).
const cell = (k, w, h, f) => {
  const cw = w / COLS, ch = h / ROWS, x0 = (k % COLS) * cw, y0 = ((k / COLS) | 0) * ch;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) f((y0 + y) * w + x0 + x, y / ch);
};

// (painted a little at a time, see paint() in slices.js)
export function tuftAtlas() {
  if (tufts && (tufts.version || tufts.userData.asked === painting.for)) return tufts;
  const t = (tufts = new THREE.DataTexture(null, CW * COLS, CH * ROWS));
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.userData.asked = painting.for;
  paint(paintAtlas(t), 'herbe');
  return t;
}
function* paintAtlas(t) {
  // Its smaller versions are painted too, each time with half as many blades,
  // twice as wide: the plain mean of a hundred thin blades is one smooth flat
  // shape, whatever the distance.
  const levels = [], share = [];
  for (let l = 0; l < LEVELS; l++) {
    const W = (CW * COLS) >> l, H = (CH * ROWS) >> l, src = yield* paintTufts(W, H, l), px = new Uint8Array(W * H * 4);
    for (const k of TUFTS.keys()) {
      yield;
      // each colour as a factor of the mean one of its tuft; past the outline
      // the same colour goes on (no dark border when it is seen small)
      const m = [0, 0, 0, 1e-6];
      cell(k, W, H, (o) => {
        const a = src[o * 4 + 3] / 255;
        for (let q = 0; q < 3; q++) m[q] += LIN[src[o * 4 + q]] * a;
        m[3] += a;
      });
      cell(k, W, H, (o, t) => {
        const a = src[o * 4 + 3] / 255, back = 0.35 + 0.85 * (1 - t);
        // (less contrast in the small ones: far away grass is a soft tone)
        for (let q = 0; q < 3; q++) px[o * 4 + q] = Math.min(255, ((1 + ((LIN[src[o * 4 + q]] / (m[q] / m[3])) * a + back * (1 - a) - 1) * CALM[l]) * 255) / TUFT_GAIN + 0.5);
      });
      // as much of a tuft stays, however small
      const on = (f) => {
        let n = 0;
        cell(k, W, H, (o) => (n += src[o * 4 + 3] * f >= 128 ? 1 : 0));
        return (n * TUFTS.length) / (W * H);
      };
      if (!l) share.push(on(1));
      let lo = 0.4, hi = l ? 6 : 1;
      for (let i = 0; l && i < 9; i++) {
        const f = (lo + hi) / 2;
        if (on(f) < share[k]) lo = f;
        else hi = f;
      }
      cell(k, W, H, (o) => (px[o * 4 + 3] = Math.min(255, src[o * 4 + 3] * hi)));
    }
    levels.push({ data: px, width: W, height: H });
  }
  t.image.data = levels[0].data;
  t.mipmaps = levels;
  t.needsUpdate = true;
}

// The eight tufts, W x H pixels, painted for a picture 2^lev times smaller than
// the first.
function* paintTufts(W, H, lev) {
  const c = document.createElement('canvas'), cw = W / COLS, ch = H / ROWS;
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }), rnd = mulberry32(907);
  const rgb = (a, l) => `rgb(${a.map((v) => Math.max(0, Math.min(255, Math.round(v * l)))).join(',')})`;
  // (which ones are left out, how much wider the others are)
  const step = 2 ** Math.min(4, lev), fat = step, big = step ** 0.72, small = step ** 0.5, keep = (i, k = step) => Math.floor(i / k) !== Math.floor((i - 1) / k);
  for (const [k, { w, h }] of TUFTS.entries()) {
    yield;
    const x0 = (k % COLS) * cw, y0 = ((k / COLS) | 0) * ch, sx = cw / w, sy = ch / h;
    // (x from the middle, y up from the ground, in metres)
    const X = (x) => x0 + cw / 2 + x * sx, Y = (y) => y0 + ch - y * sy;
    g.save();
    g.beginPath();
    g.rect(x0, y0, cw, ch);
    g.clip();
    // a blade: from its root, up and over; dark at the foot, where the others
    // take its light, pale at the tip
    const blade = (x, top, lean, wide, col, l, arch = 0) => {
      const gr = g.createLinearGradient(0, Y(0), 0, Y(top));
      gr.addColorStop(0, rgb(col, l * 0.3));
      gr.addColorStop(0.4, rgb(col, l * 0.72));
      gr.addColorStop(1, rgb(col, l * 1.12));
      g.fillStyle = gr;
      const mx = x + lean * 0.22, my = top * (0.62 + 0.25 * arch), tx = x + lean, ty = top * (1 - 0.45 * arch);
      g.beginPath();
      g.moveTo(X(x - wide / 2), Y(-0.01));
      g.quadraticCurveTo(X(mx - wide * 0.5), Y(my), X(tx), Y(ty));
      g.quadraticCurveTo(X(mx + wide * 0.5), Y(my - Math.min(wide, 0.012) * arch), X(x + wide / 2), Y(-0.01));
      g.fill();
    };
    const leaf = (x, y, a, len, wide, col, l) => {
      g.save();
      g.translate(X(x), Y(y));
      g.scale(sx, -sy);
      g.rotate(a);
      g.fillStyle = rgb(col, l);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(len * 0.4, wide, len, 0);
      g.quadraticCurveTo(len * 0.4, -wide, 0, 0);
      g.fill();
      g.restore();
    };
    const stem = (pts, wide, col, l) => {
      g.strokeStyle = rgb(col, l);
      g.lineWidth = Math.max(0.8, wide * sx);
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
      g.stroke();
    };
    // `n` blades, the ones behind first, higher in the middle of the tuft
    const FRESH = [98, 126, 42], PALE = [142, 148, 58], DRY = [176, 160, 84], DEEP = [76, 108, 36];
    const grass = (n, lo, hi, thin, bend, dry, arch = 0.25, round = 0.55) => {
      for (let i = 0; i < n; i++) {
        const f = i / n, u = rnd() * 2 - 1, side = u * Math.abs(u) ** 0.15, r = rnd();
        const top = h * (lo + (hi - lo) * rnd()) * (1 - round * side * side) * (0.9 + 0.1 * f);
        const col = r < dry ? DRY : r < dry + 0.22 ? PALE : r < 0.8 ? FRESH : DEEP;
        const v = [side * w * 0.4, top, (side * 0.35 + (rnd() - 0.5)) * bend * top, thin * fat * (0.7 + 0.7 * rnd()), col, (0.5 + 0.5 * f) * (0.75 + 0.5 * rnd()), arch * rnd() * 1.6];
        if (keep(i)) blade(...v);
      }
    };
    if (k === 0) grass(150, 0.3, 1, 0.0042, 0.8, 0.1, 0.25, 0.85);
    else if (k === 1) {
      grass(90, 0.3, 0.75, 0.005, 0.7, 0.08, 0.25, 0.75);
      grass(55, 0.6, 1, 0.005, 0.55, 0.06, 0.5, 0.8);
    } else if (k === 2) {
      grass(85, 0.2, 0.55, 0.005, 0.6, 0.12);
      for (let i = 0; i < 22; i++) {
        const x = (rnd() * 2 - 1) * w * 0.36, top = h * (0.62 + 0.34 * rnd()), lean = (rnd() - 0.5) * 0.4 * top, l = 0.75 + 0.45 * rnd();
        if (!keep(i, big)) continue;
        stem([[x, 0], [x + lean * 0.3, top * 0.5], [x + lean, top]], 0.0034 * big, PALE, l * 0.8);
        for (let q = 0; q < 9; q++) {
          const t = q / 9;
          leaf(x + lean * (1 - 0.1 * (1 - t)), top - 0.075 * (1 - t), 1.57 + (q % 2 ? 0.45 : -0.45), 0.017 * (1 - 0.5 * t), 0.0035 * big, [160, 146, 82], l * 0.9);
        }
      }
    } else if (k === 3) {
      grass(48, 0.2, 0.5, 0.005, 0.7, 0.4);
      grass(46, 0.5, 1, 0.0036, 0.7, 0.85, 0.55, 0.75);
    } else if (k === 4) {
      // (dandelions, plantains, docks: low rosettes, half hidden by the grass)
      grass(60, 0.2, 0.7, 0.0036, 0.7, 0.05);
      for (let i = 0; i < 80; i++) {
        const f = i / 80, x = (rnd() * 2 - 1) * w * 0.33, a = 1.57 + (rnd() * 2 - 1) * 1.35, l = (0.4 + 0.6 * f) * (0.8 + 0.4 * rnd()), len = h * (0.35 + 0.55 * rnd()) * (1 - 0.25 * f), q = len * (0.055 + 0.05 * rnd());
        // (in the small versions, a pale leaf would be a bright dot)
        const col = rnd() < 0.15 && !lev ? PALE : i % 3 && lev < 2 ? FRESH : DEEP, c0 = Math.cos(a), s0 = Math.sin(a);
        if (!keep(i, big)) continue;
        // (a stalk, then the blade of the leaf, its tip round and falling over)
        stem([[x, 0], [x + c0 * len * 0.4, s0 * len * 0.45]], 0.0028, col, l * 0.6);
        leaf(x + c0 * len * 0.25, s0 * len * 0.3, a, len * 0.52, q * 1.5 * small, col, l * 0.8);
        leaf(x + c0 * len * 0.45, s0 * len * 0.5, a + (c0 > 0 ? -0.35 : 0.35), len * 0.45, q * 1.7 * small, col, l);
      }
      grass(26, 0.3, 1, 0.0034, 0.8, 0.05);
    } else if (k === 5) {
      grass(70, 0.2, 0.9, 0.0034, 0.9, 0.1, 0.25, 0.8);
      for (let i = 0; i < 230; i++) {
        const f = i / 230, u = rnd() * 2 - 1, x = u * w * 0.44, y = h * (1 - 0.8 * u * u) * (0.02 + 0.78 * rnd() ** 1.25), l = (0.45 + 0.5 * f) * (0.6 + 0.6 * (y / h)) * (0.85 + 0.35 * rnd()), on = keep(i, small);
        for (let q = 0; q < 3; q++) {
          const a = q * 2.1 + rnd() * 0.6, len = 0.01 + 0.006 * rnd(), col = rnd() < 0.12 && !lev ? PALE : i % 4 ? FRESH : DEEP;
          if (on) leaf(x, y, a, len * small, 0.0062 * small, col, l);
        }
      }
    } else if (k === 6) {
      // (fronds that arch out and hang down at their tip, each a narrow feather
      // of leaflets: the ones behind dark and high, the ones in front low)
      const G1 = [100, 138, 46], G2 = [128, 154, 58], G3 = [80, 118, 40];
      for (const [F, high, l0, l1] of [[9, 1, 0.4, 0.62], [9, 0.9, 0.66, 0.98], [6, 0.6, 0.95, 1.2]]) {
        for (let i = 0; i < F; i++) {
          const a = (((i * 4) % F) / (F - 1) - 0.5) * 2 + (rnd() - 0.5) * 0.16, s0 = a < 0 ? -1 : 1, q = Math.min(1, Math.abs(a)), L = h * high * (0.97 - 0.34 * q) * (0.78 + 0.22 * rnd()), out = s0 * w * (0.05 + 0.41 * q) * (0.8 + 0.2 * rnd()), l = l0 + (l1 - l0) * rnd(), col = [G1, G2, G3][i % 3];
          // (up, over, and down again: the more so the farther out)
          const at = (t) => [a * 0.02 + out * t ** 1.2, L * Math.sin(Math.PI * t * (0.54 + 0.32 * q)) ** 0.9];
          stem([0.01, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map(at), 0.0038, G2, l * 0.6);
          for (let t = 0.17, j = 0; t < 0.99; t += 0.041, j++) {
            const [x, y] = at(t), [x2, y2] = at(t + 0.01), dir = Math.atan2(y2 - y, x2 - x), len = 0.008 + 0.054 * Math.min(1, (t - 0.1) * 5) * (1 - t) ** 0.8 * (0.85 + 0.3 * rnd());
            if (!keep(j, big)) continue;
            for (const e of [-1, 1]) leaf(x, y, dir + e * (1.15 - 0.3 * t), len, 0.0098 * big, col, l * (0.55 + 0.6 * t) * (e * s0 > 0 ? 1.15 : 0.8));
          }
        }
      }
    } else {
      const BROWN = [[150, 104, 58], [122, 84, 50], [172, 128, 70], [104, 78, 54]];
      grass(18, 0.5, 1, 0.0034, 1, 0.5);
      for (let i = 0; i < 9; i++) {
        const x = (rnd() * 2 - 1) * w * 0.34, a = (rnd() - 0.5) * 1.1, len = 0.08 + 0.12 * rnd(), l = 0.6 + 0.5 * rnd();
        if (keep(i, big)) stem([[x, 0.004], [x + Math.cos(a) * len, 0.01 + Math.abs(Math.sin(a)) * len * 0.7]], 0.004, [120, 96, 72], l);
      }
      for (let i = 0; i < 105; i++) {
        const f = i / 105, u = rnd() * 2 - 1, x = u * w * 0.44, y = h * 0.5 * (1 - 0.7 * u * u) * rnd() * (1 - 0.4 * f), a = rnd() * 6.28, len = 0.02 + 0.024 * rnd(), q = 0.0075 + 0.005 * rnd(), col = BROWN[(rnd() * 4) | 0], l = (0.45 + 0.55 * f) * (0.7 + (lev ? 0.4 : 0.6) * rnd());
        if (keep(i, big)) leaf(x, y, a, len * small, q * big, col, l);
      }
    }
    g.restore();
  }
  return g.getImageData(0, 0, W, H).data;
}

const TUFT_W = 1.1, TUFT_H = 0.55;
// meadow, tall grass, fern, low leaves: how wide and how high, of the above
const KINDS = [[1, 1], [1, 1.25], [1.35, 1.35], [0.9, 0.8]];

function grassPicture() {
  const t = new THREE.CanvasTexture(document.createElement('canvas'));
  t.version = 0; // (sent once it is painted)
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  paint(paintGrass(t), 'herbe');
  return t;
}
function* paintGrass(t) {
  const W = 256 * KINDS.length, H = 256;
  const c = t.image;
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(11);
  // two variants side by side: fine meadow grass / taller with seed heads
  for (let v = 0; v < 2; v++) {
    const ox = v * 256;
    const n = v ? 70 : 110;
    for (let i = 0; i < n; i++) {
      if (i % 16 === 0) yield;
      const x = ox + 12 + rnd() * 232;
      const h = (v ? 0.55 : 0.4) * H + rnd() * (v ? 0.45 : 0.5) * H;
      const lean = (rnd() - 0.5) * 70;
      const w = 2.2 + rnd() * 2.8;
      const l = 0.75 + rnd() * 0.45;
      // darker at the base, lighter and yellower at the tip
      const gr = g.createLinearGradient(0, H, 0, H - h);
      gr.addColorStop(0, `rgb(${Math.round(70 * l)},${Math.round(86 * l)},${Math.round(52 * l)})`);
      gr.addColorStop(0.6, `rgb(${Math.round(168 * l)},${Math.round(186 * l)},${Math.round(120 * l)})`);
      gr.addColorStop(1, `rgb(${Math.round(222 * l)},${Math.round(226 * l)},${Math.round(160 * l)})`);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x - w, H);
      g.quadraticCurveTo(x + lean * 0.25 - w * 0.5, H - h * 0.55, x + lean, H - h);
      g.quadraticCurveTo(x + lean * 0.25 + w * 0.5, H - h * 0.55, x + w, H);
      g.closePath();
      g.fill();
      if (v && rnd() < 0.25) {
        // seed head
        g.fillStyle = `rgba(${Math.round(205 * l)},${Math.round(190 * l)},${Math.round(130 * l)},0.95)`;
        g.beginPath();
        g.ellipse(x + lean, H - h + 6, 2.6, 9, Math.atan2(lean, h) * 0.8, 0, Math.PI * 2);
        g.fill();
      }
    }
    // a few flowers in the meadow
    if (!v)
      for (let i = 0; i < 9; i++) {
        const x = ox + 20 + rnd() * 216, y = H - (0.35 + rnd() * 0.45) * H;
        g.fillStyle = ['#f4f1e6', '#f2d24a', '#d9c7f0', '#ffffff'][i % 4];
        g.beginPath();
        g.arc(x, y, 3 + rnd() * 2, 0, Math.PI * 2);
        g.fill();
      }
  }
  // a fern: fronds arching out from the middle, their leaflets shorter and
  // shorter to the tip
  const leaf = (x, y, a, len, w, l) => {
    g.fillStyle = `rgb(${Math.round(150 * l)},${Math.round(186 * l)},${Math.round(96 * l)})`;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.45, -w, len, 0);
    g.quadraticCurveTo(len * 0.45, w, 0, 0);
    g.fill();
    g.restore();
  };
  const FRONDS = 11;
  for (let i = 0; i < FRONDS; i++) {
    yield;
    const a = (((i * 5) % FRONDS) / (FRONDS - 1) - 0.5) * 2, x0 = 2 * 256 + 128 + a * 12, L = H * (0.66 + 0.24 * rnd()), out = a * (74 + 26 * rnd()), tone = 0.66 + 0.4 * rnd();
    const at = (t) => [x0 + out * t ** 1.35, H - L * Math.sin(t * 1.5708 * (1 + 0.42 * Math.abs(a)))];
    for (let t = 0.1; t < 1; t += 0.036) {
      const [x, y] = at(t), [x2, y2] = at(t + 0.02), dir = Math.atan2(y2 - y, x2 - x), len = 3 + 21 * Math.min(1, t * 4) * (1 - t) ** 0.75;
      for (const s of [-1, 1]) leaf(x, y, dir + s * 1.12, len, 2.4 + len * 0.07, tone * (0.6 + 0.5 * t));
    }
    g.strokeStyle = `rgb(${Math.round(120 * tone)},${Math.round(128 * tone)},${Math.round(70 * tone)})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(...at(0));
    for (let t = 0.1; t <= 1; t += 0.1) g.lineTo(...at(t));
    g.stroke();
  }
  // low plants: small leaves on thin stems
  for (let i = 0; i < 34; i++) {
    if (i % 6 === 0) yield;
    const x0 = 3 * 256 + 22 + rnd() * 212, h = (0.3 + 0.62 * rnd()) * H * (1 - 0.35 * Math.abs((x0 - 3 * 256 - 128) / 110)), lean = (rnd() - 0.5) * 50, tone = 0.62 + 0.45 * rnd();
    const at = (t) => [x0 + lean * t * t, H - h * t];
    g.strokeStyle = `rgb(${Math.round(112 * tone)},${Math.round(98 * tone)},${Math.round(66 * tone)})`;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(...at(0));
    g.lineTo(...at(0.5));
    g.lineTo(...at(1));
    g.stroke();
    for (let k = 0, t = 0.18; t <= 1.001; t += 14 / h, k++) {
      const [x, y] = at(Math.min(1, t));
      leaf(x, y, (k % 2 ? -0.5 : 3.64) + (rnd() - 0.5) * 0.9, 13 + 7 * rnd(), 5 + 2 * rnd(), tone * (0.7 + 0.45 * t));
    }
  }
  t.needsUpdate = true;
}

function tuftGeometry(variant) {
  const pos = [], uv = [], nor = [], idx = [];
  const u0 = variant / KINDS.length, u1 = (variant + 1) / KINDS.length, [wide, high] = KINDS[variant];
  for (let q = 0; q < 3; q++) {
    const a = (q * Math.PI) / 3;
    const dx = (Math.cos(a) * TUFT_W * wide) / 2, dz = (Math.sin(a) * TUFT_W * wide) / 2;
    const b = pos.length / 3;
    const h = TUFT_H * high;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, h, dz, -dx, h, -dz);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    for (let k = 0; k < 4; k++) nor.push(0, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function makeGrass(antialias) {
  const map = grassPicture();
  const material = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: !!antialias });
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
  };
  material.customProgramCacheKey = () => 'grass-up';
  withCloudShadow(withWind(material, TUFT_H, 0.16, 2.3, 'g', { sheen: 0.18 }), 'g');
  return { map, material, geos: KINDS.map((_, v) => tuftGeometry(v)) };
}

export function disposeGrass(g) {
  g.map.dispose();
  g.material.dispose();
  g.geos.forEach((x) => x.dispose());
}

// Is this photo pixel grass? (green or yellow-green, not dark forest, not
// grey road / roof, not water)
function grassy(r, g, b) {
  const l = (r + g + b) / 3;
  if (l < 55 || l > 200) return 0;
  if (b > g + 6) return 0;
  if (g < r * 0.88) return 0; // bare soil, gravel, roofs
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
  if (sat < 0.09) return 0; // grey
  // (a mown hay field, straw-coloured, is grass too: short and even)
  return Math.min(1, 0.3 + (sat - 0.09) * 5) * (l < 75 ? (l - 55) / 20 : 1);
}

// Tufts on one terrain tile, after what the photo shows, within `far` metres
// of the road. Returns InstancedMesh list (added to the tile group).
export function buildTileGrass(G, field, t, pixels, P, { density = 1, far = 30, roadHalf = 3.2, shadows = false } = {}) {
  const S = 250;
  const { x0, z0, cx, cz } = t;
  const route = field.route;
  const rnd = mulberry32((t.i * 92837111) ^ (t.j * 689287499) ^ 0x2545f491);
  const lists = KINDS.map(() => []), cols = KINDS.map(() => []), geo = field.geo;
  const info = {};
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  const near = roadHalf + 0.9;
  // sown along the road: ~18 tufts per metre and per side, dense on the
  // verge and thinning out toward the fields
  const perPoint = Math.max(1, Math.round(18 * route.ds * density));
  for (let i = 0; i < route.n; i++) {
    const rx = route.x[i], rz = route.z[i];
    if (rx < x0 - 2 || rx >= x0 + S + 2 || rz < z0 - 2 || rz >= z0 + S + 2) continue;
    const nx = -route.tz[i], nz = route.tx[i];
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < perPoint; k++) {
        const u = rnd();
        const off = near + (far - near) * u ** 1.7;
        const al = (rnd() - 0.5) * route.ds;
        const x = rx + nx * off * side + route.tx[i] * al, z = rz + nz * off * side + route.tz[i] * al;
        const r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd();
        const h = field.height(x, z, info);
        if (info.d < near) continue; // another stretch of road
        let pr = 110, pg = 130, pb = 70, wood = false, bare = false;
        if (pixels) {
          const px = Math.max(0, Math.min(P - 1, ((x - x0) / S) * P)) | 0, py = Math.max(0, Math.min(P - 1, ((z - z0) / S) * P)) | 0;
          const o = (py * P + px) * 4;
          pr = pixels[o];
          pg = pixels[o + 1];
          pb = pixels[o + 2];
          const l = (pr + pg + pb) / 3, hi = Math.max(pr, pg, pb), sat = (hi - Math.min(pr, pg, pb)) / Math.max(1, hi);
          wood = l < 64; // (the shade of the trees: what grows under them)
          bare = !wood && grassy(pr, pg, pb) < 0.25;
          // (grey: rock, gravel, asphalt)
          if (r2 > (wood ? 0.66 : bare ? (sat < 0.09 ? 0.04 : 0.3) : Math.max(0.35, grassy(pr, pg, pb)))) continue;
        }
        if (geo && geo.waterAt(x, z) > 0.05) continue;
        const bi = Math.floor(z - z0), bj = Math.floor(x - x0);
        if (t.bmask && bi >= 0 && bj >= 0 && bi < S && bj < S && t.bmask[bi * S + bj]) continue;
        const v = wood ? (r3 < 0.36 ? 2 : r3 < 0.78 ? 3 : 0) : r3 < 0.72 ? 0 : 1;
        // straw-coloured (mown) or green (growing): short or tall tufts
        const mown = !wood && (pg <= pr * 1.02 || (pg - Math.min(pr, pb)) / Math.max(1, pg) < 0.2);
        const sc = (0.7 + r4 * 0.7) * (mown ? 0.6 : 1);
        q.setFromAxisAngle(up, r5 * Math.PI);
        s.set(sc, sc * (0.8 + r6 * 0.5), sc);
        p.set(x - cx, h + (t.lift ? t.lift(x, z) : 0) - 0.06, z - cz);
        m.compose(p, q, s);
        lists[v].push(m.clone());
        // the blades take the colour of the photo under them (the texture is
        // painted light: this tint brings it to the meadow's own green)
        if (wood) {
          // (that photo shows the top of the trees)
          const k = 0.6 + 0.6 * rnd(), dry = rnd() < 0.14 ? 0.8 : 0.35 * rnd() ** 2;
          col.setRGB((v === 2 ? 0.14 : 0.115) * k * (1 + dry * 0.9), (v === 2 ? 0.205 : 0.155) * k * (1 - dry * 0.25), (v === 2 ? 0.066 : 0.062) * k);
        } else {
          col.setRGB(pr / 255, pg / 255, pb / 255, THREE.SRGBColorSpace);
          // (no blue grass in the shade)
          if (col.b > col.r * 0.75) col.b = col.r * 0.75;
          col.multiplyScalar(1.25 + rnd() * 0.25);
        }
        cols[v].push(col.clone());
      }
    }
  }
  const out = [];
  lists.forEach((list, v) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(G.geos[v], G.material, list.length);
    list.forEach((mm, i) => {
      im.setMatrixAt(i, mm);
      im.setColorAt(i, cols[v][i]);
    });
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor.needsUpdate = true;
    im.castShadow = false;
    im.receiveShadow = !!shadows;
    im.computeBoundingSphere();
    out.push(im);
  });
  return out;
}
