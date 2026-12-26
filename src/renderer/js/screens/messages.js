// « Messages », in the clans: the talk of my clan, and those with one person at a time.
import { state } from '../state.js';
import { confirmDialog, esc, modal, promptDialog, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { crest } from '../ui/crest.js';
import { dateFormat } from '../ui/format.js';
import * as group from '../cloud/group.js';
import { look, reading, waiting } from '../cloud/inbox.js';
import { act } from './clanpage.js';

const clock = dateFormat({ hour: '2-digit', minute: '2-digit' }), day = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' }), small = dateFormat({ day: 'numeric', month: 'short' });
const today = (t) => new Date(t).toDateString() === new Date().toDateString();
const shortTime = (t) => (today(t) ? clock(new Date(t)) : small(new Date(t)));
const shirt = (m) => `<i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(m.shirt || '') ? m.shirt : '#9aa7c7'}"></i>`;
const FAST = 8000, SLOW = 30000, AWAKE = 4 * 6e4; // ms between two looks, while one talks and after
let wanted = null, draft = {};

// The conversation to open next: 'clan' or the key of a rider
export const talkWith = (who) => (wanted = who);

export async function messagesPage(box, { link, live }) {
  const me = link.me, lead = !!link.clan && me.rank !== 'member';
  let open = wanted || (link.clan ? 'clan' : null), list = [], clan = null, shown = [], who = null, why = null, more = false, timer = 0, alive = 0, run = 0;
  wanted = null;
  box.innerHTML = `<div class="ms">
    <aside class="card ms-side"><button class="btn primary" id="msNew">${icon('edit', 15)} Écrire à quelqu’un</button><div class="ms-list" id="msList"></div></aside>
    <section class="card ms-main" id="msMain"></section></div>`;
  const $ = (s) => box.querySelector(s), fail = (e) => toast(e.message, 'error', 8000);

  async function names() {
    const r = await group.call('GET', 'talks');
    if (!live()) return;
    list = r.talks;
    clan = r.clan;
    side();
  }
  function side() {
    const row = (id, head, words, at, n, on) => `<button class="ms-one${on ? ' on' : ''}${n ? ' new' : ''}" data-id="${esc(id)}">${head}<span class="ms-last">${esc(words)}</span><time>${at ? esc(shortTime(at)) : ''}</time>${n ? `<b class="cl-dot">${n > 99 ? '99+' : n}</b>` : ''}</button>`;
    $('#msList').innerHTML = (link.clan ? row('clan', `<span class="ms-who">${crest(link.clan.look, 26)} <b>${esc(link.clan.name)}</b></span>`, clan ? `${clan.name} : ${clan.words}` : 'La discussion du clan', clan && clan.last, open === 'clan' ? 0 : waiting().chat, open === 'clan') : '')
      + list.map((t) => row(t.id, `<span class="ms-who">${shirt(t)} <b>${esc(t.name)}</b>${t.tag ? ` <span class="cl-tag">${esc(t.tag)}</span>` : ''}</span>`, `${t.mine ? 'Vous : ' : ''}${t.words}`, t.last, t.id === open ? 0 : t.n, t.id === open)).join('')
      || '<p class="muted small ms-none">Vos conversations seront ici.</p>';
    box.querySelectorAll('.ms-one').forEach((b) => (b.onclick = () => void show(b.dataset.id).catch(fail)));
  }

  const line = (m, was) => {
    const mine = m.member === me.id, date = !was || new Date(was.created).toDateString() !== new Date(m.created).toDateString(), same = !date && was.member === m.member && m.created - was.created < 5 * 6e4;
    return `${date ? `<div class="ms-day">${today(m.created) ? 'Aujourd’hui' : esc(day(new Date(m.created)))}</div>` : ''}
      <div class="ms-msg${mine ? ' mine' : ''}${same ? ' same' : ''}" data-m="${esc(m.id)}">
        ${!mine && open === 'clan' && !same ? `<button class="ms-name" data-to="${esc(m.member)}" title="Lui écrire">${shirt(m)} ${esc(m.name)}</button>` : ''}
        <div class="ms-row"><p>${esc(m.words)}</p><button class="icon-btn ms-act" title="${mine ? 'Effacer' : 'Plus'}" aria-label="${mine ? 'Effacer ce message' : 'Signaler, bloquer'}">${icon(mine ? 'trash' : 'more', 14)}</button></div>
        <time>${clock(new Date(m.created))}</time></div>`;
  };
  function lines(stay) {
    const el = $('#msLines');
    if (!el) return;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 60, from = el.scrollHeight - el.scrollTop;
    el.innerHTML = `${more ? '<div class="ms-more"><button class="btn sm" id="msOld">Messages plus anciens</button></div>' : ''}${shown.map((m, i) => line(m, shown[i - 1])).join('') || `<p class="muted ms-none">${open === 'clan' ? 'Personne n’a encore écrit. Dites bonjour !' : 'Aucun message pour l’instant.'}</p>`}`;
    el.scrollTop = stay ? el.scrollHeight - from : end || !shown.length ? el.scrollHeight : el.scrollTop;
    act($('#msOld'), older);
    el.querySelectorAll('[data-to]').forEach((b) => (b.onclick = () => void show(b.dataset.to).catch(fail)));
    el.querySelectorAll('.ms-act').forEach((b) => (b.onclick = () => choices(shown.find((m) => m.id === b.closest('[data-m]').dataset.m))));
  }
  const way = () => (open === 'clan' ? 'chat' : `talks/${open}`);
  const add = (l) => {
    const known = new Set(shown.map((m) => m.id)), fresh = l.filter((m) => !known.has(m.id));
    shown = [...shown, ...fresh].sort((a, b) => a.created - b.created);
    return fresh.length;
  };

  async function show(id) {
    const mine = ++run, now = () => live() && mine === run;
    clearTimeout(timer);
    open = id;
    shown = [];
    reading(open);
    side();
    if (!open) return void ($('#msMain').innerHTML = `<div class="empty ms-none">${icon('users', 34)}<p>Choisissez une conversation, ou écrivez à quelqu’un de votre clan.</p></div>`);
    $('#msMain').innerHTML = '<div class="spinner"></div>';
    const r = await group.call('GET', way());
    if (!now()) return;
    who = r.who || null;
    why = r.why || null;
    more = r.more;
    shown = r.messages;
    alive = Date.now();
    frame();
    void look(); // (what was waiting here is read)
    const t = list.find((x) => x.id === open);
    if (t) t.n = 0;
    side();
    plan(mine);
  }
  function frame() {
    const clanOpen = open === 'clan';
    $('#msMain').innerHTML = `
      <header class="ms-head">${clanOpen ? `${crest(link.clan.look, 34)}<div class="grow"><b>${esc(link.clan.name)}</b><small>Tout le clan lit cette discussion</small></div>`
        : `${shirt(who)}<div class="grow"><b>${esc(who.name)}</b>${who.tag ? ` <span class="cl-tag">${esc(who.tag)}</span>` : ''}<small>Conversation privée</small></div>
          <button class="btn sm ghost" id="msBlock">${who.blocked ? 'Débloquer' : 'Bloquer'}</button><button class="btn sm ghost" id="msWipe">${icon('trash', 14)} Effacer</button>`}</header>
      <div class="ms-lines" id="msLines" tabindex="0" aria-live="polite"></div>
      ${why ? `<p class="ms-why muted">${icon('info', 15)} ${esc(why)}</p>` : `<form class="ms-write" id="msForm"><textarea class="input" id="msText" rows="1" maxlength="1000" placeholder="${clanOpen ? 'Écrire au clan' : `Écrire à ${esc(who.name)}`}"></textarea><button class="btn primary" id="msSend">${icon('up', 16)} Envoyer</button></form>`}`;
    lines();
    $('#msLines').scrollTop = 1e9;
    act($('#msWipe'), async () => {
      if (!(await confirmDialog(`Effacer la conversation avec ${who.name} ? Elle disparaît chez vous. L’autre personne garde la sienne.`, { ok: 'Effacer', danger: true }))) return;
      await group.call('DELETE', `talks/${who.id}`);
      delete draft[who.id];
      open = link.clan ? 'clan' : null;
      await names();
      await show(open);
    });
    act($('#msBlock'), () => block(who.id, who.name, who.blocked));
    const t = $('#msText');
    if (!t) return;
    const grow = () => {
      t.style.height = 'auto';
      t.style.height = `${Math.min(130, t.scrollHeight + 2)}px`;
    };
    t.value = draft[open] || '';
    grow();
    t.oninput = () => {
      draft[open] = t.value;
      alive = Date.now();
      grow();
    };
    t.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      $('#msForm').requestSubmit();
    };
    $('#msForm').onsubmit = async (e) => {
      e.preventDefault();
      const words = t.value.trim(), to = open, go = $('#msSend');
      if (!words || go.disabled) return;
      go.disabled = true;
      try {
        const m = await group.call('POST', way(), { words });
        delete draft[to];
        if (!live() || to !== open) return;
        t.value = '';
        grow();
        add([m]);
        lines();
        $('#msLines').scrollTop = 1e9;
        alive = Date.now();
        void names().catch(() => {});
      } catch (x) {
        fail(x);
      } finally {
        go.disabled = false;
        if (t.isConnected) t.focus();
      }
    };
    t.focus({ preventScroll: true });
  }
  async function older() {
    const mine = run, r = await group.call('GET', `${way()}?before=${shown[0].created}`);
    if (!live() || mine !== run) return;
    more = r.more;
    add(r.messages);
    lines(true);
  }
  // What came since, more often while somebody talks
  function plan(mine) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!live() || mine !== run) return;
      if (!document.hidden) {
        try {
          const last = shown.length ? shown[shown.length - 1].created : 0, r = await group.call('GET', `${way()}${last ? `?after=${last}` : ''}`);
          if (!live() || mine !== run) return;
          if (add(r.messages)) {
            alive = Date.now();
            lines();
            void names().catch(() => {});
          }
        } catch (e) {
          console.warn('messages', e.message);
        }
      }
      plan(mine);
    }, Date.now() - alive < AWAKE ? FAST : SLOW);
  }

  async function block(id, name, was) {
    if (!was && !(await confirmDialog(`Bloquer ${name} ? Ses messages privés n’arrivent plus, et ceux du clan vous sont cachés. Cette personne ne le saura pas.`, { ok: 'Bloquer', danger: true }))) return;
    await group.call(was ? 'DELETE' : 'POST', `blocks/${id}`, was ? undefined : {});
    toast(was ? `${name} peut de nouveau vous écrire.` : `${name} ne peut plus vous écrire.`, 'ok');
    await names();
    await show(open);
  }
  async function erase(m) {
    await group.call('DELETE', `words/${m.id}`);
    shown = shown.filter((x) => x.id !== m.id);
    lines(true);
    void names().catch(() => {});
  }
  function choices(m) {
    if (!m) return;
    if (m.member === me.id) return void confirmDialog('Effacer ce message pour tout le monde ?', { ok: 'Effacer', danger: true }).then((yes) => yes && erase(m).catch(fail));
    const name = m.name || who.name;
    const d = modal({ title: name, content: `<div class="cl-does"><p class="ms-quote">${esc(m.words)}</p>
      ${open === 'clan' ? `<button class="btn" data-v="to">${icon('edit', 15)} Lui écrire en privé</button>${lead ? `<button class="btn" data-v="drop">${icon('trash', 15)} Retirer ce message du clan</button>` : ''}` : ''}
      <button class="btn" data-v="tell">${icon('flag', 15)} Signaler ce message</button><small>La personne qui gère le serveur lira ce message, et lui seul.</small>
      <button class="btn danger" data-v="cut">${icon('x', 15)} Bloquer</button></div>` });
    d.body.querySelectorAll('button').forEach((b) => act(b, async () => {
      d.close();
      if (b.dataset.v === 'to') return show(m.member);
      if (b.dataset.v === 'drop') return erase(m);
      if (b.dataset.v === 'cut') return block(m.member, name, false);
      const reason = await promptDialog('Pourquoi signaler ce message ?', '');
      if (!reason) return;
      await group.call('POST', `words/${m.id}/report`, { reason });
      toast('Signalement envoyé. Vous verrez ici ce qui a été décidé.', 'ok');
    }));
  }

  act($('#msNew'), async () => {
    const { members } = await group.call('GET', 'members'), others = members.filter((m) => m.id !== me.id);
    if (!others.length) return toast(link.clan ? 'Vous êtes la seule personne de votre clan pour l’instant : invitez quelqu’un.' : 'On s’écrit entre membres d’un même clan. Rejoignez d’abord un clan.', 'info', 7000);
    const d = modal({ title: 'Écrire à…', content: `<div class="list cl-members">${others.map((m) => `<button class="list-row ms-pick" data-id="${esc(m.id)}"><div>${shirt(m)} <b>${esc(m.name)}</b></div>${icon('chevron', 15)}</button>`).join('')}</div>` });
    d.body.querySelectorAll('.ms-pick').forEach((b) => (b.onclick = () => {
      d.close();
      void show(b.dataset.id).catch(fail);
    }));
  });
  await names();
  if (live()) await show(open);
}

