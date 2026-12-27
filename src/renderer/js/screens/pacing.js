// « Feuille de route »: how to ride a route outside on a given day. Watts and effort of
// each climb, times of passage, stops, food, daylight, and what each wind changes.
import { api } from '../api.js';
import { state } from '../state.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtKm, fmtNum } from '../ui/format.js';
import { Route } from '../route/route.js';
import { portionsOf } from '../route/portions.js';
import { CDA_PRESETS } from '../ride/session.js';
import { EFFORTS, WINDS, feelOf, foodFor, paceRoute, sheetOf, stopsFor, sunOf, windRose } from '../stats/pacing.js';
import { drawSheet } from '../ui/sheetart.js';
import { openPhone } from '../ui/phonebox.js';

const long = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const pad = (n) => String(n).padStart(2, '0');
export const hour = (s) => {
  const m = Math.round(s / 60), d = Math.floor(m / 1440);
  return `${pad(Math.floor((m % 1440) / 60))}:${pad(m % 60)}${d ? ' (lendemain)' : ''}`;
};
export const lasts = (s) => {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${pad(m % 60)}`;
};
const toDay = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const FROM = { nord: 'du nord', 'nord-est': 'du nord-est', est: 'd’est', 'sud-est': 'du sud-est', sud: 'du sud', 'sud-ouest': 'du sud-ouest', ouest: 'd’ouest', 'nord-ouest': 'du nord-ouest' };

/** routeId: the route, or null to choose it here; date: 'YYYY-MM-DD'; km: the distance looked for */
export async function openPacing({ routeId = null, date = null, km = null } = {}) {
  const S = state.settings, all = (await api.routes.list()).filter((r) => r.distance > 2000);
  if (!all.length) return void toast('Ajoutez d’abord un parcours dans l’onglet « Parcours ».', 'warn', 6000);
  const near = (r) => (km ? Math.abs(r.distance / 1000 - km) : 0), list = all.slice().sort((a, b) => near(a) - near(b));
  const o = { effort: 'even', start: '08:00', from: 6, kmh: 0, rest: 10, stops: null, ...(S.pace || {}), id: routeId || list[0].id, date: date || keyOf(new Date(Date.now() + 864e5)) };
  o.stops = null; // (asked again for each route)
  const m = modal({ title: 'Feuille de route', wide: true, content: '<div class="pc"><div class="spinner"></div></div>' }), box = m.body.querySelector('.pc');
  let doc = null, route = null, back = null, climbs = [], plan = null;

  async function load() {
    doc = await api.routes.get(o.id);
    route = new Route(doc);
    back = route.closed ? new Route({ ...doc, points: doc.points.slice().reverse() }) : null;
    climbs = portionsOf(route, doc).list.filter((q) => q.kind === 'climb' && q.gain >= 40);
  }
  function compute() {
    const P = S.profile, me = { ftp: P.ftp || 200, kg: P.weightKg || 75, bikeKg: P.bikeKg, cda: (CDA_PRESETS[S.sim.position] || CDA_PRESETS.hoods).cda, crr: S.sim.crr, effort: EFFORTS.find((e) => e.id === o.effort).k }, wind = { from: +o.from, kmh: +o.kmh };
    const pace = paceRoute(route, { ...me, wind }), [h, mi] = o.start.split(':').map(Number), startSec = h * 3600 + mi * 60, stops = o.stops == null ? stopsFor(pace.sec) : +o.stops;
    const sheet = sheetOf(pace, route.length, { climbs, stops, rest: +o.rest, startSec }), total = sheet.end - startSec;
    const at = route.latLon(route.x[0], route.z[0]), day = toDay(o.date), sun = Math.abs(at[0]) > 1 ? sunOf(at[0], at[1], day) : null;
    const rose = wind.kmh > 0 ? windRose(route, me, wind.kmh) : null, still = rose ? paceRoute(route, me).sec : pace.sec;
    plan = { name: doc.name, pace, sheet, total, stops, startSec, sun, food: foodFor(pace, total), rose, still, wind, ftp: me.ftp, length: route.length, up: route.stats.ascent, day: long(day), windText: wind.kmh ? `vent ${FROM[WINDS[wind.from]]}, ${wind.kmh} km/h` : 'sans vent', other: back && wind.kmh ? paceRoute(back, { ...me, wind }).sec - pace.sec : null };
  }
  const night = () => {
    const s = plan.sun;
    if (!s) return '';
    const dark = Math.max(0, Math.min(s.up, plan.sheet.end) - plan.startSec) + Math.max(0, plan.sheet.end - Math.max(s.down, plan.startSec));
    return `<div class="notice ${dark > 600 ? 'warn' : ''}">${icon('clock', 18)}<span>Lever du soleil vers ${hour(s.up)}, coucher vers ${hour(s.down)}. ${dark > 600 ? `<b>Environ ${lasts(dark)} de nuit</b> : éclairage avant et arrière obligatoire${plan.sheet.end > s.down ? '. Partir plus tôt ou raccourcir réduit la nuit du soir' : ''}.` : 'Tout se fait de jour.'}</span></div>`;
  };
  const diff = (d) => (Math.abs(d) < 45 ? '=' : `${d > 0 ? '+' : '−'}${lasts(Math.abs(d))}`);
  const rose = () => {
    if (!plan.rose) return '<p class="muted small">Indiquez une force de vent : l’application compare les huit directions.</p>';
    const cell = (i) => `<button class="${plan.wind.from === i ? 'on' : ''} ${plan.rose[i].sec < plan.still - 45 ? 'good' : plan.rose[i].sec > plan.still + 45 ? 'bad' : ''}" data-from="${i}"><small>${WINDS[i]}</small><b>${diff(plan.rose[i].sec - plan.still)}</b></button>`;
    const best = plan.rose.reduce((a, b) => (b.sec < a.sec ? b : a));
    return `<div class="pc-rose">${[7, 0, 1].map(cell).join('')}${cell(6)}<div><small>sans vent</small><b>${lasts(plan.still)}</b></div>${cell(2)}${[5, 4, 3].map(cell).join('')}</div>
      <p class="small">Le meilleur vent pour ce parcours : <b>${FROM[WINDS[best.from]]}</b>.${plan.other != null && Math.abs(plan.other) > 60 ? ` Avec le vent choisi, la boucle <b>dans l’autre sens</b> prendrait ${lasts(Math.abs(plan.other))} de ${plan.other < 0 ? 'moins' : 'plus'}.` : ''}</p>`;
  };
  const row = (r) => `<tr class="${r.kind}"><td class="num">${fmtNum(r.s / 1000, r.kind === 'climb' ? 1 : 0)}</td><td><b>${hour(r.at)}</b></td><td>${r.kind === 'stop' ? `${icon('pause', 14)} <b>${r.name}</b> <span class="muted">${r.min} min</span>` : r.kind === 'climb' ? `${icon('mountain', 14)} <b>${esc(r.name)}</b> <span class="muted">${fmtKm(r.length)} à ${fmtNum(r.avg, 1)} %, ${lasts(r.sec)}</span>` : `<span class="muted">${r.name}</span>`}</td><td class="num">${r.w ? `<b>${fmtNum(r.w)} W</b>` : ''}</td><td class="num">${r.w ? `${feelOf(r.w / plan.ftp)}/10` : ''}</td></tr>`;

  function draw() {
    compute();
    const p = plan, sel = (id, list2, v) => `<select class="input" id="${id}">${list2.map(([a, b]) => `<option value="${a}"${String(a) === String(v) ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select>`;
    box.innerHTML = `
      <div class="pc-set">
        <label class="wide">Parcours${sel('pcRoute', list.map((r) => [r.id, `${r.name} · ${fmtKm(r.distance, 0)}`]), o.id)}</label>
        <label>Jour<input class="input" type="date" id="pcDate" value="${o.date}"></label>
        <label>Départ<input class="input" type="time" id="pcStart" value="${o.start}"></label>
        <label>Allure${sel('pcEffort', EFFORTS.map((e) => [e.id, e.label]), o.effort)}</label>
        <label>Vent venant${sel('pcFrom', WINDS.map((w, i) => [i, FROM[w]]), o.from)}</label>
        <label>Force annoncée${sel('pcKmh', [0, 5, 10, 15, 20, 25, 30, 40, 50].map((v) => [v, v ? `${v} km/h` : 'aucun vent']), o.kmh)}</label>
        <label>Arrêts${sel('pcStops', Array.from({ length: 13 }, (_, i) => [i, i ? `${i}` : 'aucun']), p.stops)}</label>
        <label>Durée d’un arrêt${sel('pcRest', [5, 10, 15, 20, 30, 45].map((v) => [v, `${v} min`]), o.rest)}</label>
      </div>
      <div class="summary-grid pc-sum">
        <div><label>Arrivée vers</label><b>${hour(p.sheet.end)}</b></div><div><label>Sur le vélo</label><b>${lasts(p.pace.sec)}</b></div><div><label>Avec les arrêts</label><b>${lasts(p.total)}</b></div><div><label>Vitesse</label><b>${fmtNum((p.length / p.pace.sec) * 3.6, 1)} km/h</b></div>
        <div><label>Puissance moyenne</label><b>${fmtNum(p.pace.avg)} W</b></div><div><label>Part de la FTP</label><b>${fmtNum(p.pace.share * 100)} %</b></div><div><label>À manger</label><b>${p.food.per ? `${fmtNum(p.food.carbs)} g` : 'rien'}</b></div><div><label>À boire</label><b>${fmtNum(p.food.water, 1)} l</b></div>
      </div>
      ${night()}
      <div class="pc-two"><div><h4>${icon('flag', 16)} Kilomètre par kilomètre</h4>
        <table class="rec-table pc-table"><thead><tr><th class="num">Km</th><th>Heure</th><th>Quoi</th><th class="num">Puissance</th><th class="num">Effort</th></tr></thead><tbody>${p.sheet.rows.map(row).join('')}<tr class="stop"><td class="num">${fmtNum(p.length / 1000)}</td><td><b>${hour(p.sheet.end)}</b></td><td>${icon('flag', 14)} <b>Arrivée</b></td><td></td><td></td></tr></tbody></table></div>
        <div><h4>${icon('satellite', 16)} Quel vent choisir ?</h4>${rose()}
          <h4>${icon('heart', 16)} Tenir jusqu’au bout</h4><ul class="pc-tips"><li><b>${p.food.per ? `${p.food.per} g de glucides par heure` : 'De l’eau suffit'}</b>${p.food.per ? ', dès la première demi-heure, un peu toutes les 20 à 30 min' : ' pour une sortie aussi courte'}.</li><li>Boire toutes les 15 min, avec du sel au-delà de deux heures.</li><li>Sans capteur de puissance, suivez la colonne « Effort » : à 3 ou 4 sur 10, on parle sans peine.</li></ul></div></div>
      <p class="muted small">Estimation d’après votre FTP (${fmtNum(p.ftp)} W), votre poids et la physique du vélo : la météo, la route, le trafic et la forme du jour changent le résultat.</p>
      <div class="row end gap wrap"><button class="btn" id="pcSave">${icon('download', 16)} Enregistrer l’image</button><button class="btn primary" id="pcPhone">${icon('phone', 16)} L’emporter sur mon téléphone</button></div>`;
    const $ = (q) => box.querySelector(q), keep = () => {
      S.pace = { effort: o.effort, start: o.start, from: +o.from, kmh: +o.kmh, rest: +o.rest };
      void state.save();
    };
    const again = () => {
      const top = m.body.scrollTop;
      draw();
      m.body.scrollTop = top;
    };
    const on = (q, k, f = null) => ($(q).onchange = async (e) => {
      if (!e.target.value) return again(); // (a date or an hour taken away)
      o[k] = e.target.value;
      if (f) await f();
      keep();
      again();
    });
    on('#pcRoute', 'id', async () => {
      o.stops = null;
      await load();
    });
    on('#pcDate', 'date');
    on('#pcStart', 'start');
    on('#pcEffort', 'effort');
    on('#pcFrom', 'from');
    on('#pcKmh', 'kmh');
    on('#pcStops', 'stops');
    on('#pcRest', 'rest');
    box.querySelectorAll('.pc-rose [data-from]').forEach((b) => (b.onclick = () => {
      o.from = b.dataset.from;
      keep();
      again();
    }));
    let file = null;
    const save = async () => {
      if (file) return file;
      const cv = document.createElement('canvas');
      cv.width = 1080;
      cv.height = 1920;
      drawSheet(cv.getContext('2d'), plan, { hour, lasts });
      const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.93));
      return (file = await api.photos.story(`Feuille de route ${doc.name}`, new Uint8Array(await blob.arrayBuffer())));
    };
    const press = (q, then) => ($(q).onclick = () => save().then(then, (e) => toast(e.message, 'error', 8000)));
    press('#pcSave', (f) => toast('Feuille de route enregistrée ✓', 'ok', 8000, { label: 'Ouvrir le dossier', run: () => api.shell.reveal(f) }));
    press('#pcPhone', (f) => openPhone(f));
  }
  try {
    await load();
    draw();
  } catch (e) {
    m.close();
    toast(e.message, 'error', 8000);
  }
}
