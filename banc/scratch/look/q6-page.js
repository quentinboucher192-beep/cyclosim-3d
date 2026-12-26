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

import { LAND, noLand } from 'proj/world/landlight.js';
import { OPEN } from 'proj/world/opensky.js';
window.THREE = THREE;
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
window.shot = ({ cam = 'chase', at = null, rider = true, time = null, dt = 0.02, jpg = false, light = null, scale = null, detail = null, day = null, run = null, frames = 5, vary = null } = {}) => {
  const W = window.W;
  if (vary) window.vary(vary);
  if (run) new Function('W', 'THREE', run)(W, THREE);
  if (day && W.setDay) W.setDay(day);
  if (scale != null) W.pipe.setSize(W.canvas.width, W.canvas.height, scale);
  if (light != null && W.lighten) W.lighten(light);
  if (time != null) W.time = time;
  if (at != null) {
    W.setState(at, 8, 85, 220);
    W.snap();
  }
  const place = (dt) => {
  if (typeof cam === 'string') {
    if (W.cameraMode !== cam) W.setCameraMode(cam);
    W.update(dt, { sync: true });
  } else {
    W.update(dt, { sync: true });
    const p = W.path.sample(W.s, {}), f = W.camera;
    const at2 = (a, r, u) => new THREE.Vector3(p.x + p.tx * a - p.tz * r, u, p.z + p.tz * a + p.tx * r);
    const a = at2(cam[0], cam[1], 0), b = at2(cam[3], cam[4], 0);
    a.y = Math.max(p.y, W.field.height(a.x, a.z)) + cam[2];
    b.y = (cam[6] ? W.field.height(b.x, b.z) : p.y) + cam[5];
    f.position.copy(a);
    f.lookAt(b);
    f.updateMatrixWorld();
  }
  };
  if (typeof cam === 'string') { W.setCameraMode(cam); for (let i = 0; i < 40; i++) W.update(0.05, { sync: true }); }
  place(dt);
  W.rider.visible = rider;
  if (detail != null && W.rider.sized) {
    // (the lighter shapes of the rider, whatever the size on the screen)
    W.rider.sized = () => {};
    W.rider.bike.detail(detail);
    W.rider.body.detail(detail);
  }
  const gl = W.renderer.getContext(), t = performance.now(), px = new Uint8Array(4);
  // (pictures that complete one another: a few of them first, on the move)
  for (let i = 0; i < frames; i++) { W.render(); place(0.025); }
  W.render();
  const img = jpg ? W.canvas.toDataURL('image/jpeg', 0.93) : W.canvas.toDataURL('image/png');
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return { img, ms: Math.round(performance.now() - t), err: gl.getError(), stats: { ...W.stats, varied: window.varied } };
};

window.frame = window.shot;

// Another text for the programs of the landscape, without loading it again:
// [[what is there, what takes its place], ...] ([]: as it is)
let turn = 0;
window.vary = (list) => {
  const W = window.W, k = ++turn, seen = new Set(), used = list.map(() => 0);
  window.varied = used;
  W.scene.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || !m.isMaterial) continue;
      seen.add(m);
      const u = m.userData;
      if (!u.first) u.first = { f: m.onBeforeCompile, k: m.customProgramCacheKey };
      const { f, k: key } = u.first;
      m.onBeforeCompile = function (sh, r) {
        f.call(m, sh, r);
        list.forEach(([a, b], i) => {
          for (const w of ['vertexShader', 'fragmentShader']) if (sh[w].includes(a)) { sh[w] = sh[w].split(a).join(b); used[i]++; }
        });
      };
      m.customProgramCacheKey = function () { return key.call(m) + '|v' + k; };
      m.needsUpdate = true;
    }
  });
  if (W.meadow) for (const m of W.meadow.maps) m.at = null;
};

// The same last pictures of a ride (1/30 s), each time with something else switched off.
const FIRST = new Map();
const text = (m, list, key = 'fragmentShader') => { // (a pass of the image: its text)
  if (!FIRST.has(m)) FIRST.set(m, m[key]);
  let t = FIRST.get(m);
  const n = list.map(([a, b]) => { const c = t.split(a).length - 1; t = t.split(a).join(b); return c; });
  if (t !== m[key]) { m[key] = t; m.needsUpdate = true; }
  return n;
};
let varied = false;
window.q6 = async ({ km = 0, v = 15, n = 30, scale = 0.5, vary = null, temporal = [], view = [], hide = '', off = '', grab = 0, cam = 'chase', at = null, rider = true }) => {
  const W = window.W, log = {}, t0 = performance.now();
  if (window.q6s == null) window.q6s = W.s;
  if (vary || varied) { window.vary(vary || []); varied = !!vary; log.varied = window.varied; }
  if (W.pipe.temporal) log.temporal = text(W.pipe.temporal.mat, temporal);
  if (W.pipe.mats.view) log.view = text(W.pipe.mats.view, view);
  const seen = [];
  if (hide) { const re = new RegExp(hide); W.scene.traverse((o) => { const t = o.material && !Array.isArray(o.material) && o.material.userData ? o.material.userData.tag : undefined; if (o.isMesh && o.visible && re.test('t:' + t + ' n:' + (o.name || '') + ' m:' + ((o.material && o.material.name) || ''))) { seen.push([o, o.layers.mask]); o.layers.mask = 0; } }); log.hidden = seen.length; }
  const open = OPEN.value;
  if (off === 'open') OPEN.value = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType), OPEN.value.needsUpdate = true;
  const end = at != null ? at : window.q6s + km * 1000;
  W.setCameraMode(typeof cam === 'string' ? cam : 'chase');
  W.setState(end - (v * n) / 30, v, 85, 220);
  W.time = 100;
  W.snap();
  for (let i = 0; i < 40; i++) W.update(0.05, { sync: true });
  W.rider.visible = rider;
  W.pipe.setSize(W.canvas.width, W.canvas.height, scale);
  W.time = 100;
  for (let i = 1; i <= n; i++) {
    W.setState(end - ((n - i) * v) / 30, v, 85, 220);
    W.update(1 / 30);
    if (off === 'land') noLand();
    W.render();
  }
  const img = W.canvas.toDataURL('image/png');
  for (const [o, m] of seen) o.layers.mask = m;
  OPEN.value = open;
  return { img, ms: Math.round(performance.now() - t0), err: W.renderer.getContext().getError(), log };
};
window.q6tags = () => { const c = {}; window.W.scene.traverse((o) => { if (o.isMesh && o.material && o.material.userData) { const t = 't:' + o.material.userData.tag + ' n:' + (o.name || '') + ' m:' + (o.material.name || ''); c[t] = (c[t] || 0) + 1; } }); return c; };
