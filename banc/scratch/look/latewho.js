import './warmcast.js';
const look = window.look, go = window.go;
const tell = (o, m) => {
  let up = o, names = [];
  while (up && names.length < 6) { names.push((up.name || up.type) + '/' + up.layers.mask); up = up.parent; }
  return [o.isInstancedMesh ? 'inst ' + o.count : '', m.type, 'map ' + !!m.map, 'of ' + ([].concat(o.material)[0] || {}).type, 'key ' + String([].concat(o.material)[0].customProgramCacheKey && [].concat(o.material)[0].customProgramCacheKey()).slice(0, 30), 'cast ' + o.castShadow, names.join(' < ')].join(' | ');
};
const said = [];
window.look = async (o) => {
  const log = await look(o), W = window.W, R = W.renderer, old = R.renderBufferDirect.bind(R);
  for (const c of W.kept.children) c.traverse((x) => { if (x.isMesh && x.castShadow) said.push('kept: ' + tell(x, x.material)); });
  W.scene.traverse((x) => { if (x.isMesh && x.castShadow && !x.customDepthMaterial && !x.isInstancedMesh && [].concat(x.material).some((m) => m.map)) said.push('scene with a map: ' + tell(x, [].concat(x.material)[0])); });
  R.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    const n = R.info.programs.length;
    old(camera, scene, geometry, material, object, group);
    if (R.info.programs.length > n) said.push('LATE BY: ' + tell(object, material));
  };
  return log;
};
window.go = async (d, c) => {
  const r = await go(d, c);
  r.fresh.push(...said.splice(0).map((x) => '   casts say ' + x));
  return r;
};
