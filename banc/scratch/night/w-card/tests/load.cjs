module.exports = async ({ page, save }) => {
  page.setDefaultTimeout(900000);
  await page.waitForFunction(() => window.ready4 && window.look);
  const scene = { gpx: '/abs/tmp/claude-0/s/259764356174/scratchpad/files/chamonix.gpx', km: 7.2, span: 1.6, quality: 'medium', w: 960, h: 504 };
  let k = 0;
  for (const how of ['off', 'on', 'off', 'on', 'missing', 'broken']) {
    try {
      const r = await page.evaluate(([s, h]) => window.load1(s, h), [scene, how]);
      console.log(JSON.stringify(r.log));
      save(`/tmp/claude-0/s/259764356174/scratchpad/look/out/card-load-${k}-${how}.png`, r.img);
    } catch (e) { console.log('FAIL', how, e.message.slice(0, 400)); }
    k++;
  }
};
