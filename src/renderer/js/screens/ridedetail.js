// Ride details: shown at the end of a ride and from the history.
// Summary, best powers of the ride (with personal records), Strava upload
// (editable title / description), FIT export and replay.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { driftLine } from './ready.js';
import { diary } from './ridecalendar.js';
import { fmtKm, fmtNum, fmtTime, fmtDuration, fmtDate, fmtKg } from '../ui/format.js';
import { powerCurve, RECORD_DURATIONS, CURVE_DURATIONS, durLabel, durTick } from '../stats/power.js';
import { beatenIn, loadRideMetas, recordsOf } from '../stats/records.js';
import { LineChart, SERIES, legendHtml } from '../ui/statcharts.js';
import { RideChart } from '../ui/ridechart.js';
import { dropPhotos, uploadToStrava, exportFit, exportAnalysis, stravaDescription } from './history.js';
import { openCorrectRide } from './correctride.js';
import { curvesUnder, rideSegments } from './ridecurves.js';
import { reviewRide } from '../stats/review.js';
import { zonesOf } from '../stats/zones.js';
import { withSent } from '../workout/allrides.js';
import { zoneTable } from '../ui/zonebars.js';
import { LEVELS } from '../ride/field.js';
import { CHASES } from '../ride/chase.js';
import { takenOf } from '../ride/fuel.js';
import { canCompare, openVersus } from './versus.js';
import { simulated, SIM_WORDS } from '../stats/simulated.js';

const tookLine = (doc) => {
  const q = takenOf(doc);
  return q ? `<div title="Ce que vous avez noté pendant la sortie"><label>Glucides / eau</label><b>${q.per ? `${q.per} g/h` : `${q.g} g`} / ${fmtNum(q.ml / 1000, 1)} L</b></div>` : '';
};
export async function openRideDetails(id, onClose, extra = {}) {
  if (/^plan:/.test(id)) return (await import('./planride.js')).openAdded(id, onClose);
  const metas = loadRideMetas(); // (asked for with the ride, not after it)
  metas.catch(() => {});
  const doc = await api.rides.get(id);
  if (!doc) return toast('Sortie introuvable', 'error');
  showRideDetails(doc, {
    metas,
    onReplay: (how) => app.openReplay(doc.id, how),
    onClose,
    ...extra,
  });
}

