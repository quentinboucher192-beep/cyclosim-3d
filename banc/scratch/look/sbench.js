// Bench: a landscape loaded directly (no interface), pictures at given places.
import * as THREE from 'three';
import { World } from 'proj/world/world.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { CLASSICS } from 'proj/route/classics.js';
import { DEMO_ROUTES } from 'proj/route/demo.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import * as pave from 'proj/world/pavement.js';
import * as riders from 'proj/world/rider.js';

window.THREE = THREE;
{ // the texts of the programs, and the pictures sent to the card (bytes)
  const P = WebGL2RenderingContext.prototype, S = P.shaderSource, h = (s) => { let a = 5381; for (let i = 0; i < s.length; i++) a = (a * 33 + s.charCodeAt(i)) | 0; return a >>> 0; };
  const T = (window.TEXTS = new Map());
  // (the memory of the pictures, as they are asked for)
  const B = window.BYTES = new Map(), at = new Map(); let unit = 0;
  const per = (f) => ({ 0x8229: 1, 0x822B: 2, 0x8C43: 4, 0x8058: 4, 0x8051: 4, 0x881A: 8, 0x8C3A: 4, 0x8C3D: 4, 0x822D: 2, 0x822F: 4, 0x8814: 16, 0x822E: 4, 0x8230: 8, 0x8CAC: 4, 0x81A6: 4, 0x81A5: 2, 0x88F0: 4 })[f] || 4;
  const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { f.apply(this, a); return o.apply(this, a); }; };
  wrap('activeTexture', (u) => (unit = u)); wrap('bindTexture', (t, x) => at.set(unit + ':' + t, x));
  const now = (t) => at.get(unit + ':' + (t >= 0x8515 && t <= 0x851A ? 0x8513 : t));
  const size = (l, f, w, h, d) => { let n = 0; for (let i = 0; i < l; i++) n += Math.max(1, w >> i) * Math.max(1, h >> i) * d * per(f); return n; };
  wrap('texStorage2D', (t, l, f, w, h) => B.set(now(t), size(l, f, w, h, t === 0x8513 ? 6 : 1))); wrap('texStorage3D', (t, l, f, w, h, d) => B.set(now(t), size(l, f, w, h, d)));
  wrap('texImage2D', function (t, l, f, w, h) { if (l === 0 && typeof w === 'number' && arguments.length > 6) B.set(now(t), size(1, f, w, h, 1)); });
  wrap('deleteTexture', (x) => B.delete(x));
  P.shaderSource = function (o, s) { T.set(h(s), s.length); return S.call(this, o, s); };
}
const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;

