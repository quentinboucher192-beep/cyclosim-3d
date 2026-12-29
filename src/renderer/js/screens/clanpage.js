// The pages of the clans: mine (its members, its requests), those one can find, and
// the window that creates or changes one.
import { confirmDialog, esc, modal, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { crest, FIRST_LOOK, SHAPE_COUNT, SIGN_COUNT } from '../ui/crest.js';
import { dateFormat, fmtNum } from '../ui/format.js';
import * as group from '../cloud/group.js';
import { reportDialog, reportsHtml, wireReports } from './serverpage.js';
import { openShownRides } from './clanshow.js';
import { look, newsText, show } from '../cloud/inbox.js';
import { openStage, stage } from '../cloud/onstage.js';
import { app } from '../ctx.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 6e4);
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : m < 2880 ? 'hier' : `il y a ${Math.floor(m / 1440)} jours`;
};
export const plural = (n, one, many = one + 's') => `${fmtNum(n)} ${n > 1 ? many : one}`;
const KINDS = [
  ['public', 'Public', 'Tout le monde le voit et entre en un clic.'],
  ['ask', 'Sur demande', 'Tout le monde le voit. On demande à entrer, le chef ou un adjoint accepte.'],
  ['private', 'Privé', 'Invisible. On n’entre qu’avec une invitation.'],
];
const kindName = (k) => (KINDS.find((x) => x[0] === k) || KINDS[2])[1];
const RANKS = { chief: 'Chef', deputy: 'Adjoint' };
const shirt = (m) => `<i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(m.shirt || '') ? m.shirt : '#9aa7c7'}"></i>`;
const rankBadge = (m) => (RANKS[m.rank] ? ` <span class="badge ${m.rank === 'chief' ? '' : 'dim'}">${RANKS[m.rank]}</span>` : '');
const failed = (e) => toast(e.message, 'error', 8000);

// One thing at a time on a button; what goes wrong is said
export const act = (el, run) => el && (el.onclick = async (e) => {
  e.preventDefault();
  el.disabled = true;
  try {
    await run();
  } catch (x) {
    failed(x);
  } finally {
    el.disabled = false;
  }
});

