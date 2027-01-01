// "Envoyer une sortie": a ride done outside goes to the plan, from the file of
// the watch or typed in. The calendar then follows what was really ridden.
import { zoneTable } from '../ui/zonebars.js';
import { api } from '../api.js';
import { state } from '../state.js';
import { readActivity, readTrackOnly } from '../io/activity.js';
import { loadOfRide, matchOf } from '../workout/planadapt.js';
import { dayKey, addDays, rideDay } from '../workout/ftpplan.js';
import { openRideDetails } from './ridedetail.js';
import { keepRun } from '../stats/outside.js';
import { powerOfFile } from '../stats/sentpower.js';
import { keepTrack, dropTrack, loadPlanTracks, mountTrack, trackHtml } from './plantrack.js';
import { openPlanStrava } from './planstrava.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtKm, fmtNum } from '../ui/format.js';

const FEEL = ['', 'Facile', 'Comme prévu', 'Dure', 'À bout de forces'];
const name = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });

// Seconds in each fifth of the heart: under 60, 70, 80, 90 % of the maximum, and over
export const heartZones = (beats, maxHr) => Object.entries(beats).reduce((z, [b, s]) => ((z[Math.max(0, Math.min(4, Math.floor((10 * b) / maxHr) - 5))] += Math.round(s)), z), [0, 0, 0, 0, 0]);
const ZONES = [['Très facile', '#8a94a6'], ['Facile', '#3b82f6'], ['Soutenu', '#22c55e'], ['Difficile', '#f59e0b'], ['Maximal', '#ef4444']];

// A ride that was sent, in detail. meta: the route ridden, if it is known;
// The sheet of a ride that only the plan has, asked for from anywhere (id « plan:… »)
export async function openAdded(id, changed = () => {}) {
  const sent = ((state.settings.ftpPlan || {}).sent || []).find((x) => `plan:${x.id}` === id);
  if (!sent) return toast('Sortie introuvable', 'error');
  openSent(sent, { title: 'Ajoutée depuis Mon plan', meta: (await loadPlanTracks())({ sent }), power: sent.power || null, remove: null, changed });
}

// remove(): the plan without it; changed(): its route has just been added
export function openSent(r, { title, meta = null, power = null, remove, changed, more = null }) {
  let leave = () => {};
  const all = (r.zones || []).reduce((a, b) => a + b, 0), fact = (label, v) => (v ? `<div class="stat"><label>${label}</label><b>${v}</b></div>` : '');
  const m = modal({
    title: `Sortie du ${name(new Date(r.date + 'T12:00'))}`,
    wide: true,
    onClose: () => leave(),
    content: `<div class="fp-detail"><div class="muted">${esc([r.name, title].filter(Boolean).join(' · '))}</div>${meta ? trackHtml : ''}
      <div class="stats-row">${fact('Durée', fmtDuration(r.min * 60))}${fact('Distance', r.km && `${fmtNum(r.km, 1)} km${meta && meta.parts ? `<small>sur ${fmtNum(meta.distance / 1000, 1)}</small>` : ''}`)}${fact('Vitesse moyenne', r.km && `${fmtNum(r.km / (r.min / 60), 1)} km/h`)}${fact('Puissance moyenne', power && `${power.w} W`)}${fact('Puissance maximale', power && power.max && `${power.max} W`)}${fact('Montée', r.up && `${fmtNum(r.up)} m`)}${fact('Cardio moyen', r.hr && `${r.hr} bpm`)}${fact('Cardio maximal', r.maxHr && `${r.maxHr} bpm`)}${fact('Ressenti', FEEL[r.feel])}${fact('Charge', `${r.load}`)}</div>
      ${power ? `<h4>Temps passé dans chaque zone de puissance</h4>${zoneTable(power.zones, power.ftp)}` : ''}
      ${all ? `<h4>Temps passé dans chaque zone cardiaque</h4><div class="fp-zones">${r.zones.map((s, i) => `<div><span>${ZONES[i][0]}</span><i><em style="width:${(100 * s) / all}%;background:${ZONES[i][1]}"></em></i><b>${s >= 60 ? fmtDuration(s) : `${s} s`}</b></div>`).join('')}</div>` : ''}
      <div class="row end gap wrap">${remove ? `<button class="btn danger" id="psDrop">${r.ride ? 'Détacher de la séance' : 'Retirer du plan et de l’historique'}</button>` : ''}${more ? `<button class="btn" id="psMore">${icon('plus', 14)} Autre sortie ce jour-là</button>` : ''}${meta || r.ride ? '' : `<button class="btn" id="psTrack">${icon('map', 14)} Ajouter le GPX de cette sortie</button>`}${r.ride ? `<button class="btn primary" id="psFull">${icon('chart', 14)} Voir la fiche complète</button>` : ''}</div></div>`,
  });
  if (meta) leave = mountTrack(m.body, meta);
  // (sent before the routes were kept, or typed in)
  else if (!r.ride) m.body.querySelector('#psTrack').onclick = async () => {
    const [file] = await api.files.open({ title: 'Ajouter le GPX de cette sortie', binary: true, filters: [{ name: 'Sorties', extensions: ['fit', 'gpx', 'tcx', 'zip'] }] });
    if (!file) return;
    try {
      const track = await readTrackOnly(file.name, file.bytes);
      await keepTrack(r.id, r.name || file.name, track);
      m.close();
      changed();
    } catch (e) {
      toast(esc(e.message), 'warn', 7000);
    }
  };
  if (more) m.body.querySelector('#psMore').onclick = () => {
    m.close();
    more();
  };
  if (remove) m.body.querySelector('#psDrop').onclick = () => {
    m.close();
    remove();
  };
  if (r.ride) m.body.querySelector('#psFull').onclick = () => {
    m.close();
    openRideDetails(r.ride);
  };
}

