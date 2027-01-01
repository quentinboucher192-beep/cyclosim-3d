// Creates the 3D world, or explains what to do when WebGL cannot start
// (outdated graphics driver, blocklisted GPU, remote desktop…).
import { World, worldsGone } from '../world/world.js';
import { named, stillThere as there, takeBack } from '../world/again.js';
import { modal } from '../ui/dom.js';
import { api } from '../api.js';
import { signsOf } from '../route/signs.js';
import { state } from '../state.js';
import { stacks } from '../perf/stacks.js';
import { watching, noteError } from '../perf/watch.js';
import { cardString } from '../perf/gpu.js';
import { isSoftware } from '../perf/machine.js';
import { askAnimals } from '../world/animals.js';
import { letGo, letGoTimes, lightSince, qualityNow, lastGuilty, SAME, LIGHT, NONE } from '../world/losses.js';

askAnimals(() => state.settings.graphics.animals !== false);

// While a 3D screen is open, the application goes before the other programs of
// the computer (src/main/priority.js), and the recorder looks at the functions
// that run, from the loading on (perf/stacks.js). Returns what ends it.
let screens = 0;
export function goFirst() {
  let on = true;
  if (!screens++) api.power.first(true);
  if (watching()) stacks.open();
  return () => {
    if (on && !--screens) {
      api.power.first(false);
      stacks.close();
    }
    on = false;
  };
}

// The graphics card has let go of this 3D (see world/losses.js): what to do now,
// and a line for the report. where: « sortie », « replay »…
let first = ''; // the card that drew the first 3D
export function lost(world, where) {
  const age = world && world.born ? performance.now() - world.born : 0, was = world && world.quality, todo = letGo(age);
  noteError('3d', `La carte graphique a lâché la 3D : ${where}, ${Math.round(age / 1000)} s après le début, qualité ${was || '?'}, ${letGoTimes()}e fois, ${{ [SAME]: lastGuilty() && lastGuilty().leave ? '3D sans lui' : 'même 3D', [LIGHT]: '3D allégée', [NONE]: '3D arrêtée' }[todo]}`, lastGuilty() ? `en dessinant ${lastGuilty().name}` : 'pendant la sortie');
  return todo;
}

// Is it still there? (After several falls the browser gives it up, until the
// application is opened again.)
export function cardThere() {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return false;
  const now = cardString(gl), end = gl.getExtension('WEBGL_lose_context');
  if (end) end.loseContext();
  return !isSoftware(now) || isSoftware(first);
}

// The 3D cannot be shown any more: what to do, in a dialog.
export function cardGone(onBack) {
  const m = modal({
    title: 'La 3D est arrêtée',
    closable: false,
    content: `<p>La carte graphique a lâché plusieurs fois de suite pendant la 3D.</p>
      <p>Il n’y a rien à installer : relancez CycloSim. ${lastGuilty() && lastGuilty().leave ? 'Il a repéré ce que votre carte refuse et s’en passera.' : 'Vos sorties sont enregistrées.'}</p>
      <div class="row end gap">
        <button class="btn ghost" data-v="back">Retour</button>
        <button class="btn primary" data-v="again">Relancer CycloSim</button>
      </div>`,
  });
  m.body.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      m.close();
      if (b.dataset.v === 'again') api.app.restart();
      else if (onBack) onBack();
    };
  });
}

// What a landscape is made with, and cannot be changed afterwards.
function made(quality) {
  const G = state.settings.graphics;
  return { quality: qualityNow(quality), temporal: G.twoSpeed !== false && !lightSince(), light: !!lightSince(), packed: G.packed, animals: G.animals !== false };
}

// Before a ride: the 3D of the last one, when it was on this route (createWorld then takes it), or
// null once the others are gone.
// The traffic lights and the stops go with the road, before anything of the landscape is made
async function withStops(route) {
  route.stops = state.settings.graphics.signs === false ? [] : (await signsOf(route)).map(({ d, kind }) => ({ d, kind: kind === 'light' ? 'feu' : 'stop' }));
}
export const stillThere = async (route) => (await withStops(route), there(route, state.settings, made(state.settings.graphics.quality)));

// (report, stopped: see World.make; opts.quiet: no dialog if it cannot be made)
export async function createWorld(container, path, { quiet, ...opts }, onBack, report, stopped) {
  await withStops(path.route);
  try {
    const how = made(opts.quality), all = { ...opts, ...how, fx: state.settings.graphics.fx };
    let w = await takeBack(container, path, all);
    if (!w) {
      await worldsGone();
      const name = named(path.route, state.settings, how); // (before the road is changed)
      w = await World.make(container, path, all, report, stopped);
      w.name = name;
    }
    first = first || (w.renderer ? cardString(w.renderer.getContext()) : '');
    if (!(stopped && stopped())) w.auto = true; // (the size of the picture follows the graphics card. Stopped half-way: the screen lets it go)
    window.__cycloWorld = w; // inspected by the automated tests
    return w;
  } catch (err) {
    console.error(err);
    if (quiet) return null;
    if (letGoTimes()) return cardGone(onBack), null;
    const soft = !!state.settings.graphics.softwareGL;
    const m = modal({
      title: 'La 3D ne peut pas démarrer',
      closable: false,
      content: `<p>Le moteur 3D (WebGL) n'a pas pu être initialisé sur cet ordinateur.</p>
        <ul>
          <li>Mettez à jour le pilote de la carte graphique (Intel, AMD ou NVIDIA), puis relancez CycloSim 3D.</li>
          ${soft ? "<li>CycloSim dessine déjà sans la carte graphique (Réglages → Graphismes).</li>" : '<li>Ou dessinez <b>sans la carte graphique</b> : beaucoup plus lent, mais sans pilote.</li>'}
        </ul>
        <div class="row end gap">
          <button class="btn ghost" data-v="back">Retour</button>
          ${soft ? '' : '<button class="btn primary" data-v="soft">Dessiner sans la carte graphique et redémarrer</button>'}
        </div>`,
    });
    m.body.querySelectorAll('button').forEach((b) => {
      b.onclick = async () => {
        m.close();
        if (b.dataset.v === 'soft') {
          state.settings.graphics.softwareGL = true;
          delete state.settings.graphics.softwareOk;
          await state.save();
          api.app.setSoftwareRendering(true);
        } else onBack && onBack();
      };
    });
    return null;
  }
}
