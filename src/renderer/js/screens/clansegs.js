// « Clans », page « Segments »: the portions of road that the clan shares, the first ones on
// each of them, and what puts mine there.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum, fmtTime } from '../ui/format.js';
import { gradeColor } from '../ui/charts.js';
import { fold } from '../route/folders.js';
import { freeView } from '../views/cards.js';
import { viewAdded } from '../views/manager.js';
import { DRAWN, listSegments, saveSegment } from '../stats/segmentlib.js';
import * as group from '../cloud/group.js';
import { mayStop, stopSharing } from './friendshare.js';
import { duelOn, openShared, roadOf, viewOf } from './friendroute.js';
import { anyStrava, ownStrava } from '../cloud/ownstrava.js';
import { act, plural } from './clanpage.js';

const day = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });
export const dot = (c) => `<i class="gr-shirt" style="background:${/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#9aa7c7'}"></i>`;
// Who shared it, and when
export const authorHtml = (r, me) => `<div class="gr-author">${dot(r.shirt)} <span>Par <b>${esc(r.owner)}</b>${r.member === me.id ? ' (vous)' : ''}</span><time>${day(r.created)}</time></div>`;
export const crossHtml = (r, me) => (mayStop(r, me) ? `<button class="fav-btn gr-x" title="${r.member === me.id ? 'Ne plus partager' : 'Retirer du clan'}" aria-label="${r.member === me.id ? 'Ne plus partager' : 'Retirer du clan'} : ${esc(r.name)}">${icon('x', 17)}</button>` : '');
// The first ones, and me: « 1. X 3:21 ». duel: with a button to ride against each of them
export const podium = (r, me, duel = false) => (r.top || []).map((x) => `<li class="${x.member === me.id ? 'mine' : ''}${x.own ? ' own' : ''}"><span class="n">${x.place}</span>${dot(x.shirt)}<span class="who">${x.member === me.id ? 'Vous' : esc(x.name)}${x.own ? ' <small title="Ce temps vient de Strava : vous seul le voyez">Strava</small>' : ''}</span><b>${fmtTime(x.ms / 1000)}</b>${duel ? `<button class="icon-btn cs-duel" data-who="${esc(x.own ? 'own' : x.member)}" title="${x.member === me.id ? 'Me défier' : `Défier ${esc(x.name)}`}" aria-label="${x.member === me.id ? 'Me défier' : `Défier ${esc(x.name)}`}">${icon('bike', 15)}</button>` : ''}</li>`).join('');
// My best time of Strava among them, for me alone (nothing when I did better otherwise)
const withOwn = (r, me, e) => {
  const top = r.top || [], n = top.filter((x) => x.ms <= e.ms).length;
  if (top.some((x) => x.member === me.id && x.ms <= e.ms)) return r;
  const place = n < top.length || top.length >= r.riders ? `(${n + 1})` : '…';
  return { ...r, top: [...top.slice(0, n), { member: me.id, name: me.name, shirt: me.shirt, ms: e.ms, place, own: e }, ...top.slice(n)] };
};

// A shared segment joins my « Segments »: my passages on it are then looked for like on the others
export async function takeSegment(r) {
  const d = await group.detailOf(r.id, true);
  const meta = await saveSegment({ name: d.name, route: d.route, routeDoc: { id: DRAWN, name: `Clan · ${d.owner}` }, start: 0, end: d.route.length });
  meta.cloud = { id: r.id, by: d.owner };
  await api.segments.saveMeta(meta);
  toast(`« ${d.name} » est dans vos segments.`, 'ok', 6000, { label: 'Voir mes passages', run: () => ((app.segment = { id: meta.id }), app.navigate('segments')) });
  return meta;
}

// Why a segment of mine stays here, or null
function keptHere(s, shared, routes) {
  if (group.sharedOf(s).some((id) => shared.has(id))) return 'déjà partagé';
  if (s.cloud && !s.cloud.mine && shared.has(s.cloud.id)) return `déjà dans le clan, par ${s.cloud.by}`;
  if (routes.some((r) => r.id === s.routeId && r.source === 'strava')) return 'son itinéraire vient de Strava : recréez-le sur la carte pour le partager';
  if (s.length < 100 || s.length > 100000) return 'de 100 m à 100 km seulement';
  return null;
}

