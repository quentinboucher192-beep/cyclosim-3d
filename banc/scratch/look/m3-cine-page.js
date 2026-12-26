// The shots of the film shown during the loadings (see cine.cjs): the finest landscape
// of the application, an eye that moves by itself.
import * as THREE from 'three';
import { openFilm } from 'proj/world/film.js';
import { Route } from 'proj/route/route.js';
import { RidePath } from 'proj/route/ridepath.js';
import { CLASSICS } from 'proj/route/classics.js';
import { DEMO_ROUTES } from 'proj/route/demo.js';
import { routeTiles, loadGeoData, imagerySource } from 'proj/world/geodata.js';
import { api } from 'proj/api.js';
const R = 6371000, D = Math.PI / 180;
const dist = (a, b) => Math.hypot((a[1] - b[1]) * D * Math.cos(a[0] * D), (a[0] - b[0]) * D) * R;
const mix = (a, b, u) => a + (b - a) * u;
let F = null, S = null, S0 = 0;

window.open3d = async (shot, w, h, draws) => {
  const t0 = performance.now(), log = {}, span = shot.span || 3;
  let pts;
  if (shot.classic) pts = CLASSICS.find((c) => c.id.includes(shot.classic)).points();
  else pts = [...(await (await fetch('/abs' + shot.gpx)).text()).matchAll(/<trkpt[^>]*?lat="([-\d.]+)"[^>]*?lon="([-\d.]+)"[^>]*>[\s\S]*?<ele>([-\d.]+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
  let s = 0, s0 = null, part = [];
  for (let i = 0; i < pts.length; i++) {
    if (i) s += dist(pts[i - 1], pts[i]);
    if (s < (shot.km - span) * 1000 || s > (shot.km + span) * 1000) continue;
    if (s0 === null) s0 = s;
    part.push(pts[i]);
  }
  const route = new Route({ id: 'cine', name: 'cine', points: part });
  let geo = null;
  if (shot.classic || shot.gpx) {
    const list = routeTiles(route, { imagery: true, source: imagerySource(route, {}), hd: true });
    const st = await api.tiles.download('b', list);
    Object.assign(log, { tiles: list.length, failed: st.failed });
    geo = await loadGeoData(route, { settings: {} });
  }
  const path = new RidePath(route, {});
  S0 = shot.km * 1000 - s0;
  S = shot;
  const box = document.getElementById('box');
  box.style.width = w + 'px';
  box.style.height = h + 'px';
  F = await openFilm(box, path, { w, h, land: 'best', quality: 'high', first: state(0), pace: 1, geo, colors: {}, cameraMode: 'chase', say: () => {}, stopped: () => false });
  F.set(draws);
  const W = (window.W = F.world);
  W.renderer.setSize(w, h, false); // (show(): the whole size)
  const real = W._updateCamera;
  W._updateCamera = function (...a) {
    real.apply(this, a);
    const [eye, look, fov] = view(S.u);
    if (this.field.cuts) this.field.cuts.free(eye);
    eye.y = Math.max(eye.y, this.field.height(eye.x, eye.z) + (S.low || 0.35));
    this._camPos.copy(eye);
    this._look.copy(look);
    this.camera.position.copy(eye);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(look);
    this.rider.visible = S.rider !== false;
  };
  window.at = { t: -1 };
  log.ms = Math.round(performance.now() - t0);
  log.stats = W.stats;
  return log;
};
function state(t) {
  const v = S.v ?? 7;
  return { s: S0 + (t - S.secs / 2) * v, speed: v, cadence: S.cad ?? 82, power: 230, hr: 140, day: S.day };
}
// from, to: { yaw (deg from behind the rider, + = left side), pitch, far, up, ahead, side, fov }
function view(u) {
  const P = window.W.path, a = S.from, b = { ...S.from, ...S.to }, g = (k, d) => mix(a[k] ?? d, b[k] ?? a[k] ?? d, u), t = S.fixed ? S.secs / 2 : u * S.secs, s = state(t).s + (S.fixed ? S.off || 0 : 0);
  const p = P.sample(s, {}), q0 = P.sample(Math.max(0, s - 12), {}), q1 = P.sample(s + 12, {}), l = Math.hypot(q1.x - q0.x, q1.z - q0.z), fx = (q1.x - q0.x) / l, fz = (q1.z - q0.z) / l;
  const head = Math.atan2(fz, fx), ang = head + Math.PI + g('yaw', 0) * D, pi = g('pitch', 12) * D, far = Math.exp(mix(Math.log(a.far ?? 7), Math.log(b.far ?? 7), u));
  const look = new THREE.Vector3(p.x + fx * g('ahead', 0) - fz * g('side', 0), p.y + g('up', 1.1), p.z + fz * g('ahead', 0) + fx * g('side', 0));
  const eye = new THREE.Vector3(look.x + far * Math.cos(pi) * Math.cos(ang), look.y + far * Math.sin(pi), look.z + far * Math.cos(pi) * Math.sin(ang));
  // (turn: the eye stays, and looks elsewhere: degrees to the right, tilt: above)
  const turn = g('turn', 0) * D, tilt = g('tilt', 0) * D;
  if (turn || tilt) {
    const x = look.x - eye.x, y = look.y - eye.y, z = look.z - eye.z, h = Math.hypot(x, z), A = Math.atan2(z, x) + turn, E = Math.atan2(y, h) + tilt;
    look.set(eye.x + 25 * Math.cos(E) * Math.cos(A), eye.y + 25 * Math.sin(E), eye.z + 25 * Math.cos(E) * Math.sin(A));
  }
  return [eye, look, g('fov', 50)];
}
// The picture number i of the film (fps); those between are ridden, not drawn.
window.draw = async (i, fps, jpg, bytes) => {
  const t = i / fps, W = window.W, t0 = performance.now();
  S.u = 0;
  if (window.at.t < 0) {
    W.rider._standTimer = 1e9;
    S.u = 0;
    await F.go(state(0), { dt: 0, jump: true, time: 40 });
    window.at.t = 0;
  }
  for (let k = Math.round(window.at.t * fps) + 1; k <= i; k++) {
    S.u = k / (S.secs * fps);
    W.rider._standTimer = 1e9;
    await F.go(state(k / fps), { dt: 1 / fps, time: 40 + k / fps });
  }
  window.at.t = t;
  await F.picture(null);
  await F._drawn();
  const ms = Math.round(performance.now() - t0), err = W.renderer.getContext().getError();
  if (bytes) {
    await fetch('/frame', { method: 'POST', body: await F.bytes() });
    return { ms, err };
  }
  F.show();
  return { ms, err, img: W.canvas.toDataURL('image/jpeg', jpg) };
};
window.close3d = async () => {
  if (F) await F.close();
  F = null;
};
window.ready3d = true;
