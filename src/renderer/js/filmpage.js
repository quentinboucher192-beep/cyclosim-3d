// The page of the film's own process (src/main/film.js): the loading screen again, over the one of
// the application, with the same film, music and card. What happens is told from there.
import { state } from './state.js';
import { toast } from './ui/dom.js';
import { film } from './ui/loadfilm.js';
import { FILMS } from './ui/films.js';
import { loadCard } from './ui/loadcard.js';

const { on, tell, news } = window.cycloFilm, el = document.querySelector('.load-screen');
let card = null, stop = null;

// The loudspeaker chosen by the rider: its number is not the same in this process, its name is
async function speaker(name) {
  if (!name) return;
  const d = (await navigator.mediaDevices.enumerateDevices()).find((x) => x.kind === 'audiooutput' && x.label === name);
  if (d) state.settings.voice = { ...state.settings.voice, out: d.deviceId };
}

// What reached the screen: how many pictures, the longest stop (ms), those of more than 100 ms.
// It goes with the report of the ride (perf/session.js). en_cours: how long since the last picture
// (ms), pause, tampon: why, when it stands still.
function count(v) {
  const c = { images: 0, perdues: 0, arret_ms: 0, arrets: 0, duree_s: 0 };
  let from = 0, last = 0, base = 0;
  const seen = (t, m) => {
    if (!from) [from, base] = [t, m.presentedFrames - 1];
    else {
      const d = t - last;
      c.arret_ms = Math.max(c.arret_ms, Math.round(d));
      if (d > 100) c.arrets++;
    }
    last = t;
    c.images = m.presentedFrames - base;
    c.duree_s = +((t - from) / 1000).toFixed(1);
    v.requestVideoFrameCallback(seen);
  };
  v.requestVideoFrameCallback(seen);
  setInterval(() => {
    if (!from || !v.isConnected) return;
    c.perdues = v.getVideoPlaybackQuality().droppedVideoFrames;
    news('seen', { film: { ...c, en_cours: Math.round(performance.now() - last), pause: v.paused, tampon: v.readyState } });
  }, 1000);
}

on('open', async (o) => {
  const { graphics, music } = state.settings;
  graphics.filmMusic = o.music;
  state.settings.filmSeen = true; // (kept by the application)
  Object.assign(music, { enabled: o.sound, volume: o.volume });
  card = loadCard(el, o.title, () => {
    if (stop) stop.hush();
    news('cancel');
  });
  card.show(o.k, o.text);
  requestAnimationFrame(() => requestAnimationFrame(() => tell('drawn')));
  await speaker(o.out).catch(() => {});
  stop = film(el, 'asked', FILMS.find((f) => f.id === o.film));
  const v = el.querySelector('video');
  v.addEventListener('playing', () => news('playing'), { once: true });
  count(v);
});
on('say', (o) => {
  if (o.toast) toast(o.toast, o.type, 7000);
  else if (o.back) card.back();
  else card.show(o.k, o.text);
});
on('back', () => card && card.back()); // (Escape, before the page of the application had the time to see it)
on('leave', () => stop && stop.hush());
// (a click here is a click on the application: it comes before the other windows)
window.addEventListener('pointerdown', () => tell('front'));
tell('ready');
