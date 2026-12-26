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
// (one place, the wind held still: what differs is the change, and the grain from one picture to the next)
window.cost = async (spec) => {
  const pics = [], used = [], W = window.W;
  const base = { turns: 1, scale: spec.size, light: spec.light, fps: 30, speed: 0, log: false, cam: typeof spec.cam === 'string' ? spec.cam : 'chase', sync: true };
  const still = W.update.bind(W);
  await window.ride({ ...base, frames: 30 });
  const t0 = W.time;
  W.update = (dt, o) => { W.time = t0 - 1e-4; return still(1e-4, o); };
  const w = W.canvas.width, h = W.canvas.height, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  c.width = w; c.height = h;
  const load = async (src) => { const im = new Image(); im.src = src; await im.decode(); g.drawImage(im, 0, 0); return g.getImageData(0, 0, w, h).data; };
  for (const v of [{ whole: 1, three: 1 }, { whole: 1, three: 1 }, { whole: 0, three: 1 }, { whole: 0, three: 0 }]) {
    const u = vary(v);
    W.pipe.temporal.n = 0; // (the same grain for all)
    await window.ride({ ...base, frames: 10 });
    const sum = new Uint32Array(w * h * 4);
    let last = null, grain = 0, img = '';
    for (let n = 0; n < 8; n++) {
      img = (await window.ride({ ...base, frames: 1, img: true })).img;
      const d = await load(img);
      let s = 0;
      for (let k = 0; k < d.length; k++) { sum[k] += d[k]; if (last) s += Math.abs(d[k] - last[k]); }
      if (last) grain += s / (w * h * 3) / 7;
      last = d;
    }
    const o = g.createImageData(w, h);
    for (let k = 0; k < sum.length; k++) o.data[k] = Math.round(sum[k] / 8);
    g.putImageData(o, 0, 0);
    used.push([...u, +grain.toFixed(3)]);
    pics.push(c.toDataURL('image/png'), img);
  }
  return { pics, used };
};
