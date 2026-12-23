// At the start line, the moment the ride opens: is anything still missing within 150 m? Four pictures all around the
// rider that hold nothing beyond 150 m, then the same once everything is finished (the page of start-run.cjs).
import { World } from 'proj/world/world.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { parseTrackFile } from 'proj/route/gpx.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
import * as trees from 'proj/world/trees3d.js';
import * as ground from 'proj/world/ground.js';
import * as riders from 'proj/world/rider.js';

const R = 6371000, D = Math.PI / 180, w = 480, h = 300, ROUND = ['ahead', 'right', 'behind', 'left'];
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;

window.start = async ({ gpx, km, quality, span }) => {
  const pts = parseTrackFile(await (await fetch(gpx)).text(), 'x.gpx').points, part = [], log = { push: (l) => console.warn('SAID ' + l) };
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
  const W = await World.make(box, path, o, () => {}), T = W.terrain, S = T.size;
  const line = Math.min(km, span) * 1000;
  W.setState(line, 0, 0, 0);
  if (W.snap) W.snap();
  await W.prepare(() => {});
  W.auto = false;
  W.pipe.setSize(32, 18, 1);
  // (time stands still: nothing moves in the wind)
  const step = () => {
    W.setState(line, 0, 0, 0);
    W.update(1e-4);
  };
  const missing = () => {
    const { x, z } = T._pos, rows = [[0, 150], [150, 300], [300, 500], [500, 800], [800, 1e9]].map((r) => [...r, 0, 0]);
    for (const { i, j } of T._wanted(x, z, T.radius)) {
      const d = Math.hypot(Math.max(0, i * S - x, x - (i + 1) * S), Math.max(0, j * S - z, z - (j + 1) * S)), t = T.tiles.get(T._key(i, j));
      const r = rows.find((q) => d >= q[0] && d < q[1]);
      r[2]++;
      if (!(t && t.whole)) r[3]++;
    }
    return rows.map(([a, b, n, m]) => `${a}${b < 1e9 ? '-' + b : '+'} m: ${m} of ${n}`).join(', ') + `; gardens put off ${T._later.length}, jobs ${T.slices.jobs.length}`;
  };
  const shoot = () => {
    W.render();
    const r = W.renderer, gl = r.getContext(), cam = W.camera.clone(), p = W.rider.position, a0 = W._heading, y = Math.max(p.y, T.field.height(p.x, p.z)) + 2.3, out = [];
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    W.rider.visible = false;
    cam.far = 150;
    cam.fov = 64;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    for (let k = 0; k < 4; k++) {
      const a = a0 + (k * Math.PI) / 2, px = new Uint8Array(w * h * 4);
      cam.position.set(p.x, y, p.z);
      cam.lookAt(p.x + Math.cos(a) * 10, y - 0.6, p.z + Math.sin(a) * 10);
      cam.updateMatrixWorld();
      r.setRenderTarget(null);
      r.info.reset();
      r.clear(true, true, true);
      r.render(W.scene, cam);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      out.push({ px, n: r.info.render.triangles, calls: r.info.render.calls });
    }
    W.rider.visible = true;
    return out;
  };
  const compare = (A, B) => A.map((a, k) => {
    const b = B[k], cells = new Int32Array(40);
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      const q = i * 4, m = Math.max(Math.abs(a.px[q] - b.px[q]), Math.abs(a.px[q + 1] - b.px[q + 1]), Math.abs(a.px[q + 2] - b.px[q + 2]));
      if (m > 16) {
        n++;
        cells[((((i / w) | 0) / 60) | 0) * 8 + (((i % w) / 60) | 0)]++;
      }
    }
    return `${ROUND[k]} ${((100 * n) / (w * h)).toFixed(2)} % (worst square ${(Math.max(...cells) / 36).toFixed(0)} %), triangles ${a.n} -> ${b.n}`;
  }).join('; ');
  const sheet = (A, B) => {
    const cv = document.createElement('canvas');
    cv.width = w * 4;
    cv.height = h * 2;
    const g = cv.getContext('2d'), one = document.createElement('canvas');
    one.width = w;
    one.height = h;
    const q = one.getContext('2d');
    [A, B].forEach((L, r) => L.forEach(({ px }, k) => {
      const im = q.createImageData(w, h);
      for (let j = 0; j < h; j++) im.data.set(px.subarray((h - 1 - j) * w * 4, (h - j) * w * 4), j * w * 4);
      for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
      q.putImageData(im, 0, 0);
      g.drawImage(one, k * w, r * h);
    }));
    return cv.toDataURL('image/jpeg', 0.85);
  };
  step();
  log.push(`the ride opens, tiles missing: ${missing()}`);
  shoot(); // (its programs)
  const A = shoot(), again = shoot();
  let n = 0, near = -1;
  for (; n < 4000; n++) {
    step();
    const all = [...T._wanted(T._pos.x, T._pos.z, T.radius)].every(({ i, j }) => (T.tiles.get(T._key(i, j)) || {}).whole);
    if (all && !T.slices.busy && !T._later.length) break;
    if (n % 20 === 19) await new Promise((r) => setTimeout(r, 1));
  }
  void near;
  log.push(`after ${n} pictures standing there: ${missing()}`);
  for (let i = 0; i < 30; i++) step();
  const B = shoot();
  log.push(`the same twice: ${compare(A, again)}`);
  log.push(`opening against finished, 0 to 150 m: ${compare(A, B)}`);
  const url = sheet(A, B);
  for (const k of ['destroy', 'dispose', 'close', 'end']) if (typeof W[k] === 'function') { await W[k](); break; }
  box.replaceChildren();
  return { url };
};
