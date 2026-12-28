// Sharing one of my routes: with my clan or with everybody, under what name, and what is
// hidden at both ends. What is sent is exactly what the picture shows.
import { api } from '../api.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtNum } from '../ui/format.js';
import { Route, miniProfile } from '../route/route.js';
import { routeOutline } from '../route/outline.js';
import { freeView } from '../views/cards.js';
import { maskEnds } from '../cloud/mask.js';
import * as group from '../cloud/group.js';

const HIDE = [[0, 'Rien : tout le parcours'], [200, 'Environ 200 m'], [500, 'Environ 500 m'], [1000, 'Environ 1 km'], [2000, 'Environ 2 km']];
const byName = new Intl.Collator('fr', { sensitivity: 'base', numeric: true }).compare;

// May I take it away: it is mine, or I put order in this clan
export const mayStop = (r, me) => r.member === me.id || me.role === 'owner' || (!!me.clan && r.clan === me.clan && me.rank !== 'member');

// « Ne plus partager »: a route or a segment. local: what this computer has of it. -> true when it is done
export async function stopSharing(r, { local = null, me }) {
  const mine = r.member === me.id, part = r.kind === 'segment', drop = () => group.call('DELETE', `routes/${r.id}`);
  const same = local && local.cloud && local.cloud.mine;
  let way = 'stop';
  if (mine && same) {
    way = await new Promise((done) => {
      const m = modal({
        title: `Ne plus partager « ${r.name} » ?`,
        onClose: (v) => done(v || null),
        content: `<p>Son classement est effacé. Ceux qui l’ont déjà ajouté gardent leur copie.</p>
          <div class="cl-does"><button class="btn primary" data-v="stop">Arrêter le partage</button><small>${part ? 'Le segment reste dans vos segments' : 'Le parcours reste dans vos parcours'}</small>
          <button class="btn danger" data-v="all">${icon('trash', 15)} Supprimer partout</button><small>${part ? 'Il quitte aussi vos segments' : 'Il quitte aussi vos parcours ; vos sorties restent'}</small></div>
          <div class="row end"><button class="btn ghost" data-v="">Annuler</button></div>`,
      });
      m.body.querySelectorAll('button').forEach((b) => (b.onclick = () => m.close(b.dataset.v)));
    });
    if (!way) return false;
  } else if (!(await confirmDialog(`${mine ? 'Ne plus partager' : `Retirer du ${r.clan ? 'clan' : 'partage'}`} « ${r.name} »${mine ? '' : `, partagé par ${r.owner}`} ? Son classement est effacé. Ceux qui l’ont déjà ajouté gardent leur copie.`, { ok: mine ? 'Ne plus partager' : 'Retirer', danger: true }))) return false;
  await drop();
  if (same) {
    if (way === 'all') await (part ? api.segments.remove(local.id) : api.routes.remove(local.id));
    else if (part) {
      delete local.cloud;
      await api.segments.saveMeta(local);
    } else await api.routes.patchMeta(local.id, { cloud: null });
  }
  toast(way === 'all' ? `« ${r.name} » est supprimé.` : `« ${r.name} » n’est plus partagé.`, 'ok');
  return true;
}

// Why a route stays here, or null
export function keptHere(meta, shared = new Set()) {
  if (meta.source === 'strava') return 'Les itinéraires pris dans Strava ne se partagent pas : c’est une règle de Strava.';
  if (meta.source === 'demo') return 'Ce parcours de démonstration est imaginaire : tout le monde l’a déjà.';
  if (meta.lead) return 'Ce parcours est fait pour rouler un segment : partagez plutôt le segment.';
  if (meta.source === 'friend') return 'Ce parcours vient de quelqu’un d’autre.';
  if (meta.cloud && shared.has(meta.cloud.id)) return 'Ce parcours est déjà partagé.';
  return null;
}

