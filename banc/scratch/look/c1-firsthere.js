// Is the picture of the landscape the same, point by point, whatever the order it is drawn in?
import './bench.js';
import * as THREE from 'three';
import { FINE } from 'proj/world/weather.js';

// The raw scenery with and without the depth of the ground first, point by point. (W: the world; places: how many)
const SAMPLES = 0;
const raw = async (W, places, say) => {
  const R = W.renderer, gl = R.getContext(), P = W.pipe.scene, w = P.width, h = P.height;
  const update = W.update.bind(W), render = W.render.bind(W), setState = W.setState.bind(W), snap = W.snap.bind(W);
  W.update = W.render = W.setState = W.snap = () => {}; // (the page has a loop of its own)
  const out = { card: '', size: w + 'x' + h, reversed: R.capabilities.reversedDepthBuffer, views: [] };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'); out.card = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const RT = P.constructor.name === 'WebGLRenderTarget' || P.isWebGLRenderTarget ? P.constructor : null, DT = P.depthTexture.constructor;
  const depthTexture = new DT(w, h, 1015), rt = new RT(w, h, { type: 1016, samples: SAMPLES, depthTexture, minFilter: 1003, magFilter: 1003, generateMipmaps: false });
  let mat = null; const first = () => { const l = []; W.terrain.group.traverse((o) => { if (o.material && o.material.name === 'depth first') { l.push(o); mat = o.material; } }); return l; };
  const un = (v) => { const e = (v >> 10) & 31, m = v & 1023, s = v & 32768 ? -1 : 1; return s * (e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + m / 1024)) : 2 ** -14 * (m / 1024)); };
  // the same depth worked out in other orders of the sums, on purpose: rounded otherwise (a graphics card that would not round the two programs alike)
  const others = {};
  const twist = (l) => { if (!others.a) { const m = l[0].material; for (const [k, at] of [['a', '(projectionMatrix * modelViewMatrix) * vec4(position, 1.0)'], ['b', 'projectionMatrix * (viewMatrix * (modelMatrix * vec4(position, 1.0)))']]) { const c = m.clone(); c.name = 'depth first'; c.vertexShader = 'void main(){ gl_Position = ' + at + '; }'; others[k] = c; } } return others; };
  const auto = R.shadowMap.autoUpdate, bg = W.scene.background, clear = R.autoClear;
  const draw = (cam, goes) => {
    R.shadowMap.autoUpdate = false;
    R.setRenderTarget(rt);
    goes.forEach((l, k) => { cam.layers.mask = l.reduce((x, y) => x | (1 << y), 0); R.autoClear = !k; W.scene.background = k ? null : bg; R.render(W.scene, cam); });
    R.autoClear = clear; W.scene.background = bg; R.shadowMap.autoUpdate = auto;
    const a = new Uint16Array(w * h * 4); R.readRenderTargetPixels(rt, 0, 0, w, h, a); R.setRenderTarget(null);
    return a;
  };
  const differ = (A, B) => { let n = 0, much = 0, most = 0, al = 0, alm = 0; for (let i = 0; i < w * h; i++) { let e = 0; const g = A[i * 4 + 3], q = B[i * 4 + 3]; if (g !== q) { al++; alm = Math.max(alm, Math.abs(un(g) - un(q))); } for (let c = 0; c < 3; c++) { const a = A[i * 4 + c], b = B[i * 4 + c]; if (a !== b) e = Math.max(e, Math.abs(Math.sqrt(Math.max(0, un(a))) - Math.sqrt(Math.max(0, un(b)))), 1e-6); } if (e) { n++; if (e > 0.03) much++; most = Math.max(most, e); } } return [n, much, +most.toFixed(3), al, +alm.toFixed(3)]; };
  const len = W.path.length || W.path.route.length || 3000;
  const shipped = (first(), [mat.polygonOffsetFactor, mat.polygonOffsetUnits]);
  out.shipped = shipped; out.relief = [1e9, -1e9];
  for (let v = 0; v < places; v++) {
    const s = len * (0.06 + (0.88 * v) / places);
    setState(s, 8, 85, 220); snap(); update(0.05, { sync: true });
    for (let i = 0; i < 25; i++) { update(0.02, { sync: true }); if (i % 5 === 4) await new Promise((r) => setTimeout(r, 30)); }
    render();
    const p = W.rider.position, H = (x, z) => W.field.height(x, z), land = W.two.land;
    out.relief = [Math.min(out.relief[0], Math.round(p.y)), Math.max(out.relief[1], Math.round(p.y))];
    // the way the slope goes there, 25 m around; a low eye beside the road, looking across it: the ground at a grazing angle
    const f = [Math.sin(W.rider.rotation.y), Math.cos(W.rider.rotation.y)], side = v % 2 ? 1 : -1, eyes = [['ride', null]];
    for (const [name, away, up, ahead, aside, look] of [['low', 12, 0.45, 70, 25, 0.6], ['across', 20, 0.9, 8, -60, 1.5]]) {
      const c = land.clone(), x = p.x - f[1] * away * side, z = p.z + f[0] * away * side, X = x + f[0] * ahead - f[1] * aside * side, Z = z + f[1] * ahead + f[0] * aside * side;
      c.position.set(x, H(x, z) + up, z); c.up.set(0, 1, 0); c.lookAt(X, H(X, Z) + look, Z); c.updateMatrixWorld(true); eyes.push([name, c]);
    }
    // (the steepest of the ground 40 m around the eye, %)
    const slope = (c) => { let m = 0; const q = c.position; for (let a = 0; a < 6.28; a += 0.4) for (const d of [5, 15, 40]) m = Math.max(m, Math.abs(H(q.x + Math.cos(a) * (d + 4), q.z + Math.sin(a) * (d + 4)) - H(q.x + Math.cos(a) * d, q.z + Math.sin(a) * d)) / 4); return Math.round(m * 100); };
    for (const [name, c] of eyes) {
      const cam = c || land, two = [[2, 1], [0]];
      W.terrain.lod(cam);
      const l = first().filter((o) => o.visible), show = (on) => l.forEach((o) => (o.visible = on)), at = (a, b) => { mat.polygonOffsetFactor = a; mat.polygonOffsetUnits = b; };
      show(false); draw(cam, two); const A = draw(cam, two), row = { at: Math.round(W.s), y: Math.round(p.y), eye: name, slope: slope(cam),  tiles: l.length, again: differ(A, draw(cam, two)) };
      show(true);
      for (const [k, a, b] of [['shipped', ...shipped], ['quarter', shipped[0] / 4, shipped[1] / 4], ['none', 0, 0], ['wrong', -shipped[0], -shipped[1]]]) { at(a, b); draw(cam, two); row[k] = differ(A, draw(cam, two)); }
      at(...shipped);
      const T = twist(l), own = mat;
      for (const k of ['a', 'b']) for (const [f, u] of [[0, 0], [0.1, 8], [0.1, 512], [0.25, 512], [0.5, 512], [1, 512], [2, 512]]) { const m = T[k], n = f + '/' + u; m.polygonOffsetFactor = f; m.polygonOffsetUnits = u; l.forEach((o) => (o.material = m)); draw(cam, two); row['other ' + k + ' ' + n] = differ(A, draw(cam, two)); }
      l.forEach((o) => (o.material = own)); mat = own;
      // (how much of the picture is ground: its points when it alone is hidden)
      const g = []; W.terrain.group.traverse((o) => { if (o.isMesh && o.renderOrder === 2 && o.visible) g.push(o); }); show(false); const ms = g.map((o) => o.layers.mask); g.forEach((o) => (o.layers.mask = 0)); row.ground = differ(A, draw(cam, two))[0]; g.forEach((o, i) => (o.layers.mask = ms[i])); show(true);
      row.err = gl.getError();
      out.views.push(row); say && say(JSON.stringify(row));
    }
  }
  const S = {}; for (const k of Object.keys(out.views[0]).filter((k) => Array.isArray(out.views[0][k]))) S[k] = [out.views.reduce((a, r) => a + r[k][0], 0), out.views.reduce((a, r) => a + r[k][1], 0), Math.max(...out.views.map((r) => r[k][2])), out.views.reduce((a, r) => a + r[k][3], 0), Math.max(...out.views.map((r) => r[k][4]))];
  out.total = S; out.ground = out.views.reduce((a, r) => a + r.ground, 0); out.points = out.views.length * w * h;
  delete W.update; delete W.render; delete W.setState; delete W.snap; rt.dispose(); depthTexture.dispose();
  return out;
};

window.cost = async (spec) => { const W = window.W; W.pipe.setSize(W.canvas.width, W.canvas.height, spec.size); W.render(); const r = await raw(W, 2, null); return { diffs: { ...Object.fromEntries(r.views.map((v, i) => ['v' + i, v])), total: { ...r, views: 0 } }, pics: {} }; };
