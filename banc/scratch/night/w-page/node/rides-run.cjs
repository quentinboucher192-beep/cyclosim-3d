// Several rides in a row on another machine, what each one leaves behind:
// node compress-run.cjs <project> …/rides.js …/rides-run.cjs <gpx|demoN> <km> <quality> [rides] [pictures] [lose] [span]
//   lose: the number of the ride during which the card loses everything (0: none); span: km kept around
module.exports = {
  run: async ({ page, args, ctx }) => {
    const [gpx, km = '0', quality = 'low', rides = '3', pictures = '80', lose = '0', span = '3'] = args;
    page.setDefaultTimeout(0);
    // (each file of the application read once only in a loading?)
    const asked = new Map();
    page.on('request', (q) => {
      const u = decodeURIComponent(q.url().replace(/^https?:\/\/[^/]+/, '')).split('?')[0];
      if (u.startsWith('/assets/')) asked.set(u, (asked.get(u) || 0) + 1);
    });
    await page.waitForFunction(() => window.one);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('HeapProfiler.enable');
    const heap = async () => {
      for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
      const u = await cdp.send('Runtime.getHeapUsage');
      return { heap: +(u.usedSize / 1048576).toFixed(1), arrays: +((u.backingStorageSize || 0) / 1048576).toFixed(1) };
    };
    const src = gpx.startsWith('demo') ? { demo: +gpx.slice(4) } : { gpx: '/abs' + gpx };
    console.log('data', JSON.stringify(await page.evaluate((s) => window.data(s), { ...src, km: +km, span: +span, quality })), 'before', JSON.stringify(await heap()));
    for (let k = 1; k <= +rides; k++) {
      const r = await page.evaluate((o) => window.one(o), { n: +pictures, lose: +lose === k });
      const h = await heap();
      console.log('files read', asked.size, 'more than once:', [...asked].filter(([, n]) => n > 1).map(([u, n]) => `${n} x ${u}`).join(' | ') || 'none');
      asked.clear();
      console.log('ride', k, JSON.stringify(r), 'left behind (MB)', JSON.stringify(h), JSON.stringify(await page.evaluate(() => window.left())));
    }
  },
};
