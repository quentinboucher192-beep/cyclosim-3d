// Real buildings in 3D (IGN BD TOPO, France): each outline is raised to its
// real wall height, with a gable roof (most houses and chalets) or a flat
// roof, painted facades (house, chalet, block of flats, shed, church) and
// the roof colour read on the aerial photo.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';
import { withCloudShadow } from './weather.js';

// ------------------------------------------------------------ textures ---
// One repeating facade per style. u: metres / U_M, v: metres / V_M.
// ('ablock': a mountain apartment block, wooden balconies on every floor)
const STYLES = ['house', 'chalet', 'block', 'shed', 'church', 'shop', 'ablock'];
const U_M = [6.4, 6.4, 6.4, 8, 6, 9.6, 6.4];
const V_M = [6, 9, 12, 6, 12, 3.6, 12];
const SHOP_H = 3.6; // ground floor of shops in town

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function noiseFill(g, w, h, base, amp, rnd, count = 4000) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = Math.round((rnd() - 0.5) * amp);
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
  }
}

function window_(g, x, y, w, h, { frame = '#f4f1ea', shutters = null, sill = true, bars = true } = {}) {
  // glass with the sky reflected, darker at the bottom
  const gr = g.createLinearGradient(x, y, x + w * 0.4, y + h);
  gr.addColorStop(0, '#9fb4c6');
  gr.addColorStop(0.45, '#4d6276');
  gr.addColorStop(1, '#1d2834');
  g.fillStyle = frame;
  g.fillRect(x - 5, y - 5, w + 10, h + 10);
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  if (bars) {
    g.fillStyle = frame;
    g.fillRect(x + w / 2 - 2, y, 4, h);
    g.fillRect(x, y + h * 0.38, w, 3);
  }
  if (sill) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x - 8, y + h + 5, w + 16, 4);
    g.fillStyle = '#e8e4da';
    g.fillRect(x - 8, y + h + 2, w + 16, 5);
  }
  if (shutters) {
    for (const sx of [x - 5 - w * 0.48, x + w + 5]) {
      g.fillStyle = shutters;
      g.fillRect(sx, y - 5, w * 0.48, h + 10);
      g.fillStyle = 'rgba(0,0,0,0.22)';
      for (let k = 1; k < 7; k++) g.fillRect(sx, y - 5 + ((h + 10) * k) / 7, w * 0.48, 2);
    }
  }
  // soft shadow under the lintel
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - 5, y - 5, w + 10, 4);
}