// A line to send to somebody
export function lineDialog(title, line, text) {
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

const head = (c, more = '') => `
  <div class="cl-head">${crest(c.look, 74)}
    <div class="grow"><h2>${esc(c.name)} <span class="cl-tag">${esc(c.tag)}</span></h2>
      <div class="muted small">${kindName(c.kind)} · ${plural(c.size, 'membre')} · créé le ${day(c.created)}</div>
      ${c.about ? `<p>${esc(c.about)}</p>` : ''}</div>
    ${more}
  </div>`;

// ------------------------------------------------------------------ my clan --
export async function clanPage(box, { link, live, again, go }) {
  const me = link.me, c = link.clan;
  if (!c) return noClan(box, { link, live, again, go });
  const chief = me.rank === 'chief', lead = chief || me.rank === 'deputy';
  box.innerHTML = '<div class="spinner"></div>';
  const [{ members }, { news }, asks, reports] = await Promise.all([group.call('GET', 'members'), group.call('GET', 'news'), lead ? group.call('GET', 'asks').then((r) => r.asks) : [], lead ? group.call('GET', 'reports').then((r) => r.reports) : []]);
  if (!live()) return;
  const may = (m) => m.id !== me.id && (chief || (lead && m.rank === 'member'));
  box.innerHTML = `
    <section class="card gr-part">
      ${head(c, `<div class="gr-acts">${lead ? `<button class="btn primary" id="clInvite">${icon('plus', 15)} Inviter</button>` : ''}${chief ? `<button class="btn" id="clEdit">${icon('edit', 15)} Modifier</button>` : ''}<button class="btn ghost" id="clQuit">Quitter le clan</button></div>`)}
      ${lead ? '<p class="muted small">Une invitation sert 7 jours. <a href="#" id="clStop">Annuler toutes les invitations qui n’ont pas servi</a></p>' : ''}
    </section>
    ${asks.length ? `<section class="card gr-part"><h3>${icon('user', 18)} ${plural(asks.length, 'demande')} pour entrer</h3><div class="list">${asks.map((a) => `<div class="list-row"><div>${shirt(a)} <b>${esc(a.name)}</b> <span class="muted small">le ${day(a.created)}</span>${a.words ? `<div class="small">« ${esc(a.words)} »</div>` : ''}</div>
      <div class="row gap"><button class="btn sm primary" data-yes="${esc(a.id)}">Accepter</button><button class="btn sm" data-no="${esc(a.id)}">Refuser</button></div></div>`).join('')}</div></section>` : ''}
    ${reportsHtml(reports)}
    <section class="card gr-part">
      <div class="row between center wrap gap"><h3>${icon('talk', 18)} Nouvelles du clan</h3><div class="row gap">${lead ? `<button class="btn sm" id="clSay">${icon('flag', 14)} Faire une annonce</button>` : ''}<button class="btn sm primary" id="clTalk">${icon('edit', 14)} Discuter</button></div></div>
      <div class="cl-news">${news.slice(0, 40).map((x) => `<div class="cl-new${x.fresh ? ' fresh' : ''}${x.kind === 'say' ? ' say' : ''}"><i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(x.shirt || '') ? x.shirt : '#9aa7c7'}"></i><span>${esc(newsText(x))}</span><time>${ago(x.created)}</time>${x.kind === 'meet' ? '<button class="btn sm" data-goto="meets">Voir</button>' : x.kind === 'route' ? '<button class="btn sm" data-goto="routes">Voir</button>' : x.kind === 'segment' ? '<button class="btn sm" data-goto="segs">Voir</button>' : ''}${x.kind === 'say' && (lead || x.member === me.id) ? `<button class="icon-btn" data-unsay="${esc(x.id)}" title="Retirer cette annonce">${icon('trash', 14)}</button>` : ''}</div>`).join('') || '<p class="muted small">Arrivées, parcours partagés, sorties proposées et annonces s’affichent ici pendant un mois.</p>'}</div>
    </section>
    <section class="card gr-part">
      <div class="row between center wrap gap"><h3>${icon('users', 18)} ${plural(members.length, 'membre')}</h3><button class="btn sm" id="clStage"></button></div>
      <div class="list">${members.map((m) => `<div class="list-row"><div>${shirt(m)} <b>${esc(m.name)}</b>${rankBadge(m)}${m.id === me.id ? ' <span class="muted small">vous</span>' : ''}<span class="cl-live" data-live="${esc(m.id)}"></span></div>
        <div class="row gap center"><span class="muted small">${m.routes ? plural(m.routes, 'parcours', 'parcours') : 'aucun parcours'}</span>${m.rides ? `<button class="btn sm" data-rides="${esc(m.id)}">${icon('bike', 14)} Sorties (${m.rides})</button>` : ''}${m.id === me.id ? '' : `<button class="btn sm" data-write="${esc(m.id)}">${icon('talk', 14)} Écrire</button>`}${may(m) ? `<button class="btn sm" data-rank="${esc(m.id)}">${chief ? 'Gérer' : 'Exclure'}</button>` : ''}</div></div>`).join('')}</div>
    </section>`;
  const $ = (s) => box.querySelector(s), each = (key, run) => box.querySelectorAll(`[data-${key}]`).forEach((b) => act(b, () => run(b.dataset[key])));
  if (news.some((x) => x.fresh)) void look(); // (they are read)
  // who rides now: read again while the page is there
  const riding = (list) => {
    for (const el of box.querySelectorAll('[data-live]')) {
      const m = list.find((x) => x.id === el.dataset.live), on = m && m.live, key = on ? `${on.since}` : '';
      if (el.dataset.key === key) continue;
      el.dataset.key = key;
      el.innerHTML = on ? `<span class="live-dot">${m.id === me.id ? 'Votre clan vous voit' : 'Roule en ce moment'}</span> <span class="muted small">${esc(on.route)}</span>${m.id === me.id ? '' : `<button class="btn sm primary">${icon('eye', 14)} Regarder</button>`}` : '';
      if (on && m.id !== me.id) act(el.querySelector('button'), () => app.openWatch(m.id));
    }
  };
  riding(members);
  const again30 = setInterval(async () => {
    if (!live() || !box.isConnected) return clearInterval(again30);
    if (document.hidden) return;
    const r = await group.call('GET', 'members').catch(() => null);
    if (r && live() && box.isConnected) riding(r.members);
  }, 30000);
  const stageBtn = () => {
    const s = stage(), on = s.on && s.clan === c.id;
    $('#clStage').innerHTML = `${icon('eye', 14)} ${on ? 'Le clan peut me regarder' : 'Me laisser regarder'}`;
    $('#clStage').classList.toggle('on', on);
  };
  stageBtn();
  act($('#clStage'), async () => (await openStage()) && stageBtn());
  each('rides', (id) => openShownRides({ id, name: members.find((m) => m.id === id).name, me: id === me.id }));
  each('write', (id) => show({ page: 'messages', who: id }));
  each('goto', (page) => go(page));
  act($('#clTalk'), () => show({ page: 'messages', who: 'clan' }));
  act($('#clSay'), async () => {
    const words = await promptDialog('Votre annonce, que tout le clan verra', '');
    if (!words || !words.trim()) return;
    await group.call('POST', 'news', { words: words.trim() });
    toast('Annonce envoyée au clan.', 'ok');
    again();
  });
  each('unsay', async (id) => {
    await group.call('DELETE', `news/${id}`);
    again();
  });
  act($('#clInvite'), async () => {
    const n = Math.round(+(await promptDialog('Pour combien de personnes ? (1 à 20)', '1')));
    if (!n) return;
    const r = await group.call('POST', 'invites', { uses: n });
    lineDialog('Invitation', `${link.url}#${r.code}`, `À envoyer à ${n > 1 ? `ces ${n} personnes` : 'cette personne'}. Il faut CycloSim 3D, puis l’onglet « Clans » : coller cette ligne. Elle crée le compte si besoin et fait entrer dans « ${c.name} ». Elle sert ${n > 1 ? `${n} fois` : 'une fois'}, pendant 7 jours.`);
  });
  act($('#clStop'), async () => {
    await group.call('DELETE', 'invites');
    toast('Les invitations en attente ne servent plus.', 'ok');
  });
  act($('#clEdit'), () => clanForm(c, { onDone: again }));
  act($('#clQuit'), () => quitDialog(link, members, again));
  each('yes', async (id) => {
    try {
      await group.call('POST', `asks/${id}`, {});
      toast('Bienvenue dans le clan !', 'ok');
    } finally {
      again();
    }
  });
  each('no', async (id) => {
    await group.call('DELETE', `asks/${id}`);
    again();
  });
  wireReports(box, reports, again);
  const out = async (m) => {
    if (!(await confirmDialog(`Exclure ${m.name} du clan ? Son compte et ses records restent, mais plus dans vos classements. Pour revenir, il lui faudra une invitation.`, { ok: 'Exclure', danger: true }))) return;
    await group.call('DELETE', `members/${m.id}`);
    again();
  };
  each('rank', async (id) => {
    const m = members.find((x) => x.id === id);
    if (!chief) return out(m);
    const d = modal({ title: m.name, content: `<div class="cl-does">
      <button class="btn" data-v="${m.rank === 'deputy' ? 'member' : 'deputy'}">${m.rank === 'deputy' ? 'Ne plus être adjoint' : 'Nommer adjoint'}</button><small>Un adjoint invite, accepte les demandes, exclut un membre et retire un parcours du clan.</small>
      <button class="btn" data-v="chief">${icon('trophy', 15)} Donner le clan</button><small>${esc(m.name)} devient chef, et vous devenez adjoint.</small>
      <button class="btn danger" data-v="out">${icon('x', 15)} Exclure du clan</button><small>Il faudra une invitation pour revenir.</small></div>` });
    d.body.querySelectorAll('button').forEach((b) => act(b, async () => {
      const v = b.dataset.v;
      d.close();
      if (v === 'out') return out(m);
      if (v === 'chief' && !(await confirmDialog(`Donner le clan « ${c.name} » à ${m.name} ? Il n’y a qu’un chef.`, { ok: 'Donner le clan' }))) return;
      await group.call('PATCH', `members/${m.id}`, { rank: v });
      again();
    }));
  });
}