window.look = async ({ gpx, classic, demo, km = 1, span = 2.5, relief = true, quality = 'high', w = 1280, h = 720, opts = {}, warm = false }) => {
  const t0 = performance.now(), log = {};
  let pts, name = 'bench';
  if (gpx) pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points;
  else if (classic) pts = CLASSICS.find((c) => c.id.includes(classic)).points();
  else {
    const r = DEMO_ROUTES[demo || 0]();
    pts = r.points;
    relief = false;
  }
  // only the part of the route around the place
  let s = 0, s0 = null, part = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) s += dist(pts[i - 1], pts[i]);
    if (s < (km - span) * 1000 || s > (km + span) * 1000) continue;
    if (s0 === null) s0 = s;
    part.push(pts[i]);
  }
  const route = new Route({ id: 'bench', name, points: part });
  let geo = null;
  if (relief) {
    const list = routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true });
    log.tiles = list.length;
    const st = await api.tiles.download('b', list);
    log.failed = st.failed;
    geo = await loadGeoData(route, { settings: {} });
    log.geo = !!geo;
  }
  log.loadMs = Math.round(performance.now() - t0);
  if (window.W) {
    (window.W.dispose ? window.W.dispose() : await window.W.release());
    window.W = null;
  }
  if (trees.preloadTrees) log.trees = await trees.preloadTrees();
  if (ground.preloadGround) await ground.preloadGround(quality);
  if (riders.preloadRider) await riders.preloadRider(quality);
  const box = document.getElementById('box');
  box.style.width = w + 'px';
  box.style.height = h + 'px';
  const path = new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 });
  const W = (window.W = new World(box, path, { quality, geo, colors: {}, cameraMode: 'chase', ...opts, ...(warm ? { wait: true } : {}) }));
  W.setState(Math.max(0, km * 1000 - s0), 8, 85, 220);
  if (warm) {
    log.steps = [];
    const t = performance.now();
    let last = '';
    log.made = Math.round(t - t0) - log.loadMs;
    log.warm = await W.prepare((k, what) => {
      if (what !== last) log.steps.push(Math.round(performance.now() - t) + ' ' + Math.round(k * 100) + ' ' + what);
      last = what;
    });
    log.ms = Math.round(performance.now() - t0);
    log.stats = W.stats;
    return log;
  }
  W.update(0.016, { sync: true });
  await W.terrain.whenDraped(120000);
  for (let i = 0; i < 40; i++) W.update(0.05, { sync: true });
  await new Promise((r) => setTimeout(r, 1500)); // (the photographs of the materials)
  try {
    // (until they are all there: they come in small pieces since the night of 22 December)
    const { coming } = await import('proj/world/decoded.js');
    W.render(); // (some pictures are asked for by the first drawing only: the sheets of the roads)
    for (let i = 0, calm = 0; i < 900 && calm < 10; i++) {
      calm = coming() ? 0 : calm + 1;
      await new Promise((r) => setTimeout(r, 50));
    }
  } catch (e) {
    log.old = 1; // (an older version)
  }
  if (W.ready) await W.ready;
  W.update(0.05, { sync: true });
  W.render();
  log.ms = Math.round(performance.now() - t0);
  log.stats = W.stats;
  if (pave.walkLevels && pave.walkLevels(route)) {
    // where there are pavements (km of the whole route)
    const L = pave.walkLevels(route), out = [];
    for (const k of ['left', 'right']) for (let i = 0; i < route.n; i++) if (L[k][i]) {
      const a = i;
      while (i + 1 < route.n && L[k][i + 1]) i++;
      out.push(k[0] + ((s0 + a * route.ds) / 1000).toFixed(3) + '-' + ((s0 + i * route.ds) / 1000).toFixed(3));
    }
    log.walks = out.join(' ');
  }
  return log;
};

