// node compress-run.cjs <project> …/fill.js …/fill-run.cjs <gpx> <km> <quality> [groups] [pictures in a group] [span]
module.exports = {
  run: async ({ page, args }) => {
    const [gpx, km = '0', quality = 'medium', groups = '10', size = '40', span = '3'] = args;
    page.setDefaultTimeout(0);
    await page.waitForFunction(() => window.fill);
    for (const l of await page.evaluate((o) => window.fill(o), { gpx: '/abs' + gpx, km: +km, span: +span, quality, groups: +groups, size: +size })) console.log(l);
  },
};
