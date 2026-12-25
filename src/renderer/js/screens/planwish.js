// « Mon plan », made for whoever rides: goal, date, days, time, level. Shown at the
// first launch, in the tab when there is no plan, and to change it later on.
import { state } from '../state.js';
import { GOALS, LENGTHS, LEVELS, SLOTS, warnings } from '../workout/planmake.js';
import { adapt } from '../workout/planadapt.js';
import { KINDS, addDays, dayKey, newPlan, planOf } from '../workout/ftpplan.js';
import { workoutStats } from '../workout/workout.js';
import { loadEveryRide } from '../stats/everyride.js';
import { counts } from '../stats/palmares.js';
import { confirmDialog, esc, modal, toast } from '../ui/dom.js';
import { fmtDuration, fmtNum } from '../ui/format.js';
import { icon } from '../ui/icons.js';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const span = (m) => (m < 60 ? `${m} min` : fmtDuration(m * 60).replace(/ 00$/, ''));
const GUESS = [2, 2.6, 3.2]; // W/kg, until a test says better
const fresh = () => ({ goal: '', level: 1, weeks: 8, date: '', km: 100, days: [{ d: 1, where: 'in', min: 60 }, { d: 3, where: 'in', min: 60 }, { d: 6, where: 'out', min: 120 }] });