function quitDialog(link, members, again) {
  const c = link.clan, alone = members.length < 2, chief = link.me.rank === 'chief', next = members.find((m) => m.rank === 'deputy' && m.id !== link.me.id);
  const say = alone ? 'Vous êtes la dernière personne : le clan disparaît avec votre départ.' : chief ? `${next ? next.name : 'La personne la plus ancienne'} deviendra chef. Pour choisir, donnez d’abord le clan avec « Gérer ».` : c.kind === 'private' ? 'Pour revenir, il faudra une invitation.' : 'Vous pourrez revenir plus tard.';
  const m = modal({ title: `Quitter « ${c.name} »`, content: `<p>${esc(say)} Vos records sont gardés, mais ne comptent plus dans les classements du clan.</p>
    <label class="check"><input type="checkbox" id="clMine"><span>Retirer aussi les parcours que j’ai partagés avec le clan</span></label>
    <div class="row end gap" style="margin-top:16px">${chief && !alone ? `<button class="btn ghost danger" id="clEnd">Dissoudre le clan</button><span class="grow"></span>` : ''}<button class="btn ghost" id="clNo">Annuler</button><button class="btn danger" id="clYes">Quitter</button></div>` });
  m.body.querySelector('#clNo').onclick = () => m.close();
  act(m.body.querySelector('#clYes'), async () => {
    await group.call('POST', 'quit', { routes: m.body.querySelector('#clMine').checked });
    m.close();
    again();
  });
  act(m.body.querySelector('#clEnd'), async () => {
    if (!(await confirmDialog(`Dissoudre « ${c.name} » ? Ses ${members.length} membres se retrouvent sans clan, tout de suite et pour toujours.`, { ok: 'Dissoudre', danger: true }))) return;
    await group.call('DELETE', `clans/${c.id}`);
    m.close();
    again();
  });
}

