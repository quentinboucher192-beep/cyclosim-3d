// A landscape of the application, its pictures packed or not, and what is lost.
import * as THREE from 'three';
import '/tmp/claude-0/s/259764356174/scratchpad/look/bench.js';
import { World } from 'proj/world/world.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { DEMO_ROUTES } from 'proj/route/demo.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import { pack, Packer } from 'proj/world/packed.js';
const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;
window.pack = pack;
window.Packer = Packer;

const lists = (m) => (Array.isArray(m) ? m : m ? [m] : []);
// every picture of the landscape, with the names it is read under
window.pics = (W) => {
  const out = new Map(), P = W.renderer.properties, see = (t, n) => t && t.isTexture && !t.isRenderTargetTexture && t.version > 0 && (out.get(t) || out.set(t, new Set()).get(t)).add(n);
  const roots = [W.scene]; if (W.kept) roots.push(W.kept);
  for (const r of roots) r.traverse((o) => { for (const m of [...lists(o.material), ...lists(o.customDepthMaterial)]) { see(m.map, 'map ' + (m.name || o.name || m.type)); const u = (P.has(m) && P.get(m).uniforms) || m.uniforms; for (const k in u || {}) for (const t of lists(u[k] && u[k].value)) see(t, k); } });
  return out;
};
window.look2 = async ({ gpx, demo, km = 1, span = 2.5, quality = 'medium', w = 960, h = 504, opts = {} }) => {
  const t0 = performance.now(), log = {};
  let pts, relief = true;
  if (gpx) pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points;
  else { pts = DEMO_ROUTES[demo || 0]().points; relief = false; }
  let s = 0, s0 = null, part = [];
  for (let i = 0; i < pts.length; i++) { if (i) s += dist(pts[i - 1], pts[i]); if (s < (km - span) * 1000 || s > (km + span) * 1000) continue; if (s0 === null) s0 = s; part.push(pts[i]); }
  const route = new Route({ id: 'bench', name: 'bench', points: part });
  let geo = null;
  if (relief) { await api.tiles.download('b', routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true })); geo = await loadGeoData(route, { settings: {} }); }
  if (window.W) { await window.W.release(); window.W = null; }
  await trees.preloadTrees();
  await ground.preloadGround(quality);
  const box = document.getElementById('box'); box.style.width = w + 'px'; box.style.height = h + 'px';
  const W = (window.W = new World(box, new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }), { quality, geo, colors: {}, cameraMode: 'chase', ...opts }));
  W.setState(Math.max(0, km * 1000 - s0), 8, 85, 220);
  W.update(0.016, { sync: true });
  await W.terrain.whenDraped(120000);
  for (let i = 0; i < 40; i++) W.update(0.05, { sync: true });
  await new Promise((r) => setTimeout(r, 2500));
  if (W.ready) await W.ready;
  W.update(0.05, { sync: true });
  log.made = Math.round(performance.now() - t0);
  if (W.packer) {
    W.packer.patience = 1e9;
    W.packer.compile();
    W.renderer.compile(W.scene, W.camera);
    const t1 = performance.now();
    for (const t of window.pics(W).keys()) if (!W.renderer.properties.has(t) || W.renderer.properties.get(t).__version !== t.version) await W.packer.send(t);
    await W.packer.all();
    log.packing = Math.round(performance.now() - t1);
    log.packer = W.packer.summary;
  }
  W.render();
  if (W.packer) { await W.packer.all(); W.packer.rest(); }
  log.ms = Math.round(performance.now() - t0);
  log.stats = W.stats;
  return log;
};
// what is on the card, by kind (raw: as if three.js had sent it)
window.table = () => {
  const W = window.W, P = W.renderer.properties, rows = [];
  for (const [t, names] of window.pics(W)) {
    const p = P.has(t) ? P.get(t) : {}, job = W.packer && W.packer.mine.get(t), im = t.image || {}, w = im.naturalWidth || im.width || 0, h = im.naturalHeight || im.height || 0, d = t.isDataArrayTexture ? im.depth : 1;
    const mip = t.minFilter === 1006 || t.minFilter === 1003 ? 1 : 4 / 3, one = { 1023: 4, 1030: 2, 1028: 1 }[t.format] || 4, half = t.type === 1016 ? 2 : t.type === 1015 ? 4 : 1;
    rows.push({ names: [...names].slice(0, 3).join(' '), w, h, d, raw: w * h * d * mip * one * half / 1048576, now: job && job.done ? w * h * d * mip * { bc1: 0.5, bc7: 1, bc5: 1 }[job.how] / 1048576 : w * h * d * mip * one * half / 1048576, how: job && job.done ? job.how : 'raw', sent: !!p.__webglTexture, srgb: t.colorSpace === 'srgb', want: t.userData.pack || '' });
  }
  return rows;
};

