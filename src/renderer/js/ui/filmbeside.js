// The film of a loading, in a process of its own (src/main/film.js): a window over this page, with
// the same card, that nothing done here can slow down. Until it is there the plain screen is seen.
// Where it cannot be, the film plays in the page (loadfilm.js), as at the opening.
import { api } from '../api.js';
import { state } from '../state.js';
import { draw } from './films.js';
import { film, allowed, chip } from './loadfilm.js';
import { chosen, wanted } from '../audio/filmscore.js';
import { getMusic } from '../audio/player.js';

let reads = null; // (what the computer answered: asked again, it would wait for a busy graphics card)
const reader = () => (reads ||= chip());
/** What the last film showed (images, longest stop…), for the report of the ride */
export let lastFilm = null;

/** A ride is being chosen: the process is started, the film will be there at once */
export function filmAhead() {
  if (!api.loadFilm || !allowed()) return;
  void reader().then((yes) => yes && api.loadFilm.ahead());
}

const speaker = async () => {
  const id = (state.settings.voice || {}).out;
  return id ? ((await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === 'audiooutput' && d.deviceId === id) || {}).label || '' : '';
};

/** el: the loading screen of the page; card: its card (loadcard.js) */
export function loadingFilm(el, title, card) {
  let here = null, up = false, over = false, told = '';
  const off = [], end = () => off.splice(0).forEach((f) => f());
  const inPage = (one) => !over && !card.stopped && (here = film(el, false, one));
  const show = () => {
    const { k, text } = card.now(), now = Math.round(k * 200) + text;
    if (!up || now === told) return;
    told = now;
    api.loadFilm.say({ k, text });
  };
  const down = () => {
    up = false;
    el.classList.remove('beside');
  };
  const start = async () => {
    lastFilm = null;
    const one = draw();
    if (!(await reader()) || over) return;
    const out = await speaker().catch(() => '');
    if (over) return;
    off.push(api.loadFilm.onNews((m) => {
      if (m.what === 'cancel') card.back();
      else if (m.what === 'gone') down();
      else if (m.what === 'seen') lastFilm = { ...m.film, a_part: true };
      else if (m.what === 'music') ((state.settings.graphics.filmMusic = m.on), void state.save());
      else if (m.what === 'playing' && !state.settings.filmSeen) ((state.settings.filmSeen = true), void state.save()); // (not shown at the opening any more)
    }));
    const how = await api.loadFilm.open({ title, film: one.id, ...card.now(), music: chosen(), sound: wanted() && !getMusic().playing, volume: state.settings.music.volume, out }).catch(() => 'no');
    if (over) return;
    if (how === 'no') return void inPage(one);
    if (how !== 'up') return;
    up = true;
    el.classList.add('beside'); // (nothing moves under it)
    if (card.stopped) api.loadFilm.say({ back: true });
    show();
    // A question to the rider is on this page: the film lets it be seen. A word: it is said there too
    let asked = false;
    const dialog = () => asked !== !!document.querySelector('.modal-back') && api.loadFilm.aside((asked = !asked));
    dialog();
    const look = new MutationObserver((list) => {
      dialog();
      for (const m of list) for (const t of m.addedNodes) if (t.classList && t.classList.contains('toast')) api.loadFilm.say({ toast: t.textContent, type: t.classList[1] });
    });
    look.observe(document.body, { childList: true, subtree: true });
    off.push(() => look.disconnect());
  };
  if (!allowed()) return { show() {}, back() {}, leave: (done) => setTimeout(done, 400) };
  if (api.loadFilm) void start();
  else inPage(null);
  return {
    show,
    back() {
      if (here) here.hush();
      if (up) api.loadFilm.say({ back: true });
    },
    // The 3D is ready: the film goes once it is on the screen underneath
    leave(done) {
      over = true;
      if (here) here.hush();
      if (!up) {
        end();
        if (api.loadFilm && !here) api.loadFilm.close();
        return void setTimeout(() => (here && here(), done()), 400);
      }
      let n = 0, gone = false;
      const go = () => {
        if (gone) return;
        gone = true;
        clearTimeout(late);
        end();
        api.loadFilm.close();
        done();
      };
      const late = setTimeout(go, 1500), next = () => (++n > 4 ? go() : requestAnimationFrame(next));
      next();
    },
  };
}
