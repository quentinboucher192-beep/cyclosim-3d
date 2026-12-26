// The time of one program (software drawing) with some of its lines changed,
// all in the same page, one after the other, several times: c1-variants.js.
import './bench.js';
import * as THREE from 'three';
import { VARIANTS } from './c1-variants.js';

window.cost = (spec) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), size = spec.size ?? 0.5;
  W.pipe.setSize(W.canvas.width, W.canvas.height, size);
  W.lighten(spec.light ?? 2);
  const pic = window.shot(spec);
  const cam = W.two.land, w = W.pipe.scene.width, h = W.pipe.scene.height, what = new RegExp(spec.what || '^ground3');
  const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture });
  const f = R.renderBufferDirect;
  R.shadowMap.autoUpdate = false;
  let mine = false;
  const isMine = new WeakMap(), list = new Set();
  R.renderBufferDirect = function (c, sc, g, m, o, grp) { mine = isMine.get(m); return f.apply(this, arguments); };
  W.scene.traverse((o) => { for (const m of [].concat(o.material || [])) { let k = m.name || ''; if (!k) try { k = String(m.customProgramCacheKey()); } catch {} const y = what.test(k); isMine.set(m, y); if (y && (o.isMesh)) list.add(m); } });
  const KINDS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'], real = {};
  for (const k of KINDS) real[k] = gl[k].bind(gl);
  const t4 = new Uint16Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.HALF_FLOAT, t4);
  let sum = 0;
  for (const k of KINDS) gl[k] = (...a) => { if (!mine) return; wait(); const t = performance.now(); real[k](...a); wait(); sum += performance.now() - t; };
  const go = () => { cam.layers.mask = 7; R.setRenderTarget(rt); sum = 0; R.render(W.scene, cam); return sum; };
  const old = [...list].map((m) => [m, m.onBeforeCompile, m.customProgramCacheKey()]);
  let miss = {}, said = [];
  R.debug.onShaderError = (g, p, vs, fs) => said.push((g.getShaderInfoLog(fs) || g.getProgramInfoLog(p) || '').slice(0, 300));
  const set = (v) => {
    for (const [m, make, key] of old) {
      m.onBeforeCompile = function (sh, r) {
        make.call(this, sh, r);
        for (const [a, b, soft] of v.subs) { if (!sh.fragmentShader.includes(a)) { if (!soft) (miss[v.name] ||= new Set()).add(a.slice(0, 60)); } else sh.fragmentShader = sh.fragmentShader.split(a).join(b); }
      };
      m.customProgramCacheKey = () => key + '|' + v.name;
      m.needsUpdate = true;
    }
  };
  const all = [{ name: 'as it is', subs: [] }, ...VARIANTS.filter((v) => !v.what || v.what === (spec.what || '^ground3'))], T = all.map(() => []);
  const ref = [], half = new Uint16Array(w * h * 4), diff = [];
  let first = null;
  for (let n = 0; n < (spec.times || 4); n++) all.forEach((v, i) => {
    set(v);
    go();
    if (!n) { R.readRenderTargetPixels(rt, 0, 0, w, h, half); const u = THREE.DataUtils.fromHalfFloat; if (!i) first = half.slice(); else { let s = 0, c = 0, far = 0; for (let p = 0; p < w * h * 4; p += 4) { if (!half[p + 1]) continue; c++; const d = Math.abs(u(half[p + 1]) - u(first[p + 1])) / (0.05 + u(first[p + 1])); s += Math.min(d, 9); if (d > 0.15) far++; } diff[i] = [s / c, far / c]; } }
    T[i].push(go(), go());
  });
  for (const k of KINDS) delete gl[k];
  R.renderBufferDirect = f;
  R.setRenderTarget(null);
  const low = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 4)];
  const rows = all.map((v, i) => ({ k: v.name, ms: +low(T[i]).toFixed(0), share: +(low(T[i]) / low(T[0])).toFixed(3), diff: diff[i] && diff[i].map((x) => +x.toFixed(4)), miss: miss[v.name] && [...miss[v.name]] }));
  return { w, h, rows, bad: said, pic: pic.img };
};
