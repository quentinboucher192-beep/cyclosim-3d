// The effects of the picture (world/effects.js), where the rider chooses them: the
// card of the settings, and a short list on the screens of the 3D. What is changed
// is seen at once in the landscape that is open.
import { state } from '../state.js';
import { EFFECTS, STYLES, PRESETS, effectsOf, presetFx, presetOf } from '../world/effects.js';
import { esc, toast } from './dom.js';

const fxNow = () => effectsOf(state.settings.graphics.fx);
const OWN = 'À ma façon';

function put(fx, save = true) {
  state.settings.graphics.fx = fx;
  const w = window.__cycloWorld;
  if (w && w.setEffects) w.setEffects(fx);
  if (save) state.save();
}

// What is on, all together.
function costOf(fx) {
  const own = EFFECTS.filter((e) => fx[e.id] > 0 && e.cost !== 'gratuit').length;
  return own > 2 ? 'lourd' : own ? 'léger' : 'gratuit';
}

// el: a <select> of the ride, of the preview, of the replay. Returns what goes to the
// next one (a key).
export function fxSelect(el) {
  let mine = null; // (what the rider made in the settings, or what was there: not lost)
  const show = () => {
    const now = fxNow(), id = presetOf(now);
    if (!id) mine = now;
    el.innerHTML = PRESETS.map((p) => `<option value="${p.id}">${p.id === 'none' ? 'Sans effet' : `Effets : ${esc(p.label.toLowerCase())}`}</option>`).join('') + (mine ? `<option value="own">Effets : ${OWN.toLowerCase()}</option>` : '');
    el.value = id || 'own';
  };
  el.title = 'Effets d’image (X). Le détail est dans les réglages.';
  el.onchange = () => {
    put(el.value === 'own' ? mine : presetFx(el.value));
    el.blur();
  };
  show();
  return () => {
    el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
    el.onchange();
    toast(el.options[el.selectedIndex].text, 'info', 1800);
  };
}

// The card of the settings.
export function renderFxCard(box) {
  const half = Object.fromEntries(EFFECTS.map((e) => [e.id, e.half])); // (what comes back when it is ticked again)
  const row = (e, v) => `<div class="fx-row${v ? ' on' : ''}" data-fx="${e.id}">
      <label class="check"><input type="checkbox"${v ? ' checked' : ''}> <span>${e.label} <em>${e.cost}</em><small>${esc(e.about)}</small></span></label>
      <input type="range" min="5" max="100" step="5" value="${v || e.half}" aria-label="${e.label} : intensité"${v ? '' : ' disabled'}></div>`;
  const now = fxNow();
  box.innerHTML = `
    <div class="seg fx-sets" role="group" aria-label="Effets d’image">${PRESETS.map((p) => `<button type="button" data-v="${p.id}">${p.label}</button>`).join('')}</div>
    <p class="muted small" id="fxSaid" aria-live="polite"></p>
    <details class="fx-more"><summary>Choisir effet par effet</summary>
      ${EFFECTS.map((e) => row(e, now[e.id])).join('')}
      <div class="fx-row fx-style"><label>Style de couleur <em>gratuit</em><select class="input">${STYLES.map((s) => `<option value="${s.id}">${s.label}</option>`).join('')}</select></label>
        <input type="range" min="10" max="100" step="5" aria-label="Style de couleur : intensité"></div>
      <p class="muted tiny">Gratuit : calculé dans la dernière étape de l’image. Léger : une ou plusieurs petites étapes en plus. Si l’ordinateur peine, commencez par retirer la profondeur de champ, puis le flou de vitesse.</p>
    </details>`;
  const style = box.querySelector('.fx-style select'), tone = box.querySelector('.fx-style input'), rows = [...box.querySelectorAll('[data-fx]')];
  const tell = () => {
    const fx = fxNow(), id = presetOf(fx), p = PRESETS.find((x) => x.id === id);
    box.querySelectorAll('.fx-sets button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === id);
      b.setAttribute('aria-pressed', b.dataset.v === id);
    });
    const cost = p ? p.cost : costOf(fx);
    box.querySelector('#fxSaid').textContent = `${p ? `${p.label} : ${p.about}` : OWN}. ${cost === 'gratuit' ? 'Aucun travail en plus pour l’ordinateur.' : `Travail en plus pour la carte graphique : ${cost}.`} Vaut aussi pour le replay et les vidéos.`;
  };
  const fill = () => {
    const fx = fxNow();
    for (const r of rows) {
      const v = fx[r.dataset.fx], [tick, much] = r.querySelectorAll('input');
      tick.checked = v > 0;
      much.disabled = !v;
      if (v) much.value = v;
      r.classList.toggle('on', v > 0);
    }
    style.value = fx.style;
    tone.value = fx.tone;
    tone.disabled = fx.style === 'natural';
    tell();
  };
  const change = (part, save) => {
    put({ ...fxNow(), ...part }, save);
    tell();
  };
  box.querySelectorAll('.fx-sets button').forEach((b) => {
    b.onclick = () => {
      put(presetFx(b.dataset.v));
      fill();
    };
  });
  for (const r of rows) {
    const id = r.dataset.fx, [tick, much] = r.querySelectorAll('input');
    tick.onchange = () => {
      if (!tick.checked) half[id] = +much.value;
      change({ [id]: tick.checked ? half[id] : 0 }, true);
      fill();
    };
    much.oninput = () => change({ [id]: +much.value }, false);
    much.onchange = () => change({ [id]: +much.value }, true);
  }
  style.onchange = () => {
    change({ style: style.value }, true);
    fill();
  };
  tone.oninput = () => change({ tone: +tone.value }, false);
  tone.onchange = () => change({ tone: +tone.value }, true);
  fill();
}
