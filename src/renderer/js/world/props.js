// The start and finish arches with their crowd barriers, and the signs of the
// kilometres: one object for each arch and each sign (every post, bar and text
// used to be drawn on its own: 25 in each picture), all their colours and texts
// in a single picture.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF } from './terrain.js';
import { widerAt } from './lanes.js';
import { walkLevels } from './pavement.js';
import { ROAD_SURFACE, ROAD_VERGE } from './road.js';
import { mulberry32 } from './noise.js';
import { shapeOnceSent } from './sent.js';
import { atOnce } from './slices.js';
import { nearSignal, signalsJob } from './signals.js';

const COLORS = { post: '#20242c', metal: '#b8bdc4', ballast: '#6d6e6a', barrier: '#a9aeb4', stone: '#e4e2d8', cap: '#cf9d1f' };
const SIGN_SEEN = 1500, LINE_SEEN = 300; // (m) further away they are smaller than a pixel

// ----------------------------------------------------------- the picture ---
// Rows of cells, each painted in its place, with a margin around it.
const WIDTH = 1024, PAD = 8;
class Sheet {
  constructor() {
    this.cells = [];
  }

  // paint(g, w, h): on a cell whose corner is at (0, 0)
  add(w, h, paint) {
    const c = { w, h, paint };
    this.cells.push(c);
    return c;
  }

  color(c) {
    return this.add(16, 16, (g) => {
      g.fillStyle = c;
      g.fillRect(-PAD, -PAD, 16 + 2 * PAD, 16 + 2 * PAD);
    });
  }

  // The blocks at the foot of the arches: concrete, cast between planks.
  concrete(c) {
    return this.add(192, 192, (g, w, h) => {
      const rnd = mulberry32(21);
      g.fillStyle = c;
      g.fillRect(-PAD, -PAD, w + 2 * PAD, h + 2 * PAD);
      for (let i = 0; i < 40; i++) {
        const x = rnd() * w, y = rnd() * h, r = 14 + 46 * rnd(), f = g.createRadialGradient(x, y, 0, x, y, r), t = rnd() < 0.5 ? '40,40,36' : '196,192,180';
        f.addColorStop(0, `rgba(${t},${0.06 + 0.12 * rnd()})`);
        f.addColorStop(1, `rgba(${t},0)`);
        g.fillStyle = f;
        g.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = `rgba(${rnd() < 0.55 ? '34,34,31' : '214,210,198'},${0.05 + 0.2 * rnd()})`;
        g.fillRect(rnd() * w, rnd() * h, 1 + rnd(), 1 + rnd());
      }
      // (the marks of the planks, the bubbles of the air)
      for (const y of [0.24, 0.49, 0.75]) {
        g.fillStyle = 'rgba(30,30,27,0.4)';
        g.fillRect(0, y * h, w, 1.6);
        g.fillStyle = 'rgba(222,218,206,0.3)';
        g.fillRect(0, y * h + 1.6, w, 1.2);
      }
      for (let i = 0; i < 70; i++) {
        const x = rnd() * w, y = rnd() * h, r = 0.8 + 1.8 * rnd() * rnd();
        g.fillStyle = 'rgba(26,26,24,0.62)';
        g.beginPath();
        g.ellipse(x, y, r * 1.2, r, 0, 0, 7);
        g.fill();
      }
      // (worn edges, earth at its foot)
      for (const [x, y, a, b] of [[0, 0, w, 3], [0, 0, 3, h], [w - 3, 0, 3, h]]) {
        g.fillStyle = 'rgba(206,202,188,0.34)';
        g.fillRect(x, y, a, b);
      }
      const f = g.createLinearGradient(0, 0.45 * h, 0, h);
      f.addColorStop(0, 'rgba(62,54,38,0)');
      f.addColorStop(1, 'rgba(62,54,38,0.72)');
      g.fillStyle = f;
      g.fillRect(-PAD, 0, w + 2 * PAD, h + PAD);
    });
  }

