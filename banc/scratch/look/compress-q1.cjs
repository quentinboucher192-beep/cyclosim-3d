module.exports = async ({ page, save, args }) => {
  await page.waitForFunction(() => window.quality);
  const g = '/assets/materials/ground/', m = '/assets/materials/';
  const list = [
    { name: 'plaster', col: m + 'painted_plaster_wall_col.jpg', srgb: true, how: 'photo', crop: [300, 300, 96] },
    { name: 'plaster', col: m + 'painted_plaster_wall_col.jpg', srgb: true, how: 'colour', crop: [300, 300, 96] },
    { name: 'plasterN', col: m + 'painted_plaster_wall_nrm.jpg', how: 'normal', crop: [300, 300, 96] },
    { name: 'stoneN', col: m + 'old_stone_wall_nrm.jpg', how: 'normal', crop: [300, 300, 96] },
    { name: 'rock', col: g + 'rock_face_03_c.jpg', height: g + 'rock_face_03_n.jpg', srgb: true, how: 'both', alpha: true, crop: [300, 300, 96] },
    { name: 'grass', col: g + 'forrest_ground_01_c.jpg', height: g + 'forrest_ground_01_n.jpg', srgb: true, how: 'both', alpha: true, crop: [300, 300, 96] },
    { name: 'grassP', col: g + 'forrest_ground_01_c.jpg', srgb: true, how: 'photo', crop: [300, 300, 96] },
    { name: 'gravel', col: g + 'rocky_trail_c.jpg', height: g + 'rocky_trail_n.jpg', srgb: true, how: 'both', alpha: true, crop: [300, 300, 96] },
    { name: 'four', col: m + 'painted_plaster_wall_col.jpg', pairs: ['leafy_grass', 'forest_leaves_02', 'farm_soil', 'mossy_rock'].map((x) => m + x + '_col.jpg'), how: 'both', alpha: true, crop: [300, 300, 96] },
    { name: 'pair5', col: g + 'rock_face_03_n.jpg', how: 'pair' },
    { name: 'pair7', col: g + 'rock_face_03_n.jpg', how: 'colour' },
  ];
  for (const s of list) {
    if (args[0] && !s.name.match(args[0])) continue;
    const r = await page.evaluate((x) => window.quality(x), s);
    (r.img || []).forEach((u, i) => save(`${s.name}-${s.how}-${i}.png`, u));
    delete r.img;
    console.log(JSON.stringify(r));
  }
};
