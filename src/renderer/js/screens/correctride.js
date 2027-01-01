// "Corriger le poids / le relief" of a past ride: recomputed from the recorded
// power (see ride/resim.js), preview before / after, original kept.
import { api } from '../api.js';
import { state } from '../state.js';
import { rideMeta } from '../ride/session.js';
import { resimulateRide, restoreOriginal, rideAero } from '../ride/resim.js';
import { esc, toast, modal } from '../ui/dom.js';
import { fmtKm, fmtTime, fmtNum, fmtDate, fmtKg } from '../ui/format.js';

// Library route whose relief differs from the one stored in the ride.
export async function updatedRelief(doc) {
  if (!doc.routeId) return null;
  const r = await api.routes.get(doc.routeId).catch(() => null);
  if (!r || !Array.isArray(r.points) || !doc.route || !Array.isArray(doc.route.points)) return null;
  const a = r.points, b = (doc.original && doc.original.route ? doc.original.route : doc.route).points;
  if (a.length !== b.length) return null;
  let diff = 0;
  for (let i = 0; i < a.length; i += Math.max(1, Math.floor(a.length / 400))) {
    if (Math.abs(a[i][0] - b[i][0]) > 1e-5 || Math.abs(a[i][1] - b[i][1]) > 1e-5) return null; // another geometry
    if (Math.abs((a[i][2] ?? 0) - (b[i][2] ?? 0)) > 0.5) diff++;
  }
  return diff ? { points: a, name: r.name, relief: r.relief || null } : null;
}

