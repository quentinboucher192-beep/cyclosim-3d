// « Depuis Strava » (Mon plan): rides chosen among those of one's own account go
// to their day, with or without a power meter. Several at once, several a day.
import { api } from '../api.js';
import { app } from '../ctx.js';
import { state } from '../state.js';
import { readStreams } from '../io/activity.js';
import { adapt, loadOfRide, matchOf } from '../workout/planadapt.js';
import { dayKey, doneOf } from '../workout/ftpplan.js';
import { zonesOf } from '../stats/zones.js';
import { keepTrack } from './plantrack.js';
import { keepRun } from '../stats/outside.js';
import { bestsOf } from '../stats/sentpower.js';
import { heartZones } from './planride.js';
import { colsOfTrack, sayCols } from '../stats/colrides.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtKm } from '../ui/format.js';

const dayName = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' }), dateOf = (a) => String(a.startLocal || a.start).slice(0, 10);

// the ride of the application that is the same one (sent to Strava, or imported from it)
const twinOf = (rides, a) => rides.find((r) => r.id === `rs${a.id}` || (r.strava && String(r.strava.activityId) === a.id));
// is it in the plan already? (from Strava, or from the file of the watch)
export const inPlan = (plan, a) => ((plan && plan.sent) || []).some((x) => x.id === `s${a.id}` || (/^f\d+$/.test(x.id) && Math.abs(+x.id.slice(1) - Date.parse(a.start) / 1000) < 180));

// For the import of the History: the plan as its tab has it, or null
export function planNow(rides) {
  const plan = state.settings.ftpPlan, { ftp } = state.settings.profile;
  if (!plan || !plan.event) return null;
  const done = doneOf(plan, rides, ftp);
  return { plan, done, rides, sessions: adapt(plan, rides, done, ftp, dayKey(new Date())).sessions.filter((s) => !s.gone) };
}

// Activities put on their day. tell(i, a): the one being read. -> { n, blind }
export async function intoPlan(list, { plan, sessions, done, rides }, tell) {
  const P = state.settings.profile, taken = { ...done }, out = [];
  let blind = 0;
  const had = new Set([...rides, ...(plan.sent || [])].flatMap((x) => (x.cols || []).map((c) => c.id)));
  // the longest first: the session of the day is for it, the others are a bonus
  for (const a of [...list].sort((p, q) => q.movingTime - p.movingTime)) {
    tell(out.length, a);
    // (without watts: a ride planned outside, or a bonus)
    const x = twinOf(rides, a), day = dateOf(a), to = matchOf(a.powerMeter ? sessions : sessions.filter((s) => s.out), taken, day) || '', min = Math.round(a.movingTime / 60), base = { date: day, feel: 2, for: to, ...(to ? {} : { bonus: true }) };
    if (to) taken[to] = true;
    if (x) {
      out.push({ id: `r${x.id}`, ride: x.id, name: x.name, ...base, min: Math.round(x.duration / 60), km: Math.round(x.distance / 100) / 10, up: Math.round(x.ascent) || null, hr: x.avgHr ? Math.round(x.avgHr) : null, maxHr: null, load: Math.round(x.tss) || Math.round(loadOfRide({ min, hr: x.avgHr, feel: 2 }, P.maxHr)) });
      continue;
    }
    let r = null, st = {};
    try {
      st = (await api.strava.activityStreams(a.id)).streams;
      r = readStreams(a, st);
    } catch (e) {
      console.warn('strava', e); // (typed in by hand there, or too many questions: its sums are enough)
      blind++;
    }
    const id = `s${a.id}`, ftp = P.ftp, watts = a.powerMeter && a.avgWatts && ftp > 0 ? { w: Math.round(a.avgWatts), ftp, zones: st.watts && st.time ? zonesOf({ power: st.watts, t: st.time }, ftp) : null, ...bestsOf(st.time, st.watts, a.start) } : null, hr = r && r.hr;
    if (r && r.track) await keepTrack(id, a.name, r.track).catch((e) => console.warn('route of a ride not kept', e));
    if (r && r.track && !a.trainer) await keepRun(a, st).catch((e) => console.warn('ride outside not kept', e));
    out.push({ id, at: new Date(a.start).toISOString(), name: a.name, cols: r && r.track ? colsOfTrack(st.latlng && st.time ? st.latlng : r.track, st.latlng && st.time ? st.time : null) : [], ...base, min, km: Math.round(a.distance / 100) / 10 || null, up: Math.round(a.elevation) || null, hr: hr || null, maxHr: (r && r.maxHr) || null, ...(r && r.beats ? { zones: heartZones(r.beats, P.maxHr) } : {}), ...(watts ? { power: watts } : {}),
      load: Math.round(watts && a.weightedWatts ? (a.movingTime / 36) * (a.weightedWatts / ftp) ** 2 : loadOfRide({ min, hr, beats: r && r.beats, feel: 2 }, P.maxHr)) });
  }
  const ids = new Set(out.map((x) => x.id));
  plan.sent = [...(plan.sent || []).filter((x) => !ids.has(x.id)), ...out];
  for (const x of out) if (x.for && plan.marks) delete plan.marks[x.for];
  state.save();
  sayCols(out.flatMap((x) => x.cols || []), had);
  return { n: out.length, blind };
}

