// How many times each pixel of the picture reads a texture: a measure of the
// cost of the materials that does not depend on the computer.
import './bench.js';
import * as THREE from 'three';

const WORDS = ['texture2DGradEXT', 'textureGrad', 'texture2DLodEXT', 'textureLod', 'texture2D', 'textureCube', 'texelFetch', 'texture'];
const HEAD = `
float _rd = 0.0, _rp = 0.0;
vec4 c_t(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 c_t(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 c_t(mediump sampler2DArray s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 c_t(mediump sampler2DArray s, vec3 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 c_t(samplerCube s, vec3 u) { _rd += 1.0; return texture(s, u); }
float c_t(mediump sampler2DShadow s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 c_g(sampler2D s, vec2 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 c_g(mediump sampler2DArray s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 c_l(sampler2D s, vec2 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_l(mediump sampler2DArray s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_l(samplerCube s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 c_f(highp sampler2D s, ivec2 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
vec4 c_f(mediump sampler2DArray s, ivec3 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
vec4 c_tp(sampler2D s, vec2 u) { _rd += 1.0; _rp += 1.0; return texture(s, u); }
vec4 c_tp(sampler2D s, vec2 u, float b) { _rd += 1.0; _rp += 1.0; return texture(s, u, b); }
vec4 c_tp(mediump sampler2DArray s, vec3 u) { _rd += 1.0; _rp += 1.0; return texture(s, u); }
vec4 c_tp(mediump sampler2DArray s, vec3 u, float b) { _rd += 1.0; _rp += 1.0; return texture(s, u, b); }
vec4 c_gp(sampler2D s, vec2 u, vec2 a, vec2 b) { _rd += 1.0; _rp += 1.0; return textureGrad(s, u, a, b); }
vec4 c_gp(mediump sampler2DArray s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; _rp += 1.0; return textureGrad(s, u, a, b); }
vec4 c_lp(sampler2D s, vec2 u, float l) { _rd += 1.0; _rp += 1.0; return textureLod(s, u, l); }
vec4 c_lp(mediump sampler2DArray s, vec3 u, float l) { _rd += 1.0; _rp += 1.0; return textureLod(s, u, l); }
vec4 c_fp(highp sampler2D s, ivec2 u, int l) { _rd += 1.0; _rp += 1.0; return texelFetch(s, u, l); }
vec4 c_fp(mediump sampler2DArray s, ivec3 u, int l) { _rd += 1.0; _rp += 1.0; return texelFetch(s, u, l); }
`;
// (c and n: the colour and the normals in the functions of the walls and the roofs)
const PACKED = /^(map|c|n|uGC|uGN|uFacade|uFInfo|uPl\d|uPlN\d|uSt|uStN|uStCol|uStNrm|uRooms|uRow|uRT\d|uRN\d|uBark|uBarkN|uCardsN|uFarN|uFarSun)$/;
const NAME = { texture2DGradEXT: 'c_g', textureGrad: 'c_g', texture2DLodEXT: 'c_l', textureLod: 'c_l', texture2D: 'c_t', textureCube: 'c_t', texelFetch: 'c_f', texture: 'c_t' };

// over: every surface drawn counts, those hidden afterwards by a nearer one too
window.reads = (shotSpec) => {
  const W = window.W, R = W.renderer, list = new Set();
  window.shot(shotSpec);
  W.scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (o.visible) list.add(m); });
  for (const m of list) {
    if (m.userData.counted) continue;
    m.userData.counted = true;
    const old = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = function (sh, r) {
      old.call(this, sh, r);
      let f = sh.fragmentShader.replace(/#include <([\w_/]+)>/g, (a, n) => THREE.ShaderChunk[n] || a).replace(/#include <([\w_/]+)>/g, (a, n) => THREE.ShaderChunk[n] || a);
      for (const w of WORDS) f = f.replace(new RegExp(`(^|[^\\w])${w}(\\s*\\(\\s*)([A-Za-z_]\\w*)`, 'g'), (a, b, c, n) => b + '@' + NAME[w] + (PACKED.test(n) ? 'p' : '') + c + '@' + n);
      f = f.replace(/@/g, '');
      const k = f.lastIndexOf('}');
      // (the count, in the red of the picture; nothing else)
      f = f.slice(0, k) + '\n gl_FragColor = vec4(_rd / 64.0, _rp / 64.0, 0.0, 1.0);\n' + f.slice(k);
      sh.fragmentShader = HEAD + f;
    };
    m.customProgramCacheKey = () => key + '|count';
    m.blending = shotSpec.over ? THREE.AdditiveBlending : THREE.NoBlending;
    m.alphaToCoverage = false;
    m.needsUpdate = true;
  }
  const w = W.pipe ? W.pipe.w : W.canvas.width, h = W.pipe ? W.pipe.h : W.canvas.height;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
  const bg = W.scene.background;
  W.scene.background = null;
  const out = {}, px = new Uint16Array(w * h * 4), half = THREE.DataUtils.fromHalfFloat;
  const shown = [];
  W.scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && o.visible) shown.push(o); });
  R.setRenderTarget(rt);
  R.setClearColor(0, 0);
  R.clear();
  R.render(W.scene, W.camera);
  R.setRenderTarget(null);
  R.readRenderTargetPixels(rt, 0, 0, w, h, px);
  let sum = 0, n = 0, packed = 0;
  const hist = new Array(14).fill(0), map = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = half(px[i * 4]) * 64, on = half(px[i * 4 + 3]) > 0;
    if (on) { sum += v; packed += half(px[i * 4 + 1]) * 64; n++; hist[Math.min(13, v >> 2)]++; }
    const o = ((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4;
    map[o] = v * 6; map[o + 1] = v * 6 > 255 ? 80 : v * 3; map[o + 2] = 255 - v * 8; map[o + 3] = 255;
  }
  rt.dispose();
  W.scene.background = bg;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(map, w, h), 0, 0);
  return { mean: +(sum / n).toFixed(2), packed: +(packed / n).toFixed(2), share: +(n / w / h).toFixed(3), hist: hist.map((x) => +(x / n).toFixed(3)), img: c.toDataURL('image/png') };
};
