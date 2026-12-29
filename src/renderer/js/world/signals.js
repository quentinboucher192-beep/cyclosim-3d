// The stop signs and the traffic lights of the route, with the line painted in
// front of them: route.stops = [{ d, kind }], d metres along the route, kind
// 'stop' or 'feu', those that count for who rides from its start to its end
// (nothing given: nothing made, nothing drawn). One crowd of each, the nearest
// ones only; the lines are painted with the asphalt itself (stopLines, road.js).
// The lights go by the clock of the world (World.time): the same picture twice
// in a film. They are only seen: nothing of the ride looks at them.
import * as THREE from 'three';
import { ROAD_HALF } from './terrain.js';
import { widerAt } from './lanes.js';
import { walkLevels } from './pavement.js';
import { ROAD_SURFACE } from './road.js';
import { withCloudShadow } from './weather.js';

const SEEN = 900, MOST = 24, STEP = 25; // (m) how far they are drawn; how many of each; moved so much: looked at again
const AMBER = 3; // (s) the others: see phase()
const LINE = 0.4; // (m) half of the strip the line is painted on
// Beyond the edge of the asphalt, in the order one likes them: on a shoulder,
// on a pavement (behind its kerb).
const BESIDE = [1.15, 1.35, 0.95, 1.6, 0.75, 2, 2.5], PAVED = [0.72, 0.6, 0.85, 1], STRIP = [0.72, 0.6, 0.85, 1.15, 1.6, 0.5, 2, 2.5], AWAY = [3, 3.6, 4];
// (metres before the line, then: 0 as usual, 1 on what is left between two roads, a
// pavement or a strip of grass, 2 beyond a narrow other one)
const SOONER = [0.35, 0.85, 1.35, 1.85, 2.35, 2.85, 3.35], TRIES = [...SOONER.map((b) => [b, 0]), ...SOONER.map((b) => [b, 1]), [3.85, 1], [3.85, 2]];

