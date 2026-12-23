// As the application does it (prepared, two speeds, picture after picture): node compress-run.cjs <proj> compress-wb.js compress-w1.cjs <demo N|gpx> <km> <quality> <modes> <name> [frames]
module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const [from, km, quality, modes, name, frames = 40] = args, src = from.startsWith('/') ? { gpx: '/abs' + from } : { demo: +from };
  for (const m of modes.split(',')) {
    const log = await page.evaluate((s) => window.look(s), { ...src, km: +km, span: 60, quality, w: +(process.env.W || 960), h: +(process.env.H || 504), warm: true, opts: { temporal: true, packed: m.startsWith('raw') ? false : 'force' } });
    console.log(m, JSON.stringify(log.warm), JSON.stringify(log.stats));
    for (const n of [5, +frames]) {
      const r = await page.evaluate(async (n) => {
        const W = window.W, gl = W.renderer.getContext();
        window.tick ??= 0;
        for (let i = 0; i < n; i++) { W.setState(W.s + 0.4, 5, 85, 180); W.update(0.08); W.render(); await new Promise((f) => setTimeout(f, 0)); }
        W.update(0.001); W.render();
        const img = W.canvas.toDataURL('image/png');
        return { img, err: gl.getError(), packer: W.packer && W.packer.summary, s: W.s };
      }, n);
      save(`w-${name}-${m}-${n}.png`, r.img);
      console.log(m, n, 's', r.s, 'GL', r.err, r.packer);
    }
  }
};