// ---------------------------------------------------------------- quality ---
const VERT = 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const show = (arr) => `precision highp float; precision highp sampler2D; precision highp sampler2DArray;
uniform ${arr ? 'sampler2DArray' : 'sampler2D'} uSrc; uniform ivec2 uAt; uniform int uEnc; layout(location=0) out vec4 o;
void main() { vec4 c = texelFetch(uSrc, ${arr ? 'ivec3(ivec2(gl_FragCoord.xy), uAt.y)' : 'ivec2(gl_FragCoord.xy)'}, uAt.x);
 if (uEnc == 1) c.rgb = mix(c.rgb * 12.92, 1.055 * pow(max(c.rgb, vec3(1e-6)), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c.rgb));
 o = c; }`;
let quad, cam, mats;
window.readTex = (t, l, layer, w, h) => {
  const r = window.W.renderer;
  if (!quad) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    quad = new THREE.Mesh(g); quad.frustumCulled = false; cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    mats = [0, 1].map((a) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: show(a), uniforms: { uSrc: { value: null }, uAt: { value: new THREE.Vector2() }, uEnc: { value: 0 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending }));
  }
  const m = mats[t.isDataArrayTexture ? 1 : 0], rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), px = new Uint8Array(w * h * 4), old = r.getRenderTarget(), auto = r.autoClear;
  m.uniforms.uSrc.value = t; m.uniforms.uAt.value.set(l, layer); m.uniforms.uEnc.value = t.colorSpace === 'srgb' ? 1 : 0; m.uniformsNeedUpdate = true; quad.material = m;
  r.autoClear = false; r.setRenderTarget(rt); r.render(quad, cam); r.readRenderTargetPixels(rt, 0, 0, w, h, px); r.setRenderTarget(old); r.autoClear = auto; rt.dispose();
  return px;
};
const psnr = (a, b, ch) => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) for (const c of ch) { const d = a[i + c] - b[i + c]; s += d * d; n++; } return +(10 * Math.log10(65025 / Math.max(1e-6, s / n))).toFixed(1); };
window.png = (px, w, h, x0, y0, W, H, k, alpha = false) => {
  const c = document.createElement('canvas'); c.width = W * k; c.height = H * k; const g = c.getContext('2d'), im = new ImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = ((y0 + y) * w + x0 + x) * 4, q = (y * W + x) * 4; for (let i = 0; i < 3; i++) im.data[q + i] = alpha ? px[o + 3] : px[o + i]; im.data[q + 3] = 255; }
  const d = document.createElement('canvas'); d.width = W; d.height = H; d.getContext('2d').putImageData(im, 0, 0);
  g.imageSmoothingEnabled = false; g.drawImage(d, 0, 0, W * k, H * k); return c.toDataURL('image/png');
};
// each picture (raw on the card), packed in several ways: PSNR of the colours / of the alpha at sizes 0, 1, 2
window.judge = async (filter, hows = ['photo', 'colour', 'both'], crop = null, most = 3) => {
  const many = {};
  const W = window.W, P = (window.P2 ||= Object.assign(new Packer(W.renderer, { force: true }), { _look: () => 0 })), out = [], imgs = []; // (it leaves the landscape alone)
  for (const [t, names] of window.pics(W)) {
    const name = [...names].join(' '), im = t.image, w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, d = t.isDataArrayTexture ? im.depth : 1;
    if (!name.match(filter) || !(w >= 128) || t.type !== THREE.UnsignedByteType) continue;
    const id = name.slice(0, 12) + w; if ((many[id] = (many[id] || 0) + 1) > most) continue;
    for (let y = 0; y < d; y++) {
      const a = window.readTex(t, 0, y, w, h), row = { name: name.slice(0, 40), size: `${w}x${h}`, layer: y };
      let lo = 255, hi = 0; for (let i = 3; i < a.length; i += 4) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; } row.alpha = lo + '-' + hi;
      const ref = [a, ...[1, 2].map((l) => window.readTex(t, l, y, w >> l, h >> l))];
      if (crop) imgs.push([row.name + y + '-raw', window.png(a, w, h, ...crop)]), hi > lo && imgs.push([row.name + y + '-rawA', window.png(a, w, h, ...crop, true)]);
      for (const how of hows) {
        if (how === 'pair' && t.colorSpace === 'srgb') continue;
        const q = new THREE.DataTexture(a, w, h); q.colorSpace = t.colorSpace; q.minFilter = THREE.LinearMipmapLinearFilter; q.magFilter = THREE.LinearFilter; q.generateMipmaps = true; q.needsUpdate = true; pack(q, how);
        await P.send(q); await P.all();
        const got = [0, 1, 2].map((l) => window.readTex(q, l, 0, w >> l, h >> l));
        row[how] = got.map((g, l) => (t.colorSpace === 'srgb' ? psnr(ref[l], g, [0, 1, 2]) + '/' + psnr(ref[l], g, [3]) : [0, 1, 2, 3].map((c) => psnr(ref[l], g, [c])).join('/'))).join(' ');
        if (crop) imgs.push([row.name + y + '-' + how, window.png(got[0], w, h, ...crop)]), hi > lo && imgs.push([row.name + y + '-' + how + 'A', window.png(got[0], w, h, ...crop, true)]);
        q.dispose();
      }
      out.push(row);
    }
  }
  return { out, imgs, state: P.stats.state };
};
window.ready2 = true;