const hash = (a, k) => {
  const v = Math.sin(a * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

// ----------------------------------------------------------- where they are ---
// Those of a route: { d, kind, s: where their line is (m), after what comes from
// the data was moved before the mouth of the other road }.
const known = new WeakMap();
function signalsOf(route, roads = null) {
  const o = known.get(route);
  if (o && o.stops === route.stops && (o.roads || !roads)) return o.list;
  const list = [];
  for (const q of route.stops || []) {
    if (!(q.d > 2 && q.d < route.length - 2) || (q.kind !== 'stop' && q.kind !== 'feu')) continue;
    const s = roads ? before(route, roads, q.d) : q.d;
    if (!list.some((k) => Math.abs(k.s - s) < 12)) list.push({ d: q.d, kind: q.kind, s });
  }
  list.sort((a, b) => a.s - b.s);
  known.set(route, { stops: route.stops, roads, list });
  return list;
}
// A line is drawn before the crossing: no other road beside it, on the right nor
// (when that can be) on the left, not on a roundabout nor on a bridge.
const P = {};
function before(route, roads, d) {
  let right = -1;
  for (let b = 0; b <= 24 && d - b > 2; b += 0.5) {
    const s = d - b, i = Math.min(route.n - 1, Math.round(s / route.ds)), half = ROAD_HALF + widerAt(route, s);
    if ((route.onRing && route.onRing[i]) || (route.bridge && route.bridge[i])) continue;
    route.sample(s, P);
    const free = (o, k) => roads.edgeAt(P.x - P.tz * o, P.z + P.tx * o, k) > 0.42;
    if (!free(half + 0.5, 0.5) || !free(half + 1.2, 1.2)) continue;
    if (right < 0) right = s;
    if (free(-half - 0.5, 0.5)) return s;
  }
  return right < 0 ? d : right;
}
/** The seconds of a ride as its lamps follow them: exactly those that are recorded while
 * it runs; at a pause the lamps go on, and are back on them when it starts again.
 * soft: they come from another computer, now and then a little late or early. */
export function rideClock(soft = false) {
  let at = null, rest = 0;
  return (sec, dt, runs) => {
    if (!runs) return (at === null ? sec : at) + (rest += dt);
    rest = 0;
    const next = at + dt, gap = sec - next;
    return (at = !soft || at === null || Math.abs(gap) > 2 ? sec : next + gap * Math.min(1, dt));
  };
}

/** Does one of them stand within r metres of that place? (for what is put along the road) */
export function nearSignal(route, x, z, r) {
  if (!route.stops || !route.stops.length) return false;
  return signalsOf(route).some((q) => {
    if (q.x === undefined) {
      route.sample(q.s, P);
      const o = ROAD_HALF + widerAt(route, q.s) + 0.9;
      q.x = P.x - P.tz * o;
      q.z = P.z + P.tx * o;
    }
    return Math.abs(q.x - x) < r && Math.abs(q.z - z) < r;
  });
}

// The pavement on its right after the point i: { up: 0 (none) to 1, wide (m) }. Where
// the route comes back over itself its first passage has them (see passages, road.js).
function walkAt(route, W, i) {
  const { x: X, y: Y, z: Z, tx, tz, ds } = route;
  i = Math.min(route.n - 2, i);
  for (let j = 0; (j - 1) * ds < i * ds - 8; j++) {
    const dx = X[i] - X[j], dz = Z[i] - Z[j];
    if (Math.abs(dx) > ds || Math.abs(dz) > ds) continue;
    const dot = tx[i] * tx[j] + tz[i] * tz[j], along = dx * tx[j] + dz * tz[j];
    if (Math.abs(along) > ds / 2 + 0.01 || Math.abs(dz * tx[j] - dx * tz[j]) > 0.3 || Math.abs(Y[i] - Y[j]) > 0.25 || !(dot < -0.9 || (dot > 0.9 && (i - j) * ds > 60))) continue;
    const up = dot > 0 ? W.right : W.left, wide = dot > 0 ? W.wideRight : W.wideLeft;
    return { up: Math.min(up[Math.max(0, j - 1)], up[j], up[j + 1]), wide: wide[j] };
  }
  return { up: Math.min(W.right[i], W.right[i + 1]), wide: W.wideRight[i] };
}

// The lines, as those of sideroads.js where one gives way: strips of points
// [x, y, z, metres across it, metres along it], `paint`: how (see routeMaterial).
export function stopLines(route, roads) {
  const out = [];
  for (const { s, kind } of signalsOf(route, roads)) {
    const half = ROAD_HALF + widerAt(route, s), W = walkLevels(route), up = W ? walkAt(route, W, Math.floor(s / route.ds)).up : 0;
    // (from the middle, or from the edge of the lanes that go the other way, to the
    // edge line; whole dashes)
    const a = 0.12, b = half - (up > 0.02 ? 0.12 : 0.36), n = Math.floor(b - a), long = kind === 'stop' ? b - a : n + 0.5, from = b - long;
    for (const side of [[-LINE, 0], [0, LINE]]) {
      const S = [];
      for (let k = 0, m = Math.ceil(long / 0.25); k <= m; k++) for (const r of side) {
        const t = (long * k) / m, o = from + t;
        route.sample(s + r, P);
        S.push([P.x - P.tz * o, P.y + ROAD_SURFACE + 0.004, P.z + P.tx * o, r, t]);
      }
      S.paint = kind === 'stop' ? 3 : 4;
      out.push(S);
    }
  }
  return out;
}

const toHouse = (h, x, z) => {
  const Q = h.pts, n = Q.length;
  let best = 1e9, inside = false;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = Q[j], az = Q[j + 1], bx = Q[i] - ax, bz = Q[i + 1] - az, t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1e-9)));
    best = Math.min(best, Math.hypot(ax + bx * t - x, az + bz * t - z));
    if (Q[i + 1] > z !== az > z && x < ((Q[j] - Q[i]) * (z - Q[i + 1])) / (az - Q[i + 1]) + Q[i]) inside = !inside;
  }
  return inside ? 0 : best;
};
// Where its post stands, at the line or up to 3 m before it: { x, y, z, turn }.
function placeOf(route, roads, geo, ground, q, taken) {
  const W = walkLevels(route);
  // (nowhere within 4 m of the road: only its line)
  const dbg = [];
  for (const [b, how] of TRIES) {
    const s = Math.max(1, q.s - b), i = Math.min(route.n - 2, Math.floor(s / route.ds)), half = ROAD_HALF + widerAt(route, s), { up, wide } = W ? walkAt(route, W, i) : { up: 0, wide: 0 }, paved = up > 0.02;
    route.sample(s, P);
    const X = (o) => P.x - P.tz * o, Z = (o) => P.z + P.tx * o, Y = P.y, H = (o) => {
      const h = ground ? ground(X(o), Z(o)) : NaN;
      return Number.isFinite(h) ? h : Y;
    };
    // (the shoulder as it is drawn: see terrain.js, and the kilometre stones)
    const y2 = Y - 0.05, y4 = Math.min(H(half + 4.2) - 0.22, Y - 0.35), y3 = Math.min((y2 + y4) / 2 + 0.04, H(half + 2.2) + 0.12);
    const foot = (d) => (paved && d < wide ? Y + 0.2 * up : Math.max(d < 1.05 ? y2 : d < 2.2 ? y2 + ((y3 - y2) * (d - 1.05)) / 1.15 : y3 + ((y4 - y3) * Math.min(d - 2.2, 2)) / 2, H(half + d)));
    for (const d of how ? (how > 1 ? AWAY : STRIP) : paved ? PAVED.map((k) => Math.min(k, Math.max(0.5, wide - 0.45))) : BESIDE) {
      const x = X(half + d), z = Z(half + d), y = foot(d);
      const at = { x, z, y: Math.max(Math.min(y, Y + 0.6), Y - 0.35), turn: Math.atan2(-P.tx, -P.tz), kind: q.kind, s: q.s };
      // (not in a hole, nor in a wall of rock)
      if (q.d > 11000 && q.d < 11130) dbg.push([b, how, d, up.toFixed(1), (half - ROAD_HALF).toFixed(1), (y - Y).toFixed(2), (H(half + d + 0.4) - Y).toFixed(2), roads && roads.edgeAt(x, z, 99).toFixed(2), roads && roads.edgeAt(x, z, d).toFixed(2)].join('/'));
      if (Y - y > 1.2 || y - Y > 0.6 || H(half + d + 0.4) - Y > 1.8 || (roads && (roads.edgeAt(x, z, 99) < (how === 1 ? 0.15 : 0.5) || (!(how === 1 && paved && d < wide - 0.3) && roads.edgeAt(x, z, d) < (how ? 0.02 : Math.min(0.42, d - 0.06))))) || taken.some(([a, c, r]) => Math.hypot(a - x, c - z) < r)) continue;
      const ci = Math.floor(x / 250), cj = Math.floor(z / 250);
      let free = true;
      for (let a = -1; geo && geo.nBuildings && a <= 1; a++) for (let c = -1; c <= 1; c++) for (const h of geo.buildingsIn(ci + a, cj + c) || []) {
        if (free && Math.abs(h.cx - x) < 45 && Math.abs(h.cz - z) < 45 && toHouse(h, x, z) < 0.5) free = false;
      }
      if (free) return at;
    }
  }
  console.error('DBG ' + q.d + ' ' + q.s + ' ' + dbg.join(' '));
  return null;
}

