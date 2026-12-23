// In the page itself: the tiles around a place, each with a number for its painted photo (gardens, streets), one for
// what covers it, one for its shapes and its trees (the page of same-page-run.cjs; two versions, then compare).
import { World } from 'proj/world/world.js';
import { TerrainTiles } from 'proj/world/terrain.js';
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
const sum = (a, h = 2166136261) => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619);
  return h >>> 0;
};
const photos = new Map();
const dress0 = TerrainTiles.prototype._dress;
TerrainTiles.prototype._dress = function* (t, ctx, read, streets, hx) {
  const g = dress0.call(this, t, ctx, read, streets, hx);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
    // (the photo is about to become a texture)
    if (r.value === 'photo' && ctx) {
      const C = ctx.canvas.width;
      photos.set(t.i + ',' + t.j, [sum(ctx.getImageData(0, 0, C, C).data), C, t.yards ? t.yards.fronts.length : 0]);
    }
    yield r.value;
  }
};

window.fill = async ({ gpx, km, span, quality, most }) => {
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
  // (where the ride starts: the middle of what was kept)
  W.setState(span * 1000, 8, 85, 220);
  if (W.snap) W.snap();
  await W.prepare(() => {});
  W.auto = false;
  for (let i = 0; i < 600 && T.loadedCount < most; i++) {
    W.update(0.04);
    await new Promise((r) => setTimeout(r, 1));
  }
  for (const [k, t] of [...T.tiles].filter(([, t]) => t.whole).sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    let h = 2166136261, n = 0;
    t.group.traverse((q) => {
      if (!q.geometry) return;
      for (const [name, a] of Object.entries(q.geometry.attributes)) if (a.array && a.array.buffer && a.array.byteLength) {
        h = sum(a.array, h);
        n += a.array.length;
        void name;
      }
    });
    const tr = T.crowd && T.crowd.tiles.get(t), p = photos.get(k) || [0, 0, 0];
    log.push(`${k}: photo ${p[0]} (${p[1]}, ${p[2]} fronts) cover ${t.cover && t.cover.d ? sum(t.cover.d) : '-'} painted ${t.painted || 0} shapes ${h} (${n}) trees ${tr && tr.data ? sum(tr.data) : '-'}`);
  }
  return log;
};
