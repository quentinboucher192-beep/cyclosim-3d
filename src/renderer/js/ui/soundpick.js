// The sounds of the place, where the rider chooses them: the card of the settings, and a small
// panel over the 3D. What is changed is heard at once, on the screen that is open.
import { state } from '../state.js';
import { SOUNDS, soundSettings, soundsChanged } from '../audio/place.js';
import { listen, mute, stopListening } from '../audio/listen.js';
import { icon } from './icons.js';
import { toast } from './dom.js';

function put(more, save = true) {
  state.settings.sounds = { ...soundSettings(), ...more };
  soundsChanged();
  if (save) void state.save();
}
// « coupe les sons du décor »: -> are they heard now?
export function soundsOn(on = !soundSettings().on) {
  // (asked for again when all had been turned down: what one has at first)
  const S = soundSettings(), none = on && S.volume < 5;
  put({ on, ...(none ? { volume: 50 } : {}) });
  document.dispatchEvent(new Event('place-sounds'));
  return on;
}

const ear = (id, name) => `<button type="button" class="sp-hear" data-hear="${id}" data-name="${name}"></button>`;

// el: where it goes; far: with what each one is, and a button to listen to it
export function soundPicker(el, far = true) {
  el.classList.add('sound-pick');
  el.classList.toggle('hear', far);
  el.innerHTML = `
    <label class="check"><input type="checkbox" data-on> Entendre le décor en roulant${far ? ', dans l’aperçu 3D et dans « Revoir »' : ''}</label>
    <div class="sp-row all">${icon('volume', 18)}<span>Volume général</span><input type="range" min="0" max="100" step="1" data-all aria-label="Volume général des sons du décor"><b></b>${far ? ear('all', 'tous les sons cochés, ensemble') : ''}</div>
    <div class="sp-list">${SOUNDS.map((q) => `<div class="sp-row" data-s="${q.id}"><label class="check"><input type="checkbox" aria-label="${q.name}">${icon(q.icon, 18)}<span>${q.name}${far && q.about ? `<small>${q.about}</small>` : ''}</span></label><input type="range" min="5" max="100" step="1" aria-label="${q.name} : volume"><b></b>${far ? ear(q.id, q.name) : ''}</div>`).join('')}</div>`;
  const all = el.querySelector('[data-all]'), on = el.querySelector('[data-on]'), rows = [...el.querySelectorAll('[data-s]')].map((r) => [r.dataset.s, r, ...r.querySelectorAll('input'), r.querySelector('b')]);
  const show = () => {
    const S = soundSettings();
    on.checked = S.on;
    all.value = S.volume;
    all.nextElementSibling.textContent = `${S.volume} %`;
    el.classList.toggle('off', !S.on);
    for (const [id, r, tick, much, said] of rows) {
      const yes = !S.off.includes(id);
      tick.checked = yes;
      much.disabled = !yes;
      much.value = S.mix[id];
      said.textContent = yes ? `${S.mix[id]} %` : 'coupé';
      r.classList.toggle('off', !yes);
    }
  };
  const change = (more, save) => (put(more, save), show());
  on.onchange = () => change({ on: on.checked });
  all.oninput = () => change({ volume: +all.value }, false);
  all.onchange = () => (change({ volume: +all.value }), all.blur());
  for (const [id, , tick, much] of rows) {
    tick.onchange = () => change({ off: tick.checked ? soundSettings().off.filter((q) => q !== id) : [...soundSettings().off, id] });
    much.oninput = () => change({ mix: { ...soundSettings().mix, [id]: +much.value } }, false);
    much.onchange = () => (change({ mix: { ...soundSettings().mix, [id]: +much.value } }), much.blur());
  }
  // Listen to one, or to all of them: the volumes can be moved meanwhile
  for (const b of el.querySelectorAll('[data-hear]')) {
    const { hear, name } = b.dataset;
    const paint = (yes) => {
      b.classList.toggle('on', yes);
      b.innerHTML = icon(yes ? 'pause' : 'play', 15);
      b.title = yes ? 'Arrêter' : `Écouter : ${name}`;
      b.setAttribute('aria-label', b.title);
    };
    paint(false);
    b.onclick = () => {
      b.blur();
      if (b.classList.contains('on')) return stopListening();
      const why = mute(hear);
      if (why) return stopListening(), toast(why);
      listen(hear, () => b.offsetParent !== null, () => paint(false));
      paint(true);
    };
  }
  show();
  return show;
}

// The button of a bar, with its panel. Returns what turns them on or off (a key).
export function soundPanel(button, key = '') {
  const box = document.createElement('div');
  box.className = 'glass day-panel sound-panel';
  box.hidden = true;
  box.innerHTML = '<div class="dp-head"><b>Sons du décor</b><button type="button" class="ctrl sm" title="Fermer">✕</button></div><div></div>';
  button.closest('.ride-screen, .replay-screen, body').append(box);
  const show = soundPicker(box.lastElementChild, false);
  const paint = () => {
    const { on, volume } = soundSettings();
    button.innerHTML = icon(on && volume ? 'bird' : 'birdOff', 20);
    button.title = `Sons du décor : ${on && volume ? `${volume} %` : 'coupés'}${key ? ` (${key} : couper ou remettre)` : ''}`;
    show();
  };
  const open = (yes) => {
    box.hidden = !yes;
    button.classList.toggle('on', yes);
    if (yes) paint();
  };
  const outside = (e) => {
    if (!button.isConnected) return gone();
    if (!box.hidden && !box.contains(e.target) && !button.contains(e.target)) open(false);
  };
  const told = () => (button.isConnected ? paint() : gone());
  const gone = () => (document.removeEventListener('pointerdown', outside, true), document.removeEventListener('place-sounds', told));
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('place-sounds', told);
  box.addEventListener('change', paint);
  box.querySelector('.dp-head button').onclick = () => open(false);
  button.onclick = () => {
    button.blur();
    open(box.hidden);
  };
  paint();
  return () => soundsOn();
}
