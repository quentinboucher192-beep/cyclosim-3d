// The window of the test account, in the settings: shown to whoever keeps the server
// (nobody else has a use for it), and in that window itself.
import { api } from '../api.js';
import * as group from '../cloud/group.js';
import { confirmDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';

export async function secondBox(el) {
  const info = await api.app.info(), link = await group.where().catch(() => null);
  if (!el.isConnected || !(info.second || (link && link.joined && link.me.role === 'owner'))) return;
  el.hidden = false;
  el.innerHTML = info.second ? `<h3>${icon('users')} Compte de test</h3>
    <p class="muted small">Cette fenêtre a son propre profil, ses sorties, son plan et son clan. Rien n’est partagé avec votre vrai compte.</p>
    <button class="btn danger" id="scZero">${icon('undo')} Repartir de zéro</button>` : `<h3>${icon('users')} Compte de test</h3>
    <p class="muted small">Ouvre une deuxième fenêtre du logiciel, comme chez quelqu’un qui vient de l’installer : autre profil, autre plan, autre clan. Vos données ne bougent pas. Vous seul voyez cette option, parce que vous tenez le serveur.</p>
    <button class="btn primary" id="scOpen">${icon('plus')} Ouvrir la fenêtre de test</button>`;
  const press = (id, run) => {
    const b = el.querySelector(id);
    if (b) b.onclick = async () => {
      b.disabled = true;
      try {
        await run();
      } catch (e) {
        toast(String(e.message || e), 'error', 8000);
      }
      b.disabled = false;
    };
  };
  press('#scOpen', async () => {
    let line = '';
    if (await api.app.secondWants()) try {
      line = `${link.url}#${(await group.call('POST', 'invites', { uses: 1 })).code}`;
    } catch (e) {
      toast(`Pas d’invitation pour les clans : ${e.message} Le reste fonctionne.`, 'warn', 7000);
    }
    await api.app.openSecond(line);
    toast('La fenêtre de test s’ouvre. Son onglet « Clans » contient déjà une invitation pour le vôtre.', 'ok', 8000);
  });
  press('#scZero', async () => {
    if (!(await confirmDialog('Effacer le compte de test : son profil, ses sorties, son plan et son compte sur le serveur ? Cette fenêtre se ferme ; rouvrez-la depuis la vôtre.', { ok: 'Effacer', danger: true }))) return;
    if ((await group.where()).joined) await group.removeAccount();
    await api.app.forgetSecond();
  });
}
