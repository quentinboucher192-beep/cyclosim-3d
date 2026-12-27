// « Accepter d'être compté ? »: asked once, in a corner, when nothing else is open. « Oui »
// and « Non » weigh the same; without an answer nothing leaves (src/main/installs.js).
import { api } from '../api.js';
import { modal, toast } from './dom.js';
import { icon } from './icons.js';

const ISSUES = 'https://github.com/quentinboucher192-beep/cyclosim-3d/issues';

export function countDialog() {
  modal({ title: 'La carte des installations', content: `<div class="cl-legal">
    <h4>À quoi elle sert</h4><ul><li>À savoir combien de PC utilisent CycloSim 3D, dans quelles régions et avec quelle version. Seule la personne qui fait le logiciel la voit.</li></ul>
    <h4>Ce qui part, une fois par jour au plus</h4><ul><li>Un numéro tiré au hasard pour ce PC, la version du logiciel et votre accord.</li><li>Le serveur en déduit le lieu approximatif de la connexion : pays, région, ville, à une dizaine de kilomètres près, parfois bien plus.</li></ul>
    <h4>Ce qui ne part jamais</h4><ul><li>Ni votre nom, ni votre profil, ni vos sorties, ni vos parcours. Votre adresse Internet sert à la connexion, comme pour tout site, et n’est pas gardée avec le numéro. Aucun lien n’est fait avec un compte de l’onglet « Clans ».</li></ul>
    <h4>Combien de temps, et vos droits</h4><ul><li>Votre accord est libre : refuser ne change rien au logiciel. Il se retire dans les Réglages, et la ligne de ce PC est alors effacée du serveur.</li><li>Un PC qui n’ouvre plus le logiciel est effacé après treize mois.</li>
    <li>Responsable : la personne qui publie CycloSim 3D, à joindre sur la page du projet : ${ISSUES}. Hébergeur : Cloudflare, Inc. (États-Unis), avec une base placée en Europe. Vous pouvez aussi vous plaindre à la CNIL : cnil.fr.</li></ul></div>` });
}

export async function say(yes) {
  const s = await api.installs.say(yes);
  toast(yes ? 'Merci ! Ce PC sera compté sur la carte.' : 'C’est noté : ce PC n’est pas compté.', 'ok', 5000);
  return s;
}

// (a ride, a film, a dialog: later)
const free = () => !document.querySelector('.modal-back, .load-screen, .replay, .count-ask') && document.getElementById('shell').style.display !== 'none' && !document.getElementById('shell').inert;

export async function offerCount() {
  const { ready, said } = await api.installs.state();
  if (!ready || said !== null) return;
  while (!free()) await new Promise((r) => setTimeout(r, 1500));
  const el = document.createElement('section');
  el.className = 'count-ask';
  el.setAttribute('aria-label', 'Carte des installations');
  el.innerHTML = `<h3>${icon('pin', 18)} Accepter d’être compté sur la carte des installations ?</h3>
    <p>Elle montre à la personne qui fait CycloSim 3D combien de PC l’utilisent, et où. Une fois par jour au plus : un numéro au hasard, la version et votre ville approximative. Ni nom, ni sorties.</p>
    <div class="row gap"><button class="btn sm" data-say="1">Oui, compter ce PC</button><button class="btn sm" data-say="">Non merci</button><button class="btn sm ghost" id="caMore">En savoir plus</button></div>`;
  document.getElementById('shell').append(el);
  el.querySelector('#caMore').onclick = () => countDialog();
  el.querySelectorAll('[data-say]').forEach((b) => (b.onclick = async () => {
    el.remove();
    try {
      await say(!!b.dataset.say);
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
  }));
}

/** The card of the settings */
export async function countBox(el) {
  const { ready, said } = await api.installs.state();
  if (!el.isConnected || !ready) return;
  el.hidden = false;
  el.innerHTML = `<h3>${icon('pin')} Carte des installations</h3>
    <label class="check"><input type="checkbox" id="countMe"${said ? ' checked' : ''}> Compter ce PC : un numéro au hasard, la version et la ville approximative, une fois par jour au plus</label>
    <button class="btn sm" id="countMore" style="margin-top:10px">En savoir plus</button>`;
  el.querySelector('#countMore').onclick = () => countDialog();
  el.querySelector('#countMe').onchange = (e) => {
    const box = e.target;
    document.querySelector('.count-ask')?.remove();
    say(box.checked).catch((x) => {
      box.checked = !box.checked;
      toast(x.message, 'error', 8000);
    });
  };
}
