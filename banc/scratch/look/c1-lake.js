// Rain, snow, the mirror of a lake, the picture of a film: the same with and without the depth of the ground first?
import './bench.js';
import * as THREE from 'three';

window.cost = async (spec) => {
  const W = window.W, R = W.renderer, gl = R.getContext(), out = { diffs: {}, pics: {} }, cw = W.canvas.width, ch = W.canvas.height;
  let all = [], mat = null;
  const first = () => { all = []; W.terrain.group.traverse((o) => { if (o.material && o.material.name === 'depth first') { all.push(o); mat = o.material; } }); };
  first();
  const set = (on) => (mat.visible = on);
  const pixels = () => { const a = new Uint8Array(W.canvas.width * W.canvas.height * 4); R.setRenderTarget(null); gl.readPixels(0, 0, W.canvas.width, W.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const url = () => W.canvas.toDataURL('image/png');
  const mirror = () => { const m = W.water.mirror; if (!m || !m.rt || m.rt.width <= 16) return null; const a = new Uint16Array(m.rt.width * m.rt.height * 4); R.readRenderTargetPixels(m.rt, 0, 0, m.rt.width, m.rt.height, a); R.setRenderTarget(null); return a; };
  const un = THREE.DataUtils.fromHalfFloat;
  const differ = (A, B) => {
    if (!A || !B) return null;
    let n = 0, much = 0, most = 0, sum = 0; const half = A instanceof Uint16Array;
    for (let i = 0; i < A.length; i += 4) { let e = 0; for (let c = 0; c < 3; c++) if (A[i + c] !== B[i + c]) e = Math.max(e, half ? 255 * Math.abs(Math.sqrt(Math.max(0, un(A[i + c]))) - Math.sqrt(Math.max(0, un(B[i + c])))) : Math.abs(A[i + c] - B[i + c])); if (A[i]) sum++; if (e) { n++; if (e > 8) much++; most = Math.max(most, e); } }
    return { of: A.length / 4, lit: sum, points: n, seen: much, most: +most.toFixed(1) };
  };
  const down = W.pipe.weather;
  const one = (on) => { set(on); W._dt = null; W.render(); return { p: pixels(), m: mirror(), calls: R.info.render.calls }; };
  const tour = (name, keep) => {
    one(false); const a = one(false), b = one(false), c = one(true), d = one(true);
    // (in turn, longer: is it the pass, or something that came meanwhile?)
    const turn = []; for (let i = 0, was = d; i < 6; i++) { const now = one(i % 2 === 1); turn.push([i % 2 ? 'on' : 'off', differ(was.p, now.p).points, differ(b.p, now.p).points, differ(c.p, now.p).points, differ(b.m, now.m) && differ(b.m, now.m).points]); was = now; }
    if (keep) { const n = a.p.length, D = new Uint8ClampedArray(n), w = W.canvas.width, h = W.canvas.height; for (let i = 0; i < n; i += 4) { const q = ((h - 1 - ((i / 4 / w) | 0)) * w + ((i / 4) % w)) * 4; for (let k = 0; k < 3; k++) D[q + k] = 8 * Math.abs(b.p[i + k] - c.p[i + k]); D[q + 3] = 255; } const v = document.createElement('canvas'); v.width = w; v.height = h; v.getContext('2d').putImageData(new ImageData(D, w, h), 0, 0); if (!name.startsWith('ride')) out.pics[name + '-where'] = v.toDataURL('image/png'); }
    out.diffs[name] = { size: W.canvas.width + 'x' + W.canvas.height, samples: W.pipe.scene.samples, near: all.filter((o) => o.visible).length, calls: [a.calls, c.calls], L: down && { ...down.L }, on: down && down.on, mirror: W.water.mirror && [W.water.mirror.rt.width, W.water.mirror.rt.height, W.water.mirror.cam.layers.mask], turn, again: differ(a.p, b.p), first: differ(b.p, c.p), firstAgain: differ(c.p, d.p), mirrorAgain: differ(a.m, b.m), mirrorFirst: differ(b.m, c.m), err: gl.getError() };
    if (keep) { set(true); W._dt = null; W.render(); out.pics[name + '-on'] = url(); set(false); W._dt = null; W.render(); out.pics[name + '-off'] = url(); set(true); }
  };
  const calm = async (sky) => {
    W.setDay({ hour: 15, sky });
    for (let i = 0; i < 400; i++) { W.update(0.02, { sync: true, ride: 0 }); if (sky === 'few' || (down && down.on)) { if (i > 8) break; } W.render(); await new Promise((r) => setTimeout(r, 40)); }
    if (W.ready) await W.ready;
    for (let i = 0; i < 6; i++) W.update(0.02, { sync: true });
    first();
  };
  window.shot({ cam: spec.cam });
  for (const sky of 'few'.split(',')) {
    await calm(sky);
    if (spec.ride) tour('ride-' + sky, true); else { set(true); for (let i = 0; i < 4; i++) { W.update(0.02, { sync: true }); W.render(); } out.pics['ride-' + sky] = url(); }
    W.beginExport(cw, ch);
    first(); W.update(0.02, { sync: true });
    // over the nearest shore, low, looking along the lake
    const c = W.camera, p = W.rider.position, L = W.water.lakes.map((l) => { const x = Math.max(l.box[0], Math.min(p.x, l.box[2])), z = Math.max(l.box[1], Math.min(p.z, l.box[3])); return { l, x, z, d: Math.hypot(x - p.x, z - p.z) }; }).sort((a, b) => a.d - b.d)[0];
    out.lake = L && [L.d, L.l.y, L.l.box];
    if (L) { const X = (L.l.box[0] + L.l.box[2]) / 2, Z = (L.l.box[1] + L.l.box[3]) / 2; c.position.set(p.x, Math.max(p.y, L.l.y) + 14, p.z); c.lookAt(X, L.l.y, Z); c.updateMatrixWorld(); }
    for (let i = 0; i < 8; i++) { W._dt = null; W.render(); await new Promise((r) => setTimeout(r, 60)); }
    tour('lake-' + sky, true);
    const M = W.water.mirror; if (M) { const [w, h] = [M.rt.width, M.rt.height], a = mirror(); if (a) { const v = document.createElement('canvas'); v.width = w; v.height = h; const D = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < a.length; i += 4) { for (let k = 0; k < 3; k++) D[i + k] = 255 * Math.sqrt(Math.max(0, un(a[i + k])) / 3); D[i + 3] = 255; } v.getContext('2d').putImageData(new ImageData(D, w, h), 0, 0); out.pics.mirror = v.toDataURL('image/png'); } }
    out.diffs.lakeAt = out.lake;
    W.endExport(); W.update(0.02, { sync: true });
  }
  return out;
};
