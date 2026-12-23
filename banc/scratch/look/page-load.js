// Bench of the loading: the route, its data, then the 3D made and prepared as the application does.
import * as THREE from 'three';
import { World } from 'proj/world/world.js';
import * as w3 from 'proj/world/world.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { DEMO_ROUTES } from 'proj/route/demo.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import * as riders from 'proj/world/rider.js';
import { Slices } from 'proj/world/slices.js';

window.THREE = THREE;
const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;

// how long each step of the sliced work takes
window.steps = [];
Slices.prototype.run = function run(ms) {
  if (this.running) return false;
  this.running = true;
  const end = performance.now() + ms;
  try {
    while (this.jobs.length) {
      const j = this.jobs[0];
      let left = false;
      if (j.dead && j.dead()) { this.jobs.shift(); j.gen.return(); j.res(); continue; }
      try {
        for (;;) {
          const t = performance.now(), r = j.gen.next(), e = performance.now();
          j.n = (j.n || 0) + 1;
          window.steps.push([t, e, j.part, j.n]);
          if (r.done) { this.jobs.shift(); j.res(r.value); break; }
          if (typeof r.value === 'string') j.part = r.value;
          if (e >= end) { left = true; break; }
        }
      } catch (e) { this.jobs.shift(); j.rej(e); }
      if (left || performance.now() >= end) break;
    }
  } finally { this.running = false; }
  return !this.jobs.length;
};

