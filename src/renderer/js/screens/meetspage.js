// Riding together: the rides that are planned or under way, the window that proposes
// one, and the way in. (During the ride: ride/together.js)
import { api } from '../api.js';
import { app } from '../ctx.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum } from '../ui/format.js';
import { Route } from '../route/route.js';
import * as group from '../cloud/group.js';
import { openLive } from '../cloud/live.js';
import { act, plural } from './clanpage.js';
import { takeRoute } from './friendroute.js';

const MIN = 6e4, HOUR = 36e5, LOADS = 45; // LOADS: s, about, before one can ride
const clock = dateFormat({ hour: '2-digit', minute: '2-digit' }), day = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const pad = (n) => String(n).padStart(2, '0');
const local = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const span = (ms) => {
  const m = Math.max(1, Math.round(ms / MIN));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${pad(m % 60)}` : ''}`;
};
const when = (at, now) => {
  const same = new Date(at).toDateString() === new Date(now).toDateString();
  if (at <= now) return `En route depuis ${span(now - at)}`;
  return `${same ? 'Aujourd’hui' : day(at).replace(/^./, (c) => c.toUpperCase())} à ${clock(at)}${at - now < 12 * HOUR ? ` · dans ${span(at - now)}` : ''}`;
};

export async function meetsPage(box, { link, live, again }) {
  const lead = !!link.clan && link.me.rank !== 'member';
  let timer = 0, drawn = '';
  const show = async () => {
    clearTimeout(timer);
    const { meets, now } = await group.call('GET', 'meets');
    if (!live()) return;
    const card = (t) => {
      const soon = t.at - now <= HOUR / 2, mine = t.host === link.me.id;
      return `<section class="card gr-part mt-card" data-id="${esc(t.id)}">
        <div class="row between wrap gap"><div><h3>${esc(t.name)}</h3><p class="mt-when ${t.at <= now ? 'on' : ''}">${icon('clock', 15)} ${esc(when(t.at, now))}</p>
          <p class="muted small">${t.laps > 1 ? `${t.laps} tours · ` : ''}${fmtKm(t.distance * t.laps * (t.laps > 1 && !t.closed ? 2 : 1), 1)} · proposée par ${esc(t.hostName)} · ${t.inside ? 'mon clan' : 'tout le monde'}</p></div>
          <div class="row gap wrap">${soon ? `<button class="btn primary" data-in>${icon('bike', 16)} Entrer</button>` : `<button class="btn ${t.mine ? '' : 'primary'}" data-come="${t.mine ? 0 : 1}">${t.mine ? `${icon('check', 15)} Je viens` : 'Je viens'}</button>`}${mine || link.me.role === 'owner' || (t.inside && lead) ? `<button class="icon-btn" data-drop title="Annuler cette sortie" aria-label="Annuler cette sortie">${icon('trash', 15)}</button>` : ''}</div></div>
        <div class="mt-who">${t.who.map((w) => `<span><i class="gr-shirt" style="background:${esc(w.shirt || '#9aa7c7')}"></i>${esc(w.name)}</span>`).join('')}${t.coming > t.who.length ? `<span class="muted">et ${plural(t.coming - t.who.length, 'autre')}</span>` : ''}${t.coming ? '' : '<span class="muted">Personne d’annoncé pour l’instant.</span>'}</div>
      </section>`;
    };
    const html = `<div class="toolbar"><p class="muted grow">Tout le monde part au même moment, sur la même route, et se voit rouler en direct.</p><button class="btn primary" id="mtNew">${icon('plus', 15)} Proposer une sortie</button></div>
      ${meets.length ? meets.map(card).join('') : `<div class="empty">Aucune sortie prévue. Proposez la première : elle peut partir dans cinq minutes.</div>`}`;
    if (html !== drawn) {
      box.innerHTML = drawn = html;
      act(box.querySelector('#mtNew'), () => proposeMeet({ link, onDone: again }));
      box.querySelectorAll('.mt-card').forEach((el) => {
        const t = meets.find((x) => x.id === el.dataset.id), $ = (s) => el.querySelector(s);
        act($('[data-in]'), () => enterMeet(t, link));
        act($('[data-come]'), async () => {
          await group.call($('[data-come]').dataset.come === '1' ? 'POST' : 'DELETE', `meets/${t.id}/come`, $('[data-come]').dataset.come === '1' ? {} : undefined);
          await show();
        });
        act($('[data-drop]'), async () => {
          if (!(await confirmDialog(`Annuler la sortie « ${t.name} » ?`, { ok: 'Annuler la sortie', cancel: 'Garder', danger: true }))) return;
          await group.call('DELETE', `meets/${t.id}`);
          await show();
        });
      });
    }
    timer = setTimeout(() => live() && !document.hidden && show().catch(() => {}), 20000);
  };
  await show();
}

