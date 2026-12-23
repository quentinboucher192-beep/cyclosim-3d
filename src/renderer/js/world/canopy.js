// The forests seen from afar. The aerial photo of the mountains around has a
// point every 7 m: stretched on a slope it is a green blur. This picture of
// the tops of the trees, 96 x 96 m, gives them back their relief: which way
// each point of the canopy faces, how much light reaches it, and the tint of
// each tree. Used at several sizes: trees, clumps, folds of the ground.
import * as THREE from 'three';
import { mulberry32, TileNoise } from './noise.js';
import { paint, painting } from './slices.js';

const N = 256, SIZE = 96, GRID = 17; // points a side, metres, trees a side

let tex = null;

export function canopyTexture(anisotropy = 8) {
  if (tex && (tex.version || tex.userData.asked === painting.for)) return tex;
  tex = new THREE.DataTexture(null, N, N, THREE.RGBAFormat);
  tex.userData.asked = painting.for;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  paint(paintCanopy(tex), 'horizon');
  return tex;
}
function* paintCanopy(tex) {
  const rnd = mulberry32(2207), trees = [], S = SIZE / GRID;
  for (let k = 0; k < GRID * GRID; k++) {
    const fir = rnd() < 0.62;
    trees.push({ x: rnd() * 0.9 + 0.05, z: rnd() * 0.9 + 0.05, fir, r: fir ? 2.5 + 1.5 * rnd() : 3.2 + 2 * rnd(), h: (fir ? 8.5 : 4.6) * (0.65 + 0.6 * rnd()), up: 2.5 * rnd(), tint: fir ? 0.35 * rnd() : 0.45 + 0.55 * rnd(), a: rnd() * 6.28, n: 5 + ((rnd() * 4) | 0) });
  }
  const H = new Float32Array(N * N), T = new Uint8Array(N * N), lumps = new TileNoise(9, 24, 3);
  for (let j = 0; j < N; j++) {
    if (j % 8 === 0) yield;
    const z = ((j + 0.5) / N) * GRID, cj = Math.floor(z);
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * GRID, ci = Math.floor(x);
      let best = 0, tint = 40;
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const t = trees[((cj + b + GRID) % GRID) * GRID + ((ci + a + GRID) % GRID)];
          const dx = (x - ci - a - t.x) * S, dz = (z - cj - b - t.z) * S, d = Math.hypot(dx, dz) / t.r;
          if (d >= 1.12) continue;
          // (a fir: a cone with its branches; a broadleaf: a lumpy dome)
          const e = t.fir ? 1 - d * (1 + 0.12 * Math.sin(Math.atan2(dz, dx) * t.n + t.a)) : Math.sqrt(Math.max(0, 1.26 - d * d)) - 0.35;
          const h = t.up + t.h * Math.max(0, e);
          if (e > 0 && h > best) {
            best = h;
            tint = 30 + t.tint * 200;
          }
        }
      }
      H[j * N + i] = best + (best > 0 ? 0.9 : 0.3) * lumps.fbm(i / N, j / N);
      T[j * N + i] = tint;
    }
  }
  const data = new Uint8Array(N * N * 4), k = N / SIZE / 2;
  for (let j = 0; j < N; j++) {
    if (j % 64 === 0) yield;
    for (let i = 0; i < N; i++) {
      const o = j * N + i, l = H[j * N + ((i + N - 1) % N)], r = H[j * N + ((i + 1) % N)], u = H[((j + N - 1) % N) * N + i], d = H[((j + 1) % N) * N + i];
      const nx = (l - r) * k, nz = (u - d) * k, len = Math.hypot(nx, 1, nz);
      data[o * 4] = 127.5 + (127.5 * nx) / len;
      data[o * 4 + 1] = 127.5 + (127.5 * nz) / len;
      // (the light goes down between the trees less and less)
      data[o * 4 + 2] = 255 * Math.min(1, 0.12 + 0.88 * (Math.max(0, H[o]) / 9) ** 0.8);
      data[o * 4 + 3] = T[o];
    }
  }
  tex.image.data = data;
  tex.needsUpdate = true;
}

export const CANOPY_HEAD = `
uniform sampler2D uCanopy;
vec3 canopyN = vec3(0.0);
// Two pictures of different sizes, turned, the highest trees of both: no
// repetition to be seen. xy: the way it faces, z: light, w: tint.
vec4 canopy(vec2 p, float s) {
  vec4 a = texture2D(uCanopy, p / s), b = texture2D(uCanopy, vec2(p.y, -p.x) / (s * 1.379) + 0.37);
  a.xy = a.xy * 2.0 - 1.0;
  b.xy = vec2(-b.y, b.x) * vec2(2.0) + vec2(1.0, -1.0);
  return mix(a, b, smoothstep(-0.12, 0.12, b.z - a.z));
}
`;

// raw: the photo as it is. Fills canopyN, how the light must be turned.
export const CANOPY_GLSL = `
{
  float rl = dot(raw, vec3(0.299, 0.587, 0.114));
  float wood = (1.0 - smoothstep(0.05, 0.115, rl)) * smoothstep(-0.12, 0.06, (raw.g - raw.r) / max(raw.g, 1e-3)) * (1.0 - smoothstep(1950.0, 2250.0, vWorldY));
  vec4 folds = canopy(vWorldXZ, 2650.0);
  canopyN.xz = folds.xy * 0.22;
  vec4 clump = canopy(vWorldXZ, 560.0);
  canopyN.xz += clump.xy * mix(0.1, 0.4, wood);
  if (wood > 0.01) {
    vec4 t = canopy(vWorldXZ, 96.0);
    canopyN.xz += t.xy * 0.85 * wood;
    // (the shade of the mountain and of the trees is in the photo already)
    vec3 leaf = mix(vec3(0.024, 0.04, 0.02), vec3(0.052, 0.072, 0.024), clamp(t.w * 0.75 + (clump.w - 0.4) * 0.5, 0.0, 1.0));
    vec3 c = mix(diffuseColor.rgb, leaf * (0.55 + 9.0 * rl), 0.62);
    diffuseColor.rgb = mix(diffuseColor.rgb, c * (0.3 + 1.5 * t.z) * (0.72 + 0.6 * clump.z), wood);
  }
}
`;
