// The sun of the trees worked out once instead of once per shadow map: is the
// picture the same, and how does the bark go from one kind of shadow to the other?
import './bench.js';
import * as THREE from 'three';
import { FINE } from 'proj/world/weather.js';

const was = (s) => s.replace(/#if defined\( RE_Direct \) && defined\( USE_SHADOWMAP \) && NUM_DIR_LIGHTS == 2[\s\S]*?#elif \( NUM_DIR_LIGHTS/, '#if ( NUM_DIR_LIGHTS');
const later = (s) => s.replace('smoothstep(16.0, 26.0, tFar)', 'smoothstep(16.0, 26.0, tFar + 0.5)');
const hard = (s) => s.replace('mix( tBake, lit, tReal )', 'lit');
const WAYS = { old: was, once: hard, new: (s) => s, oldLater: (s) => later(was(s)), newLater: later };
window.cost = (spec) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), size = spec.size ?? 0.5;
  W.pipe.setSize(W.canvas.width, W.canvas.height, size);
  W.lighten(spec.light ?? 2);
  const out = { diffs: {}, pics: {}, texts: {}, changed: {} };
  window.shot(spec);
  const mats = new Set();
  W.scene.traverse((o) => { if (o.material && /^tree (mesh|picture)/.test(o.material.name) && o.material.type === 'MeshLambertMaterial') mats.add(o.material); });
  let way = 'new';
  for (const m of mats) {
    const made = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = function (sh, r) {
      made.call(this, sh, r);
      const t = WAYS[way](sh.fragmentShader);
      out.changed[m.name + ' ' + way] = t !== sh.fragmentShader;
      sh.fragmentShader = t;
    };
    m.customProgramCacheKey = () => key + '~' + way;
  }
  const GOES = [[2, 1], [0]], cam = W.two.land, w = W.pipe.scene.width, h = W.pipe.scene.height;
  const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType), rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const bg = W.scene.background, clear = R.autoClear, auto = R.shadowMap.autoUpdate;
  const un = THREE.DataUtils.fromHalfFloat;
  const draw = (k) => {
    way = k;
    for (const m of mats) m.needsUpdate = true;
    R.shadowMap.autoUpdate = false;
    FINE.value.set(size, Math.log2(size), 0.37, 1);
    for (let t = 0; t < 2; t++) {
      R.setRenderTarget(rt);
      GOES.forEach((l, n) => { cam.layers.mask = l.reduce((x, y) => x | (1 << y), 0); R.autoClear = !n; W.scene.background = n ? null : bg; R.render(W.scene, cam); });
    }
    R.autoClear = clear; W.scene.background = bg; FINE.value.set(1, 0, 0, 0);
    const a = new Uint16Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.properties.get(rt).__webglFramebuffer);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.HALF_FLOAT, a);
    R.state.reset(); R.state.buffers.depth.setReversed(!!R.capabilities.reversedDepthBuffer); R.state.buffers.depth.setClear(1);
    const f = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) f[i * 3 + c] = 255 * Math.sqrt(Math.min(1, Math.max(0, un(a[i * 4 + c]))));
    for (const m of mats) { const p = R.properties.get(m).currentProgram; if (p) out.texts[m.name + ' ' + k] = [gl.getShaderSource(p.vertexShader), gl.getShaderSource(p.fragmentShader)]; }
    return f;
  };
  const diff = (A, B) => {
    let n = 0, half = 0, over = 0, most = 0, sum = 0, at = 0;
    for (let i = 0; i < w * h; i++) {
      const e = Math.max(Math.abs(A[i * 3] - B[i * 3]), Math.abs(A[i * 3 + 1] - B[i * 3 + 1]), Math.abs(A[i * 3 + 2] - B[i * 3 + 2]));
      if (e) n++; if (e > 0.5) half++; if (e > 8) over++; if (e > most) { most = e; at = i; } sum += e;
    }
    return { points: n, overHalf: half, over8: over, most: +most.toFixed(2), x: at % w, y: h - 1 - ((at / w) | 0), mean: +(sum / (w * h)).toFixed(5) };
  };
  const pic = (A) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (h - 1 - y) * w + x, o = (y * w + x) * 4; for (let k = 0; k < 3; k++) d[o + k] = Math.min(255, A[i * 3 + k] * 1.25); d[o + 3] = 255; }
    c.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0); return c.toDataURL('image/png');
  };
  draw('old');
  const D = {}; for (const k of ['old', 'once', 'new', 'oldLater', 'newLater']) D[k] = draw(k);
  out.diffs['old again'] = diff(D.old, draw('old'));
  out.diffs['once, same switch as before'] = diff(D.old, D.once);
  out.diffs['once and fade'] = diff(D.old, D.new);
  out.diffs['0.5 m further, old'] = diff(D.old, D.oldLater);
  out.diffs['0.5 m further, new'] = diff(D.new, D.newLater);
  out.pics.old = pic(D.old); out.pics.new = pic(D.new); out.size = w + 'x' + h; out.mats = [...mats].map((m) => m.name);
  R.shadowMap.autoUpdate = auto; R.setRenderTarget(null);
  return out;
};
