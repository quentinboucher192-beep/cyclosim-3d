// The films of the loadings in the settings: a picture of each, ticked or not for the
// loadings, and any of them watched whole, with its music.
import { state } from '../state.js';
import { FILMS, kept } from './films.js';
import { film } from './loadfilm.js';
import { icon } from './icons.js';

const shot = (f) => `assets/film/${f.id}.jpg`;

/** The films over the whole window, from f on; arrows for the others, Escape or « Fermer » to leave */
export function watch(f) {
  const el = document.createElement('div'), shell = document.getElementById('shell'), from = document.activeElement;
  let i = FILMS.indexOf(f), stop = null;
  el.className = 'load-screen intro fl-watch';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Films des chargements');
  el.innerHTML = `<div class="fl-foot"><div><b id="flName"></b><small id="flText"></small></div><div class="row gap">
    <button class="btn" id="flPrev">${icon('prev', 16)} Précédent</button><button class="btn" id="flNext">Suivant ${icon('next', 16)}</button><button class="btn primary" id="flOut">Fermer</button></div></div>`;
  document.body.append(el);
  const $ = (s) => el.querySelector(s);
  const play = (to) => {
    i = (to + FILMS.length) % FILMS.length;
    if (stop) stop();
    el.classList.remove('has-film');
    $('#flName').textContent = FILMS[i].name;
    $('#flText').textContent = FILMS[i].text;
    stop = film(el, 'asked', FILMS[i]);
  };
  const out = () => {
    if (el.classList.contains('gone')) return;
    window.removeEventListener('keydown', key, true);
    shell.inert = false;
    stop.hush();
    el.classList.add('gone');
    setTimeout(() => {
      stop();
      el.remove();
    }, 900);
    if (from && from.isConnected) from.focus({ preventScroll: true });
  };
  const key = (e) => {
    if (e.key === 'Escape') out();
    else if (e.key === 'ArrowRight') play(i + 1);
    else if (e.key === 'ArrowLeft') play(i - 1);
    else if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Tab') return;
    e.stopPropagation();
  };
  $('#flPrev').onclick = () => play(i - 1);
  $('#flNext').onclick = () => play(i + 1);
  $('#flOut').onclick = out;
  $('#flPrev').hidden = $('#flNext').hidden = FILMS.length < 2;
  shell.inert = true;
  window.addEventListener('keydown', key, true);
  play(i);
  $('#flOut').focus({ preventScroll: true });
}

export function filmBox(el) {
  const g = state.settings.graphics;
  const count = () => {
    const n = FILMS.filter(kept).length;
    el.querySelector('#flCount').textContent = n ? `${n} sur ${FILMS.length} au hasard pendant les chargements` : 'Aucun film coché : pas de film pendant les chargements';
  };
  el.innerHTML = `<p class="muted small" id="flCount"></p><div class="fl-grid">${FILMS.map((f) => `<div class="fl-one${kept(f) ? '' : ' off'}" data-f="${f.id}">
    <button class="fl-shot" title="Voir « ${f.name} » en grand, avec sa musique" aria-label="Voir « ${f.name} »"><img src="${shot(f)}" alt="" loading="lazy" decoding="async"><span>${icon('play', 20)}</span></button>
    <label class="check"><input type="checkbox"${kept(f) ? ' checked' : ''}> <span>${f.name}<small class="muted">${f.text}</small></span></label></div>`).join('')}</div>`;
  el.querySelectorAll('.fl-one').forEach((b) => {
    const f = FILMS.find((x) => x.id === b.dataset.f);
    b.querySelector('.fl-shot').onclick = () => watch(f);
    b.querySelector('input').onchange = (e) => {
      const off = new Set(g.filmsOff || []);
      if (e.target.checked) off.delete(f.id);
      else off.add(f.id);
      g.filmsOff = [...off];
      b.classList.toggle('off', !e.target.checked);
      count();
      void state.save();
    };
  });
  count();
}
