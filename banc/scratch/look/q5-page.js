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

// A ride, picture after picture (1/30 s): the points that flash (up and down again
// within three pictures) and the mean of each piece of 32 x 32 points.
let ride = null;
window.rideStart = ({ km = 0, v = 15, n = 400, warm = 12, scale = 0.5, strips = [], full = [] }) => {
  const W = window.W, w = W.canvas.width, h = W.canvas.height, c = new OffscreenCanvas(w, h);
  W.setCameraMode('chase');
  const s0 = W.s + km * 1000 - (v * warm) / 30;
  W.setState(s0, v, 85, 220);
  W.time = 100;
  W.snap();
  for (let i = 0; i < 40; i++) W.update(0.05, { sync: true });
  W.pipe.setSize(w, h, scale);
  W.time = 100;
  const bw = Math.ceil(w / 32), bh = Math.ceil(h / 32);
  ride = { s0, v, n, warm, i: 0, w, h, bw, bh, g: c.getContext('2d', { willReadFrequently: true }), L: [], ring: [], mean: new Float32Array(n * bw * bh), flash: new Uint16Array(n * bw * bh), map: new Float32Array(w * h), strips, full, files: {}, want: [], top: [] };
};
const url = async (c, type, q) => { const b = await c.convertToBlob({ type, quality: q }); return new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(b); }); };
const strip = async (R, name, f, x, y, sw = 236, sh = 200) => {
  const c = new OffscreenCanvas((sw + 4) * 8, sh), g = c.getContext('2d');
  x = Math.max(0, Math.min(R.w - sw, Math.round(x - sw / 2))); y = Math.max(0, Math.min(R.h - sh, Math.round(y - sh / 2)));
  R.ring.filter((o) => o.f >= f - 3 && o.f <= f + 4).forEach((o, k) => g.drawImage(o.c, x, y, sw, sh, k * (sw + 4), 0, sw, sh));
  R.files[name] = await url(c, 'image/jpeg', 0.92);
};
window.rideOn = async (many, stop) => {
  const W = window.W, R = ride, { w, h, bw, bh } = R;
  for (let k = 0; k < many && R.i < R.n + R.warm; k++) {
    const i = R.i++, f = i - R.warm;
    W.setState(R.s0 + (i * R.v) / 30, R.v, 85, 220);
    W.update(1 / 30);
    W.render();
    if (f >= -2) {
      R.g.drawImage(W.canvas, 0, 0);
      const d = R.g.getImageData(0, 0, w, h).data, L = new Uint8Array(w * h), n = w * h;
      for (let p = 0, q = 0; p < n; p++, q += 4) L[p] = (d[q] * 54 + d[q + 1] * 183 + d[q + 2] * 19) >> 8;
      R.L.push(L);
      if (R.L.length > 3) R.L.shift();
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d').drawImage(R.g.canvas, 0, 0);
      R.ring.push({ f, c });
      if (R.ring.length > 9) R.ring.shift();
    }
    if (f >= 0) {
      const [A, B, C] = R.L, o = f * bw * bh, M = R.mean, F = R.flash;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const p = y * w + x, b = o + (y >> 5) * bw + (x >> 5), a1 = B[p] - A[p], c1 = B[p] - C[p];
        M[b] += C[p];
        if ((a1 > 14 && c1 > 14) || (a1 < -14 && c1 < -14)) { F[b]++; R.map[p]++; }
      }
      for (let b = 0; b < bw * bh; b++) M[o + b] /= 32 * Math.min(32, h - (Math.floor(b / bw) << 5));
      // (the pieces that jump the most: a step much larger than the ones around it)
      if (f > 3) {
        for (let b = 0; b < bw * bh; b++) {
          const by = Math.floor(b / bw), bx = b % bw;
          if (by < 6 || (bx > 26 && bx < 33 && by > 12 && by < 24)) continue;
          const m = (k) => M[(f - k) * bw * bh + b], j = Math.abs(m(1) - m(2)) - 1.5 * Math.max(Math.abs(m(0) - m(1)), Math.abs(m(2) - m(3)));
          if (j > 3) R.want.push([j, f - 1, b]);
        }
      }
      if (R.want.length && f % 4 === 0) {
        const [j, f1, b] = R.want.sort((p, q) => q[0] - p[0])[0];
        R.want = [];
        if (R.top.length < 6 || j > R.top[5].j) {
          const name = `jump${String(f1).padStart(3, '0')}.jpg`;
          await strip(R, name, f1, (b % bw) * 32 + 16, Math.floor(b / bw) * 32 + 16);
          R.top.push({ j, f1, b, name });
          R.top.sort((p, q) => q.j - p.j);
          for (const o of R.top.splice(6)) delete R.files[o.name];
        }
      }
      for (const [g, x, y] of R.strips) if (f === g + 4) await strip(R, `at${String(g).padStart(3, '0')}-${x}-${y}.jpg`, g, x, y);
      if (R.full.includes(f)) R.files[`f${String(f).padStart(3, '0')}.jpg`] = await url(R.g.canvas, 'image/jpeg', 0.9);
    }
  }
  if (R.i < R.n + R.warm && !stop) return { end: false };
  const n = R.i - R.warm, k = bw * bh, raw = new Uint8Array(12 + n * k * 6);
  new Int32Array(raw.buffer, 0, 3).set([n, bw, bh]);
  new Float32Array(raw.buffer, 12, n * k).set(R.mean.subarray(0, n * k));
  new Uint16Array(raw.buffer, 12 + n * k * 4, n * k).set(R.flash.subarray(0, n * k));
  R.files['data.bin'] = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(new Blob([raw])); });
  let sum = 0; for (const x of R.map) sum += x;
  return { end: true, frames: n, files: R.files, log: { flashes: Math.round(sum / n), top: R.top.map((o) => [+o.j.toFixed(1), o.f1, o.b % bw * 32, Math.floor(o.b / bw) * 32]) } };
};
