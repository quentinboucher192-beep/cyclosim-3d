// The processor's time of the page for one picture of a ride, by family of objects: calls, states, time.
import './bench.js';
import * as THREE from 'three';
const FAM = [[/^depth first/, 'depth first'], [/^ground/, 'ground'], [/tuft|blade|leaves1|reed|crop|plant/, 'tufts'], [/^tree mesh/, 'trees near'], [/^tree pict/, 'tree pictures'], [/wall|roof|front|shop|room|facade|house|window|door/, 'buildings'], [/^road|^pave|walk|street|kerb|slab|sideroad/, 'road'], [/^land|far/, 'far land'], [/^sky|dome/, 'sky'], [/lake|water|torrent|river|foam|mist/, 'water'], [/rock|boulder|cliff|stone/, 'rocks']];
const names = new WeakMap();
const nameOf = (o, m) => { if (names.has(m)) return names.get(m); let k = m.name || ''; if (!k) { try { k = String(m.customProgramCacheKey()).replace(/\s+/g, ' '); } catch { /* none */ } } if (!k || /^onBeforeCompile/.test(k)) { let p = o; while (p && !p.name) p = p.parent; k = 'prop ' + ((p && p.name) || o.name || m.type); } k = k.slice(0, 44); names.set(m, k); return k; };
window.ready1 = (opt) => {
  const W = window.W;
  W.pace = null;
  if (W.two) W.two.turns = opt.turns || 2;
  W.pipe.setSize(48, 27, 1);
  const own = W.rider.sized.bind(W.rider); W.rider.sized = (k) => own(k === Infinity ? k : 180);
  const fam = (sc, cam, o, m) => {
    if (W.ghosts) { if (o === W.ghosts.quad) return 'others laid'; let r = o; while (r.parent) r = r.parent; if (r === W.ghosts.stage) return 'others'; }
    if (o === W.pipe.quad || (o.geometry && o.geometry.type === 'PlaneGeometry' && cam === W.pipe.cam)) return 'image passes';
    if (!sc || cam.isOrthographicCamera && cam !== W.pipe.cam) { let p = o; while (p) { if (p === W.rider) return 'rider shadow'; p = p.parent; } return cam === W.two.sunEye ? 'rider shadow' : 'near shadows / from above'; }
    for (let p = o; p; p = p.parent) if (p === W.rider) return 'rider';
    if (cam !== W.two.land && cam !== W.camera) return 'mirror and others';
    const n = nameOf(o, m); for (const [r, f] of FAM) if (r.test(n)) return f;
    return 'props: ' + n;
  };
  const R = W.renderer, gl = R.getContext(), P = Object.getPrototypeOf(gl), px = new Uint8Array(4);
  // (each call as it is, but for one triangle: the software card is not what is measured)
  { const a = P.drawElements, b = P.drawArrays, c = P.drawElementsInstanced, d = P.drawArraysInstanced;
    P.drawElements = function (m, n, t, o) { a.call(this, m, n > 3 ? 3 : n, t, o); }; P.drawArrays = function (m, f, n) { b.call(this, m, f, n > 3 ? 3 : n); };
    P.drawElementsInstanced = function (m, n, t, o, i) { c.call(this, m, n > 3 ? 3 : n, t, o, i ? 1 : 0); }; P.drawArraysInstanced = function (m, f, n, i) { d.call(this, m, f, n > 3 ? 3 : n, i ? 1 : 0); }; }
  const nap = (ms = 2) => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return new Promise((r) => setTimeout(r, ms)); };
  window.pics = async (n, step = 0.13, mode = '', G = 0) => {
    const mv = [], states = () => Array.from({ length: 10 }, (_, i) => i < G ? { s: W.s + [3, 5, 7, 9, 12, 15, 19, 24, 30, 40][i], speed: 8, cadence: 80 + i, side: i % 2 ? 0.8 : -0.8, shown: 1 } : null);
    const up = [], dr = [], T = {}, C = {}, U = {};
    let now = null; const f = R.renderBufferDirect;
    const KIND = (k) => k === 'useProgram' ? 'prog' : /^bindTexture$/.test(k) ? 'tex' : /^bind(Buffer|VertexArray|BufferBase|BufferRange)$/.test(k) ? 'buf' : /^uniform/.test(k) ? 'uni' : /^(draw|multiDraw)/.test(k) ? 'draw' : /^(buffer|tex)Sub|^bufferData|^texImage/.test(k) ? 'send' : 'other';
    const hooked = [];
    if (mode === 'count') for (const k of Object.getOwnPropertyNames(P)) { let d = Object.getOwnPropertyDescriptor(P, k); if (typeof d.value !== 'function') continue; const kind = KIND(k), v = d.value; hooked.push(k); gl[k] = function (...a) { const c = (C[now || 'between'] ??= { prog: 0, tex: 0, buf: 0, uni: 0, draw: 0, send: 0, other: 0 }); c[kind]++; if (kind === 'uni' || kind === 'other') U[k] = (U[k] || 0) + 1; return v.apply(gl, a); }; }
    if (mode) R.renderBufferDirect = function (cam, sc, g, m, o, grp) { now = fam(sc, cam, o, m); const t = performance.now(); f.call(this, cam, sc, g, m, o, grp); const e = performance.now() - t; const q = (T[now] ??= [0, 0]); q[0]++; q[1] += e; now = null; };
    for (let i = 0; i < n; i++) {
      W.setState(W.s + step, 8, 85, 220);
      const a = performance.now(); W.update(0.016); const b0 = performance.now(); if (W.ghosts) W.ghosts.move(states(), 0.016); const b = performance.now(); mv.push(b - b0); W.render(); const c = performance.now();
      up.push(b0 - a); dr.push(c - b);
      const h = now; now = 'nap'; if (mode === 'count') for (const k of hooked) delete gl[k];
      await nap();
      if (mode === 'count') { delete C.nap; for (const k of hooked) { /* back */ } now = h; if (i < n - 1) rehook(); }
    }
    function rehook() { for (const k of hooked) { const v = P[k], kind = KIND(k); gl[k] = function (...a) { const c = (C[now || 'between'] ??= { prog: 0, tex: 0, buf: 0, uni: 0, draw: 0, send: 0, other: 0 }); c[kind]++; if (kind === 'uni' || kind === 'other') U[k] = (U[k] || 0) + 1; return v.apply(gl, a); }; } }
    for (const k of hooked) delete gl[k];
    R.renderBufferDirect = f;
    const q = (v, k) => +v.slice().sort((x, y) => x - y)[Math.floor(k * (v.length - 1))].toFixed(3), mean = (v) => +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(3), trim = (v) => mean(v.slice().sort((x, y) => x - y).slice(0, Math.ceil(v.length * 0.9)));
    const each = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? +(v / n).toFixed(2) : Array.isArray(v) ? v.map((x) => +(x / n).toFixed(3)) : Object.fromEntries(Object.entries(v).map(([a, b]) => [a, +(b / n).toFixed(1)]))]));
    return { mv: [q(mv, 0.5), trim(mv), mean(mv)], seen: W.ghosts ? W.ghosts.seen.length : 0, up: [q(up, 0.5), trim(up), mean(up)], dr: [q(dr, 0.5), trim(dr), mean(dr)], T: each(T), C: each(C), U: Object.fromEntries(Object.entries(each(U)).sort((x, y) => y[1] - x[1]).slice(0, 24)) };
  };
  let n = 0, vis = 0, auto = 0; W.scene.traverse((o) => { n++; if (o.visible) vis++; if (o.matrixAutoUpdate) auto++; });
  return { objects: n, visible: vis, auto, iso: self.crossOriginIsolated, riderObjects: (() => { let k = 0, m = 0; W.rider.traverse((o) => { k++; if (o.isMesh) m++; }); return [k, m]; })() };
};
window.toggle = (what, on) => { const W = window.W; if (what === 'first') { let m = null; W.terrain.group.traverse((o) => { if (o.material && o.material.name === 'depth first') m = o.material; }); if (m) m.visible = on; } };

import * as riders from 'proj/world/rider.js';
window.group = async (n) => {
  const W = window.W; await riders.preloadRider(W.quality, ['route']);
  const ok = await W.setGhosts(Array.from({ length: n }, (_, i) => ({ jersey: '#1d4ed8', helmet: '#ffffff', bike: ['#b5121b', '#1e2a3a', '#f2f2f2'][i % 3], skin: '#c98d6b' })));
  W.ghosts.opacity = 1; const d = W.ghosts.draw.bind(W.ghosts); W.ghosts.draw = (c) => d(c, 1920, 1080); return ok;
};