export function openPlanStrava({ plan, sessions, done, rides, date = null, after }) {
  const today = dayKey(new Date()), items = [], chosen = new Set(), used = new Set([...(plan.sent || []).map((x) => x.ride), ...Object.values(done).map((x) => x.ride && x.ride.id)].filter(Boolean));
  const has = (a) => inPlan(plan, a) || (twinOf(rides, a) && used.has(twinOf(rides, a).id));
  let page = 1, busy = false, more = false, closed = false;
  const m = modal({
    title: date ? `Sorties Strava du ${dayName(new Date(date + 'T12:00'))}` : 'Ajouter depuis Strava',
    wide: true,
    onClose: () => (closed = true),
    content: `<div class="simp"><p class="muted">Vos sorties à vélo, <b>avec ou sans capteur de puissance</b>. Chacune va à son jour, même s’il y en a déjà une. Celles sans watts comptent pour les kilomètres, la durée et le dénivelé, jamais dans les watts ni les zones.</p>
      <div class="simp-state muted" id="pvState" role="status">Lecture de vos activités Strava…</div><div class="simp-list" id="pvList"></div>
      <div class="row between gap wrap simp-foot"><button class="btn sm" id="pvMore" hidden>Voir plus ancien</button><span class="grow"></span><button class="btn primary" id="pvGo" disabled></button></div></div>`,
  });
  const $ = (q) => m.body.querySelector(q);
  const tell = (html) => {
    $('#pvState').innerHTML = html;
    $('#pvState').hidden = !html;
  };
  const count = () => {
    const n = chosen.size;
    $('#pvGo').disabled = !n || busy;
    $('#pvGo').innerHTML = `${icon('plus', 14)} Ajouter ${n > 1 ? `les ${n} sorties` : 'la sortie'}`;
  };
  const list = () => {
    $('#pvList').innerHTML = items.map((a) => {
      const old = has(a);
      return `<label class="simp-row${old ? ' done' : ''}" data-id="${esc(a.id)}"><input type="checkbox"${old ? ' disabled' : chosen.has(a.id) ? ' checked' : ''}>
        <div class="grow"><b>${esc(a.name)}</b><div class="muted small">${esc(dayName(new Date(dateOf(a) + 'T12:00')))}${a.trainer ? ' · home trainer' : ''}${a.hasHr ? ' · cardio' : ''}${old ? ' <span class="badge ok">Déjà dans le plan</span>' : ''}</div></div>
        <div class="simp-nums"><span>${fmtKm(a.distance)}</span><span>${fmtDuration(a.movingTime)}</span><span>${a.powerMeter && a.avgWatts ? `<b>${Math.round(a.avgWatts)} W</b>` : '<span class="muted">sans watts</span>'}</span></div></label>`;
    }).join('');
    $('#pvList').querySelectorAll('input').forEach((c) => (c.onchange = () => {
      const { id } = c.closest('.simp-row').dataset;
      c.checked ? chosen.add(id) : chosen.delete(id);
      count();
    }));
    $('#pvMore').hidden = !more || !!date;
    count();
  };
  const link = (text, label) => {
    tell(`${text} <button class="btn sm primary" id="pvLink">${label}</button>`);
    $('#pvLink').onclick = async () => {
      try {
        await api.strava.connect();
        if (!closed) await load();
      } catch (e) {
        toast(esc(e.message), 'error', 7000);
      }
    };
  };
  async function load() {
    try {
      const st = await api.strava.status();
      if (closed) return;
      if (!st.configured) {
        tell('Strava n’est pas encore configuré. <button class="btn sm" id="pvSet">Ouvrir les Réglages</button>');
        $('#pvSet').onclick = () => {
          m.close();
          app.navigate('settings');
        };
        return;
      }
      if (!st.connected) return link('Votre compte Strava n’est pas connecté.', 'Se connecter à Strava');
      tell('Lecture de vos activités Strava…');
      // (a chosen day: as far back as it is)
      for (let k = 0; k < (date ? 8 : 1); k++) {
        const r = await api.strava.activities({ page, perPage: 100 });
        if (closed) return;
        if (r.needScope) return link('Pour lire vos sorties, CycloSim doit recevoir l’autorisation « voir les données de vos activités ».', 'Autoriser sur Strava');
        page++;
        more = r.more;
        for (const a of r.items) if (!items.some((x) => x.id === a.id) && a.movingTime >= 300 && dateOf(a) <= today && (!date || dateOf(a) === date)) {
          items.push(a);
          if (date && !has(a)) chosen.add(a.id);
        }
        if (!more || (date && r.items.length && dateOf(r.items.at(-1)) < date)) break;
      }
      tell(items.length ? '' : date ? 'Aucune sortie à vélo ce jour-là sur Strava.' : 'Aucune sortie à vélo trouvée.');
      list();
    } catch (e) {
      if (!closed) tell(esc(e.message));
    }
  }

  async function add() {
    if (busy) return;
    busy = true;
    count();
    const all = items.filter((a) => chosen.has(a.id)), { n, blind } = await intoPlan(all, { plan, sessions, done, rides }, (i, a) => tell(`${i + 1} sur ${all.length} : ${esc(a.name)}…`));
    m.close();
    toast(`${n} sortie${n > 1 ? 's ajoutées' : ' ajoutée'} au plan.${blind ? ' Le tracé et le cardio n’ont pas pu être lus pour toutes.' : ''}`, blind ? 'warn' : 'ok', 6000);
    after();
  }
  $('#pvGo').onclick = add;
  $('#pvMore').onclick = load;
  count();
  void load();
}
