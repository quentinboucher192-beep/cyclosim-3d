// How many times each pixel of the picture reads a texture: a measure of the
// cost of the materials that does not depend on the computer.
import './sbench.js';
import * as THREE from 'three';

const WORDS = ['texture2DGradEXT', 'textureGrad', 'texture2DLodEXT', 'textureLod', 'texture2D', 'textureCube', 'texelFetch', 'texture'];
const HEAD = `
float _rd = 0.0;
vec4 rq_t(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_2(sampler2D s, vec2 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_2(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(sampler2D s, vec2 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(mediump sampler2DArray s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_t(mediump sampler2DArray s, vec3 u, float b) { _rd += 1.0; return texture(s, u, b); }
vec4 rq_t(samplerCube s, vec3 u) { _rd += 1.0; return texture(s, u); }
float rq_t(mediump sampler2DShadow s, vec3 u) { _rd += 1.0; return texture(s, u); }
vec4 rq_g(sampler2D s, vec2 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
vec4 rq_g(mediump sampler2DArray s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
float rq_g(mediump sampler2DShadow s, vec3 u, vec2 a, vec2 b) { _rd += 1.0; return textureGrad(s, u, a, b); }
float rq_l(mediump sampler2DShadow s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(sampler2D s, vec2 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(mediump sampler2DArray s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_l(samplerCube s, vec3 u, float l) { _rd += 1.0; return textureLod(s, u, l); }
vec4 rq_f(highp sampler2D s, ivec2 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
vec4 rq_f(mediump sampler2DArray s, ivec3 u, int l) { _rd += 1.0; return texelFetch(s, u, l); }
`;
const NAME = { texture2DGradEXT: 'rq_g', textureGrad: 'rq_g', texture2DLodEXT: 'rq_l', textureLod: 'rq_l', texture2D: 'rq_2', textureCube: 'rq_t', texelFetch: 'rq_f', texture: 'rq_t' };

// over: every surface drawn counts, those hidden afterwards by a nearer one too
window.reads = async (shotSpec) => {
  const W = window.W, R = W.renderer, list = new Set();
  await window.shot(shotSpec);
  W.scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (o.visible) list.add(m); });
  for (const m of list) {
    if (m.userData.counted) continue;
    m.userData.counted = true;
    const old = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = function (sh, r) {
      old.call(this, sh, r);
      let f = sh.fragmentShader.replace(/#include <([\w_/]+)>/g, (a, n) => THREE.ShaderChunk[n] || a).replace(/#include <([\w_/]+)>/g, (a, n) => THREE.ShaderChunk[n] || a);
      for (const w of WORDS) f = f.replace(new RegExp(`(^|[^\\w])${w}(\\s*\\()`, 'g'), (a, b, c) => b + '@' + NAME[w] + c);
      f = f.replace(/@/g, '');
      const k = f.lastIndexOf('}');
      // (the count, in the red of the picture; nothing else)
      f = f.slice(0, k) + '\n gl_FragColor = vec4(_rd / 64.0, 0.0, 0.0, 1.0);\n' + f.slice(k);
      sh.fragmentShader = HEAD + f;
    };
    m.customProgramCacheKey = () => key + '|count';
    m.blending = shotSpec.over ? THREE.AdditiveBlending : THREE.NoBlending;
    m.alphaToCoverage = false;
    m.needsUpdate = true;
  }
  let said = window.said || 0;
  R.debug.onShaderError = (gl, p, vs, fs) => {
    const why = gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(p) || '';
    if (said++ < 2) console.error('BAD ' + why.slice(0, 200) + '\n' + gl.getShaderSource(fs).split('\n').slice(0, 95).map((l, i) => (i + 1) + ' ' + l.slice(0, 110)).join('\n').slice(-3600));
    window.said = said;
  };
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
  let sum = 0, n = 0;
  const hist = new Array(14).fill(0), map = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = half(px[i * 4]) * 64, on = half(px[i * 4 + 3]) > 0;
    if (on) { sum += v; n++; hist[Math.min(13, v >> 2)]++; }
    const o = ((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4;
    map[o] = v * 6; map[o + 1] = v * 6 > 255 ? 80 : v * 3; map[o + 2] = 255 - v * 8; map[o + 3] = 255;
  }
  rt.dispose();
  W.scene.background = bg;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(map, w, h), 0, 0);
  return { bad: window.said || 0, mean: +(sum / n).toFixed(2), share: +(n / w / h).toFixed(3), hist: hist.map((x) => +(x / n).toFixed(3)), img: c.toDataURL('image/png') };
};