// opts: { endOfRide, onReplay, onClose, portion, back }
//   portion: { t0, sec, name, watts } a part of the ride to frame (a segment)
//   back: { top, whole, fix } the sheet as it was before a replay: how far it was
//     scrolled, whether all the passages were shown, its last correction
export async function showRideDetails(doc, opts = {}) {
  const s = doc.summary, { back } = opts;
  if (back && back.fix !== doc.corrected?.at) opts.portion = null; // (its passages have moved)
  const kg = doc.profile?.weightKg || state.settings.profile.weightKg;
  const { curve, at } = powerCurve(doc.samples?.power || []), zones = zonesOf(doc.samples, doc.profile?.ftp);
  const metas = withSent(state.settings.ftpPlan, await (opts.metas || loadRideMetas()));
  const others = metas.filter((m) => m.id !== doc.id), sim = simulated(doc);
  const best = recordsOf(metas.some((m) => m.id === doc.id) ? metas : [...others, { curve, weightKg: kg, id: doc.id, name: doc.name, createdAt: doc.createdAt, sim }]);
  const prs = beatenIn(doc, curve, metas);

  let chart = null, rideChart = null, rows = null, segments = null, notes = null, next = opts.onClose;
  const m = modal({
    title: opts.endOfRide ? 'Bravo ! Sortie terminée' : doc.name,
    wide: true,
    closable: !opts.endOfRide,
    onClose: () => {
      chart && chart.dispose();
      rideChart && rideChart.dispose();
      rows && rows.dispose();
      segments && segments.dispose();
      void (notes ? notes.flush() : Promise.resolve()).then(() => next && next());
    },
    content: `
      ${opts.endOfRide ? '' : `<p class="muted" style="margin-top:0">${esc(fmtDate(doc.createdAt))} · ${esc(doc.routeName || '')}${doc.source === 'strava' ? ' · importée de Strava' : ''}</p>`}
      ${sim ? `<p class="muted small">${SIM_WORDS}, ni de puissance ni sur les segments.</p>` : ''}
      ${doc.corrected ? `<div class="fix-note">Sortie recalculée le ${esc(fmtDate(doc.corrected.at))} avec ${fmtKg(doc.corrected.weightKg)}${doc.corrected.relief ? ' et le relief mis à jour' : ''} (enregistrée avec ${fmtKg(doc.original?.profile?.weightKg)}). <a href="#" id="sFixAgain">Modifier</a></div>` : ''}
      <div class="summary-grid">
        <div><label>Distance</label><b>${fmtKm(s.distance, 2)}</b></div>
        <div><label>Temps</label><b>${fmtTime(s.duration)}</b></div>
        <div><label>Vitesse moy.</label><b>${fmtNum(s.avgSpeed * 3.6, 1)} km/h</b></div>
        <div><label>Dénivelé +</label><b>${fmtNum(s.ascent)} m</b></div>
        <div><label>Puissance moy.</label><b>${s.avgPower} W</b></div>
        <div><label>NP</label><b>${s.np} W</b></div>
        <div><label>W/kg moy.</label><b>${fmtNum(s.avgPower / kg, 2)}</b></div>
        <div><label>Puissance max</label><b>${s.maxPower} W</b></div>
        <div><label>FC moy. / max</label><b>${s.avgHr || '--'} / ${s.maxHr || '--'}</b></div>
        <div><label>Cadence moy.</label><b>${s.avgCadence || '--'} rpm</b></div>
        <div><label>Travail</label><b>${s.kj} kJ</b></div>
        <div><label>TSS / IF</label><b>${s.tss} / ${fmtNum(s.if, 2)}</b></div>
        ${tookLine(doc)}
        ${driftLine(metas.find((x) => x.id === doc.id))}
      </div>

      ${zones ? `<h3 class="zt-h">${icon('bolt')} Temps dans chaque zone de puissance <span class="muted small">d’après les watts de chaque seconde, FTP ${doc.profile.ftp} W</span></h3>${zoneTable(zones, doc.profile.ftp)}` : ''}
      <section class="dy" id="rdDiary"></section>
      ${raceHtml(doc.race)}
      ${chaseHtml(sim && doc.chase ? { ...doc.chase, record: false } : doc.chase)}
      ${reviewHtml(reviewRide(doc))}

      <div class="row between wrap gap" style="margin-top:18px"><h3 style="margin:0">${icon('chart')} Déroulé de la sortie</h3>
        <span class="muted small" id="rdHint">${prs.length ? 'Les balises encadrent la portion de chaque record battu. Cliquez sur une durée plus bas pour en afficher d’autres.' : 'Cliquez sur une durée plus bas pour encadrer la portion correspondante.'}</span><div id="rdAxis"></div></div>
      <div class="rd-curves"><div id="rdPower"></div><div class="ride-chart-box" id="rdRide"></div><div id="rdRows"></div></div>
      <section class="rs" id="rdSegs"></section>

      <div class="row between wrap gap" style="margin-top:18px"><h3 style="margin:0">${icon('bolt')} Meilleures puissances${prs.length ? ` <span class="badge">${icon('trophy', 12)} ${prs.length} record${prs.length > 1 ? 's' : ''} battu${prs.length > 1 ? 's' : ''}</span>` : ''}</h3>
        <div class="row gap wrap">${legendHtml([{ name: 'Cette sortie', color: SERIES[0] }, { name: 'Vos records', color: SERIES[1] }])}
          <button class="btn sm" id="sRecords" title="Une image à partager, avec les watts et la vitesse moyenne des durées que vous choisissez plus bas">${icon('camera', 15)} Photo record</button></div></div>
      <div id="rdCurve"></div>
      <div class="best-grid">${RECORD_DURATIONS.filter((d) => curve[d] != null).map((d) => {
        const w = curve[d];
        const pr = prs.includes(d);
        const pct = best[d] ? Math.round((w / best[d].w) * 100) : null;
        return `<div class="best ${pr ? 'pr sel' : ''}" data-d="${d}" role="button" tabindex="0" title="De ${fmtTime(at[d])} à ${fmtTime(at[d] + d)} : cliquez pour l’encadrer sur le graphique">
          <label>${durLabel(d)}</label><b>${w}<small>W</small></b>
          <span>${fmtNum(w / kg, 2)} W/kg</span>
          <em>${pr ? `${icon('trophy', 11)} Record !` : pct == null ? 'aucun record' : `${pct} % du record`}</em></div>`;
      }).join('')}</div>
      ${curve[7200] == null ? `<p class="muted small">Les durées plus longues que la sortie (${RECORD_DURATIONS.filter((d) => curve[d] == null).map(durLabel).join(', ')}) n’apparaissent pas.</p>` : ''}

      <section class="strava-box" id="stravaBox"></section>
      <section class="strava-box photo-box" id="photoBox" hidden></section>

      <div class="row gap wrap end" style="margin-top:18px">
        <button class="btn" id="sFit">${icon('download')} Fichier FIT</button>
        <button class="btn" id="sCsv" title="Fichier seconde par seconde (puissance, vitesse, pente, pilotage du home trainer…) pour Excel ou pour une analyse">${icon('chart')} Fichier d’analyse</button>
        ${opts.endOfRide ? '' : `<button class="btn" id="sFix" title="Recalculer la sortie avec le bon poids ou le relief mis à jour du parcours">${icon('edit')} Corriger poids / relief</button>`}
        ${canCompare(metas, doc.id) ? `<button class="btn" id="sVs" title="Où avez-vous gagné ou perdu du temps par rapport à une autre fois ?">${icon('scale')} Comparer</button>` : ''}
        <button class="btn" id="sStory">${icon('upload')} Story Instagram</button>
        <button class="btn" id="sReplay">${icon('film')} Revoir / Vidéo MP4</button>
        <button class="btn primary" id="sClose">${opts.endOfRide ? 'Terminer' : 'Fermer'}</button>
      </div>
      ${opts.endOfRide ? `<p class="muted small">La sortie est enregistrée dans l’Historique (${fmtDuration(s.duration)}).</p>` : ''}`,
  });

  notes = diary(m.body.querySelector('#rdDiary'), doc);
  const toPoints = (fn) => CURVE_DURATIONS.map((d) => fn(d)).filter(Boolean);
  chart = new LineChart(m.body.querySelector('#rdCurve'), { logX: true, height: 200, xTicks: [1, 5, 15, 30, 60, 300, 1200, 3600, 7200, 18000], xFmt: durTick, tipTitle: durLabel, yFmt: (v) => fmtNum(v), yUnit: 'W' });
  chart.setData([
    { name: 'Cette sortie', color: SERIES[0], points: toPoints((d) => (curve[d] != null ? [d, curve[d]] : null)) },
    { name: 'Vos records', color: SERIES[1], points: toPoints((d) => (best[d] ? [d, best[d].w] : null)) },
  ]);

  // record markers on the ride timeline: beaten records by default, any
  // duration on click (a second click removes it again)
  const mark = (d) => ({ d, start: at[d], watts: curve[d], pr: prs.includes(d) });
  let marks = prs.map(mark);
  let focus = null;
  const hint = m.body.querySelector('#rdHint'), usual = hint.textContent;
  if (opts.portion) {
    // the passage over a segment, alone: the records come back on click
    const T = doc.samples.t || [], p = opts.portion;
    let i0 = 0;
    while (i0 < T.length - 1 && T[i0] < p.t0) i0++;
    marks = [{ id: 'portion', d: Math.max(2, Math.round(p.sec)), start: i0, watts: p.watts, name: p.name }];
    focus = 'portion';
    m.body.querySelectorAll('.best.sel').forEach((t) => t.classList.remove('sel'));
    hint.textContent = `Les balises encadrent votre passage sur le segment « ${p.name} ». Cliquez sur une durée plus bas pour encadrer aussi un record.`;
  }
  rideChart = new RideChart(m.body.querySelector('#rdRide'), doc.samples);
  rideChart.setMarks(marks, focus);
  rows = curvesUnder(m.body, doc, rideChart);
  segments = rideSegments(m.body.querySelector('#rdSegs'), doc, {
    metas,
    portion: opts.portion,
    // the passage that is open, framed on the power of the ride
    frame: (p) => {
      const T = doc.samples.t || [];
      marks = marks.filter((x) => x.id !== 'portion');
      if (p) marks.push({ ...p, id: 'portion', start: Math.max(0, T.findIndex((t) => t >= p.t0)) });
      focus = p ? 'portion' : null;
      hint.textContent = usual;
      m.body.querySelectorAll('.best.focus').forEach((t) => t.classList.remove('focus'));
      rideChart.setMarks(marks, focus);
    },
    leave: (fn) => close(() => {
      opts.onClose && opts.onClose();
      fn();
    }),
    // (the way back is this sheet, where it was; at the end of a ride, over the history)
    again: (passage, film, { portion, whole }) => {
      const extra = { portion, back: { top: m.body.scrollTop, whole, fix: doc.corrected?.at } };
      close(() => opts.onReplay({
        passage,
        film,
        back: () => {
          if (opts.endOfRide) app.navigate('history');
          openRideDetails(doc.id, opts.endOfRide ? null : opts.onClose, extra);
        },
      }));
    },
    whole: back ? back.whole : !!opts.portion,
    painted: () => back && (m.body.scrollTop = back.top),
  });
  if (opts.portion && !back) requestAnimationFrame(() => m.body.querySelector('#rdRide').scrollIntoView({ block: 'center' }));
  const picked = new Set(); // (those clicked: for the picture of the records)
  const toggle = (tile) => {
    const d = +tile.dataset.d;
    picked.add(d);
    const has = marks.some((x) => !x.id && x.d === d);
    if (has && focus === d) {
      marks = marks.filter((x) => x.id || x.d !== d);
      focus = null;
      picked.delete(d);
    } else {
      if (!has) marks.push(mark(d));
      focus = d;
    }
    m.body.querySelectorAll('.best[data-d]').forEach((t) => {
      t.classList.toggle('sel', marks.some((x) => !x.id && x.d === +t.dataset.d));
      t.classList.toggle('focus', +t.dataset.d === focus);
    });
    rideChart.setMarks(marks, focus);
    m.body.querySelector('#rdRide').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  m.body.querySelectorAll('.best[data-d]').forEach((t) => {
    t.onclick = () => toggle(t);
    t.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      toggle(t);
    };
  });

  renderStravaBox(m.body.querySelector('#stravaBox'), doc, prs, !!opts.endOfRide);

  const close = (fn) => {
    next = fn;
    m.close();
  };
  m.body.querySelector('#sFit').onclick = () => exportFit(doc);
  m.body.querySelector('#sCsv').onclick = () => exportAnalysis(doc);
  m.body.querySelector('#sReplay').onclick = () => close(opts.onReplay);
  if (m.body.querySelector('#sVs')) m.body.querySelector('#sVs').onclick = () => openVersus(doc, metas, opts.endOfRide ? {} : { hide: () => close(), back: () => openRideDetails(doc.id, opts.onClose) });
  m.body.querySelector('#sStory').onclick = () => close(() => opts.onReplay({ story: true }));
  m.body.querySelector('#sRecords').onclick = () => close(() => opts.onReplay({ story: true, records: [...picked] }));
  const fix = () => openCorrectRide(doc, (d) => close(() => showRideDetails(d, opts)));
  if (m.body.querySelector('#sFix')) m.body.querySelector('#sFix').onclick = fix;
  if (m.body.querySelector('#sFixAgain')) m.body.querySelector('#sFixAgain').onclick = (e) => (e.preventDefault(), fix());
  m.body.querySelector('#sClose').onclick = () => close(opts.onClose);
  return m;
}

