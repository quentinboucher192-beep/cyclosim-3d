// "Clans" screen: the shared routes and their rankings, my clan, those one can find,
// and my account. Without an account it only says what it is for; the rest of the
// application never needs it.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { confirmDialog, esc, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { crest } from '../ui/crest.js';
import { dateFormat, fmtKm, fmtNum } from '../ui/format.js';
import { fold } from '../route/folders.js';
import { freeView } from '../views/cards.js';
import { viewAdded } from '../views/manager.js';
import * as group from '../cloud/group.js';
import { act, clanPage, clansPage, lineDialog, plural } from './clanpage.js';
import { legalDialog, rescueDialog, serverPage } from './serverpage.js';
import { openShare, stopSharing } from './friendshare.js';
import { authorHtml, crossHtml, openShareSegments, segsPage } from './clansegs.js';
import { duelOn, openShared, takeRoute, viewOf } from './friendroute.js';
import { meetsPage } from './meetspage.js';
import { seasonPage } from './seasonpage.js';
import { mailBox, messagesPage, talkWith } from './messages.js';
import { look, onInbox, reading, waiting } from '../cloud/inbox.js';

const view = { page: 'routes', who: 'group', q: '' };
const PAGES = [['routes', 'Parcours'], ['segs', 'Segments'], ['meets', 'Rouler ensemble'], ['messages', 'Messages'], ['clan', 'Mon clan'], ['season', 'Saison'], ['clans', 'Trouver un clan'], ['me', 'Mon compte'], ['server', 'Serveur']];
const WHO = [['group', 'Mon clan'], ['all', 'Tout le monde'], ['mine', 'Les miens']];
const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
let turn = 0, views = [], off = null, offBox = null;
// Where to land: { page, who: the conversation }
export function goTo({ page, who = null }) {
  view.page = page;
  if (who) talkWith(who);
}
const NEW = { messages: (w) => w.talks + w.chat, clan: (w) => w.asks + w.news };

const clear = () => {
  for (const v of views.splice(0)) v.destroy();
};
export function dispose() {
  turn++;
  clear();
  if (off) off();
  if (offBox) offBox();
  off = offBox = null;
  reading(null);
}

const SEEN = `<div class="gr-what">
  <div><h4>${icon('check', 16)} Ce que les autres voient</h4><ul><li>votre nom, la couleur de votre maillot et votre clan (sauf s’il est privé)</li><li>les parcours que vous partagez vous-même, avec votre clan ou avec tout le monde, sans le début ni la fin que vous cachez</li><li>les segments que vous partagez avec votre clan</li><li>vos temps et votre allure sur les parcours et segments partagés, <b>si vous l’acceptez</b></li><li>vos watts et W/kg, <b>si vous l’acceptez aussi</b></li></ul></div>
  <div><h4>${icon('x', 16)} Ce qui ne part jamais</h4><ul><li>votre fréquence cardiaque et votre poids</li><li>l’heure de vos sorties</li><li>vos sorties importées de Strava ; ce qu’elles donnent sur un segment ne s’affiche que chez vous</li><li>les fichiers de votre montre, <b>sauf si vous les comptez</b> : alors seulement leurs passages sur ce qui est partagé</li><li>vos autres parcours, votre adresse e-mail : elle n’est pas demandée</li></ul></div>
</div>`;

