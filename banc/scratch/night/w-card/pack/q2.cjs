module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const list = [
    { name: 'rangee', file: 'walls/row.webp', size: [2048, 512], srgb: true, hows: ['both', 'colour'], way: ['rgb'], crop: [300, 60, 384] },
    { name: 'rue', file: 'street/street_c.webp', size: [1024, 2048], srgb: true, hows: ['both'], way: ['rgb', 'cut'], crop: [100, 1100, 384] },
    { name: 'rue2', file: 'street/street_c.webp', size: [1024, 2048], srgb: true, hows: ['both'], way: ['rgb', 'cut'], crop: [500, 200, 384] },
    { name: 'rue-n', file: 'street/street_n.jpg', size: [512, 1024], srgb: false, hows: ['normal', 'both'], way: ['rgb', 'slope'], crop: [60, 500, 256] },
    { name: 'roche-lime', file: 'rock/lime.jpg', size: [2432, 464], height: 'rock/lime_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [600, 40, 384] },
    { name: 'roche-gran', file: 'rock/gran.jpg', size: [1792, 544], height: 'rock/gran_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [600, 40, 384] },
    { name: 'roche-schi', file: 'rock/schi.jpg', size: [1536, 640], height: 'rock/schi_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [600, 40, 384] },
    { name: 'roche-wall', file: 'rock/wall.jpg', size: [1536, 336], height: 'rock/wall_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [600, 20, 300] },
  ];
  for (const s of list) {
    if (args[0] && !s.name.match(args[0])) continue;
    try {
      const r = await page.evaluate((x) => window.judge(x), s);
      save(`/tmp/claude-0/s/259764356174/scratchpad/look/out/card-q-${s.name}.png`, r.img);
      console.log(JSON.stringify(r.out));
    } catch (e) { console.log(s.name, 'FAIL', e.message.slice(0, 600)); }
  }
};