export async function openCorrectRide(doc, onApplied) {
  const P = state.settings.profile;
  const imported = doc.source === 'strava';
  const orig = doc.original ? restoreOriginal(doc) : doc;
  const recKg = orig.profile?.weightKg || 75;
  const recBike = orig.profile?.bikeKg || 8.5;
  const rel = await updatedRelief(doc);
  const startKg = doc.corrected ? doc.corrected.weightKg : P.weightKg !== recKg ? P.weightKg : recKg;
  const m = modal({
    title: 'Corriger le poids ou le relief',
    wide: true,
    content: `
      <div class="fix">
        <p class="muted">${imported
          ? 'Sortie extérieure importée de Strava : la vitesse est celle de votre GPS. Corriger le poids met à jour les W/kg ; le relief mis à jour change l’altitude et la pente affichées (vidéo comprise).'
          : 'La sortie est recalculée seconde par seconde à partir de vos watts, avec la même physique que pendant la sortie. Vos watts, votre cardio et votre cadence ne changent pas ; la vitesse, la distance et le temps sur le parcours sont recalculés. La sortie d’origine est conservée.'}</p>
        <div class="row gap wrap fix-in">
          <label>Poids du cycliste (kg)<input class="input num" id="fKg" type="number" min="30" max="160" step="0.1" value="${startKg}"></label>
          <label>Poids du vélo (kg)<input class="input num" id="fBike" type="number" min="4" max="30" step="0.1" value="${doc.corrected ? doc.corrected.bikeKg : recBike}"></label>
          <div class="muted small">Poids enregistré pendant la sortie : <b>${fmtKg(recKg)}</b> · poids actuel du profil : <b>${fmtKg(P.weightKg)}</b></div>
        </div>
        ${rel ? `<label class="check fix-rel"><input type="checkbox" id="fRel" checked> Utiliser le relief mis à jour du parcours « ${esc(rel.name)} »${rel.relief && rel.relief.at ? ` (téléchargé le ${esc(fmtDate(rel.relief.at))})` : ''}</label>` : ''}
        <div class="fix-prev" id="fPrev"><div class="muted">Calcul…</div></div>
        <div class="row end gap" style="margin-top:14px">
          ${doc.original ? '<button class="btn ghost" id="fUndo">Revenir à la sortie d’origine</button>' : ''}
          <button class="btn ghost" id="fCancel">Annuler</button>
          <button class="btn primary" id="fApply" disabled>Appliquer</button>
        </div>
      </div>`,
  });
  const B = m.body;
  const $ = (q) => B.querySelector(q);
  let aero = null, result = null, timer = null;

  const row = (label, a, b, fmt, better) => {
    const changed = fmt(a) !== fmt(b);
    const cls = !changed ? '' : better == null ? 'chg' : better(a, b) ? 'up' : 'down';
    return `<tr class="${cls}"><td>${label}</td><td>${fmt(a)}</td><td>${fmt(b)}</td></tr>`;
  };
  const compute = () => {
    const kg = +$('#fKg').value, bike = +$('#fBike').value;
    if (!(kg >= 30 && kg <= 160) || !(bike >= 4 && bike <= 30)) {
      $('#fPrev').innerHTML = '<div class="err">Poids invalide</div>';
      $('#fApply').disabled = true;
      return;
    }
    try {
      if (!aero && !imported) aero = rideAero(orig);
      result = resimulateRide(orig, { riderKg: kg, bikeKg: bike, points: $('#fRel') && $('#fRel').checked ? rel.points : null, aero });
    } catch (e) {
      $('#fPrev').innerHTML = `<div class="err">${esc(e.message || String(e))}</div>`;
      return;
    }
    const a = result.before, b = result.after;
    const kmh = (v) => `${fmtNum(v, 1)} km/h`;
    $('#fPrev').innerHTML = `<table class="fix-tab"><thead><tr><th></th><th>Enregistrée</th><th>Corrigée</th></tr></thead><tbody>
      ${row('Poids cycliste + vélo', `${fmtKg(a.weightKg)} + ${fmtKg(a.bikeKg ?? recBike)}`, `${fmtKg(b.weightKg)} + ${fmtKg(b.bikeKg)}`, (x) => x)}
      ${row('Distance', a.distance, b.distance, (x) => fmtKm(x, 2))}
      ${row('Temps', a.duration, b.duration, (x) => fmtTime(x))}
      ${row('Vitesse moyenne', a.avgSpeed, b.avgSpeed, kmh, (x, y) => y > x)}
      ${row('Vitesse max', a.maxSpeed, b.maxSpeed, kmh)}
      ${row('Dénivelé +', a.ascent, b.ascent, (x) => `${fmtNum(x)} m`)}
      ${row('Puissance moyenne', a.avgPower, b.avgPower, (x) => `${x} W`)}
      ${row('W/kg moyens', a.avgPower / a.weightKg, b.avgPower / b.weightKg, (x) => fmtNum(x, 2))}
      </tbody></table>
      ${aero && aero.fitted ? `<div class="muted small">Sortie enregistrée avant la version 1.2.1 : la position sur le vélo a été retrouvée à partir de la distance parcourue (CdA ${fmtNum(aero.cda, 3)}).</div>` : ''}
      ${doc.strava && !doc.strava.imported ? '<div class="muted small">Cette sortie est déjà sur Strava : après la correction, vous pourrez y envoyer la version corrigée (Strava ne permet pas de remplacer le fichier d’une activité).</div>' : ''}`;
    $('#fApply').disabled = false;
  };
  const later = () => {
    clearTimeout(timer);
    $('#fApply').disabled = true;
    timer = setTimeout(compute, 250);
  };
  $('#fKg').oninput = later;
  $('#fBike').oninput = later;
  if ($('#fRel')) $('#fRel').onchange = later;
  $('#fCancel').onclick = () => m.close();
  const save = async (d, msg) => {
    await api.rides.save(d, rideMeta(d));
    m.close();
    toast(msg, 'ok', 6000);
    onApplied && onApplied(d);
  };
  $('#fApply').onclick = () => save(result.doc, 'Sortie recalculée : le replay et les prochaines vidéos MP4 utilisent ces nouvelles valeurs');
  if ($('#fUndo')) $('#fUndo').onclick = () => save(restoreOriginal(doc), 'Sortie d’origine rétablie');
  setTimeout(compute, 30);
}