export async function render(root) {
  dispose();
  const me = turn, live = () => me === turn;
  root.innerHTML = '<div class="spinner"></div>';
  let link = await group.where(), away = null;
  if (!live()) return;
  if (!link.joined) return welcome(root, link.home);
  try {
    link = await group.renew();
  } catch (e) {
    link = await group.where(true);
    if (!live()) return;
    if (!link.joined) {
      toast(e.message, 'warn', 8000);
      return welcome(root);
    }
    away = e.message; // (no Internet: the last list known is shown)
  }
  if (!live()) return;
  const c = link.clan;
  root.innerHTML = `
    <header class="page-head">
      <div class="row gap center">${c ? crest(c.look, 44) : ''}<div><h1>Clans</h1><p class="muted">${c ? `${esc(c.name)} · ${plural(c.size, 'membre')}` : 'Partagez vos parcours, comparez vos temps, roulez contre les fantômes des autres.'}</p></div></div>
      <div class="actions"><button class="btn primary" id="grShare">${icon('upload')} Partager un parcours</button></div>
    </header>
    <div class="toolbar">
      <div class="seg" id="grPages">${PAGES.filter(([id]) => id !== 'server' || link.me.role === 'owner').map(([id, label]) => `<button data-v="${id}">${label}<b class="nav-n" hidden></b></button>`).join('')}</div>
      <span class="muted small" id="grState" role="status"></span>
    </div>
    <div id="grLate"></div>
    <div id="grBox"></div>`;
  const $ = (s) => root.querySelector(s);
  const again = () => live() && render(root);
  const dots = () => {
    for (const [id, n] of Object.entries(NEW)) {
      const b = $(`#grPages [data-v="${id}"] .nav-n`), k = away ? 0 : n(waiting());
      if (b) Object.assign(b, { hidden: !k, textContent: k ? `(${k > 99 ? '99+' : k})` : '' });
    }
  };
  dots();
  offBox = onInbox(dots);
  let mine = null;
  // a shared route known by its key only
  const openRoute = async (id, at) => {
    const [d, own] = await Promise.all([group.detailOf(id, true), api.routes.list()]);
    if (live()) await openShared({ ...d, maxEle: d.route.stats.maxEle ?? d.route.maxEle }, { local: own.find((r) => r.cloud && r.cloud.id === id), me: link.me, at, link });
  };
  const go = (page) => {
    if (!live()) return;
    view.page = page;
    // (a clan that was just entered or created is asked for again)
    again();
  };
  const paint = () => {
    clear();
    reading(null);
    // (each page has a box of its own: what comes late for another one is lost)
    const box = document.createElement('div'), segs = view.page === 'segs';
    $('#grShare').innerHTML = `${icon('upload')} ${segs ? 'Partager des segments' : 'Partager un parcours'}`;
    $('#grBox').replaceChildren(box);
    root.querySelectorAll('#grPages button').forEach((x) => x.classList.toggle('on', x.dataset.v === view.page));
    const here = () => live() && box.isConnected, tools = { link, live: here, again, go }, own = () => (mine ||= api.routes.list());
    const run = view.page === 'routes' ? routesPage(box, { ...tools, own }) : view.page === 'segs' ? segsPage(box, { ...tools, own, keep: (v) => views.push(v) }) : away ? Promise.reject(new Error(away)) : view.page === 'messages' ? messagesPage(box, tools) : view.page === 'clan' ? clanPage(box, tools) : view.page === 'clans' ? clansPage(box, tools) : view.page === 'meets' ? meetsPage(box, tools) : view.page === 'season' ? seasonPage(box, { ...tools, openRoute }) : view.page === 'server' ? serverPage(box, tools) : mePage(box, tools);
    run.catch((e) => here() && (box.innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`));
  };
  // what the person who manages has to say; seen once
  if (link.off) $('#grLate').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>Votre compte est suspendu : ${esc(link.off)} Pour en discuter, écrivez au contact indiqué dans « Règles et données » de l’onglet « Mon compte ». Vous pouvez récupérer vos données ou supprimer le compte.</span></div>`;
  else if (link.notes && link.notes.length) {
    $('#grLate').innerHTML = `<div class="notice cl-notes">${icon('info', 18)}<div>${link.notes.map((n) => `<p>${esc(n.words)}</p>`).join('')}</div><button class="btn sm" id="grSeen">J’ai lu</button></div>`;
    act($('#grSeen'), async () => {
      await group.call('DELETE', 'notes');
      $('#grLate').innerHTML = '';
      void look();
    });
  }
  $('#grShare').onclick = () => (view.page === 'segs' ? openShareSegments : openShare)({ onDone: again }).catch((e) => toast(e.message, 'error', 8000));
  root.querySelectorAll('#grPages button').forEach((b) => (b.onclick = () => {
    view.page = b.dataset.v;
    paint();
  }));
  off = group.onSync((s) => live() && ($('#grState').textContent = s.over ? '' : `Vos passages : sortie ${s.done + 1} sur ${s.total}…`));
  if (away) $('#grLate').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(away)} Voici la dernière liste connue.</span></div>`;
  paint();
  if (!away) void look();
  if (!away && !link.off) void group.sync().catch((e) => console.warn('group', e.message));
}

// ------------------------------------------------------------------ routes --
async function routesPage(box, { link, live, again, own: library }) {
  if (view.who === 'group' && !link.clan) view.who = 'all';
  box.innerHTML = `<div class="toolbar"><div class="seg" id="grWho">${WHO.filter(([id]) => link.clan || id !== 'group').map(([id, label]) => `<button data-v="${id}">${label}</button>`).join('')}</div>
    <label class="search" id="grFind">${icon('search', 16)}<input class="input" id="grQ" placeholder="Parcours ou personne" value="${esc(view.q)}"></label></div>
    <div class="cards" id="grCards"></div><div class="row center" id="grMore"></div>`;
  const $ = (s) => box.querySelector(s), own = new Map();
  let run = 0, page = 0, wait = 0;
  const show = async (more = false) => {
    const mine = ++run, now = () => live() && mine === run;
    box.querySelectorAll('#grWho button').forEach((x) => x.classList.toggle('on', x.dataset.v === view.who));
    page = more ? page + 1 : 0;
    if (!more) {
      clear();
      $('#grCards').innerHTML = '<div class="spinner"></div>';
      $('#grMore').innerHTML = '';
    }
    let list, next = false;
    try {
      for (const r of await library()) if (r.cloud && r.cloud.id) own.set(r.cloud.id, r);
      if (view.who === 'all') ({ routes: list, more: next } = await group.openRoutes(view.q, page));
      else {
        const q = fold(view.q);
        list = (await group.sharedRoutes()).list.filter((r) => (view.who === 'mine' ? r.member === link.me.id : r.clan && r.clan !== '-' && r.clan === link.me.clan) && (!q || fold(`${r.name} ${r.owner}`).includes(q)));
      }
    } catch (e) {
      if (now()) $('#grCards').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`;
      return;
    }
    if (!now()) return;
    const html = list.map((r) => cardHtml(r, own.get(r.id), link.me)).join('');
    if (more) $('#grCards').insertAdjacentHTML('beforeend', html);
    else $('#grCards').innerHTML = html || `<div class="empty">${view.q ? 'Aucun parcours ne correspond.' : view.who === 'mine' ? 'Vous n’avez encore rien partagé.' : 'Aucun parcours partagé pour l’instant. Partagez le premier !'}</div>`;
    $('#grMore').innerHTML = next ? '<button class="btn">Voir plus de parcours</button>' : '';
    act($('#grMore button'), () => show(true));
    for (const r of list) wire(r);
  };
  const wire = (r) => {
    const el = box.querySelector(`[data-id="${r.id}"]`), local = own.get(r.id), meta = viewOf(r, local);
    const open = () => openShared(r, { link, local: own.get(r.id), me: link.me, onChange: again });
    views.push(freeView(el, meta, open));
    if (!local) viewAdded(meta);
    el.querySelector('.card-title').onclick = open;
    el.querySelector('.rank').onclick = open;
    act(el.querySelector('.gr-x'), async () => (await stopSharing(r, { local, me: link.me })) && again());
    act(el.querySelector('.duel'), () => duelOn(r, { local, me: link.me }));
    act(el.querySelector('.go'), async () => {
      if (local) return void (await import('./setup.js')).openSetup(local.id);
      await takeRoute(r);
      again();
    });
  };
  box.querySelectorAll('#grWho button').forEach((b) => (b.onclick = () => {
    view.who = b.dataset.v;
    void show();
  }));
  $('#grQ').oninput = (e) => {
    view.q = e.target.value;
    clearTimeout(wait);
    wait = setTimeout(show, view.who === 'all' ? 350 : 60);
  };
  await show();
}

