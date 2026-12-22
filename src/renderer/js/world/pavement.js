// The pavements of a village: only where houses stand by the road. A kerb of
// granite blocks and worn asphalt behind it; it comes out of the ground, goes
// back into it where the houses end or a road joins, and its far side is
// eaten by soil, moss and grass: nothing laid on the lawn like a slab.
import * as THREE from 'three';
import { withCloudShadow } from './weather.js';
import { urbanPoints } from './groundphoto.js';
import { groundUniforms, layerOf, CAPTURE } from './ground.js';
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

function findLevels(route, geo, junc) {
  const n = route.n, ds = route.ds, urban = urbanPoints(route, geo), raw = [new Uint8Array(n), new Uint8Array(n)];
  const out = [new Float32Array(n), new Float32Array(n)], wide = [new Float32Array(n), new Float32Array(n)];
  cache.set(route, { left: out[0], right: out[1], wideLeft: wide[0], wideRight: wide[1] });
  if (!geo || !geo.nBuildings || !urban.some((u) => u)) return cache.get(route);
  // the walls close to the road, every 2 m along them
  for (let i = 0; i < n; i++) {
    if (!urban[i]) continue;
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
          const s = lat > 0 ? 1 : 0;
          raw[s][i] = 1;
          // (it goes on a little under the wall)
          if (d < WIDEST && (!wide[s][i] || d + 0.35 < wide[s][i])) wide[s][i] = Math.max(0.9, d + 0.35);
        }
      }
    }
  }
  const gap = Math.round(22 / ds), more = Math.round(3 / ds), least = Math.round(12 / ds), slope = Math.max(1, 3 / ds);
  raw.forEach((R, side) => {
    // (from one house to the next its far side runs at a slant)
    const w = wide[side], st = 0.7 * ds;
    for (let i = 0; i < n; i++) w[i] = w[i] || WALK_W;
    for (let i = 1; i < n; i++) w[i] = Math.max(w[i], w[i - 1] - st);
    for (let i = n - 2; i >= 0; i--) w[i] = Math.max(w[i], w[i + 1] - st);
    const j = junc && (side ? junc.right : junc.left), on = new Uint8Array(n);
    // (from one house to the next, a little beyond the last one)
    for (let i = 0, last = -1e9; i < n; i++) {
      if (!R[i]) continue;
      for (let k = i - last <= gap ? last + 1 : Math.max(0, i - more); k <= Math.min(n - 1, i + more); k++) on[k] = 1;
      last = i;
    }
    for (let i = 0; i < n; i++) if (!urban[i] || (j && j[i] > 0.12) || (route.onRing && route.onRing[i])) on[i] = 0;
    for (let i = 0; i < n; i++) {
      if (!on[i]) continue;
      let e = i;
      while (e + 1 < n && on[e + 1]) e++;
      if (e - i >= least) for (let k = i; k <= e; k++) {
        const t = Math.min(1, (k - i) / slope, (e - k) / slope);
        out[side][k] = Math.max(0.001, t * t * (3 - 2 * t));
      }
      i = e;
    }
  });
  return cache.get(route);
}

