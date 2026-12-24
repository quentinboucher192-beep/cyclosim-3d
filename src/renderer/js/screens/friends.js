// "Entre amis" screen: the group, its shared routes and their rankings. Without a
// group it only says what it is for; the rest of the application never needs it.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { confirmDialog, esc, modal, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum } from '../ui/format.js';
import { fold } from '../route/folders.js';
import { freeView } from '../views/cards.js';
import { viewAdded } from '../views/manager.js';
import * as group from '../cloud/group.js';
import { openShare } from './friendshare.js';
import { openShared, takeRoute, viewOf } from './friendroute.js';

const view = { page: 'routes', q: '' };
const PAGES = [['routes', 'Parcours partagés'], ['mine', 'Les miens'], ['group', 'Le groupe et moi']];
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, one, many = one + 's') => `${fmtNum(n)} ${n > 1 ? many : one}`;
let turn = 0, views = [], off = null;

export function dispose() {
  turn++;
  for (const v of views.splice(0)) v.destroy();
  if (off) off();
  off = null;
}

const SEEN = `<div class="gr-what">
  <div><h4>${icon('check', 16)} Ce que le groupe voit</h4><ul><li>votre nom dans le groupe et la couleur de votre maillot</li><li>les parcours que vous partagez vous-même, sans le début ni la fin que vous cachez</li><li>vos temps et votre allure sur ces parcours, <b>si vous l’acceptez</b></li><li>vos watts et W/kg, <b>si vous l’acceptez aussi</b></li></ul></div>
  <div><h4>${icon('x', 16)} Ce qui ne part jamais</h4><ul><li>votre fréquence cardiaque et votre poids</li><li>l’heure de vos sorties</li><li>vos sorties importées de Strava, ni celles de votre plan</li><li>vos autres parcours, votre adresse e-mail : elle n’est pas demandée</li></ul></div>
</div>`;