function cardHtml(r, local, me) {
  return `
    <div class="card route-card" data-id="${esc(r.id)}">
      <div class="prof-wrap"></div>${crossHtml(r, me)}
      <div class="card-body">
        <div class="card-title link" title="${esc(r.name)}">${esc(r.name)}</div>
        <div class="stats-row"><span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m D+</span>${r.closed ? `<span class="badge">${icon('repeat', 12)} Boucle</span>` : ''}${r.clan === '-' ? '<span class="badge dim">Moi seulement</span>' : r.clan ? '' : '<span class="badge dim">Tout le monde</span>'}</div>
        ${authorHtml(r, me)}
        <div class="muted small card-sub">${r.member === me.id && !local ? '<span class="badge dim" title="Supprimé de vos parcours, ou son tracé a changé. La croix le retire aussi d’ici.">Plus dans vos parcours</span> ' : ''}${r.riders ? plural(r.riders, 'classé') : 'personne au classement'}${r.segments ? ` · ${plural(r.segments, 'segment')}` : ''}</div>
      </div>
      <div class="card-actions">
        <button class="btn ${local ? 'primary' : ''} go"${local ? '' : ' title="Ajouter à mes parcours"'}>${local ? `${icon('play', 14)} Rouler` : `${icon('download', 14)} Ajouter`}</button>
        <button class="btn rank" title="Classements et segments">${icon('trophy', 15)} Classement</button>
        <button class="icon-btn duel" title="Affronter le record" aria-label="Affronter le record">${icon('bike', 18)}</button>
      </div>
    </div>`;
}

