// The opening of the application: its film, its music and a few words, the first time it opens
// (or the first time after an update that brings the film, if it was never seen). It goes round
// until the rider goes in.
import { state } from '../state.js';
import { calm, film } from './loadfilm.js';

export const unseen = () => !state.settings.filmSeen;
const seen = () => {
  if (state.settings.filmSeen) return;
  state.settings.filmSeen = true;
  void state.save();
};

/** asked: from the settings. Resolves when the rider goes in. */
export function intro(asked = false) {
  const el = document.createElement('div'), shell = document.getElementById('shell');
  el.className = 'load-screen intro';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Présentation de CycloSim 3D');
  el.innerHTML = `<div class="in-text"><h1>CycloSim 3D</h1>
    <p>Roulez chez vous sur les routes que vous aimez. Votre home trainer durcit dans les montées, le paysage suit le vrai relief, et chaque sortie compte dans votre progression.</p>
    <div class="row gap"><button class="btn primary">Passer</button></div></div>`;
  document.body.append(el);
  const go = el.querySelector('button.primary'), late = setTimeout(() => (go.textContent = 'Commencer'), 11800);
  let stop = film(el, asked ? 'asked' : true);
  if (!asked && calm()) {
    const see = Object.assign(document.createElement('button'), { className: 'btn in-see', textContent: 'Voir le film' });
    see.onclick = () => {
      stop = film(el, 'asked');
      see.remove();
      go.focus({ preventScroll: true });
    };
    go.after(see);
  }
  shell.inert = true;
  go.focus({ preventScroll: true });
  return new Promise((done) => {
    const leave = () => {
      if (el.classList.contains('gone')) return;
      window.removeEventListener('keydown', key, true);
      clearTimeout(late);
      seen();
      shell.inert = false;
      stop.hush();
      el.classList.add('gone');
      setTimeout(() => {
        stop();
        el.remove();
      }, 900);
      done();
    };
    const key = (e) => {
      if (e.key === 'Escape') leave();
      else if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab') return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    go.onclick = leave;
  });
}
