// (area card) how long the landscape takes to be ready, with and without the packing of the pictures, one after the other
// on the same machine; what it weighs then; and what happens when the packing cannot be done, or breaks on the way.
import '../../../look/bench.js';
import { Packer } from 'proj/world/packed.js';
import { Rows } from 'proj/world/rows.js';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// the sorting of the houses: its time, its longest step
const S = { ms: 0, longest: 0, tiles: 0 }, sort = Rows.prototype.sort;
Rows.prototype.sort = function* (g) {
  const job = sort.call(this, g);
  for (;;) {
    const t = performance.now(), { done } = job.next(), d = performance.now() - t;
    S.ms += d;
    S.longest = Math.max(S.longest, d);
    if (done) break;
    yield;
  }
  S.tiles++;
};
const get = WebGL2RenderingContext.prototype.getExtension;
// how: 'off', 'on', 'missing' (a card without these formats), 'broken' (it stops after a few pictures)
window.load1 = async (scene, how) => {
  if (window.gc) window.gc();
  await wait(1000);
  Object.assign(S, { ms: 0, longest: 0, tiles: 0 });
  WebGL2RenderingContext.prototype.getExtension = how === 'missing' ? function (n) { return /bptc/.test(n) ? null : get.call(this, n); } : get;
  const update = Packer.prototype.update;
  if (how === 'broken') Packer.prototype.update = function (...a) { if (this.on && this.stats.pictures >= 8) this._stop(new Error('essai : arret en route')); return update.apply(this, a); };
  const t = performance.now(), log = await window.look({ ...scene, warm: true, opts: { packed: how === 'off' ? false : 'force' } }), W = window.W, ready = performance.now() - t, P = W.packer;
  const then = P.stats.pictures, t1 = performance.now();
  for (let calm = 0, last = -1; calm < 10 && performance.now() - t1 < 60000; ) {
    W.update(0.03);
    W.render();
    const now = P.stats.pictures;
    calm = now === last && !(P.jobs || []).length && !(P.flying || []).length ? calm + 1 : 0;
    last = now;
    await wait(30);
  }
  Packer.prototype.update = update;
  const gl = W.renderer.getContext(), { state, pictures, before, after, ms, longest } = P.stats, n = (x) => +(+x).toFixed(1);
  const shot = window.shot({ cam: 'chase', time: 3000, scale: 0.6 });
  return { img: shot.img, log: { how, total: Math.round(ready), download: log.loadMs, prepare: Math.round(ready - log.loadMs), after: Math.round(performance.now() - t1), state, then, pictures, before: n(before), now: n(after), ms: n(ms), longest: n(longest), houses: { ms: n(S.ms), longest: n(S.longest), tiles: S.tiles }, err: gl.getError(), textures: W.renderer.info.memory.textures } };
};
window.ready4 = true;