// cam: a mode of the application, or [x forward, y right, up, look forward, look right, look up] (m, from the rider)
window.shot = async ({ cam = 'chase', at = null, rider = true, blink = null, near = 0, settle = 0, texts = false, frames = 6, move = 0, day = null, run = null, wait = 0 } = {}) => {
  const W = window.W;
  if (run) new Function('W', 'THREE', run)(W, THREE);
  if (day && W.setDay) { W.setDay(day); const t = performance.now(); if (W.seasonJob) { let on = true; W.seasonJob.then(() => (on = false)); while (on) { await new Promise((r) => setTimeout(r, 5)); } var took = Math.round(performance.now() - t); var redo = true; } }
  const s0 = at ?? W.s;
  W.setState(s0 - move * (frames - 1), 8, 85, 220);
  W.snap();
  W.setCameraMode(typeof cam === 'string' ? cam : 'chase');
  for (let i = 0; i < 6; i++) W.update(0.02, { sync: true });
  if (redo && W._around) for (let i = 0; i < 3; i++) W._around(W.camera);
  // (all that comes a little at a time is there)
  for (let i = 0; i < settle; i++) { W.update(0.02, { sync: true }); await new Promise((r) => setTimeout(r, 30)); }
  if (settle) for (let i = 0; i < 4; i++) W._around(W.camera);
  const gl = W.renderer.getContext(), t = performance.now(), px = new Uint8Array(4);
  for (let i = 0; i < frames; i++) {
    W.setState(s0 - move * (frames - 1 - i), 8, 85, 220);
    W.update(1 / 60, { sync: true });
    if (typeof cam !== 'string') {
      const p = W.path.sample(W.s, {}), f = W.camera, at2 = (a, r, u) => new THREE.Vector3(p.x + p.tx * a - p.tz * r, u, p.z + p.tz * a + p.tx * r);
      const a = at2(cam[0], cam[1], 0), b = at2(cam[3], cam[4], 0);
      a.y = Math.max(p.y, W.field.height(a.x, a.z)) + cam[2];
      b.y = p.y + cam[5];
      f.position.copy(a);
      f.lookAt(b);
      f.updateMatrixWorld();
    }
    W.rider.visible = rider;
    W.render();
  }
  const img = W.canvas.toDataURL('image/png'), more = {};
  if (blink) {
    // nine pictures one after the other, moving: how many pixels flash (another way than the one before AND the one after)
    const [x, y, w, h] = blink, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), F = [];
    for (let i = 1; i < 10; i++) {
      W.setState(s0 + move * i, 8, 85, 220); W.update(1 / 60, { sync: true }); W.rider.visible = rider; W.render();
      g.drawImage(W.canvas, x, y, w, h, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, l = new Float32Array(w * h);
      for (let k = 0; k < l.length; k++) l[k] = 0.3 * d[4 * k] + 0.59 * d[4 * k + 1] + 0.11 * d[4 * k + 2];
      F.push(l);
    }
    let n = 0, big = 0, sum = 0, all = 0;
    for (let i = 1; i < F.length - 1; i++) for (let k = 0; k < w * h; k++) {
      const a = F[i][k] - F[i - 1][k], b = F[i][k] - F[i + 1][k]; all++; sum += Math.abs(a);
      if (a * b > 0) { const m = Math.min(Math.abs(a), Math.abs(b)); if (m > 20) n++; if (m > 45) big++; }
    }
    more.blink = [+(100 * n / all).toFixed(3), +(100 * big / all).toFixed(3), +(sum / all).toFixed(2)];
  }
  if (near) {
    // the kinds of the trees around, on the left and on the right: [kind, m, tint]
    const N = W.terrain && W.terrain.near, c = W.camera.position, d = W.camera.getWorldDirection(new THREE.Vector3()), seen = new Set(), all = [];
    const go = (o, k) => { if (!o || typeof o !== 'object' || seen.has(o) || k > 4) return; seen.add(o);
      if (o.data instanceof Float32Array && o.cells) { all.push(o); return; }
      if (o instanceof Map || o instanceof Set) { for (const v of o.values()) go(v, k + 1); return; }
      if (Array.isArray(o)) { if (o.length < 5000) for (const v of o) go(v, k + 1); return; }
      if (Object.getPrototypeOf(o) === Object.prototype || o === N) for (const q of Object.keys(o)) go(o[q], k + 1); };
    go(N, 0);
    const L = [];
    for (const t of all) for (let i = 0; i < t.data.length / 6; i++) { const o = i * 6, x = t.data[o] + t.cx - c.x, z = t.data[o + 2] + t.cz - c.z, m = Math.hypot(x, z), v = t.data[o + 5];
      if (m > near || x * d.x + z * d.z < 0.6 * m) continue;
      L.push([v & 15, Math.round(m), z * d.x - x * d.z < 0 ? 'g' : 'd']); }
    more.trees = L.sort((p, q) => p[1] - q[1]).slice(0, 60).map((v) => v.join('')).join(' ');
  }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  if (texts) { // (the programs that know the seasons, for a compiler elsewhere)
    const L = []; for (const p of W.renderer.info.programs) { const fs = gl.getShaderSource(p.fragmentShader), vs = gl.getShaderSource(p.vertexShader); L.push([p.name + '~' + p.usedTimes, vs, fs]); }
    const z = await new Response(new Blob([JSON.stringify(L)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); let b = ''; for (const c of new Uint8Array(z)) b += String.fromCharCode(c); more.zip = btoa(b);
  }
  return { img, ms: Math.round(performance.now() - t), err: gl.getError(), stats: { ...W.stats, ...more, took, meshes: W.terrain.near ? W.terrain.near.every.reduce((a, m) => a + (m.count || 0), 0) : -1, texts: TEXTS.size, sum: [...TEXTS.keys()].reduce((a, b) => (a + b) % 1e9, 0), progs: W.renderer.info.programs.length, tex: W.renderer.info.memory.textures, Mo: +([...BYTES.values()].reduce((a, b) => a + b, 0) / 1e6).toFixed(1), keys: more.keys } };
};

window.frame = window.shot;
