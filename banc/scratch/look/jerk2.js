// The time the processor spends on each picture of a ride, part by part.
import './bench.js';
import { perf } from 'proj/perf/perf.js';
import { watchWorld } from 'proj/perf/worldparts.js';
window.jerk = async ({ seconds = 60, speed = 9, fps = 60, wait = 0, every = 1 }) => {
  const W = window.W, rows = [], cur = { i: 0 };
  let parts = null;
  const sink = { picture() {}, pictureEnd() {}, drawBegin() {}, drawEnd() {} };
  perf.start(sink);
  const w = watchWorld(W);
  const n = seconds * fps, sum = {}, worst = {}, fresh = [];
  const raf = () => new Promise((r) => requestAnimationFrame(r));
  let s = W.s, prog = W.renderer.info.programs.length, tex = W.renderer.info.memory.textures;
  for (let i = 0; i < n; i++) {
    await raf();
    if (wait) await new Promise((r) => setTimeout(r, wait));
    perf.inPic.fill(0);
    perf.tally.fill(0);
    const between = Array.from(perf.between);
    perf.between.fill(0);
    s += speed / fps;
    W.setState(s, speed, 85, 220);
    const a = performance.now();
    perf.frame(s, i / fps, false);
    W.update(1 / fps);
    const b = performance.now();
    perf.draw();
    if (i % every === 0) W.render();
    perf.drawEnd();
    perf.frameEnd();
    const c = performance.now(), P = {};
    perf.names.forEach((k, j) => { const v = perf.inPic[j] + between[j]; if (v > 0) { P[k] = v; sum[k] = (sum[k] || 0) + v; worst[k] = Math.max(worst[k] || 0, v); } });
    const T = {};
    perf.tallyNames.forEach((k, j) => { if (perf.tally[j]) T[k] = perf.tally[j]; });
    const np = W.renderer.info.programs.length;
    if (np > prog) fresh.push(...W.renderer.info.programs.slice(prog).map((p) => `${(i / fps).toFixed(1)} s: ${p.name} | ${p.cacheKey.split(',').filter((k) => /[a-z]{3}/i.test(k) && k.length < 60).slice(0, 14).join(' ')}`));
    rows.push({ i, s: Math.round(s), up: b - a, dr: c - b, P, T, np: np - prog });
    prog = np;
  }
  w.undo();
  perf.stop();
  const all = rows.map((r) => r.up + r.dr).sort((x, y) => x - y), q = (k) => +all[Math.floor(k * (all.length - 1))].toFixed(1);
  const up = rows.map((r) => r.up).sort((x, y) => x - y), dr = rows.map((r) => r.dr).sort((x, y) => x - y), Q = (A, k) => +A[Math.floor(k * (A.length - 1))].toFixed(1);
  return {
    missing: w.missing, frames: n, total: { p50: q(0.5), p90: q(0.9), p99: q(0.99), max: q(1) }, update: { p50: Q(up, 0.5), p90: Q(up, 0.9), p99: Q(up, 0.99), max: Q(up, 1) }, draw: { p50: Q(dr, 0.5), p90: Q(dr, 0.9), p99: Q(dr, 0.99), max: Q(dr, 1) },
    mean: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, +(v / n).toFixed(2)]).sort((x, y) => y[1] - x[1])), worst: Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(1)]).sort((x, y) => y[1] - x[1])),
    top: rows.slice().sort((x, y) => y.up + y.dr - x.up - x.dr).slice(0, 14).map((r) => ({ i: r.i, up: +r.up.toFixed(0), dr: +r.dr.toFixed(0), np: r.np, T: r.T, P: Object.fromEntries(Object.entries(r.P).filter((x) => x[1] > 3).map(([k, v]) => [k, +v.toFixed(0)]).sort((x, y) => y[1] - x[1]).slice(0, 6)) })),
    fresh,
    stats: W.stats,
  };
};
