// (area card) kilometres of ordinary ride on the real ground, nothing drawn: how often the whole landscape is asked for at
// once, where, and how high the eye is over the ground there
import '../../../look/bench.js';
const wait = () => new Promise((r) => setTimeout(r, 0));
window.hops = async ({ from, to, v = 7, speed = 1, fps = 30, turns = 2, cam = 'chase', old = 0 }) => {
  const W = window.W, two = W.two, pipe = W.pipe, none = () => {}, T = pipe.temporal, t0 = performance.now();
  if (globalThis.SET) globalThis.SET.OLD = old;
  if (!W.bare) {
    W.bare = true;
    Object.assign(pipe, { part: none, open: none, view: none, close: (land) => { T.view.multiplyMatrices(land.projectionMatrix, land.matrixWorldInverse); T.fresh = false; } });
    W._light = W._shades = W._around = none;
    two._shadow = none;
    two._rider = () => null;
    two._shadows = none;
    W.terrain.lod = W.terrain.update = none;
    if (W.water) W.water.update = none;
  }
  two.turns = turns;
  W.setCameraMode(cam);
  const land = two._landscape, c = W.camera, f = W.field, ups = [], at = [];
  let whole = 0, sudden = 0, n = 0, s = from;
  two._landscape = function (jump, w, ...a) {
    const go = this.go;
    land.call(this, jump, w, ...a);
    if (!go && this.goes.length === 1) { whole++; if (w) sudden++; const p = c.position, h = f.height(p.x, p.z); at.push([Math.round(s), +(p.y - h).toFixed(2), +(W.rider.position.y - f.height(W.rider.position.x, W.rider.position.z)).toFixed(2)]); }
  };
  W.setState(s, v, 88, 230, 150);
  W.snap();
  W.update(0.0001, { sync: true });
  W.render();
  whole = sudden = 0; at.length = 0;
  const dt = 1 / fps;
  while (s < to) {
    s += v * speed * dt;
    W.setState(s, v, 88, 230, 150);
    W.update(dt * Math.min(speed, 3), { ride: dt * speed });
    W.render();
    const p = c.position;
    ups.push(p.y - f.height(p.x, p.z));
    if (++n % 200 === 0) await wait();
  }
  two._landscape = land;
  ups.sort((a, b) => a - b);
  const q = (k) => +ups[Math.floor((n - 1) * k)].toFixed(2);
  // (the places: one for each ten metres)
  const places = [], seen = new Set();
  for (const [a, u, r] of at) { const k = Math.floor(a / 10); if (!seen.has(k)) { seen.add(k); places.push(`${a}:${u}/${r}`); } }
  return { pictures: n, whole, share: +((100 * whole) / n).toFixed(1), sudden, up: [q(0), q(0.01), q(0.05), q(0.5), q(1)], places: places.length, some: places.slice(0, 14).join(' '), ms: Math.round(performance.now() - t0) };
};
window.ready6 = true;
