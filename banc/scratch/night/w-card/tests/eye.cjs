const fs = require('fs');
module.exports = async ({ page, save, args }) => {
  page.setDefaultTimeout(900000);
  await page.waitForFunction(() => window.ready7 && window.look);
  for (const S of JSON.parse(fs.readFileSync(args[0], 'utf8'))) {
    if (S.look.gpx && !S.look.gpx.startsWith('/abs')) S.look.gpx = '/abs' + S.look.gpx;
    try {
      console.log('==', S.id, JSON.stringify(await page.evaluate((x) => window.look(x), S.look)).slice(0, 100));
      for (const [i, r] of S.runs.entries()) {
        const o = await page.evaluate((x) => window.eye(x), r);
        console.log(JSON.stringify(r), '\n   ', JSON.stringify(o.log));
        o.imgs.forEach((u, k) => save(`/tmp/claude-0/s/259764356174/scratchpad/look/out/card-eye-${S.id}-${i}-${k}.jpg`, u));
      }
    } catch (e) { console.log('FAIL', S.id, e.message.slice(0, 600)); }
  }
};
