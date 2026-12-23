// (test only) the same moment, drawn by two versions of the bike.
// { c: 1, at, cam: name or [forward, right, up, look forward, right, up], speed, cadence, stand, crank, wheel, whole, px }
import * as THREE from 'three';
const wrap = (name, make) => {
  let f = null;
  Object.defineProperty(window, name, { configurable: true, get: () => f, set(g) { f = make(g); } });
};
const shoot = (v) => {
  const W = window.W, r = W.rider, gl = W.renderer.getContext(), speed = v.speed ?? 8, cadence = v.cadence ?? 85, more = { power: 220, grade: 0, heart: 141, distance: 12345 };
  if (v.whole !== undefined && W.two && W.two.on === !!v.whole) W.whole ? W.whole(!!v.whole) : v.whole ? W.two.leave() : W.two.enter();
  W.time = 100;
  W.setState(v.at, speed, cadence, 220);
  W.snap();
  W.setCameraMode(typeof v.cam === 'string' ? v.cam : 'chase');
  for (let i = 0; i < 3; i++) W.update(0.02, { sync: true });
  r.crankAngle = v.crank ?? 0.9;
  r.wheelAngle = v.wheel ?? 2;
  r.time = 10;
  r.pose.stand = v.stand || 0;
  if (v.shutter) r.bike.shutter = v.shutter;
  r.bike.screen.age = 1;
  r.update(0, speed, cadence, more);
  if (v.steer) r.bike.update(0, { speed, cadence, crankAngle: r.crankAngle, wheelAngle: r.wheelAngle, toe: r._toe, steer: v.steer, ...more });
  if (typeof v.cam !== 'string') {
    const c = v.cam, p = W.path.sample(W.s, {}), f = W.camera, o = r.position;
    const to = (a, b, u) => new THREE.Vector3(o.x + p.tx * a - p.tz * b, o.y + u, o.z + p.tz * a + p.tx * b);
    f.position.copy(to(c[0], c[1], c[2]));
    f.lookAt(to(c[3], c[4], c[5]));
    f.updateMatrixWorld();
  }
  if (W.two) W.two.fresh = true;
  const old = W._dt;
  W._dt = null;
  W.render();
  W._dt = old;
  const img = W.canvas.toDataURL('image/png'), i = W.renderer.info;
  const log = { level: r.level, blurred: r.bike.blurred, err: gl.getError() };
  if (W.two && W.two.on) {
    const map = W.renderer.shadowMap, auto = map.autoUpdate;
    map.autoUpdate = false;
    i.reset();
    W.two._shadow(r);
    const a = [i.render.calls, i.render.triangles];
    W.two._rider(r);
    log.rider = `shadow ${a[0]} calls ${a[1]} triangles, rider ${i.render.calls - a[0]} calls ${i.render.triangles - a[1]} triangles`;
    map.autoUpdate = auto;
  }
  log.programs = i.programs.length;
  if (v.names) log.names = i.programs.map((p) => p.name || p.type).filter((x) => /bike|body/.test(x)).concat(i.programs.map((p) => (/(body3d|bike3d)[-\w]*/.exec(p.cacheKey) || [''])[0]).filter(Boolean)).join(' ');
  return { img, ms: 0, err: log.err, stats: log };
};
wrap('shot', (old) => async (v) => (v.c ? shoot(v) : old(v)));