// ----------------------------------------------------------- what they are ---
// Shapes with a colour at each point (linear), seen from +z, their feet at y = 0
// and 1.4 m of post under it. glow: 1 red, 2 amber, 3 green.
const SPOT = [0.74, 0.25], ZINC = [0.75, 0.75]; // (places of the picture: all white, galvanised)
class Shape {
  constructor() {
    Object.assign(this, { pos: [], nor: [], col: [], uv: [], glow: [], idx: [] });
  }

  point(p, n, c, uv = SPOT, glow = 0) {
    this.pos.push(...p);
    this.nor.push(...n);
    this.col.push(...c);
    this.uv.push(...uv);
    this.glow.push(glow);
    return this.pos.length / 3 - 1;
  }

  // A plate: its outline seen from the front (counterclockwise, convex), from z0 (back) to z1.
  plate(line, z0, z1, { front, back = front, rim = back, uv = null }) {
    const n = line.length, a = line.map(([x, y]) => this.point([x, y, z1], [0, 0, 1], front, uv ? uv(x, y) : SPOT)), b = line.map(([x, y]) => this.point([x, y, z0], [0, 0, -1], back));
    for (let i = 1; i + 1 < n; i++) this.idx.push(a[0], a[i], a[i + 1], b[0], b[i + 1], b[i]);
    for (let i = 0; i < n; i++) {
      const [x, y] = line[i], [u, v] = line[(i + 1) % n], l = Math.hypot(u - x, v - y) || 1, N = [(v - y) / l, (x - u) / l, 0];
      const q = [[x, y, z1], [x, y, z0], [u, v, z0], [u, v, z1]].map((p) => this.point(p, N, rim));
      this.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }

  box(x, y, z, w, h, d, c) {
    this.plate([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]], z - d / 2, z + d / 2, { front: c });
    for (const e of [-1, 1]) {
      const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => this.point([x + (a * w) / 2, y + (e * h) / 2, z + (b * e * d) / 2], [0, e, 0], c));
      this.idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
  }

