// bench.js, with the films
import './bench.js';
import { Film } from 'proj/world/film.js';
let F = null;
// One picture of a film, as the video gets it (its bytes read back as colours).
window.filmed = async ({ fx, game, draws = 4, w = 1280, h = 720, speed = 10, cam = 'chase' }) => {
  const W = window.W;
  W.setEffects(fx);
  W.setCameraMode(cam);
  if (!F) F = new Film(W, { w, h, draws: game ? 1 : draws, game: game && !!W.two });
  if (game) W.two.turns = 2;
  const s0 = window.__f0 ?? (window.__f0 = W.s), n = game ? 9 : 2;
  for (let i = 0; i < n; i++) {
    await F.go({ s: s0 + ((i - n) * speed) / 30, speed, cadence: 85, power: 220 }, { dt: i ? 1 / 30 : 0, jump: !i });
    if (!(await F.picture(i ? 1 / 30 : null))) return { err: 'given up' };
  }
  await F._drawn();
  const d = await F.bytes(), c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d'), I = x.createImageData(w, h), o = I.data;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const y = (d[j * w + i] - 16) * 1.164, k = w * h + (j >> 1) * w + (i & ~1), u = d[k] - 128, v = d[k + 1] - 128, a = (j * w + i) * 4;
    o[a] = y + 1.793 * v; o[a + 1] = y - 0.213 * u - 0.533 * v; o[a + 2] = y + 2.112 * u; o[a + 3] = 255;
  }
  x.putImageData(I, 0, 0);
  return { img: c.toDataURL('image/jpeg', 0.93), err: W.renderer.getContext().getError(), said: { shows: W.pipe.more.shows, there: W.pipe.more.there, game: F.game, samples: W.pipe.scene.samples } };
};
window.filmGone = () => { F = null; window.__f0 = undefined; };
