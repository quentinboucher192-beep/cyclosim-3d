// args: a file: [{ id, look, runs: [...] }]
const fs = require('fs');
module.exports = async ({ page, args }) => {
  page.setDefaultTimeout(900000);
  await page.waitForFunction(() => window.ready6 && window.look);
  for (const S of JSON.parse(fs.readFileSync(args[0], 'utf8'))) {
    if (S.look.gpx && !S.look.gpx.startsWith('/abs')) S.look.gpx = '/abs' + S.look.gpx;
    try {
      const log = await page.evaluate((x) => window.look(x), S.look);
      console.log('==', S.id, JSON.stringify(log).slice(0, 120));
      for (const r of S.runs) console.log(JSON.stringify(r), '\n   ', JSON.stringify(await page.evaluate((x) => window.hops(x), r)));
    } catch (e) { console.log('FAIL', S.id, e.message.slice(0, 600)); }
  }
};
