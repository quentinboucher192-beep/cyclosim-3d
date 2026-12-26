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
    out.diffs[name] = { size: W.canvas.width + 'x' + W.canvas.height, samples: W.pipe.scene.samples, near: all.filter((o) => o.visible).length, calls: [a.calls, c.calls], L: down && { ...down.L }, on: down && down.on, mirror: W.water.mirror && [W.water.mirror.rt.width, W.water.mirror.rt.height, W.water.mirror.cam.layers.mask], again: differ(a.p, b.p), first: differ(b.p, c.p), firstAgain: differ(c.p, d.p), mirrorAgain: differ(a.m, b.m), mirrorFirst: differ(b.m, c.m), err: gl.getError() };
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
  for (const sky of (spec.modes || 'few,rain,snow').split(',')) {
    await calm(sky);
    tour('ride-' + sky, true);
    W.beginExport(cw, ch);
    first(); W.update(0.02, { sync: true });
    tour('film-' + sky, true);
    W.endExport(); W.update(0.02, { sync: true });
  }
  return out;
};