// Who may write to me, whether I am told, and those I have blocked: in « Mon compte »
export async function mailBox(el) {
  const [{ pm }, { blocks }] = await Promise.all([group.call('GET', 'talks'), group.call('GET', 'blocks')]), S = state.settings, tell = { on: true, ride: true, ...S.cloudTell };
  if (!el.isConnected) return;
  el.innerHTML = `<h3>${icon('talk', 18)} Mes messages</h3>
    <label>Qui peut m’écrire<select class="input" id="msPm">${[['clan', 'Les membres de mon clan'], ['all', 'Toutes les personnes du serveur'], ['none', 'Personne (sauf à qui j’écris)']].map(([v, n]) => `<option value="${v}"${v === pm ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" id="msTell" ${tell.on ? 'checked' : ''}><span><b>M’annoncer les messages et les nouvelles du clan</b><small>Un petit mot en bas de l’écran, et une notification de Windows si le logiciel est derrière une autre fenêtre.</small></span></label>
    <label class="check"><input type="checkbox" id="msRide" ${tell.ride ? 'checked' : ''} ${tell.on ? '' : 'disabled'}><span><b>Aussi pendant une sortie</b></span></label>
    ${blocks.length ? `<div class="list">${blocks.map((b) => `<div class="list-row"><div>${shirt(b)} ${esc(b.name)} <span class="muted small">ne peut plus vous écrire</span></div><button class="btn sm" data-free="${esc(b.id)}">Débloquer</button></div>`).join('')}</div>` : ''}`;
  const $ = (s) => el.querySelector(s);
  $('#msPm').onchange = () => group.call('PATCH', 'mail', { pm: $('#msPm').value }).then(() => toast('C’est noté.', 'ok'), (e) => toast(e.message, 'error', 8000));
  $('#msTell').onchange = $('#msRide').onchange = () => {
    S.cloudTell = { on: $('#msTell').checked, ride: $('#msRide').checked };
    $('#msRide').disabled = !S.cloudTell.on;
    void state.save();
  };
  el.querySelectorAll('[data-free]').forEach((b) => act(b, async () => {
    await group.call('DELETE', `blocks/${b.dataset.free}`);
    await mailBox(el);
  }));
}
