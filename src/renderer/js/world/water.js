// Rivers and lakes (IGN BD TOPO).
// - The waves come from a picture of their slopes that repeats without a
//   seam, read at several sizes. What is smaller than a pixel is not dropped:
//   it makes the mirror rougher, so the water stays quiet in the distance
//   instead of crackling.
// - A lake mirrors what stands across it: the scene is drawn a second time,
//   small, as seen from under the surface. In low quality, and on the rivers,
//   a small picture of the land all around does (skyline.js).
// - The water is as deep as the ground dug under it (shores.js): clear over
//   the pebbles of its bed along the banks, then green, then dark. Its edge
//   goes around the stones.
import * as THREE from 'three';
import { WIND, NOISE_GLSL } from './sky.js';
import { DAY } from './day.js';
import { LAYER_TALL } from './terrain.js';
import { NARROW, waterBox, lakeLevel, riverShape, riverWidth, riverY } from './waterways.js';
import { shoresOf, depthAt, sandAt, SHORE_R } from './shores.js';
import { layBridges, bridgeSample } from './bridges.js';
import { Skyline, LAND_TOP, LAND_ROWS } from './skyline.js';
import { Reeds, feetSample } from './reeds.js';
import { RiverStones, sowStones } from './riverstones.js';
import { groundUniforms, layerOf, lookOf } from './ground.js';
import { mulberry32 } from './noise.js';
import { dress, piecesOf } from './torrents.js';
import { torrentMaterials, laceTexture } from './torrentmats.js';
import { boulderJob, disposeBoulders } from './boulders.js';
import { atOnce, paint } from './slices.js';
import { patch } from './warmup.js';

// ---------------------------------------------------------------- waves ---
const WAVE_N = 256;

// A square of water raised by a light wind blowing along +x, which repeats
// without a seam (whole numbers of waves): slopes along x and y, slopes
// squared (their mean over a pixel says what the pixel no longer shows) and
// height; slopes and height have a root mean square of 1.
// (painted a little at a time, see paint() in slices.js)
function waveTexture(anisotropy) {
  const tex = new THREE.DataTexture(null, WAVE_N, WAVE_N, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.min(8, anisotropy || 1);
  paint(waves(tex), 'eau');
  return tex;
}
function* waves(tex) {
  const N = WAVE_N, A = N - 1, sx = new Float32Array(N * N), sy = new Float32Array(N * N), h = new Float32Array(N * N);
  const cos = new Float32Array(N), sin = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    cos[i] = Math.cos((i / N) * Math.PI * 2);
    sin[i] = Math.sin((i / N) * Math.PI * 2);
  }
  const rnd = mulberry32(90210), COUNT = 120;
  for (let i = 0; i < COUNT; i++) {
    const f = 3 * Math.pow(17, (i + rnd()) / COUNT); // 3 to 51 waves across the square
    const turn = Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(rnd() * Math.PI * 2) * (0.45 + (0.4 * i) / COUNT); // the shorter, the more scattered
    const kx = Math.round(f * Math.cos(turn)), ky = Math.round(f * Math.sin(turn)), k = Math.hypot(kx, ky);
    const ph = Math.floor(rnd() * N);
    if (!k) continue;
    yield;
    const ux = kx / k, uy = ky / k, uh = 9 / k;
    for (let y = 0, o = 0; y < N; y++) {
      let a = (ky * y + ph) & A;
      for (let x = 0; x < N; x++, o++) {
        const c = cos[a];
        sx[o] += ux * c;
        sy[o] += uy * c;
        h[o] += uh * sin[a];
        a = (a + kx) & A;
      }
    }
  }
  yield;
  let vh = 0;
  for (let o = 0; o < N * N; o++) vh += h[o] * h[o];
  vh = 1 / Math.sqrt(vh / (N * N));
  // sharper crests, flatter troughs
  let vs = 0;
  for (let o = 0; o < N * N; o++) {
    h[o] *= vh;
    const k = Math.max(0.3, 1 + 0.28 * h[o]);
    sx[o] *= k;
    sy[o] *= k;
    vs += sx[o] * sx[o] + sy[o] * sy[o];
  }
  vs = 1 / Math.sqrt(vs / (N * N));
  yield;
  let level = new Float32Array(N * N * 4);
  for (let o = 0; o < N * N; o++) {
    const a = sx[o] * vs, b = sy[o] * vs;
    level[o * 4] = a;
    level[o * 4 + 1] = b;
    level[o * 4 + 2] = a * a + b * b;
    level[o * 4 + 3] = h[o];
  }
  const half = function* (v) {
    const out = new Uint16Array(v.length);
    for (let i = 0; i < v.length; i++) {
      if (i % 32768 === 0) yield;
      out[i] = THREE.DataUtils.toHalfFloat(v[i]);
    }
    return out;
  };
  const mipmaps = [];
  for (let n = N; ; n >>= 1) {
    mipmaps.push({ data: yield* half(level), width: n, height: n });
    if (n === 1) break;
    const m = n >> 1, next = new Float32Array(m * m * 4);
    for (let y = 0; y < m; y++) {
      for (let x = 0; x < m; x++) {
        const o = (y * m + x) * 4, a = (2 * y * n + 2 * x) * 4, b = a + n * 4;
        for (let c = 0; c < 4; c++) next[o + c] = (level[a + c] + level[a + 4 + c] + level[b + c] + level[b + 4 + c]) / 4;
      }
    }
    level = next;
  }
  tex.image.data = mipmaps[0].data;
  tex.mipmaps = mipmaps;
  tex.needsUpdate = true;
}

// ---------------------------------------------------------------- depth ---
const SHORE_N = 320, SHORE_CELL = 1.6, SHELF = 52; // (the pale shelf along a lake ends before that)
const FAR_N = 256, FAR_CELL = 12;

