// "Importer depuis Strava" (Historique): rides recorded with a power meter,
// with their GPS track added to the route library.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { rideMeta } from '../ride/session.js';
import { powerCurve } from '../stats/power.js';
import { newRecords } from '../stats/records.js';
import { stravaToRide, stravaRideId } from '../io/stravaimport.js';
import { saveRouteFromPoints } from './routes.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { fmtKm, fmtDuration, fmtNum } from '../ui/format.js';

const dayFr = (iso) => new Date(iso).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const SPORT = { Ride: 'Route', VirtualRide: 'Virtuelle', GravelRide: 'Gravel', MountainBikeRide: 'VTT', Velomobile: 'Vélomobile', Handcycle: 'Handbike' };

export async function openStravaImport(onDone) {
  const P = state.settings.profile;
  const m = modal({
    title: 'Importer des sorties Strava',
    wide: true,
    content: `
      <div class="simp">
        <p class="muted">Seules les sorties de vélo enregistrées avec un <b>capteur de puissance</b> sont proposées (les watts estimés par Strava sont ignorés).
        Chaque sortie arrive dans l’Historique avec ses données seconde par seconde (puissance, cardio, cadence, vitesse, altitude) et son tracé GPS est ajouté à vos Parcours.</p>
        <div id="simpState" class="simp-state muted">Chargement de vos activités Strava…</div>
        <div class="simp-list" id="simpList"></div>
        <div class="row between wrap gap simp-more"><span class="muted small" id="simpHidden"></span><button class="btn sm" id="simpMore" hidden>Charger des sorties plus anciennes</button></div>
        <div class="simp-opts">
          <label class="check"><input type="checkbox" id="simpRoutes" checked> Ajouter le parcours (GPX) de chaque sortie à mes Parcours</label>
          <label class="check"><input type="checkbox" id="simpLog"> Utiliser l’historique de poids du profil pour les W/kg (sinon votre poids actuel : ${fmtNum(P.weightKg, 1)} kg)</label>
        </div>
        <div class="simp-progress" id="simpProg" hidden><div class="bar"><i></i></div><div class="muted small" id="simpProgTxt"></div></div>
        <div class="row between gap simp-foot">
          <span class="muted small" id="simpCount"></span>
          <div class="row gap"><button class="btn ghost" id="simpAll">Tout cocher</button><button class="btn ghost" id="simpCancel">Fermer</button><button class="btn primary" id="simpGo" disabled>${icon('download', 14)} Importer</button></div>
        </div>
      </div>`,
  });
  const B = m.body;
  const $ = (q) => B.querySelector(q);
  const items = [];
  const chosen = new Set();
  let page = 1, hidden = 0, rate = null, busy = false, stop = false;

  const metas = await api.rides.list();
  const known = new Map();
  for (const r of metas) {
    if (r.strava && r.strava.activityId) known.set(String(r.strava.activityId), r.strava.imported ? 'Déjà importée' : 'Déjà dans CycloSim (envoyée depuis l’appli)');
    if (/^rs\d+$/.test(r.id)) known.set(r.id.slice(2), 'Déjà importée');
  }

  const countTxt = () => {
    const n = chosen.size;
    let t = n ? `${n} sortie${n > 1 ? 's' : ''} sélectionnée${n > 1 ? 's' : ''} · ${n} requête${n > 1 ? 's' : ''} Strava` : 'Cochez les sorties à importer';
    if (rate && rate.left15 != null) t += ` · ${rate.left15} requête${rate.left15 > 1 ? 's' : ''} disponible${rate.left15 > 1 ? 's' : ''} ce quart d’heure`;
    $('#simpCount').textContent = t;
    $('#simpGo').disabled = !n || busy;
    $('#simpGo').innerHTML = `${icon('download', 14)} Importer${n ? ' ' + n + ' sortie' + (n > 1 ? 's' : '') : ''}`;
  };

  const renderList = () => {
    $('#simpList').innerHTML = items.length
      ? items
          .map((a) => {
            const done = known.get(a.id);
            const badges = [SPORT[a.sportType] || a.sportType, a.trainer ? 'Home trainer' : '', a.gps ? '' : 'Sans GPS', a.hasHr ? 'Cardio' : ''].filter(Boolean).map((b) => `<span class="badge">${esc(b)}</span>`).join(' ');
            return `<label class="simp-row ${done ? 'done' : ''}" data-id="${esc(a.id)}">
              <input type="checkbox" ${done ? 'disabled' : chosen.has(a.id) ? 'checked' : ''}>
              <div class="grow"><b>${esc(a.name)}</b><div class="muted small">${esc(dayFr(a.startLocal || a.start))} · ${badges}${done ? ` <span class="badge ok">${esc(done)}</span>` : ''}</div></div>
              <div class="simp-nums"><span>${fmtKm(a.distance)}</span><span>${fmtDuration(a.movingTime)}</span><span><b>${fmtNum(a.avgWatts)} W</b>${a.weightedWatts ? ` <span class="muted">NP ${fmtNum(a.weightedWatts)}</span>` : ''}</span></div>
            </label>`;
          })
          .join('')
      : '';
    B.querySelectorAll('.simp-row input').forEach((cb) => {
      cb.onchange = () => {
        const id = cb.closest('.simp-row').dataset.id;
        cb.checked ? chosen.add(id) : chosen.delete(id);
        countTxt();
      };
    });
    $('#simpHidden').textContent = hidden ? `${hidden} sortie${hidden > 1 ? 's' : ''} de vélo sans capteur de puissance masquée${hidden > 1 ? 's' : ''}.` : '';
    countTxt();
  };

  const showState = (html) => {
    $('#simpState').innerHTML = html;
    $('#simpState').hidden = !html;
  };

  const load = async () => {
    $('#simpMore').disabled = true;
    try {
      const st = await api.strava.status();
      if (!st.configured) {
        showState(`Strava n’est pas encore configuré. <button class="btn sm" id="simpSettings">Ouvrir les Réglages</button>`);
        $('#simpSettings').onclick = () => { m.close(); app.navigate('settings'); };
        return;
      }
      if (!st.connected) {
        showState(`Votre compte Strava n’est pas connecté. <button class="btn sm primary" id="simpConnect">Se connecter à Strava</button>`);
        $('#simpConnect').onclick = connect;
        return;
      }
      const res = await api.strava.activities({ page, perPage: 100 });
      if (res.needScope) {
        showState(`Pour lire vos sorties, CycloSim doit recevoir l’autorisation « voir les données de vos activités ». <button class="btn sm primary" id="simpConnect">Autoriser sur Strava</button>`);
        $('#simpConnect').onclick = connect;
        return;
      }
      rate = res.rate || rate;
      for (const a of res.items) {
        if (!a.powerMeter) { hidden++; continue; }
        items.push(a);
      }
      page++;
      showState(items.length ? '' : res.more ? 'Aucune sortie avec capteur de puissance dans les 100 dernières activités.' : 'Aucune sortie avec capteur de puissance sur votre compte Strava.');
      $('#simpMore').hidden = !res.more;
      renderList();
    } catch (e) {
      showState(`<span class="err">${esc(e.message || String(e))}</span>`);
    } finally {
      $('#simpMore').disabled = false;
    }
  };

  async function connect() {
    try {
      showState('Connexion à Strava…');
      await api.strava.connect();
      page = 1;
      items.length = 0;
      hidden = 0;
      await load();
    } catch (e) {
      showState(`<span class="err">${esc(e.message || String(e))}</span>`);
    }
  }

  const run = async () => {
    const list = items.filter((a) => chosen.has(a.id));
    if (!list.length) return;
    busy = true;
    stop = false;
    countTxt();
    $('#simpProg').hidden = false;
    $('#simpCancel').textContent = 'Arrêter';
    const addRoutes = $('#simpRoutes').checked;
    const useLog = $('#simpLog').checked;
    const profile = { ...state.settings.profile };
    if (!useLog) profile.weightLog = [];
    let ok = 0, routesAdded = 0;
    const errors = [];
    let all = await api.rides.list();
    for (let i = 0; i < list.length && !stop; i++) {
      const a = list[i];
      $('#simpProg .bar i').style.width = `${(i / list.length) * 100}%`;
      $('#simpProgTxt').textContent = `${i + 1} / ${list.length} · ${a.name}`;
      try {
        const { streams, rate: r } = await api.strava.activityStreams(a.id);
        if (r) rate = r;
        const { doc, routePoints } = stravaToRide(a, streams, profile);
        if (addRoutes && routePoints) {
          const { doc: rd } = await saveRouteFromPoints(a.name, routePoints, 'strava', { stravaActivityId: a.id });
          doc.routeId = rd.id;
          routesAdded++;
        }
        // records compared with the rides done before this one
        const curve = powerCurve(doc.samples.power).curve;
        const before = all.filter((x) => String(x.createdAt) < String(doc.createdAt) && x.id !== doc.id);
        const prs = newRecords(curve, before);
        if (prs.length) doc.prs = prs;
        const meta = rideMeta(doc);
        await api.rides.save(doc, meta);
        all.push(meta);
        known.set(a.id, 'Déjà importée');
        chosen.delete(a.id);
        ok++;
      } catch (e) {
        errors.push(`${a.name} : ${e.message || e}`);
        if (/Limite de requêtes/.test(e.message || '')) break;
      }
    }
    $('#simpProg .bar i').style.width = '100%';
    busy = false;
    $('#simpCancel').textContent = 'Fermer';
    let msg = `${ok} sortie${ok > 1 ? 's' : ''} importée${ok > 1 ? 's' : ''}`;
    if (routesAdded) msg += `, ${routesAdded} parcours ajouté${routesAdded > 1 ? 's' : ''}`;
    if (stop) msg += ' (import arrêté)';
    $('#simpProgTxt').innerHTML = esc(msg) + (errors.length ? `<div class="err">${errors.map(esc).join('<br>')}</div>` : '');
    renderList();
    if (ok) toast(msg, 'ok', 6000);
    if (ok && onDone) onDone();
  };

  $('#simpMore').onclick = load;
  $('#simpGo').onclick = run;
  $('#simpAll').onclick = () => {
    const free = items.filter((a) => !known.has(a.id));
    const allOn = free.every((a) => chosen.has(a.id));
    free.forEach((a) => (allOn ? chosen.delete(a.id) : chosen.add(a.id)));
    $('#simpAll').textContent = allOn ? 'Tout cocher' : 'Tout décocher';
    renderList();
  };
  $('#simpCancel').onclick = () => {
    if (busy) stop = true;
    else m.close();
  };
  load();
}

export { stravaRideId };
