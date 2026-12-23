// "Envoyer une sortie": a ride done outside goes to the plan, from the file of
// the watch or typed in. The calendar then follows what was really ridden.
import { api } from '../api.js';
import { state } from '../state.js';
import { readActivity } from '../io/activity.js';
import { loadOfRide, matchOf } from '../workout/planadapt.js';
import { dayKey, addDays, rideDay } from '../workout/ftpplan.js';
import { esc, modal, toast } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtNum } from '../ui/format.js';

const FEEL = ['', 'Facile', 'Comme prévu', 'Dure', 'À bout de forces'];
const name = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });

// session: the one it was opened from, if any; after(): once it is saved
export function openSend({ plan, sessions, done, session = null, after }) {
  const today = dayKey(new Date()), maxHr = state.settings.profile.maxHr, day = rideDay(plan);
  const f = { date: session && session.date <= today ? session.date : today, min: session && session.out ? session.out.min : 90, km: '', hr: '', feel: 2, for: session ? session.id : null, file: null };
  const guess = () => matchOf(sessions, done, f.date) || 'bonus';
  if (f.for == null) f.for = guess();
  const m = modal({ title: 'Envoyer une sortie', wide: true, content: '<div class="fp-send"></div>' });
  const box = m.body.querySelector('.fp-send');

  const choices = () => {
    const near = sessions.filter((s) => !s.gone && (s.id === f.for || (!done[s.id] && s.date >= addDays(f.date, -6) && s.date <= addDays(f.date, 6))));
    const event = Math.abs(new Date(day) - new Date(f.date)) <= 3 * 864e5 && (!done.event || f.for === 'event');
    return `${event ? `<option value="event">Le grand jour · ${plan.km} km</option>` : ''}${near.map((s) => `<option value="${s.id}">${esc(name(new Date(s.date + 'T12:00')))} · ${esc(s.title)}</option>`).join('')}<option value="bonus">Bonus : le planning ne change pas</option><option value="">En plus : la suite s’allège si la sortie a été dure</option>`;
  };
  function draw() {
    const r = f.file;
    box.innerHTML = `<button class="dropzone" id="psFile">${icon('upload', 22)} <span>${r ? `<b>${esc(r.name)}</b> · cliquez pour en choisir un autre` : 'Choisissez ou déposez le fichier de votre montre : .fit, .gpx, .tcx ou .zip'}</span></button>
      ${r ? `<div class="muted small">${[`${fmtNum(r.km || 0, 1)} km`, r.up ? `${r.up} m de montée` : '', r.hr ? `cardio ${r.hr} bpm de moyenne, ${r.maxHr} au plus` : 'pas de cardio dans ce fichier : l’effort ressenti servira'].filter(Boolean).join(' · ')}</div>` : '<div class="muted small">Pas de fichier ? Remplissez à la main, cela suffit.</div>'}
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
    $('#psFile').onclick = async () => {
      const [file] = await api.files.open({ title: 'Envoyer une sortie', binary: true, filters: [{ name: 'Sorties', extensions: ['fit', 'gpx', 'tcx', 'zip'] }] });
      if (file) take(file.name, file.bytes);
    };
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
      f.file = { ...r, name: file };
      f.date = dayKey(new Date(r.start));
      f.min = Math.round(r.seconds / 60);
      f.km = r.km ? Math.round(r.km * 10) / 10 : '';
      f.hr = r.hr || '';
      f.for = r.km >= 0.9 * plan.km && Math.abs(new Date(day) - new Date(f.date)) <= 3 * 864e5 ? 'event' : guess();
      if (f.date > today) f.date = today;
      draw();
    } catch (e) {
      toast(esc(e.message), 'warn', 7000);
    }
  }

  function save() {
    if (f.min < 5) return void toast('Indiquez la durée de la sortie.', 'warn');
    const r = f.file, beats = r && r.beats && f.hr === r.hr ? r.beats : null;
    const id = r ? `f${Math.round(r.start / 1000)}` : `m${Date.now()}`;
    const bonus = f.for === 'bonus', to = bonus ? '' : f.for;
    const sent = { id, ...(bonus ? { bonus } : {}), date: f.date, min: f.min, km: f.km || null, up: (r && r.up) || null, hr: f.hr || null, maxHr: (r && r.maxHr) || null, feel: f.feel, for: to, load: Math.round(loadOfRide({ min: f.min, hr: f.hr, beats, feel: f.feel }, maxHr)) };
    // (the same ride sent twice, or another one for the same session: the last counts)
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