// The pictures taken during the ride, and the way to Strava: they go with the
// ride when Strava has opened that door, else they are dropped on the page of the activity.
async function photoBox(box, doc) { // (by hand: history.js dropPhotos)
  const S = state.settings, had = doc.photos ? await api.photos.read(doc.photos).catch(() => []) : [];
  if (!box.isConnected) return;
  const sent = doc.strava && doc.strava.url && !doc.strava.imported;
  box.hidden = false;
  if (!had.length) {
    box.innerHTML = `<div class="row gap wrap between"><div><b>Pas de photo de cette sortie</b><div class="muted small">Ouvrez « Revoir », arrêtez-vous où vous voulez, puis cliquez sur « Photo ». Elles s’ajouteront ici.</div></div>
      <button class="btn" id="phMake">${icon('play', 15)} Faire des photos</button></div>`;
    box.querySelector('#phMake').onclick = () => document.querySelector('.modal-back #sReplay').click();
    return;
  }
  box.innerHTML = `<div class="row gap wrap between"><div><b>${had.length} photo${had.length > 1 ? 's' : ''} de la sortie</b><div class="muted small">${sent && doc.strava.photos ? `${doc.strava.photos} déjà sur Strava. Un clic ouvre votre activité et le dossier pour en ajouter d’autres.` : sent && doc.strava.photoWhy && doc.strava.photoWhy !== 'closed' ? `Strava avait ouvert l’envoi, mais il a échoué (${esc(doc.strava.photoWhy)}). Un clic ouvre votre activité et le dossier : il reste à glisser les photos dans la page.` : sent ? 'Strava réserve l’envoi automatique des photos aux logiciels qu’il a acceptés, et ne l’a pas ouvert à votre accès. Un clic ouvre votre activité et le dossier : il reste à glisser les photos dans la page.' : 'Rangées dans votre dossier Images. Elles partent avec la sortie si Strava l’accepte pour votre accès.'}</div></div>
      <div class="row gap"><button class="btn" id="phOpen">${icon('folder', 15)} Ouvrir le dossier</button>${sent ? `<button class="btn primary" id="phAdd">${icon('strava', 15)} Ajouter sur Strava</button>` : ''}</div></div>
    <div class="photo-row"></div>
    <label class="check small"><input type="checkbox" id="phOn"${S.photos !== false ? ' checked' : ''}> Prendre des photos pendant mes sorties</label>`;
  const row = box.querySelector('.photo-row');
  for (const b of had) {
    const img = document.createElement('img'), url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }));
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.alt = 'Photo de la sortie';
    img.src = url;
    row.append(img);
  }
  const open = () => api.photos.open(doc.photos).catch((e) => toast(e.message, 'error'));
  box.querySelector('#phOpen').onclick = open;
  if (sent) box.querySelector('#phAdd').onclick = () => dropPhotos(doc);
  box.querySelector('#phOn').onchange = (e) => {
    S.photos = e.target.checked;
    state.save();
  };
}