function noClan(box, { link, live, again, go }) {
  box.innerHTML = `
    <div class="cl-start">
      <section class="card gr-part"><h3>${icon('plus', 18)} Créer un clan</h3><p class="muted small">Un nom, un sigle, un blason. Vous en êtes le chef et vous choisissez qui entre.</p><div><button class="btn primary" id="clNew">Créer mon clan</button></div></section>
      <section class="card gr-part"><h3>${icon('search', 18)} Trouver un clan</h3><p class="muted small">Les clans publics et ceux sur demande.</p><div><button class="btn" id="clFind">Voir les clans</button></div></section>
      <section class="card gr-part"><h3>${icon('users', 18)} J’ai une invitation</h3><p class="muted small">Collez la ligne ou le code reçu.</p><div class="row gap"><input class="input grow" id="clCode" placeholder="XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false"><button class="btn" id="clUse">Entrer</button></div></section>
    </div>
    <p class="muted small">On ne peut être que dans un seul clan à la fois. En changer garde vos records.</p>`;
  const $ = (s) => box.querySelector(s);
  act($('#clNew'), () => clanForm(null, { onDone: again }));
  act($('#clFind'), () => go('clans'));
  act($('#clUse'), async () => {
    const v = $('#clCode').value.trim();
    if (!v) return toast('Collez d’abord l’invitation.', 'warn');
    if (/^https?:/.test(v) && !v.startsWith(link.url + '#')) return toast('Cette invitation vient d’un autre serveur.', 'warn', 6000);
    const { clan } = await group.call('POST', 'codes', { code: v.split('#').pop() });
    if (clan) toast(`Bienvenue dans « ${clan.name} » !`, 'ok');
    if (live()) again();
  });
}

