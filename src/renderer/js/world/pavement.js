// The pavements of a village: only where houses stand by the road. A kerb of
// granite blocks and worn asphalt behind it (the asphalt of the roads, older
// and lighter); it comes out of the ground, goes back into it where the houses
// end or a road joins, and its far side comes down to the ground in a gentle
// slope that wears away: nothing laid on the lawn like a slab.
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { urbanJob } from './groundphoto.js';
import { CAPTURE } from './ground.js';
import { roadPhotoUniforms } from './photomats.js';
import { GRAIN } from './roadsurface.js';
import { LAYER_GROUND } from './blades.js';
import { ROAD_HALF } from './terrain.js';

const SURFACE = 0.06; // of the asphalt, above the route
export const WALK_W = 1.45; // width, kerb included (m)
const WIDEST = 5.6; // it goes as far as a wall that near
const REACH = 8.5; // a house further from the asphalt has its garden in between
const cache = new WeakMap();

// Per point of the route, on the left and on the right: 0 (no pavement) to 1;
// and how wide it is there (as far as the wall, where one is near).
export function walkLevels(route) {
  return cache.get(route) || null;
}

// Is this house drawn at all? (none whose foot is on the road, see buildings.js)
function stands(h, route, i) {
  const { x: X, z: Z, n } = route, P = h.pts, a = Math.max(0, i - 16), b = Math.min(n - 1, i + 16);
  for (let q = -2; q < P.length; q += 2) {
    const x = q < 0 ? h.cx : P[q], z = q < 0 ? h.cz : P[q + 1];
    for (let k = a; k < b; k++) {
      const vx = X[k + 1] - X[k], vz = Z[k + 1] - Z[k], u = Math.max(0, Math.min(1, ((x - X[k]) * vx + (z - Z[k]) * vz) / (vx * vx + vz * vz || 1e-9)));
      if (Math.hypot(X[k] + vx * u - x, Z[k] + vz * u - z) < 4) return false;
    }
  }
  return true;
}

