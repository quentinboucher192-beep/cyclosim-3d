// (area card) does the eye that follows the rider go into the ground? Where, how deep, for how long; and a picture of the worst
import '../../../look/bench.js';
const wait = () => new Promise((r) => setTimeout(r, 0));
window.eye = async ({ from, to, v = 9, fps = 30, cam = 'chase', show = 2 }) => {
  const W = window.W, f = W.field, c = W.camera, dt = 1 / fps, up = W.terrain.update, runs = [];
  W.terrain.update = () => {};
  W.setCameraMode(cam);
  const start = (s) => { W.setState(s, v, 88, 230, 150); W.snap(); W.update(0.0001, { sync: true }); };
  start(from);
  let s = from, run = null, n = 0, most = 0;
  while (s < to) {
    s += v * dt;
    W.setState(s, v, 88, 230, 150);
    W.update(dt, { ride: dt });
    const p = c.position, r = W.rider.position, u = p.y - f.height(p.x, p.z), high = p.y - r.y;
    most = Math.max(most, Math.abs(high - 2.3));
    if (u < 0.35) {
      if (!run) runs.push((run = { s: Math.round(s), n: 0, up: 9, high: 0, away: 0, at: 0 }));
      run.n++;
      if (u < run.up) Object.assign(run, { up: +u.toFixed(1), high: +high.toFixed(1), away: +Math.hypot(p.x - r.x, p.z - r.z).toFixed(1), at: s });
    } else run = null;
    if (++n % 300 === 0) await wait();
  }
  const imgs = [];
  for (const q of [...runs].sort((a, b) => a.up - b.up).slice(0, show)) {
    W.terrain.update = up;
    start(q.at - 12);
    for (let a = q.at - 12; a < q.at - 0.001; a += v * dt) { W.setState(a, v, 88, 230, 150); W.update(dt, { ride: dt }); }
    for (let i = 0; i < 40; i++) { W.terrain.update(c.position.x, c.position.z, true); await wait(); }
    W.two.fresh = true;
    W.render();
    imgs.push(W.canvas.toDataURL('image/jpeg', 0.9));
    W.terrain.update = () => {};
  }
  W.terrain.update = up;
  return { imgs, log: { pictures: n, inside: runs.reduce((a, b) => a + b.n, 0), places: runs.length, highest: +most.toFixed(1), runs: runs.slice(0, 16) } };
};
window.ready7 = true;
