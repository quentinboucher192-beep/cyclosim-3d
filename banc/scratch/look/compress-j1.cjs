// what each picture loses: node run.cjs <proj> wb.js j1.cjs <gpx> <km> <quality> [filter]
const fs = require('fs');
module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const [gpx, km, quality, filter = '.', crop = ''] = args;
  const log = await page.evaluate((s) => window.look2(s), { gpx: '/abs' + gpx, km: +km, quality, w: 640, h: 336, opts: { packed: false } });
  console.log(JSON.stringify(log));
  const rows = await page.evaluate(() => window.table());
  rows.sort((a, b) => b.raw - a.raw);
  let sum = 0;
  for (const r of rows) sum += r.raw;
  console.log('pictures', rows.length, sum.toFixed(0), 'Mo');
  const by = {};
  for (const r of rows) { const k = `${r.names.slice(0, 50)} ${r.w}x${r.h}x${r.d} ${r.srgb ? 'srgb' : ''} [${r.want}]`; (by[k] ||= [0, 0]); by[k][0]++; by[k][1] += r.raw; }
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1][1] - a[1][1]).slice(0, 60)) console.log(v[1].toFixed(1), 'Mo', v[0], 'x', k);
  const j = await page.evaluate(([f, c, h]) => window.judge(f, h, c), [filter, crop ? JSON.parse(crop) : null, (process.env.HOWS || 'photo,colour,both,normal,pair').split(',')]);
  console.log('state', j.state);
  for (const r of j.out) console.log(JSON.stringify(r));
  j.imgs.forEach(([n, u], i) => save(`j-${process.env.NAME2 || ''}${String(i).padStart(3, '0')}-${n.replace(/[^A-Za-z0-9-]/g, '_')}.png`, u));
};