// Around the rider, a picture of 512 x 512 m made again every 48 m: how deep
// the water is (m; less than nothing on the banks), how much of its bed is
// sand (less than nothing: how white the water is, behind the stones of a
// river). And, for the lakes, one of 3 km, coarser: the shelf along the shores
// that are farther away.
export class DepthMap {
  constructor(shores, slices, { n = SHORE_N, cell = SHORE_CELL, far = false } = {}) {
    this.shores = shores;
    this.slices = slices;
    this.n = n;
    this.cell = cell;
    this.far = far;
    const N = n;
    this.data = new Uint16Array(N * N * 2);
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGFormat, THREE.HalfFloatType);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.at = new THREE.Vector3(1e9, 1e9, 1 / (N * cell)); // corner, 1 / size
    this.c = null;
    this.busy = false;
    this.rivers = null; // those whose stones are laid (see riverstones.js)
  }

  // The white water behind the stones, in this.F.
  *_wakes(x0, z0) {
    const N = this.n, C = this.cell, S = N * C, F = (this.F ??= new Float32Array(N * N));
    F.fill(0);
    let count = 0;
    for (const w of this.rivers) for (const b of w.stones) {
      if (++count % 60 === 0) yield;
      if (b.d < 0.3 || b.x < x0 - 9 || b.x > x0 + S + 9 || b.z < z0 - 9 || b.z > z0 + S + 9) continue;
      const long = 0.8 + (0.7 + 2.2 * b.fast) * b.s, r = Math.min(9, 2.4 * long), mx = b.x + b.fx * r * 0.45, mz = b.z + b.fz * r * 0.45, e = r * 0.6 + b.s;
      for (let j = Math.max(0, Math.floor((mz - e - z0) / C)); j <= Math.min(N - 1, Math.floor((mz + e - z0) / C)); j++) {
        for (let i = Math.max(0, Math.floor((mx - e - x0) / C)); i <= Math.min(N - 1, Math.floor((mx + e - x0) / C)); i++) {
          const dx = x0 + (i + 0.5) * C - b.x, dz = z0 + (j + 0.5) * C - b.z, al = dx * b.fx + dz * b.fz, ac = (dz * b.fx - dx * b.fz) / (0.35 + 0.45 * b.s + 0.2 * Math.max(0, al));
          const f = (0.25 + 0.75 * b.fast) * Math.min(1, 0.55 + 0.4 * b.s) * Math.exp(-ac * ac - (al > 0 ? al / long : (al * al) / (0.4 * b.s * b.s + 0.3)));
          if (f > F[j * N + i]) F[j * N + i] = f;
        }
      }
    }
  }

  // (a job, see slices.js)
  *_draw(x, z) {
    const N = this.n, C = this.cell, S = N * C, S1 = this.shores, far = this.far;
    // (always the same points of the ground: the edge does not swim)
    const x0 = Math.floor((x - S / 2) / C) * C, z0 = Math.floor((z - S / 2) / C) * C;
    this.D ??= new Float32Array(N * N);
    this.W ??= new Int16Array(N * N);
    const { D, W, data } = this;
    if (!(yield* S1.raster(x0 + C / 2, z0 + C / 2, N, N, C, S1.lakes ? SHELF : SHORE_R, D, W))) return void this.at.set(1e9, 1e9, 1 / S);
    const half = THREE.DataUtils.toHalfFloat, dry = half(-1), wakes = !far && this.rivers && this.rivers.length > 0;
    if (wakes) yield* this._wakes(x0, z0);
    const F = this.F;
    for (let r = 0, o = 0; r < N; r++) {
      if (r % 12 === 11) yield;
      for (let c = 0; c < N; c++, o++) {
        const w = W[o] && S1.list[W[o] - 1], px = x0 + (c + 0.5) * C, pz = z0 + (r + 0.5) * C;
        data[o * 2] = w ? half(far ? Math.max(0.3, depthAt(D[o], w, px, pz)) : depthAt(D[o], w, px, pz)) : far ? half(8) : dry;
        data[o * 2 + 1] = wakes && F[o] > 0.02 ? half(-F[o]) : w && !far && D[o] < 16 ? half(sandAt(w, px, pz)) : 0;
      }
    }
    this.at.set(x0, z0, 1 / S);
    this.tex.needsUpdate = true;
  }

  update(x, z, sync) {
    if (this.busy || !this.shores || (this.c && Math.abs(x - this.c[0]) < 48 && Math.abs(z - this.c[1]) < 48)) return;
    this.c = [x, z];
    if (sync || !this.slices) return void atOnce(this._draw(x, z));
    this.busy = true;
    const end = () => (this.busy = false);
    this.slices.do(this._draw(x, z), 'eau').then(end, end);
  }
}

// --------------------------------------------------------------- mirror ---
// The scene as a lake mirrors it: seen from under its surface.
const UNDER = new THREE.Color('#41535a');
const HIDDEN = 8; // (pictures) without any of its water in them: a lake behind a hill

// Asks the graphics card whether something of this mesh was in the picture
// (never waited for: the answer comes two or three pictures later).
class Watch {
  constructor(mesh, water) {
    this.last = 0; // the last picture where it was seen
    this.away = true; // out of the view
    this.query = null;
    this.state = 0; // 0: nothing asked, 1: being drawn, 2: the answer is on its way
    mesh.onBeforeRender = (renderer, scene, camera) => {
      if (camera !== water.eye || this.state) return;
      const gl = (this.gl = renderer.getContext());
      this.query ??= gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query);
      this.state = 1;
    };
    mesh.onAfterRender = () => {
      if (this.state !== 1) return;
      this.gl.endQuery(this.gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      this.state = 2;
    };
  }

  // n: the number of this picture
  seen(n, inView) {
    const { gl, query } = this;
    if (this.state === 2 && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (gl.getQueryParameter(query, gl.QUERY_RESULT)) this.last = n;
      this.state = 0;
    }
    // (it comes into the view: seen, until the card says it is not)
    if (inView && this.away) this.last = n;
    this.away = !inView;
    return inView && n - this.last <= HIDDEN;
  }

  dispose() {
    if (this.query) this.gl.deleteQuery(this.query);
  }
}

class Mirror {
  constructor(tall) {
    this.rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    // (in real light, like the scene itself: the materials then use the very
    // same programs and nothing more has to be compiled)
    this.rt.texture.anisotropy = 16;
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(0);
    if (tall) this.cam.layers.enable(LAYER_TALL);
    this.matrix = new THREE.Matrix4();
    this._v = new THREE.Vector3();
    this._plane = new THREE.Plane();
    this._c = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this.last = -1e9; // the picture it was drawn for, from where
    this.level = NaN;
    this.at = new THREE.Vector3();
    this.look = new THREE.Vector3();
  }

  // Must it be drawn again? What a lake mirrors is far away: it changes little
  // from one picture to the next (the water moves over it all the same).
  stale(n, camera, level, far) {
    const e = camera.matrixWorld.elements, v = this._v;
    const same = level === this.level && n - this.last < (far < 120 ? 2 : far < 800 ? 3 : 5) && v.set(e[12], e[13], e[14]).distanceTo(this.at) < 2.5 && v.set(e[8], e[9], e[10]).dot(this.look) > 0.9996;
    if (same) return false;
    this.last = n;
    this.level = level;
    this.at.set(e[12], e[13], e[14]);
    this.look.set(e[8], e[9], e[10]);
    return true;
  }

