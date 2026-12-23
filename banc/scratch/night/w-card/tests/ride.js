// (area card) a replay read at x4 or x8, drawn as the replay screen does it (its dt is never more than 0.1 s, and the
// landscape gets three times that at most): what is on the screen at some moments, against the same moments with the
// whole landscape drawn at each picture.
import '../../../look/bench.js';
const wait = () => new Promise((r) => setTimeout(r, 0));
const small = document.createElement('canvas'), g = small.getContext('2d', { willReadFrequently: true });
const kept = {};
window.ride = async ({ name, from, v = 9, speed = 4, times, n, turns = 3, scale = 0.6, cam = 'chase', keep, set, ref = null, light = 0 }) => {
  const W = window.W, two = W.two, C = W.canvas, t0 = performance.now();
  if (globalThis.SET) Object.assign(globalThis.SET, set);
  W.whole(false);
  two.turns = turns;
  W.pipe.setSize(C.width, C.height, scale);
  W.lighten(light);
  W.setCameraMode(cam);
  let s = from;
  W.setState(s, v, 88, 230, 150);
  W.time = 100;
  W.snap();
  W.update(0.0001, { sync: true });
  small.width = C.width >> 2;
  small.height = C.height >> 2;
  g.imageSmoothingQuality = 'high';
  const imgs = [], how = [], pix = [], err = [];
  let goes = 0;
  const part = W.pipe.part;
  W.pipe.part = function (...a) { goes++; return part.apply(this, a); };
  for (let i = 0; i < n; i++) {
    const dt = Math.min(0.1, times[i % times.length] / 1000);
    s += v * speed * dt;
    W.setState(s, v, 88, 230, 150);
    W.update(dt * Math.min(speed, 3), { ride: dt * speed });
    goes = 0;
    W.render();
    how.push(`${goes}/${two.goes.length}${two.fast ? 'f' : ''}`);
    if (keep.includes(i)) {
      imgs.push(C.toDataURL('image/jpeg', 0.92));
      g.drawImage(C, 0, 0, small.width, small.height);
      pix.push(g.getImageData(0, 0, small.width, small.height).data);
    }
    await wait();
  }
  W.pipe.part = part;
  kept[name] = pix;
  // how far from the same moment drawn whole: on average, and the share of the screen that is not the same thing
  // (squares of 4 pixels), above and in the lowest third
  if (ref && kept[ref]) pix.forEach((p, k) => {
    const q = kept[ref][k], w = small.width, h = small.height;
    const o = [0, 0, 0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, d = (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3, low = y > (h * 2) / 3 ? 1 : 0;
      o[0] += d;
      o[1 + low * 2]++;
      if (d > 22) o[2 + low * 2]++;
    }
    err.push([+(o[0] / (w * h)).toFixed(2), +((100 * o[2]) / o[1]).toFixed(2), +((100 * o[4]) / o[3]).toFixed(2)]);
  });
  return { imgs, how: how.join(' '), err, ms: Math.round(performance.now() - t0), gl: W.renderer.getContext().getError() };
};
window.ready5 = true;
