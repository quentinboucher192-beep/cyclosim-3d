module.exports = async ({ page, save }) => {
  await page.waitForFunction(() => window.ready3);
  for (const a of [[960, 504, 0.6, 0.5], [960, 504, 0.72, 0], [960, 504, 1, 0.5]]) {
    const r = await page.evaluate((x) => window.passes(...x), a);
    console.log(a.join());
    for (const l of r) console.log('  ', JSON.stringify(l));
    if (a[2] === 0.6) for (const [k, v] of Object.entries(await page.evaluate(() => window.shots))) save(`/tmp/claude-0/s/259764356174/scratchpad/look/out/card-pass-${k}.png`, v);
  }
};
