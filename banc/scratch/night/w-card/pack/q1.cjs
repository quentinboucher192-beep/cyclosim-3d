module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.ready2);
  const wall = (n, crop = [64, 64, 256]) => ({ name: 'mur-' + n, file: `walls/${n}.webp`, size: [768, 768], kind: 'four', hows: ['both', 'normal'], way: 'wall', layer: n, crop });
  const list = [
    wall('crepi'), wall('pierre'), wall('brique'), wall('canal'), wall('ardoise'), wall('planchesv'), wall('lisse'),
    { name: 'pieces-a', file: 'walls/pieces-a.webp', size: [1024, 1024], kind: 'four', hows: ['both', 'normal'], way: 'wall', layer: 'lisse', crop: [0, 0, 384] },
    { name: 'pieces-e', file: 'walls/pieces-e.webp', size: [1024, 1024], kind: 'four', hows: ['both', 'normal'], way: 'wall', layer: 'lisse', crop: [0, 0, 384] },
    { name: 'dalles', file: 'street/walk_c.jpg', size: [1024, 1024], from: [0, 0, 1024, 1024], height: 'street/walk_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [100, 100, 256] },
    { name: 'paves', file: 'street/walk_c.jpg', size: [1024, 1024], from: [0, 1024, 1024, 1024], height: 'street/walk_h.jpg', srgb: true, hows: ['both'], way: ['rgb', 'alpha'], crop: [100, 100, 256] },
    { name: 'fer', file: 'rooms/cut.webp', size: [512, 256], from: [0, 0, 512, 256], kind: 'side', srgb: true, hows: ['both'], way: ['rgb', 'cut'], crop: [0, 0, 256] },
    { name: 'fleurs', file: 'rooms/cut.webp', size: [512, 256], from: [0, 1792, 512, 256], kind: 'side', srgb: true, hows: ['both'], way: ['rgb', 'cut'], crop: [0, 0, 256] },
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
