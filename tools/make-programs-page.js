// Page side of make-programs.mjs: opens a landscape as a ride does, and writes
// down the programs it asks the graphics card for.
import { api } from '../src/renderer/js/api.js';
import { CLASSICS } from '../src/renderer/js/route/classics.js';
import { DEMO_ROUTES } from '../src/renderer/js/route/demo.js';
import { Route } from '../src/renderer/js/route/route.js';
import { RidePath } from '../src/renderer/js/route/ridepath.js';
import { imagerySource, loadGeoData, routeTiles } from '../src/renderer/js/world/geodata.js';
import { preloadGround } from '../src/renderer/js/world/ground.js';
import { preloadTrees } from '../src/renderer/js/world/trees3d.js';
import { preloadRider } from '../src/renderer/js/world/rider.js';
import { World } from '../src/renderer/js/world/world.js';

// ---- what is asked, before three.js takes hold of the functions
const asked = [], P = WebGL2RenderingContext.prototype, text = new WeakMap(), parts = new WeakMap(), names = new WeakMap();
const before = (name, see) => {
  const f = P[name];
  P[name] = function (...a) {
    see(...a);
    return f.apply(this, a);
  };
};
const add = (map, k, v) => (map.has(k) ? map.get(k).push(v) : map.set(k, [v]));
before('shaderSource', (s, t) => text.set(s, t));
before('attachShader', (p, s) => add(parts, p, text.get(s)));
before('bindAttribLocation', (p, i, name) => add(names, p, [i, name]));
before('linkProgram', (p) => asked.push([...parts.get(p), names.get(p) || []]));

const R = 6371000, D = Math.PI / 180;
const metres = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;

// place: { classic, km } (real relief, photographs, buildings) or { demo } (an invented place)
async function programs(quality, place) {
  let points = place.classic ? CLASSICS.find((c) => c.id === place.classic).points() : DEMO_ROUTES[place.demo]().points, geo = null;
  if (place.classic) {
    // (three kilometres are enough)
    let s = 0;
    points = points.filter((p, i) => {
      if (i) s += metres(points[i - 1], p);
      return Math.abs(s - place.km * 1000) < 1500;
    });
  }
  const route = new Route({ id: 'programs', name: 'programs', points });
  if (place.classic) {
    const list = routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: false }), st = await api.tiles.download('programs', list);
    if (st.failed > list.length / 20) throw new Error(`${st.failed} tiles missing out of ${list.length}`);
    geo = await loadGeoData(route, { settings: {} });
  }
  await preloadTrees();
  await preloadGround(quality);
  await preloadRider(quality);
  asked.length = 0;
  const box = document.body.appendChild(document.createElement('div'));
  box.style.cssText = 'width:320px;height:180px';
  const world = new World(box, new RidePath(route, { start: 0, end: route.length, mode: 'once', laps: 1 }), { quality, geo, colors: {}, cameraMode: 'chase', wait: true });
  await world.prepare();
  const out = [...asked];
  await world.release();
  box.remove();
  return out;
}

window.makePrograms = { programs };