export async function render(root) {
  dispose();
  const me = turn, live = () => me === turn;
  root.innerHTML = '<div class="spinner"></div>';
  const link = await group.where();
  if (!live()) return;
  if (!link.joined) return welcome(root);
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Entre amis</h1><p class="muted">Les parcours du groupe, leurs classements, et les fantômes de vos amis.</p></div>
      <div class="actions"><button class="btn primary" id="grShare">${icon('upload')} Partager un parcours</button></div>
    </header>
    <div class="toolbar">
      <div class="seg" id="grPages">${PAGES.map(([id, label]) => `<button data-v="${id}" class="${id === view.page ? 'on' : ''}">${label}</button>`).join('')}</div>
      <label class="search" id="grFind">${icon('search', 16)}<input class="input" id="grQ" placeholder="Parcours ou ami" value="${esc(view.q)}"></label>
      <span class="muted small" id="grState" role="status"></span>
    </div>
    <div id="grLate"></div>
    <div id="grBox"><div class="spinner"></div></div>`;
  const $ = (s) => root.querySelector(s), box = $('#grBox');
  const again = () => live() && render(root);
  $('#grShare').onclick = () => openShare({ onDone: again });
  $('#grQ').oninput = (e) => {
    view.q = e.target.value;
    paint();
  };
  root.querySelectorAll('#grPages button').forEach((b) => (b.onclick = () => {
    view.page = b.dataset.v;
    root.querySelectorAll('#grPages button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));
  off = group.onSync((s) => live() && ($('#grState').textContent = s.over ? '' : `Vos passages : sortie ${s.done + 1} sur ${s.total}…`));

  let list, late, mine;
  try {
    [{ list, late }, mine] = await Promise.all([group.sharedRoutes(), api.routes.list()]);
  } catch (e) {
    if (!live()) return;
    if (!(await group.where(true)).joined) {
      toast(e.message, 'warn', 8000);
      return again();
    }
    throw e;
  }
  if (!live()) return;
  if (late) $('#grLate').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(late)} Voici la dernière liste connue.</span></div>`;
  const own = new Map(mine.filter((r) => r.cloud && r.cloud.id).map((r) => [r.cloud.id, r]));

  function paint() {
    if (!live()) return;
    for (const v of views.splice(0)) v.destroy();
    $('#grFind').hidden = view.page === 'group';
    if (view.page === 'group') return void groupPage(box, link, live, again).catch((e) => live() && (box.innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`));
    const q = fold(view.q), shown = list.filter((r) => (view.page !== 'mine' || r.member === link.me.id) && (!q || fold(`${r.name} ${r.owner}`).includes(q)));
    if (!shown.length) {
      box.innerHTML = `<div class="empty">${q ? 'Aucun parcours ne correspond.' : view.page === 'mine' ? 'Vous n’avez encore rien partagé.' : 'Aucun parcours partagé pour l’instant. Partagez le premier !'}</div>`;
      return;
    }
    box.innerHTML = `<div class="cards">${shown.map((r) => cardHtml(r, own.get(r.id), link.me)).join('')}</div>`;
    for (const r of shown) {
      const el = box.querySelector(`[data-id="${r.id}"]`), local = own.get(r.id), meta = viewOf(r, local);
      const open = () => openShared(r, { local: own.get(r.id), me: link.me, onChange: again });
      views.push(freeView(el, meta, open));
      if (!local) viewAdded(meta);
      el.querySelector('.card-title').onclick = open;
      el.querySelector('.rank').onclick = open;
      el.querySelector('.go').onclick = async (e) => {
        if (local) return void (await import('./setup.js')).openSetup(local.id);
        const b = e.currentTarget;
        b.disabled = true;
        try {
          await takeRoute(r);
          again();
        } finally {
          b.disabled = false;
        }
      };
    }
  }
  paint();
  if (!late) void group.sync().catch((e) => console.warn('group', e.message));
}

function cardHtml(r, local, me) {
  return `
    <div class="card route-card" data-id="${esc(r.id)}">
      <div class="prof-wrap"></div>
      <div class="card-body">
        <div class="card-title link" title="${esc(r.name)}">${esc(r.name)}</div>
        <div class="stats-row"><span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m D+</span>${r.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}</div>
        <div class="muted small card-sub">${r.member === me.id ? 'Partagé par vous' : `Partagé par ${esc(r.owner)}`} le ${day(r.created)} · ${r.riders ? plural(r.riders, 'classé') : 'personne au classement'}${r.segments ? ` · ${plural(r.segments, 'segment')}` : ''}</div>
      </div>
      <div class="card-actions">
        <button class="btn ${local ? 'primary' : ''} go">${local ? `${icon('play', 14)} Rouler` : `${icon('download', 14)} Ajouter à mes parcours`}</button>
        <button class="btn rank" title="Classements et segments">${icon('trophy', 15)} Classement</button>
      </div>
    </div>`;
}

// ------------------------------------------------------------ without a group --
function welcome(root) {
  const P = state.settings.profile;
  root.innerHTML = `
    <header class="page-head"><div><h1>Entre amis</h1><p class="muted">Partagez vos parcours avec un petit groupe, comparez vos temps, roulez contre le fantôme d’un ami.</p></div></header>
    <div class="card gr-join form">
      <h3>${icon('users', 20)} Rejoindre un groupe</h3>
      <p class="muted small">Collez la ligne d’invitation reçue de la personne qui gère le groupe. Ni e-mail ni mot de passe.</p>
      <label>Invitation<input class="input" id="grInv" placeholder="https://…#XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"></label>
      <label id="grNameL">Votre nom dans le groupe<input class="input" id="grName" maxlength="24" value="${esc(P.name && P.name !== 'Cycliste' ? P.name : '')}"></label>
      <div class="row end"><button class="btn primary" id="grJoin">${icon('check', 16)} Rejoindre</button></div>
    </div>
    ${SEEN}
    <p class="muted small">Le logiciel fonctionne comme avant sans groupe et sans Internet. Vos données sont sur le serveur de la personne qui gère le groupe ; vous pouvez les récupérer ou tout effacer à tout moment, depuis cet onglet.</p>`;
  const $ = (s) => root.querySelector(s), go = $('#grJoin');
  $('#grInv').oninput = (e) => ($('#grNameL').hidden = /#lien-/.test(e.target.value));
  go.onclick = async () => {
    const line = $('#grInv').value.trim(), name = $('#grName').value.trim();
    if (!line) return toast('Collez d’abord la ligne d’invitation.', 'warn');
    if (name.length < 2 && !/#lien-/.test(line)) return toast('Choisissez un nom d’au moins 2 lettres : vos amis le verront.', 'warn');
    go.disabled = true;
    try {
      const l = await group.join(line, name);
      toast(`Bienvenue dans le groupe, ${l.me.name} !`, 'ok');
      view.page = 'routes';
      app.navigate('friends');
    } catch (e) {
      go.disabled = false;
      toast(e.message, 'error', 8000);
    }
  };
}

// ------------------------------------------------------------- group and me --
async function groupPage(box, link, live, again) {
  const boss = link.me.role === 'owner', c = group.consent();
  box.innerHTML = '<div class="spinner"></div>';
  const [{ members }, reports] = await Promise.all([group.call('GET', 'members'), boss ? group.call('GET', 'reports').then((r) => r.reports) : []]);
  if (!live() || view.page !== 'group') return;
  box.innerHTML = `
    <div class="gr-cols">
      <section class="card gr-part">
        <h3>${icon('trophy', 18)} Mes records</h3>
        <label class="check"><input type="checkbox" id="grRec" ${c.records ? 'checked' : ''}><span><b>Envoyer mes temps sur les parcours partagés</b><small>Le temps, le jour et l’allure de chaque passage, y compris ceux des sorties déjà faites. Vos amis peuvent rouler contre votre fantôme.</small></span></label>
        <label class="check"><input type="checkbox" id="grPow" ${c.power ? 'checked' : ''} ${c.records ? '' : 'disabled'}><span><b>Envoyer aussi ma puissance (watts et W/kg)</b><small>Avec les deux chiffres, on peut calculer votre poids.</small></span></label>
        <p class="muted small">Décochez pour tout retirer du serveur. Les sorties importées de Strava et celles faites avec le simulateur ne sont jamais envoyées.</p>
      </section>
      <section class="card gr-part">
        <h3>${icon('user', 18)} Mon compte : ${esc(link.me.name)}</h3>
        <div class="gr-acts">
          <button class="btn" id="grRename">${icon('edit', 15)} Changer de nom</button>
          <button class="btn" id="grLink">${icon('plus', 15)} Relier un autre ordinateur</button>
          <button class="btn" id="grExport">${icon('download', 15)} Récupérer mes données</button>
          <button class="btn" id="grLeave">${icon('x', 15)} Déconnecter cet ordinateur</button>
          <button class="btn danger" id="grDelete">${icon('trash', 15)} Supprimer mon compte</button>
        </div>
      </section>
    </div>
    <section class="card gr-part">
      <div class="row between"><h3>${icon('users', 18)} ${plural(members.length, 'membre')}</h3>${boss ? `<button class="btn primary" id="grInvite">${icon('plus', 15)} Inviter</button>` : ''}</div>
      <div class="list">${members.map((m) => `<div class="list-row"><div><i class="gr-shirt" style="background:${esc(m.shirt || '#9aa7c7')}"></i> <b>${esc(m.name)}</b>${m.role === 'owner' ? ' <span class="badge">gère le groupe</span>' : ''}${m.id === link.me.id ? ' <span class="muted small">vous</span>' : ''}</div>
        <div class="row gap center"><span class="muted small">${m.routes ? plural(m.routes, 'parcours', 'parcours') : 'aucun parcours'}</span>${boss && m.id !== link.me.id ? `<button class="icon-btn" data-out="${esc(m.id)}" title="Retirer du groupe">${icon('trash', 16)}</button>` : ''}</div></div>`).join('')}</div>
      ${boss ? '<p class="muted small">Une invitation sert 7 jours. <a href="#" id="grStop">Annuler toutes les invitations qui n’ont pas servi</a></p>' : ''}
    </section>
    ${reports.length ? `<section class="card gr-part"><h3>${icon('info', 18)} ${plural(reports.length, 'signalement')}</h3><div class="list">${reports.map((r) => `<div class="list-row"><div><b>${esc(r.routeName)}</b> <span class="muted small">par ${esc(r.by)}</span><div class="small">${esc(r.reason)}</div></div>
        <div class="row gap"><button class="btn sm" data-keep="${esc(r.id)}">Garder le parcours</button><button class="btn sm danger" data-drop="${esc(r.route)}">Retirer le parcours</button></div></div>`).join('')}</div></section>` : ''}
    ${SEEN}`;
  const $ = (s) => box.querySelector(s);
  // one thing at a time; what goes wrong is said, and the page shows what is true
  const act = (el, run) => el && (el.onclick = async (e) => {
    e.preventDefault();
    el.disabled = true;
    try {
      await run();
    } catch (x) {
      toast(x.message, 'error', 8000);
    } finally {
      el.disabled = false;
    }
  });
  const consent = (el, key) => (el.onchange = async () => {
    const on = el.checked;
    if (key === 'records' && !on && !(await confirmDialog('Retirer tous vos temps des classements du groupe ?', { ok: 'Tout retirer', danger: true }))) return void (el.checked = true);
    for (const x of [$('#grRec'), $('#grPow')]) x.disabled = true;
    try {
      const now = await group.setConsent({ [key]: on });
      toast(key === 'records' ? (on ? 'Vos passages partent vers le groupe.' : 'Vos temps sont retirés du serveur.') : on ? 'Votre puissance sera affichée.' : 'Votre puissance est retirée du serveur.', 'ok');
      if (now.records) void group.sync().catch((e) => toast(e.message, 'warn', 8000));
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
    const now = group.consent();
    Object.assign($('#grRec'), { checked: now.records, disabled: false });
    Object.assign($('#grPow'), { checked: now.power, disabled: !now.records });
  });
  consent($('#grRec'), 'records');
  consent($('#grPow'), 'power');
  act($('#grRename'), async () => {
    const name = await promptDialog('Votre nom dans le groupe', link.me.name);
    if (!name || name.trim() === link.me.name) return;
    await group.call('PATCH', 'me', { name: name.trim(), shirt: state.settings.profile.jersey });
    await group.where(true);
    again();
  });
  act($('#grLink'), async () => {
    const r = await group.call('POST', 'link');
    lineDialog('Relier un autre ordinateur', `${link.url}#lien-${r.code}`, 'Sur l’autre ordinateur, ouvrez « Entre amis » et collez cette ligne. Elle sert une fois, dans les 15 minutes. Ne la donnez à personne : elle ouvre votre compte.');
  });
  act($('#grExport'), async () => {
    const data = await group.call('GET', 'export');
    if (await api.files.save({ title: 'Récupérer mes données', defaultName: 'mes-donnees-du-groupe.json', filters: [{ name: 'JSON', extensions: ['json'] }] }, JSON.stringify(data, null, 2))) toast('Vos données sont enregistrées.', 'ok');
  });
  act($('#grLeave'), async () => {
    if (!(await confirmDialog('Déconnecter cet ordinateur ? Votre compte et vos records restent dans le groupe. Pour revenir, il faudra une ligne « Relier un autre ordinateur », faite depuis un ordinateur encore relié.', { ok: 'Déconnecter' }))) return;
    await group.leave();
    again();
  });
  act($('#grDelete'), async () => {
    if (!(await confirmDialog('Supprimer votre compte ? Vos parcours partagés, leurs classements et tous vos records sont effacés du serveur, tout de suite et pour toujours. Vos parcours et vos sorties restent sur cet ordinateur.', { ok: 'Tout effacer', danger: true }))) return;
    await group.removeAccount();
    toast('Votre compte est supprimé.', 'ok');
    again();
  });
  act($('#grInvite'), async () => {
    const n = Math.round(+(await promptDialog('Pour combien de personnes ? (1 à 20)', '1')));
    if (!n) return;
    const r = await group.call('POST', 'invites', { uses: n });
    lineDialog('Invitation', `${link.url}#${r.code}`, `À envoyer à ${n > 1 ? `vos ${n} amis` : 'votre ami'}. Il faut CycloSim 3D, puis l’onglet « Entre amis » : coller cette ligne. Elle sert ${n > 1 ? `${n} fois` : 'une fois'}, pendant 7 jours.`);
  });
  act($('#grStop'), async () => {
    await group.call('DELETE', 'invites');
    toast('Les invitations en attente ne servent plus.', 'ok');
  });
  box.querySelectorAll('[data-out]').forEach((b) => act(b, async () => {
    const m = members.find((x) => x.id === b.dataset.out);
    if (!(await confirmDialog(`Retirer ${m.name} du groupe ? Ses parcours partagés et ses records sont effacés.`, { ok: 'Retirer', danger: true }))) return;
    await group.call('DELETE', `members/${m.id}`);
    again();
  }));
  box.querySelectorAll('[data-keep]').forEach((b) => act(b, async () => {
    await group.call('DELETE', `reports/${b.dataset.keep}`);
    again();
  }));
  box.querySelectorAll('[data-drop]').forEach((b) => act(b, async () => {
    if (!(await confirmDialog('Retirer ce parcours du groupe, avec ses classements ?', { ok: 'Retirer', danger: true }))) return;
    await group.call('DELETE', `routes/${b.dataset.drop}`);
    again();
  }));
}

// A line to send to somebody
function lineDialog(title, line, text) {
  const m = modal({ title, content: `<p>${esc(text)}</p><div class="row gap"><input class="input grow" id="grLine" readonly value="${esc(line)}"><button class="btn primary" id="grCopy">${icon('copy', 15)} Copier</button></div>` });
  const inp = m.body.querySelector('#grLine');
  inp.onfocus = () => inp.select();
  m.body.querySelector('#grCopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(line);
      toast('Ligne copiée.', 'ok');
    } catch {
      inp.focus();
      toast('Appuyez sur Ctrl + C pour copier la ligne.', 'info');
    }
  };
}