// ------------------------------------------------------------ without an account --
function welcome(root, home = '') {
  const P = state.settings.profile;
  root.innerHTML = `
    <header class="page-head"><div><h1>Clans</h1><p class="muted">Créez ou rejoignez un clan, partagez vos parcours, comparez vos temps, roulez contre les fantômes des autres.</p></div></header>
    <div class="card gr-join form">
      <h3>${icon('users', 20)} Créer mon compte</h3>
      <p class="muted small">${home ? 'L’inscription est libre et gratuite. Une invitation fait entrer aussi dans un clan : collez-la à la place de l’adresse.' : 'Collez la ligne d’invitation reçue d’un clan, ou l’adresse d’un serveur ouvert à tous.'} Ni e-mail ni mot de passe.</p>
      <label>Invitation ou adresse du serveur<input class="input" id="grInv" placeholder="https://…#XXXX-XXXX-XXXX" value="${esc(home)}" autocomplete="off" spellcheck="false"></label>
      <label id="grNameL">Votre nom<input class="input" id="grName" maxlength="24" value="${esc(P.name && P.name !== 'Cycliste' ? P.name : '')}"></label>
      <div id="grRules"></div>
      <div class="row end"><button class="btn primary" id="grJoin">${icon('check', 16)} Rejoindre</button></div>
    </div>
    ${SEEN}
    <p class="muted small">Le logiciel fonctionne comme avant sans compte et sans Internet. Vous pouvez récupérer vos données ou tout effacer à tout moment, depuis cet onglet.</p>`;
  const $ = (s) => root.querySelector(s), go = $('#grJoin');
  let there = null, wait = 0, run = 0;
  const again = () => /#(lien|secours)-/.test($('#grInv').value);
  // What the server at this address asks for: an invitation, its rules to accept
  const look = async () => {
    const mine = ++run, line = $('#grInv').value.trim();
    there = null;
    $('#grNameL').hidden = again();
    if (!/https?:\/\/\S+\.\S+|https?:\/\/localhost/.test(line) || again()) return void ($('#grRules').innerHTML = '');
    try {
      const v = await api.cloud.look(line);
      if (mine !== run || !go.isConnected) return;
      there = v;
      $('#grRules').innerHTML = `${v.code ? '' : `<p class="small">${v.open ? `${icon('check', 14)} Ce serveur est ouvert à tous.` : `${icon('info', 14)} Ce serveur demande une invitation.`}</p>`}${v.legal ? '<label class="check"><input type="checkbox" id="grAge"><span>J’ai 15 ans ou plus, ou l’accord d’un parent</span></label><label class="check"><input type="checkbox" id="grOk"><span>J’accepte les <a href="#" id="grRead">règles, et j’ai lu ce que deviennent mes données</a></span></label>' : ''}`;
      if ($('#grRead')) $('#grRead').onclick = (e) => {
        e.preventDefault();
        legalDialog(v.parts);
      };
    } catch (e) {
      if (mine === run && go.isConnected) $('#grRules').innerHTML = `<p class="small">${icon('info', 14)} ${esc(e.message)}</p>`;
    }
  };
  $('#grInv').oninput = () => {
    clearTimeout(wait);
    wait = setTimeout(look, 400);
  };
  if (home) void look();
  go.onclick = async () => {
    const line = $('#grInv').value.trim(), name = $('#grName').value.trim();
    if (!line) return toast('Collez d’abord la ligne d’invitation.', 'warn');
    if (name.length < 2 && !again()) return toast('Choisissez un nom d’au moins 2 lettres : les autres le verront.', 'warn');
    clearTimeout(wait);
    go.disabled = true;
    if (!there && !again()) await look();
    if (there && there.legal && !($('#grAge').checked && $('#grOk').checked)) {
      go.disabled = false;
      return toast('Cochez d’abord les deux cases.', 'warn');
    }
    go.disabled = true;
    try {
      const l = await group.join(line, name, there && there.legal);
      toast(`Bienvenue, ${l.me.name} !`, 'ok');
      if (l.rescue) rescueDialog(l.url, l.rescue);
      view.page = 'clan';
      app.navigate('friends');
    } catch (e) {
      go.disabled = false;
      toast(e.message, 'error', 8000);
    }
  };
}

