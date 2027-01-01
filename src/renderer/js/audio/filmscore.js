// The music of a loading film (ui/films.js): written for it, its beats fall on the
// strokes of the legs and on the cuts. It lasts two passes of the film and goes round for as long
// as the loading does. It goes out where the music of the rides does (same volume, same
// device), and gives way to a track that already plays.
import { state } from '../state.js';
import { getMusic } from './player.js';
import { pass } from '../ui/reel.js';

// The first time has a true start; from again + two passes it goes back to again, where the last
// notes of the end have died away: no seam

export const wanted = () => state.settings.music.enabled !== false && state.settings.music.volume > 0;
export const chosen = () => state.settings.graphics.filmMusic !== false;

export class FilmScore {
  // film: one of films.js; at(): where it is (s), or null when it does not play
  constructor(film, at) {
    this.film = film;
    this.at = at;
    this.on = false;
  }
  // Ready to be heard at once (read beside the film, never waited for)
  ready() {
    return (this.reading ||= this.film
      .music()
      .then(({ default: b }) => new OfflineAudioContext(2, 1, 48000).decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)))
      .catch((e) => (console.warn('film music', e), null)));
  }
  async start() {
    if (this.on || this.over) return;
    this.on = true;
    const turn = (this.turn = (this.turn || 0) + 1), buffer = await this.ready(), music = getMusic();
    const free = () => buffer && this.on && !this.over && turn === this.turn && !music.playing && this.at() !== null, no = () => void (turn === this.turn && (this.on = false));
    if (!free()) return no();
    // The clock of the sound stands at 0 until the device is awake (a Bluetooth headset: seconds),
    // and the film goes on meanwhile: where it is, is read once the clock runs
    const ctx = music._ensureCtx(), c0 = ctx.currentTime, p0 = performance.now();
    while (ctx.currentTime === c0) {
      if (performance.now() - p0 > 10000) return no();
      await new Promise((r) => setTimeout(r, 20));
    }
    if (!free()) return no();
    const AGAIN = this.film.again, ROUND = 2 * pass(this.film), s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + 0.03;
    // (what is heard now left the computer a little earlier)
    let from = this.at() + 0.03 + (ctx.outputLatency || ctx.baseLatency || 0);
    const late = from > 0.4, first = from < ROUND;
    from %= ROUND;
    if (!first && from < AGAIN) from += ROUND; // (the end still rings)
    Object.assign(s, { buffer, loop: true, loopStart: AGAIN, loopEnd: AGAIN + ROUND });
    g.gain.setValueAtTime(late ? 0 : 1, t);
    if (late) g.gain.linearRampToValueAtTime(1, t + 0.5);
    s.connect(g).connect(music.master);
    s.start(t, from);
    const q = (this.live = { s, g, ctx, from: t - from });
    // (a device that stumbles as it starts: put back in its place)
    setTimeout(() => {
      if (this.live !== q || this.at() === null || (this.again = (this.again || 0) + 1) > 3) return;
      if (Math.abs(this.apart() - (ctx.outputLatency || ctx.baseLatency || 0)) < 0.15) return;
      this.hush(0.2);
      void this.start();
    }, 1500);
  }
  // It dies away in `s` seconds; it may be started again
  hush(s = 0.9) {
    this.on = false;
    const q = this.live;
    if (!q) return;
    this.live = null;
    const t = q.ctx.currentTime;
    q.g.gain.cancelScheduledValues(t);
    q.g.gain.setValueAtTime(q.g.gain.value, t);
    q.g.gain.linearRampToValueAtTime(0, t + s);
    q.s.stop(t + s + 0.05);
    q.s.onended = () => (q.s.disconnect(), q.g.disconnect());
  }
  end(s) {
    this.over = true;
    this.hush(s);
    this.reading = null;
  }
  // How far the music is from the film (s), for the tests
  apart() {
    const q = this.live;
    if (!q) return null;
    const FILM = pass(this.film), d = (((q.ctx.currentTime - q.from - this.at()) % FILM) + FILM) % FILM;
    return d > FILM / 2 ? d - FILM : d;
  }
}