function* findLevels(route, geo, junc, over) {
  const n = route.n, ds = route.ds, urban = yield* urbanJob(route, geo), raw = [new Uint8Array(n), new Uint8Array(n)];
  const out = [new Float32Array(n), new Float32Array(n)], wide = [new Float32Array(n), new Float32Array(n)], wall = [new Uint8Array(n), new Uint8Array(n)];
  cache.set(route, { left: out[0], right: out[1], wideLeft: wide[0], wideRight: wide[1], wall });
  if (!geo || !geo.nBuildings || !urban.some((u) => u)) return cache.get(route);
  // the walls close to the road, every 2 m along them (2: so close that the
  // ground in between can only be a pavement)
  const drawn = new Map();
  for (let i = 0; i < n; i++) {
    if (!urban[i]) continue;
    if (i % 32 === 0) yield;
    const x = route.x[i], z = route.z[i], tx = route.tx[i], tz = route.tz[i], ci = Math.floor(x / 250), cj = Math.floor(z / 250);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of geo.buildingsIn(ci + a, cj + b) || []) {
      if (Math.abs(h.cx - x) > 45 || Math.abs(h.cz - z) > 45) continue;
      const P = h.pts, m = P.length;
      for (let q = 0; q < m; q += 2) {
        const ax = P[q], az = P[q + 1], bx = P[(q + 2) % m], bz = P[(q + 3) % m], c = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
        for (let k = 0; k < c; k++) {
          const dx = ax + ((bx - ax) * k) / c - x, dz = az + ((bz - az) * k) / c - z;
          if (Math.abs(dx * tx + dz * tz) > ds * 0.75 + 1) continue;
          const lat = dz * tx - dx * tz, d = Math.abs(lat) - ROAD_HALF;
          if (d <= 0 || d >= REACH) continue;
          if (!drawn.has(h)) drawn.set(h, stands(h, route, i));
          if (!drawn.get(h)) continue;
          const s = lat > 0 ? 1 : 0;
          raw[s][i] = Math.max(raw[s][i], d < WIDEST ? 2 : 1);
          // (it goes on a little under the wall)
          if (d < WIDEST && (!wide[s][i] || d + 0.35 < wide[s][i])) wide[s][i] = Math.max(0.9, d + 0.35);
        }
      }
    }
  }
  const gap = Math.round(22 / ds), more = Math.round(3 / ds), least = Math.round(12 / ds), slope = Math.max(1, 4 / ds), street = 60 / ds, mouth = 45 / ds;
  for (const [side, R] of raw.entries()) {
    yield;
    // (from one house to the next its far side runs at a slant)
    const w = wide[side], st = 0.7 * ds, near = w.slice();
    for (let i = 0; i < n; i++) w[i] = w[i] || WALK_W;
    for (let i = 1; i < n; i++) w[i] = Math.max(w[i], w[i - 1] - st);
    for (let i = n - 2; i >= 0; i--) w[i] = Math.max(w[i], w[i + 1] - st);
    for (let i = 0; i < n; i++) wall[side][i] = near[i] && w[i] < near[i] + 0.05 ? 1 : 0;
    const j = junc && (side ? junc.right : junc.left), on = new Uint8Array(n);
    // (from one house to the next, a little beyond the last one)
    for (let i = 0, last = -1e9; i < n; i++) {
      if (!R[i]) continue;
      for (let k = i - last <= gap ? last + 1 : Math.max(0, i - more); k <= Math.min(n - 1, i + more); k++) on[k] = 1;
      last = i;
    }
    for (let i = 0; i < n; i++) {
      if (!urban[i] || (j && j[i] > 0.12) || (route.onRing && route.onRing[i])) on[i] = 0;
      // (nor where the route comes back beside itself)
      if (over && (over.same[i] || (over.near[i] >= 0 && over.side[i] === (side ? 1 : -1)))) on[i] = 0;
    }
    const runs = [];
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      let e = i;
      while (e + 1 < n && on[e + 1]) e++;
      if (e - i >= least) {
        const last = runs[runs.length - 1], one = last && i - last.e <= mouth ? last : { long: 0, close: 0, of: [] };
        if (one !== last) runs.push(one);
        one.e = e;
        one.long += e - i;
        one.of.push([i, e]);
        for (let k = i; k <= e; k++) one.close += R[k] > 1 ? 1 : 0;
      }
      i = e;
    }
    // A pavement is that of a street: a row of houses close to the road. None
    // for a lone house, nor along gardens.
    for (const r of runs) if (r.long >= street && r.close > r.long * 0.35) for (const [a, b] of r.of) for (let k = a; k <= b; k++) {
      const t = Math.min(1, (k - a) / slope, (b - k) / slope);
      out[side][k] = Math.max(0.001, t * t * (3 - 2 * t));
    }
  }
  return cache.get(route);
}

