import './warm-feux.js';
const go = window.go;
// besides: who casts a shadow with the ordinary depth material of three
window.go = async (d, cams) => {
  const r = await go(d, cams), W = window.W, by = {};
  W.scene.traverse((o) => {
    if (!o.isMesh || !o.castShadow || o.customDepthMaterial) return;
    let up = o.parent, names = [];
    while (up && names.length < 3) { names.push(up.name || up.type); up = up.parent; }
    for (const m of [].concat(o.material)) {
      const k = [o.type, o.isInstancedMesh ? 'inst' : '', o.name, 'side ' + m.side, m.type, m.name, (m.customProgramCacheKey && m.customProgramCacheKey().slice(0, 40)) || '', names.join('<'), 'lay ' + o.layers.mask].join(' ');
      by[k] = (by[k] || 0) + 1;
    }
  });
  if (r.fresh.length || !window.told) r.fresh.push(...W.renderer.info.programs.filter((p) => /depth/.test(p.cacheKey.split(',')[0]) || p.name === 'MeshDepthMaterial').map((p) => '   casts depth: used ' + p.usedTimes + ' ' + p.cacheKey.replace(/\s+/g, ' ').slice(0, 520)));
  if (r.fresh.length || !window.told) { window.told = 1; r.fresh.push(...Object.entries(by).map(([k, n]) => '   casts ×' + n + ' ' + k)); }
  return r;
};
