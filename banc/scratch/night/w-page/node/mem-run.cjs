// What the page keeps just after everything around has been made, who keeps it, and what is left of it
// some pictures later. On another machine:
// node compress-run.cjs <project> …/look/jerk2.js …/mem-run.cjs <gpx> <km> <quality> [span]
module.exports = {
  run: async ({ page, args, ctx }) => {
    const [gpx, km = '0', quality = 'medium', span = '6'] = args;
    page.setDefaultTimeout(0);
    await page.waitForFunction(() => window.shot);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    const heap = async (times) => {
      for (let i = 0; i < times; i++) await cdp.send('HeapProfiler.collectGarbage');
      const u = await cdp.send('Runtime.getHeapUsage');
      return `heap ${(u.usedSize / 1048576).toFixed(0)} MB, lists ${((u.backingStorageSize || 0) / 1048576).toFixed(0)} MB`;
    };
    const left = () => page.evaluate(() => `jobs ${window.W.terrain.slices ? window.W.terrain.slices.jobs.length : '?'}, draping ${window.W.terrain.draping}`);
    console.log('empty:', await heap(1));
    await page.evaluate((s) => window.look(s), { gpx: '/abs' + gpx, km: +km, span: +span, quality, w: 640, h: 336 });
    console.log('look:', await heap(1), await left());
    await page.evaluate(async () => {
      const W = window.W;
      W.setState(W.s + 3, 8, 85, 220);
      W.snap();
      W.update(0.05, { sync: true });
      await W.terrain.whenDraped(90000);
      for (let i = 0; i < 6; i++) { W.update(0.016); W.render(); }
    });
    console.log('just made:', await heap(1), '; again:', await heap(1), '; again:', await heap(2), await left());
    const parts = [], on = (m) => parts.push(m.chunk);
    cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
    await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    require('/tmp/claude-0/s/259764356174/scratchpad/look/page-heap.cjs').analyse(parts.join(''), (t) => {
      // (the two lists, not the tree)
      if (/^---- the tree/.test(t)) return;
      if (/^\s*[\d.]+ (?!MB)/.test(t)) return;
      console.log(t.split('\n').slice(0, 45).map((l) => l.slice(0, 230)).join('\n'));
    });
    for (const n of [30, 90, 200]) {
      await page.evaluate(async (n) => {
        const W = window.W;
        for (let i = 0; i < n; i++) { W.update(0.04); W.render(); if (i % 5 === 0) await new Promise((r) => setTimeout(r)); }
      }, n);
      console.log(`${n} pictures later:`, await heap(2), await left());
    }
  },
};
