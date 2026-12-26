// Drawing without the graphics card is on trial at its first start: a window
// that stays white looks fine to the application, only the rider can tell.
// Without an answer everything goes back as it was (see src/main/main.js).
import { modal, toast } from './dom.js';
import { api } from '../api.js';
import { state } from '../state.js';

const SECONDS = 25;

export async function softwareTrial(info) {
  if (location.hash === '#relance') {
    // (the page had stopped, src/main/main.js started it again)
    history.replaceState(null, '', location.pathname);
    toast('L’affichage s’était arrêté : l’application vient de redémarrer. Si vous rouliez, votre sortie est dans l’Historique, à moins d’une minute près.', 'warn', 15000);
  }
  const g = state.settings.graphics;
  if (g.softwareRefused) {
    delete g.softwareRefused;
    await state.save();
    toast('CycloSim dessine de nouveau avec la carte graphique : sans elle, l’application ne s’affichait pas sur cet ordinateur.', 'warn', 12000);
  }
  if (!info.softwareTrial) return;
  let left = SECONDS;
  const m = modal({
    title: 'Voyez-vous bien l’application ?',
    closable: false,
    content: `<p>CycloSim dessine maintenant sans la carte graphique : la 3D sera beaucoup plus lente.</p>
      <p class="muted">Sans réponse dans <b id="swLeft">${left}</b> s, tout revient comme avant.</p>
      <div class="row end gap"><button class="btn ghost" data-v="0">Revenir comme avant</button><button class="btn primary" data-v="1">Oui, garder</button></div>`,
  });
  const timer = setInterval(() => {
    m.body.querySelector('#swLeft').textContent = --left;
    if (left > 0) return;
    clearInterval(timer);
    api.app.softwareAnswer(false);
  }, 1000);
  m.body.querySelectorAll('button').forEach((b) => {
    b.onclick = async () => {
      clearInterval(timer);
      m.close();
      if (b.dataset.v === '1') {
        g.softwareOk = info.electron; // (asked again if the engine changes)
        await state.save();
        api.app.softwareAnswer(true);
      } else {
        g.softwareGL = false;
        await state.save();
        api.app.setSoftwareRendering(false);
      }
    };
  });
}