  // A post, closed at its top. (galvanised: the spots of the zinc go round it)
  post(x, z, r, y0, y1, c, sides = 10) {
    const top = this.point([x, y1 + r * 0.35, z], [0, 1, 0], c, ZINC);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI, sn = Math.sin(a), cs = Math.cos(a), u = ZINC[0] - 0.2 + (0.4 * i) / sides;
      const k = this.point([x + sn * r, y0, z + cs * r], [sn, 0, cs], c, [u, 0.55]);
      this.point([x + sn * r, y1, z + cs * r], [sn, 0, cs], c, [u, 0.95]);
      this.point([x + sn * r, y1, z + cs * r], [sn * 0.5, 0.87, cs * 0.5], c, [u, 0.95]);
      if (i) this.idx.push(k - 3, k, k + 1, k - 3, k + 1, k - 2, k - 1, k + 2, top);
    }
  }

  // A lamp behind its glass, under a visor open below.
  lamp(x, y, z, r, long, glow, glass, dark, sides) {
    const mid = this.point([x, y, z + 0.006], [0, 0, 1], glass, SPOT, glow);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * 2 * Math.PI, k = this.point([x + Math.cos(a) * r, y + Math.sin(a) * r, z + 0.003], [0, 0, 1], glass.map((v) => v * 0.7), SPOT, glow * 0.999 + (glow ? 0.0005 : 0));
      if (i) this.idx.push(mid, k - 1, k);
    }
    // (both faces of the visor, half a tube: longest at its top, nothing left of it
    // at the height of the middle of the lamp, whose disc stays whole)
    const n = Math.max(8, sides - 4), R = r * 1.12;
    for (const e of [1, -1]) for (let i = 0; i <= n; i++) {
      const a = (Math.PI * i) / n, sn = Math.sin(a), cs = Math.cos(a), z1 = z + 0.004 + long * sn, q = R + (e > 0 ? 0.0025 : 0);
      const k = this.point([x + cs * q, y + sn * q, z], [cs * e, sn * e, 0], dark);
      this.point([x + cs * q, y + sn * q, z1], [cs * e, sn * e, 0], dark);
      if (i) this.idx.push(...(e > 0 ? [k - 2, k - 1, k + 1, k - 2, k + 1, k] : [k - 2, k + 1, k - 1, k - 2, k, k + 1]));
    }
  }

  done() {
    const g = new THREE.BufferGeometry(), set = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    set('position', this.pos, 3);
    set('normal', this.nor, 3);
    set('color', this.col, 3);
    set('uv', this.uv, 2);
    set('aGlow', this.glow, 1);
    g.setIndex(this.idx);
    return g;
  }
}

