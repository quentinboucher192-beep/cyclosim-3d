// Creates the 3D world, or explains what to do when WebGL cannot start
// (outdated graphics driver, blocklisted GPU, remote desktop…).
import { World } from '../world/world.js';
import { modal } from '../ui/dom.js';
import { api } from '../api.js';
import { state } from '../state.js';

export function createWorld(container, path, opts, onBack) {
  try {
    const w = new World(container, path, opts);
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