window.data = async ({ gpx, demo, km = 0, span = 60, quality = 'medium', w = 320, h = 180 }) => {
  const log = {};
  let pts, t = performance.now();
  if (gpx) pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points;
  else pts = DEMO_ROUTES[demo || 0]().points;
  let s = 0, part = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) s += dist(pts[i - 1], pts[i]);
    if (s < (km - span) * 1000 || s > (km + span) * 1000) continue;
    part.push(pts[i]);
  }
  const mark = (k) => { const e = performance.now(); log[k] = Math.round(e - t); t = e; };
  mark('gpx');
  const route = new Route({ id: 'bench', name: 'bench', points: part });
  mark('route');
  let geo = null;
  if (gpx) {
    const list = routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true });
    log.tiles = list.length;
    const st = await api.tiles.download('b', list);
    log.failed = st.failed;
    mark('download');
    geo = await loadGeoData(route, { settings: {} });
    mark('geo');
  }
  await trees.preloadTrees();
  mark('trees');
  await ground.preloadGround(quality);
  mark('pictures');
  if (riders.preloadRider) await riders.preloadRider(quality);
  mark('rider');
  const box = document.getElementById('box');
  box.style.width = w + 'px';
  box.style.height = h + 'px';
  const path = new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 });
  log.km = +(route.length / 1000).toFixed(1);
  log.geo = !!geo;
  if (geo) Object.assign(log, { houses: geo.nBuildings, roads: geo.roads.length, water: geo.water.length });
  window.D = { route, geo, path, box, quality };
  return log;
};
window.make = async (at = 0) => {
  const { geo, path, box, quality } = window.D, log = {}, o = { quality, geo, colors: {}, cameraMode: 'chase', wait: true };
  performance.mark('make');
  const t0 = performance.now();
  const W = (window.W = World.make ? await World.make(box, path, o, () => {}) : new World(box, path, o));
  performance.mark('made');
  log.made = Math.round(performance.now() - t0);
  // (each picture sent to the card: what it is, how long it holds the page)
  window.sent = [];
  const init = W.renderer.initTexture;
  W.renderer.initTexture = (t) => {
    const im = t.image || {}, kind = im.constructor ? im.constructor.name : typeof im, w = im.width, h = im.height, d = im.depth || 1, a = performance.now();
    init.call(W.renderer, t);
    window.sent.push([Math.round((performance.now() - a) * 10) / 10, t.name || t.constructor.name, kind, w, h, d, t.type === 1016 ? 'half' : t.type === 1015 ? 'float' : '', t.generateMipmaps ? 'mips' : '', (im.src || '').slice(-40)].join(' '));
  };
  if (at) W.setState(at, 0, 0, 0);
  log.steps = [];
  let last = '';
  // (the programs as they are asked for)
  const P = W.renderer.info.programs, push = P.push;
  window.asked = P.map((p) => ['0', p.name || p.type]);
  P.push = (...a) => {  Error.stackTraceLimit = 30; for (const p of a) window.asked.push([Math.round(performance.now() - t), (p.name || p.type) + ' ' + (new Error().stack.split('\n').slice(2, 30).map((l) => (/at (\S+)/.exec(l) || [])[1]).filter((x) => /Once|asking|compile|render$|refl|_shad|warmUp|update/i.test(x || '')).slice(0, 5).join('<'))]); return push.apply(P, a); };
  const t = performance.now();
  window.steps.length = 0;
  log.warm = await W.prepare((k, what) => {
    const kind = what.replace(/\d+/g, '#');
    if (kind !== last) log.steps.push(Math.round(performance.now() - t) + ' ' + Math.round(k * 100) + ' ' + what);
    last = kind;
  });
  performance.mark('ready');
  log.stats = W.stats;
  log.programs = W.renderer.info.programs.length;
  log.asked = window.asked;
  log.keys = W.renderer.info.programs.map((p) => [p.name || p.type, p.cacheKey]);
  log.sent = window.sent.sort((a, b) => parseFloat(b) - parseFloat(a)).slice(0, 60);
  log.end = performance.now();
  return log;
};
// One step of the sliced work per task of the page: what each one really costs
// (the time of the thread, whatever else runs on the machine).
window.oneByOne = async (at = 0, reach = 900, most = 60000) => {
  const { geo, path, box, quality } = window.D, o = { quality, geo, colors: {}, cameraMode: 'chase', wait: true };
  const W = (window.W = World.make ? await World.make(box, path, o, () => {}) : new World(box, path, o));
  const P = path.sample(at), T = W.terrain, ch = new MessageChannel();
  let go = null;
  ch.port1.onmessage = () => go();
  const turn = () => new Promise((r) => { go = r; ch.port2.postMessage(0); });
  Slices.prototype.run = function run() {
    if (this.running || !this.jobs.length) return !this.jobs.length;
    this.running = true;
    const j = this.jobs[0];
    try {
      const t = performance.now(), r = j.gen.next(), e = performance.now();
      j.n = (j.n || 0) + 1;
      window.steps.push([t, e, j.part, j.n]);
      if (r.done) { this.jobs.shift(); j.res(r.value); }
      else if (typeof r.value === 'string') j.part = r.value;
    } catch (e) { this.jobs.shift(); j.rej(e); }
    this.running = false;
    return !this.jobs.length;
  };
  window.steps.length = 0;
  W.water.at = true;
  await turn();
  performance.mark('made');
  for (let k = 0; k < most; k++) {
    T.update(P.x, P.z, 0);
    if (k % 20 === 0) W.water.update(0, 1, P.x, P.z);
    if (k % 100 === 0 && T.share(P.x, P.z, reach) >= 1 && !W.water.making) break;
    await turn();
  }
  performance.mark('ready');
  return { steps: [], tiles: T.tiles.size };
};
// So many pictures of a ride once all is there: what each one costs the page.
window.ride = async (n, speed = 8) => {
  const W = window.W, gl = W.renderer.getContext(), px = new Uint8Array(4);
  W.auto = false;
  if (W.pipe) W.pipe.setSize(32, 18, 1); // (very few pixels: the software card must not be what is waited for)
  const nap = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return new Promise((r) => setTimeout(r, 4)); };
  const up = [], dr = [], late = [], P = W.renderer.info.programs, seen = P.length;
  for (let i = 0; i < n; i++) {
    W.setState(W.s + speed / 60, speed, 85, 220);
    const a = performance.now();
    W.update(1 / 60);
    const b = performance.now();
    W.render();
    const c = performance.now();
    up.push(b - a);
    dr.push(c - b);
    if (c - a > 12) late.push([i, Math.round(b - a), Math.round(c - b)].join(' '));
    await nap();
  }
  const q = (v, k) => +v.slice().sort((x, y) => x - y)[Math.floor(k * (v.length - 1))].toFixed(2), mean = (v) => +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(2);
  let all = 0, seenNow = 0;
  W.scene.traverse(() => all++);
  W.scene.traverseVisible(() => seenNow++);
  return { n, km: Math.round(W.s), update: { mean: mean(up), p50: q(up, 0.5), p95: q(up, 0.95), max: q(up, 1) }, render: { mean: mean(dr), p10: q(dr, 0.1), p50: q(dr, 0.5), p95: q(dr, 0.95), max: q(dr, 1) }, fresh: P.length - seen, objects: all, visible: seenNow, stats: W.stats, late: late.slice(0, 20) };
};
// A picture at a place, once all is there (as look.cjs does).
window.photo = async ({ at, cam = 'chase' }) => {
  const W = window.W;
  W.auto = false;
  W.setState(at, 8, 85, 220);
  W.snap();
  W.time = 100;
  W.update(0.05, { sync: true });
  await W.terrain.whenDraped(120000);
  for (let i = 0; i < 40; i++) W.update(0.05, { sync: true });
  W.time = 200;
  if (typeof cam === 'string') W.setCameraMode(cam);
  W.update(0.02, { sync: true });
  if (typeof cam !== 'string') {
    const p = W.path.sample(W.s, {}), f = W.camera, at2 = (a, r) => new THREE.Vector3(p.x + p.tx * a - p.tz * r, 0, p.z + p.tz * a + p.tx * r), a = at2(cam[0], cam[1]), b = at2(cam[3], cam[4]);
    a.y = Math.max(p.y, W.field.height(a.x, a.z)) + cam[2];
    b.y = (cam[6] ? W.field.height(b.x, b.z) : p.y) + cam[5];
    f.position.copy(a);
    f.lookAt(b);
    f.updateMatrixWorld();
  }
  W._dt = null; // (a jump: nothing of the pictures before)
  W.render();
  return { img: W.canvas.toDataURL('image/png'), stats: W.stats };
};
window.shot = () => window.W.canvas.toDataURL('image/png');
