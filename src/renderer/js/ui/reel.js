// A film that goes round without a seam: its passes are laid end to end in the player, a few of
// them ahead. (loop = true goes back to the start by a search in the file, asked for by the page:
// the picture stands still meanwhile, for as long as the page is busy, and a loading keeps it busy.)
import { api } from '../api.js';

export const pass = (film) => film.frames / 24; // (s) one time through
// The first picture comes one picture later than 0 (what is decoded before 0 would be thrown away,
// and the first second with it)
export const LEAD = 1 / 24;
export const KIND = 'video/mp4; codecs="avc1.640029"';

/** v: the video element; film: one of films.js. Resolves to what gives everything back; rejects where it cannot be done. */
export async function reel(v, film) {
  const FILM = pass(film), bytes = await api.film(film.video), ms = new window.MediaSource(), url = URL.createObjectURL(ms);
  let n = 0, over = false, sb = null;
  const more = () => {
    if (over || !sb || sb.updating || ms.readyState !== 'open') return;
    const t = v.currentTime;
    try {
      if (n * FILM - t < 2.5 * FILM) {
        sb.timestampOffset = n * FILM;
        sb.appendBuffer(bytes);
        n++;
      } else if (sb.buffered.length && t - sb.buffered.start(0) > FILM) sb.remove(0, t - 4); // (what has been seen)
    } catch (e) {
      if (e.name !== 'QuotaExceededError') throw e;
      if (t > 5) sb.remove(0, t - 4);
    }
  };
  const end = () => {
    over = true;
    v.removeEventListener('timeupdate', more);
    URL.revokeObjectURL(url);
  };
  v.addEventListener('timeupdate', more);
  try {
    await new Promise((res, rej) => {
      ms.addEventListener(
        'sourceopen',
        () => {
          try {
            sb = ms.addSourceBuffer(KIND);
            sb.addEventListener('updateend', () => (res(), more()));
            sb.addEventListener('error', () => rej(new Error('film refused')));
            more();
          } catch (e) {
            rej(e);
          }
        },
        { once: true }
      );
      v.src = url;
      setTimeout(() => rej(new Error('film: no answer')), 8000);
    });
  } catch (e) {
    end();
    throw e;
  }
  return end;
}
