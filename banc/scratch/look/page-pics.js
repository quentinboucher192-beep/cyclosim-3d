import { preloadGround } from 'proj/world/ground.js';
import { setPhotoLevel, photoLevel } from 'proj/world/photomats.js';
window.pics = async (quality) => {
  const long = [], ob = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration))));
  ob.observe({ type: 'longtask', buffered: true });
  setPhotoLevel(quality);
  let busy = 0, stop = false, last = performance.now(), worst = 0;
  const beat = new MessageChannel();
  beat.port1.onmessage = () => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; if (!stop) setTimeout(() => beat.port2.postMessage(0)); };
  beat.port2.postMessage(0);
  const t = performance.now();
  await preloadGround(quality);
  const ground = Math.round(performance.now() - t);
  stop = true;
  return { ground, worst: Math.round(worst), long: long.sort((a, b) => b - a).slice(0, 8), level: photoLevel() };
};
