// args: a file of scenes: { look, from, prefix, runs: [{ name, ... }] }
const fs = require('fs');
module.exports = async ({ page, save, args }) => {
  page.setDefaultTimeout(900000);
  await page.waitForFunction(() => window.ready5 && window.look);
  const S = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  if (S.look.gpx && !S.look.gpx.startsWith('/abs')) S.look.gpx = '/abs' + S.look.gpx;
  const log = await page.evaluate((x) => window.look(x), S.look);
  console.log('start', JSON.stringify(log).slice(0, 200));
  for (const r of S.runs) {
    try {
      const o = await page.evaluate((x) => window.ride(x), { from: S.from, ...S.all, ...r });
      console.log(r.name, o.ms, 'ms', 'gl', o.gl, '|', o.how);
      if (o.err.length) console.log('   err', JSON.stringify(o.err));
      o.imgs.forEach((u, i) => save(`/tmp/claude-0/s/259764356174/scratchpad/look/out/${S.prefix}-${r.name}-${i}.jpg`, u));
    } catch (e) { console.log('FAIL', r.name, e.message.slice(0, 500)); }
  }
};
