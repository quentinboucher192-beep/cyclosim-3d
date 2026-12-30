// What an import says: a message per file when there are a few; for a whole
// directory, a progress bar that can be stopped and one summary at the end.
import { esc, fr, modal, toast } from '../ui/dom.js';

const FEW = 5;
const say = (text, ...how) => toast(fr(text), ...how);

// « a », « b » et 12 autres
function names(list) {
  const more = list.length - 4;
  const shown = list.slice(0, more === 1 ? 5 : 4).map((n) => `« ${n} »`).join(', ');
  return more > 1 ? `${shown} et ${more} autres` : shown;
}

export function importReport(total) {
  const errors = [], flats = [];
  let i = 0, stopped = false, m = null;
  if (total > FEW) {
    m = modal({
      title: 'Import de vos parcours',
      closable: false,
      content: `<div class="muted small" id="irTxt"></div><div class="progress big"><div class="bar" id="irBar"></div></div>
        <div class="row end"><button class="btn" id="irStop">Arrêter</button></div>`,
    });
    m.body.querySelector('#irStop').onclick = (e) => {
      stopped = true;
      e.target.disabled = true;
    };
  }
  return {
    // before each file; false: the import was stopped
    async next(name) {
      if (m) {
        m.body.querySelector('#irTxt').innerHTML = `${i + 1} / ${total} · ${esc(name)}`;
        m.body.querySelector('#irBar').style.width = `${(i / total) * 100}%`;
        await new Promise((r) => setTimeout(r)); // the screen is drawn, "Arrêter" answers
      }
      i++;
      return !stopped;
    },
    error(name, e) {
      if (m) errors.push(name);
      else say(e.message, 'error', 6000);
    },
    // a track without altitude
    flat(name) {
      if (m) flats.push(name);
      else say(`« ${name} » ne contient pas d’altitude : le parcours sera plat.`, 'warn', 7000);
    },
    done(ok) {
      if (m) m.close();
      if (ok) say(`${ok} parcours importé${ok > 1 ? 's' : ''}${stopped ? ' (import arrêté)' : ''}`, 'ok');
      if (errors.length) say(`${errors.length} fichier${errors.length > 1 ? 's' : ''} illisible${errors.length > 1 ? 's' : ''} : ${names(errors)}`, 'error', 9000);
      if (flats.length) say(`${flats.length} parcours sans altitude, donc plat${flats.length > 1 ? 's' : ''} : ${names(flats)}`, 'warn', 9000);
    },
  };
}
