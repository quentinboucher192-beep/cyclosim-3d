// What the rider sees while a ride or a replay is being prepared: a card
// (loadcard.js) and a short film (filmbeside.js).
import { loadCard } from './loadcard.js';
import { loadingFilm } from './filmbeside.js';

export function loadingScreen(host, title, onCancel) {
  const el = document.createElement('div');
  el.className = 'load-screen';
  const card = loadCard(el, title, () => {
    film.back();
    onCancel && onCancel();
  });
  host.appendChild(el);
  const film = loadingFilm(el, title, card);
  const onKey = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.modal-back')) return;
    e.stopPropagation();
    card.back();
  };
  window.addEventListener('keydown', onKey, true);
  return {
    get stopped() {
      return card.stopped;
    },
    // k: 0 to 1
    show(k, text) {
      if (card.stopped) return;
      card.show(k, text);
      film.show();
    },
    // A part of the bar: k from 0 to 1 there goes from a to b here.
    part(a, b) {
      return (k, text) => this.show(a + (b - a) * k, text);
    },
    // Until what was shown is on the screen (before a long piece of work).
    painted() {
      return new Promise((res) => {
        const t = setTimeout(res, 120);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(t);
            res();
          })
        );
      });
    },
    close() {
      card.off();
      window.removeEventListener('keydown', onKey, true);
      el.classList.add('gone');
      film.leave(() => el.remove());
    },
  };
}
