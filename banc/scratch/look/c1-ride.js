// The picture of a ride as the rider sees it (landscape one picture in three, half the size, pictures that complete one another).
import './c2.js';
window.cost = async (spec) => {
  const o = [], base = { turns: spec.turns, scale: spec.size, light: spec.light, fps: 30, speed: 7, log: false, img: true, cam: typeof spec.cam === 'string' ? spec.cam : 'chase', at: spec.at ?? null, sync: true };
  const a = await window.ride({ ...base, frames: 24 }); o.push(a.img);
  const b = await window.ride({ ...base, at: null, frames: 1 }); o.push(b.img);
  return { pics: o };
};
