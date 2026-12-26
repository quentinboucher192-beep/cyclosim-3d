// « Écrans », second half: the devices of the home network (looked for while the panel is
// open, and only then), and the page that any browser of the home can read.
import { api } from '../api.js';
import { esc, toast } from './dom.js';
import { icon } from './icons.js';
import { qrSvg } from './qr.js';

const KINDS = {
  cast: ['Appareil Cast (Chromecast, Google TV)', 'Montre vos chiffres en image, une toutes les 5 secondes.'],
  dlna: ['Télé DLNA', 'Montre vos chiffres en image, une toutes les 10 secondes.'],
  webos: ['Télé LG', 'Ouvre la page dans le navigateur de la télé. À accepter une fois avec sa télécommande.'],
  tizen: ['Télé Samsung', 'Ouvre la page dans le navigateur de la télé. À accepter une fois avec sa télécommande.'],
  sound: ['Enceinte, sans écran', 'Ne peut pas montrer la sortie.'],
  other: ['Autre appareil', 'Ne peut pas être commandé d’ici. Ouvrez l’adresse ci-dessous dans son navigateur, ou branchez-le en HDMI.'],
};

// kept(): what is remembered; save(); set(status)
export function networkPart(root, { kept, save, set }) {
  let at = 0, drawn = '', busy = false, now = null;
  const device = (d) => {
    const [kind, what] = KINDS[d.kind] || KINDS.other, can = d.kind !== 'sound' && !!KINDS[d.kind] && d.kind !== 'other';
    return `<div class="list-row tv-dev${d.on ? ' on' : ''}" data-id="${esc(d.id)}"><span class="dev-icon">${icon(d.kind === 'sound' ? 'volume' : 'tv', 20)}</span>
      <div class="grow"><b class="tv-name">${esc(d.name)}</b>${can ? ' <span class="tv-try" title="Jamais essayé sur un vrai appareil de ce genre">essai</span>' : ''}<div class="muted small">${kind} · ${esc(d.text || (d.state === 'on' ? 'Diffusion en cours.' : what))}</div></div>
      ${d.on && d.kind === 'cast' && d.state === 'on' ? `<button class="btn sm ghost" data-net="${d.way === 'live' ? 'still' : 'live'}">${d.way === 'live' ? 'Revenir à une image toutes les 5 s' : 'Essayer une image par seconde'}</button>` : ''}
      ${can ? `<button class="btn${d.on ? '' : ' primary'}" data-net="${d.on ? 'off' : 'on'}">${d.on ? 'Arrêter' : 'Diffuser'}</button>` : ''}</div>`;
  };
  const page = (w) => {
    if (!w.on) return `<p class="muted small">Télé, tablette, téléphone, autre PC : tout ce qui a un navigateur peut afficher votre sortie en direct. La page montre seulement, elle ne commande rien.</p><button class="btn" data-net="open">${icon('expand', 16)} Afficher l’adresse</button>`;
    const u = w.urls[at] || w.urls[0];
    if (!u) return '<p class="notice warn">Ce PC n’est relié à aucun réseau : connectez-le au même réseau que la télé, puis rouvrez cette fenêtre.</p>';
    return `<div class="tv-web"><div class="phone-code">${qrSvg(u.url)}</div><div class="phone-say">
      <ol><li>L’appareil est sur <b>le même réseau</b> que ce PC.</li><li>Visez le code, ou tapez cette adresse dans son navigateur :</li></ol>
      <div class="tv-url">${esc(u.url.replace(/^http:\/\//, ''))}</div>
      <p class="${w.pages ? 'ok' : 'muted'}">${w.pages ? `${icon('check', 16)} ${w.pages > 1 ? `${w.pages} écrans reliés` : 'Un écran relié'}` : 'En attente d’un écran…'}</p>
      ${w.urls.length > 1 ? `<label class="muted small">Rien ne se passe ? Essayez une autre connexion du PC<select class="input" data-way>${w.urls.map((x, i) => `<option value="${i}"${x === u ? ' selected' : ''}>${esc(x.name)} · ${esc(new URL(x.url).hostname)}</option>`).join('')}</select></label>` : ''}
      <div class="row gap wrap"><button class="btn sm ghost" data-net="fresh">${icon('repeat', 14)} Changer d’adresse</button><button class="btn sm ghost" data-net="close">${icon('x', 14)} Arrêter</button></div></div></div>`;
  };
  const draw = (s) => {
    now = s;
    const l = s.devices, html = `<h3>Sur le réseau de la maison</h3>
      ${l.length ? `<div class="list">${l.map(device).join('')}</div>` : `<p class="muted small tv-look"><i></i> Recherche des télés et appareils allumés…</p>`}
      <h3>Dans un navigateur</h3>${page(s.web)}
      ${s.web.on || l.some((d) => d.on && /webos|tizen/.test(d.kind)) ? `<label class="check small"><input type="checkbox" data-view${kept().view ? ' checked' : ''}> Montrer la 3D à la place de la carte (une photo par seconde, du travail en plus pour le PC)</label>` : ''}
      <p class="muted small">Si Windows ou l’antivirus demande une autorisation, acceptez pour les <b>réseaux privés</b>. Tout reste sur le réseau de la maison et s’arrête avec la sortie.</p>`;
    if (html !== drawn && !(document.activeElement && document.activeElement.matches('[data-way]') && root.contains(document.activeElement))) root.innerHTML = drawn = html;
  };
  const again = async () => set(await api.ecran.state());
  root.onclick = async (e) => {
    const b = e.target.closest('[data-net]'), what = b && b.dataset.net, row = b && b.closest('[data-id]');
    if (!b || busy) return;
    busy = true;
    b.disabled = true;
    try {
      if (what === 'open') await api.ecran.web(true);
      else if (what === 'close') await api.ecran.web(false);
      else if (what === 'fresh') {
        await api.ecran.web(true, true);
        toast('Nouvelle adresse : l’ancienne ne marche plus.', 'ok');
      } else if (row) {
        busy = false; // (it can be stopped while the television waits for an answer)
        await api.ecran.cast(row.dataset.id, what !== 'off', what === 'live' ? 'live' : '');
      }
    } catch (x) {
      toast(x.message, 'warn', 8000);
    }
    busy = false;
    drawn = '';
    await again();
  };
  root.onchange = (e) => {
    if (e.target.matches('[data-way]')) {
      at = +e.target.value;
      e.target.blur();
      drawn = '';
      draw(now);
    } else if (e.target.matches('[data-view]')) {
      kept().view = e.target.checked;
      save();
    }
  };
  void api.ecran.look(true);
  return { draw, close: () => void api.ecran.look(false) };
}