const GREY = [0.36, 0.37, 0.37], BACK = [0.3, 0.31, 0.315], DARK = [0.016, 0.017, 0.018], VISOR = [0.011, 0.011, 0.012], POLE = [0.15, 0.158, 0.155];
// An octagon of 80 cm, its lower side 2.3 m from the ground.
const WIDE = 0.8, UNDER = 2.3;
function stopShape() {
  const G = new Shape(), y = UNDER + WIDE / 2, R = WIDE / 2 / Math.cos(Math.PI / 8), line = [];
  for (let k = 0; k < 8; k++) line.push([R * Math.cos((k + 0.5) * (Math.PI / 4)), y + R * Math.sin((k + 0.5) * (Math.PI / 4))]);
  G.post(0, -0.07, 0.032, -1.4, UNDER + WIDE - 0.06, GREY);
  // (the two rails at its back, and what holds them to the post)
  for (const h of [0.2, 0.6]) {
    G.box(0, UNDER + h, -0.024, 0.52, 0.035, 0.024, BACK);
    G.box(0, UNDER + h, -0.068, 0.09, 0.03, 0.08, BACK);
  }
  G.plate(line, -0.012, 0.012, { front: [1, 1, 1], back: BACK, uv: (x, v) => [0.25 + (x / WIDE) * (240 / 512), 0.5 + ((v - y) / WIDE) * (240 / 256)] });
  return G.done();
}
// Three lamps of 20 cm, the lowest part of their housing 2.3 m from the ground,
// and three small ones for who has stopped at the line.
const GLASS = [[0.05, 0.005, 0.004], [0.06, 0.028, 0.004], [0.006, 0.035, 0.022]];
const round = (w, y0, y1, r) => {
  const out = [];
  for (const [x, y, a0] of [[w / 2 - r, y0 + r, -90], [w / 2 - r, y1 - r, 0], [-w / 2 + r, y1 - r, 90], [-w / 2 + r, y0 + r, 180]]) for (const a of [0, 45, 90]) out.push([x + r * Math.cos(((a0 + a) * Math.PI) / 180), y + r * Math.sin(((a0 + a) * Math.PI) / 180)]);
  return out;
};
function lightShape() {
  const G = new Shape(), z = 0.27;
  G.post(0, 0, 0.055, -1.4, UNDER + 0.94, POLE, 12);
  G.plate(round(0.3, UNDER, UNDER + 0.93, 0.045), z - 0.17, z, { front: DARK });
  for (const h of [0.12, 0.8]) G.box(0, UNDER + h, 0.075, 0.07, 0.045, 0.08, DARK);
  // (the joints of its three parts)
  for (const h of [0.31, 0.62]) G.box(0, UNDER + h, z - 0.082, 0.304, 0.007, 0.17, VISOR);
  for (let k = 0; k < 3; k++) G.lamp(0, UNDER + 0.775 - 0.31 * k, z, 0.1, 0.24, k + 1, GLASS[k], VISOR, 18);
  G.plate(round(0.1, 1.3, 1.62, 0.02), 0.045, 0.12, { front: DARK });
  for (let k = 0; k < 3; k++) G.lamp(0, 1.56 - 0.1 * k, 0.12, 0.034, 0.05, k + 1, GLASS[k], VISOR, 12);
  // (the small door of the wires)
  G.box(0, 0.62, 0.05, 0.062, 0.26, 0.014, [0.13, 0.137, 0.134]);
  return G.done();
}

// The sign, and beside it the white and the zinc of all the rest.
function paint() {
  const can = document.createElement('canvas'), g = can.getContext('2d');
  can.width = 512;
  can.height = 256;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 512, 256);
  // (from its lower left corner, as the places above; y goes up)
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${rnd() < 0.55 ? '150,154,160' : '255,255,255'},${0.08 + 0.2 * rnd()})`;
    g.fillRect(266 + 236 * rnd(), 4 + 116 * rnd(), 3 + 9 * rnd(), 2 + 6 * rnd());
  }
  const eight = (r) => {
    g.beginPath();
    for (let k = 0; k < 8; k++) g.lineTo(128 + r * Math.cos((k + 0.5) * (Math.PI / 4)), 128 + r * Math.sin((k + 0.5) * (Math.PI / 4)));
    g.closePath();
    g.fill();
  };
  g.fillStyle = '#e9e9e6';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#b3141c';
  eight(119 / Math.cos(Math.PI / 8) - 11);
  // the four letters, drawn: the same on every computer
  g.strokeStyle = '#eeeeeb';
  g.lineWidth = 13;
  const h = 76, w = 38, y0 = 128 - h / 2, y1 = 128 + h / 2, step = 52, x0 = 128 - 1.5 * step;
  const L = 6.5, letter = (k, f) => {
    g.save();
    g.translate(x0 + k * step - w / 2, 0);
    g.beginPath();
    f();
    g.stroke();
    g.restore();
  };
  const r = (w - 2 * L) / 2, m = w / 2, T = y0 + L, B = y1 - L, M = 128, q = (B - T) / 4;
  letter(0, () => {
    g.moveTo(w - L, T + q * 0.95);
    g.bezierCurveTo(w - L, T - 1, L, T - 1, L, T + q);
    g.bezierCurveTo(L, M - 2, w - L, M + 2, w - L, B - q);
    g.bezierCurveTo(w - L, B + 1, L, B + 1, L, B - q * 0.95);
  });
  letter(1, () => {
    g.moveTo(-1, T);
    g.lineTo(w + 1, T);
    g.moveTo(m, T);
    g.lineTo(m, y1);
  });
  letter(2, () => {
    g.arc(m, T + r, r, Math.PI, 0);
    g.lineTo(m + r, B - r);
    g.arc(m, B - r, r, 0, Math.PI);
    g.closePath();
  });
  letter(3, () => {
    g.moveTo(L, y1);
    g.lineTo(L, T);
    g.lineTo(w - L - r * 0.9, T);
    g.arc(w - L - r * 0.9, T + r, r, -Math.PI / 2, Math.PI / 2);
    g.lineTo(L, T + 2 * r);
  });
  const t = new THREE.CanvasTexture(can);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// aPhase: where it is in its cycle at the time 0, how long that is, its green (s)
const phase = (s) => {
  const green = 18 + Math.round(14 * hash(s, 1)), red = 16 + Math.round(12 * hash(s, 2)), all = green + AMBER + red;
  return [Math.floor(all * hash(s, 3)), all, green];
};
function material(map, clock) {
  const m = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uClock = clock;
    sh.vertexShader = 'attribute float aGlow;\nattribute vec3 aPhase;\nuniform float uClock;\nvarying vec3 vLit;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  vLit = vec3(0.0);
  if (aGlow > 0.5 && aPhase.y > 0.0) {
    float at = mod(uClock + aPhase.x, aPhase.y), on = at < aPhase.z ? 3.0 : at < aPhase.z + ${AMBER.toFixed(1)} ? 2.0 : 1.0;
    // (a little less at the rim of the glass)
    if (abs(aGlow - on) < 0.1) vLit = (on > 2.5 ? vec3(0.02, 3.2, 0.85) : on > 1.5 ? vec3(5.4, 1.45, 0.02) : vec3(4.2, 0.03, 0.03)) * (fract(aGlow) > 0.0001 ? 0.55 : 1.0);
  }`);
    sh.fragmentShader = 'varying vec3 vLit;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vLit;');
  };
  m.customProgramCacheKey = () => 'signal';
  return withCloudShadow(m, 'signal');
}