async function renderStravaBox(box, doc, prs, endOfRide) {
  const photos = box.parentElement && box.parentElement.querySelector('#photoBox');
  if (photos) void photoBox(photos, doc);
  const S = state.settings;
  const st = await api.strava.status().catch(() => ({ connected: false, configured: false }));
  if (doc.strava && doc.strava.outdated && st.connected) {
    box.innerHTML = `<div class="row gap wrap between"><div class="row gap">${icon('strava', 20)}<div><b>La version sur Strava date d’avant la correction</b><div class="muted small">Strava ne permet pas de remplacer le fichier d’une activité : supprimez l’ancienne activité sur Strava (bouton « Ouvrir », puis … → Supprimer), puis envoyez la version corrigée.</div></div></div>
      <div class="row gap"><button class="btn" id="stOpen">${icon('strava')} Ouvrir l’ancienne</button><button class="btn primary" id="stResend">${icon('strava')} Envoyer la version corrigée</button></div></div>`;
    box.querySelector('#stOpen').onclick = () => api.shell.open(doc.strava.url);
    box.querySelector('#stResend').onclick = async () => {
      const r = await uploadToStrava(doc, box.querySelector('#stResend'), { name: doc.name });
      if (r) renderStravaBox(box, doc, prs, endOfRide);
    };
    return;
  }
  if (doc.strava) {
    box.innerHTML = `<div class="row gap wrap between"><div class="row gap">${icon('strava', 20)}<div><b>${doc.strava.imported ? 'Sortie importée de Strava' : 'Sortie envoyée sur Strava'}</b><div class="muted small">${doc.strava.imported ? 'Elle vient de votre compte Strava.' : doc.strava.duplicate ? 'Elle y était déjà.' : 'Elle apparaît dans votre fil Strava en « Vélo virtuel ».'}</div></div></div>
      <button class="btn" id="stOpen">${icon('strava')} Voir sur Strava</button></div>`;
    box.querySelector('#stOpen').onclick = () => api.shell.open(doc.strava.url);
    return;
  }
  if (!st.connected) {
    box.innerHTML = `<div class="row gap wrap between"><div class="row gap">${icon('strava', 20)}<div><b>Envoyer sur Strava</b><div class="muted small">${st.configured
      ? 'Votre compte Strava n’est pas connecté.'
      : 'Configurez Strava une fois dans Réglages → Strava. Vous pourrez ensuite envoyer cette sortie depuis l’Historique.'}</div></div></div>
      ${st.configured ? `<button class="btn" id="stConn">${icon('strava')} Connecter Strava</button>` : ''}</div>`;
    const c = box.querySelector('#stConn');
    if (c) c.onclick = async () => {
      try {
        await api.strava.connect();
        renderStravaBox(box, doc, prs, endOfRide);
      } catch (e) {
        toast(e.message, 'error', 8000);
      }
    };
    return;
  }
  const a = st.athlete || {};
  box.innerHTML = `
    <div class="row gap" style="margin-bottom:10px">${icon('strava', 20)}<b>Envoyer sur Strava</b><span class="muted small">compte ${esc((a.firstname || '') + ' ' + (a.lastname || ''))}</span></div>
    <div class="form two">
      <label>Titre de l’activité<input class="input" id="stName" maxlength="200"></label>
      <label>Description<textarea class="input" id="stDesc" rows="8" maxlength="2000"></textarea></label>
    </div>
    <div class="row gap wrap between" style="margin-top:10px">
      <label class="check"><input type="checkbox" id="stAuto"${S.strava.autoUpload ? ' checked' : ''}> Envoyer automatiquement à la fin de chaque sortie</label>
      <button class="btn primary" id="stSend">${icon('strava')} Envoyer sur Strava</button>
    </div>`;
  box.querySelector('#stName').value = doc.name;
  const area = box.querySelector('#stDesc');
  area.placeholder = 'Recherche des cols et des segments franchis…';
  // (looked for meanwhile: what the rider has typed stays)
  const words = stravaDescription(doc, prs).then((t) => {
    if (!area.value) area.value = t;
    area.placeholder = '';
  });
  box.querySelector('#stAuto').onchange = (e) => {
    S.strava.autoUpload = e.target.checked;
    state.save();
  };
  const send = async () => {
    const name = box.querySelector('#stName').value.trim() || doc.name;
    box.querySelector('#stSend').disabled = true;
    await words;
    const description = area.value;
    const r = await uploadToStrava(doc, box.querySelector('#stSend'), { name, description });
    if (r) renderStravaBox(box, doc, prs, endOfRide);
  };
  box.querySelector('#stSend').onclick = send;
  if (endOfRide && S.strava.autoUpload) send();
}

