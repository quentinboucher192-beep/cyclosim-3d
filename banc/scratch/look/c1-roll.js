// Is the picture of the landscape the same, point by point, whatever the order it is drawn in?
import './c2.js';
import * as THREE from 'three';
import { FINE } from 'proj/world/weather.js';

window.cost = async (spec) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), size = spec.size ?? 0.5;
  W.pipe.setSize(W.canvas.width, W.canvas.height, size);
  W.lighten(spec.light ?? 2);
  const x0 = W.rider.position.clone(), tiles0 = [...W.terrain.tiles.values()].filter((t) => t.lod === 0).map((t) => t.i + ',' + t.j).join(' ');
  const got = await window.ride({ turns: 3, scale: size, light: 2, fps: 3, speed: 14, log: false, cam: typeof spec.cam === 'string' ? spec.cam : 'chase', sync: true, frames: 85, img: true });
  const out = { diffs: {}, pics: { rode: got.img }, metres: Math.round(W.rider.position.distanceTo(x0)), tiles0 };
  const T = W.terrain, first = [], near = [];
  T.group.traverse((o) => o.material && o.material.name === 'depth first' && (first.push(o), (o.userData.was = o.visible)));
  const pool = T.crowd, ranked = pool._ranked;
  const cellwise = function (mesh, cells, n, x, z) { const to = mesh.geometry.attributes.aTree.data.array; let o = 0; for (const c of cells) { const dim = this._dim(c), f = c.data; for (let i = c.a * 6; i < c.b * 6; i += 6) { to.set([f[i] + c.cx - x, f[i + 1], f[i + 2] + c.cz - z, f[i + 3], dim ? f[i + 4] + 8 * dim[i / 6 - c.a] : f[i + 4], f[i + 5]], o); o += 6; } } this._sent(mesh, o, x, z); };
  const geos = [...new Set([...T.trees.fine, ...T.trees.light])], mine = geos.map((g) => g.index.array.slice());
  const back = (on) => geos.forEach((g, k) => { const a = mine[k], n = a.length / 3, b = g.index.array; for (let t = 0; t < n; t++) { const s = on ? n - 1 - t : t; for (let c = 0; c < 3; c++) b[t * 3 + c] = a[s * 3 + c]; } g.index.needsUpdate = true; });
  const set = ({ G, p, b }) => { first.forEach((o) => (o.visible = G && o.userData.was)); pool._ranked = p ? ranked : cellwise; pool.fresh = true; pool.update(W.two.land); back(!b); };
  W.pipe.setSize(W.canvas.width, W.canvas.height, size);
  const GOES = [[2], [1], [0]], cam = W.two.land, w = W.pipe.scene.width, h = W.pipe.scene.height;
  const depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType), rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const auto = R.shadowMap.autoUpdate, bg = W.scene.background, clear = R.autoClear;
  const draw = () => {
    R.shadowMap.autoUpdate = false;
    FINE.value.set(size, Math.log2(size), 0.37, 1);
    R.setRenderTarget(rt);
    GOES.forEach((l, k) => { cam.layers.mask = l.reduce((x, y) => x | (1 << y), 0); R.autoClear = !k; W.scene.background = k ? null : bg; R.render(W.scene, cam); });
    R.autoClear = clear; W.scene.background = bg; FINE.value.set(1, 0, 0, 0);
    const a = new Uint16Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.properties.get(rt).__webglFramebuffer);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.HALF_FLOAT, a);
    R.state.reset(); R.state.buffers.depth.setReversed(!!R.capabilities.reversedDepthBuffer); R.state.buffers.depth.setClear(1);
    return a;
  };
  const un = THREE.DataUtils.fromHalfFloat, NEW = { G: true, p: true, b: true }, OLD = { G: false, p: false, b: false };
  out.first = first.filter((o) => o.userData.was).length;
  set(OLD); draw(); const A = draw();
  { let m = 0, lo = 1e9, hi = -1e9, dark = 0; for (let i = 0; i < A.length; i += 4) { const v = un(A[i + 1]); m += v / (A.length / 4); lo = Math.min(lo, v); hi = Math.max(hi, v); } out.raw = { mean: m, lo, hi, values: new Set(A).size, err: got.err }; }
  const M = { again: OLD, ground: { ...OLD, G: true }, pictures: { ...OLD, p: true }, bunches: { ...OLD, b: true }, all: NEW };
  for (const [k, m] of Object.entries(M)) {
    set(m); draw(); const B = draw();
    let n = 0, much = 0, most = 0, sum = 0; const d = new Uint8ClampedArray(k === 'all' ? w * h * 4 : 0);
    for (let i = 0; i < w * h; i++) { let e = 0; for (let c = 0; c < 3; c++) if (A[i * 4 + c] !== B[i * 4 + c]) e = Math.max(e, Math.abs(Math.sqrt(Math.max(0, un(A[i * 4 + c]))) - Math.sqrt(Math.max(0, un(B[i * 4 + c]))))); if (e) { n++; sum += e; if (e > 0.03) much++; most = Math.max(most, e); } if (d.length) { const q = ((h - 1 - ((i / w) | 0)) * w + (i % w)) * 4; d[q] = d[q + 1] = d[q + 2] = e * 1500; d[q + 3] = 255; } }
    out.diffs[k] = { points: n, share: +((100 * n) / (w * h)).toFixed(4), seen: much, most: +most.toFixed(3), mean255: +((255 * sum) / (w * h)).toFixed(4) };
    if (d.length) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(d, w, h), 0, 0); out.pics.where = c.toDataURL('image/png'); }
  }
  // the time of the software drawing, in turn
  const t = { old: [], new: [] };
  for (let i = 0; i < 1; i++) for (const k of ['old', 'new']) { set(k === 'old' ? OLD : NEW); draw(); const s = performance.now(); draw(); t[k].push(Math.round(performance.now() - s)); }
  out.ms = t;
  // and of the copy of the pictures of trees
  const cp = { cells: [], ranked: [] };
  for (let i = 0; i < 15; i++) for (const k of ['cells', 'ranked']) { pool._ranked = k === 'cells' ? cellwise : ranked; pool.fresh = true; const s = performance.now(); pool.update(cam); cp[k].push(+(performance.now() - s).toFixed(2)); }
  out.copy = { trees: pool.view.geometry.instanceCount, cells: cp.cells.sort((a, b) => a - b)[7], ranked: cp.ranked.sort((a, b) => a - b)[7], worst: cp.ranked[14] };
  R.shadowMap.autoUpdate = auto; R.setRenderTarget(null); rt.dispose(); depthTexture.dispose();
  out.tiles = [out.tiles0, [...W.terrain.tiles.values()].filter((t) => t.lod === 0).map((t) => t.i + ',' + t.j).join(' ')];
  return out;
};