/** The dialog that shares some of my segments with my clan. only: the id of the one asked for */
export async function openShareSegments({ only = null, onDone = null } = {}) {
  if (!(await group.where()).joined) return toast('Créez d’abord votre compte dans l’onglet « Clans ».', 'info', 6000);
  const { clan } = await group.renew();
  if (!clan) return toast('Entrez d’abord dans un clan : « Clans », puis « Trouver un clan ».', 'info', 6000);
  const [segs, routes, { segs: there }] = await Promise.all([listSegments(), api.routes.list(), group.sharedRoutes()]), shared = new Set(there.filter((r) => r.clan === clan.id).map((r) => r.id));
  if (!segs.length) return toast('Vous n’avez pas encore de segment : créez-en un dans l’onglet « Segments » ou sur la carte.', 'info', 7000);
  const rows = segs.map((s) => ({ s, why: keptHere(s, shared, routes) })).sort((a, b) => (b.s.id === only) - (a.s.id === only) || !!a.why - !!b.why || a.s.name.localeCompare(b.s.name, 'fr', { numeric: true }));
  const c = group.consent();
  const m = modal({
    title: `Partager des segments avec « ${clan.name} »`,
    wide: true,
    content: `
      ${rows.length > 8 ? `<label class="search">${icon('search', 16)}<input class="input" id="csQ" placeholder="Chercher un segment"></label>` : ''}
      <div class="cs-pick">${rows.map(({ s, why }) => `<label class="check${why ? ' off' : ''}" data-n="${esc(fold(s.name))}"><input type="checkbox" value="${esc(s.id)}" ${why ? 'disabled' : s.id === only ? 'checked' : ''}><span><b>${esc(s.name)}</b><small>${fmtKm(s.length, s.length < 10000 ? 2 : 1)} · ${fmtNum(s.gain)} m D+ · ${fmtNum(s.avg, 1)} %${why ? ` · ${esc(why)}` : ''}</small></span></label>`).join('')}</div>
      ${c.records ? '' : `<label class="check cs-ok"><input type="checkbox" id="csRec" checked><span><b>Envoyer aussi mes temps sur les parcours et segments du clan</b><small>Le temps, le jour et l’allure de chaque passage, sorties déjà faites comprises. Sans cela, vous ne serez pas au classement. Cela se change dans « Mon compte ».</small></span></label>`}
      ${c.records && c.files ? '' : `<label class="check cs-ok"><input type="checkbox" id="csFiles" checked><span><b>Compter aussi les fichiers de ma montre</b><small>Les FIT, GPX et TCX donnés dans « Mon plan » : seulement leurs passages sur ce que le clan partage.</small></span></label>`}
      <p class="muted small">Le clan voit le tracé exact de chaque segment, son nom et le vôtre. Les temps qui viennent de Strava restent visibles de vous seul : c’est une règle de Strava.</p>
      <div class="row end gap"><button class="btn ghost" id="csNo">Annuler</button><button class="btn primary" id="csGo"></button></div>`,
  });
  const $ = (q) => m.body.querySelector(q), ticks = [...m.body.querySelectorAll('.cs-pick input')], picked = () => ticks.filter((t) => t.checked).map((t) => segs.find((s) => s.id === t.value));
  const count = () => {
    const n = picked().length;
    $('#csGo').disabled = !n;
    $('#csGo').innerHTML = `${icon('upload', 16)} ${n > 1 ? `Partager ${n} segments` : 'Partager'}`;
  };
  count();
  for (const t of ticks) t.onchange = count;
  if ($('#csQ')) $('#csQ').oninput = (e) => m.body.querySelectorAll('.cs-pick label').forEach((l) => (l.hidden = !l.dataset.n.includes(fold(e.target.value))));
  $('#csNo').onclick = () => m.close();
  $('#csGo').onclick = async () => {
    const list = picked(), failed = [];
    let n = 0;
    $('#csGo').disabled = true;
    try {
      const rec = $('#csRec'), files = $('#csFiles'), on = c.records || (rec && rec.checked);
      for (const s of list) {
        $('#csGo').textContent = `Envoi… ${++n} / ${list.length}`;
        try {
          await group.shareSegment(s, (await api.segments.get(s.id)).points);
        } catch (e) {
          failed.push(`« ${s.name} » : ${e.message}`);
        }
      }
      if (on && ((rec && rec.checked) || (files && files.checked))) await group.setConsent({ records: true, ...(files && files.checked ? { files: true } : {}) });
    } catch (e) {
      failed.push(e.message);
    }
    m.close();
    const ok = n - failed.length;
    if (ok > 0) toast(ok > 1 ? `${ok} segments sont partagés avec votre clan.` : 'Le segment est partagé avec votre clan.', 'ok', 5000);
    for (const f of failed.slice(0, 3)) toast(f, 'warn', 9000);
    if (onDone) onDone();
    group.soon(300);
  };
}