// Across: metres from the edge of the road, height above the asphalt, normal
// (outward, up). The last ones go down into the ground.
const ACROSS = [
  [0, -0.05, -1, 0.05], [0.012, 0.115, -1, 0.15], [0.035, 0.135, -0.35, 1], [0.17, 0.138, 0, 1],
  [0.171, 0.13, 0, 1], [1.1, 0.145, 0, 1], [WALK_W + 0.1, 0.14, 0.08, 1], [WALK_W + 1.5, -0.2, 0.2, 1],
];
// (the same, W metres wide. A narrow one lies on ground as high as it is, see
// the sides of the road in terrain.js: it stays on it until it has worn away)
const wider = (W) => { const t = Math.max(0, Math.min(1, (W - 1.7) / 0.8)); return t * t * (3 - 2 * t); };
const at = (w, c, W) => (c < 5 ? w : c === 5 ? W * 0.76 : w + W - WALK_W - (c === 7 ? 0.55 * (1 - wider(W)) : 0));
// (one object for both sides of 500 m of street: a street has many pieces)
const PIECE = 500;
// (a job, see slices.js)
export function* pavements(route, geo, junc, over = null) {
  const levels = yield* findLevels(route, geo, junc, over), Q = ACROSS.length, n = route.n, most = Math.round(PIECE / route.ds), pieces = new Map();
  for (const [side, up] of [levels.left, levels.right].entries()) {
    const e = side ? 1 : -1, wide = side ? levels.wideRight : levels.wideLeft;
    for (let i0 = 0, i1; i0 < n - 1; i0 = i1) {
      i1 = i0 + 1;
      if (!up[i0]) continue;
      yield;
      const cell = Math.floor(i0 / most);
      while (i1 < n && up[i1] && i1 <= (cell + 1) * most) i1++;
      i1--;
      if (i1 === i0) {
        i1++;
        continue;
      }
      let g = pieces.get(cell);
      if (!g) pieces.set(cell, (g = { ox: route.x[i0], oz: route.z[i0], gx: Math.floor(route.x[i0] / 250) * 250, gz: Math.floor(route.z[i0] / 250) * 250, pos: [], nor: [], walk: [], lies: [], idx: [] }));
      // (metres along: from a multiple of 600, where all that is laid on it comes back)
      const base = g.pos.length / 3, from = Math.floor((cell * PIECE) / 600) * 600;
      for (let i = i0; i <= i1; i++) {
        const rx = -route.tz[i] * e, rz = route.tx[i] * e, W = wide[i];
        ACROSS.forEach(([w0, y0, no, nu], c) => {
          const w = at(w0, c, W), y = c === 7 ? 0.125 + (y0 - 0.125) * wider(W) : c > 4 ? y0 + 0.012 * (w - w0) : y0, l = Math.hypot(no, nu), d = ROAD_HALF + w, x = route.x[i] + rx * d, z = route.z[i] + rz * d;
          // (its ends sink into the ground)
          g.pos.push(x - g.ox, route.y[i] + SURFACE + (y > 0 ? -0.13 - 0.1 * w + (y + 0.13 + 0.1 * w) * up[i] : y), z - g.oz);
          g.nor.push((rx * no) / l, nu / l, (rz * no) / l);
          g.walk.push(w, i * route.ds - from, up[i], W);
          g.lies.push(x - g.gx, z - g.gz, levels.wall[side][i]);
        });
        if (i === i0) continue;
        for (let c = 0; c + 1 < Q; c++) {
          if (c === 3) continue; // (the kerb and the asphalt behind it)
          const a = base + (i - i0 - 1) * Q + c, b = a + Q;
          if (side) g.idx.push(a, a + 1, b, a + 1, b + 1, b);
          else g.idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
  }
  const out = [], mat = pieces.size ? material() : null;
  for (const p of pieces.values()) {
    yield;
    const g = new THREE.BufferGeometry(), set = (name, a, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, k));
    set('position', p.pos, 3);
    set('normal', p.nor, 3);
    set('aWalk', p.walk, 4);
    set('aGround', p.lies, 3);
    g.setIndex(p.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(p.ox, 0, p.oz);
    m.castShadow = m.receiveShadow = true;
    m.layers.enable(LAYER_GROUND);
    out.push(m);
  }
  return out;
}

// aWalk: metres from the edge of the road, metres along, how much of it is out
// of the ground (0 to 1), its width; aGround: where it lies (from a corner of
// 250 m), and 1 where it ends at a wall.
function material() {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, roadPhotoUniforms(), { uCapture: CAPTURE });
    sh.vertexShader = 'attribute vec4 aWalk;\nattribute vec3 aGround;\nvarying vec4 vWalk;\nvarying vec4 vLies;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWalk = aWalk;\nvLies = vec4(aGround.xy, position.y, aGround.z);');
    sh.fragmentShader = 'uniform sampler2D uPhPack; // asphalt, gravel, cracks, soft patches\nuniform float uCapture;\nvarying vec4 vWalk;\nvarying vec4 vLies;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = vLies.xy;
        bool block = vWalk.x < 0.1705;
        // (the face of the kerb stands up: its stones are read along it)
        vec4 g1 = texture2D(uPhPack, block ? vec2(vWalk.x + vLies.z, vWalk.y) / 1.5625 : p / 3.125), g2 = texture2D(uPhPack, vec2(0.6 * p.x - 0.8 * p.y, 0.8 * p.x + 0.6 * p.y) / 12.5);
        // the far side and the ends wear away (against a wall it stops there)
        float wall = smoothstep(0.5, 0.95, vLies.w), house = vWalk.w - 0.35 - vWalk.x, wider = smoothstep(1.7, 2.5, vWalk.w);
        float in1 = vWalk.w + mix(0.3, 0.75, wider) - vWalk.x + (g1.a - 0.5) * mix(0.55, 0.7, wider) + (g2.a - 0.5) * mix(0.65, 1.3, wider), in2 = (vWalk.z - 0.06) * 3.0 + (g1.a - 0.5) * 0.5 + (g2.a - 0.5) * 0.6, inner = min(in1, in2);
        if (vWalk.x > 0.171 && inner < 0.0) discard;
        vec2 pf = fwidth(p);
        float wide = max(fwidth(vWalk.y), 1e-4), foot = max(pf.x, pf.y), k;
        vec3 c;
        if (block) {
          // granite blocks, a metre long
          k = floor(vWalk.y);
          float q = 0.5 - abs(fract(vWalk.y) - 0.5), one = fract(sin(mod(k, 200.0) * 12.9898) * 43758.5453), gap = (1.0 - smoothstep(0.004, 0.004 + wide, q)) * clamp(0.012 / wide, 0.0, 1.0);
          c = vec3(0.262, 0.255, 0.238) * (0.84 + 0.3 * one) * (0.5 + 0.5 * g1.g * 3.0) * (0.75 + 0.5 * g2.a);
          // (its foot dark with what the rain leaves there)
          c *= mix(0.55, 1.0, smoothstep(0.0, 0.03, vWalk.x + (g1.a - 0.5) * 0.02));
          c = mix(c, vec3(0.05, 0.046, 0.04), gap * 0.8);
        } else {
          // laid and mended a length at a time
          float len = vWalk.y / 4.6875, piece = fract(sin(mod(floor(len), 128.0) * 91.17) * 43758.5453), seam = (1.0 - smoothstep(0.004, 0.004 + wide, abs(fract(len + 0.5) - 0.5) * 4.6875)) * clamp(0.014 / wide, 0.0, 1.0);
          ${GRAIN}
          c = vec3(0.185, 0.18, 0.168) * mix(1.0, grain, 0.85) * (0.87 + 0.24 * piece) * (0.72 + 0.56 * g2.a) * (0.9 + 0.2 * g1.a);
          c *= 1.0 - 0.45 * seam;
          c *= 1.0 - 0.75 * clamp(g2.b * 0.62 * smoothstep(0.3, 0.45, piece), 0.0, 1.0);
          // sand behind the kerb and where it ends, damp at the foot of a wall
          float dirt = max((1.0 - smoothstep(0.0, 0.55, inner)) * 0.8, (1.0 - smoothstep(0.17, 0.2 + 0.09 * g1.a, vWalk.x)) * 0.75);
          c = mix(c, vec3(0.135, 0.12, 0.096) * (0.4 + 0.6 * g1.g * 3.0), dirt);
          c *= 1.0 - 0.42 * wall * (1.0 - smoothstep(0.0, 0.32, house + (g1.a - 0.5) * 0.4 + (g2.a - 0.5) * 0.3)) * smoothstep(-0.7, -0.35, house);
        }
        diffuseColor.rgb = c;
        if (uCapture > 0.5) { gl_FragColor = vec4(diffuseColor.rgb, 0.0); return; }
      }`);
  };
  m.customProgramCacheKey = () => 'pavement6';
  return withCloudShadow(m, 'pave');
}
