// Several rides in a row: what each one leaves behind (the page of rides.cjs).
import { World } from 'proj/world/world.js';
import * as all from 'proj/world/world.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { DEMO_ROUTES } from 'proj/route/demo.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import * as riders from 'proj/world/rider.js';

const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;
// what the card holds: made and not deleted, for each context
const live = (window.live = []);
const P = WebGL2RenderingContext.prototype;
for (const k of ['Texture', 'Buffer', 'Program', 'Shader', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Sampler', 'Query']) {
  const make = P['create' + k], drop = P['delete' + k];
  P['create' + k] = function (...a) {
    const o = make.apply(this, a);
    let l = live.find((x) => x.gl === this);
    if (!l) live.push((l = { gl: this, n: {} }));
    (l.n[k] ||= new Set()).add(o);
    return o;
  };
  P['delete' + k] = function (o) {
    const l = live.find((x) => x.gl === this);
    if (l && l.n[k]) l.n[k].delete(o);
    return drop.call(this, o);
  };
}
window.data = async ({ gpx, demo, km = 0, span = 3, quality = 'low' }) => {
  let pts;
  if (gpx) pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points;
  else pts = DEMO_ROUTES[demo || 0]().points;
  let s = 0;
  const part = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) s += dist(pts[i - 1], pts[i]);
    if (s < (km - span) * 1000 || s > (km + span) * 1000) continue;
    part.push(pts[i]);
  }
  window.D = { part, gpx, quality };
  const box = document.getElementById('box');
  box.style.width = '320px';
  box.style.height = '180px';
  return { points: part.length };
};
// One ride, as the application: its data, the 3D, some pictures, all given back.
window.one = async ({ n, lose }) => {
  const { part, gpx, quality } = window.D, box = document.getElementById('box');
  const route = new Route({ id: 'bench', name: 'bench', points: part });
  let geo = null;
  if (gpx) {
    await api.tiles.download('b', routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true }));
    geo = await loadGeoData(route, { settings: {} });
  }
  await trees.preloadTrees();
  await ground.preloadGround(quality);
  if (riders.preloadRider) await riders.preloadRider(quality);
  const path = new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }), o = { quality, geo, colors: {}, cameraMode: 'chase', wait: true };
  const t = performance.now(), W = World.make ? await World.make(box, path, o, () => {}) : new World(box, path, o);
  const warm = await W.prepare(() => {}), took = Math.round(performance.now() - t);
  W.auto = false;
  if (W.pipe) W.pipe.setSize(32, 18, 1);
  const gl = W.renderer.getContext(), px = new Uint8Array(4);
  for (let i = 0; i < n; i++) {
    W.setState(W.s + 0.4, 10, 85, 220);
    W.update(0.04);
    W.render();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    await new Promise((r) => setTimeout(r, 2));
  }
  const programs = W.renderer.info.programs.length, tiles = W.terrain.tiles.size;
  let lost = null;
  if (lose) {
    // (the card loses everything while riding)
    const x = gl.getExtension('WEBGL_lose_context');
    lost = await new Promise((r) => {
      W.canvas.addEventListener('webglcontextlost', () => r('told'), { once: true });
      setTimeout(() => r('not told'), 3000);
      x.loseContext();
    });
    for (let i = 0; i < 5; i++) {
      W.update(0.04);
      W.render();
    }
  }
  await W.release();
  if (all.worldsGone) await all.worldsGone();
  window.last = new WeakRef(W);
  window.lastGeo = geo ? new WeakRef(geo) : null;
  await new Promise((r) => setTimeout(r, 300));
  return { took, programs, tiles, lost, total: warm && warm.total, left: box.childElementCount };
};
window.left = () => {
  const c = live.map((l) => (l.gl.isContextLost() ? 'lost ' : '') + Object.entries(l.n).map(([k, s]) => k + ' ' + s.size).join(' '));
  return { contexts: c, world: window.last && window.last.deref() ? 'still there' : 'gone', geo: window.lastGeo && window.lastGeo.deref() ? 'still there' : 'gone' };
};