/** All of a route in one group, null when it has none. (a job, see slices.js)
 * taken: [[x, z, r]], where the arches stand. */
export function* signalsJob(route, ground, taken = []) {
  const W = walkLevels(route), roads = (W && W.roads) || null, list = route.stops && route.stops.length ? signalsOf(route, roads) : [];
  console.error('LIST ' + (route.stops || []).length + ' ' + list.map((q) => q.d.toFixed(0) + '>' + q.s.toFixed(0)).join(' '));
  if (!list.length) return null;
  const geo = roads && roads.field ? roads.field.geo : null, places = [];
  for (const q of list) {
    yield;
    const p = placeOf(route, roads, geo, ground, q, taken);
    if (p) places.push(p);
  }
  yield;
  const group = new THREE.Group(), map = paint(), clock = { value: 0 }, mat = material(map, clock), crowds = [];
  for (const [kind, shape] of [['stop', stopShape], ['feu', lightShape]]) {
    const own = places.filter((p) => p.kind === kind);
    if (!own.length) continue;
    yield;
    const n = Math.min(MOST, own.length), geometry = shape(), im = new THREE.InstancedMesh(geometry, mat, n);
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(3 * n), 3));
    im.castShadow = im.receiveShadow = true;
    group.add(im);
    crowds.push({ im, own, sign: '' });
  }
  const m4 = new THREE.Matrix4();
  let was = null;
  const o = {
    group,
    places,
    // (x, z: the rider; time: the clock of the world)
    update(x, z, time) {
      clock.value = time;
      if (was && Math.hypot(was[0] - x, was[1] - z) < STEP) return;
      was = [x, z];
      for (const c of crowds) {
        const far = (p) => Math.hypot(p.x - x, p.z - z), near = c.own.filter((p) => far(p) < SEEN).sort((a, b) => far(a) - far(b)).slice(0, c.im.instanceMatrix.count).sort((a, b) => a.s - b.s), sign = near.map((p) => p.s).join();
        c.im.visible = near.length > 0;
        if (sign === c.sign || !near.length) continue;
        c.sign = sign;
        const { aPhase } = c.im.geometry.attributes;
        near.forEach((p, k) => {
          c.im.setMatrixAt(k, m4.makeRotationY(p.turn).setPosition(p.x, p.y, p.z));
          aPhase.setXYZ(k, ...(p.kind === 'feu' ? phase(Math.round(p.s)) : [0, 0, 0]));
        });
        c.im.count = near.length;
        c.im.instanceMatrix.needsUpdate = aPhase.needsUpdate = true;
        c.im.computeBoundingSphere();
      }
    },
    dispose() {
      for (const c of crowds) {
        c.im.geometry.dispose();
        c.im.dispose();
      }
      map.dispose();
      mat.dispose();
    },
  };
  o.update(route.x[0], route.z[0], 0);
  return o;
}
