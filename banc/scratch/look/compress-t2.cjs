// A ride, its end, another landscape, a card that loses everything: node compress-run.cjs <proj> compress-wb.js compress-t2.cjs <gpx> <km> <quality> <metres>
const mem = require('./compress-mem.cjs');
exports.init = mem.init;
exports.run = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const [gpx, km, quality, metres = 1500] = args;
  const world = (packed) => page.evaluate((s) => window.look2(s), { gpx: '/abs' + gpx, km: +km, quality, w: 320, h: 180, opts: { packed } });
  const sizes = () => page.evaluate(() => { const { T, B, R } = window.__mem, sum = (m, f) => { let s = 0; for (const v of m.values()) s += f(v); return +(s / 1048576).toFixed(1); }; const p = window.W && window.W.packer; return JSON.stringify({ textures: [T.size, sum(T, (t) => t.b)], buffers: sum(B, (x) => x), info: window.W && window.W.renderer.info.memory.textures, packer: p && { on: p.on, sum: p.summary, jobs: p.jobs.length, flying: p.flying.length, pool: p.pool.length, lent: p.lent, own: p.buffers.length, longest: +p.stats.longest.toFixed(1) }, gl: window.W && window.W.renderer.getContext().getError() }); });
  const ride = (m) => page.evaluate(async (m) => {
    const W = window.W, s0 = W.s, times = [], P = W.packer; P.stats.longest = 0; const t0 = performance.now(), ms0 = P.stats.ms;
    let worst = 0, n = 0;
    for (let s = 0; s < m; s += 1.5) { // (30 pictures a second at 45 m/s, one second out of three drawn)
      W.setState(s0 + s, 45, 85, 220); W.update(1 / 30); n++;
      if (n % 3 === 0) W.render(); else P.update();
      if (n % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    return JSON.stringify({ pictures: n, seconds: Math.round((performance.now() - t0) / 1000), packerMs: Math.round(P.stats.ms - ms0), longest: +P.stats.longest.toFixed(1) });
  }, m);
  console.log('0 one', JSON.stringify(await world('force')));
  console.log('  ', await sizes());
  for (let i = 0; i < 3; i++) { console.log('ride', await ride(+metres / 3)); console.log('  ', await sizes()); }
  await page.evaluate(() => { window.shot({ cam: 'chase', time: 10 }); }); save('t2-ride.png', (await page.evaluate(() => window.shot({ cam: 'chase', time: 10 }))).img);
  await page.evaluate(async () => { await window.W.release(); window.W = null; });
  console.log('released', await sizes());
  await page.evaluate(() => { for (const k of ['T', 'B', 'R']) window.__mem[k].clear(); });
  console.log('1 two', JSON.stringify(await world('force')));
  console.log('  ', await sizes());
  save('t2-two.png', (await page.evaluate(() => { window.shot({ cam: 'chase', time: 10 }); return window.shot({ cam: 'chase', time: 10 }); })).img);
  // the card loses everything, in the middle of the work
  await page.evaluate(() => { const W = window.W, gl = W.renderer.getContext(); W.setState(W.s + 700, 8, 85, 220); W.snap(); W.update(0.05, { sync: true }); W.render(); window.lost = gl.getExtension('WEBGL_lose_context'); window.lost.loseContext(); });
  await new Promise((r) => setTimeout(r, 500));
  console.log('lost', await page.evaluate(() => { let e = ''; try { for (let i = 0; i < 5; i++) { window.W.update(0.05); window.W.render(); } } catch (x) { e = x.stack; } return JSON.stringify({ on: window.W.packer.on, sum: window.W.packer.summary, error: e }); }));
  await page.evaluate(async () => { try { await window.W.release(); } catch (e) { console.error('release ' + e.stack); } window.W = null; for (const k of ['T', 'B', 'R']) window.__mem[k].clear(); });
  console.log('2 after', JSON.stringify(await world('force')));
  console.log('  ', await sizes());
  save('t2-after.png', (await page.evaluate(() => { window.shot({ cam: 'chase', time: 10 }); return window.shot({ cam: 'chase', time: 10 }); })).img);
};