  // A galvanised tube, from one end to the other: the spots of the zinc, dull
  // where it is welded.
  zinc(c, k) {
    return this.add(32, 128, (g, w, h) => {
      const rnd = mulberry32(22 + k);
      g.fillStyle = c;
      g.fillRect(-PAD, -PAD, w + 2 * PAD, h + 2 * PAD);
      for (let i = 0; i < 420; i++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '92,96,102' : '232,236,240'},${0.05 + 0.09 * rnd()})`;
        g.fillRect(rnd() * w - 3, rnd() * h, 2 + 5 * rnd(), 1 + 3 * rnd());
      }
      for (const [a, b] of [[0, 1], [h, -1]]) for (let y = 0; y < 14; y++) {
        g.fillStyle = `rgba(66,58,48,${0.42 * (1 - y / 14) ** 2})`;
        g.fillRect(-PAD, a + b * y - (b < 0 ? 1 : 0), w + 2 * PAD, 1);
      }
    });
  }

  text(label, { w = WIDTH - 2 * PAD, h = 192, bg, fg = '#ffffff', font = 'bold 110px "Segoe UI", Arial', on = null }) {
    return this.add(w, h, (g) => {
      g.fillStyle = bg;
      g.fillRect(-PAD, -PAD, w + 2 * PAD, h + 2 * PAD);
      if (on) on(g, w, h);
      g.fillStyle = fg;
      g.font = font;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, w / 2, h / 2);
    });
  }

  *done() {
    let x = 0, y = 0, row = 0;
    for (const c of this.cells) {
      if (x + c.w + 2 * PAD > WIDTH) {
        x = 0;
        y += row;
        row = 0;
      }
      c.x = x + PAD;
      c.y = y + PAD;
      x += c.w + 2 * PAD;
      row = Math.max(row, c.h + 2 * PAD);
    }
    const can = document.createElement('canvas'), g = can.getContext('2d');
    can.width = WIDTH;
    can.height = this.height = y + row;
    for (const c of this.cells) {
      yield;
      g.save();
      g.translate(c.x, c.y);
      g.beginPath();
      g.rect(-PAD, -PAD, c.w + 2 * PAD, c.h + 2 * PAD);
      g.clip();
      c.paint(g, c.w, c.h);
      g.restore();
    }
    const t = (this.map = new THREE.CanvasTexture(can));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  // The points of `geo` (from the point `a` to the point `b`) show this cell:
  // all of it, or its middle for a plain colour.
  put(geo, c, a = 0, b = geo.attributes.position.count) {
    const U = geo.attributes.uv, plain = c.w === 16;
    for (let i = a; i < b; i++) {
      const u = plain ? 0.5 : U.getX(i), v = plain ? 0.5 : U.getY(i);
      U.setXY(i, (c.x + u * c.w) / WIDTH, 1 - (c.y + (1 - v) * c.h) / this.height);
    }
    return geo;
  }
}

// What the years do to a plain colour: broad stains, then grains, light and
// dark (n: how many for each 100 points).
function worn(g, w, h, rnd, stains, n, deep = 0.11) {
  for (let i = 0; i < stains; i++) {
    const x = rnd() * w, y = rnd() * h, r = (0.12 + 0.3 * rnd()) * w, f = g.createRadialGradient(x, y, 0, x, y, r), c = rnd() < 0.6 ? '92,88,76' : '255,253,244';
    f.addColorStop(0, `rgba(${c},${0.08 + 0.13 * rnd()})`);
    f.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = f;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = (w * h * n) / 100; i > 0; i--) {
    g.fillStyle = `rgba(${rnd() < 0.62 ? '60,57,50' : '255,255,250'},${deep * (0.3 + 0.7 * rnd())})`;
    g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.6, 1 + rnd() * 1.4);
  }
}
// Where the paint has gone: the grey stone, a dark edge above, a light one below.
function chip(g, x, y, r, rnd) {
  const p = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * 2 * Math.PI, d = r * (0.5 + 0.7 * rnd());
    p.push([x + 1.25 * d * Math.cos(a), y + d * Math.sin(a)]);
  }
  for (const [dy, c] of [[1, 'rgba(255,255,250,0.55)'], [-0.8, 'rgba(58,54,46,0.75)'], [0, '#9b968a']]) {
    g.fillStyle = c;
    g.beginPath();
    p.forEach(([a, b]) => g.lineTo(a, b + dy));
    g.fill();
  }
}
// The stone of a kilometre, from its head down: 0.56 m by 1.1 m, the ground
// 0.72 m under the head. One picture for all of them.
const KM = { w: 160, h: 314, m: 1.1 };
let kmStone = null;
function stone() {
  if (kmStone) return kmStone;
  const { w, h } = KM, can = document.createElement('canvas'), g = can.getContext('2d'), rnd = mulberry32(11), at = (m) => (m / KM.m) * h;
  can.width = w;
  can.height = h;
  g.fillStyle = '#dad6c9';
  g.fillRect(0, 0, w, h);
  worn(g, w, h, rnd, 26, 20);
  // (the rain runs down from the head, and splashes the earth up at the foot)
  for (let i = 0; i < 16; i++) {
    const x = rnd() * w, l = at(0.1 + 0.4 * rnd() * rnd()), f = g.createLinearGradient(0, 0, 0, l);
    f.addColorStop(0, `rgba(84,80,66,${0.1 + 0.2 * rnd()})`);
    f.addColorStop(1, 'rgba(84,80,66,0)');
    g.fillStyle = f;
    g.fillRect(x, 0, 1 + 3 * rnd(), l);
  }
  const f = g.createLinearGradient(0, at(0.38), 0, at(0.74));
  f.addColorStop(0, 'rgba(96,88,66,0)');
  f.addColorStop(0.6, 'rgba(96,88,66,0.2)');
  f.addColorStop(1, 'rgba(78,74,50,0.62)');
  g.fillStyle = f;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 520; i++) {
    const up = rnd() * rnd();
    g.fillStyle = `rgba(${rnd() < 0.5 ? '82,72,52' : '74,80,48'},${0.5 * (1 - up)})`;
    g.fillRect(rnd() * w, at(0.74 - 0.4 * up), 1 + 2 * rnd(), 1 + 2 * rnd());
  }
  for (const [x, y, r] of [[0.03, 0.09, 5], [0.98, 0.3, 6], [0.02, 0.47, 7], [0.97, 0.56, 4], [0.36, 0.55, 3], [0.8, 0.08, 2.6], [0.6, 0.62, 4]]) chip(g, x * w, at(y), r, rnd);
  // (its edges are rounded, its head lies on it)
  for (const [x, a] of [[0, 0.3], [1.5, 0.16], [w - 1.5, 0.3], [w - 3, 0.16]]) {
    g.fillStyle = `rgba(70,66,56,${a})`;
    g.fillRect(x, 0, 1.5, h);
  }
  for (let y = 0; y < 5; y++) {
    g.fillStyle = `rgba(66,62,50,${0.42 * (1 - y / 5)})`;
    g.fillRect(0, y, w, 1);
  }
  return (kmStone = can);
}
function paintStone(g, w, h) {
  g.drawImage(stone(), -PAD, -PAD, w + 2 * PAD, h + 2 * PAD);
  g.drawImage(stone(), 0, 0);
}
// (its number is painted on the stone itself: that part of its picture, larger)
function onStone(g, w, h) {
  const a = KM.w / 0.56, b = KM.h / KM.m;
  g.drawImage(stone(), 0.02 * a, 0.12 * b, 0.52 * a, 0.26 * b, 0, 0, w, h);
}
// Its head: the yellow paint, worn.
function paintHead(g, w, h) {
  const rnd = mulberry32(12);
  g.fillStyle = COLORS.cap;
  g.fillRect(-PAD, -PAD, w + 2 * PAD, h + 2 * PAD);
  worn(g, w, h, rnd, 22, 14, 0.11);
  for (let i = 0; i < 9; i++) chip(g, rnd() * w, rnd() * h, 1.2 + 2.6 * rnd() * rnd(), rnd);
}

// A painted line across the road: the start (white) or the finish (chequered).
function paintLine(g, finish) {
  g.fillStyle = '#efefe9';
  g.fillRect(-PAD, -PAD, 512 + 2 * PAD, 64 + 2 * PAD);
  if (finish) {
    g.fillStyle = '#16181b';
    for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) g.fillRect(i * 16, j * 16, 16, 16);
  }
  // worn paint
  const rnd = mulberry32(finish ? 3 : 4);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(80,82,85,${0.15 + rnd() * 0.35})`;
    g.fillRect(rnd() * 512, rnd() * 64, 1 + rnd() * 3, 1 + rnd() * 2);
  }
}

// ------------------------------------------------------------ the shapes ---
// The picture of the stone hangs from its head, as large on a tall one.
function fromHead(g, high) {
  const U = g.attributes.uv, k = Math.min(1, high / KM.m);
  for (let i = 0; i < U.count; i++) U.setY(i, 1 - (1 - U.getY(i)) * k);
  return g;
}
// A tube between two points (for the trusses and barriers).
function tube(a, b, r, sides = 6) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// A square aluminium truss along +y (4 chords, zigzag braces on each face).
function trussGeometry(len, w = 0.38) {
  const h = w / 2, parts = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
  for (const [x, z] of corners) parts.push(tube(V(x, 0, z), V(x, len, z), 0.028, 8));
  const n = Math.max(1, Math.round(len / w));
  const st = len / n;
  for (let f = 0; f < 4; f++) {
    const [x0, z0] = corners[f], [x1, z1] = corners[(f + 1) % 4];
    for (let k = 0; k < n; k++) {
      const flip = k % 2;
      parts.push(tube(V(flip ? x1 : x0, k * st, flip ? z1 : z0), V(flip ? x0 : x1, (k + 1) * st, flip ? z0 : z1), 0.012, 5));
    }
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

// Crowd barrier ("barrière Vauban"), 2.2 m, its feet at y = 0, along +x.
function barrierGeometry() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const L = 2.2, H = 1.1, parts = [];
  parts.push(tube(V(-L / 2, 0.12, 0), V(L / 2, 0.12, 0), 0.02));
  parts.push(tube(V(-L / 2, H, 0), V(L / 2, H, 0), 0.02));
  for (const x of [-L / 2, L / 2]) {
    parts.push(tube(V(x, 0, 0), V(x, H, 0), 0.02));
    // the flat feet
    parts.push(tube(V(x, 0.02, -0.32), V(x, 0.02, 0.32), 0.022));
  }
  for (let k = 1; k < 14; k++) {
    const x = -L / 2 + (k * L) / 14;
    parts.push(tube(V(x, 0.12, 0), V(x, H, 0), 0.009, 4));
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/**
 * Start / finish arches, crowd barriers, km signs.
 * @param {Function} groundAt (x, z) -> height of the ground (the arches stand on it)
 */
export const buildProps = (...a) => atOnce(propsJob(...a));
// (a job, see slices.js)
export function* propsJob(scene, path, groundAt = null) {
  const group = new THREE.Group(), sheet = new Sheet(), arches = [], signs = [];
  const paint = Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k, k === 'ballast' ? sheet.concrete(c) : k === 'metal' ? sheet.zinc(c, 0) : k === 'barrier' ? sheet.zinc(c, 1) : sheet.color(c)]));
  const ground = (x, z, fallback) => {
    const h = groundAt ? groundAt(x, z) : NaN;
    return Number.isFinite(h) ? h : fallback;
  };
  // ---- what there is
  const arch = (s, label, bg, finish) => arches.push({ s, text: sheet.text(label, { bg }), line: sheet.add(512, 64, (g) => paintLine(g, finish)), finish });
  arch(0.5, path.mode === 'outback' ? 'DÉPART · DEMI-TOUR' : 'DÉPART', '#e8501b', false);
  if (path.legs); // (a session: no line to cross, no kilometres to count)
  else if (!path.infinite && path.mode !== 'outback' && !(path.mode === 'loop' && !path.teleports)) {
    arch(path.cycleLength - 0.5, 'ARRIVÉE', '#1f8f5a', true);
  } else if (path.mode === 'loop' && path.teleports) {
    arch(path.cycleLength - 0.5, 'FIN DE BOUCLE', '#1f8f5a', true);
  }
  if (path.mode === 'outback') arch(path.legLength - 1, 'DEMI-TOUR', '#2563eb', false);
  // km signs along the first cycle, on the right-hand side
  if (!path.legs) Object.assign(paint, { stone: sheet.add(KM.w, KM.h, paintStone), cap: sheet.add(120, 120, paintHead) });
  const MOST = 400, step = path.cycleLength / 1000 > MOST ? 5000 : 1000;
  const count = Math.min(MOST, Math.ceil((path.cycleLength - 50) / step) - 1), k = count > 60 ? 0.5 : 1;
  for (let s = step; !path.legs && s < path.cycleLength - 50 && signs.length < MOST; s += step) {
    signs.push({ s, text: sheet.text(`${Math.round(s / 1000)} km`, { w: 238 * k, h: 119 * k, bg: COLORS.stone, on: onStone, fg: '#1d2430', font: `bold ${Math.round(60 * k)}px "Segoe UI", Arial` }) });
  }

  // ---- one material for all of it (and one for the lines on the road)
  yield;
  const map = yield* sheet.done(), mat = new THREE.MeshLambertMaterial({ map }), lineMat = new THREE.MeshLambertMaterial({ map, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const m4 = new THREE.Matrix4(), seen = [];
  const add = (parts, material, p, turn, far) => {
    const g = parts.length > 1 ? mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x))) : parts[0];
    g.computeBoundingSphere();
    shapeOnceSent(g);
    const m = new THREE.Mesh(g, material);
    m.position.set(p.x, p.y, p.z);
    m.rotation.y = turn;
    m.receiveShadow = true;
    m.updateMatrix();
    m.matrixAutoUpdate = false;
    group.add(m);
    if (far) seen.push({ m, x: p.x, z: p.z, far });
    return m;
  };