export function paintFacade(style) {
  const rnd = mulberry32(77 + STYLES.indexOf(style) * 13);
  const W = 512, H = 512;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const pxU = W / U_M[STYLES.indexOf(style)], pxV = H / V_M[STYLES.indexOf(style)];
  // canvas y = 0 is the TOP of the wall patch (v = 1); floors counted from the bottom
  const yOf = (m) => H - m * pxV;
  if (style === 'house') {
    noiseFill(g, W, H, '#ece6da', 26, rnd);
    // dirt at the foot of the wall, a plinth
    const gr = g.createLinearGradient(0, yOf(0.9), 0, H);
    gr.addColorStop(0, 'rgba(90,80,60,0)');
    gr.addColorStop(1, 'rgba(90,80,60,0.35)');
    g.fillStyle = gr;
    g.fillRect(0, yOf(0.9), W, H);
    for (let fl = 0; fl < 2; fl++) {
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2 * pxU;
        const ww = 1.05 * pxU, wh = 1.35 * pxV;
        window_(g, cx - ww / 2, yOf(fl * 3 + 0.95 + 1.35), ww, wh, { shutters: fl === 0 && b === 1 ? null : '#7b8f6a' });
      }
    }
    // floor band
    g.fillStyle = 'rgba(0,0,0,0.06)';
    g.fillRect(0, yOf(3.05), W, 6);
  } else if (style === 'chalet') {
    // ground floor: rendered stone; above: larch planks, darkened by the sun
    noiseFill(g, W, H, '#ddd6c8', 30, rnd, 2500);
    const plank = yOf(3);
    g.fillStyle = '#6b4a2e';
    g.fillRect(0, 0, W, plank);
    for (let y = 0; y < plank; y += 0.2 * pxV) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '30,18,8' : '120,86,52'},${0.25 + rnd() * 0.3})`;
      g.fillRect(0, y, W, 2);
      for (let k = 0; k < 6; k++) {
        g.fillStyle = 'rgba(40,24,10,0.25)';
        g.fillRect(rnd() * W, y + 2, 30 + rnd() * 80, 1);
      }
    }
    // balcony with balusters on the first floor
    const by = yOf(3.9);
    g.fillStyle = '#4a321e';
    g.fillRect(0, by, W, 10);
    g.fillRect(0, yOf(3.0) - 4, W, 8);
    for (let x = 4; x < W; x += 0.16 * pxU) {
      g.fillStyle = '#5a3c22';
      g.fillRect(x, by + 10, 0.08 * pxU, yOf(3.0) - by - 12);
    }
    for (let fl = 0; fl < 3; fl++) {
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2 * pxU;
        const ww = (fl === 0 ? 1.0 : 0.95) * pxU, wh = 1.25 * pxV;
        const y = yOf(fl * 3 + 1.0 + 1.25);
        if (fl === 1 && b === 0) {
          // french window onto the balcony
          window_(g, cx - ww / 2, yOf(3.15 + 2.1), ww, 2.1 * pxV, { frame: '#3f2a18', shutters: null, sill: false });
          continue;
        }
        window_(g, cx - ww / 2, y, ww, wh, { frame: fl === 0 ? '#efece4' : '#3f2a18', shutters: fl === 0 ? '#5b3b22' : '#4a2f1b', sill: fl === 0 });
      }
    }
  } else if (style === 'block') {
    noiseFill(g, W, H, '#e2ddd2', 22, rnd, 3000);
    for (let fl = 0; fl < 4; fl++) {
      // balcony slab and railing
      const sy = yOf(fl * 3);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(0, sy - 2, W, 6);
      for (let b = 0; b < 2; b++) {
        const cx = (b + 0.5) * 3.2 * pxU;
        const ww = 1.5 * pxU, wh = 1.45 * pxV;
        window_(g, cx - ww / 2, yOf(fl * 3 + 0.9 + 1.45), ww, wh, { frame: '#d9d7d0', shutters: null });
        if (fl > 0 && b === 0) {
          g.fillStyle = 'rgba(60,64,70,0.55)';
          g.fillRect(cx - ww / 2 - 30, yOf(fl * 3 + 1.0), ww + 60, 0.95 * pxV);
        }
      }
    }
  } else if (style === 'ablock') {
    noiseFill(g, W, H, '#e9e3d7', 20, rnd, 3000);
    for (let fl = 0; fl < 4; fl++) {
      const f0 = fl * 3;
      // french window onto the balcony, and a window with wooden shutters
      const cx0 = 1.6 * pxU, cx1 = 4.8 * pxU;
      window_(g, cx0 - 0.55 * pxU, yOf(f0 + 0.15 + 2.15), 1.1 * pxU, 2.15 * pxV, { frame: '#e4e1da', shutters: '#5b3b22', sill: false });
      window_(g, cx1 - 0.65 * pxU, yOf(f0 + 0.95 + 1.35), 1.3 * pxU, 1.35 * pxV, { frame: '#e4e1da', shutters: '#5b3b22', sill: false });
      // the balcony slab casts a shadow on the wall below
      const sl = yOf(f0 + 0.15);
      const sh = g.createLinearGradient(0, sl, 0, sl + 0.5 * pxV);
      sh.addColorStop(0, 'rgba(0,0,0,0.3)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.fillRect(0, sl, W, 0.5 * pxV);
      // wooden railing: top rail and boards, the full width
      const top = yOf(f0 + 0.15 + 1.0);
      for (let x = 0; x < W; x += 0.15 * pxU) {
        const l = 70 + rnd() * 26;
        g.fillStyle = `rgb(${l},${l * 0.68},${l * 0.4})`;
        g.fillRect(x, top, 0.11 * pxU, sl - top);
        g.fillStyle = 'rgba(20,10,4,0.35)';
        g.fillRect(x + 0.11 * pxU - 2, top, 2, sl - top);
      }
      g.fillStyle = '#4c321c';
      g.fillRect(0, top - 6, W, 9);
      g.fillStyle = '#d8d2c6';
      g.fillRect(0, sl - 2, W, 0.16 * pxV);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(0, sl - 2 + 0.16 * pxV, W, 2);
    }
  } else if (style === 'shed') {
    // metal cladding: vertical ribs
    noiseFill(g, W, H, '#b9bcbc', 14, rnd, 1500);
    for (let x = 0; x < W; x += 0.25 * pxU) {
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x, 0, 3, H);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(x + 4, 0, 2, H);
    }
    const gr = g.createLinearGradient(0, yOf(1.2), 0, H);
    gr.addColorStop(0, 'rgba(70,60,40,0)');
    gr.addColorStop(1, 'rgba(70,60,40,0.4)');
    g.fillStyle = gr;
    g.fillRect(0, yOf(1.2), W, H);
    // a band of high windows
    for (let b = 0; b < 3; b++) {
      g.fillStyle = '#3a4652';
      g.fillRect((b + 0.2) * (W / 3), yOf(4.6), (W / 3) * 0.6, 0.5 * pxV);
    }
  } else if (style === 'shop') {
    // ground floor of a town building: shop windows, a door, the signs
    noiseFill(g, W, H, '#d9d3c6', 20, rnd, 1500);
    const signs = ['#7a1f2b', '#1f4e79', '#2f5d3a', '#3a3a3a', '#8a5a1a', '#5b2a6e'];
    for (let k = 0; k < 3; k++) {
      const x0 = (k / 3) * W + 10, w = W / 3 - 20;
      // sign band
      g.fillStyle = signs[Math.floor(rnd() * signs.length)];
      g.fillRect(x0, yOf(3.25), w, 0.45 * pxV);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      for (let c = 0; c < 6; c++) g.fillRect(x0 + w * 0.18 + c * w * 0.11, yOf(3.12), w * 0.07, 0.2 * pxV);
      // the window: dark glass with the street reflected
      const gy = yOf(2.65), gh = 2.3 * pxV;
      const gr = g.createLinearGradient(x0, gy, x0 + w * 0.6, gy + gh);
      gr.addColorStop(0, '#8ea3b5');
      gr.addColorStop(0.35, '#3c4a58');
      gr.addColorStop(1, '#151b22');
      g.fillStyle = '#2b2f33';
      g.fillRect(x0 - 4, gy - 4, w + 8, gh + 8);
      g.fillStyle = gr;
      g.fillRect(x0, gy, w, gh);
      // things on display, lit inside
      for (let c = 0; c < 7; c++) {
        g.fillStyle = `rgba(${200 + rnd() * 55},${170 + rnd() * 70},${120 + rnd() * 100},0.35)`;
        g.fillRect(x0 + rnd() * (w - 30), gy + gh * (0.45 + rnd() * 0.4), 12 + rnd() * 26, 8 + rnd() * 20);
      }
      // door on one of them
      if (k === 1) {
        g.fillStyle = '#1d2329';
        g.fillRect(x0 + w * 0.38, gy, w * 0.24, gh);
        g.fillStyle = '#c9c4b8';
        g.fillRect(x0 + w * 0.58, gy + gh * 0.5, 4, 12);
      }
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(x0 - 4, gy + gh + 4, w + 8, 5);
    }
  } else {
    // church: stone blocks, tall arched window
    g.fillStyle = '#cfc6b4';
    g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 0.42 * pxV) {
      let x = (Math.floor(y / (0.42 * pxV)) % 2) * 20 - 20;
      while (x < W) {
        const w = (0.6 + rnd() * 0.6) * pxU;
        const t = Math.round(185 + (rnd() - 0.5) * 40);
        g.fillStyle = `rgb(${t},${t - 8},${t - 22})`;
        g.fillRect(x + 1, y + 1, w - 2, 0.42 * pxV - 2);
        x += w;
      }
    }
    const cx = W / 2, ww = 1.1 * pxU, top = yOf(8.5), bot = yOf(3.5);
    g.fillStyle = '#e9e2d2';
    g.beginPath();
    g.moveTo(cx - ww / 2 - 6, bot + 6);
    g.lineTo(cx - ww / 2 - 6, top);
    g.arc(cx, top, ww / 2 + 6, Math.PI, 0);
    g.lineTo(cx + ww / 2 + 6, bot + 6);
    g.fill();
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
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = style === 'chalet' || style === 'church' || style === 'shop' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// Roof: tiles / slates in rows, grey (tinted by the photo colour).
export function paintRoof() {
  const rnd = mulberry32(5);
  const W = 256, H = 256;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  g.fillStyle = '#c8c8c8';
  g.fillRect(0, 0, W, H);
  const rows = 16;
  for (let r = 0; r < rows; r++) {
    const y = (r * H) / rows;
    let x = (r % 2) * 8 - 8;
    while (x < W) {
      const w = 12 + rnd() * 6;
      const t = Math.round(190 + (rnd() - 0.5) * 50);
      g.fillStyle = `rgb(${t},${t},${t})`;
      g.fillRect(x + 1, y + 1, w - 1, H / rows - 1);
      x += w;
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, y + H / rows - 3, W, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function makeBuildingMaterials() {
  const walls = STYLES.map((s) => withCloudShadow(new THREE.MeshLambertMaterial({ map: paintFacade(s), vertexColors: true }), 'w'));
  const roof = withCloudShadow(new THREE.MeshLambertMaterial({ map: paintRoof(), vertexColors: true }), 'r');
  return { walls, roof };
}

export function disposeBuildingMaterials(m) {
  for (const w of m.walls) {
    w.map.dispose();
    w.dispose();
  }
  m.roof.map.dispose();
  m.roof.dispose();
}

// ------------------------------------------------------------ geometry ---
class Builder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
  }
  // triangle facing `nrm` (the winding is fixed to face it)
  tri(a, b, c, nrm, ua, ub, uc, col, colB = col, colC = col) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nrm[0] + cy * nrm[1] + cz * nrm[2] < 0) {
      [b, c] = [c, b];
      [ub, uc] = [uc, ub];
      [colB, colC] = [colC, colB];
    }
    this.p.push(...a, ...b, ...c);
    for (const k of [col, colB, colC]) {
      this.n.push(nrm[0], nrm[1], nrm[2]);
      this.c.push(k.r, k.g, k.b);
    }
    this.uv.push(...ua, ...ub, ...uc);
  }
  // a, b at the bottom, c, d at the top; colTop for c and d (shading)
  quad(a, b, c, d, nrm, ua, ub, uc, ud, col, colTop = col) {
    this.tri(a, b, c, nrm, ua, ub, uc, col, col, colTop);
    this.tri(a, c, d, nrm, ua, uc, ud, col, colTop, colTop);
  }
  geometry() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

function polyArea(pts) {
  let s = 0;
  const m = pts.length / 2;
  for (let i = 0, j = m - 1; i < m; j = i++) s += pts[j * 2] * pts[i * 2 + 1] - pts[i * 2] * pts[j * 2 + 1];
  return s / 2;
}

// Minimum-area oriented rectangle around the outline:
// { cx, cz, ux, uz (long axis), A (half length), B (half width) }
function orientedBox(pts) {
  const m = pts.length / 2;
  let best = null;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    let ux = pts[j * 2] - pts[i * 2], uz = pts[j * 2 + 1] - pts[i * 2 + 1];
    const l = Math.hypot(ux, uz);
    if (l < 0.5) continue;
    ux /= l;
    uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < m; k++) {
      const x = pts[k * 2], z = pts[k * 2 + 1];
      const a = x * ux + z * uz, b = -x * uz + z * ux;
      a0 = Math.min(a0, a);
      a1 = Math.max(a1, a);
      b0 = Math.min(b0, b);
      b1 = Math.max(b1, b);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  // long axis first
  if (b1 - b0 > a1 - a0) {
    [ux, uz] = [-uz, ux];
    [a0, a1, b0, b1] = [b0, b1, -a1, -a0];
  }
  const ac = (a0 + a1) / 2, bc = (b0 + b1) / 2;
  return { area: best.area, ux, uz, cx: ac * ux - bc * uz, cz: ac * uz + bc * ux, A: (a1 - a0) / 2, B: (b1 - b0) / 2 };
}

const tmpCol = new THREE.Color();
const WALL_TINTS = {
  house: ['#ffffff', '#f6ecd8', '#efe0c4', '#f3e6d2', '#e9ddc9', '#f7f1e6', '#eedac0', '#e6d6c6'],
  chalet: ['#ffffff', '#f4ead8', '#efe6d6'],
  block: ['#ffffff', '#efe9dd', '#e7e1d6', '#f2e4cf', '#dcdcd8'],
  shed: ['#ffffff', '#c9cfd3', '#b9c4b2', '#d4c6ae', '#a7b4bf'],
  church: ['#ffffff', '#efe7d8'],
  shop: ['#ffffff'],
  ablock: ['#ffffff', '#f3ead8', '#efe6d4', '#f6efe4'],
};

function styleOf(b, ground, rnd) {
  if (b.use === 'E' || b.nat === 'e') return 4;
  if (b.use === 'A' || b.use === 'I' || b.nat === 'i' || b.nat === 's' || b.nat === 'o') return 3;
  if (b.use === 'X' && b.wall < 5) return 3;
  // the mountains are chalet country, balconies even on the blocks of flats
  if (b.wall >= 11 || b.use === 'C') return ground > 700 && b.use !== 'C' ? 6 : 2;
  if (ground > 700 && rnd() < 0.65) return 1;
  return 0;
}

// Builds the buildings of one terrain tile. `pixels`: the photo of the tile
// (RGBA, P x P over S metres from x0, z0), for the roof colours.
// Returns { group, mask } where mask (Uint8Array S x S, 1 m cells) marks the
// ground taken by buildings (no trees there).
export function buildTileBuildings(list, field, mats, { cx, cz, x0, z0, S, pixels, P, shadows }) {
  const walls = STYLES.map(() => new Builder());
  const roof = new Builder();
  const mask = new Uint8Array(S * S);
  const rnd = mulberry32((Math.floor(x0) * 73856093) ^ (Math.floor(z0) * 19349663));
  const info = {};
  for (const b of list) {
    const m = b.pts.length / 2;
    if (m < 3) continue;
    // outline in tile-local coordinates, counter-clockwise (outward normals)
    let pts = new Float64Array(b.pts.length);
    for (let k = 0; k < m; k++) {
      pts[k * 2] = b.pts[k * 2] - cx;
      pts[k * 2 + 1] = b.pts[k * 2 + 1] - cz;
    }
    const area = polyArea(pts);
    if (Math.abs(area) < 6) continue;
    if (area < 0) {
      const r = new Float64Array(pts.length);
      for (let k = 0; k < m; k++) {
        r[k * 2] = pts[(m - 1 - k) * 2];
        r[k * 2 + 1] = pts[(m - 1 - k) * 2 + 1];
      }
      pts = r;
    }
    // ground under the walls (the buildings never stand on the road)
    let gMin = Infinity, gMax = -Infinity, gSum = 0, dMin = Infinity;
    for (let k = 0; k < m; k++) {
      const h = field.height(pts[k * 2] + cx, pts[k * 2 + 1] + cz, info);
      dMin = Math.min(dMin, info.d);
      gMin = Math.min(gMin, h);
      gMax = Math.max(gMax, h);
      gSum += h;
    }
    // village streets are narrow: a wall may stand right at the verge, but
    // never on the asphalt (GPS tracks can be a few metres off)
    field.height(b.cx, b.cz, info);
    if (dMin < 4.0 || info.d < 4.0) continue;
    const base = gMin - 0.4;
    const wallH = Math.max(2.6, b.wall > 0 ? b.wall : b.use === 'X' ? 3 : 6.5);
    const eave = Math.max(gSum / m + wallH, gMax + 2.3);
    const style = styleOf(b, gSum / m, rnd);
    const tints = WALL_TINTS[STYLES[style]];
    const wallCol = tmpCol.set(tints[Math.floor(rnd() * tints.length)]).clone();
    const footCol = wallCol.clone().multiplyScalar(0.58);
    // shops at the foot of town buildings (more often along the road)
    const shops = (style === 2 || style === 6) && eave - gMin > SHOP_H + 3 && (b.use === 'C' || rnd() < (dMin < 25 ? 0.7 : 0.25));
    const shopCol = tmpCol.setRGB(1, 1, 1).clone();
    // under the eaves, the wall is in the roof's shade
    const topCol = wallCol.clone().multiplyScalar(0.86);
    const Um = U_M[style], Vm = V_M[style];
    // ---- walls
    let u = rnd() * 3;
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05) continue;
      const nrm = [(bz - az) / len, 0, -(bx - ax) / len];
      const u1 = u + len / Um;
      // the foot of the wall is darker (dirt, the ground's shade), then the wall
      const mid = Math.min(eave - 0.3, gMin + 1.6);
      const vb = (base - gMin) / Vm, vm = (mid - gMin) / Vm, ve = (eave - gMin) / Vm;
      if (shops) {
        // shops on the ground floor, the flats above
        const top = gMin + SHOP_H, su = (u * Um) / U_M[5], su1 = su + len / U_M[5];
        walls[5].quad([ax, base, az], [bx, base, bz], [bx, top, bz], [ax, top, az], nrm, [su, (base - gMin) / SHOP_H], [su1, (base - gMin) / SHOP_H], [su1, 1], [su, 1], shopCol, shopCol);
        const v0 = SHOP_H / Vm;
        walls[style].quad([ax, top, az], [bx, top, bz], [bx, eave, bz], [ax, eave, az], nrm, [u, v0], [u1, v0], [u1, ve], [u, ve], wallCol, topCol);
      } else {
        walls[style].quad([ax, base, az], [bx, base, bz], [bx, mid, bz], [ax, mid, az], nrm, [u, vb], [u1, vb], [u1, vm], [u, vm], footCol, wallCol);
        walls[style].quad([ax, mid, az], [bx, mid, bz], [bx, eave, bz], [ax, eave, az], nrm, [u, vm], [u1, vm], [u1, ve], [u, ve], wallCol, topCol);
      }
      u = u1;
    }
    // ---- roof colour from the photo (average under the building)
    const rc = roofColour(b, pixels, P, S, x0, z0, style, rnd);
    // ---- roof shape
    const box = orientedBox(pts);
    const rect = box && Math.abs(area) / box.area > 0.72;
    let rise = b.roof >= 0 ? b.roof : wallH < 12 ? 1.2 + box.B * 0.5 : 0;
    if (style === 1) rise = Math.max(rise, box ? box.B * 0.45 : 2);
    if (box && rect && rise > 0.6 && box.B < 22) {
      gableRoof(roof, walls[style], box, eave, Math.min(rise, box.B * 1.2), style === 1 ? 0.9 : style === 6 ? 0.7 : style === 3 ? 0.25 : 0.45, rc, wallCol, Um, Vm, gMin);
    } else {
      flatRoof(roof, pts, eave, rc);
    }
    // ---- ground taken (trees stay away)
    markMask(mask, S, b.pts, x0, z0);
  }
  const group = new THREE.Group();
  walls.forEach((w, i) => {
    const g = w.geometry();
    if (!g) return;
    const mesh = new THREE.Mesh(g, mats.walls[i]);
    mesh.castShadow = mesh.receiveShadow = !!shadows;
    group.add(mesh);
  });
  const rg = roof.geometry();
  if (rg) {
    const mesh = new THREE.Mesh(rg, mats.roof);
    mesh.castShadow = mesh.receiveShadow = !!shadows;
    group.add(mesh);
  }
  return { group, mask };
}

function roofColour(b, pixels, P, S, x0, z0, style, rnd) {
  const out = new THREE.Color();
  let r = 0, g = 0, bl = 0, n = 0;
  if (pixels) {
    const m = b.pts.length / 2;
    // the centre and points halfway to the corners
    const pts = [[b.cx, b.cz]];
    for (let k = 0; k < m; k++) pts.push([(b.cx + b.pts[k * 2]) / 2, (b.cz + b.pts[k * 2 + 1]) / 2]);
    for (const [x, z] of pts) {
      const px = Math.floor(((x - x0) / S) * P), py = Math.floor(((z - z0) / S) * P);
      if (px < 0 || py < 0 || px >= P || py >= P) continue;
      const o = (py * P + px) * 4;
      r += pixels[o];
      g += pixels[o + 1];
      bl += pixels[o + 2];
      n++;
    }
  }
  if (n) {
    out.setRGB(r / n / 255, g / n / 255, bl / n / 255, THREE.SRGBColorSpace);
    // the photo sees the roof in the sun, with some haze: a little darker,
    // a little more colour; never green (trees over the roof)
    const hsl = {};
    out.getHSL(hsl);
    if (hsl.h > 0.18 && hsl.h < 0.45 && hsl.s > 0.12) hsl.s *= 0.3;
    out.setHSL(hsl.h, Math.min(0.55, hsl.s * 1.2), Math.max(0.12, Math.min(0.62, hsl.l * 0.92)));
  } else {
    const opts = style === 1 || style === 6 ? ['#4a4c50', '#5a5048', '#3e4044'] : ['#8a4a36', '#5c5e62', '#7a5a48', '#4c4e52'];
    out.set(opts[Math.floor(rnd() * opts.length)]);
  }
  return out;
}

function gableRoof(roof, wall, box, eave, rise, over, rc, wallCol, Um, Vm, gMin) {
  const { cx, cz, ux, uz, A, B } = box;
  const vx = -uz, vz = ux; // across the ridge
  const P = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b];
  const slope = rise / B;
  const yEdge = eave - over * slope;
  const ridge = eave + rise;
  const Ao = A + over * 0.6;
  // two slopes
  for (const side of [-1, 1]) {
    const nl = Math.hypot(1, slope);
    const nrm = [(vx * side * slope) / nl, 1 / nl, (vz * side * slope) / nl];
    const len = Math.hypot(B + over, rise + over * slope);
    roof.quad(P(-Ao, side * (B + over), yEdge), P(Ao, side * (B + over), yEdge), P(Ao, 0, ridge), P(-Ao, 0, ridge), nrm, [0, len / 0.5], [(2 * Ao) / 0.6, len / 0.5], [(2 * Ao) / 0.6, 0], [0, 0], rc);
    // fascia under the edge
    roof.quad(P(-Ao, side * (B + over), yEdge - 0.18), P(Ao, side * (B + over), yEdge - 0.18), P(Ao, side * (B + over), yEdge), P(-Ao, side * (B + over), yEdge), [vx * side, 0, vz * side], [0, 0], [1, 0], [1, 0.1], [0, 0.1], tmpCol.setRGB(0.25, 0.2, 0.16));
  }
  // gable ends (wall material)
  for (const end of [-1, 1]) {
    const nrm = [ux * end, 0, uz * end];
    const a = P(end * A, -B, eave), b = P(end * A, B, eave), c = P(end * A, 0, ridge);
    const v0 = (eave - gMin) / Vm, v1 = (ridge - gMin) / Vm;
    wall.tri(a, b, c, nrm, [0, v0], [(2 * B) / Um, v0], [B / Um, v1], wallCol);
    // roof edge seen from below: the overhang
    roof.quad(P(end * Ao, -(B + over), yEdge), P(end * Ao, 0, ridge), P(end * Ao, 0, ridge - 0.25), P(end * Ao, -(B + over), yEdge - 0.25), nrm, [0, 0], [1, 0], [1, 0.1], [0, 0.1], rc);
    roof.quad(P(end * Ao, B + over, yEdge), P(end * Ao, 0, ridge), P(end * Ao, 0, ridge - 0.25), P(end * Ao, B + over, yEdge - 0.25), nrm, [0, 0], [1, 0], [1, 0.1], [0, 0.1], rc);
  }
}

function flatRoof(roof, pts, eave, rc) {
  const m = pts.length / 2;
  const contour = [];
  for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(pts[k * 2], pts[k * 2 + 1]));
  let tris;
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  const up = [0, 1, 0];
  const y = eave + 0.15;
  for (const [a, b, c] of tris) {
    roof.tri([pts[a * 2], y, pts[a * 2 + 1]], [pts[b * 2], y, pts[b * 2 + 1]], [pts[c * 2], y, pts[c * 2 + 1]], up, [pts[a * 2] / 4, pts[a * 2 + 1] / 4], [pts[b * 2] / 4, pts[b * 2 + 1] / 4], [pts[c * 2] / 4, pts[c * 2 + 1] / 4], rc);
  }
  // parapet edge
  for (let k = 0; k < m; k++) {
    const j = (k + 1) % m;
    const ax = pts[k * 2], az = pts[k * 2 + 1], bx = pts[j * 2], bz = pts[j * 2 + 1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const nrm = [(bz - az) / len, 0, -(bx - ax) / len];
    roof.quad([ax, eave - 0.1, az], [bx, eave - 0.1, bz], [bx, y + 0.35, bz], [ax, y + 0.35, az], nrm, [0, 0], [len / 3, 0], [len / 3, 0.1], [0, 0.1], tmpCol.setRGB(0.55, 0.54, 0.52));
  }
}

function markMask(mask, S, pts, x0, z0) {
  const m = pts.length / 2;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let k = 0; k < m; k++) {
    a0 = Math.min(a0, pts[k * 2]);
    a1 = Math.max(a1, pts[k * 2]);
    b0 = Math.min(b0, pts[k * 2 + 1]);
    b1 = Math.max(b1, pts[k * 2 + 1]);
  }
  // the box around the building plus 4 m, and its shadow on the photo
  // (to the north, where the dark ground is not a forest)
  const i0 = Math.max(0, Math.floor(a0 - x0 - 4)), i1 = Math.min(S - 1, Math.ceil(a1 - x0 + 4));
  const j0 = Math.max(0, Math.floor(b0 - z0 - 12)), j1 = Math.min(S - 1, Math.ceil(b1 - z0 + 4));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) mask[j * S + i] = 1;
}
