// "Historique" screen: past rides, replay / video, Strava upload, FIT export.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { encodeFit } from '../io/fit.js';
import { analysisCsv } from '../io/analysis.js';
import { rideMeta } from '../ride/session.js';
import { esc, place, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtDuration, fmtDate, fmtNum } from '../ui/format.js';
import { powerCurve, durLabel } from '../stats/power.js';
import { openRideDetails } from './ridedetail.js';
import { openStravaImport } from './stravaimportui.js';
import { planRides } from '../stats/everyride.js';
import { loadRideMetas } from '../stats/records.js';
import { climbedIn, climbedText } from '../stats/climbed.js';
import { state } from '../state.js';
import { openSent } from './planride.js';
import { dropTrack, loadPlanTracks } from './plantrack.js';
import { dayOf, searched } from '../stats/yeardays.js';
import { dayText, noteBadge, rideCalendar } from './ridecalendar.js';

export async function stravaDescription(doc, prs = doc.prs || []) {
  const s = doc.summary;
  const lines = [`Sortie virtuelle CycloSim 3D sur « ${doc.routeName} »`];
  if (doc.workout) lines.push(`Séance : ${doc.workout.name}`);
  lines.push(`${fmtNum(s.avgPower)} W moy. · NP ${fmtNum(s.np)} W · ${fmtNum(s.avgPower / (doc.profile?.weightKg || 75), 2)} W/kg`);
  if (prs && prs.length) {
    const { curve } = powerCurve(doc.samples?.power || []);
    lines.push('Records : ' + prs.map((d) => `${durLabel(d)} ${curve[d]} W`).join(', '));
  }
  const text = lines.join('\n');
  try {
    const climbed = climbedText(await climbedIn(doc), 1950 - text.length);
    return climbed ? `${text}\n\n${climbed}` : text;
  } catch (e) {
    console.warn('climbs of the ride', e); // (the ride goes without them)
    return text;
  }
}

// The page of the activity on Strava and the folder of the pictures, side by side
export async function dropPhotos(doc) {
  await api.photos.open(doc.photos).catch((e) => toast(e.message, 'error'));
  api.shell.open(`${doc.strava.url}/edit`);
  toast('Glissez les photos du dossier dans la page Strava, puis enregistrez.', 'info', 12000);
}

// overrides: { name, description } typed by the rider before sending.
export async function uploadToStrava(doc, button, overrides = {}) {
  const st = await api.strava.status();
  if (!st.connected) {
    toast('Connectez votre compte Strava dans Réglages.', 'warn', 6000);
    app.navigate('settings');
    return null;
  }
  if (button) {
    button.disabled = true;
    button.dataset.label = button.innerHTML;
    button.innerHTML = 'Envoi…';
  }
  try {
    if (overrides.name) doc.name = overrides.name;
    const fit = encodeFit(doc);
    const desc = overrides.description ?? (await stravaDescription(doc));
    const resend = !!(doc.strava && doc.strava.outdated);
    const externalId = 'cyclosim-' + doc.id + (doc.corrected ? '-c' + Date.parse(doc.corrected.at) : '');
    const r = await api.strava.upload({ fit, name: doc.name, description: desc, externalId, photos: doc.photos || null });
    if (resend && r.duplicate && String(r.activityId) === String(doc.strava.activityId)) {
      toast('L’ancienne activité est encore sur Strava : supprimez-la d’abord, puis renvoyez la version corrigée.', 'warn', 9000);
      return null;
    }
    doc.strava = r;
    await api.rides.save(doc, rideMeta(doc));
    toast(r.duplicate ? 'Déjà présente sur Strava' : r.photos ? `Sortie envoyée sur Strava avec ${r.photos} photo${r.photos > 1 ? 's' : ''} ✓` : 'Sortie envoyée sur Strava ✓', 'ok');
    if (r.photoWhy && !r.photos) toast('Vos photos ne sont pas parties : Strava ne les prend pas de votre accès.', 'warn', 20000, { label: 'Les ajouter à la main', run: () => dropPhotos(doc) });
    return r;
  } catch (e) {
    toast(e.message, 'error', 8000);
    return null;
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = button.dataset.label;
    }
  }
}