  draw(renderer, scene, camera, level, hide, sky, width) {
    const cam = this.cam, aspect = camera.aspect || 1.6;
    const w = Math.max(16, Math.round(width)), h = Math.max(16, Math.round(width / aspect));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    cam.position.set(e[12], 2 * level - e[13], e[14]);
    cam.up.set(e[4], -e[5], e[6]);
    cam.lookAt(this._v.set(e[12] - e[8], 2 * level - (e[13] - e[9]), e[14] - e[10]));
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateMatrixWorld();
    // (a little wider than the view: the waves look beyond its edges)
    const P = cam.projectionMatrix.copy(camera.projectionMatrix).elements;
    P[0] /= 1.15;
    P[5] /= 1.15;
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // nothing from under the surface: it becomes the near plane (Lengyel)
    this._plane.normal.set(0, 1, 0);
    this._plane.constant = -level;
    this._plane.applyMatrix4(cam.matrixWorldInverse);
    const c = this._c.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const q = this._q.set((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    if (renderer.capabilities.reversedDepthBuffer) {
      // (depth 1 on the plane, 0 far away)
      cam._reversedDepth = true;
      q.w = 1 / camera.far;
      c.multiplyScalar(-1 / c.dot(q));
      P[2] = c.x;
      P[6] = c.y;
      P[10] = c.z - 1;
      P[14] = c.w;
    } else {
      c.multiplyScalar(2 / c.dot(q));
      P[2] = c.x;
      P[6] = c.y;
      P[10] = c.z + 1;
      P[14] = c.w;
    }
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    const off = [];
    for (const o of hide) {
      if (o && o.visible) {
        o.visible = false;
        off.push(o);
      }
    }
    const at = sky.dome.position.clone();
    sky.dome.position.copy(cam.position);
    const auto = renderer.shadowMap.autoUpdate, back = scene.background;
    renderer.shadowMap.autoUpdate = false;
    // (under the horizon, where nothing is drawn: water, not the pale sky)
    scene.background = UNDER;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    scene.background = back;
    sky.dome.position.copy(at);
    for (const o of off) o.visible = true;
  }

  dispose() {
    this.rt.dispose();
  }
}

// -------------------------------------------------------------- shaders ---
const vert = `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec3 vWP;
#ifndef LAKE
attribute vec2 aBank; // banks (sine), slope
attribute vec2 aFlow;
attribute vec2 aRun; // across, along (see riverShape)
varying vec2 vBank;
varying vec2 vFlow;
varying vec2 vRun;
#endif
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  #ifndef LAKE
  vBank = aBank;
  vFlow = aFlow;
  vRun = aRun;
  #endif
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;

// a direction turned from the wind's, as a GLSL vec2
const turned = (deg) => {
  const a = Math.atan2(WIND.z, WIND.x) + (deg * Math.PI) / 180;
  return `vec2(${Math.cos(a).toFixed(5)}, ${Math.sin(a).toFixed(5)})`;
};

const vec3 = (l, k) => `vec3(${l.map((v) => (v * k).toFixed(4)).join(', ')})`;
const PEBBLES = lookOf('PEBBLES'), FINE = lookOf('SAND') || lookOf('GRAVEL'), SANDY = vec3(FINE.mean, FINE.gain * 1.15), MEAN = PEBBLES.mean.map((v) => v.toFixed(4)).join(', ');
const frag = `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uSunK;
uniform vec3 uSun;
uniform sampler2D uWaves;
uniform sampler2D uShore;
uniform vec3 uShoreAt;
#ifdef LAKE
uniform sampler2D uShelf; // the same, coarser, farther away
uniform vec3 uShelfAt;
#endif
uniform sampler2D uLand; // the land all around (skyline.js)
uniform vec3 uLandAt;
uniform sampler2D uLace; // foam (torrentmats.js)
uniform mediump sampler2DArray uGC; // the pictures of the ground
varying vec3 vWP;
#ifdef MIRROR
uniform sampler2D uMirror;
uniform mat4 uMirrorM;
uniform vec4 uMirrorK; // level of the lake it was drawn for (y), height of a radian in the picture, a pixel of the view
#endif
#ifndef LAKE
varying vec2 vBank;
varying vec2 vFlow;
varying vec2 vRun;
#endif
#ifdef LITE
#define FACETS 2
#else
#define FACETS 3
#endif
${NOISE_GLSL}
// what a white surface sends back: the lights of the scene (world.js) / pi
#define SUNLIGHT (vec3(0.764, 0.685, 0.564) * dySunK.rgb)
#define SKYLIGHT (vec3(0.285, 0.327, 0.398) * dySkyK.rgb)
// Waves of one size (a square of len metres) travelling along r at v m/s:
// their slopes along the world's x and z and, in z, the variance of what is
// too small to be seen from here. w: root mean square of the slopes.
vec2 pdx, pdy; // how p changes from a pixel to the next
float wH = 0.0; // height of the last ones read
vec3 waves(vec2 p, vec2 r, float len, float v, float w) {
  mat2 M = mat2(r.x, -r.y, r.y, r.x);
  float k = 1.27 / len; // (a little softer than the pixel)
  vec4 m = textureGrad(uWaves, (M * p - vec2(v * uTime, 0.0)) / len, M * pdx * k, M * pdy * k);
  wH = m.w;
  return vec3((r * m.x + vec2(-r.y, r.x) * m.y) * w, max(m.z - dot(m.xy, m.xy), 0.0) * w * w);
}
// A colour of the screen, back to the light it stands for (the inverse of
// three.js's ACES curve): the sky and the mirrored picture are drawn as seen.
vec3 toLight(vec3 c) {
  #ifdef TONE_MAPPING
  const mat3 O = mat3(0.643038, 0.059269, 0.005962, 0.311187, 0.931436, 0.063929, 0.045775, 0.009295, 0.930118);
  const mat3 I = mat3(1.764741, -0.147028, -0.036337, -0.675778, 1.160252, -0.162436, -0.088963, -0.013224, 1.198773);
  vec3 y = clamp(O * c, 0.0, 0.98);
  vec3 a = 1.0 - 0.983729 * y, b = 0.432951 * y - 0.0245786;
  vec3 v = (b + sqrt(b * b + 4.0 * a * (0.238081 * y + 0.000090537))) / (2.0 * a);
  return max(I * v, vec3(0.0)) * 0.6 / toneMappingExposure;
  #else
  return c;
  #endif
}
// What the water mirrors in the direction R (spread: how much of the
// elevation, in radians, this reading stands for).
vec3 mirrored(vec3 R, float spread) {
  #ifdef MIRROR
  if (abs(vWP.y - uMirrorK.x) < 0.3) {
    vec4 q = uMirrorM * vec4(vWP + R * 500.0, 1.0);
    vec2 uv = clamp(q.xy / max(q.w, 1e-3), 0.002, 0.998);
    vec3 c = textureGrad(uMirror, uv, vec2(uMirrorK.z * 1.6, 0.0), vec2(0.0, uMirrorK.w * 1.6 + spread * uMirrorK.y)).rgb;
    return c.r + c.g + c.b < 1e5 ? clamp(c, 0.0, 6.0) : fogColor;
  }
  #endif
  // (the land is not at the end of the world: the far shore is higher seen
  // from the water at its foot; it is farther across a lake)
  #ifdef LAKE
  const float ACROSS = 2400.0;
  #else
  const float ACROSS = 420.0;
  #endif
  vec3 q = R * ACROSS + vec3(vWP.x - uLandAt.x, 0.0, vWP.z - uLandAt.z);
  float h = clamp(q.y / max(length(q), 1e-3), 0.0, ${LAND_TOP.toFixed(1)}), v = sqrt(h / ${LAND_TOP.toFixed(1)});
  vec4 land = textureLod(uLand, vec2(atan(q.z, q.x) * 0.1591549, v), log2(1.0 + spread * ${(LAND_ROWS * 0.45).toFixed(1)} / max(v, 0.12)));
  #ifdef LAKE
  land.rgb *= dyAllK.rgb;
  #else
  // (the banks of a river, their bushes, stand over it)
  float s = 0.5 * spread + 0.02;
  land = mix(vec4(vec3(0.03, 0.042, 0.02) * dyAllK.rgb, 1.0), vec4(land.rgb * dyAllK.rgb, land.a), smoothstep(vBank.x * 0.25 - s, vBank.x * 0.7 + s, R.y));
  #endif
  return mix(skyColor(R), land.rgb, land.a);
}
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = vWP.xz;
  pdx = dFdx(p);
  pdy = dFdy(p);
  #ifndef LAKE
  vec2 rx = dFdx(vRun), ry = dFdy(vRun);
  #endif
  vec3 V = cameraPosition - vWP;
  float dist = length(V);
  V /= dist;
  float flatV = max(length(V.xz), 1e-4), px = max(length(pdx), length(pdy));
  // ---- how deep it is here (far from the rider it does not matter)
  #ifdef LAKE
  const float DEEP = 8.0;
  #else
  float DEEP = min(3.0, 0.07 / vBank.x);
  #endif
  vec2 su = (p - uShoreAt.xy) * uShoreAt.z, sb = abs(su - 0.5);
  float away = smoothstep(0.4, 0.49, max(sb.x, sb.y)), h = DEEP, sand = 0.0, wake = 0.0;
  if (away < 1.0) {
    vec2 q = textureLod(uShore, su, 0.0).rg;
    h = q.x;
    sand = smoothstep(0.35, 0.65, q.y);
    wake = max(-q.y, 0.0) * (1.0 - away);
  }
  #ifdef LAKE
  if (away > 0.0) {
    vec2 sf = (p - uShelfAt.xy) * uShelfAt.z, sc = abs(sf - 0.5);
    h = mix(h, mix(textureLod(uShelf, sf, 0.0).r, DEEP, smoothstep(0.42, 0.49, max(sc.x, sc.y))), away);
  }
  #else
  h = mix(h, DEEP, away);
  #endif
  if (h < -0.3) discard; // (well under the bank)
  // ---- the waves: at two scales and more, along the wind on a lake, with the
  // current on a river
  float shallow = smoothstep(0.0, 1.1, h);
  #ifdef LAKE
  // (none is long: from far they melt together, and the lake looks wide)
  // (px: how much water a pixel covers. Waves thinner than that are only light)
  vec3 g = px < 5.0 ? waves(p, ${turned(-23)}, 9.7, 1.3, 0.085) : vec3(0.0, 0.0, 0.0072);
  #ifdef LITE
  float fine = 1.0 - smoothstep(17.0, 23.0, dist);
  g.xy *= 1.2;
  g.z *= 1.44;
  #else
  float fine = 1.0 - smoothstep(13.0, 28.0, dist);
  g += px < 7.0 ? waves(p, ${turned(8)}, 14.3, 1.6, 0.055) : vec3(0.0, 0.0, 0.003);
  #endif
  g += px < 1.7 ? waves(p, ${turned(31)}, 3.3, 0.75, 0.065) : vec3(0.0, 0.0, 0.0042);
  float ripple = wH;
  if (fine > 0.0) g += fine * waves(p, ${turned(-11)}, 1.15, 0.42, 0.075);
  // the wind comes in gusts: long lanes of ripples, blue with the sky, between
  // smooth ones that mirror the land. (The heights of the same picture, read
  // very large: what is too thin to be seen from here is already even there)
  // (from far away one sees the largest ones only)
  const vec2 LANE = vec2(1.0 / 1730.0, 1.0 / 610.0), LONG = vec2(1.0 / 9100.0, 1.0 / 3700.0);
  vec2 wp = vec2(dot(p, ${turned(0)}), dot(p, ${turned(90)})), wx = vec2(dot(pdx, ${turned(0)}), dot(pdx, ${turned(90)})), wy = vec2(dot(pdy, ${turned(0)}), dot(pdy, ${turned(90)}));
  // (nor at one's feet)
  float wide = smoothstep(300.0, 560.0, dist), gust = 0.0;
  wp -= vec2(uTime * 1.5, 90.0 * sin(wp.x / 530.0));
  if (wide < 1.0 && fine < 1.0) gust += (1.0 - wide) * (1.0 - fine) * textureGrad(uWaves, wp * LANE, wx * LANE, wy * LANE).w;
  if (wide > 0.0) gust += wide * textureGrad(uWaves, wp * LONG, wx * LONG, wy * LONG).w;
  float amp = mix(0.5, 1.35, smoothstep(-1.5, 1.0, gust)) * mix(0.45, 1.0, shallow);
  g.xy *= amp;
  g.z *= amp * amp;
  const vec3 DEEPC = vec3(0.009, 0.048, 0.072), FILTER = vec3(0.62, 0.2, 0.19);
  // (it laps at the edge)
  h += 0.022 * sin(uTime * 1.3 + 5.0 * vnoise(p * 0.23)) * (1.0 - shallow);
  #else
  // the ripples run with the current. Turning them little by little along a
  // bend would shear them to pieces: they are mixed between two of 24 fixed
  // directions instead
  #ifdef LITE
  const float TURN = 0.08;
  #else
  const float TURN = 0.25;
  #endif
  float an = atan(vFlow.y, vFlow.x) * ${(24 / (Math.PI * 2)).toFixed(5)}, a0 = floor(an), af = smoothstep(0.5 - TURN, 0.5 + TURN, an - a0);
  vec2 r0 = vec2(cos(a0 * ${((Math.PI * 2) / 24).toFixed(6)}), sin(a0 * ${((Math.PI * 2) / 24).toFixed(6)}));
  vec2 r1 = vec2(cos((a0 + 1.0) * ${((Math.PI * 2) / 24).toFixed(6)}), sin((a0 + 1.0) * ${((Math.PI * 2) / 24).toFixed(6)}));
  vec2 fr = normalize(mix(r0, r1, af));
  // the current: long streaks go with it, wrinkled ones between smooth ones;
  // where the river slopes or its bed rises it breaks up into riffles. (The
  // water goes as fast everywhere in vRun, stretched where the river is
  // faster: a picture at a speed that changes would tear)
  // (a wide one, in the plain, is calm: the wind draws long lanes on it, and the
  // smooth ones mirror the trees of the far bank)
  float broad = 1.0 - smoothstep(0.022, 0.057, vBank.x);
  vec2 LINES = vec2(1.0 / 12.0, 1.0 / 58.0) * (1.0 - 0.84 * broad);
  vec4 cur = textureGrad(uWaves, vec2(vRun.x * LINES.x, vRun.y * LINES.y - fract(1.1 * uTime * LINES.y)), rx * LINES, ry * LINES);
  // (seen from afar, the square of waves shows as stripes, all alike: wide
  // patches, calm or wrinkled, that never repeat take over)
  float afar = smoothstep(7.0, 32.0, dist);
  float patches = 1.6 * (vnoise(vRun * vec2(0.14, 0.031) + 3.7) + 0.6 * vnoise(vRun * vec2(0.37, 0.085) - vec2(0.0, 0.05 * uTime)) - 0.8);
  cur = mix(cur, vec4(0.12 * cur.xyz, patches), afar);
  float run = smoothstep(0.002, 0.03, vBank.y), white = smoothstep(0.012, 0.06, vBank.y);
  float rough = smoothstep(-0.8, 1.5, cur.w + 1.1 * run + mix(0.35 - 0.6 * min(h, 1.2), 0.0, broad));
  vec3 g = vec3(0.0);
  // (what a pixel no longer shows of the waves, it keeps as their roughness)
  float seen = 1.0 - smoothstep(0.22, 0.85, px);
  for (int i = 0; i < 2; i++) {
    float w = i == 0 ? 1.0 - af : af;
    vec2 r = i == 0 ? r0 : r1;
    if (w > 0.0) {
      if (seen > 0.0) {
        vec3 s = waves(p, r, 6.1, 1.2, 0.085);
        g += w * vec3(s.xy * seen, s.z + dot(s.xy, s.xy) * (1.0 - seen * seen));
      } else g.z += w * 0.0072;
      g += w * (px < 0.3 ? waves(p, r, 2.1, 1.5, 0.11) : vec3(0.0, 0.0, 0.0121));
    }
  }
  float ripple = wH, amp = (mix(0.4 - 0.08 * broad, 1.35 - 0.63 * broad, rough) + 0.6 * white + 0.5 * wake) * mix(0.5, 1.0, smoothstep(0.0, 0.25, h));
  g.xy *= amp;
  g.z *= amp * amp;
  g.xy += (vec2(-fr.y, fr.x) * cur.x + fr * cur.y * 0.2) * (0.035 + 0.05 * run) * (1.0 - 0.8 * broad);
  // (the stream itself slopes down)
  g.xy -= fr * min(vBank.y, 1.5);
  vec3 DEEPC = mix(vec3(0.028, 0.064, 0.058), vec3(0.038, 0.06, 0.04), broad), FILTER = vec3(0.92, 0.42, 0.48) * (1.0 + 1.2 * broad);
  #endif
  // ---- the bed, through the water: pebbles, as on the bank. The eye sees them
  // higher than they are, and the waves bend them
  vec4 bed = vec4(${MEAN}, 0.5);
  float sin2 = flatV * flatV, down = 1.0 / sqrt(1.7689 - sin2), hw = max(h, 0.0);
  #ifdef LAKE
  const float CLEAR = 2.2; // (deeper, the silt lies on them)
  #elif defined(LITE)
  const float CLEAR = 1.35;
  #else
  const float CLEAR = 2.6;
  #endif
  if (hw < CLEAR && dist < 150.0) {
    const float SIZE = ${PEBBLES.size.toFixed(3)};
    vec2 q = (p - V.xz * (hw * down) - g.xy * (hw * 0.9)) / SIZE;
    vec4 c = textureGrad(uGC, vec3(q, ${layerOf('PEBBLES')}.0), pdx * (0.85 / SIZE), pdy * (0.85 / SIZE));
    bed = mix(c, bed, max(smoothstep(70.0, 150.0, dist), smoothstep(0.58 * CLEAR, CLEAR, hw)));
  }
  #ifdef LAKE
  // (farther out, pale silt between them: the water turns turquoise)
  bed = mix(bed, vec4(0.42, 0.41, 0.35, 0.5), 0.8 * smoothstep(0.5, 1.9, hw));
  #endif
  // (sand is even, with the low ridges the waves leave)
  if (sand > 0.0) {
    float ridge = sin(dot(p, ${turned(12)}) * 38.0 + 3.0 * sin(dot(p, ${turned(90)}) * 2.3)) * (1.0 - smoothstep(0.02, 0.05, px));
    bed = mix(bed, vec4(${SANDY} * (0.86 + 0.14 * ridge + 0.5 * (bed.a - 0.5)), 0.5 + 0.05 * ridge), sand);
  }
  // (its edge goes around the stones)
  #ifdef LAKE
  // (on sand it is a calm line: the ridges of the bed would comb it)
  float hs = h;
  if (h < 0.45) hs -= mix(0.15 * (bed.a - 0.5), sand > 0.0 ? 0.014 * (vnoise(p * 1.3) - 0.5) + 0.006 * (vnoise(p * 4.7) - 0.5) : 0.0, sand) * (1.0 - smoothstep(0.1, 0.45, h));
  // How much one sees of the ground itself there, through a hand of water (not
  // from low down nor from afar, see below)
  float low = 1.0 - smoothstep(0.07, 0.2, V.y);
  float see = (1.0 - smoothstep(0.0, 0.22, hs)) * (1.0 - low) * (1.0 - smoothstep(60.0, 110.0, dist));
  // (the eye meets it farther out: no ground is drawn where it is deep)
  if (see > 0.0) see *= 1.0 - smoothstep(0.15, 0.3, textureLod(uShore, (p - V.xz * ((max(hs, 0.0) + 0.2) / V.y) - uShoreAt.xy) * uShoreAt.z, 0.0).r);
  #else
  float hs = h - 0.15 * (bed.a - 0.5) * (1.0 - smoothstep(0.1, 0.45, h));
  #endif
  // ---- the mirror: every facet of the water within this pixel, weighted by
  // what the eye sees of it (from low down, the ones that lean toward it)
  vec2 to = V.xz / flatV;
  float sig = sqrt(0.5 * g.z + 1e-6);
  float x0 = clamp((dot(g.xy, to) - V.y / flatV) / sig, -2.0, 1.2), dx = (2.3 - x0) / float(FACETS);
  vec3 sum = vec3(0.0);
  float fs = 0.0, ws = 0.0;
  for (int i = 0; i < FACETS; i++) {
    float x = x0 + (float(i) + 0.5) * dx;
    vec2 s = g.xy - to * (x * sig);
    vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
    float c = max(dot(n, V), 0.0);
    float w = exp(-0.5 * x * x) * (c + 1e-3);
    float f = w * (0.02 + 0.98 * pow(1.0 - c, 5.0));
    vec3 R = reflect(-V, n);
    R.y = abs(R.y);
    sum += f * mirrored(R, 2.0 * dx * sig);
    fs += f;
    ws += w;
  }
  float F = clamp(fs / ws, 0.0, 1.0);
  #ifdef LAKE
  // (hardly any sky on the last of it: it would look like a film over the sand)
  float skin = mix(0.2, 1.0, smoothstep(0.0, 0.26, hs));
  F *= skin;
  #endif
  vec3 col = F * toLight(sum / fs);
  // the sun on the facets that face it
  vec3 H = normalize(V + uSun);
  vec2 hv = -H.xz / H.y - g.xy;
  float v2 = 0.5 * g.z + 0.0008;
  float glint = exp(-dot(hv, hv) / (2.0 * v2)) / (${(8 * Math.PI).toFixed(4)} * v2 * max(V.y, 0.08) * H.y * H.y * H.y * H.y);
  // ---- what comes from inside: the bed, each colour dimmed on its way down
  // and back, and the light the water itself scatters
  vec3 lit = SKYLIGHT + SUNLIGHT * max(uSun.y, 0.0) * uSunK;
  float way = max(hs, 0.0) * (1.33 * down + 1.2);
  vec3 through = exp(-FILTER * way);
  #ifdef LAKE
  // (green over the shelf, blue beyond it)
  vec3 body1 = mix(vec3(0.03, 0.09, 0.072), DEEPC, smoothstep(0.5, 3.0, hw));
  #else
  vec3 body1 = DEEPC;
  #endif
  // (the waves gather the sun in bright lines on the bed)
  float net = 1.0 + (0.8 * smoothstep(0.35, 1.9, ripple) - 0.12) * smoothstep(0.03, 0.3, hs) * (1.0 - smoothstep(0.8, 2.4, hs)) * (1.0 - smoothstep(0.012, 0.05, px)) * uSunK;
  vec3 under = bed.rgb * 0.62 * lit * net * through + body1 * dyAllK.rgb * mix(0.75, 1.0, uSunK) * (1.0 - through);
  #ifdef LAKE
  // (at night the eye hardly sees a colour in what comes from inside: seen from above, a lake was a vivid blue among
  // black woods. Nothing of it from dawn to dusk)
  under = mix(under, dot(under, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.6, 1.0, 1.36), 0.72 * (1.0 - smoothstep(0.03, 0.08, dyLow.g)));
  under *= 1.0 - see;
  #endif
  col += (1.0 - F) * under;
  // ---- foam
  float foam = 0.0;
  vec3 froth = vec3(0.0);
  #ifdef LAKE
  // (a thin line of it, here and there, where the waves break on the stones)
  // (on sand, a thread of it at the very edge, broken)
  if (hs < 0.06 && px < 0.25) {
    float brk = 0.0, lip = 0.0;
    if (sand < 1.0) brk = (1.0 - smoothstep(0.015, 0.06, hs)) * smoothstep(0.45, 0.75, vnoise(p * 0.45 + vec2(0.0, 0.12 * uTime))) * 0.22;
    if (sand > 0.0 && hs < 0.01) {
      float bub = 0.55 * vnoise(p * 37.0) + 0.45 * vnoise(p * 97.0);
      lip = smoothstep(-0.001, 0.001, hs) * (1.0 - smoothstep(0.001, 0.002 + 0.007 * bub, hs)) * smoothstep(0.45, 0.8, vnoise(p * 0.9 + vec2(0.0, 0.1 * uTime))) * smoothstep(0.36, 0.66, bub) * 0.45;
    }
    foam = mix(brk, lip, sand) * (1.0 - smoothstep(0.05, 0.25, px));
  }
  froth = vec3(0.8) * lit;
  glint *= skin;
  #else
  {
    // carried by the current: broken crests on the riffles, threads that
    // dissolve behind them and along the banks
    float amount = 0.34 * white + 0.36 * run * rough * (1.0 - 0.6 * white) + 0.14 * run * (1.0 - smoothstep(0.05, 0.3, h)) + 0.9 * wake;
    #ifdef LITE
    const float SOME = 0.2;
    #else
    const float SOME = 0.1;
    #endif
    if (amount > SOME && dist < 500.0) {
      const vec2 LA = vec2(2.6, 2.7), LW = vec2(0.9, 0.8);
      // (from afar the square of foam, all alike, would draw stripes: its mean, in
      // the patches of the current, and nothing to read)
      float even = smoothstep(0.12, 0.5, px);
      vec4 A = vec4(0.5);
      if (even < 1.0) A = mix(textureGrad(uLace, vRun / LA - vec2(0.0, fract(1.25 * uTime / LA.y)), rx / LA, ry / LA), A, even);
      #ifdef LITE
      float e = ripple;
      #else
      float e = even < 1.0 ? (1.0 - even) * textureGrad(uWaves, vRun / LW - vec2(0.0, fract(1.6 * uTime / LW.y)), rx / LW, ry / LW).w : 0.0;
      #endif
      // (in patches: the waves that stand on the bed break, green water
      // slides between them. Thin, one sees through it; the water around it is
      // full of bubbles)
      float on = smoothstep(SOME, SOME + 0.08, amount), t = 0.75 * A.r + 0.25 * A.a;
      float c = clamp(1.2 * amount + (0.18 + 0.11 * white) * (0.75 * ripple + 0.4 * cur.w + 0.25 * e) * smoothstep(SOME, 0.4, amount), 0.0, 1.0);
      foam = on * smoothstep(0.84 - c, 1.8 - c, t) * min(1.0, 0.2 + c);
      // (green, blue: the slopes of its relief)
      vec2 s = vec2(-fr.y, fr.x) * (A.g - 0.5) + fr * (A.b - 0.5);
      froth = vec3(0.80, 0.85, 0.86) * lit * clamp(0.66 + 0.34 * t - 3.0 * uSunK * dot(s, uSun.xz) + 0.12 * ripple, 0.35, 1.15);
      col = mix(col, vec3(0.2, 0.26, 0.25) * lit, 0.65 * (1.0 - F) * on * smoothstep(0.2, 0.9, c));
    }
  }
  glint *= 1.0 - 0.7 * white;
  #endif
  col += vec3(2.4, 2.3, 2.05) * dySunK.rgb * min(glint * (0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0)), 3.0) * uSunK;
  col = mix(col, froth, foam);
  // ---- at the edge it thins out over the stones, which stay wet a little
  // further (not seen from low down: behind a bank the bed is turned away, and
  // the sky would show through)
  #ifdef LAKE
  // (the wet ground under it is darkest at the very edge: a thin line there, and
  // it dries on both sides)
  float line = smoothstep(-0.05 * low - 0.002, 0.004 - 0.03 * low, hs), body = mix(1.0 - (1.0 - F) * see, 1.0, foam) * line;
  float wetK = (0.5 * (hs < 0.0 ? smoothstep(-0.045, 0.0, hs) : 1.0 - smoothstep(0.0, 0.16, hs)) + 0.14 * (1.0 - smoothstep(0.0015, 0.005, abs(hs + 0.001))) * (1.0 - smoothstep(0.02, 0.1, px))) * (1.0 - low);
  // (and the sun plays on the sand, through the ripples)
  float play = 0.4 * smoothstep(0.35, 1.9, ripple) * smoothstep(0.008, 0.08, hs) * see * uSunK * (1.0 - smoothstep(0.012, 0.05, px));
  col = mix(col, bed.rgb * lit, play);
  body = mix(body, 1.0, play);
  float a = body + wetK * (1.0 - body);
  col *= line / max(a, 1e-3);
  // (its picture ends where the ground comes out of it, and so must its depth:
  // a step there would be shaded as a hollow)
  a = max(a, 0.004);
  #else
  float low = 1.0 - smoothstep(0.07, 0.2, V.y);
  float a = smoothstep(-0.03 * low, 0.035 - 0.03 * low, hs), film = 0.42 * smoothstep(-0.09, -0.01, hs) * (1.0 - low);
  col = mix(vec3(0.0), col, a / max(a + film * (1.0 - a), 1e-3));
  a = a + film * (1.0 - a);
  #endif
  if (a < 0.004) discard;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ---------------------------------------------------------------- water ---
const NEAR_RIVER = 1700, NEAR_LAKE = 9000; // built when the rider is that close (m)
const NEAR_STREAM = 800, NEAR_FALL = 1700, NEAR_STONES = 260; // the same for a piece of a torrent, a waterfall, the boulders

export class Water {
  // mirror: 0 (the sky and a line of hills), 1 (the relief), 2 (and the
  // trees and houses)
  constructor(scene, field, list, sunDir, { mirror = 0, anisotropy = 8, torrents = null, shadows = false, slices = null, slowly = false } = {}) {
    this.job = []; // (slowly: what is left to do, a job)
    this.scene = scene;
    this.slices = slices; // (the long work, a little in each picture)
    this.making = null; // what is being built
    this.field = field;
    this.torrents = torrents;
    this.shadows = shadows;
    this.mesh = null;
    this.meshes = [];
    this.lakes = [];
    this.todo = []; // the pieces of water, built one by one as the rider comes near
    if (!list || !list.length) return;
    for (const w of list) {
      const lake = w.kind === 'l', narrow = !lake && riverWidth(w) < NARROW;
      if (!narrow || torrents) this.todo.push({ w, lake, narrow, box: waterBox(w), mesh: null, done: false });
    }
    this.pieces = []; // of the torrents that are ready
    this.shores = shoresOf(field.geo);
    this.shore = new DepthMap(this.shores, slices);
    this.shelf = new DepthMap(this.shores, slices, { n: FAR_N, cell: FAR_CELL, far: true });
    this.waves = waveTexture(anisotropy);
    this.land = new Skyline(field, slices);
    scene.add((this.bridges = new THREE.Group()));
    const bridges = layBridges(this.bridges, field);
    if (slowly) this.job = bridges;
    else atOnce(bridges);
    this.reeds = this.shores ? new Reeds(scene, field, this.shores, slices, !mirror) : null;
    this.stones = new RiverStones(scene, slices, { shadows, few: !mirror });
    this.shore.rivers = this.rivers = []; // the wide ones that are built
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: { value: 0 },
      uSunK: { value: 1 },
      uSun: { value: sunDir },
      uTop: { value: DAY.top },
      uMid: { value: DAY.mid },
      uHorizon: { value: DAY.low },
      uWaves: { value: this.waves },
      uShore: { value: this.shore.tex },
      uShoreAt: { value: this.shore.at },
      uShelf: { value: this.shelf.tex },
      uShelfAt: { value: this.shelf.at },
      uLand: { value: this.land.tex },
      uLandAt: { value: this.land.at },
      uLace: { value: laceTexture() },
      uGC: groundUniforms().uGC,
    };
    if (this.reeds) this.reeds.light(this.uniforms.uTime, this.uniforms.uSunK);
    const lite = mirror ? {} : { LITE: 1 };
    const material = (defines, more) => new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, ...more }, defines, vertexShader: vert, fragmentShader: frag, fog: true, side: THREE.DoubleSide, transparent: true });
    this.riverMat = material(lite, {});
    this.torrentMats = null;
    const lakes = list.some((w) => w.kind === 'l');
    this.mirror = lakes && mirror ? new Mirror(mirror > 1) : null;
    this.uMirror = { uMirror: { value: this.mirror ? this.mirror.rt.texture : null }, uMirrorM: { value: this.mirror ? this.mirror.matrix : new THREE.Matrix4() }, uMirrorK: { value: new THREE.Vector4(-1e9, 0, 0, 0) } };
    this.lakeMat = material(this.mirror ? { LAKE: 1, MIRROR: 1 } : { LAKE: 1, ...lite }, this.mirror ? this.uMirror : {});
    this.riverMat.name = 'river';
    this.lakeMat.name = 'lake';
    this._fr = new THREE.Frustum();
    this._m = new THREE.Matrix4();
    this.eye = null; // the camera of the picture
    this.turn = 0;
  }

  // The surface of a river or a lake (a job, see slices.js).
  *_geometry(w) {
    const field = this.field, lake = w.kind === 'l';
    if (!lake) yield* riverShape(field, w);
    yield;
    const p = w.pts, m = p.length / 2, contour = [];
    let tris = w.tris;
    if (lake) {
      for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
      try {
        tris = THREE.ShapeUtils.triangulateShape(contour, []).flat();
      } catch {
        return null;
      }
      yield;
    }
    if (!tris || !tris.length) return null;
    // Beyond its outline the water goes on for 3.4 m, under the bank: it ends
    // where the ground comes out of it. (Not far from the route: there the
    // banks are not shaped.)
    const out = [], brim = [], S = this.shores;
    for (let k = 0; k < m; k++) {
      const i = (k + m - 1) % m, j = (k + 1) % m;
      const ax = p[k * 2] - p[i * 2], az = p[k * 2 + 1] - p[i * 2 + 1], bx = p[j * 2] - p[k * 2], bz = p[j * 2 + 1] - p[k * 2 + 1], la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const nx = (az / la + bz / lb) * w.turn, nz = -(ax / la + bx / lb) * w.turn, l = Math.max(1.2, Math.hypot(nx, nz) ** 2 / 2);
      out.push(p[k * 2] + (nx / l) * 3.4, p[k * 2 + 1] + (nz / l) * 3.4);
      if (S && field.routeDistance(p[k * 2], p[k * 2 + 1]) < 420 && S.open(w, p[k * 2], p[k * 2 + 1], p[j * 2], p[j * 2 + 1])) brim.push(k, j);
      if (k % 200 === 199) yield;
    }
    const pos = [], idx = [], g = new THREE.BufferGeometry();
    if (lake) {
      // a lake lies flat; its ground is dug to that level (waterways.js)
      const y = lakeLevel(field, w);
      for (let k = 0; k < m; k++) pos.push(p[k * 2], y, p[k * 2 + 1]);
      for (let k = 0; k < m; k++) pos.push(out[k * 2], y, out[k * 2 + 1]);
    } else {
      // how high (sine) the banks, 2 m with their bushes, stand over the water
      const bank = [], flow = [], run = [], bk = Math.min(0.42, 2 / Math.max(w.width, 1));
      for (const q of [p, out]) for (let k = 0; k < m; k++) {
        const dx = q[k * 2] - p[k * 2], dz = q[k * 2 + 1] - p[k * 2 + 1], fx = w.flow[k * 2], fz = w.flow[k * 2 + 1];
        run.push(w.run[k * 2] + dz * fx - dx * fz, w.run[k * 2 + 1] + dx * fx + dz * fz);
        pos.push(q[k * 2], w.ys[k], q[k * 2 + 1]);
        bank.push(bk, w.slope[k]);
        flow.push(w.flow[k * 2], w.flow[k * 2 + 1]);
      }
      g.setAttribute('aBank', new THREE.Float32BufferAttribute(bank, 2));
      g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
      g.setAttribute('aRun', new THREE.Float32BufferAttribute(run, 2));
    }
    for (let k = 0; k < tris.length; k += 3) idx.push(tris[k], tris[k + 2], tris[k + 1]);
    for (let q = 0; q < brim.length; q += 2) idx.push(brim[q], brim[q + 1], brim[q] + m, brim[q + 1], brim[q + 1] + m, brim[q] + m);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  // Builds what comes near (the nearest first, one after the other; all of it
  // at once when `sync`) and drops what is far behind.
  _load(x, z, sync) {
    if (this.making) {
      if (!sync) return;
      this.slices.run(Infinity); // (what was begun)
    }
    // (looked at again after a few metres, or once something is finished)
    const A = this.looked;
    if (!sync && A && Math.abs(x - A[0]) < 3 && Math.abs(z - A[1]) < 3) return;
    this.looked = [x, z];
    let best = null, bd = Infinity;
    for (const o of this.todo) {
      const b = o.box, d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
      const max = o.lake ? NEAR_LAKE : NEAR_RIVER;
      if (!o.done && d < max) {
        if (sync) atOnce(this._build(o));
        else if (d < bd) {
          bd = d;
          best = o;
        }
      } else if (o.mesh && d > max + 1500) this._drop(o);
    }
    if (best) return this._later(best, this._build(best));
    // the torrents, piece by piece
    let next = null, nd = Infinity;
    for (const o of this.pieces) {
      if (o.failed) continue;
      const b = o.box, d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
      const max = o.fall ? NEAR_FALL : NEAR_STREAM;
      if (o.group) {
        if (o.stones) o.stones.visible = d < NEAR_STONES;
        if (d > max + 400) this._dropPiece(o);
      } else if (d < max) {
        if (sync) atOnce(this._buildPiece(o));
        else if (d < nd) {
          nd = d;
          next = o;
        }
      }
    }
    if (next) this._later(next, this._buildPiece(next));
  }

  _later(o, job) {
    this.looked = null;
    if (!this.slices) return void atOnce(job);
    this.making = o;
    const end = () => (this.making = null);
    this.slices.do(job, 'eau').then(end, (e) => {
      console.warn('water', e);
      o.done = o.failed = true;
      end();
    });
  }

  // One piece of a torrent: the water, the falls, their mist, the boulders (a
  // job, see slices.js).
  *_buildPiece(o) {
    if (!this.torrentMats) this.torrentMats = torrentMaterials(this.uniforms, { relief: this.shadows });
    const M = this.torrentMats, d = yield* dress(this.torrents, o.r, o.k), g = new THREE.Group();
    const add = (m, order) => {
      m.renderOrder = order; // (the falls over the water, the mist over all)
      g.add(m);
      return m;
    };
    add(new THREE.Mesh(d.strip, M.strip), 1).position.set(d.at[0], 0, d.at[1]);
    if (d.veil) add(new THREE.Mesh(d.veil, M.veil), 2).position.set(d.at[0], 0, d.at[1]);
    if (d.mist.length) add(M.mistMesh(d.mist), 3);
    if (d.stones.length) {
      const wet = new Map(d.stones.map((b) => [b.x, b.water]));
      const xs = d.stones.map((b) => b.x), zs = d.stones.map((b) => b.z);
      const ground = this.torrents.heights(Math.min(...xs) - 3, Math.min(...zs) - 3, Math.max(...xs) + 3, Math.max(...zs) + 3);
      o.stones = yield* boulderJob(d.stones, { shadows: this.shadows, wet: (x) => wet.get(x), ground });
      g.add(o.stones);
    }
    this.scene.add((o.group = g));
  }

  _dropPiece(o) {
    this.scene.remove(o.group);
    if (o.stones) disposeBoulders(o.stones);
    for (const m of o.group.children) if (m !== o.stones) m.geometry.dispose();
    o.group = o.stones = null;
  }

  *_build(o) {
    o.done = true;
    if (o.narrow) {
      for (const r of yield* this.torrents.add(o.w)) {
        yield;
        this.pieces.push(...(yield* piecesOf(r)));
      }
      return;
    }
    const g = yield* this._geometry(o.w);
    if (!g) return;
    o.mesh = new THREE.Mesh(g, o.lake ? this.lakeMat : this.riverMat);
    this.scene.add(o.mesh);
    this.meshes.push(o.mesh);
    if (o.lake) this.lakes.push({ mesh: o.mesh, y: o.w.level, box: o.box, watch: new Watch(o.mesh, this) });
    else {
      yield* sowStones(this.field, this.shores, o.w);
      this.rivers.push(o.w);
      if (this.shore.c) this.shore.c = [1e9, 1e9]; // (to be drawn again, with its stones)
    }
    this.mesh = this.meshes[0];
  }

  _drop(o) {
    this.scene.remove(o.mesh);
    o.mesh.geometry.dispose();
    this.meshes = this.meshes.filter((m) => m !== o.mesh);
    for (const l of this.lakes) if (l.mesh === o.mesh) l.watch.dispose();
    this.lakes = this.lakes.filter((l) => l.mesh !== o.mesh);
    if (this.rivers.includes(o.w)) this.rivers.splice(this.rivers.indexOf(o.w), 1);
    this.mesh = this.meshes[0] || null;
    o.mesh = null;
    o.done = false;
  }

  update(time, sunK = 1, x = 0, z = 0, sync = false) {
    if (!this.todo.length) return;
    sync ||= !this.at; // (all of it the first time)
    this._load(x, z, sync);
    this.at = true;
    if (!this.mesh && !this.pieces.length) return;
    this.uniforms.uTime.value = time;
    this.uniforms.uSunK.value = sunK;
    if (!this.mesh) return;
    const at = this.shelf.c;
    if (this.lakes.length && !(at && Math.abs(x - at[0]) < 300 && Math.abs(z - at[1]) < 300)) this.shelf.update(x, z, sync);
    this.shore.update(x, z, sync);
    this.land.update(x, () => this._level(x, z), z, sync);
    if (this.reeds) this.reeds.update(time, x, z, sync);
    this.stones.update(this.rivers, x, z, sync);
  }

  // (something around the rider is still being made)
  get busy() {
    return !!this.making || (!!this.mesh && (this.shore.busy || this.shelf.busy || this.land.busy || (!!this.reeds && this.reeds.busy)));
  }

  // How high the water w is at (x, z), once it is built (or null).
  shoreY(w, x, z) {
    return w.kind === 'l' ? w.level : w.flow ? riverY(w, x, z) : null;
  }

  // About how high the water is around here.
  _level(x, z) {
    let y = null, bd = Infinity;
    for (const o of this.todo) {
      if (!o.mesh) continue;
      const b = o.box, d = Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
      if (d >= bd) continue;
      const v = this.shoreY(o.w, x, z);
      if (v == null && y != null) continue;
      bd = d;
      y = v;
    }
    return y ?? this.field.height(x, z, null, true) - 1;
  }

  // An object of each of its materials (see warmup.js).
  samples() {
    const out = [];
    if (this.reeds || (this.bridges && this.bridges.children.length)) out.push(bridgeSample());
    if (this.reeds) out.push(feetSample(this.reeds.feet[0].material));
    if (this.todo.some((o) => !o.lake && !o.narrow)) out.push(patch(this.riverMat));
    if (this.todo.some((o) => o.lake)) out.push(patch(this.lakeMat));
    if (this.todo.some((o) => o.narrow)) {
      if (!this.torrentMats) this.torrentMats = torrentMaterials(this.uniforms, { relief: this.shadows });
      const M = this.torrentMats;
      out.push(patch(M.strip), patch(M.veil), M.mistMesh([{ x: 0, y: 0, z: 0, h: 1, w: 1, nx: 0, nz: 1 }]));
    }
    return out;
  }

  // Before the scene is drawn: what the nearest lake in view mirrors.
  // hide: the objects that are not worth mirroring; always: at every picture
  // (a film).
  reflect(renderer, camera, sky, hide, width, always = false) {
    if (!this.mirror) return;
    const k = this.uMirror.uMirrorK.value, n = ++this.turn;
    this.eye = camera;
    camera.updateMatrixWorld();
    this._fr.setFromProjectionMatrix(this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
    const c = camera.position;
    let best = null, bd = 5000;
    for (const l of this.lakes) {
      if (!l.watch.seen(n, c.y >= l.y + 0.2 && this._fr.intersectsObject(l.mesh)) && !(always && !l.watch.away)) continue;
      const d = Math.hypot(Math.max(l.box[0] - c.x, 0, c.x - l.box[2]), Math.max(l.box[1] - c.z, 0, c.z - l.box[3]));
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    if (!best) {
      k.x = -1e9;
      return;
    }
    if (this.mirror.stale(n, camera, best.y, bd) || always) this.mirror.draw(renderer, this.scene, camera, best.y, [...this.meshes, ...(this.reeds ? this.reeds.feet : []), ...this.pieces.map((o) => o.group), ...hide], sky, width);
    const f = 0.5 * camera.projectionMatrix.elements[5];
    k.set(best.y, f / 1.15, 1 / Math.max(1, this.mirror.rt.width), 1 / Math.max(1, this.mirror.rt.height));
  }

  dispose() {
    if (!this.uniforms) return;
    this.scene.remove(this.bridges);
    for (const m of this.bridges.children) m.geometry.dispose();
    this.land.dispose();
    if (this.reeds) this.reeds.dispose();
    this.stones.dispose();
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.geometry.dispose();
    }
    for (const l of this.lakes) l.watch.dispose();
    for (const o of this.pieces) if (o.group) this._dropPiece(o);
    this.pieces = [];
    if (this.torrentMats) for (const k of ['strip', 'veil', 'mist']) this.torrentMats[k].dispose();
    this.riverMat.dispose();
    this.lakeMat.dispose();
    if (this.mirror) this.mirror.dispose();
    this.waves.dispose();
    this.shore.tex.dispose();
    this.shelf.tex.dispose();
    this.todo = [];
    this.meshes = [];
    this.mesh = null;
  }
}
