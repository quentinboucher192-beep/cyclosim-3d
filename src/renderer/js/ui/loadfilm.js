// The short film behind the loading screen (which one: films.js). It is only played, by the
// video chip of the computer, never computed: the loading must not wait for it. Where it
// cannot run smoothly (3D without the card, too many pictures lost), it goes away and
// the plain screen stays.
import { state } from '../state.js';
import { icon } from './icons.js';
import { reel, LEAD, KIND as CODEC } from './reel.js';
import { draw, FILMS, kept } from './films.js';
import { FilmScore, chosen, wanted } from '../audio/filmscore.js';

// Read by the processor, it takes a second or two from the loading: only shown where the
// graphics chip reads it. (« smooth » is not looked at: Chromium answers it from the pictures lost
// in earlier films, kept on the disk. One busy loading, and it says no for ever.)
const KIND = { type: 'media-source', video: { contentType: CODEC, width: 1920, height: 1080, bitrate: 1e7, framerate: 24 } };
export const chip = async () => {
  try {
    const r = await navigator.mediaCapabilities.decodingInfo(KIND);
    return r.supported && r.powerEfficient;
  } catch {
    return false;
  }
};
// Windows was asked for fewer animations: the film waits to be asked for (ticked in the settings,
// or « Voir le film » at the opening)
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches && state.settings.graphics.film !== true;

/** A film may be shown while something loads */
export const allowed = () => {
  const g = state.settings.graphics;
  return g.film !== false && !g.softwareGL && FILMS.some(kept) && !calm();
};

/** el: the loading screen; always: nothing is being loaded (the opening), any computer may read
 * it ('asked': by the rider); one: this film, else the first at the opening, one drawn when loading. Returns what stops it and gives its memory back (.hush(): the music
 * dies away, the film still plays). */
export function film(el, always = false, one = null) {
  if (always ? always !== 'asked' && calm() : !allowed()) return Object.assign(() => {}, { hush() {} });
  const v = document.createElement('video'), which = one || (always ? FILMS[0] : draw());
  Object.assign(v, { className: 'load-film', muted: true, playsInline: true, disablePictureInPicture: true });
  v.setAttribute('aria-hidden', 'true');
  let watch = 0, over = false, unreel = null;
  // Its music, and a button to have it or not
  const score = wanted() ? new FilmScore(which, () => (over || v.paused || v.seeking ? null : Math.max(0, v.currentTime - LEAD))) : null, key = document.createElement('button');
  if (score) window.__cycloFilm = score;
  const face = () => {
    const on = chosen(), text = on ? 'Couper la musique du film' : 'Mettre la musique du film';
    key.innerHTML = icon(on ? 'volume' : 'mute');
    key.title = text;
    key.setAttribute('aria-label', text);
  };
  key.className = 'btn ghost sm load-sound';
  key.onclick = () => {
    state.settings.graphics.filmMusic = !chosen();
    state.save();
    face();
    if (chosen()) void score.start();
    else score.hush(0.25);
  };
  const stop = () => {
    if (over) return;
    over = true;
    clearInterval(watch);
    if (score) score.end(0.3);
    if (window.__cycloFilm === score) window.__cycloFilm = null;
    key.remove();
    v.pause();
    if (unreel) unreel();
    v.removeAttribute('src');
    v.load(); // (the decoder and its pictures are given back now, not when the page feels like it)
    v.remove();
  };
  const leave = () => {
    if (score) score.end(0.6);
    el.classList.remove('has-film');
    setTimeout(stop, 500);
  };
  v.addEventListener('error', () => !over && v.loop && leave());
  v.addEventListener(
    'playing',
    () => {
      el.classList.add('has-film');
      if (!state.settings.filmSeen) {
        state.settings.filmSeen = true; // (not shown at the opening any more)
        void state.save();
      }
      if (!score) return;
      face();
      el.append(key);
      if (chosen()) void score.start();
    },
    { once: true }
  );
  // Every two seconds: more than six pictures in ten lost, twice in a row: not this time (the next
  // loading tries again)
  let last = null, bad = 0;
  watch = setInterval(() => {
    const q = v.getVideoPlaybackQuality(), n = last ? q.totalVideoFrames - last.totalVideoFrames : 0, lost = last ? q.droppedVideoFrames - last.droppedVideoFrames : 0;
    last = q;
    if (n < 12) return;
    bad = lost > n * 0.6 ? bad + 1 : 0;
    if (bad < 2) return;
    clearInterval(watch);
    leave();
  }, 2000);
  el.prepend(v);
  (always ? Promise.resolve(true) : chip()).then((yes) => {
    if (over) return;
    if (!yes) return stop();
    const go = () => {
      if (over) return;
      reel(v, which)
        .then((end) => {
          if (over) end();
          else unreel = end;
        })
        .catch((e) => {
          console.warn('film', e);
          if (!over) Object.assign(v, { src: `assets/film/${which.video}`, loop: true });
        })
        .then(() => !over && v.play())
        .catch(() => {});
    };
    // (the music is there in a moment: both start together. It is not waited for longer)
    if (score && chosen()) Promise.race([score.ready(), new Promise((r) => setTimeout(r, 700))]).then(go);
    else go();
  });
  return Object.assign(stop, { hush: () => score && score.end(0.9) });
}
