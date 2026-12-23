// "Historique" screen: past rides, replay / video, Strava upload, FIT export.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { encodeFit } from '../io/fit.js';
import { analysisCsv } from '../io/analysis.js';
import { rideMeta } from '../ride/session.js';
import { esc, toast, confirmDialog } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtDuration, fmtDate, fmtNum } from '../ui/format.js';
import { powerCurve, durLabel } from '../stats/power.js';
import { openRideDetails } from './ridedetail.js';
import { openStravaImport } from './stravaimportui.js';
import { loadRideMetas } from '../stats/records.js';

export function defaultStravaDescription(doc, prs = doc.prs || []) {
  const s = doc.summary;
  const lines = [`Sortie virtuelle CycloSim 3D sur « ${doc.routeName} »`];
  if (doc.workout) lines.push(`Séance : ${doc.workout.name}`);
  lines.push(`${fmtNum(s.avgPower)} W moy. · NP ${fmtNum(s.np)} W · ${fmtNum(s.avgPower / (doc.profile?.weightKg || 75), 2)} W/kg`);
  if (prs && prs.length) {
    const { curve } = powerCurve(doc.samples?.power || []);
    lines.push('Records : ' + prs.map((d) => `${durLabel(d)} ${curve[d]} W`).join(', '));
  }
  return lines.join('\n');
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
    const desc = overrides.description ?? defaultStravaDescription(doc);
    const resend = !!(doc.strava && doc.strava.outdated);
    const externalId = 'cyclosim-' + doc.id + (doc.corrected ? '-c' + Date.parse(doc.corrected.at) : '');
    const r = await api.strava.upload({ fit, name: doc.name, description: desc, externalId });
    if (resend && r.duplicate && String(r.activityId) === String(doc.strava.activityId)) {
      toast('L’ancienne activité est encore sur Strava : supprimez-la d’abord, puis renvoyez la version corrigée.', 'warn', 9000);
      return null;
    }
    doc.strava = r;
    await api.rides.save(doc, rideMeta(doc));
    toast(r.duplicate ? 'Déjà présente sur Strava' : 'Sortie envoyée sur Strava ✓', 'ok');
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

export async function render(root) {
  const list = await loadRideMetas();
  root.innerHTML = `
    <header class="page-head"><div><h1>Historique</h1><p class="muted">Vos sorties : revoyez-les en 3D, exportez une vidéo MP4, envoyez-les sur Strava.</p></div>
      <div class="actions"><button class="btn" id="stravaImport" title="Sorties enregistrées avec un capteur de puissance, avec leur parcours">${icon('strava')} Importer depuis Strava</button></div></header>
    <div class="list rides">
      ${list.length ? '' : '<div class="empty">Aucune sortie pour l’instant. Allez dans Parcours et cliquez sur « Rouler ».</div>'}
      ${list
        .map(
          (r) => `<div class="card ride-row" data-id="${esc(r.id)}">
        <div class="grow">
          <div class="card-title">${esc(r.name)}</div>
          <div class="muted small">${fmtDate(r.createdAt)}</div>
          <div class="stats-row">
            <span>${icon('map', 14)} ${fmtKm(r.distance)}</span><span>${icon('clock', 14)} ${fmtDuration(r.duration)}</span>
            <span>${icon('bolt', 14)} ${fmtNum(r.avgPower)} W</span><span>${icon('mountain', 14)} ${fmtNum(r.ascent)} m</span>
            ${r.avgHr ? `<span>${icon('heart', 14)} ${r.avgHr} bpm</span>` : ''}
            ${r.review && r.review.score != null ? `<span class="badge score ${r.review.score >= 85 ? 's1' : r.review.score >= 70 ? 's2' : r.review.score >= 55 ? 's3' : 's4'}" title="${esc(r.review.grade)} : détail dans « Détails »">Séance ${r.review.score}/100</span>` : ''}
            ${r.prs && r.prs.length ? `<span class="badge">${icon('trophy', 12)} ${r.prs.length} record${r.prs.length > 1 ? 's' : ''}</span>` : ''}
            ${r.strava ? `<a href="#" class="badge strava" data-url="${esc(r.strava.url)}">${icon('strava', 12)} ${r.strava.imported ? 'Importée de Strava' : 'Sur Strava'}</a>` : ''}
          </div>
        </div>
        <div class="row gap wrap">
          <button class="btn" data-act="details">${icon('chart', 16)} Détails</button>
          <button class="btn primary" data-act="replay">${icon('film', 16)} Revoir / Vidéo MP4</button>
          <button class="btn" data-act="strava">${icon('strava', 16)} Strava</button>
          <button class="btn" data-act="fit">${icon('download', 16)} FIT</button>
          <button class="btn" data-act="csv" title="Fichier seconde par seconde (puissance, vitesse, pente, pilotage du home trainer…) pour Excel ou pour une analyse">${icon('chart', 16)} Analyse</button>
          <button class="icon-btn" data-act="del" title="Supprimer">${icon('trash', 16)}</button>
        </div>
      </div>`
        )
        .join('')}
    </div>`;
  root.querySelector('#stravaImport').onclick = () => openStravaImport(() => render(root));
  root.querySelectorAll('.ride-row').forEach((row) => {
    const id = row.dataset.id;
    const meta = list.find((r) => r.id === id);
    const link = row.querySelector('a[data-url]');
    if (link) link.onclick = (e) => { e.preventDefault(); api.shell.open(link.dataset.url); };
    row.querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = async () => {
        const a = b.dataset.act;
        if (a === 'replay') return app.openReplay(id);
        if (a === 'details') return openRideDetails(id, () => render(root));
        if (a === 'del') {
          if (await confirmDialog(`Supprimer la sortie « ${meta.name} » ?`, { ok: 'Supprimer', danger: true })) {
            await api.rides.remove(id);
            render(root);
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
          return openRideDetails(id, () => render(root));
        }
      };
    });
  });
}
