// node compress-run.cjs <project> …/start.js …/start-run.cjs <name> <gpx> <km> <quality> [<gpx> <km> <quality> …]
const path = require('path');
module.exports = {
  run: async ({ page, save, args }) => {
    const [name, ...list] = args;
    page.setDefaultTimeout(0);
    await page.waitForFunction(() => window.start);
    for (let i = 0; i + 2 < list.length; i += 3) {
      const [gpx, km, quality] = list.slice(i, i + 3);
      console.log(`== ${path.basename(gpx)} ${km} ${quality}`);
      const { url } = await page.evaluate((o) => window.start(o), { gpx: '/abs' + gpx, km: +km, quality, span: 3 });
      const out = '/tmp/claude-0/s/259764356174/scratchpad/night/w-page/out';
      require('fs').mkdirSync(out, { recursive: true });
      save(`${out}/${name}-${i / 3}.jpg`, url);
    }
  },
};
