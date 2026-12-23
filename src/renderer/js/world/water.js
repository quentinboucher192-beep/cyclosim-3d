// Rivers and lakes (IGN BD TOPO).
// - The waves come from a picture of their slopes that repeats without a
//   seam, read at several sizes. What is smaller than a pixel is not dropped:
//   it makes the mirror rougher, so the water stays quiet in the distance
//   instead of crackling.
// - A lake mirrors what stands across it: the scene is drawn a second time,
//   small, as seen from under the surface. A river mirrors the sky over its
//   dark banks.
// - Near the shore the water is shallow and the bottom shows through.
import * as THREE from 'three';
import { HORIZON, SKY_TOP, SKY_MID, WIND, NOISE_GLSL } from './sky.js';
import { LAYER_TALL } from './terrain.js';
import { NARROW, waterBox, insideOf, lakeLevel, riverShape, riverWidth } from './waterways.js';
import { mulberry32 } from './noise.js';
import { dress, piecesOf } from './torrents.js';
import { torrentMaterials } from './torrentmats.js';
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

// ---------------------------------------------------------------- shore ---
const SHORE_N = 320, SHORE_CELL = 1.6, SHORE_R = 22;

// Around the rider, a picture of 512 x 512 m drawn again every 48 m: how far
// the shore is (m, positive on the water).
class ShoreMap {
  constructor(list) {
    this.list = list;
    const N = SHORE_N;
    this.data = new Uint16Array(N * N);
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.at = new THREE.Vector3(1e9, 1e9, 1 / (N * SHORE_CELL)); // corner, 1 / size
    this.c = null;
    this.half = new Uint16Array(SHORE_R * 128 + 1);
    for (let i = 0; i < this.half.length; i++) this.half[i] = THREE.DataUtils.toHalfFloat(i / 64 - SHORE_R);
  }

  // A side between two pieces of the same water is no shore.
  _isShore(w, k, x0, z0, x1, z1) {
    if (!w.shore) w.shore = new Uint8Array(w.pts.length / 2);
    if (!w.shore[k]) {
      if (w.turn == null) {
        let a = 0;
        for (let p = w.pts, n = p.length, i = 0, j = n - 2; i < n; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
        w.turn = Math.sign(a) || 1;
      }
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      const x = (x0 + x1) / 2 + ((z1 - z0) / l) * w.turn * 0.4, z = (z0 + z1) / 2 - ((x1 - x0) / l) * w.turn * 0.4;
      let other = false;
      for (const o of this.list) {
        if (o === w) continue;
        const b = waterBox(o);
        if (x > b[0] && x < b[2] && z > b[1] && z < b[3] && insideOf(o.pts, x, z)) {
          other = true;
          break;
        }
      }
      w.shore[k] = other ? 2 : 1;
    }
    return w.shore[k] === 1;
  }

  update(x, z) {
    if (this.c && Math.abs(x - this.c[0]) < 48 && Math.abs(z - this.c[1]) < 48) return;
    this.c = [x, z];
    const N = SHORE_N, C = SHORE_CELL, R = SHORE_R, S = N * C;
    const x0 = x - S / 2, z0 = z - S / 2;
    const near = this.list.filter((w) => {
      const b = waterBox(w);
      return b[2] > x0 - R && b[0] < x0 + S + R && b[3] > z0 - R && b[1] < z0 + S + R;
    });
    if (!near.length) {
      this.at.set(1e9, 1e9, 1 / S);
      return;
    }
    this.at.set(x0, z0, 1 / S);
    const D = new Float32Array(N * N).fill(R * R), wet = new Uint8Array(N * N), xs = [];
    for (const w of near) {
      const p = w.pts, m = p.length / 2;
      for (let r = 0; r < N; r++) {
        const zz = z0 + (r + 0.5) * C;
        xs.length = 0;
        for (let k = 0, j = m - 1; k < m; j = k++) {
          const az = p[k * 2 + 1], bz = p[j * 2 + 1];
          if (az > zz !== bz > zz) xs.push(((p[j * 2] - p[k * 2]) * (zz - az)) / (bz - az) + p[k * 2]);
        }
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          for (let c = Math.max(0, Math.ceil((xs[q] - x0) / C - 0.5)); c <= Math.min(N - 1, Math.floor((xs[q + 1] - x0) / C - 0.5)); c++) wet[r * N + c] = 1;
        }
      }
      for (let k = 0; k < m; k++) {
        const j = (k + 1) % m, ax = p[k * 2], az = p[k * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
        const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - x0) / C)), c1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + R - x0) / C));
        const r0 = Math.max(0, Math.floor((Math.min(az, bz) - R - z0) / C)), r1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + R - z0) / C));
        if (c0 > c1 || r0 > r1 || !this._isShore(w, k, ax, az, bx, bz)) continue;
        const dx = bx - ax, dz = bz - az, ll = 1 / Math.max(1e-9, dx * dx + dz * dz);
        for (let r = r0; r <= r1; r++) {
          const pz = z0 + (r + 0.5) * C - az;
          for (let c = c0, o = r * N + c0; c <= c1; c++, o++) {
            const px = x0 + (c + 0.5) * C - ax;
            let t = (px * dx + pz * dz) * ll;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const ex = px - t * dx, ez = pz - t * dz, d = ex * ex + ez * ez;
            if (d < D[o]) D[o] = d;
          }
        }
      }
    }
    for (let o = 0; o < N * N; o++) {
      this.data[o] = this.half[Math.round(((wet[o] ? 1 : -1) * Math.sqrt(D[o]) + R) * 64)];
    }
    this.tex.needsUpdate = true;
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
varying vec2 vBank;
varying vec2 vFlow;
#endif
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  #ifndef LAKE
  vBank = aBank;
  vFlow = aFlow;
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

