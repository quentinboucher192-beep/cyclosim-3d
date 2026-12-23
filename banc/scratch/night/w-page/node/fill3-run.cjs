// node compress-run.cjs <project> …/tmp/fill3-page.js …/fill3-run.cjs <gpx> <km> <quality> <groups> <size> <span> <order, old,now,old>
module.exports = {
  run: async ({ page, args }) => {
    const [gpx, km, quality, groups, size, span, order] = args;
    page.setDefaultTimeout(0);
    await page.waitForFunction(() => window.fill_now && window.fill_old);
    for (const v of order.split(',')) {
      console.log('== ' + v);
      for (const l of await page.evaluate(([v, o]) => window['fill_' + v](o), [v, { gpx: '/abs' + gpx, km: +km, span: +span, quality, groups: +groups, size: +size }])) console.log(l);
    }
  },
};