// -------------------------------------------------------------------- page --
let q = '';
export async function segsPage(box, { link, live, again, own, keep }) {
  if (!link.clan) {
    box.innerHTML = '<div class="empty">Les segments se partagent dans un clan : entrez dans un clan ou créez le vôtre.</div>';
    return;
  }
  box.innerHTML = '<div class="spinner"></div>';
  const me = link.me, [{ segs: all }, library, mine] = await Promise.all([group.sharedRoutes(), own(), listSegments()]);
  if (!live()) return;
  const list = all.filter((r) => r.clan === link.clan.id || r.member === me.id), c = group.consent();
  box.innerHTML = `
    ${list.length > 8 ? `<div class="toolbar"><label class="search">${icon('search', 16)}<input class="input" id="csFind" placeholder="Segment ou personne" value="${esc(q)}"></label></div>` : ''}
    ${list.length && !(c.records && c.files) ? `<div class="notice">${icon('info', 18)}<span>${c.records ? 'Les fichiers de votre montre ne comptent pas encore dans les classements du clan.' : 'Vos temps ne sont pas encore envoyés : vous n’êtes pas dans les classements.'}</span><button class="btn sm" id="csOn">${c.records ? 'Les compter' : 'Envoyer mes temps'}</button></div>` : ''}
    <div class="cards" id="csCards">${list.map((r) => cardHtml(r, me, mine.find((s) => s.cloud && s.cloud.id === r.id))).join('') || `<div class="empty">Aucun segment partagé pour l’instant.<br>Partagez une montée ou un sprint : les temps de chaque membre s’y comparent, quel que soit le parcours roulé, du moment qu’il passe par là.<div style="margin-top:14px"><button class="btn primary" id="csFirst">${icon('upload')} Partager des segments</button></div></div>`}</div>`;
  const $ = (s) => box.querySelector(s);
  if ($('#csFirst')) $('#csFirst').onclick = () => openShareSegments({ onDone: again }).catch((e) => toast(e.message, 'error', 8000));
  act($('#csOn'), async () => {
    await group.setConsent({ records: true, files: true });
    toast('Vos passages partent vers les classements du clan.', 'ok');
    await group.sync();
    again();
  });
  const find = () => box.querySelectorAll('.route-card').forEach((el) => (el.hidden = !el.dataset.n.includes(fold(q))));
  if ($('#csFind')) $('#csFind').oninput = (e) => {
    q = e.target.value;
    find();
  };
  else q = '';
  if (q) find();
  const later = [];
  for (const r of list) {
    const el = box.querySelector(`[data-id="${r.id}"]`), had = library.find((x) => x.cloud && x.cloud.id === r.id), seg = mine.find((s) => s.cloud && s.cloud.id === r.id), meta = viewOf(r, had);
    const open = () => openShared(r, { link, local: had, me, onChange: again }).catch((e) => toast(e.message, 'error', 8000));
    keep(freeView(el, meta, open));
    if (!had) viewAdded(meta);
    el.querySelector('.card-title').onclick = open;
    el.querySelector('.rank').onclick = open;
    act(el.querySelector('.go'), async () => (await import('./setup.js')).openSetup((await roadOf(r, { local: had, seg })).id));
    act(el.querySelector('.take'), async () => {
      await takeSegment(r);
      again();
    });
    act(el.querySelector('.gr-x'), async () => (await stopSharing(r, { local: seg, me })) && again());
    const duels = (all) => el.querySelectorAll('.cs-duel').forEach((b) => act(b, () => duelOn(r, { local: had, me, seg, ...(b.dataset.who === 'own' ? { own: all.top.find((x) => x.own).own } : { member: b.dataset.who }) })));
    duels(r);
    later.push(async () => {
      if (!(await anyStrava(group.boxOfTrack(r.trk)))) return;
      const d = await group.detailOf(r.id), e = ((await ownStrava(d.segments[0], seg, () => !live())) || {}).time, all = e && live() && withOwn(r, me, e);
      if (!all || all === r) return;
      el.querySelector('.cs-top').innerHTML = podium(all, me, true);
      duels(all);
    });
  }
  // (one after the other: the page stays usable)
  for (const run of later) if (live()) await run().catch((e) => console.warn('strava', e.message));
}

function cardHtml(r, me, seg) {
  const e = (r.prof && r.prof.e) || [], avg = e.length > 1 && r.distance ? ((e[e.length - 1] - e[0]) / r.distance) * 100 : 0;
  return `
    <div class="card route-card" data-id="${esc(r.id)}" data-n="${esc(fold(`${r.name} ${r.owner}`))}">
      <div class="prof-wrap"></div>${crossHtml(r, me)}
      <div class="card-body">
        <div class="card-title link" title="${esc(r.name)}">${esc(r.name)}</div>
        <div class="stats-row"><span>${icon('flag', 14)} ${fmtKm(r.distance, r.distance < 10000 ? 2 : 1)}</span><span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m D+</span><span><i class="swatch" style="background:${gradeColor(avg)}"></i>${fmtNum(avg, 1)} %</span>${r.clan === '-' ? '<span class="badge dim">Moi seulement</span>' : ''}</div>
        ${authorHtml(r, me)}
        <ol class="cs-top">${podium(r, me, true) || '<li class="none">Personne n’a encore de temps ici</li>'}</ol>
        ${r.riders > (r.top || []).length ? `<div class="muted small">${plural(r.riders, 'classé')}</div>` : ''}
      </div>
      <div class="card-actions">
        <button class="btn primary rank">${icon('trophy', 14)} Classement</button>
        <button class="btn go" title="Rouler ce segment, seul ou contre le fantôme des autres">${icon('play', 14)} Rouler</button>
        ${seg ? '' : `<button class="icon-btn take" title="Ajouter à mes segments">${icon('plus', 17)}</button>`}
      </div>
    </div>`;
}
