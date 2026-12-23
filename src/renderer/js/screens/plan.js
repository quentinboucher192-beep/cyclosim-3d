// "Mon plan" screen: the long ride, then the FTP on climbs. The calendar, every
// session ready to ride, and what the tests say.
import { api } from '../api.js';
import { state } from '../state.js';
import { workoutStats } from '../workout/workout.js';
import { planOf, rideDay, WAITS, KINDS, dayKey, addDays, startOf, firstEvent, dateOf, doneOf, evolution } from '../workout/ftpplan.js';
import { esc, toast, modal, confirmDialog } from '../ui/dom.js';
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
  if (!state.settings.ftpPlan || !state.settings.ftpPlan.event) {
    state.settings.ftpPlan = { event: firstEvent(today), km: 280, marks: {} };
    state.save();
  }
  const plan = state.settings.ftpPlan, { weeks: PLAN, sessions: SESSIONS, tests: TESTS } = planOf(plan), day = rideDay(plan), start = startOf(plan.event), { ftp, weightKg, maxHr } = state.settings.profile;
  const rides = await api.rides.list();
  if (mine !== visit) return;
  const done = doneOf(plan, rides, ftp), count = SESSIONS.filter((s) => done[s.id]).length;
  const stats = new Map(SESSIONS.map((s) => [s.id, s.out ? { total: s.out.min * 60, tss: 0 } : workoutStats(s.workout, ftp)]));
  // (a test that was missed comes before all the rest, until the next one)
  const missed = TESTS.filter((s) => dateOf(plan.event, s) < today).pop(), due = missed && !done[missed.id] ? missed : null;
  // (the weekend is for the road: what is planned today outside goes first)
  const next = SESSIONS.find((s) => s.out && !done[s.id] && dateOf(plan.event, s) === today) || due || SESSIONS.find((s) => !done[s.id] && dateOf(plan.event, s) >= today) || null;
  const points = evolution(plan, rides, done), last = points.filter((p) => p.w && p.session).pop();
  const left = Math.round((at(day) - at(today)) / 864e5);
  const when = (s) => (dateOf(plan.event, s) === today ? 'aujourd’hui' : long(at(dateOf(plan.event, s))));

  const bpm = ([lo, hi]) => `${Math.round((lo / 100) * maxHr)} à ${Math.round((hi / 100) * maxHr)} bpm`;
  const guide = (s) => `<div class="fp-steps tall">${s.out.steps.map((x) => `<div><span>${esc(x.label)}<small>${esc(x.time)}</small></span><b>${bpm(x.hr)}<small>effort ${esc(x.feel)} sur 10</small></b></div>`).join('')}</div>`;
  const mark = (id, ok) => {
    plan.marks = { ...plan.marks, [id]: !ok };
    state.save();
    toast(ok ? 'Séance à refaire' : 'Séance faite, bravo !', 'ok');
    render(root);
  };

  const cell = (w, wi, d) => {
    const key = addDays(start, wi * 7 + d), s = w.sessions.find((x) => x.day === d), now = key === today ? ' today' : '';
    if (key === day) return `<button class="fp-day event${now}${done.event ? ' done' : ''}" data-event style="--k:${KINDS.event.color}"><span class="fp-date">${esc(short(at(key)))}${done.event ? `<i>${icon('check', 14)}</i>` : ''}</span><span class="fp-kind">${icon('flag', 12)} Le grand jour</span><b>${plan.km} km</b><span class="fp-num">Voir la stratégie</span></button>`;
    if (!s) return `<div class="fp-day rest${now}"><span class="fp-date">${esc(short(at(key)))}</span><span class="fp-rest">Repos</span></div>`;
    const st = stats.get(s.id), k = KINDS[s.kind], ok = done[s.id], late = !ok && key < today;
    return `<button class="fp-day${now}${ok ? ' done' : ''}${late ? ' late' : ''}${s === next ? ' next' : ''}${s.kind === 'test' ? ' test' : ''}${s.out ? ' out' : ''}" data-id="${s.id}" style="--k:${k.color}">
      <span class="fp-date">${esc(short(at(key)))}${ok ? `<i>${icon('check', 14)}</i>` : ''}</span>
      <span class="fp-kind">${s.kind === 'test' ? 'Test obligatoire' : k.name}</span><b>${esc(s.title)}</b>
      <span class="fp-num">${fmtDuration(st.total)} · ${s.out ? 'dehors' : `${Math.round(st.tss)} TSS`}</span></button>`;
  };
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Mon plan : ${plan.km} km, puis la FTP en côte</h1><p class="muted">${PLAN.length} semaines, ${SESSIONS.length} séances, ${TESTS.length} tests obligatoires. En semaine sur le home trainer, réglé sur votre FTP : <b>${ftp} W</b> (${fmtNum(ftp / weightKg, 2)} W/kg). Le week-end dehors, sans capteur de puissance : au cardio et aux sensations.</p></div>
      <div class="actions"><label class="fp-start">Première date possible<input class="input" type="date" id="fpEvent" value="${plan.event}"></label><label class="fp-start">Distance (km)<input class="input" type="number" id="fpKm" min="50" max="600" step="10" value="${plan.km}"></label><div class="fp-start">Départ retenu, selon le vent<div class="seg" id="fpWait">${Array.from({ length: WAITS + 1 }, (_, k) => `<button data-k="${k}"${k === (plan.wait || 0) ? ' class="on"' : ''}>${esc(short(at(addDays(plan.event, 7 * k))))}</button>`).join('')}</div></div>${left > 0 ? `<div class="fp-left"><b>J − ${left}</b><span>${plan.km} km</span></div>` : ''}</div>
    </header>
    ${next ? `<div class="card fp-next">
      <div class="fp-next-text"><span class="${next === due ? 'fp-due' : 'muted'}">${next === due ? `Test obligatoire en retard (${esc(when(next))}) : à passer avant de continuer` : `Prochaine séance · ${esc(when(next))}`}</span><h2>${esc(next.title)}</h2>
        <div class="muted">${esc(next.text)}</div>
        <div class="row gap wrap"><button class="btn primary" id="fpRide">${next.out ? `${icon('check', 14)} Marquer comme faite` : `${icon('play', 14)} Rouler`}</button><button class="btn" id="fpMore">Voir le détail</button></div></div>
      ${next.out ? guide(next) : '<canvas id="fpChart"></canvas>'}</div>` : `<div class="notice">${icon('trophy', 20)}<div><b>Plan terminé, bravo !</b> Choisissez la date d’une nouvelle grande sortie pour repartir avec votre nouvelle FTP.</div></div>`}
    <section class="card pad fp-evo"><div class="row between"><h3>${icon('trend')} Évolution de la FTP</h3><span class="muted small">Le même test de 20 min, sur la même montée</span></div>${evoChart(points, ftp)}
      ${last && last.ftp !== ftp ? `<div class="row gap wrap fp-use"><span>Le ${esc(last.title.toLowerCase())} donne une FTP de <b>${last.ftp} W</b>. Vos séances sont réglées sur ${ftp} W.</span><button class="btn primary sm" id="fpUse">Régler les séances sur ${last.ftp} W</button></div>` : ''}</section>
    <div class="fp-bar"><div class="fp-gauge"><i style="width:${(100 * count) / SESSIONS.length}%"></i></div><span>${count} séance${count > 1 ? 's' : ''} faite${count > 1 ? 's' : ''} sur ${SESSIONS.length}</span></div>
    <div class="fp-cal">
      <div class="fp-head"></div>${DAYS.map((d) => `<div class="fp-head">${d}</div>`).join('')}
      ${PLAN.map((w, i) => {
        const sum = w.sessions.reduce((a, s) => [a[0] + stats.get(s.id).total, a[1] + (s.out ? s.out.min * 60 : 0)], [0, 0]);
        return `<div class="fp-week"><span class="muted">${w.label}</span><b>${esc(w.title)}</b><small>${esc(w.goal)}</small><small class="muted">${fmtDuration(sum[0])}${sum[1] ? `, dont ${fmtDuration(sum[1])} dehors` : ''}</small></div>${DAYS.map((_, d) => cell(w, i, d)).join('')}`;
      }).join('')}
    </div>
    <div class="notice"><div><b>Pour que ça marche</b><br>Gardez au moins un jour facile entre deux séances dures. Mangez des glucides avant et pendant. Si les jambes sont vides deux séances de suite, remplacez la suivante par de la récupération. Les séances du home trainer se cochent toutes seules ; celles du week-end, à la main. Verglas ou tempête : décalez la sortie d’un jour, ou restez au chaud. Le cardio met 2 à 3 min à monter, et il change avec le froid et la fatigue : en cas de doute, fiez-vous à l’effort ressenti. En cas de douleur ou de malaise, arrêtez et voyez un médecin.</div></div>`;

  const $ = (q) => root.querySelector(q);
  $('#fpEvent').onchange = (e) => {
    if (!/^20\d\d-\d\d-\d\d$/.test(e.target.value)) return void (e.target.value = plan.event);
    plan.event = e.target.value;
    plan.wait = 0;
    state.save();
    render(root);
  };
  root.querySelectorAll('#fpWait button').forEach((b) => (b.onclick = () => {
    plan.wait = +b.dataset.k;
    state.save();
    render(root);
  }));
  $('#fpKm').onchange = (e) => {
    plan.km = Math.max(50, Math.min(600, Math.round(+e.target.value) || plan.km));
    state.save();
    render(root);
  };
  if ($('#fpUse'))
    $('#fpUse').onclick = async () => {
      state.settings.profile.ftp = last.ftp;
      await state.save();
      toast(`FTP mise à jour : ${last.ftp} W. Toutes les séances suivent.`, 'ok');
      render(root);
    };
  if (next) {
    if (!next.out) {
      requestAnimationFrame(() => mine === visit && drawChart($('#fpChart'), next.workout));
      attachWorkoutHover($('#fpChart'), hoverData(next.workout));
    }
    $('#fpRide').onclick = () => (next.out ? mark(next.id, false) : go(next));
    $('#fpMore').onclick = () => detail(next);
  }
  $('.fp-day.event').onclick = strategy;

  // A test is ridden on one climb, always the same, which starts again at its
  // foot: no descent can come in the middle of the 20 minutes.
  async function go(s) {
    if (due && s !== due && !(await confirmDialog(`Le ${due.title.toLowerCase()} n’est pas encore fait. Sans lui, les puissances de cette séance peuvent être fausses.`, { ok: 'Rouler quand même' }))) return;
    if (s.kind === 'test') {
      const climb = (await api.routes.list()).find((r) => r.classic === 'alpe');
      if (climb) {
        const { openSetup } = await import('./setup.js');
        return openSetup(climb.id, { workoutId: s.workout.id, workout: s.workout, start: 1300, end: 14000, mode: 'loop' });
      }
      toast('Prenez une longue montée, et toujours la même à chaque test.', 'warn', 7000);
    }
    return chooseRouteThenRide(s.workout);
  }

  function strategy() {
    const h = plan.km / 28, m = modal({
      title: `${plan.km} km · ${long(at(day))}`,
      wide: true,
      content: `<div class="fp-detail"><div class="fp-steps tall">
        <div><span>Sur le plat : effort 3 sur 10, on peut parler</span><b>${bpm([62, 73])}</b></div>
        <div><span>Dans les côtes : effort 5 sur 10, jamais plus de</span><b>${Math.round(0.8 * maxHr)} bpm</b></div>
        <div><span>Première moitié</span><b>trop facile, c’est la bonne allure</b></div>
        <div><span>À manger</span><b>60 à 90 g de glucides par heure, dès le départ</b></div>
        <div><span>À boire</span><b>500 à 750 ml par heure, avec du sel</b></div>
        <div><span>Arrêts</span><b>5 à 10 min toutes les 2 h, sans traîner</b></div>
        <div><span>Durée à 28 km/h de moyenne</span><b>environ ${fmtNum(h, 0)} h, arrêts en plus</b></div></div>
        <p><b>Sans capteur de puissance :</b> après quelques heures le cardio ne dit plus toute la vérité (il dérive avec la fatigue, le froid et la soif). À partir de la mi-parcours, fiez-vous surtout au souffle : si vous ne pouvez plus parler, ralentissez. Face au vent, gardez le même effort et oubliez la vitesse.</p>
        <p><b>Vent :</b> décidez le jeudi ou le vendredi soir, les prévisions sont fiables à ce moment-là. Rien ne change avant : si vous reportez, choisissez la date suivante en haut de l’écran et le planning s’adapte. En boucle, partez face au vent pour rentrer avec lui ; en ligne, prenez le jour où il pousse.</p>
        <p>En hiver, le jour est court et le froid fatigue : éclairage avant et arrière chargés, gants et coupe-vent de rechange, téléphone, chambre à air. Prévoyez un parcours avec des raccourcis ou une gare, et reportez la sortie en cas de verglas.</p>
        <p>Repère honnête : si votre sortie de 5 h s’est mal finie, raccourcissez la distance ou décalez la date. Le plan suit la date choisie.</p>
        <div class="row end gap"><button class="btn" id="fpMark">${icon('check', 14)} ${done.event ? 'Marquer comme non faite' : 'Marquer comme faite'}</button></div></div>`,
    });
    m.body.querySelector('#fpMark').onclick = () => {
      plan.marks = { ...plan.marks, event: !done.event };
      state.save();
      m.close();
      render(root);
    };
  }
  root.querySelectorAll('.fp-day[data-id]').forEach((b) => (b.onclick = () => detail(SESSIONS.find((s) => s.id === b.dataset.id))));

  function detail(s) {
    const st = stats.get(s.id), ok = done[s.id];
    const m = modal({
      title: `${s.title} · ${when(s)}`,
      wide: true,
      onClose: hideWorkoutHover,
      content: s.out ? `<div class="fp-detail"><div class="muted">Dehors · ${fmtDuration(st.total)}</div><p>${esc(s.text)}</p>${guide(s)}
        <div class="row end gap"><button class="btn primary" id="fpMark">${icon('check', 14)} ${ok ? 'Marquer comme non faite' : 'Marquer comme faite'}</button></div></div>` : `<div class="fp-detail"><canvas class="editor-chart"></canvas>
        <div class="muted">${fmtDuration(st.total)} · ~${Math.round(st.tss)} TSS · IF ${fmtNum(st.if, 2)} · ${Math.round(st.avg)} W de moyenne</div>
        <p>${esc(s.text)}</p>
        <div class="fp-steps">${s.workout.segments.map((b) => `<div><span>${esc(b.label || '')}</span><b>${esc(words(b))}</b></div>`).join('')}</div>
        <div class="row end gap wrap"><button class="btn" id="fpMark">${icon('check', 14)} ${ok ? 'Marquer comme non faite' : 'Marquer comme faite'}</button><button class="btn primary" id="fpGo">${icon('play', 14)} Rouler</button></div></div>`,
    });
    m.body.querySelector('#fpMark').onclick = () => {
      m.close();
      mark(s.id, ok);
    };
    if (s.out) return;
    const c = m.body.querySelector('canvas');
    attachWorkoutHover(c, hoverData(s.workout));
    requestAnimationFrame(() => drawChart(c, s.workout));
    m.body.querySelector('#fpGo').onclick = () => {
      m.close();
      go(s);
    };
  }
  const watts = (p) => `${Math.round((p / 100) * ftp)} W`;
  function words(b) {
    const t = (s) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s / 60} min`);
    if (b.type === 'free') return `${t(b.duration)}, puissance libre`;
    if (b.type === 'ramp') return `${t(b.duration)} de ${watts(b.from)} à ${watts(b.to)}`;
    if (b.type === 'intervals') return `${b.repeat} × ${t(b.onDuration)} à ${watts(b.onPower)}, ${t(b.offDuration)} à ${watts(b.offPower)}`;
    return `${t(b.duration)} à ${watts(b.power)}`;
  }
}

