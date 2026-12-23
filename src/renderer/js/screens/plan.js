// "Plan FTP" screen: eight weeks to climb faster, the calendar and every session
// ready to ride.
import { api } from '../api.js';
import { state } from '../state.js';
import { workoutStats } from '../workout/workout.js';
import { PLAN, SESSIONS, KINDS, dayKey, addDays, mondayOf, nextMonday, dateOf, doneOf } from '../workout/ftpplan.js';
import { esc, toast, modal } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtNum } from '../ui/format.js';
import { attachWorkoutHover, hideWorkoutHover } from '../ui/workouthover.js';
import { chooseRouteThenRide, drawChart, hoverData } from './workouts.js';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const at = (key) => new Date(key + 'T12:00:00');
const short = dateFormat({ day: 'numeric', month: 'short' }), long = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });

let visit = 0; // what is still awaited is for nobody when the screen changes
export function dispose() {
  visit++;
  hideWorkoutHover();
}

export async function render(root) {
  dispose();
  const mine = visit, today = dayKey(new Date());
  if (!state.settings.ftpPlan) {
    state.settings.ftpPlan = { start: nextMonday(today), marks: {} };
    state.save();
  }
  const plan = state.settings.ftpPlan, { ftp, weightKg } = state.settings.profile;
  const rides = await api.rides.list();
  if (mine !== visit) return;
  const done = doneOf(plan, rides, ftp), count = SESSIONS.filter((s) => done[s.id]).length;
  const stats = new Map(SESSIONS.map((s) => [s.id, workoutStats(s.workout, ftp)]));
  const next = SESSIONS.find((s) => !done[s.id] && dateOf(plan.start, s) >= today) || SESSIONS.find((s) => !done[s.id]);
  const when = (s) => (dateOf(plan.start, s) === today ? 'aujourd’hui' : long(at(dateOf(plan.start, s))));

  const cell = (w, wi, d) => {
    const key = addDays(plan.start, wi * 7 + d), s = w.sessions.find((x) => x.day === d), now = key === today ? ' today' : '';
    if (!s) return `<div class="fp-day rest${now}"><span class="fp-date">${esc(short(at(key)))}</span><span class="fp-rest">Repos</span></div>`;
    const st = stats.get(s.id), k = KINDS[s.kind], ok = done[s.id], late = !ok && key < today;
    return `<button class="fp-day${now}${ok ? ' done' : ''}${late ? ' late' : ''}${s === next ? ' next' : ''}" data-id="${s.id}" style="--k:${k.color}">
      <span class="fp-date">${esc(short(at(key)))}${ok ? `<i>${icon('check', 14)}</i>` : ''}</span>
      <span class="fp-kind">${k.name}</span><b>${esc(s.title)}</b>
      <span class="fp-num">${fmtDuration(st.total)} · ${Math.round(st.tss)} TSS</span></button>`;
  };
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Plan FTP en côte</h1><p class="muted">8 semaines, 4 séances par semaine, toutes prêtes à rouler. Puissances réglées sur votre FTP : <b>${ftp} W</b> (${fmtNum(ftp / weightKg, 2)} W/kg). Elles suivent chaque nouvelle FTP enregistrée dans Profil.</p></div>
      <div class="actions"><label class="fp-start">Semaine de départ<input class="input" type="date" id="fpStart" value="${plan.start}"></label></div>
    </header>
    ${next ? `<div class="card fp-next">
      <div class="fp-next-text"><span class="muted">Prochaine séance · ${esc(when(next))}</span><h2>${esc(next.title)}</h2>
        <div class="muted">${esc(next.workout.description)}</div>
        <div class="row gap wrap"><button class="btn primary" id="fpRide">${icon('play', 14)} Rouler</button><button class="btn" id="fpMore">Voir le détail</button></div></div>
      <canvas id="fpChart"></canvas></div>` : `<div class="notice">${icon('trophy', 20)}<div><b>Plan terminé, bravo !</b> Choisissez une nouvelle semaine de départ pour le refaire avec votre nouvelle FTP.</div></div>`}
    <div class="fp-bar"><div class="fp-gauge"><i style="width:${(100 * count) / SESSIONS.length}%"></i></div><span>${count} séance${count > 1 ? 's' : ''} faite${count > 1 ? 's' : ''} sur ${SESSIONS.length}</span></div>
    <div class="fp-cal">
      <div class="fp-head"></div>${DAYS.map((d) => `<div class="fp-head">${d}</div>`).join('')}
      ${PLAN.map((w, i) => {
        const sum = w.sessions.reduce((a, s) => [a[0] + stats.get(s.id).total, a[1] + stats.get(s.id).tss], [0, 0]);
        return `<div class="fp-week"><span class="muted">Semaine ${i + 1}</span><b>${esc(w.title)}</b><small>${esc(w.goal)}</small><small class="muted">${fmtDuration(sum[0])} · ${Math.round(sum[1])} TSS</small></div>${DAYS.map((_, d) => cell(w, i, d)).join('')}`;
      }).join('')}
    </div>
    <div class="notice"><div><b>Pour que ça marche</b><br>Gardez au moins un jour facile entre deux séances dures. Mangez des glucides avant et pendant. Si les jambes sont vides deux séances de suite, remplacez la suivante par de la récupération. Une semaine ratée ? Reprenez-la en décalant le départ. En cas de douleur ou de malaise, arrêtez et voyez un médecin.</div></div>`;

  const $ = (q) => root.querySelector(q);
  $('#fpStart').onchange = (e) => {
    if (!/^20\d\d-\d\d-\d\d$/.test(e.target.value)) return void (e.target.value = plan.start);
    plan.start = mondayOf(e.target.value); // (always a Monday)
    state.save();
    render(root);
  };
  if (next) {
    requestAnimationFrame(() => mine === visit && drawChart($('#fpChart'), next.workout));
    attachWorkoutHover($('#fpChart'), hoverData(next.workout));
    $('#fpRide').onclick = () => chooseRouteThenRide(next.workout);
    $('#fpMore').onclick = () => detail(next);
  }
  root.querySelectorAll('.fp-day[data-id]').forEach((b) => (b.onclick = () => detail(SESSIONS.find((s) => s.id === b.dataset.id))));

  function detail(s) {
    const st = stats.get(s.id), ok = done[s.id];
    const m = modal({
      title: `${s.title} · ${when(s)}`,
      wide: true,
      onClose: hideWorkoutHover,
      content: `<div class="fp-detail"><canvas class="editor-chart"></canvas>
        <div class="muted">${fmtDuration(st.total)} · ~${Math.round(st.tss)} TSS · IF ${fmtNum(st.if, 2)} · ${Math.round(st.avg)} W de moyenne</div>
        <p>${esc(s.workout.description)}</p>
        <div class="fp-steps">${s.workout.segments.map((b) => `<div><span>${esc(b.label || '')}</span><b>${esc(words(b))}</b></div>`).join('')}</div>
        <div class="row end gap wrap"><button class="btn" id="fpMark">${icon('check', 14)} ${ok ? 'Marquer comme non faite' : 'Marquer comme faite'}</button><button class="btn primary" id="fpGo">${icon('play', 14)} Rouler</button></div></div>`,
    });
    const c = m.body.querySelector('canvas');
    attachWorkoutHover(c, hoverData(s.workout));
    requestAnimationFrame(() => drawChart(c, s.workout));
    m.body.querySelector('#fpGo').onclick = () => {
      m.close();
      chooseRouteThenRide(s.workout);
    };
    m.body.querySelector('#fpMark').onclick = () => {
      plan.marks = { ...plan.marks, [s.id]: !ok };
      state.save();
      m.close();
      toast(ok ? 'Séance à refaire' : 'Séance faite, bravo !', 'ok');
      render(root);
    };
  }
  const watts = (p) => `${Math.round((p / 100) * ftp)} W`;
  function words(b) {
    const t = (s) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s / 60} min`);
    if (b.type === 'ramptest') return '+20 W par minute, jusqu’au bout';
    if (b.type === 'ramp') return `${t(b.duration)} de ${watts(b.from)} à ${watts(b.to)}`;
    if (b.type === 'intervals') return `${b.repeat} × ${t(b.onDuration)} à ${watts(b.onPower)}, ${t(b.offDuration)} à ${watts(b.offPower)}`;
    return `${t(b.duration)} à ${watts(b.power)}`;
  }
}
