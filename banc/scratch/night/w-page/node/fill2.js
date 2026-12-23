// After the start of a ride: how fast the landscape in the distance is finished, and on what the
// time given to the landscape goes (the page of fill-run.cjs).
import { World } from 'proj/world/world.js';
import { Slices } from 'proj/world/slices.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import * as riders from 'proj/world/rider.js';

const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;

// every step of every job, by its name
let by = {};
const do0 = Slices.prototype.do;
Slices.prototype.do = function (gen, part, dead) {
  const me = {
    next: () => {
      const a = performance.now(), r = gen.next(), t = performance.now() - a, g = (by[part] ||= [0, 0]);
      g[0]++;
      g[1] += t;
      return r;
    },
    return: (v) => gen.return(v),
  };
  return do0.call(this, me, part, dead);
};
const said = () => {
  const l = Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).map(([k, [n, ms]]) => `${k} ${ms.toFixed(0)}`).join(', ');
  by = {};
  return l;
};

window.fill = async ({ gpx, km, span, quality, groups, size }) => {
  const pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points, part = [], log = [];
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) s += dist(pts[i - 1], pts[i]);
    if (s >= (km - span) * 1000 && s <= (km + span) * 1000) part.push(pts[i]);
  }
  const box = document.getElementById('box');
  box.style.width = '320px';
  box.style.height = '180px';
  const route = new Route({ id: 'bench', name: 'bench', points: part });
  await api.tiles.download('b', routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true }));
  const geo = await loadGeoData(route, { settings: {} });
  await trees.preloadTrees();
  await ground.preloadGround(quality);
  if (riders.preloadRider) await riders.preloadRider(quality);
  const path = new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }), o = { quality, geo, colors: {}, cameraMode: 'chase', wait: true };
  const W = World.make ? await World.make(box, path, o, () => {}) : new World(box, path, o), T = W.terrain;
  W.setState(span * 1000, 8, 85, 220);
  if (W.snap) W.snap();
  await W.prepare(() => {});
  W.auto = false;
  if (W.pipe) W.pipe.setSize(32, 18, 1);
  let was = null;
  const ahead = () => {
    const p = { x: T._pos.x, z: T._pos.z };
    if (!was) { was = p; return ''; }
    const l = Math.hypot(p.x - was.x, p.z - was.z) || 1, dx = (p.x - was.x) / l, dz = (p.z - was.z) / l, S = T.size;
    was = p;
    let all = 0, left = 0, near = 1e9, every = 0;
    for (const { i, j } of T._wanted(p.x, p.z, T.radius)) {
      const x = (i + 0.5) * S - p.x, z = (j + 0.5) * S - p.z, d = Math.hypot(x, z) || 1, t = T.tiles.get(T._key(i, j)), no = !(t && t.whole);
      if (no) every++;
      if ((x * dx + z * dz) / d < 0.819) continue;
      all++;
      if (no) { left++; near = Math.min(near, d); }
    }
    return `; IN SIGHT ${left} of ${all} missing${left ? ', nearest ' + Math.round(near) + ' m' : ''}; everywhere ${every}`;
  };
  const state = () => `whole ${T.loadedCount} of ${T.tiles.size}, jobs ${T.slices.jobs.length} (${[...new Set(T.slices.jobs.map((j) => j.part))].join(' ')}), mountains ready ${T.mid ? T.mid.ready : '-'} ${T.far.ready}${ahead()}`;
  log.push(`start: ${state()}; while loading: ${said()}`);
  const gl = W.renderer.getContext(), px = new Uint8Array(4);
  for (let g = 0; g < groups; g++) {
    let up = 0;
    for (let i = 0; i < size; i++) {
      W.setState(W.s + 0.32, 8, 85, 220);
      const a = performance.now();
      W.update(0.04);
      up += performance.now() - a;
      W.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      await new Promise((r) => setTimeout(r, 2));
    }
    log.push(`${(g + 1) * size} pictures: ${state()}; update ${(up / size).toFixed(1)} ms; ${said()}`);
  }
  return log;
};
