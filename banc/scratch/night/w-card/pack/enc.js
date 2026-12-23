// (area card) What the night's new pictures lose when they are packed: the real ones, decoded as the landscape does.
import * as THREE from 'three';
import { pack, Packer } from 'proj/world/packed.js';
import { LAYERS } from 'proj/world/wallkit.js';
const SHOW = `precision highp float; precision highp sampler2D;
uniform sampler2D uSrc; uniform int uLevel; uniform int uEnc; layout(location=0) out vec4 o;
void main() { vec4 c = texelFetch(uSrc, ivec2(gl_FragCoord.xy), uLevel);
 if (uEnc == 1) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c.rgb));
 o = c; }`;
const VERT = 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
let R, P, quad, cam, mat;
function setup() {
  if (R) return;
  R = new THREE.WebGLRenderer({ antialias: false, reversedDepthBuffer: true });
  P = new Packer(R, { force: true });
  P.patience = 1e9;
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
const psnr = (a, b, c) => { let s = 0, n = 0; for (let i = c; i < a.length; i += 4) { const d = a[i] - b[i]; s += d * d; n++; } return +(10 * Math.log10(65025 / Math.max(1e-6, s / n))).toFixed(1); };
const srgb = (x) => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)));
// how a point is shown. wall: its colours along two directions, its slope, lit by a low sun
const WAYS = {
  wall: (L) => (p) => {
    const q = [p[0] / 127.5 - 1, p[1] / 127.5 - 1], nx = p[2] / 127.5 - 1, ny = p[3] / 127.5 - 1, nz = Math.sqrt(Math.max(0.06, 1 - nx * nx - ny * ny)), l = 0.25 + 1.1 * Math.max(0, nx * 0.6 + ny * 0.55 + nz * 0.58);
    return [0, 1, 2].map((k) => { const g = Math.max(0.02, L.mean[k] + L.a[k] * q[0] + L.b[k] * q[1]); return srgb(g * g * l * 0.6); });
  },
  rgb: () => (p) => [p[0], p[1], p[2]],
  alpha: () => (p) => [p[3], p[3], p[3]],
  slope: () => (p) => { const nx = p[0] / 127.5 - 1, ny = p[1] / 127.5 - 1, nz = Math.sqrt(Math.max(0.06, 1 - nx * nx - ny * ny)), l = srgb(0.3 * (0.25 + 1.1 * Math.max(0, nx * 0.6 + ny * 0.55 + nz * 0.58))); return [l, l, l]; },
  cut: () => (p, x, y) => { const g = (x >> 3) + (y >> 3) & 1 ? 200 : 150, a = p[3] / 255; return [0, 1, 2].map((k) => p[k] * a + g * (1 - a)); },
};
function picture(px, w, way, [x0, y0, n], k) {
  const im = new ImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = ((y0 + y) * w + x0 + x) * 4, c = way(px.subarray(o, o + 4), x, y), q = ((n - 1 - y) * n + x) * 4; im.data.set([c[0], c[1], c[2], 255], q); }
  const d = document.createElement('canvas'); d.width = d.height = n; d.getContext('2d').putImageData(im, 0, 0);
  const c = document.createElement('canvas'); c.width = c.height = n * k; const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low'; g.drawImage(d, 0, 0, n * k, n * k);
  return c;
}
const load = async (u) => createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
function pixels(im, sx, sy, sw, sh, w, h, flip = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  if (flip) { g.translate(0, h); g.scale(1, -1); }
  g.drawImage(im, sx, sy, sw, sh, 0, 0, w, h);
  return new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
}
// spec: { name, file, size: [w, h], kind: 'four' | 'plain' | 'height' | 'side', height, srgb, hows, way, layer, crop: [x, y, n], k }
window.judge = async (s) => {
  setup();
  const im = await load('/assets/materials/' + s.file), [w, h] = s.size, a = '/assets/materials/';
  let d;
  if (s.kind === 'four') {
    d = new Uint8Array(w * h * 4); const H = im.width >> 1;
    for (let k = 0; k < 4; k++) { const q = pixels(im, (k & 1) * H, (k >> 1) * H, H, H, w, h); for (let i = 0; i < d.length; i += 4) d[i + k] = q[i]; }
  } else d = pixels(im, ...(s.from || [0, 0, im.width, im.height]), w, h);
  if (s.height) { const q = pixels(await load(a + s.height), ...(s.from || [0, 0, im.width, im.height]), w, h); for (let i = 0; i < d.length; i += 4) d[i + 3] = q[i]; }
  if (s.kind === 'side') { const q = pixels(im, w, s.from[1], w, h, w, h); for (let i = 0; i < d.length; i += 4) d[i + 3] = q[i]; }
  const mk = () => { const t = new THREE.DataTexture(d.slice(), w, h); t.colorSpace = s.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  const raw = mk(); R.initTexture(raw);
  const lv = [0, 1, 2], ref = lv.map((l) => read(raw, l, w >> l, h >> l)), out = { name: s.name, state: '' }, k = s.k || 2, ways = [].concat(s.way), sheets = [];
  const add = (px) => sheets.push(ways.map((x) => picture(px, w, WAYS[x](LAYERS[s.layer]), s.crop, k)));
  add(ref[0]);
  for (const how of s.hows) {
    const t = pack(mk(), how, true), t0 = performance.now();
    await P.send(t); await P.all();
    out[how + ' ms'] = Math.round(performance.now() - t0);
    const got = lv.map((l) => read(t, l, w >> l, h >> l));
    out[how] = got.map((g, l) => [0, 1, 2, 3].map((c) => psnr(ref[l], g, c)).join('/')).join('  ');
    add(got[0]);
    t.dispose();
  }
  raw.dispose();
  out.state = P.stats.state;
  const n = s.crop[2] * k, c = document.createElement('canvas'); c.width = sheets.length * (n + 6); c.height = ways.length * (n + 6); const g = c.getContext('2d');
  sheets.forEach((col, i) => col.forEach((p, j) => g.drawImage(p, i * (n + 6), j * (n + 6))));
  return { out, img: c.toDataURL('image/png') };
};
window.ready2 = true;
