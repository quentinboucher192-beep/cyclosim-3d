import { preloadGround } from 'proj/world/ground.js';
import { setPhotoLevel, photoLevel } from 'proj/world/photomats.js';
import { preloadTrees } from 'proj/world/trees3d.js';
window.pics = async (quality) => {
  setPhotoLevel(quality);
  let stop = false, last = performance.now(), worst = 0;
  const beat = new MessageChannel();
  beat.port1.onmessage = () => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; if (!stop) setTimeout(() => beat.port2.postMessage(0)); };
  beat.port2.postMessage(0);
  const t0 = performance.now();
  await preloadTrees();
  const t = performance.now(), one = Math.round(worst);
  worst = 0;
  await preloadGround(quality);
  const ground = Math.round(performance.now() - t);
  stop = true;
  return { trees: Math.round(t - t0), worstTrees: one, ground, worstGround: Math.round(worst), level: photoLevel().ground };
};