export async function openShare({ routeId = null, onDone = null } = {}) {
  if (!(await group.where()).joined) return toast('Créez d’abord votre compte dans l’onglet « Clans ».', 'info', 6000);
  const { clan } = await group.renew();
  const [all, { list }] = await Promise.all([api.routes.list(), group.sharedRoutes()]), shared = new Set(list.map((r) => r.id));
  const wanted = routeId && all.find((r) => r.id === routeId), why = wanted && keptHere(wanted, shared);
  if (why) return toast(why, 'info', 7000);
  const can = all.filter((r) => !keptHere(r, shared)).sort((a, b) => (a.source === 'classic') - (b.source === 'classic') || byName(a.name, b.name));
  if (!can.length) return toast('Aucun de vos parcours n’est à partager : importez un GPX dans « Parcours ».', 'info', 6000);
  let view = null, doc = null, out = null;
  const luck = Math.random(); // (the same while the window is open)
  const m = modal({
    title: 'Partager un parcours',
    wide: true,
    onClose: () => view && view.destroy(),
    content: `<div class="gr-share">
      <div class="gr-view prof-wrap"></div>
      <div class="form">
        <label>Parcours<select class="input" id="shRoute">${can.map((r) => `<option value="${esc(r.id)}">${esc(r.name)} · ${fmtKm(r.distance)}</option>`).join('')}</select></label>
        <label>Avec qui<select class="input" id="shTo">${clan ? `<option value="clan">Mon clan : ${esc(clan.name)}</option>` : ''}<option value="all">Tout le monde</option></select></label>
        <label>Nom vu par les autres<input class="input" id="shName" maxlength="80"></label>
        <label>Cacher autour du départ et de l’arrivée<select class="input" id="shHide">${HIDE.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <div id="shSay" class="small"></div>
        <div id="shWarn"></div>
        <p class="muted small">Les autres reçoivent le tracé affiché ici, ses altitudes, ce nom et le vôtre. Ce qui est caché reste sur cet ordinateur. Vous pourrez retirer le parcours quand vous voulez.</p>
        <div class="row end gap"><button class="btn ghost" id="shNo">Annuler</button><button class="btn primary" id="shGo">${icon('upload', 16)} Partager</button></div>
      </div></div>`,
  });
  const $ = (s) => m.body.querySelector(s), host = m.body.querySelector('.gr-view');
  const metaOf = () => can.find((r) => r.id === $('#shRoute').value);
  const show = () => {
    const r = +$('#shHide').value, km = (v) => fmtKm(v, 2);
    out = maskEnds(doc.points, r, luck);
    $('#shGo').disabled = !out;
    $('#shWarn').innerHTML = '';
    if (!out) return void ($('#shSay').innerHTML = '<span class="warn">Il ne resterait presque rien de ce parcours : cachez moins de route.</span>');
    const route = new Route({ id: doc.id, name: doc.name, points: out.points });
    const meta = { id: doc.id, name: doc.name, source: doc.source, distance: route.length, trk: routeOutline(route), prof: miniProfile(route) };
    if (view) view.set(meta);
    else view = freeView(host.parentElement, meta);
    const all = out.to + (new Route(doc).length - out.to);
    $('#shSay').innerHTML = r ? `<b>Partagé : ${km(out.to - out.from)}</b> sur ${km(all)}. Les ${fmtNum(out.from)} premiers mètres et les ${fmtNum(Math.max(0, all - out.to))} derniers ne sont pas envoyés.` : `<b>Partagé : ${km(out.to)}</b>, du départ à l’arrivée.`;
    const far = out.again.slice(0, 4).map((d) => `km ${fmtNum(d / 1000, 1)}`).join(', ');
    if (r && out.again.length) $('#shWarn').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>Votre parcours repasse près de votre départ ou de votre arrivée (${far}) : cet endroit reste visible sur le tracé partagé.</span></div>`;
    else if (!r && metaOf().source !== 'classic') $('#shWarn').innerHTML = `<div class="notice warn">${icon('info', 18)}<span>Si vous partez de chez vous, le tracé montre où vous habitez.</span></div>`;
  };
  const load = async () => {
    const meta = metaOf(), d = await api.routes.get(meta.id);
    if (metaOf() !== meta || !m.body.isConnected) return; // (another one was chosen meanwhile)
    doc = d;
    $('#shName').value = meta.name.slice(0, 80);
    $('#shHide').value = meta.source === 'classic' ? 0 : 500;
    show();
  };
  if (wanted) $('#shRoute').value = routeId;
  $('#shRoute').onchange = load;
  $('#shHide').onchange = show;
  $('#shNo').onclick = () => m.close();
  $('#shGo').onclick = async () => {
    const go = $('#shGo'), name = $('#shName').value.trim(), id = doc.id, to = $('#shTo').value;
    if (name.length < 2) return toast('Donnez un nom à ce parcours.', 'warn');
    if (to === 'all' && +$('#shHide').value === 0 && metaOf().source !== 'classic' && !(await confirmDialog('Partager ce parcours avec tout le monde, du départ à l’arrivée ? Si vous partez de chez vous, tous les utilisateurs verront où vous habitez.', { ok: 'Partager quand même', danger: true }))) return;
    go.disabled = true;
    try {
      const r = await group.share(name, out.points, to);
      await api.routes.patchMeta(id, { cloud: { id: r.id, mine: true } });
      m.close();
      toast(`« ${name} » est partagé avec ${to === 'all' ? 'tout le monde' : 'votre clan'}.`, 'ok', 5000);
      if (onDone) onDone();
      group.soon(500);
    } catch (e) {
      go.disabled = false;
      toast(e.message, 'error', 8000);
    }
  };
  await load();
}
