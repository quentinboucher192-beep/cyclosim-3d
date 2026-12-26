// The picture of a ride as the rider sees it (landscape one picture in three, half the size, pictures that
// complete one another), before and after, in the same page: the same place, the same wind.
import './c2.js';
import * as THREE from 'three';
const CUT = 'bt = clamp(1.0 - (1.0 - top1) / up1, 0.0, 1.0);';
let turn = 0;
const vary = ({ whole, three }) => {
  const W = window.W, k = ++turn, seen = new Set(), used = [0, 0];
  W.scene.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m || seen.has(m) || !m.isMaterial) continue;
      seen.add(m);
      const u = m.userData;
      if (!u.first) u.first = { f: m.onBeforeCompile, k: m.customProgramCacheKey };
      const { f, k: key } = u.first;
      if (!/cloudsvblade/.test(String(key.call(m)))) continue;
      m.onBeforeCompile = function (sh, r) {
        f.call(m, sh, r);
        if (whole && sh.vertexShader.includes(CUT)) { sh.vertexShader = sh.vertexShader.replace(CUT, ''); used[0]++; }
        const c = THREE.ShaderChunk.shadowmap_pars_fragment, i = c.indexOf('#ifdef ON_GRASS', c.indexOf('uFine.w > 0.5'));
        if (three && i > 0) { sh.fragmentShader = sh.fragmentShader.replace('#include <shadowmap_pars_fragment>', () => c.slice(0, i) + '#ifdef ON_NO_GRASS' + c.slice(i + 15)); used[1]++; }
      };
      m.customProgramCacheKey = function () { return key.call(m) + '|v' + k; };
      m.needsUpdate = true;
    }
  });
  if (W.meadow) for (const m of W.meadow.maps) m.at = null;
  return used;
};
window.cost = async (spec) => {
  const pics = [], used = [], W = window.W, s0 = W.s, t0 = W.time ?? 0;
  const base = { turns: spec.turns, scale: spec.size, light: spec.light, fps: 30, speed: 7, log: false, img: true, cam: typeof spec.cam === 'string' ? spec.cam : 'chase', sync: true };
  await window.ride({ ...base, at: s0, frames: 3 });
  for (const v of [{ whole: 1, three: 1 }, { whole: 1, three: 1 }, { whole: 0, three: 1 }, { whole: 0, three: 0 }]) {
    used.push(vary(v));
    W.time = t0;
    await window.ride({ ...base, at: s0, frames: 1 });
    W.time = t0;
    pics.push((await window.ride({ ...base, at: s0, frames: 24 })).img);
    pics.push((await window.ride({ ...base, at: null, frames: 3 })).img);
  }
  return { pics, used };
};