/** The form in `el`; first: weight too (nothing is known yet); done(): the plan is saved */
export async function wishForm(el, { first = false, done, later = null }) {
  const S = state.settings, P = S.profile, rides = (await loadEveryRide()).filter(counts), old = S.ftpPlan && S.ftpPlan.custom, today = dayKey(new Date());
  if (!el.isConnected) return;
  const w = old ? JSON.parse(JSON.stringify({ goal: old.goal, level: old.level, weeks: LENGTHS.includes(old.weeks) ? old.weeks : 8, date: old.date > today ? old.date : '', km: old.km || 100, days: old.days })) : fresh();
  const since = Date.now() - 90 * 864e5, tried = rides.some((m) => m.curve && m.curve[1200] && +new Date(m.createdAt) > since), longest = Math.max(0, ...rides.map((m) => m.distance / 1000), ...((S.ftpPlan && S.ftpPlan.sent) || []).map((x) => x.km || 0));
  const me = { kg: P.weightKg, ftp: P.ftp, unknown: first || (!tried && !old) };
  let plan = null;
  const wish = () => ({ goal: w.goal, level: w.level, weeks: w.weeks, date: w.goal === 'long' ? w.date : '', km: w.goal === 'long' ? w.km : 0, test: me.unknown, days: [...w.days].sort((a, b) => a.d - b.d) });
  const whole = () => w.goal && w.days.length && (w.goal !== 'long' || (w.date > today && w.date <= addDays(today, 365) && w.km >= 20));

  function draw() {
    el.innerHTML = `<div class="pw">
      <section><h3><i>1</i>Que voulez-vous ?</h3><div class="pw-goals">${Object.entries(GOALS).map(([id, g]) => `<button type="button" data-goal="${id}" class="${w.goal === id ? 'on' : ''}" aria-pressed="${w.goal === id}">${icon(g.icon, 22)}<b>${g.name}</b><small>${g.text}</small></button>`).join('')}</div>
        ${w.goal === 'long' ? `<div class="row gap wrap pw-line"><label>Date<input class="input" type="date" id="pwDate" min="${addDays(today, 1)}" max="${addDays(today, 365)}" value="${w.date}"></label><label>Distance (km)<input class="input" type="number" id="pwKm" min="20" max="600" step="10" value="${w.km}"></label></div>`
          : w.goal ? `<div class="pw-line"><span class="muted small">Pendant</span><div class="seg">${LENGTHS.map((n) => `<button type="button" data-weeks="${n}" class="${w.weeks === n ? 'on' : ''}">${n} semaines</button>`).join('')}</div></div>` : ''}</section>
      <section><h3><i>2</i>Quand et où roulez-vous ?</h3><div class="pw-days">${DAYS.map((name, d) => {
        const x = w.days.find((q) => q.d === d), at = x ? x.where : '';
        return `<div class="${x ? 'on' : ''}"><b>${name}</b><div class="seg">${[['', 'Repos'], ['in', 'Home trainer'], ['out', 'Dehors']].map(([v, t]) => `<button type="button" data-day="${d}" data-where="${v}" class="${at === v ? 'on' : ''}">${t}</button>`).join('')}</div>${x ? `<select class="input" data-min="${d}" aria-label="Temps le ${name.toLowerCase()}">${SLOTS[at].map((m) => `<option value="${m}"${m === x.min ? ' selected' : ''}>${span(m)} au plus</option>`).join('')}</select>` : '<span></span>'}</div>`;
      }).join('')}</div></section>
      <section><h3><i>3</i>Où en êtes-vous ?</h3><div class="pw-levels">${LEVELS.map(([t, m], i) => `<button type="button" data-level="${i}" class="${w.level === i ? 'on' : ''}"><b>${t}</b><small>${m}</small></button>`).join('')}</div>
        <div class="row gap wrap pw-line">${first ? `<label>Votre poids (kg)<input class="input" type="number" id="pwKg" min="30" max="200" step="0.5" value="${me.kg}"></label>` : ''}
          <label>Votre FTP (W)<input class="input" type="number" id="pwFtp" min="50" max="600" value="${me.unknown ? '' : me.ftp}" placeholder="${guess()} (estimée)" ${me.unknown ? 'disabled' : ''}></label>
          <label class="check"><input type="checkbox" id="pwNo" ${me.unknown ? 'checked' : ''}> <span>Je ne la connais pas</span></label></div>
        <p class="muted small">La FTP est la puissance que vous pourriez tenir environ une heure. Les séances du home trainer sont réglées dessus${me.unknown ? ' : on part d’une estimation, qu’un test corrigera si votre objectif en prévoit un' : ''}.</p></section>
      <section class="pw-see" id="pwSee"></section>
      <div class="row end gap wrap">${later ? '<button type="button" class="btn" id="pwLater">Plus tard</button>' : ''}<button type="button" class="btn primary" id="pwGo">${icon('check', 16)} Créer mon plan</button></div></div>`;
    wire();
    see();
  }
  const guess = () => Math.round((me.kg * GUESS[w.level]) / 5) * 5;

  // What it gives, at once: the hours of each week and the first sessions
  function see() {
    const box = el.querySelector('#pwSee'), ok = whole();
    el.querySelector('#pwGo').disabled = !ok;
    if (!ok) return void (box.innerHTML = `<p class="muted">${!w.goal ? 'Choisissez un objectif : votre plan se dessine ici.' : !w.days.length ? 'Choisissez au moins un jour.' : 'Donnez la date et la distance de votre sortie.'}</p>`);
    plan = newPlan(wish(), today, S.ftpPlan);
    const ftp = me.unknown ? guess() : me.ftp, list = adapt(plan, [], {}, ftp, today).sessions.sort((a, b) => (a.date < b.date ? -1 : 1)), min = (s) => (s.out ? s.out.min : workoutStats(s.workout, ftp).total / 60);
    const weeks = planOf(plan).weeks.map((k, i) => ({ ...k, min: list.filter((s) => s.week === i).reduce((a, s) => a + min(s), 0) })), top = Math.max(1, ...weeks.map((k) => k.min)), tests = list.filter((s) => s.kind === 'test').length, warn = warnings(plan.custom, longest), all = weeks.reduce((a, k) => a + k.min, 0);
    box.innerHTML = `<div class="row between wrap gap"><b>${weeks.length} semaine${weeks.length > 1 ? 's' : ''}, ${list.length} séance${list.length > 1 ? 's' : ''}${tests ? `, ${tests} test${tests > 1 ? 's' : ''}` : ''}</b><span class="muted small">environ ${span(Math.round(all / weeks.length / 15) * 15)} par semaine</span></div>
      <div class="pw-bars">${weeks.map((k, i) => `<div title="${esc(k.label)} · ${esc(k.title)} : ${span(Math.round(k.min))}"><i style="height:${Math.max(4, (100 * k.min) / top).toFixed(0)}%"></i><small>${i + 1}</small></div>`).join('')}</div>
      <div class="pw-list">${list.slice(0, 4).map((s) => `<div style="--k:${KINDS[s.kind].color}"><small>${DAYS[(new Date(`${s.date}T12:00:00`).getDay() + 6) % 7]}</small><b>${esc(s.title)}</b><small class="muted">${span(Math.round(min(s)))} · ${s.out ? 'dehors' : 'home trainer'}</small></div>`).join('')}</div>
      ${warn.map((t) => `<p class="small pw-warn">${icon('info', 14)} ${esc(t)}</p>`).join('')}`;
  }

  function wire() {
    const $ = (q) => el.querySelector(q), every = (q, f) => el.querySelectorAll(q).forEach((b) => (b.onclick = () => (f(b), draw())));
    every('[data-goal]', (b) => (w.goal = b.dataset.goal));
    every('[data-weeks]', (b) => (w.weeks = +b.dataset.weeks));
    every('[data-level]', (b) => (w.level = +b.dataset.level));
    every('[data-day]', (b) => {
      const d = +b.dataset.day, where = b.dataset.where, was = w.days.find((x) => x.d === d);
      w.days = w.days.filter((x) => x.d !== d);
      if (where) w.days.push({ d, where, min: was && SLOTS[where].includes(was.min) ? was.min : where === 'in' ? 60 : 120 });
    });
    el.querySelectorAll('[data-min]').forEach((s) => (s.onchange = () => ((w.days.find((x) => x.d === +s.dataset.min).min = +s.value), see())));
    if ($('#pwDate')) $('#pwDate').onchange = (e) => ((w.date = e.target.value), see());
    if ($('#pwKm')) $('#pwKm').oninput = (e) => ((w.km = Math.max(0, Math.min(600, Math.round(+e.target.value) || 0))), see());
    if ($('#pwKg')) $('#pwKg').onchange = (e) => ((me.kg = Math.max(30, Math.min(200, +e.target.value || me.kg))), ($('#pwFtp').placeholder = `${guess()} (estimée)`), see());
    $('#pwFtp').onchange = (e) => ((me.ftp = Math.max(50, Math.min(600, Math.round(+e.target.value) || me.ftp))), see());
    $('#pwNo').onchange = (e) => ((me.unknown = e.target.checked), draw());
    if (later) $('#pwLater').onclick = later;
    $('#pwGo').onclick = async () => {
      if (!whole()) return;
      const was = S.ftpPlan;
      if (was && was.event && !(await confirmDialog('Remplacer votre plan actuel ? Les sorties déjà envoyées et votre historique restent, mais les séances prévues changent.', { ok: 'Remplacer' }))) return;
      S.ftpPlan = newPlan(wish(), today, was);
      if (first) P.weightKg = me.kg;
      P.ftp = me.unknown && !tried ? guess() : me.ftp;
      await state.save();
      toast('Votre plan est prêt.', 'ok', 5000);
      done();
    };
  }
  draw();
}

export function openWish(done) {
  const m = modal({ title: S0() ? 'Changer mon plan' : 'Créer mon plan', wide: true, content: '<div></div>' });
  void wishForm(m.body.firstElementChild, { done: () => (m.close(), done()) });
}
const S0 = () => state.settings.ftpPlan && state.settings.ftpPlan.event;

/** The very first launch: who are you, what do you want */
export function openWelcome(done) {
  const m = modal({ title: 'Bienvenue ! Un plan rien que pour vous', wide: true, content: '<p class="muted">Quelques réponses, et votre entraînement est prêt. Tout se change plus tard dans « Mon plan ».</p><div></div>' });
  void wishForm(m.body.lastElementChild, { first: true, later: () => m.close(), done: () => (m.close(), done()) });
}

/** A plan nobody asked for: the one older versions put there by themselves */
export const imposed = (plan, done) => !!(plan && plan.event && !plan.custom && !(plan.sent || []).length && !Object.keys(plan.marks || {}).length && !Object.keys(plan.routes || {}).length && !plan.wait && plan.km === 280 && !Object.keys(done).length);
