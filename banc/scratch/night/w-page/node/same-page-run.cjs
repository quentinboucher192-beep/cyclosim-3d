// node compress-run.cjs <project> …/same-page.js …/same-page-run.cjs <gpx> <km> <quality> [how many tiles] [span]
module.exports = {
  run: async ({ page, args }) => {
    const [gpx, km = '0', quality = 'medium', most = '40', span = '3'] = args;
    page.setDefaultTimeout(0);
    await page.waitForFunction(() => window.fill);
    for (const l of await page.evaluate((o) => window.fill(o), { gpx: '/abs' + gpx, km: +km, span: +span, quality, most: +most })) console.log('T ' + l);
  },
};