// "Analyse de la séance": score, what to keep, what to improve, efforts.
function reviewHtml(r) {
  if (r.score == null) return `<section class="review"><h3>${icon('check')} Analyse de la séance</h3><p class="muted">${esc(r.headline)}</p></section>`;
  const cls = r.score >= 85 ? 's1' : r.score >= 70 ? 's2' : r.score >= 55 ? 's3' : 's4';
  const li = (arr) => arr.map((x) => `<li>${esc(x)}</li>`).join('');
  return `<section class="review">
    <div class="review-head">
      <div class="review-score ${cls}"><b>${r.score}</b><span>/100</span></div>
      <div><h3>Analyse de la séance · ${esc(r.grade)}</h3><div class="muted small">${esc(r.headline)}</div></div>
    </div>
    <div class="review-cols">
      <div class="review-keep"><h4>${icon('check', 14)} À garder</h4><ul>${li(r.keep)}</ul></div>
      <div class="review-improve"><h4>${icon('bolt', 14)} À améliorer</h4>${r.improve.length ? `<ul>${li(r.improve)}</ul>` : '<p class="muted small">Rien à signaler : bravo !</p>'}</div>
    </div>
    ${r.intervals.length ? `<div class="review-int">${r.intervals.map((i) => `<span class="${i.ok ? 'ok' : i.pct < 95 ? 'low' : 'high'}" title="${esc(i.label)} : ${fmtTime(i.duration)} · cible ${i.target} W · réalisé ${i.actual} W${i.cad ? ' · ' + i.cad + ' rpm' : ''}">${esc(i.label)} <b>${i.actual}</b>/${i.target} W · ${i.pct} %</span>`).join('')}</div>` : ''}
  </section>`;
}

