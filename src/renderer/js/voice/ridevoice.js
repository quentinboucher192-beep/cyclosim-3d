// The voice commands during a ride: the button of the microphone in the bar, and
// what was understood, written for a moment.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Ear } from './ear.js';

// act(id) does a command -> what is written of it, or null when it cannot be done
export function rideVoice({ button, line, act }) {
  let ear = null, over = false, timer = 0;
  const V = () => state.settings.voice || {};
  const paint = () => {
    button.innerHTML = icon('mic', 20);
    button.classList.toggle('listening', !!ear);
    button.title = ear ? 'Commandes vocales : à l’écoute. Dites « Cyclo, pause ». Cliquez pour couper.' : 'Commandes vocales : coupées. Cliquez pour les activer.';
  };
  const show = (html, bad = false) => {
    line.innerHTML = html;
    line.classList.toggle('bad', bad);
    line.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => line.classList.remove('show'), 2600);
  };
  const on = async () => {
    const e = (ear = new Ear());
    paint();
    e.addEventListener('heard', ({ detail: { command } }) => {
      if (!command) return;
      const said = act(command.id);
      show(said ? `${icon('mic', 16)} <b>${esc(said)}</b>` : `${icon('mic', 16)} « ${esc(command.label)} » : pas possible ici`, !said);
    });
    e.addEventListener('stopped', ({ detail }) => {
      if (ear === e) ear = null;
      if (over) return;
      paint();
      toast(`Commandes vocales arrêtées. ${detail}`, 'warn', 7000);
    });
    try {
      await e.open();
    } catch (x) {
      if (ear === e && !over) toast(x.message, 'warn', 8000); // (not when it was cut meanwhile)
      if (ear === e) ear = null;
    }
    if (!over) paint();
  };
  const off = () => {
    const e = ear;
    ear = null;
    if (e) e.close();
    if (!over) paint();
  };
  button.onclick = () => {
    state.settings.voice = { ...V(), on: !ear };
    state.save();
    if (ear) off();
    else void on();
    button.blur();
  };
  // (the button is there once the voice was set up in Appareils)
  api.voice.status().then((s) => {
    if (over || !s.ready) return;
    button.hidden = false;
    paint();
    if (V().on) void on();
  }).catch(() => {});
  return {
    destroy() {
      over = true;
      clearTimeout(timer);
      off();
    },
  };
}