// -------------------------------------------------------------- my account --
async function mePage(box, { link, again }) {
  const c = group.consent();
  box.innerHTML = `
    <div class="gr-cols">
      <section class="card gr-part">
        <h3>${icon('trophy', 18)} Mes records</h3>
        <label class="check"><input type="checkbox" id="grRec" ${c.records ? 'checked' : ''}><span><b>Envoyer mes temps sur les parcours et segments de mon clan</b><small>Le temps, le jour et l’allure de chaque passage, y compris ceux des sorties déjà faites. Les autres peuvent rouler contre votre fantôme.</small></span></label>
        <label class="check"><input type="checkbox" id="grFiles" ${c.files ? 'checked' : ''} ${c.records ? '' : 'disabled'}><span><b>Compter aussi les fichiers de ma montre</b><small>Les FIT, GPX et TCX donnés dans « Mon plan » : seulement leurs passages sur ce qui est partagé.</small></span></label>
        <label class="check"><input type="checkbox" id="grOpen" ${c.open ? 'checked' : ''} ${c.records ? '' : 'disabled'}><span><b>Aussi sur les parcours partagés avec tout le monde</b><small>Sinon, seulement sur ceux de votre clan.</small></span></label>
        <label class="check"><input type="checkbox" id="grPow" ${c.power ? 'checked' : ''} ${c.records ? '' : 'disabled'}><span><b>Envoyer aussi ma puissance (watts et W/kg)</b><small>Avec les deux chiffres, on peut calculer votre poids.</small></span></label>
        <p class="muted small">Décochez pour tout retirer du serveur. Les sorties importées de Strava et celles faites avec le simulateur ne sont jamais envoyées.</p>
      </section>
      <section class="card gr-part">
        <h3>${icon('user', 18)} Mon compte : ${esc(link.me.name)}</h3>
        <div class="gr-acts">
          <button class="btn" id="grRename">${icon('edit', 15)} Changer de nom</button>
          <button class="btn" id="grLink">${icon('plus', 15)} Relier un autre ordinateur</button>
          <button class="btn" id="grRescue">${icon('heart', 15)} ${link.saved ? 'Nouveau code de secours' : 'Créer mon code de secours'}</button>
          <button class="btn" id="grExport">${icon('download', 15)} Récupérer mes données</button>
          <button class="btn" id="grLeave">${icon('x', 15)} Déconnecter cet ordinateur</button>
          <button class="btn ghost" id="grLegal">${icon('info', 15)} Règles et données</button>
          <button class="btn danger" id="grDelete">${icon('trash', 15)} Supprimer mon compte</button>
        </div>
        ${link.saved ? '' : `<div class="notice warn">${icon('info', 18)}<span>Sans code de secours, un PC perdu ou remis à zéro, c’est un compte perdu.</span></div>`}
      </section>
    </div>
    <section class="card gr-part" id="grMail"></section>
    ${SEEN}`;
  const $ = (s) => box.querySelector(s);
  void mailBox($('#grMail')).catch((e) => ($('#grMail') ? ($('#grMail').innerHTML = `<p class="muted">${esc(e.message)}</p>`) : 0));
  const consent = (el, key) => (el.onchange = async () => {
    const on = el.checked;
    if (key === 'records' && !on && !(await confirmDialog('Retirer tous vos temps des classements ?', { ok: 'Tout retirer', danger: true }))) return void (el.checked = true);
    for (const x of [$('#grRec'), $('#grFiles'), $('#grOpen'), $('#grPow')]) x.disabled = true;
    try {
      const now = await group.setConsent({ [key]: on });
      toast(key === 'files' ? (on ? 'Les fichiers de votre montre comptent aussi.' : 'Les temps de votre montre sont retirés.') : key === 'open' ? (on ? 'Vos passages partent aussi vers les classements de tout le monde.' : 'Vos temps y sont retirés.') : key === 'records' ? (on ? 'Vos passages partent vers les classements.' : 'Vos temps sont retirés du serveur.') : on ? 'Votre puissance sera affichée.' : 'Votre puissance est retirée du serveur.', 'ok');
      if (now.records) void group.sync().catch((e) => toast(e.message, 'warn', 8000));
    } catch (e) {
      toast(e.message, 'error', 8000);
    }
    const now = group.consent();
    Object.assign($('#grRec'), { checked: now.records, disabled: false });
    Object.assign($('#grFiles'), { checked: !!now.files, disabled: !now.records });
    Object.assign($('#grOpen'), { checked: !!now.open, disabled: !now.records });
    Object.assign($('#grPow'), { checked: now.power, disabled: !now.records });
  });
  consent($('#grRec'), 'records');
  consent($('#grOpen'), 'open');
  consent($('#grFiles'), 'files');
  consent($('#grPow'), 'power');
  act($('#grRename'), async () => {
    const name = await promptDialog('Votre nom', link.me.name);
    if (!name || name.trim() === link.me.name) return;
    await group.call('PATCH', 'me', { name: name.trim(), shirt: state.settings.profile.jersey });
    await group.where(true);
    again();
  });
  act($('#grLink'), async () => {
    const r = await group.call('POST', 'link');
    lineDialog('Relier un autre ordinateur', `${link.url}#lien-${r.code}`, 'Sur l’autre ordinateur, ouvrez « Clans » et collez cette ligne. Elle sert une fois, dans les 15 minutes. Ne la donnez à personne : elle ouvre votre compte.');
  });
  act($('#grRescue'), async () => {
    if (link.saved && !(await confirmDialog('Faire un nouveau code de secours ? L’ancien ne servira plus.', { ok: 'Nouveau code' }))) return;
    rescueDialog(link.url, (await group.call('POST', 'rescue', {})).code);
    again();
  });
  act($('#grLegal'), async () => legalDialog((await group.call('GET', 'legal')).parts));
  act($('#grExport'), async () => {
    const data = await group.call('GET', 'export');
    if (await api.files.save({ title: 'Récupérer mes données', defaultName: 'mes-donnees-cyclosim.json', filters: [{ name: 'JSON', extensions: ['json'] }] }, JSON.stringify(data, null, 2))) toast('Vos données sont enregistrées.', 'ok');
  });
  act($('#grLeave'), async () => {
    if (!(await confirmDialog('Déconnecter cet ordinateur ? Votre compte et vos records restent sur le serveur. Pour revenir, il faudra votre code de secours, ou une ligne « Relier un autre ordinateur » faite depuis un ordinateur encore relié.', { ok: 'Déconnecter' }))) return;
    await group.leave();
    again();
  });
  act($('#grDelete'), async () => {
    if (!(await confirmDialog('Supprimer votre compte ? Vos parcours partagés, leurs classements et tous vos records sont effacés du serveur, tout de suite et pour toujours, et vous quittez votre clan. Vos parcours et vos sorties restent sur cet ordinateur.', { ok: 'Tout effacer', danger: true }))) return;
    await group.removeAccount();
    toast('Votre compte est supprimé.', 'ok');
    again();
  });
}