// ------------------------------------------------------------- find a clan --
const find = { q: '' };
export async function clansPage(box, { link, live, again, go }) {
  box.innerHTML = `<div class="toolbar"><label class="search">${icon('search', 16)}<input class="input" id="clQ" placeholder="Nom ou sigle d’un clan" value="${esc(find.q)}"></label><span class="grow"></span>${link.clan ? '' : `<button class="btn primary" id="clNew">${icon('plus', 15)} Créer un clan</button>`}</div><div class="cl-list" id="clList"><div class="spinner"></div></div><div class="row center" id="clMore"></div>`;
  const $ = (s) => box.querySelector(s), here = box.firstElementChild;
  let run = 0, page = 0;
  const load = async (more) => {
    const mine = ++run;
    page = more ? page + 1 : 0;
    try {
      const r = await group.call('GET', `clans?q=${encodeURIComponent(find.q)}&page=${page}`);
      if (mine !== run || !live() || !here.isConnected) return;
      const html = r.clans.map((c) => `<button class="card cl-card" data-id="${esc(c.id)}">${crest(c.look, 46)}<span class="grow"><b>${esc(c.name)} <span class="cl-tag">${esc(c.tag)}</span></b><small>${kindName(c.kind)} · ${c.size >= r.most ? 'complet' : plural(c.size, 'membre')}</small></span>${link.clan && c.id === link.clan.id ? '<span class="badge">Mon clan</span>' : c.asked ? '<span class="badge dim">Demande envoyée</span>' : ''}</button>`).join('');
      if (more) $('#clList').insertAdjacentHTML('beforeend', html);
      else $('#clList').innerHTML = html || `<div class="empty">${find.q ? 'Aucun clan ne correspond.' : 'Aucun clan ouvert pour l’instant. Créez le premier !'}</div>`;
      $('#clMore').innerHTML = r.more ? '<button class="btn">Voir plus de clans</button>' : '';
      act($('#clMore button'), () => load(true));
      box.querySelectorAll('.cl-card').forEach((b) => (b.onclick = () => clanSheet(b.dataset.id, { link, again, go }).catch(failed)));
    } catch (e) {
      if (mine === run && here.isConnected) $('#clList').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>${esc(e.message)}</span></div>`;
    }
  };
  let wait = 0;
  $('#clQ').oninput = (e) => {
    find.q = e.target.value.trim();
    clearTimeout(wait);
    wait = setTimeout(() => load(false), 300);
  };
  act($('#clNew'), () => clanForm(null, { onDone: () => go('clan') }));
  await load(false);
}

async function clanSheet(id, { link, again, go }) {
  const { clan: c, members, most } = await group.call('GET', `clans/${id}`), mine = link.clan && link.clan.id === id, full = c.size >= most;
  const button = mine ? `<button class="btn primary" id="csGo">Ouvrir mon clan</button>` : link.clan ? '' : full ? '<span class="badge dim">Complet</span>' : c.asked ? '<button class="btn" id="csNo">Annuler ma demande</button>' : `<button class="btn primary" id="csIn">${c.kind === 'public' ? 'Entrer dans ce clan' : 'Demander à entrer'}</button>`;
  const m = modal({ title: 'Clan', content: `${head(c)}${link.clan && !mine ? `<p class="muted small">Pour entrer ici, quittez d’abord « ${esc(link.clan.name)} » : on n’a qu’un clan à la fois.</p>` : ''}
    ${!link.clan && !full && !c.asked && c.kind === 'ask' ? '<label class="inline-label">Un mot pour le chef (facultatif)<input class="input" id="csWords" maxlength="200"></label>' : ''}
    <div class="list cl-members">${members.map((x) => `<div class="list-row"><div>${shirt(x)} <b>${esc(x.name)}</b>${rankBadge(x)}</div>${x.id === link.me.id ? '' : `<button class="icon-btn" data-flag="${esc(x.id)}" title="Signaler cette personne" aria-label="Signaler ${esc(x.name)}">${icon('flag', 14)}</button>`}</div>`).join('')}</div><div class="row end gap" style="margin-top:14px">${mine ? '' : `<button class="btn ghost" id="csFlag">${icon('flag', 15)} Signaler le clan</button><span class="grow"></span>`}${button}</div>` });
  const $ = (s) => m.body.querySelector(s);
  act($('#csFlag'), () => reportDialog(`clans/${id}`, `le clan « ${c.name} »`));
  m.body.querySelectorAll('[data-flag]').forEach((b) => act(b, () => reportDialog(`riders/${b.dataset.flag}`, `« ${members.find((x) => x.id === b.dataset.flag).name} »`)));
  act($('#csGo'), () => {
    m.close();
    go('clan');
  });
  act($('#csIn'), async () => {
    const r = await group.call('POST', `clans/${id}/join`, { words: $('#csWords') ? $('#csWords').value : '' });
    m.close();
    toast(r.joined ? `Bienvenue dans « ${c.name} » !` : 'Demande envoyée. Vous entrez dès que le chef accepte.', 'ok', 6000);
    if (r.joined) go('clan');
    else again();
  });
  act($('#csNo'), async () => {
    await group.call('DELETE', `clans/${id}/join`);
    m.close();
    again();
  });
}

// ---------------------------------------------------------- create, change --
export function clanForm(c, { onDone }) {
  const look = { ...(c ? c.look : { ...FIRST_LOOK, shape: Math.floor(Math.random() * SHAPE_COUNT), sign: Math.floor(Math.random() * SIGN_COUNT) }) };
  const m = modal({
    title: c ? 'Modifier le clan' : 'Créer un clan', wide: true,
    content: `<div class="cl-form">
      <div class="cl-look"><div id="cfCrest"></div>
        <div class="cl-colors"><label>Dessin<input type="color" id="cfA" value="${esc(look.a)}"></label><label>Fond<input type="color" id="cfB" value="${esc(look.b)}"></label></div>
        <div class="cl-pick" id="cfShapes"></div><div class="cl-pick" id="cfSigns"></div></div>
      <div class="form">
        <label>Nom du clan<input class="input" id="cfName" maxlength="30" value="${esc(c ? c.name : '')}"></label>
        <label>Sigle, de 2 à 5 lettres ou chiffres<input class="input" id="cfTag" maxlength="5" value="${esc(c ? c.tag : '')}" style="text-transform:uppercase"></label>
        <label>Description (facultatif)<textarea class="input" id="cfAbout" maxlength="300" rows="3">${esc(c ? c.about : '')}</textarea></label>
        <div class="cl-kinds">${KINDS.map(([v, name, say]) => `<label class="check"><input type="radio" name="cfKind" value="${v}" ${v === (c ? c.kind : 'ask') ? 'checked' : ''}><span><b>${name}</b><small>${say}</small></span></label>`).join('')}</div>
        <div class="row end gap"><button class="btn ghost" id="cfNo">Annuler</button><button class="btn primary" id="cfGo">${icon('check', 16)} ${c ? 'Enregistrer' : 'Créer le clan'}</button></div>
      </div></div>`,
  });
  const $ = (s) => m.body.querySelector(s);
  const paint = () => {
    $('#cfCrest').innerHTML = crest(look, 130);
    for (const [host, key, n] of [['#cfShapes', 'shape', SHAPE_COUNT], ['#cfSigns', 'sign', SIGN_COUNT]]) {
      $(host).innerHTML = Array.from({ length: n }, (_, i) => `<button type="button" class="${look[key] === i ? 'on' : ''}" data-i="${i}" aria-label="${key === 'shape' ? 'Forme' : 'Dessin'} ${i + 1}">${crest({ ...look, [key]: i }, 30)}</button>`).join('');
      $(host).querySelectorAll('button').forEach((b) => (b.onclick = () => {
        look[key] = +b.dataset.i;
        paint();
      }));
    }
  };
  for (const [s, k] of [['#cfA', 'a'], ['#cfB', 'b']]) $(s).oninput = (e) => {
    look[k] = e.target.value;
    paint();
  };
  paint();
  $('#cfNo').onclick = () => m.close();
  act($('#cfGo'), async () => {
    const body = { name: $('#cfName').value.trim(), tag: $('#cfTag').value.trim(), about: $('#cfAbout').value, kind: m.body.querySelector('[name=cfKind]:checked').value, look };
    if (body.name.length < 3) return toast('Le nom du clan fait au moins 3 lettres.', 'warn');
    if (!/^[a-z0-9]{2,5}$/i.test(body.tag)) return toast('Le sigle fait de 2 à 5 lettres ou chiffres, sans accent.', 'warn');
    await group.call(c ? 'PATCH' : 'POST', c ? `clans/${c.id}` : 'clans', body);
    m.close();
    toast(c ? 'Le clan est à jour.' : `Le clan « ${body.name} » est créé.`, 'ok');
    onDone();
  });
}
