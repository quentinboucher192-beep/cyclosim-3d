// The light of a picture before the final look: to try looks on it elsewhere.
import './bench.js';
import * as THREE from 'three';
window.raw = (spec) => {
  const shown = window.shot(spec), W = window.W, P = W.pipe, r = W.renderer, S = P.mats.show.uniforms;
  const w = P.scene.width, h = P.scene.height, rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
  const eye = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const mat = (f) => new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: f, uniforms: { a: { value: null }, b: { value: null } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const two = mat('varying vec2 vUv; uniform sampler2D a, b; void main(){ vec3 c = textureLod(a, vUv, 0.0).rgb; float l = dot(textureLod(b, vUv, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4(c, l); }');
  const draw = (x, y, t) => { two.uniforms.a.value = x; two.uniforms.b.value = y; P.quad.material = two; r.setRenderTarget(t); const o = r.autoClear; r.autoClear = false; r.render(P.quad, P.cam); r.autoClear = o; r.setRenderTarget(null); };
  const read = (t, W2, H2) => { const px = new Uint16Array(W2 * H2 * 4); r.readRenderTargetPixels(t, 0, 0, W2, H2, px); return Float32Array.from(px, THREE.DataUtils.fromHalfFloat); };
  const seen = P.seen || P.scene;
  draw(seen.texture, S.tSoft.value, rt);
  const A = read(rt, w, h);
  draw(S.tGlow.value, S.tGlow.value, rt);
  const G = read(rt, w, h);
  draw(S.tEye.value, S.tEye.value, eye);
  const e = read(eye, 1, 1)[0];
  const img = (f) => {
    const c = document.createElement('canvas'), d = new Uint8ClampedArray(w * h * 4);
    c.width = w; c.height = h;
    for (let i = 0; i < w * h; i++) {
      const o = ((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4;
      f(i * 4, d, o);
      d[o + 3] = 255;
    }
    c.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0);
    return c.toDataURL('image/png');
  };
  const code = (B, k, d, o) => { const m = Math.max(B[k], B[k + 1], B[k + 2], 1e-6), x = Math.ceil(Math.log2(m)), s = 255 / 2 ** x; d[o] = B[k] * s; d[o + 1] = B[k + 1] * s; d[o + 2] = B[k + 2] * s; return x + 64; };
  const log = (v) => (Math.log2(Math.max(v, 1e-4)) + 13.3) * 13;
  const out = { a: img((k, d, o) => code(A, k, d, o)), b: img((k, d, o) => { const t = []; d[o] = code(A, k, t, 0); d[o + 1] = log(A[k + 3]); d[o + 2] = 0; }), c: img((k, d, o) => { for (let q = 0; q < 3; q++) d[o + q] = log(G[k + q]); }), eye: e, img: shown.img };
  rt.dispose(); eye.dispose(); two.dispose();
  return out;
};