// Across: metres from the edge of the road, height above the asphalt, normal
// (outward, up). The last ones go down into the ground.
const ACROSS = [
  [0, -0.05, -1, 0.05], [0.012, 0.115, -1, 0.15], [0.035, 0.135, -0.35, 1], [0.17, 0.138, 0, 1],
  [0.171, 0.13, 0, 1], [1.1, 0.145, 0, 1], [WALK_W + 0.1, 0.14, 0.1, 1], [WALK_W + 0.3, 0.02, 0.8, 0.6],
];
// (the same, W metres wide)
const at = (w, c, W) => (c < 5 ? w : c === 5 ? W * 0.76 : w + W - WALK_W);
export function pavements(route, geo, junc) {
  const levels = findLevels(route, geo, junc), out = [], Q = ACROSS.length, n = route.n;
  let mat = null;
  [levels.left, levels.right].forEach((up, side) => {
    const e = side ? 1 : -1, wide = side ? levels.wideRight : levels.wideLeft;
    for (let i0 = 0; i0 < n; i0++) {
      if (!up[i0]) continue;
      let i1 = i0;
      while (i1 + 1 < n && up[i1 + 1] && i1 - i0 < 400) i1++;
      const N = i1 - i0 + 1;
      if (N > 1) {
        const pos = new Float32Array(N * Q * 3), nor = new Float32Array(N * Q * 3), walk = new Float32Array(N * Q * 4), idx = [];
        for (let k = 0; k < N; k++) {
          const i = i0 + k, rx = -route.tz[i] * e, rz = route.tx[i] * e, W = wide[i];
          ACROSS.forEach(([w0, y0, no, nu], c) => {
            const o = (k * Q + c) * 3, p = (k * Q + c) * 4, w = at(w0, c, W), y = c > 4 && c < 7 ? y0 + 0.012 * (w - w0) : y0, l = Math.hypot(no, nu), d = ROAD_HALF + w;
            pos[o] = route.x[i] + rx * d - route.x[i0];
            // (its ends sink into the ground)
            pos[o + 1] = route.y[i] + SURFACE + (y > 0 ? -0.13 - 0.1 * w + (y + 0.13 + 0.1 * w) * up[i] : y);
            pos[o + 2] = route.z[i] + rz * d - route.z[i0];
            nor[o] = (rx * no) / l;
            nor[o + 1] = nu / l;
            nor[o + 2] = (rz * no) / l;
            walk[p] = w;
            walk[p + 1] = (i * route.ds) % 600;
            walk[p + 2] = up[i];
            walk[p + 3] = W;
          });
          if (!k) continue;
          for (let c = 0; c + 1 < Q; c++) {
            if (c === 3) continue; // (the kerb and the asphalt behind it)
            const a = (k - 1) * Q + c, b = a + Q;
            if (side) idx.push(a, a + 1, b, a + 1, b + 1, b);
            else idx.push(a, b, a + 1, a + 1, b, b + 1);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('aWalk', new THREE.BufferAttribute(walk, 4));
        g.setIndex(idx);
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, mat || (mat = material()));
        m.position.set(route.x[i0], 0, route.z[i0]);
        m.castShadow = m.receiveShadow = true;
        m.layers.enable(LAYER_GROUND);
        out.push(m);
      }
      i0 = i1;
    }
  });
  return out;
}

function material() {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundUniforms(), { uCapture: CAPTURE });
    sh.vertexShader = 'attribute vec4 aWalk;\nvarying vec4 vWalk;\nvarying vec3 vWorldP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWalk = aWalk;\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'uniform mediump sampler2DArray uGC;\nuniform sampler2D uNz;\nuniform float uCapture;\nvarying vec4 vWalk;\nvarying vec3 vWorldP;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec4 n = texture2D(uNz, vWorldP.xz / 19.0), f = texture2D(uNz, vWorldP.xz / 3.1), t = texture2D(uNz, vWorldP.xz / 0.9);
        // the far side and the ends: ragged, the ground takes over
        // (against a wall it stops at the wall)
        float wall = smoothstep(1.5, 1.75, vWalk.w), foot = vWalk.w - 0.35 - vWalk.x;
        float in1 = vWalk.w - vWalk.x + mix((f.b - 0.5) * 0.75 + (n.g - 0.5) * 0.5 + (t.r - 0.5) * 0.16, 0.5, wall);
        float in2 = (vWalk.z - 0.12) * 3.0 + (f.g - 0.5) * 1.6 + (t.g - 0.5) * 0.4, inner = min(in1, in2);
        if (vWalk.x > 0.171 && inner < 0.0) discard;
        vec2 p = vec2(vWalk.x + vWorldP.y, vWalk.y);
        vec4 a = texture(uGC, vec3(p / 3.125, ${layerOf('ASPHALT')}.0)), b = texture(uGC, vec3(p.yx / 1.5, ${layerOf('SCREE')}.0)), s = texture(uGC, vec3(vWorldP.xz / 1.25, ${layerOf('SPROUT')}.0));
        float wide = max(fwidth(vWalk.y), 1e-4), grows = 0.0;
        if (vWalk.x < 0.1705) {
          // granite blocks, a metre long
          float k = floor(vWalk.y), q = abs(fract(vWalk.y) - 0.5) * 2.0;
          float one = fract(sin(k * 12.9898) * 43758.5453), gap = smoothstep(0.985 - wide, 0.992, q) * clamp(0.012 / wide, 0.0, 1.0);
          vec3 c = vec3(0.235, 0.23, 0.215) * (0.8 + 0.35 * one) * (0.55 + 2.1 * dot(b.rgb, vec3(0.333))) * (0.75 + 0.5 * f.r);
          diffuseColor.rgb = mix(c, vec3(0.05, 0.046, 0.04), gap * 0.85);
          diffuseColor.rgb = mix(diffuseColor.rgb, s.rgb * vec3(0.8, 0.85, 0.7), (1.0 - smoothstep(0.1, 0.6, in2)) * 0.7);
        } else {
          // worn asphalt, lighter than the road's; along the kerb some dirt,
          // on its far side soil, moss, then grass that comes over it
          // (laid and mended a length at a time)
          float len = vWalk.y / 4.7 + (n.b - 0.5) * 0.02, piece = fract(sin(floor(len) * 91.17) * 43758.5453), seam = clamp(0.014 / max(wide, 0.004), 0.0, 1.0) * (1.0 - smoothstep(0.004, 0.004 + wide, abs(fract(len + 0.5) - 0.5) * 4.7));
          vec3 c = a.rgb * vec3(1.45, 1.42, 1.38) * (0.75 + 0.5 * n.r) * (0.85 + 0.3 * f.g) * (0.86 + 0.28 * piece) * (1.0 - 0.5 * seam);
          float dirt = 1.0 - smoothstep(0.05, 0.5, inner + (a.a - 0.4) * 0.3), kerb = (1.0 - smoothstep(0.17, 0.225, vWalk.x)) * 0.6;
          vec3 soil = mix(s.rgb, vec3(0.055, 0.075, 0.024) * (0.5 + a.a), 0.35 + 0.4 * f.r);
          // (at the foot of a wall: dark and damp, a little moss)
          dirt = max(dirt, wall * 0.75 * (1.0 - smoothstep(0.0, 0.3, foot + (f.b - 0.5) * 0.5)));
          diffuseColor.rgb = mix(c, soil, clamp(max(dirt, kerb), 0.0, 1.0));
          grows = smoothstep(0.35, 0.95, dirt) * mix(0.75, 0.4, wall);
        }
        if (uCapture > 0.5) { gl_FragColor = vec4(diffuseColor.rgb, floor(grows * 31.0) + 0.42); return; }
      }`);
  };
  m.customProgramCacheKey = () => 'pavement3';
  return withCloudShadow(m, 'pave');
}