// How long the breakaway lasted
function chaseHtml(c) {
  if (!c) return '';
  const name = ((CHASES.find((k) => k[0] === c.kind) || [])[1] || '').toLowerCase();
  return `<section class="race-end"><h3>${icon('target')} Échappée : ${fmtTime(c.sec)} <small class="muted">${esc(name)}</small>${c.record ? ' <span class="badge">Record</span>' : ''}</h3><p class="muted small" style="margin:0">${c.won ? 'Le peloton ne vous a jamais repris.' : 'Avant d’être repris par le peloton.'} ${fmtKm(c.dist, 1)} parcourus en tête ; à la fin, il roulait à ${c.level} % de votre FTP.</p></section>`;
}

// The ranking of a race against virtual riders
function raceHtml(race) {
  if (!race || !race.rows) return '';
  const first = race.rows[0].sec, nth = (n) => (n === 1 ? '1er' : `${n}e`);
  const say = race.place === 1 ? 'Victoire !' : `${nth(race.place)} sur ${race.rows.length}`;
  return `<section class="race-end"><h3>${icon('flag')} ${race.tour ? `${esc(race.tour.name)}, étape ${race.tour.stage}` : 'Course'} : ${say} <small class="muted">${race.tour ? `${nth(race.tour.place)} au général${race.tour.last ? ' final' : ''} · ` : ''}adversaires virtuels, ${esc(((LEVELS.find((l) => l[0] === race.level) || [])[1] || '').toLowerCase())}</small></h3>
    <div class="race-rows">${race.rows.map((r, i) => `<div class="race-row${r.mine ? ' me' : ''}"><small>${i + 1}</small><i style="background:${esc(r.shirt || '#9aa7c7')}"></i><span>${esc(r.name)}${r.kind ? ` <em>${esc(r.kind)}</em>` : ''}</span><b>${r.wkg ? `${fmtNum(r.wkg, 1)} W/kg` : ''}</b><b>${i ? `+${r.sec - first < 60 ? `${fmtNum(r.sec - first, 1)} s` : fmtTime(r.sec - first)}` : fmtTime(r.sec)}</b></div>`).join('')}</div></section>`;
}