// session: the one it was opened from, if any; after(): once it is saved
export function openSend({ plan, sessions, done, rides = [], session = null, date = null, after }) {
  const today = dayKey(new Date()), maxHr = state.settings.profile.maxHr, day = rideDay(plan);
  const f = { date: date || (session && session.date <= today ? session.date : today), min: session && session.out ? session.out.min : 90, km: '', hr: '', feel: 2, for: session ? session.id : null, file: null, ride: null };
  // the rides of the application that the plan does not have yet
  const used = new Set([...(plan.sent || []).map((x) => x.ride), ...Object.values(done).map((x) => x.ride && x.ride.id)]);
  const mine = rides.filter((r) => !used.has(r.id) && r.duration >= 300).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 60);
  const guess = () => matchOf(sessions, done, f.date) || 'bonus';
  if (f.for == null) f.for = guess();
  const m = modal({ title: 'Envoyer une sortie', wide: true, content: '<div class="fp-send"></div>' });
  const box = m.body.querySelector('.fp-send');

  const choices = () => {
    const near = sessions.filter((s) => !s.gone && (s.id === f.for || (!done[s.id] && s.date >= addDays(f.date, -6) && s.date <= addDays(f.date, 6))));
    const event = plan.km && Math.abs(new Date(day) - new Date(f.date)) <= 3 * 864e5 && (!done.event || f.for === 'event');
    return `${event ? `<option value="event">Le grand jour · ${plan.km} km</option>` : ''}${near.map((s) => `<option value="${s.id}">${esc(name(new Date(s.date + 'T12:00')))} · ${esc(s.title)}</option>`).join('')}<option value="bonus">Bonus : le planning ne change pas</option><option value="">En plus : la suite s’allège si la sortie a été dure</option>`;
  };
  function draw() {
    const r = f.file;
    box.innerHTML = `<button class="dropzone" id="psFile">${icon('upload', 22)} <span>${r ? `<b>${esc(r.name)}</b> · cliquez pour en choisir un autre` : 'Choisissez ou déposez le fichier de votre montre : .fit, .gpx, .tcx ou .zip'}</span></button>
      <div class="fp-wide">Ou une activité Strava, même sans capteur de puissance<div><button class="btn" id="psStrava">${icon('strava', 15)} Choisir sur Strava${date ? ' ce jour-là' : ''}</button></div></div>
      ${mine.length ? `<div class="fp-wide">Ou une sortie du logiciel<div class="fp-mine"><select class="input" id="psRide"><option value="">Choisir une sortie enregistrée ici…</option>${mine.map((x) => `<option value="${esc(x.id)}">${esc(name(new Date(x.createdAt)))} · ${esc(x.name)} · ${fmtDuration(x.duration)} · ${fmtKm(x.distance)}</option>`).join('')}</select><button class="btn" id="psSee"${f.ride ? '' : ' disabled'}>${icon('chart', 14)} Voir le détail</button></div></div>` : ''}
      ${f.ride ? `<div class="muted small">${[f.ride.avgPower ? `${Math.round(f.ride.avgPower)} W de moyenne, ${Math.round(f.ride.np)} W normalisés` : '', f.ride.ascent ? `${fmtNum(f.ride.ascent)} m de montée` : '', f.ride.tss ? `${Math.round(f.ride.tss)} TSS` : ''].filter(Boolean).join(' · ')}</div>` : ''}
      ${r ? `<div class="muted small">${[`${fmtNum(r.km || 0, 1)} km`, r.up ? `${r.up} m de montée` : '', r.hr ? `cardio ${r.hr} bpm de moyenne, ${r.maxHr} au plus` : 'pas de cardio dans ce fichier : l’effort ressenti servira', r.track ? 'parcours affiché dans le calendrier' : 'pas de position GPS dans ce fichier'].filter(Boolean).join(' · ')}</div>` : '<div class="muted small">Pas de fichier ? Remplissez à la main, cela suffit.</div>'}
      ${r && !r.bike ? '<div class="notice">Ce fichier ne semble pas être une sortie à vélo.</div>' : ''}
      ${r && r.maxHr > maxHr ? `<div class="notice">Le cardio est monté à ${r.maxHr} bpm, au-dessus de votre FC max réglée (${maxHr}). Si ce chiffre vous semble juste, changez-la dans Profil.</div>` : ''}
      <div class="fp-form">
        <label>Date<input class="input" type="date" id="psDate" max="${today}" value="${f.date}"></label>
        <label>Heures<input class="input" type="number" id="psH" min="0" max="30" value="${Math.floor(f.min / 60)}"></label>
        <label>Minutes<input class="input" type="number" id="psM" min="0" max="59" value="${f.min % 60}"></label>
        <label>Distance (km)<input class="input" type="number" id="psKm" min="0" max="1000" step="0.1" value="${f.km}"></label>
        <label>Cardio moyen (bpm)<input class="input" type="number" id="psHr" min="60" max="220" value="${f.hr}"></label>
      </div>
      <label class="fp-wide">Quelle séance ?<select class="input" id="psFor">${choices()}</select></label>
      <div class="fp-wide">Comment était-ce ?<div class="seg" id="psFeel">${FEEL.map((t, i) => (i ? `<button data-k="${i}"${i === f.feel ? ' class="on"' : ''}>${t}</button>` : '')).join('')}</div></div>
      <div class="row end gap"><button class="btn primary" id="psOk">${icon('check', 14)} Envoyer et adapter le planning</button></div>`;
    const $ = (q) => box.querySelector(q);
    $('#psFor').value = f.for;
    if ($('#psFor').selectedIndex < 0) $('#psFor').value = f.for = 'bonus';
    $('#psStrava').onclick = () => {
      m.close();
      openPlanStrava({ plan, sessions, done, rides, date, after });
    };
    $('#psFile').onclick = async () => {
      const [file] = await api.files.open({ title: 'Envoyer une sortie', binary: true, filters: [{ name: 'Sorties', extensions: ['fit', 'gpx', 'tcx', 'zip'] }] });
      if (file) take(file.name, file.bytes);
    };
    if (mine.length) {
      $('#psRide').value = f.ride ? f.ride.id : '';
      $('#psRide').onchange = (e) => {
        const x = mine.find((q) => q.id === e.target.value) || null;
        f.ride = x;
        if (x) {
          Object.assign(f, { file: null, date: dayKey(new Date(x.createdAt)), min: Math.round(x.duration / 60), km: Math.round(x.distance / 100) / 10, hr: x.avgHr ? Math.round(x.avgHr) : '' });
          f.for = guess();
        }
        draw();
      };
      $('#psSee').onclick = () => openRideDetails(f.ride.id);
    }
    $('#psDate').onchange = (e) => {
      if (!/^20\d\d-\d\d-\d\d$/.test(e.target.value) || e.target.value > today) return void (e.target.value = f.date);
      f.date = e.target.value;
      f.for = guess();
      draw();
    };
    const time = () => (f.min = Math.max(0, Math.min(30, Math.round(+$('#psH').value) || 0)) * 60 + Math.max(0, Math.min(59, Math.round(+$('#psM').value) || 0)));
    $('#psH').onchange = $('#psM').onchange = time;
    $('#psKm').onchange = (e) => (f.km = Math.max(0, +e.target.value) || '');
    $('#psHr').onchange = (e) => (f.hr = +e.target.value >= 60 && +e.target.value <= 220 ? Math.round(+e.target.value) : '');
    $('#psFor').onchange = (e) => (f.for = e.target.value);
    box.querySelectorAll('#psFeel button').forEach((b) => (b.onclick = () => {
      f.feel = +b.dataset.k;
      box.querySelectorAll('#psFeel button').forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('#psOk').onclick = save;
  }

  async function take(file, bytes) {
    try {
      const r = await readActivity(file, bytes);
      f.ride = null;
      f.file = { ...r, name: file };
      f.date = dayKey(new Date(r.start));
      f.min = Math.round(r.seconds / 60);
      f.km = r.km ? Math.round(r.km * 10) / 10 : '';
      f.hr = r.hr || '';
      f.for = plan.km && r.km >= 0.9 * plan.km && Math.abs(new Date(day) - new Date(f.date)) <= 3 * 864e5 ? 'event' : guess();
      if (f.date > today) f.date = today;
      draw();
    } catch (e) {
      toast(esc(e.message), 'warn', 7000);
    }
  }

  let saving = false;
  async function save() {
    if (saving) return;
    if (f.min < 5) return void toast('Indiquez la durée de la sortie.', 'warn');
    const r = f.file, beats = r && r.beats && f.hr === r.hr ? r.beats : null;
    const x = f.ride, id = x ? `r${x.id}` : r ? `f${Math.round(r.start / 1000)}` : `m${Date.now()}`;
    const bonus = f.for === 'bonus', to = bonus ? '' : f.for;
    const watts = r && r.streams && r.bike !== false ? powerOfFile(r.streams.time, r.streams.watts, new Date(r.start).toISOString(), state.settings.profile.ftp) : null;
    const sent = { id, ...(x ? { ride: x.id, name: x.name } : r ? { name: r.name, ...(r.beats ? { zones: heartZones(r.beats, maxHr) } : {}) } : {}), ...(bonus ? { bonus } : {}), date: f.date, min: f.min, km: f.km || null, up: (r && r.up) || (x && Math.round(x.ascent)) || null, hr: f.hr || null, maxHr: (r && r.maxHr) || null, feel: f.feel, for: to, ...(watts ? { power: watts } : {}), load: x && x.tss ? Math.round(x.tss) : Math.round(loadOfRide({ min: f.min, hr: f.hr, beats, feel: f.feel }, maxHr)) };
    // (the same ride sent twice, or another one for the same session: the last counts)
    saving = true;
    if (r && r.track) await keepTrack(id, r.name, r.track).catch((e) => console.warn('route of a ride not kept', e));
    if (r && r.track && r.streams && r.bike !== false) await keepRun({ id, name: r.name || 'Sortie', start: new Date(r.start).toISOString(), powerMeter: true }, r.streams).catch((e) => console.warn('ride outside not kept', e));
    for (const x of plan.sent || []) if (x.id !== id && to && x.for === to) dropTrack(x.id);
    plan.sent = [...(plan.sent || []).filter((x) => x.id !== id && !(to && x.for === to)), sent];
    if (to && plan.marks) delete plan.marks[to];
    state.save();
    m.close();
    after(bonus);
  }

  box.ondragover = (e) => e.preventDefault();
  box.ondrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files[0];
    if (file) take(file.name, new Uint8Array(await file.arrayBuffer()));
  };
  draw();
}
