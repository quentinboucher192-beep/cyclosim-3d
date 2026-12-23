// Quality of the encoders, on the real pictures.
import * as THREE from 'three';
import { pack, Packer } from 'proj/world/packed.js';
window.THREE = THREE;
const SHOW = `precision highp float; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D uSrc; uniform int uLevel; uniform int uEnc; layout(location=0) out vec4 o;
void main() { vec4 c = texelFetch(uSrc, ivec2(gl_FragCoord.xy), uLevel);
 if (uEnc == 1) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c.rgb));
 o = c; }`;
const VERT = 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
let R, P, quad, cam, mat;
function setup() {
  if (R) return;
  R = new THREE.WebGLRenderer({ antialias: false, reversedDepthBuffer: true });
  window.R = R;
  P = new Packer(R, { force: true });
  window.P = P;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: SHOW, uniforms: { uSrc: { value: null }, uLevel: { value: 0 }, uEnc: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  quad = new THREE.Mesh(g, mat); quad.frustumCulled = false; cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
}
function read(t, l, w, h) {
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), px = new Uint8Array(w * h * 4);
  mat.uniforms.uSrc.value = t; mat.uniforms.uLevel.value = l; mat.uniforms.uEnc.value = t.colorSpace === THREE.SRGBColorSpace ? 1 : 0; mat.uniformsNeedUpdate = true;
  quad.material = mat;
  R.setRenderTarget(rt); R.render(quad, cam); R.readRenderTargetPixels(rt, 0, 0, w, h, px); R.setRenderTarget(null); rt.dispose();
  return px;
}
const psnr = (a, b, chans) => { let s = 0, n = 0, m = 0; for (let i = 0; i < a.length; i += 4) for (const c of chans) { const d = a[i + c] - b[i + c]; s += d * d; n++; if (Math.abs(d) > m) m = Math.abs(d); } return [+(10 * Math.log10(65025 / Math.max(1e-6, s / n))).toFixed(1), m]; };
function png(px, w, h, x0, y0, W, H, k, alpha = false) {
  const c = document.createElement('canvas'); c.width = W * k; c.height = H * k; const g = c.getContext('2d'), im = new ImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = ((y0 + y) * w + x0 + x) * 4, q = (y * W + x) * 4; for (let i = 0; i < 3; i++) im.data[q + i] = alpha ? px[o + 3] : px[o + i]; im.data[q + 3] = 255; }
  const d = document.createElement('canvas'); d.width = W; d.height = H; d.getContext('2d').putImageData(im, 0, 0);
  g.imageSmoothingEnabled = false; g.drawImage(d, 0, 0, W * k, H * k); return c.toDataURL('image/png');
}
const img = (u) => new THREE.ImageLoader().loadAsync(u);
// spec: { col, height, srgb, how, alpha, size, crop:[x,y,w] }
window.quality = async (spec) => {
  setup();
  const c = await img(spec.col), S = spec.size || c.naturalWidth, H = spec.size || c.naturalHeight;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, 0, 0, S, H);
  const d = new Uint8Array(g.getImageData(0, 0, S, H).data.buffer.slice(0));
  if (spec.height) { g.drawImage(await img(spec.height), 0, 0, S, H); const q = g.getImageData(0, 0, S, H).data; for (let i = 0; i < d.length; i += 4) d[i + 3] = q[i + 2]; }
  if (spec.pairs) { const m = []; for (const u of spec.pairs) { g.drawImage(await img(u), 0, 0, S, H); m.push(g.getImageData(0, 0, S, H).data); } for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 4; k++) d[i + k] = m[k][i + 1]; }
  const mk = () => { const t = new THREE.DataTexture(d, S, H); t.colorSpace = spec.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  const raw = mk(), pk = pack(mk(), spec.how, true);
  R.initTexture(raw);
  const t0 = performance.now();
  await P.all();
  const ms = Math.round(performance.now() - t0), out = { name: spec.name, how: spec.how, trial: P.stats.state, on: P.on, ms, levels: [] };
  for (let l = 0; l < 5; l++) { const w = Math.max(1, S >> l), h = Math.max(1, H >> l), a = read(raw, l, w, h), b = read(pk, l, w, h); out.levels.push([psnr(a, b, spec.how === 'pair' ? [0, 1] : [0, 1, 2]), spec.alpha ? psnr(a, b, [3]) : null]);
    if (l === 0 && spec.crop) { const [x, y, n] = spec.crop; out.img = [png(a, w, h, x, y, n, n, 4), png(b, w, h, x, y, n, n, 4)]; if (spec.alpha) out.img.push(png(a, w, h, x, y, n, n, 4, true), png(b, w, h, x, y, n, n, 4, true)); } }
  out.err = R.getContext().getError();
  raw.dispose(); pk.dispose();
  return out;
};