const frag = `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uSunK;
uniform vec3 uSun;
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform sampler2D uWaves;
uniform sampler2D uShore;
uniform vec3 uShoreAt;
varying vec3 vWP;
#ifdef MIRROR
uniform sampler2D uMirror;
uniform mat4 uMirrorM;
uniform vec4 uMirrorK; // level of the lake it was drawn for (y), height of a radian in the picture, a pixel of the view
#endif
#ifndef LAKE
varying vec2 vBank;
varying vec2 vFlow;
#endif
${NOISE_GLSL}
// Waves of one size (a square of len metres) travelling along r at v m/s:
// their slopes along the world's x and z and, in z, the variance of what is
// too small to be seen from here. w: root mean square of the slopes.
vec2 pdx, pdy; // how p changes from a pixel to the next
vec3 waves(vec2 p, vec2 r, float len, float v, float w) {
  mat2 M = mat2(r.x, -r.y, r.y, r.x);
  float k = 1.27 / len; // (a little softer than the pixel)
  vec3 m = textureGrad(uWaves, (M * p - vec2(v * uTime, 0.0)) / len, M * pdx * k, M * pdy * k).xyz;
  return vec3((r * m.x + vec2(-r.y, r.x) * m.y) * w, max(m.z - dot(m.xy, m.xy), 0.0) * w * w);
}
#ifndef LAKE
// Foam carried along r (x: how much of it, yz: its slopes): a few threads on
// a calm river; on a steep one the water boils, step after step, with
// darker pools between them; in a fall it only streams down.
// (the readings are given their size on the screen: where the direction
// jumps to the next one, the graphics card would get it wrong)
vec3 torrent(vec2 p, vec2 r, float white, float fall) {
  mat2 M = mat2(-r.y, r.x, r.x, r.y); // (across, along)
  vec2 q = M * p, dx = M * pdx, dy = M * pdy;
  float calm = textureGrad(uWaves, vec2(q.x / 9.0, (q.y - 1.1 * uTime) / 110.0), dx / vec2(9.0, 110.0), dy / vec2(9.0, 110.0)).w;
  float bend = 1.6 * (vnoise(q * vec2(0.5, 0.16)) - 0.5);
  vec2 ka = vec2(1.0, 0.8 - 0.4 * fall) / 7.5, kb = vec2(1.0 - 0.7 * fall, 1.0) / 5.3, kc = vec2(1.0, 0.7 - 0.35 * fall) / 2.3;
  vec4 a = textureGrad(uWaves, vec2(q.x + bend, q.y - 2.2 * uTime) * ka, dx * ka, dy * ka);
  vec4 b = textureGrad(uWaves, vec2(q.y - 1.5 * uTime, q.x - bend) * kb + 0.37, dx.yx * kb, dy.yx * kb);
  vec4 c = textureGrad(uWaves, vec2(q.x - bend, q.y - 3.0 * uTime) * kc + 0.71, dx * kc, dy * kc);
  float steps = vnoise(vec2(q.y / 5.5, q.x / 11.0)) + 0.5 * vnoise(vec2(q.y / 2.1 + 7.0, q.x / 4.0));
  float lace = 0.5 * a.w + 0.45 * b.w + 0.35 * c.w;
  float t = mix(2.0, 0.15, white) - (steps - 0.75) * 1.7 * (1.0 - fall) - 1.2 * fall;
  return vec3(max(smoothstep(1.2, 2.6, calm) * 0.3 * (1.0 - white), smoothstep(t - 0.8, t + 0.9, lace) * smoothstep(0.0, 0.2, white)), a.xy * 0.4 + b.yx * 0.45 + c.xy * 0.4);
}
// Boulders in the bed of a torrent: distance to the nearest one's edge (m),
// and its rounded shape.
vec3 boulder(vec2 p) {
  vec2 c = floor(p / 1.7);
  vec3 best = vec3(9.0, 0.0, 0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 k = c + vec2(float(i), float(j));
    float h = h12(k + 3.7);
    if (h < 0.5) continue;
    vec2 d = p - (k + 0.25 + 0.5 * vec2(h12(k + 11.0), h12(k + 29.0))) * 1.7;
    float rad = 0.2 + 0.75 * (h - 0.5);
    float e = length(d * vec2(1.0, 1.0 + 0.4 * h)) - rad;
    if (e < best.x) best = vec3(e, d / rad);
  }
  return best;
}
#endif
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
  float h = max(R.y, 0.0);
  vec3 sky = mix(mix(uHorizon, uMid, smoothstep(0.0, 0.2, h)), uTop, smoothstep(0.2, 0.85, h));
  float s = 0.5 * spread + 0.004;
  #ifdef LAKE
  // hills across the lake
  float top = 0.03 + 0.06 * vnoise(vec2(atan(R.z, R.x) * 7.0, 4.0));
  sky = mix(mix(vec3(0.16, 0.22, 0.25), uHorizon, 0.25), sky, smoothstep(top - s, top + s, h));
  #ifdef MIRROR
  if (abs(vWP.y - uMirrorK.x) < 0.3) {
    vec4 q = uMirrorM * vec4(vWP + R * 500.0, 1.0);
    vec2 uv = clamp(q.xy / max(q.w, 1e-3), 0.002, 0.998);
    vec3 c = textureGrad(uMirror, uv, vec2(uMirrorK.z * 1.6, 0.0), vec2(0.0, uMirrorK.w * 1.6 + spread * uMirrorK.y)).rgb;
    sky = min(c, vec3(6.0));
  }
  #endif
  #else
  // a river mirrors its banks: a narrow stream mirrors little else (seen
  // from the road it is dark, not a pale blue strip on the grass)
  sky = mix(vec3(0.035, 0.05, 0.03), sky, smoothstep(vBank.x * 0.5 - s, vBank.x + 0.1 + s, h));
  #endif
  return sky;
}
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = vWP.xz;
  pdx = dFdx(p);
  pdy = dFdy(p);
  vec3 V = cameraPosition - vWP;
  float dist = length(V);
  V /= dist;
  // distance to the shore (far from the rider, it does not matter)
  vec2 su = (p - uShoreAt.xy) * uShoreAt.z;
  vec2 sb = abs(su - 0.5);
  float away = smoothstep(0.4, 0.49, max(sb.x, sb.y));
  float shore = mix(max(texture2D(uShore, su).r, 0.0), ${SHORE_R.toFixed(1)}, away);
  float foam = 0.0;
  vec3 froth = vec3(0.66, 0.7, 0.7) * mix(0.7, 1.0, uSunK);
  #ifdef LAKE
  vec3 g = waves(p, ${turned(8)}, 29.0, 2.1, 0.055) + waves(p, ${turned(-23)}, 9.7, 1.3, 0.075) + waves(p, ${turned(31)}, 3.3, 0.75, 0.065);
  // gusts draw darker and paler tongues on the water, calm by the shore;
  // too thin to be seen when they are smaller than a pixel
  float px = max(length(pdx), length(pdy));
  vec2 wp = vec2(dot(p, ${turned(0)}), dot(p, ${turned(90)})) - vec2(uTime * 1.5, 0.0);
  float gust = 0.5 + (vnoise(wp / vec2(120.0, 46.0)) - 0.5) * (1.0 - smoothstep(12.0, 46.0, px)) + (vnoise(wp / vec2(610.0, 260.0) + 9.0) - 0.5) * (1.0 - smoothstep(70.0, 260.0, px));
  float amp = mix(0.4, 1.25, smoothstep(0.22, 0.8, gust)) * mix(0.55, 1.0, smoothstep(0.0, 14.0, shore));
  vec3 deep = vec3(0.012, 0.043, 0.048);
  float clear = exp(-0.12 - 0.24 * shore);
  #else
  // the ripples run with the current. Turning them little by little along a
  // bend would shear them to pieces: they are mixed between two of 24 fixed
  // directions instead
  float an = atan(vFlow.y, vFlow.x) * ${(24 / (Math.PI * 2)).toFixed(5)}, a0 = floor(an), af = smoothstep(0.2, 0.8, an - a0);
  vec2 r0 = vec2(cos(a0 * ${((Math.PI * 2) / 24).toFixed(6)}), sin(a0 * ${((Math.PI * 2) / 24).toFixed(6)}));
  vec2 r1 = vec2(cos((a0 + 1.0) * ${((Math.PI * 2) / 24).toFixed(6)}), sin((a0 + 1.0) * ${((Math.PI * 2) / 24).toFixed(6)}));
  float white = smoothstep(0.03, 0.26, vBank.y); // white water where it is steep
  vec3 g = mix(waves(p, r0, 11.0, 0.75, 0.09) + waves(p, r0, 3.7, 1.15, 0.12), waves(p, r1, 11.0, 0.75, 0.09) + waves(p, r1, 3.7, 1.15, 0.12), af);
  float amp = 1.0 + 1.6 * white;
  float fall = smoothstep(0.5, 1.05, vBank.y);
  // (a rapid and a fall are two pictures: stretching one into the other
  // would tear it)
  vec3 fm = vec3(0.0);
  if (fall < 1.0) fm += (1.0 - fall) * mix(torrent(p, r0, white, 0.0), torrent(p, r1, white, 0.0), af);
  if (fall > 0.0) fm += fall * mix(torrent(p, r0, white, 1.0), torrent(p, r1, white, 1.0), af);
  foam = fm.x;
  // the foam has its hollows and crests, lit by the sun
  vec2 fr = mix(r0, r1, af);
  vec3 fnm = normalize(vec3(-(vec2(-fr.y, fr.x) * fm.y + fr * fm.z).x * 0.6, 1.0, -(vec2(-fr.y, fr.x) * fm.y + fr * fm.z).y * 0.6));
  froth *= mix(0.5, 0.95, foam) * (0.3 + 0.85 * max(dot(fnm, uSun), 0.0) * mix(0.6, 1.0, uSunK));
  // boulders break the current where it is steep, with foam around them and
  // a wake behind
  float rock = 0.0;
  if (white > 0.05 && dist < 260.0) {
    vec3 bo = boulder(p + 0.25 * vec2(vnoise(p * 3.0), vnoise(p * 3.0 + 17.0)));
    float k = smoothstep(0.05, 0.4, white) * (1.0 - 0.8 * fall) * (1.0 - smoothstep(140.0, 260.0, dist));
    rock = smoothstep(0.06, -0.04, bo.x) * k;
    foam = mix(foam, 1.0, 0.75 * k * smoothstep(0.42, 0.0, bo.x) * smoothstep(-0.9, 0.6, -dot(bo.yz, fr)));
    vec3 rn = normalize(vec3(bo.y * 0.8, 0.75, bo.z * 0.8));
    vec3 rc = vec3(0.125, 0.12, 0.108) * (0.55 + 0.9 * vnoise(p * 7.0)) * mix(0.45, 1.0, smoothstep(0.0, -0.18, bo.x));
    froth = mix(froth, rc * (0.5 + 1.6 * max(dot(rn, uSun), 0.0) * uSunK), rock);
    foam = max(foam, rock);
  }
  vec3 deep = mix(vec3(0.04, 0.062, 0.052), vec3(0.055, 0.082, 0.076), white);
  float clear = exp(-0.35 - 0.8 * shore) * (1.0 - 0.6 * white);
  #endif
  g.xy *= amp;
  g.z *= amp * amp;
  #ifndef LAKE
  g.xy -= fr * min(vBank.y, 2.5); // (the stream itself slopes down)
  #endif
  // ---- the mirror: every facet of the water within this pixel, weighted by
  // what the eye sees of it (from low down, the ones that lean toward it)
  vec2 to = V.xz / max(length(V.xz), 1e-4);
  float sig = sqrt(0.5 * g.z + 1e-6);
  float x0 = clamp((dot(g.xy, to) - V.y / max(length(V.xz), 1e-4)) / sig, -2.0, 1.2), dx = (2.3 - x0) * 0.25;
  vec3 sum = vec3(0.0);
  float fs = 0.0, ws = 0.0;
  for (int i = 0; i < 4; i++) {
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
  vec3 col = F * toLight(sum / fs);
  // the sun on the facets that face it
  vec3 H = normalize(V + uSun);
  vec2 hs = -H.xz / H.y - g.xy;
  float v2 = 0.5 * g.z + 0.0008;
  float glint = exp(-dot(hs, hs) / (2.0 * v2)) / (${(8 * Math.PI).toFixed(4)} * v2 * max(V.y, 0.08) * H.y * H.y * H.y * H.y);
  #ifndef LAKE
  glint *= 1.0 - 0.85 * white;
  #endif
  col += vec3(2.4, 2.3, 2.05) * min(glint * (0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0)), 3.0) * uSunK;
  // the water itself, clear where it is shallow
  float a = 1.0 - (1.0 - F) * clear;
  col += (1.0 - F) * (1.0 - clear) * deep * mix(0.75, 1.0, uSunK);
  col = mix(col / a, froth, foam);
  gl_FragColor = vec4(col, max(a, foam));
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
  constructor(scene, field, list, sunDir, { mirror = 0, anisotropy = 8, torrents = null, shadows = false, slices = null } = {}) {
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
    this.shore = new ShoreMap(this.todo.filter((o) => !o.narrow).map((o) => o.w));
    this.waves = waveTexture(anisotropy);
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uTime: { value: 0 },
      uSunK: { value: 1 },
      uSun: { value: sunDir.clone().normalize() },
      uTop: { value: SKY_TOP.clone() },
      uMid: { value: SKY_MID.clone() },
      uHorizon: { value: HORIZON.clone() },
      uWaves: { value: this.waves },
      uShore: { value: this.shore.tex },
      uShoreAt: { value: this.shore.at },
    };
    const material = (defines, more) => new THREE.ShaderMaterial({ uniforms: { ...this.uniforms, ...more }, defines, vertexShader: vert, fragmentShader: frag, fog: true, side: THREE.DoubleSide, transparent: true });
    this.riverMat = material({}, {});
    this.torrentMats = null;
    const lakes = list.some((w) => w.kind === 'l');
    this.mirror = lakes && mirror ? new Mirror(mirror > 1) : null;
    this.uMirror = { uMirror: { value: this.mirror ? this.mirror.rt.texture : null }, uMirrorM: { value: this.mirror ? this.mirror.matrix : new THREE.Matrix4() }, uMirrorK: { value: new THREE.Vector4(-1e9, 0, 0, 0) } };
    this.lakeMat = material(this.mirror ? { LAKE: 1, MIRROR: 1 } : { LAKE: 1 }, this.mirror ? this.uMirror : {});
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
    for (let k = 0; k < m; k++) contour.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
    let tris;
    try {
      tris = THREE.ShapeUtils.triangulateShape(contour, []);
    } catch {
      return null;
    }
    if (!tris.length) return null;
    yield;
    const pos = [], idx = [], g = new THREE.BufferGeometry();
    if (lake) {
      // a lake lies flat; its ground is dug to that level (waterways.js)
      const y = lakeLevel(field, w);
      for (let k = 0; k < m; k++) pos.push(p[k * 2], y, p[k * 2 + 1]);
      for (const [a, b, c] of tris) idx.push(a, c, b);
    } else {
      // how high (sine) the banks, 2 m with their bushes, stand over the water
      const bank = [], flow = [], bk = Math.min(0.42, 2 / Math.max(w.width, 1));
      for (let k = 0; k < m; k++) {
        pos.push(p[k * 2], w.ys[k], p[k * 2 + 1]);
        bank.push(bk, w.slope[k]);
        flow.push(w.flow[k * 2], w.flow[k * 2 + 1]);
      }
      for (const [a, b, c] of tris) idx.push(a, c, b);
      g.setAttribute('aBank', new THREE.Float32BufferAttribute(bank, 2));
      g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
    }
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
      const ground = this.torrents.heights(Math.min(...xs) - 1, Math.min(...zs) - 1, Math.max(...xs) + 1, Math.max(...zs) + 1);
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
        this.pieces.push(...piecesOf(r));
      }
      return;
    }
    const g = yield* this._geometry(o.w);
    if (!g) return;
    o.mesh = new THREE.Mesh(g, o.lake ? this.lakeMat : this.riverMat);
    this.scene.add(o.mesh);
    this.meshes.push(o.mesh);
    if (o.lake) this.lakes.push({ mesh: o.mesh, y: o.w.level, box: o.box, watch: new Watch(o.mesh, this) });
    this.mesh = this.meshes[0];
  }

  _drop(o) {
    this.scene.remove(o.mesh);
    o.mesh.geometry.dispose();
    this.meshes = this.meshes.filter((m) => m !== o.mesh);
    for (const l of this.lakes) if (l.mesh === o.mesh) l.watch.dispose();
    this.lakes = this.lakes.filter((l) => l.mesh !== o.mesh);
    this.mesh = this.meshes[0] || null;
    o.mesh = null;
    o.done = false;
  }

  update(time, sunK = 1, x = 0, z = 0, sync = false) {
    if (!this.todo.length) return;
    this._load(x, z, sync || !this.at);
    this.at = true; // (all of it the first time)
    if (!this.mesh && !this.pieces.length) return;
    this.uniforms.uTime.value = time;
    this.uniforms.uSunK.value = sunK;
    this.shore.update(x, z);
  }

  // An object of each of its materials (see warmup.js).
  samples() {
    const out = [];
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
    if (this.mirror.stale(n, camera, best.y, bd) || always) this.mirror.draw(renderer, this.scene, camera, best.y, [...this.meshes, ...hide], sky, width);
    const f = 0.5 * camera.projectionMatrix.elements[5];
    k.set(best.y, f / 1.15, 1 / Math.max(1, this.mirror.rt.width), 1 / Math.max(1, this.mirror.rt.height));
  }

  dispose() {
    if (!this.uniforms) return;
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
    this.todo = [];
    this.meshes = [];
    this.mesh = null;
  }
}
