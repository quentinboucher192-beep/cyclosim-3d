// Creates the 3D world, or explains what to do when WebGL cannot start
// (outdated graphics driver, blocklisted GPU, remote desktop…).
import { World } from '../world/world.js';
import { modal } from '../ui/dom.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { stacks } from '../perf/stacks.js';
import { watching } from '../perf/watch.js';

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

// (report, stopped: see World.make)
export async function createWorld(container, path, opts, onBack, report, stopped) {
  try {
    const w = await World.make(container, path, { ...opts, temporal: state.settings.graphics.twoSpeed !== false, packed: state.settings.graphics.packed }, report, stopped);
    w.auto = true; // (the size of the picture follows the graphics card)
    window.__cycloWorld = w; // inspected by the automated tests
    return w;
  } catch (err) {
    console.error(err);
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
