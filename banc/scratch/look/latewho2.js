import './warmcast.js';
import * as THREE from 'three';
const look = window.look, go = window.go, seen = {}, said = [];
THREE.Object3D.prototype.onBeforeShadow = function (r, o, cam, scam, geo, mat) {
  if (o.layers.mask !== 512) return;
  const m = [].concat(o.material)[0], k = [o.isInstancedMesh ? 'inst' : 'one', 'map ' + !!m.map, 'depth ' + (mat.type), 'cast ' + o.castShadow, String(m.customProgramCacheKey()).slice(0, 24).replace(/\s+/g, ' ')].join(' | ');
  seen[k] = (seen[k] || 0) + 1;
};
window.look = async (o) => {
  const log = await look(o), W = window.W;
  said.push('auto ' + W.renderer.shadowMap.autoUpdate + ' two ' + !!(W.two && W.two.on) + ' kept ' + W.kept.children.length);
  for (const [k, n] of Object.entries(seen)) said.push('shadow of a sample ×' + n + ' ' + k);
  return log;
};
window.go = async (d, c) => {
  const r = await go(d, c);
  r.fresh.push(...said.splice(0).map((x) => '   casts say ' + x));
  return r;
};
