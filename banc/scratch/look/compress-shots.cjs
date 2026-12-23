// The same places, pictures raw then packed: node compress-run.cjs <proj> compress-wb.js compress-shots.cjs <spec.json> [raw,force]
const fs = require('fs');
module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const spec = JSON.parse(fs.readFileSync(args[0], 'utf8')), modes = (args[1] || 'raw,force').split(',');
  for (const s of spec) for (const m of modes) {
    const log = await page.evaluate((o) => window.look2(o), { ...s, gpx: s.gpx && '/abs' + s.gpx, w: +(process.env.W || 960), h: +(process.env.H || 504), quality: s.quality || 'medium', opts: { ...(s.opts || {}), packed: m.startsWith('raw') ? false : 'force' } });
    console.log(s.id, m, JSON.stringify(log));
    for (const [k, v] of Object.entries(s.shots)) {
      const r = await page.evaluate((o) => window.shot(o), { time: 10, ...v });
      save(`s-${s.id}-${k}-${m}.png`, r.img);
      if (r.err) console.log('GL ERROR', r.err);
    }
    console.log('packer', await page.evaluate(() => { const p = window.W.packer; return JSON.stringify({ on: p.on, sum: p.summary, longest: p.stats.longest, pool: p.pool.length, buffers: p.buffers.length }); }));
  }
};