function evoChart(points, ftp) {
  const known = points.filter((p) => p.ftp), n = points.length;
  const lo = Math.min(ftp, ...known.map((p) => p.ftp)) - 10, hi = Math.max(ftp, ...known.map((p) => p.ftp)) + 10;
  const y = (v) => 100 - (100 * (v - lo)) / (hi - lo), x = (i) => (100 * (i + 0.5)) / n;
  const line = points.map((p, i) => (p.ftp ? `${x(i).toFixed(2)},${y(p.ftp).toFixed(1)}` : '')).filter(Boolean).join(' ');
  let prev = null;
  return `<div class="fp-curve"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${line}"/></svg>${points.map((p, i) => (p.ftp ? `<i style="left:${x(i)}%;top:${y(p.ftp)}%"></i>` : '')).join('')}</div>
    <div class="fp-points" style="grid-template-columns:repeat(${n}, 1fr)">${points.map((p) => {
      const d = p.ftp && prev ? p.ftp - prev : null;
      if (p.ftp) prev = p.ftp;
      return `<div class="${p.ftp ? '' : 'todo'}"><span>${p.title}${p.date ? ` · ${esc(short(at(p.date)))}` : ''}</span>${p.ftp ? `<b>${p.ftp} W</b><small>${p.kg ? fmtNum(p.ftp / p.kg, 2) + ' W/kg · ' : ''}20 min à ${p.w} W</small>${d == null ? '' : `<em class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '−'}${Math.abs(d)} W</em>`}` : `<b>—</b><small>${p.passed ? 'fait, sans mesure ici' : p.session ? 'à passer' : 'pas de sortie de 20 min'}</small>`}</div>`;
    }).join('')}</div>`;
}