export async function exportFit(doc) {
  const fit = encodeFit(doc);
  const safe = (doc.name || 'sortie').replace(/[\\/:*?"<>|]/g, '').slice(0, 80);
  try {
    const p = await api.files.save({ title: 'Exporter le fichier FIT', defaultName: `${safe}.fit`, filters: [{ name: 'Activité FIT', extensions: ['fit'] }] }, fit);
    if (p) toast('Fichier FIT enregistré', 'ok');
  } catch (e) {
    toast('Échec de l’enregistrement du FIT : ' + (e.message || e), 'error');
  }
}

// Second-by-second CSV with settings, devices and trainer control (to check the
// statistics, or to send the ride for analysis).
export async function exportAnalysis(doc) {
  const safe = (doc.name || 'sortie').replace(/[\\/:*?"<>|]/g, '').slice(0, 80);
  try {
    const info = await api.app.info().catch(() => ({}));
    const csv = analysisCsv(doc, info.version || '');
    const p = await api.files.save({ title: 'Exporter le fichier d’analyse', defaultName: `${safe} - analyse.csv`, filters: [{ name: 'Fichier d’analyse CSV', extensions: ['csv'] }] }, csv);
    if (p) toast('Fichier d’analyse enregistré : vous pouvez l’ouvrir dans Excel ou l’envoyer pour analyse', 'ok', 6000);
  } catch (e) {
    toast('Échec de l’enregistrement : ' + (e.message || e), 'error');
  }
}

let visit = 0; // the rows that are still to be written stop when the screen changes
let rows = new Map(); // id of a ride -> { html, el }: its row on the screen
export function dispose() {
  visit++;
  if (near) near.disconnect();
  near = null;
  rows = new Map();
  view = { day: null, text: '' };
}
let view = { day: null, text: '' }; // what is looked for in the list

// (a ride that only the plan has: no watts second by second, so nothing to see again nor to send)
const planRow = (r) => `<div class="card ride-row" data-id="${esc(r.id)}">
        <div class="grow">
          <div class="card-title">${esc(r.name)}</div>
          <div class="muted small">${dayText(r.sent.date)}</div>
          <div class="stats-row">
            ${r.distance ? `<span>${icon('map', 14)} ${fmtKm(r.distance)}</span>` : ''}<span>${icon('clock', 14)} ${fmtDuration(r.duration)}</span>
            <span>${icon('bolt', 14)} ${r.avgPower ? `${fmtNum(r.avgPower)} W` : 'sans watts'}</span>${r.ascent ? `<span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m</span>` : ''}
            ${r.avgHr ? `<span>${icon('heart', 14)} ${r.avgHr} bpm</span>` : ''}
            <span class="badge" title="Ajoutée depuis Mon plan">${icon('target', 12)} Du plan</span>
            ${r.strava ? `<a href="#" class="badge strava" data-url="${esc(r.strava.url)}">${icon('strava', 12)} Importée de Strava</a>` : ''}
          </div>
        </div>
        <div class="row gap wrap"><button class="btn" data-act="details">${icon('chart', 16)} Détails</button><button class="icon-btn" data-act="del" title="Supprimer">${icon('trash', 16)}</button></div>
      </div>`;

const rowHtml = (r) => r.sent ? planRow(r) : `<div class="card ride-row" data-id="${esc(r.id)}">
        <div class="grow">
          <div class="card-title">${esc(r.name)}</div>
          <div class="muted small">${fmtDate(r.createdAt)}</div>
          <div class="stats-row">
            <span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('clock', 14)} ${fmtDuration(r.duration)}</span>
            <span>${icon('bolt', 14)} ${fmtNum(r.avgPower)} W</span><span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m</span>
            ${r.avgHr ? `<span>${icon('heart', 14)} ${r.avgHr} bpm</span>` : ''}
            ${r.review && r.review.score != null ? `<span class="badge score ${r.review.score >= 85 ? 's1' : r.review.score >= 70 ? 's2' : r.review.score >= 55 ? 's3' : 's4'}" title="${esc(r.review.grade)} : détail dans « Détails »">Séance ${r.review.score}/100</span>` : ''}
            ${r.prs && r.prs.length ? `<span class="badge">${icon('trophy', 12)} ${r.prs.length} record${r.prs.length > 1 ? 's' : ''}</span>` : ''}
            ${r.race ? `<span class="badge">${icon('flag', 12)} Course : ${r.race.place === 1 ? 'victoire' : `${r.race.place}e sur ${r.race.many}`}</span>` : ''}
            ${r.strava ? `<a href="#" class="badge strava" data-url="${esc(r.strava.url)}">${icon('strava', 12)} ${r.strava.imported ? 'Importée de Strava' : 'Sur Strava'}</a>` : ''}
          </div>
          ${noteBadge(r.note)}
        </div>
        <div class="row gap wrap">
          <button class="btn" data-act="details">${icon('chart', 16)} Détails</button>
          <button class="btn primary" data-act="replay">${icon('film', 16)} Revoir / Vidéo MP4</button>
          <button class="btn" data-act="strava">${icon('strava', 16)} Strava</button>
          <button class="btn" data-act="fit">${icon('download', 16)} FIT</button>
          <button class="btn" data-act="csv" title="Fichier seconde par seconde (puissance, vitesse, pente, pilotage du home trainer…) pour Excel ou pour une analyse">${icon('chart', 16)} Analyse</button>
          <button class="icon-btn" data-act="del" title="Supprimer">${icon('trash', 16)}</button>
        </div>
      </div>`;

function rowOf(r) {
  const html = rowHtml(r);
  let row = rows.get(r.id);
  if (!row || row.html !== html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    rows.set(r.id, (row = { html, el: t.content.firstElementChild }));
  }
  return row.el;
}

const ROWS = 24; // written at a time: the screen is full with the first ones
const AHEAD = 1200; // (px) written before they are in sight

export async function render(root) {
  const mine = ++visit;
  const metas = await loadRideMetas(), added = await planRides(metas), plan = state.settings.ftpPlan;
  if (mine !== visit) return;
  // (the plan and the History are one list: what only the plan has is here too)
  const every = [...metas, ...added].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const list = searched(view.day ? every.filter((m) => dayOf(m) === view.day) : every, view.text);
  // (drawn again after a dialog: only the rows that have changed are, and never
  // over another screen opened meanwhile)
  const again = () => root.querySelector('.list.rides') && render(root);
  let box = rows.size ? root.querySelector('.list.rides') : null;
  const first = Math.max(ROWS, box ? box.children.length : 0);
  if (!box) {
    root.innerHTML = `
    <header class="page-head"><div><h1>Historique</h1><p class="muted">Vos sorties : revoyez-les en 3D, exportez une vidéo MP4, envoyez-les sur Strava.</p></div>
      <div class="actions"><button class="btn" id="stravaImport" title="Vos sorties à vélo, avec ou sans capteur de puissance">${icon('strava')} Importer depuis Strava</button></div></header>
    <section class="card pad hc" id="hcBox"></section>
    <div class="row gap wrap hc-find"><input class="input" type="search" id="hcText" placeholder="Chercher : nom, parcours, séance, mot du carnet…" value="${esc(view.text)}"><span class="muted small" id="hcSay"></span><button class="btn sm" id="hcAll" hidden>Tout revoir</button></div>
    <div class="list rides"></div>`;
    const look = (q) => {
      Object.assign(view, q);
      render(root);
    };
    root.querySelector('#hcText').oninput = (e) => look({ text: e.target.value });
    root.querySelector('#hcAll').onclick = () => {
      root.querySelector('#hcText').value = '';
      root.querySelectorAll('.hc-day.on').forEach((x) => x.classList.remove('on'));
      look({ day: null, text: '' });
    };
    root.querySelector('#stravaImport').onclick = () => openStravaImport(again);
    box = root.querySelector('.list.rides');
  }
  const cal = root.querySelector('#hcBox'), stamp = every.map((m) => m.id + m.distance).join();
  if (cal && cal.dataset.of !== stamp) {
    cal.dataset.of = stamp;
    cal.hidden = !every.length;
    rideCalendar(cal, every, view.day, (day) => ((view.day = day), render(root)));
  }
  const some = !!(view.day || view.text.trim());
  root.querySelector('#hcAll').hidden = !some;
  root.querySelector('#hcSay').textContent = some ? `${list.length} sortie${list.length > 1 ? 's' : ''}${view.day ? ` · ${dayText(view.day)}` : ''}` : '';
  if (some && !list.length) box.innerHTML = '<div class="empty">Aucune sortie ne correspond.</div>';
  else if (list.length) place(box, list.slice(0, first).map(rowOf));
  else box.innerHTML = '<div class="empty">Aucune sortie pour l’instant. Allez dans Parcours et cliquez sur « Rouler ».</div>';
  box.onclick = async (e) => {
    const link = e.target.closest('a[data-url]');
    if (link) {
      e.preventDefault();
      return api.shell.open(link.dataset.url);
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act, id = b.closest('.ride-row').dataset.id, meta = list.find((r) => r.id === id);
    const unplan = (test) => {
      if (!plan || !(plan.sent || []).some(test)) return;
      for (const x of plan.sent) if (test(x)) dropTrack(x.id);
      plan.sent = plan.sent.filter((x) => !test(x));
      state.save();
    };
    if (meta.sent) {
      const gone = () => {
        unplan((x) => x.id === meta.sent.id);
        again();
      };
      if (a === 'details') return openSent(meta.sent, { title: 'Ajoutée depuis Mon plan', meta: (await loadPlanTracks())({ sent: meta.sent }), power: meta.sent.power || null, remove: gone, changed: again });
      if (a === 'del' && (await confirmDialog(`Supprimer la sortie « ${meta.name} » ? Elle sera aussi retirée du plan.`, { ok: 'Supprimer', danger: true }))) gone();
      return;
    }
    if (a === 'replay') return app.openReplay(id);
    if (a === 'details') return openRideDetails(id, again);
    if (a === 'del') {
      if (await confirmDialog(`Supprimer la sortie « ${meta.name} » ? Elle disparaîtra aussi du plan.`, { ok: 'Supprimer', danger: true })) {
        await api.rides.remove(id);
        unplan((x) => x.ride === id);
        again();
      }
      return;
    }
    const doc = await api.rides.get(id);
    if (!doc) return toast('Sortie introuvable', 'error');
    if (a === 'fit') await exportFit(doc);
    if (a === 'csv') await exportAnalysis(doc);
    if (a === 'strava') {
      if (doc.strava && !(await confirmDialog('Cette sortie est déjà sur Strava. L’ouvrir ?', { ok: 'Ouvrir' }))) return;
      if (doc.strava) return api.shell.open(doc.strava.url);
      // let the rider review the title / description before sending
      return openRideDetails(id, again);
    }
  };
  more(list, first, box, mine);
}

// The other rows are written when one comes near them (years of rides are tens of
// thousands of elements); their place is kept, for the bar at the side.
let near = null;
function more(list, from, box, mine) {
  if (near) near.disconnect();
  near = null;
  const old = box.nextElementSibling;
  if (old && old.classList.contains('rest')) old.remove();
  if (from >= list.length) return;
  const rest = document.createElement('div');
  rest.className = 'rest';
  box.after(rest);
  const size = () => {
    const h = box.offsetHeight / Math.max(1, box.children.length);
    rest.style.height = `${Math.round((list.length - from) * h)}px`;
  };
  size();
  const write = () => {
    if (mine !== visit) return near && near.disconnect();
    // (the bar thrown far down: all that is above is written, in one go)
    const far = Math.max(0, innerHeight + AHEAD - rest.getBoundingClientRect().top), h = rest.offsetHeight / (list.length - from);
    const n = Math.min(list.length - from, Math.max(ROWS, Math.ceil(far / Math.max(20, h))));
    box.append(...list.slice(from, from + n).map(rowOf));
    from += n;
    if (from < list.length) return size();
    near.disconnect();
    rest.remove();
  };
  near = new IntersectionObserver((l) => {
    if (!l.at(-1).isIntersecting) return;
    write();
    // (still in sight: told again)
    if (near && rest.isConnected) near.unobserve(rest), near.observe(rest);
  }, { root: document.getElementById('main'), rootMargin: `${AHEAD}px` });
  near.observe(rest);
}