// route: the one to ride (null: chosen in the window)
export async function proposeMeet({ link, route = null, onDone = () => {} }) {
  const list = route ? [route] : (await group.call('GET', 'routes')).routes.filter((r) => r.clan !== '-');
  if (!list.length) return toast('Partagez d’abord un parcours avec « Partager un parcours ».', 'warn', 7000);
  const m = modal({
    title: 'Rouler ensemble',
    content: `<div class="form cl-one">
      <label>Parcours<select class="input" id="mtRoute">${list.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance, 1)}</option>`).join('')}</select></label>
      <label>Départ<select class="input" id="mtWhen"><option value="5">Dans 5 minutes</option><option value="10">Dans 10 minutes</option><option value="15" selected>Dans 15 minutes</option><option value="30">Dans 30 minutes</option><option value="60">Dans une heure</option><option value="">Choisir le jour et l’heure…</option></select></label>
      <label id="mtAtBox" hidden>Jour et heure<input class="input" type="datetime-local" id="mtAt" value="${local(Math.ceil((Date.now() + HOUR) / (15 * MIN)) * 15 * MIN)}"></label>
      <label><span id="mtLapsName">Tours</span><input class="input" type="number" min="1" max="50" value="1" id="mtLaps"></label>
      <label>Pour<select class="input" id="mtTo"></select></label>
      <p class="muted small" id="mtSay"></p>
      <div class="row end gap"><button class="btn ghost" id="mtNo">Annuler</button><button class="btn primary" id="mtGo">${icon('check', 16)} Proposer</button></div></div>`,
  });
  const $ = (s) => m.body.querySelector(s), now = () => list.find((r) => r.id === $('#mtRoute').value);
  const paint = () => {
    const r = now(), was = $('#mtTo').value, laps = Math.max(1, Math.min(50, Math.round(+$('#mtLaps').value) || 1));
    $('#mtTo').innerHTML = `${link.clan ? '<option value="clan">Mon clan</option>' : ''}${r.clan === null ? '<option value="all">Tout le monde</option>' : ''}`;
    if ([...$('#mtTo').options].some((o) => o.value === was)) $('#mtTo').value = was;
    $('#mtLapsName').textContent = r.closed ? 'Tours' : 'Fois (aller-retour à partir de 2)';
    $('#mtAtBox').hidden = $('#mtWhen').value !== '';
    $('#mtSay').textContent = `${fmtKm(r.distance * (laps > 1 && !r.closed ? 2 : 1) * laps, 1)}, ${fmtNum(r.ascent * laps)} m de dénivelé environ. On peut entrer une demi-heure avant, et rejoindre les autres en route.${r.clan === null ? '' : ' Ce parcours n’est partagé qu’avec le clan.'}`;
  };
  for (const s of ['#mtRoute', '#mtWhen', '#mtLaps']) $(s).oninput = paint;
  paint();
  $('#mtNo').onclick = () => m.close();
  act($('#mtGo'), async () => {
    const w = $('#mtWhen').value, at = w ? Date.now() + +w * MIN : +new Date($('#mtAt').value);
    if (!(at > Date.now() - MIN)) return toast('Choisissez un départ à venir.', 'warn');
    if (!$('#mtTo').value) return toast('Ce parcours n’est partagé avec personne.', 'warn');
    await group.call('POST', 'meets', { route: $('#mtRoute').value, laps: Math.max(1, Math.min(50, Math.round(+$('#mtLaps').value) || 1)), at, to: $('#mtTo').value });
    m.close();
    toast('Sortie proposée. Elle est dans « Rouler ensemble ».', 'ok', 5000);
    onDone();
  });
}

// The same road for everybody: the points that were shared, even where my own copy
// begins earlier (the place that is hidden from the others)
async function roadOf(id) {
  const d = await group.detailOf(id, true), own = (await api.routes.list()).find((r) => r.cloud && r.cloud.id === id);
  const doc = own ? await api.routes.get(own.id) : await takeRoute(d);
  const mine = new Route(doc), [a, b] = [doc.points[0], d.points[0]], same = Math.abs(mine.length - d.route.length) < 5 && Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180)) * 111195 < 5;
  if (same) return { doc, route: mine };
  const { sections, portions, ...rest } = doc, routeDoc = { ...rest, points: d.points };
  return { doc: routeDoc, route: new Route(routeDoc) };
}

export async function enterMeet(t, link) {
  if (!app.devices.hasPowerSource) return toast('Connectez un home trainer ou un capteur de puissance dans « Appareils », ou activez le simulateur.', 'warn', 7000);
  const { doc, route } = await roadOf(t.route), live = await openLive(t.id);
  try {
    const opts = { start: 0, end: route.length, mode: live.laps > 1 ? (route.closed ? 'loop' : 'outback') : 'once', laps: live.laps };
    let from = 0;
    // they are on their way: beside the last one of them, where that one will be once the landscape is there
    const riding = live.others.others.filter((r) => r.state === 1 || r.state === 2);
    if (live.time() - live.at > 20000 && riding.length && opts.mode === 'once') {
      const last = riding.reduce((a, r) => (r.s < a.s ? r : a)), to = Math.min(route.length - 500, last.s + last.v * LOADS);
      if (to > 300) {
        const go = await joinWhere(t, to);
        if (go === null) return void live.close();
        if (go) from = opts.start = to;
      }
    }
    app.openRide({ routeDoc: doc, route, pathOpts: opts, workout: null, erg: false, meet: { live, from, name: link.me.name } });
  } catch (e) {
    live.close();
    throw e;
  }
}
// -> true: with them, false: from the start, null: not at all
const joinWhere = (t, to) => new Promise((done) => {
  const m = modal({
    title: t.name,
    content: `<p>Les autres sont déjà en route, vers le kilomètre ${fmtNum(to / 1000, 1)}.</p><p class="muted small">En les rejoignant, vous roulez avec eux jusqu’à l’arrivée, sans place dans le classement.</p>
      <div class="row end gap"><button class="btn" id="mjStart">Partir du début</button><button class="btn primary" id="mjWith">${icon('users', 15)} Les rejoindre</button></div>`,
    onClose: () => done(null),
  });
  const say = (v) => () => {
    done(v);
    m.close();
  };
  m.body.querySelector('#mjStart').onclick = say(false);
  m.body.querySelector('#mjWith').onclick = say(true);
});
