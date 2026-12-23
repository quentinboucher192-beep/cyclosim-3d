// When something is missing or fails: node compress-run.cjs <proj> compress-wb.js compress-t1.cjs <gpx> <km> <quality>
module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const [gpx, km, quality] = args;
  const world = (packed) => page.evaluate((s) => window.look2(s), { gpx: '/abs' + gpx, km: +km, quality, w: 640, h: 336, opts: { packed } });
  const shot = async (name) => {
    const r = await page.evaluate(() => { window.shot({ cam: 'chase', time: 10 }); return window.shot({ cam: 'chase', time: 10 }); });
    save(`t1-${name}.png`, r.img);
    return r.err;
  };
  const say = async (name) => {
    const s = await page.evaluate(() => { const W = window.W, p = W.packer, t = window.table(); return { on: p.on, sum: p.summary, packed: t.filter((x) => x.how !== 'raw').length, raw: t.filter((x) => x.how === 'raw').length, notSent: t.filter((x) => !x.sent).length, Mo: Math.round(t.reduce((a, x) => a + x.now, 0)), jobs: p.jobs.length, flying: p.flying.length, tex: W.renderer.info.memory.textures }; });
    console.log(name.padEnd(12), JSON.stringify(s), 'GL', await shot(name));
  };
  await world(false); // (the first landscape of a page is not complete)
  await world(false); await say('off');
  await world('force'); await say('packed');
  // the format is missing
  await page.evaluate(() => { const P = WebGL2RenderingContext.prototype; window.ge = P.getExtension; P.getExtension = function (n) { return /bptc/.test(n) ? null : window.ge.call(this, n); }; });
  await world('force'); await say('missing');
  // BC5 alone is missing
  await page.evaluate(() => { WebGL2RenderingContext.prototype.getExtension = function (n) { return /rgtc/.test(n) ? null : window.ge.call(this, n); }; });
  await world('force'); await say('no-bc5');
  await page.evaluate(() => { WebGL2RenderingContext.prototype.getExtension = window.ge; });
  // the card gives something else than what was asked
  await page.evaluate(() => { const P = WebGL2RenderingContext.prototype; window.cs = P.compressedTexSubImage2D; P.compressedTexSubImage2D = function () {}; });
  await world('force'); await say('wrong');
  await page.evaluate(() => { WebGL2RenderingContext.prototype.compressedTexSubImage2D = window.cs; });
  // an error in the middle
  await page.evaluate(() => { let n = 0; const P = window.Packer.prototype; window.fill = P._fill; P._fill = function (f) { if (this.good && ++n === 20) throw new Error('essai'); return window.fill.call(this, f); }; });
  await world('force'); await say('middle');
  await page.evaluate(() => { window.Packer.prototype._fill = window.fill; });
  await world('force'); await say('again');
};