  const vauban = barrierGeometry(), feet = [];
  for (const { s, text, line, finish } of arches) {
    yield;
    const p = path.sample(s, {}), turn = Math.atan2(p.tx, p.tz), parts = [];
    const rx = -p.tz, rz = p.tx, span = ROAD_HALF + ROAD_VERGE + 0.75, top = 6.4;
    for (const side of [-1, 1]) {
      yield;
      // the foot: a ballast block sitting on the ground, whatever its slope
      const wx = p.x + rx * side * span, wz = p.z + rz * side * span;
      feet.push([wx, wz, 1.1]);
      let hmin = Infinity, hmax = -Infinity;
      for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0]]) {
        const h = ground(wx + rx * a + p.tx * b, wz + rz * a + p.tz * b, p.y) - p.y;
        hmin = Math.min(hmin, h);
        hmax = Math.max(hmax, h);
      }
      const b0 = hmin - 0.25, b1 = Math.max(hmax + 0.45, b0 + 0.6);
      parts.push(sheet.put(new THREE.BoxGeometry(1.0, b1 - b0, 1.0), paint.ballast).translate(side * span, (b0 + b1) / 2, 0));
      // the truss, from the block up to the top
      parts.push(sheet.put(trussGeometry(top - b1), paint.metal).translate(side * span, b1, 0));
    }
    // the top truss, lying across the road, and the banner under it
    yield;
    parts.push(sheet.put(trussGeometry(span * 2 + 0.38), paint.metal).rotateZ(-Math.PI / 2).translate(-span - 0.19, top + 0.19, 0));
    const banner = sheet.put(new THREE.BoxGeometry(span * 2 - 0.4, 1.35, 0.08), paint.post, 0, 16);
    parts.push(sheet.put(banner, text, 16).translate(0, top - 0.75, 0));
    // crowd barriers on both verges, before and after the arch: each one
    // stands on two points of the verge, so it climbs and turns with the road
    const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const home = new THREE.Matrix4().makeRotationY(turn).setPosition(p.x, p.y, p.z).invert();
    for (let d = -26; d <= 10; d += 2.25) {
      const sb = s + d;
      if (sb < 1.2 || sb > path.cycleLength - 1.2) continue;
      yield;
      const a = path.sample(sb - 1.1, {}), b = path.sample(sb + 1.1, {});
      for (const side of [-1, 1]) {
        const off = (ROAD_HALF + 0.62) * side;
        if (path.route && nearSignal(path.route, (a.x + b.x) / 2 - a.tz * off, (a.z + b.z) / 2 + a.tx * off, 1.5)) continue;
        const A = new THREE.Vector3(a.x - a.tz * off, a.y - 0.02, a.z + a.tx * off), B = new THREE.Vector3(b.x - b.tz * off, b.y - 0.02, b.z + b.tx * off);
        X.subVectors(B, A).normalize();
        Z.crossVectors(X, up).normalize();
        Y.crossVectors(Z, X);
        m4.makeBasis(X, Y, Z).setPosition((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2).premultiply(home);
        parts.push(sheet.put(vauban.clone(), paint.barrier).applyMatrix4(m4));
      }
    }
    yield;
    add(parts, mat, p, turn, 0).castShadow = true;
    // the line painted across the road under the arch
    const flat = sheet.put(new THREE.PlaneGeometry(ROAD_HALF * 2 - 0.3, finish ? 0.5 : 0.3), line).rotateX(-Math.PI / 2 - Math.atan((p.grade || 0) / 100)).translate(0, ROAD_SURFACE + 0.02, 0);
    add([flat], lineMat, p, turn, LINE_SEEN);
    for (const g of parts) g.dispose();
  }
  vauban.dispose();

  for (const { s, text } of signs) {
    // (on a pavement: in the middle of it, not in the wall behind)
    const p = path.sample(s, {}), r = path.route, W = r && walkLevels(r), i = W ? Math.min(r.n - 2, Math.floor(s / r.ds)) : 0, up = W ? Math.min(W.right[i], W.right[i + 1]) : 0;
    const half = ROAD_HALF + (r ? widerAt(r, s) : 0);
    let off = half + (up > 0.02 ? Math.min(1.6, W.wideRight[i] * 0.58) : 1.6), n = 0;
    // (nor on the asphalt of another road beside)
    while (((W && W.roads && W.roads.edgeAt(p.x - p.tz * off, p.z + p.tx * off, off - half) < 0.3) || (r && nearSignal(r, p.x - p.tz * off, p.z + p.tx * off, 1.2))) && n++ < 14) off += 0.6;
    if (n > 14) continue;
    // (standing on the ground: nearer to the road when the bank falls away,
    // and its foot goes down to the lowest of its corners)
    let foot = 0;
    if (up > 0.02 && !n) p.y += 0.2 * up;
    else {
      // (what is seen beside the road: its shoulder, see terrain.js, or the ground when that is higher)
      const X = (o) => p.x - p.tz * o, Z = (o) => p.z + p.tx * o, Y = p.y;
      const y2 = Y - 0.05, y4 = Math.min(ground(X(half + 4.2), Z(half + 4.2), Y) - 0.22, Y - 0.35), y3 = Math.min((y2 + y4) / 2 + 0.04, ground(X(half + 2.2), Z(half + 2.2), Y) + 0.12);
      const seen = (o) => {
        const d = o - half, bank = d < 1.05 ? y2 : d < 2.2 ? y2 + ((y3 - y2) * (d - 1.05)) / 1.15 : y3 + ((y4 - y3) * Math.min(d - 2.2, 2)) / 2, h = ground(X(o), Z(o), Y);
        return n ? h : Math.max(bank, h);
      };
      const stand = (o) => {
        const mid = seen(o), low = Math.min(mid, seen(o - 0.32), seen(o + 0.32));
        return { o, mid, foot: mid - low, fall: Math.max(Y - low, mid - low) };
      };
      let best = stand(off);
      // (where a wall holds the road, on what is left of the shoulder)
      if (!n) for (const near of [1.3, 1.05, 0.72]) if (best.fall > 0.3) { const t = stand(half + near); if (t.fall < best.fall) best = t; }
      off = best.o;
      if (off < half + 0.8) console.warn('STONE', Math.round(s), off - half);
      p.y = best.mid;
      foot = Math.min(1.2, best.foot);
    }
    // (a milestone: a white stone, its round head painted yellow)
    const parts = [
      // (it goes straight into the ground, down to its lowest corner)
      sheet.put(fromHead(new THREE.BoxGeometry(0.56, 0.84 + foot, 0.32), 0.84 + foot).translate(0, 0.45 - foot / 2, 0), paint.stone),
      sheet.put(new THREE.CylinderGeometry(0.28, 0.28, 0.32, 12, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.87, 0), paint.cap),
      sheet.put(new THREE.PlaneGeometry(0.52, 0.26), text).translate(0, 0.62, 0.165),
    ];
    add(parts, mat, { x: p.x - p.tz * off, y: p.y - 0.15, z: p.z + p.tx * off }, Math.atan2(p.tx, p.tz) + Math.PI, SIGN_SEEN).castShadow = true;
    yield;
  }

  // the stop signs and the traffic lights
  const signals = path.route ? yield* signalsJob(path.route, groundAt, feet) : null;
  if (signals) group.add(signals.group);

  scene.add(group);
  return {
    group,
    signals,
    // (x, z): the rider; time: the clock of the world
    update(x, z, time = 0) {
      if (signals) signals.update(x, z, time);
      for (const o of seen) o.m.visible = Math.hypot(o.x - x, o.z - z) < o.far;
    },
    dispose() {
      scene.remove(group);
      for (const m of group.children) if (m.geometry) m.geometry.dispose();
      if (signals) signals.dispose();
      for (const o of [map, mat, lineMat]) o.dispose();
    },
  };
}
