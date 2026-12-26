// "Mon plan" screen: the long ride, then the FTP on climbs. The calendar, every
// session ready to ride, and what the tests say.
import { api } from '../api.js';
import { state } from '../state.js';
import { workoutStats, zoneColor } from '../workout/workout.js';
import { addZones } from '../stats/zones.js';
import { withParts } from '../stats/parts-ridden.js';
import { zoneStrip } from '../ui/zonebars.js';
import { planOf, movesOf, mondayOf, rideDay, WAITS, KINDS, dayKey, addDays, startOf, dateOf, doneOf, evolution } from '../workout/ftpplan.js';
import { applyTest } from '../workout/planftp.js';
import { adapt } from '../workout/planadapt.js';
import { cannot, move, planEnd, tooHard } from '../workout/planmove.js';
import { openSend, openSent } from './planride.js';
import { openRideDetails } from './ridedetail.js';
import { openOutside } from './outsideroute.js';
import { imposed, openWish, wishForm } from './planwish.js';
import { GOALS } from '../workout/planmake.js';
import { openReady, readyCard } from './ready.js';
import { loadPlanTracks, mountCells, mountTrack, dropTrack, trackHtml } from './plantrack.js';
import { loadRideMetas } from '../stats/records.js';
import { esc, toast, modal, confirmDialog } from '../ui/dom.js';
import { fromHistory, linkSent } from '../workout/allrides.js';
import { icon } from '../ui/icons.js';
import { dateFormat, fmtDuration, fmtNum } from '../ui/format.js';
import { attachWorkoutHover, hideWorkoutHover } from '../ui/workouthover.js';
import { chooseRouteThenRide, drawChart, hoverData } from './workouts.js';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const at = (key) => new Date(key + 'T12:00:00');
const short = dateFormat({ day: 'numeric', month: 'short' }), long = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });

let visit = 0; // what is still awaited is for nobody when the screen changes
let leaveCells = () => {};
export function dispose() {
  visit++;
  leaveCells();
  leaveCells = () => {};
  hideWorkoutHover();
}

export async function render(root) {
  dispose();
  const mine = visit, today = dayKey(new Date());
  if (!state.settings.ftpPlan || !state.settings.ftpPlan.event) {
    root.innerHTML = '<header class="page-head"><div><h1>Mon plan</h1><p class="muted">Un entraînement fait pour vous : votre objectif, vos jours, votre temps.</p></div></header><section class="card pad" id="pwBox"></section>';
    return void wishForm(root.querySelector('#pwBox'), { first: !(await loadRideMetas()).length, done: () => render(root) });
  }
  await applyTest(); // (a test ridden before the last change of the plan)
  if (mine !== visit) return;
  const plan = state.settings.ftpPlan, { weeks: PLAN } = planOf(plan), day = rideDay(plan), start = startOf(plan), { ftp, weightKg, maxHr } = state.settings.profile;
  const [rides, trackFor] = await Promise.all([loadRideMetas(), loadPlanTracks()]);
  if (mine !== visit) return;
  if (linkSent(plan, rides)) state.save();
  const done = doneOf(plan, rides, ftp), { sessions: ALL, notes } = adapt(plan, rides, done, ftp, today);
  const SESSIONS = ALL.filter((s) => !s.gone).sort((a, b) => (a.date < b.date ? -1 : 1)), TESTS = ALL.filter((s) => s.kind === 'test'), count = SESSIONS.filter((s) => done[s.id]).length;
  const stats = new Map(SESSIONS.map((s) => [s.id, s.out ? { total: s.out.min * 60, tss: 0 } : workoutStats(s.workout, ftp)]));
  // (the weekend is for the road: what is planned today outside goes first, then
  // a test that was missed, which comes before all the rest)
  const due = SESSIONS.find((s) => s.overdue) || null;
  const next = SESSIONS.find((s) => s.out && !done[s.id] && s.date === today) || due || SESSIONS.find((s) => !done[s.id] && s.date >= today) || null;
  const points = TESTS.length ? evolution(TESTS, rides, done) : [], last = points.filter((p) => p.w && p.session).pop();
  const left = Math.round((at(day) - at(today)) / 864e5);
  const when = (s) => (s.date === today ? 'aujourd’hui' : long(at(s.date)));
  const send = (session, date = null) => openSend({ plan, sessions: SESSIONS, done, rides, session, date, after: (bonus) => {
    render(root);
    toast(bonus ? 'Sortie ajoutée en bonus : le planning ne change pas.' : 'Sortie envoyée : le planning tient compte de ce que vous avez fait.', 'ok', 6000);
  } });

  const bpm = ([lo, hi]) => `${Math.round((lo / 100) * maxHr)} à ${Math.round((hi / 100) * maxHr)} bpm`;
  const guide = (s) => `<div class="fp-steps tall">${s.out.steps.map((x) => `<div><span>${esc(x.label)}<small>${esc(x.time)}</small></span><b>${bpm(x.hr)}<small>effort ${esc(x.feel)} sur 10</small></b></div>`).join('')}</div>`;
  const unlink = (id) => {
    for (const x of plan.sent || []) if (x.for === id) dropTrack(x.id);
    plan.sent = (plan.sent || []).filter((x) => x.for !== id);
  };
  const mark = (id, ok) => {
    plan.marks = { ...plan.marks, [id]: !ok };
    if (ok) unlink(id);
    state.save();
    toast(ok ? 'Séance à refaire' : 'Séance faite, bravo !', 'ok');
    render(root);
  };

  // (what the History has and the plan was not given counts too, three months before it at most)
  const SENT = [...(plan.sent || []), ...fromHistory(plan, rides, done, addDays(start, -91))];
  // the route of a day that was ridden, from above
  const shown = new Map(), rideOf = (sent) => (sent && sent.ride && rides.find((x) => x.id === sent.ride)) || null;
  const routeOf = (ok) => (ok && typeof ok === 'object' ? withParts(trackFor({ sent: ok.sent, ride: ok.ride || rideOf(ok.sent) }), ok.ride || rideOf(ok.sent)) : null);
  const picture = (key, ok) => {
    const meta = routeOf(ok);
    if (!meta) return '';
    shown.set(key, meta);
    return `<span class="fp-pic" data-track="${key}"></span>`;
  };
  // The routes chosen in advance: plan.routes = { session: { routeId, whole, picks, erg, sec, dist, load, ftp, kg } or { routeId, pick } }
  // (a test has none to choose: always the same climb)
  const choiceOf = (s) => (plan.routes && plan.routes[s.id]) || null;
  const chosenRoute = (s) => (choiceOf(s) ? trackFor({ ride: { routeId: choiceOf(s).routeId } }) : null);
  const open = SESSIONS.filter((s) => !done[s.id] && s.date >= today && s.kind !== 'test'), ready = open.filter(chosenRoute).length;
  function prepare(s) {
    const i = open.indexOf(s), follow = open.slice(i + 1).find((x) => !chosenRoute(x));
    const put = (c) => {
      plan.routes = { ...plan.routes };
      if (c) plan.routes[s.id] = c;
      else delete plan.routes[s.id];
      state.save();
      render(root);
    };
    const prep = {
      when: when(s),
      date: s.date,
      saved: !!chosenRoute(s),
      keep: (c) => {
        put(c);
        toast(`Parcours gardé : ${esc(s.title)}, ${esc(when(s))}.`, 'ok');
      },
      drop: () => put(null),
      next: follow ? () => prepare(follow) : null,
    };
    const was = chosenRoute(s) ? choiceOf(s) : {};
    return s.out ? openOutside(s, was, prep) : chooseRouteThenRide(s.workout, was, prep);
  }
  // what will really be ridden on it (known for the FTP and the weight it was worked out with)
  const asRidden = (s) => {
    const c = chosenRoute(s) && choiceOf(s);
    return c && c.sec && c.ftp === ftp && c.kg === weightKg ? c : null;
  };
  const roadLine = (s) => {
    const r = chosenRoute(s);
    return r ? `${esc(r.name)}${choiceOf(s).whole ? ', en entier' : ''}` : '';
  };
  // What was really ridden, by day: { min, km }. A day that was only ticked says nothing.
  const riddenOf = (ok) => {
    if (!ok || typeof ok !== 'object') return null;
    const ride = ok.ride || rideOf(ok.sent);
    // (outside without a power meter: no watts, and none are made up)
    const power = ride && ride.avgPower > 0 ? { w: ride.avgPower, ftp: ride.ftp || ftp, zones: ride.zones } : (!ride && ok.sent && ok.sent.power) || null, load = (ride && ride.tss) || (ok.sent && ok.sent.load) || 0;
    // (a ride of the History: its own figures, so that both totals are the same)
    if (ok.sent && !ride) return { min: ok.sent.min, km: ok.sent.km || (ride ? ride.distance / 1000 : 0), up: ok.sent.up || (ride && ride.ascent) || 0, power, load };
    return ride ? { min: ride.duration / 60, km: ride.distance / 1000, up: ride.ascent || 0, power, load } : null;
  };
  const ridden = [
    ...SESSIONS.map((s) => ({ date: s.date, ...riddenOf(done[s.id]) })),
    { date: day, ...riddenOf(done.event) },
    ...SENT.filter((x) => !x.for || (x.for !== 'event' && !SESSIONS.some((s) => s.id === x.for))).map((x) => ({ date: x.date, ...riddenOf({ sent: x }) })),
  ].filter((x) => x.min);
  const sumOf = (from = '', to = '9') => ridden.filter((x) => x.date >= from && x.date < to).reduce((a, x) => ({ ...a, min: a.min + x.min, km: a.km + x.km, up: a.up + (x.up || 0), n: a.n + 1, ...(x.power ? { on: a.on + x.min, kw: a.kw + x.power.w * x.min, part: a.part + (x.power.w / x.power.ftp) * x.min, many: a.many + 1, zones: addZones(a.zones, x.power.zones) } : {}) }), { min: 0, km: 0, up: 0, n: 0, on: 0, kw: 0, part: 0, many: 0, zones: null });
  const upOf = (m) => (m >= 1 ? `<span class="fp-up" title="Dénivelé positif">${icon('mountain', 12)} ${fmtNum(Math.round(m))} m D+</span>` : '');
  const kmOf = (r, road) => (r && r.km ? `<b class="fp-km">${fmtNum(r.km, 1)} km${road && road.parts ? ` <small>sur ${fmtNum(road.distance / 1000, 1)}</small>` : ''}</b>` : '') + upOf(r && r.up);
  // The mean watts, and the share of the FTP they were: the colour of the dot
  const wattsOf = (w, share, title) => `<span class="fp-w" title="${title}"><i style="background:${zoneColor(share, 1)}"></i><b>${Math.round(w)} W</b> <span>moy. · ${Math.round(share * 100)} %</span></span>`;
  const powerOf = (r) => (r && r.power ? wattsOf(r.power.w, r.power.w / r.power.ftp, `${Math.round((100 * r.power.w) / r.power.ftp)} % de votre FTP ce jour-là (${r.power.ftp} W)`) + zoneStrip(r.power.zones) : '');
  const weekPower = (q) => (q.on ? wattsOf(q.kw / q.on, q.part / q.on, `Moyenne de ${q.many > 1 ? `${q.many} sorties` : 'la sortie'} avec capteur de puissance, chacune selon sa durée`) + zoneStrip(q.zones) + (q.n > q.many ? `<small class="muted">${q.n - q.many} sortie${q.n - q.many > 1 ? 's' : ''} sans watts, hors de cette moyenne</small>` : '') : '');
  const all = sumOf();
  // Everything ridden on a day beside its session, the longest first
  const besides = (key) => SENT.filter((x) => x.date === key && (!x.for || (x.for !== 'event' && !SESSIONS.some((s) => s.id === x.for)))).sort((a, b) => b.min - a.min);
  const factsOf = (x) => {
    const r = riddenOf({ sent: x });
    return `<b>+ ${r.km ? `${fmtNum(r.km, 1)} km` : fmtDuration(r.min * 60)}</b>${[r.km ? fmtDuration(r.min * 60) : '', r.up >= 1 ? `${fmtNum(Math.round(r.up))} m D+` : '', r.power ? `${Math.round(r.power.w)} W` : 'sans watts'].filter(Boolean).map((t) => `<i>${t}</i>`).join(' ')}`;
  };
  const others = (key, list) => list.map((x) => `<span class="fp-extra" data-one="${esc(x.id)}" title="${esc(x.name || 'Voir cette sortie')}">${factsOf(x)}</span>`).join('') + (key <= today ? `<span class="fp-plus" data-plus="${key}">+ Autre sortie</span>` : '');
  const cell = (wi, d) => {
    const key = addDays(start, wi * 7 + d), s = SESSIONS.find((x) => x.date === key), now = key === today ? ' today' : '';
    if (plan.km && key === day) return `<button class="fp-day event${now}${done.event ? ' done' : ''}" data-event data-day="${key}" style="--k:${KINDS.event.color}"><span class="fp-date">${esc(short(at(key)))}${done.event ? `<i>${icon('check', 14)}</i>` : ''}</span>${picture(key, done.event)}<span class="fp-kind">${icon('flag', 12)} Le grand jour</span><b>${plan.km} km</b>${done.event && riddenOf(done.event) ? `<span>Fait : ${fmtNum(riddenOf(done.event).km, 1)} km${riddenOf(done.event).power ? ` · ${Math.round(riddenOf(done.event).power.w)} W` : ''}</span>` : ''}<span class="fp-num">Voir la stratégie</span>${done.event || besides(key).length ? others(key, besides(key)) : ''}</button>`;
    if (!s) {
      const [more, ...rest] = besides(key), gone = ALL.find((x) => dateOf(plan, x) === key && (x.gone || x.date !== key));
      if (more) return `<button class="fp-day rest more${now}" data-sent="${more.id}" data-day="${key}"><span class="fp-date">${esc(short(at(key)))}${rest.length ? `<small>${rest.length + 1} sorties</small>` : ''}</span>${picture(key, { sent: more })}<span class="fp-rest">${kmOf(riddenOf({ sent: more }), routeOf({ sent: more }))}${powerOf(riddenOf({ sent: more }))}<span class="fp-num">${fmtDuration(more.min * 60)} · ${more.bonus ? 'Bonus' : 'En plus'}${riddenOf({ sent: more }).power ? '' : ', sans watts'}</span></span>${others(key, rest)}</button>`;
      // (a day that is over: what was ridden then can still be sent)
      if (key <= today) return `<button class="fp-day rest${now}" data-add="${key}" data-day="${key}" title="Ajouter une sortie faite ce jour-là"><span class="fp-date">${esc(short(at(key)))}</span><span class="fp-rest">${gone ? `${gone.gone || 'Déplacée'} · ` : ''}+ Sortie</span></button>`;
      return `<div class="fp-day rest${now}" data-day="${key}"><span class="fp-date">${esc(short(at(key)))}</span><span class="fp-rest">${gone ? gone.gone || 'Déplacée' : 'Repos'}</span></div>`;
    }
    const st = stats.get(s.id), k = KINDS[s.kind], ok = done[s.id], late = !ok && key < today, road = ok ? null : chosenRoute(s);
    return `<button class="fp-day${now}${ok ? ' done' : ''}${late ? ' late' : ''}${s === next ? ' next' : ''}${s.kind === 'test' ? ' test' : ''}${s.out ? ' out' : ''}" data-id="${s.id}" data-day="${key}"${ok ? '' : ' draggable="true"'} style="--k:${k.color}">
      <span class="fp-date">${esc(short(at(key)))}${ok ? `<i>${icon('check', 14)}</i>` : ''}</span>${road ? picture(key, { ride: { routeId: road.id } }) : picture(key, ok)}
      <span class="fp-kind">${s.kind === 'test' ? 'Test obligatoire' : k.name}</span><b>${esc(s.title)}</b>${road ? `<span class="fp-road">${roadLine(s)}</span>` : ''}
      ${kmOf(riddenOf(ok), routeOf(ok))}${powerOf(riddenOf(ok))}<span class="fp-num">${fmtDuration(riddenOf(ok) ? riddenOf(ok).min * 60 : road && asRidden(s) ? asRidden(s).sec : st.total)} · ${s.out ? 'dehors' : `${riddenOf(ok) && riddenOf(ok).load ? riddenOf(ok).load : road && asRidden(s) ? asRidden(s).load : Math.round(st.tss)} TSS${ok || (road && asRidden(s)) ? '' : ` · ${Math.round(st.avg)} W`}`}${s.note && !ok ? ' · <em>adaptée</em>' : ''}</span>${ok || besides(key).length ? others(key, besides(key)) : ''}</button>`;
  };
  // The weeks before the plan: the last one until its first week is over, and
  // as far back as a ride was sent (three months at most)
  const oldest = SENT.map((x) => x.date).concat(today).sort()[0], past = [];
  for (let k = mondayOf([oldest, plan.custom ? start : addDays(start, -7)].sort()[0]); k < start; k = addDays(k, 7)) past.push(k);
  if (today >= addDays(start, 7) && oldest >= start) past.length = 0;
  past.splice(0, past.length - 13);
  const before = past.map((k) => {
    const sum = sumOf(k, addDays(k, 7));
    return `<div class="fp-week past"><span class="muted">Avant le plan</span><b>${esc(short(at(k)))}</b><small class="muted">${sum.min ? `<b class="fp-km">${fmtDuration(sum.min * 60)} fait${sum.km ? ` · ${fmtNum(sum.km, 1)} km` : ''}</b>${upOf(sum.up)}${weekPower(sum)}` : 'Cliquez sur un jour pour ajouter une sortie'}</small></div>${DAYS.map((_, d) => cell(Math.round((at(k) - at(start)) / 6048e5), d)).join('')}`;
  }).join('');
  const ready4 = { plan, day, today, rides, planned: SESSIONS.map((s) => ({ date: s.date, min: stats.get(s.id).total / 60 })) };
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Mon plan : ${plan.custom ? (plan.km ? `${plan.km} km le ${short(at(day))}` : GOALS[plan.custom.goal].title) : `${plan.km} km, puis la FTP en côte`}</h1><p class="muted">${PLAN.length} semaines, ${SESSIONS.length} séances, ${plan.custom ? `${TESTS.length ? `${TESTS.length} test${TESTS.length > 1 ? 's' : ''}` : 'aucun test'}. Fait pour vos jours et votre temps. Les séances du home trainer suivent votre FTP : <b>${ftp} W</b> (${fmtNum(ftp / weightKg, 2)} W/kg). Dehors : au cardio et aux sensations.` : `${TESTS.length} tests obligatoires. En semaine sur le home trainer, réglé sur votre FTP : <b>${ftp} W</b> (${fmtNum(ftp / weightKg, 2)} W/kg). Le week-end dehors, sans capteur de puissance : au cardio et aux sensations.`} <button class="btn sm" id="fpWish">${icon('edit', 13)} Changer d’objectif</button></p></div>
      <div class="actions">${plan.custom ? '' : `<label class="fp-start">Première date possible<input class="input" type="date" id="fpEvent" value="${plan.event}"></label><label class="fp-start">Distance (km)<input class="input" type="number" id="fpKm" min="50" max="600" step="10" value="${plan.km}"></label><div class="fp-start">Départ retenu, selon le vent<div class="seg" id="fpWait">${Array.from({ length: WAITS + 1 }, (_, k) => `<button data-k="${k}"${k === (plan.wait || 0) ? ' class="on"' : ''}>${esc(short(at(addDays(plan.event, 7 * k))))}</button>`).join('')}</div></div>`}<button class="btn primary fp-sendbtn" id="fpSend">${icon('upload', 16)} Envoyer une sortie</button>${plan.km && left > 0 ? `<div class="fp-left"><b>J − ${left}</b><span>${plan.km} km</span></div>` : ''}</div>
    </header>
    ${imposed(plan, done) && !plan.kept ? `<div class="notice" id="fpNot">${icon('info', 20)}<div class="grow"><b>Ce plan n’est pas le vôtre ?</b><br>Les versions d’avant donnaient à tout le monde ce plan de 280 km. Dites ce que vous voulez, vos jours et votre temps : le logiciel en fait un pour vous.</div><button class="btn primary sm" id="fpMine">Créer mon plan</button><button class="btn sm" id="fpKeep">Garder celui-ci</button></div>` : ''}
    ${next ? `<div class="card fp-next">
      <div class="fp-next-text"><span class="${next === due ? 'fp-due' : 'muted'}">${next === due ? `Test obligatoire en retard : à passer ${esc(when(next))}` : `Prochaine séance · ${esc(when(next))}`}</span><h2>${esc(next.title)}</h2>
        <div class="muted">${esc(next.text)}</div>
        <div class="row gap wrap"><button class="btn primary" id="fpRide">${next.out ? `${icon('upload', 14)} Envoyer cette sortie` : `${icon('play', 14)} Rouler`}</button>${next.kind !== 'test' ? `<button class="btn" id="fpMap">${icon('map', 14)} ${chosenRoute(next) ? `Parcours : ${roadLine(next)}` : 'Choisir le parcours'}</button>` : ''}<button class="btn" id="fpMore">Voir le détail</button></div></div>
      ${next.out ? guide(next) : '<canvas id="fpChart"></canvas>'}</div>` : `<div class="notice">${icon('trophy', 20)}<div><b>Plan terminé, bravo !</b> ${plan.custom ? '« Changer d’objectif » prépare la suite, avec votre nouvelle FTP.' : 'Choisissez la date d’une nouvelle grande sortie pour repartir avec votre nouvelle FTP.'}</div></div>`}
    ${notes.length ? `<section class="card pad fp-notes"><h3>${icon('undo')} Le planning s’est adapté</h3>${notes.map((n) => `<button data-id="${n.id}"><b>${esc(short(at(n.date)))} · ${esc(n.title)}</b><span>${esc(n.text)}</span></button>`).join('')}</section>` : ''}
    ${plan.km ? readyCard(ready4) : ''}
    ${TESTS.length ? `<section class="card pad fp-evo"><div class="row between"><h3>${icon('trend')} Évolution de la FTP</h3><span class="muted small">Le même test de 20 min, sur la même montée. Son résultat règle les séances tout seul.</span></div>${evoChart(points, ftp)}
      ${last && last.ftp !== ftp ? `<div class="row gap wrap fp-use"><span>Le ${esc(last.title.toLowerCase())} donne une FTP de <b>${last.ftp} W</b>. Vos séances sont réglées sur ${ftp} W.</span><button class="btn primary sm" id="fpUse">Régler les séances sur ${last.ftp} W</button></div>` : ''}</section>` : ''}
    <div class="fp-bar"><div class="fp-gauge"><i style="width:${(100 * count) / SESSIONS.length}%"></i></div><span>${count} séance${count > 1 ? 's' : ''} faite${count > 1 ? 's' : ''} sur ${SESSIONS.length}</span>${all.n ? `<span class="fp-total" title="Toutes les sorties envoyées ou faites dans le plan, bonus compris"><b>${fmtNum(all.km, 1)} km</b>, <b>${fmtNum(Math.round(all.up))} m D+</b> et <b>${fmtDuration(all.min * 60)}</b> en ${all.n} sortie${all.n > 1 ? 's' : ''}</span>` : ''}${open.length ? `<button class="btn" id="fpPrep">${icon('map', 14)} Préparer mes parcours <small class="muted">${ready} sur ${open.length} à venir</small></button>` : ''}</div>
    <div class="fp-hint muted small"><span>${icon('swap', 13)} Glissez une séance sur un autre jour : les deux s’échangent.</span>${Object.keys(movesOf(plan)).length ? '<button class="btn sm ghost" id="fpBack">Remettre les jours d’origine</button>' : ''}</div>
    <div class="fp-cal">
      <div class="fp-head"></div>${DAYS.map((d) => `<div class="fp-head">${d}</div>`).join('')}${before}
      ${PLAN.map((w, i) => {
        const from = addDays(start, 7 * i), sum = SESSIONS.filter((s) => s.date >= from && s.date < addDays(from, 7)).reduce((a, s) => [a[0] + stats.get(s.id).total, a[1] + (s.out ? s.out.min * 60 : 0)], [0, 0]), did = sumOf(from, addDays(from, 7));
        return `<div class="fp-week"><span class="muted">${w.label}</span><b>${esc(w.title)}</b><small>${esc(w.goal)}</small>${did.min || from <= today ? `<span class="fp-did"><span><b>${fmtDuration(did.min * 60)}</b> fait / ${fmtDuration(sum[0])} prévu</span><i><em style="width:${sum[0] ? Math.min(100, (6000 * did.min) / sum[0]).toFixed(0) : 0}%"></em></i>${did.km ? `<b class="fp-km">${fmtNum(did.km, 1)} km</b>` : ''}${upOf(did.up)}${weekPower(did)}</span>` : ''}<small class="muted">${did.min || from <= today ? (sum[1] ? `dont ${fmtDuration(sum[1])} prévu dehors` : '') : `${fmtDuration(sum[0])}${sum[1] ? `, dont ${fmtDuration(sum[1])} dehors` : ''}`}</small></div>${DAYS.map((_, d) => cell(i, d)).join('')}`;
      }).join('')}
    </div>
    <div class="notice"><div><b>Pour que ça marche</b><br>Gardez au moins un jour facile entre deux séances dures. Mangez des glucides avant et pendant. Si les jambes sont vides deux séances de suite, remplacez la suivante par de la récupération. Les séances du home trainer se cochent toutes seules ; pour celles qui se roulent dehors, envoyez le fichier de votre montre. Une sortie trop dure allège la suite, une séance clé manquée est replacée si c’est utile. Verglas ou tempête : décalez la sortie d’un jour, ou restez au chaud. Le cardio met 2 à 3 min à monter, et il change avec le froid et la fatigue : en cas de doute, fiez-vous à l’effort ressenti. En cas de douleur ou de malaise, arrêtez et voyez un médecin.</div></div>`;

  leaveCells = mountCells(root, (key) => shown.get(key));
  const $ = (q) => root.querySelector(q);
  $('#fpSend').onclick = () => send(null);
  if ($('#reMore')) $('#reMore').onclick = () => openReady(ready4, () => mine === visit && render(root));
  $('#fpWish').onclick = () => openWish(() => render(root));
  if ($('#fpMine')) $('#fpMine').onclick = () => openWish(() => render(root));
  if ($('#fpKeep')) $('#fpKeep').onclick = () => {
    plan.kept = true;
    state.save();
    render(root);
  };
  if ($('#fpEvent')) $('#fpEvent').onchange = (e) => {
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
  if ($('#fpKm')) $('#fpKm').onchange = (e) => {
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
    $('#fpRide').onclick = () => (next.out ? send(next) : go(next));
    $('#fpMore').onclick = () => detail(next);
    if (next.kind !== 'test') $('#fpMap').onclick = () => prepare(next);
  }
  if (open.length) $('#fpPrep').onclick = () => prepare(open.find((s) => !chosenRoute(s)) || open[0]);
  if ($('.fp-day.event')) $('.fp-day.event').onclick = strategy;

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
    return chooseRouteThenRide(s.workout, chosenRoute(s) ? choiceOf(s) : {});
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
        <div class="row end gap wrap"><button class="btn primary" id="fpPace">${icon('clock', 14)} Ma feuille de route : horaires, vent, arrêts</button><button class="btn" id="fpMap">${icon('map', 14)} Choisir le parcours</button><button class="btn" id="fpMark">${icon('check', 14)} ${done.event ? 'Marquer comme non faite' : 'Marquer comme faite'}</button></div></div>`,
    });
    m.body.querySelector('#fpPace').onclick = async () => {
      m.close();
      (await import('./pacing.js')).openPacing({ date: day, km: plan.km }).catch((e) => toast(e.message, 'error', 8000));
    };
    m.body.querySelector('#fpMap').onclick = () => {
      m.close();
      openOutside({ title: `${plan.km} km`, date: day, out: { min: Math.round(h * 60), steps: [{ label: 'Première heure, retenez-vous', time: '1 h', feel: '3', hr: [60, 68] }, { label: 'Le reste, régulier', time: '', feel: '3', hr: [62, 73] }, { label: 'Dans les côtes, au plus', time: '', feel: '5', hr: [73, 80] }] } });
    };
    m.body.querySelector('#fpMark').onclick = () => {
      plan.marks = { ...plan.marks, event: !done.event };
      if (done.event) unlink('event');
      state.save();
      m.close();
      render(root);
    };
  }
  root.querySelectorAll('.fp-day[data-add]').forEach((b) => (b.onclick = () => send(null, b.dataset.add)));
  // (a line of a cell: that ride, or one more on that day; before the cell itself)
  root.querySelector('.fp-cal').addEventListener('click', (e) => {
    const one = e.target.closest('[data-one]'), plus = e.target.closest('[data-plus]');
    if (!one && !plus) return;
    e.stopPropagation();
    if (one) see(one.dataset.one);
    else send(null, plus.dataset.plus);
  }, true);
  root.querySelectorAll('.fp-day[data-sent]').forEach((b) => (b.onclick = () => see(b.dataset.sent)));
  const see = (id) => {
    const r = SENT.find((x) => x.id === id);
    openSent(r, { title: r.bonus ? 'Bonus : le planning n’en tient pas compte' : 'En plus du planning', meta: routeOf({ sent: r }), power: (riddenOf({ sent: r }) || {}).power, remove: rideOf(r) ? null : () => unsend(r.id), changed: () => render(root), more: () => send(null, r.date) });
  };
  function unsend(id) {
    dropTrack(id);
    plan.sent = plan.sent.filter((x) => x.id !== id);
    state.save();
    render(root);
  }
  // A session put on another day: the two change places
  const board = { plan, all: ALL, done, today, weeks: PLAN.length };
  const again = async () => {
    const page = document.getElementById('main'), top = page ? page.scrollTop : 0;
    await render(root);
    if (page) page.scrollTop = top;
  };
  function relocate(s, key) {
    const no = cannot(board, s, key);
    if (no) return void (no !== 'non' && toast(no, 'warn', 6000));
    const was = plan.moved, from = s.date, other = move(board, s, key);
    state.save();
    const now = adapt(plan, rides, done, ftp, today).sessions, hard = tooHard(plan, now, other ? [key, from] : [key]);
    const back = () => {
      plan.moved = was;
      state.save();
      again();
    };
    toast(`${other ? `Échangées : ${s.title}, ${long(at(key))}, et ${other.title}, ${long(at(from))}.` : `${s.title} : ${when({ date: key })}.`}${hard ? ` ${hard}` : ''}`, hard ? 'warn' : 'ok', hard ? 12000 : 8000, { label: 'Annuler', run: back });
    again();
  }
  if ($('#fpBack')) $('#fpBack').onclick = async () => {
    if (!(await confirmDialog('Remettre toutes les séances à leur jour d’origine ?', { ok: 'Remettre' }))) return;
    delete plan.moved;
    state.save();
    again();
  };
  const cal = $('.fp-cal');
  let held = null;
  const drop = () => {
    held = null;
    cal.classList.remove('moving');
    cal.querySelectorAll('.can, .over, .held').forEach((x) => x.classList.remove('can', 'over', 'held'));
  };
  cal.addEventListener('dragstart', (e) => {
    const b = e.target.closest && e.target.closest('.fp-day[data-id]'), s = b && SESSIONS.find((x) => x.id === b.dataset.id);
    if (!s || done[s.id]) return void e.preventDefault();
    held = s;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', s.title);
    e.dataTransfer.setDragImage(b, Math.min(b.offsetWidth - 10, 60), 24);
    hideWorkoutHover();
    // (after the picture of what is held was taken)
    setTimeout(() => {
      if (!held) return;
      cal.classList.add('moving');
      b.classList.add('held');
      cal.querySelectorAll('.fp-day[data-day]').forEach((x) => x.classList.toggle('can', !cannot(board, s, x.dataset.day)));
    });
  });
  cal.addEventListener('dragover', (e) => {
    if (!held) return;
    const b = e.target.closest('.fp-day[data-day]');
    e.preventDefault();
    e.dataTransfer.dropEffect = b && !cannot(board, held, b.dataset.day) ? 'move' : 'none';
    cal.querySelectorAll('.over').forEach((x) => x !== b && x.classList.remove('over'));
    if (b && b.classList.contains('can')) b.classList.add('over');
  });
  cal.addEventListener('drop', (e) => {
    const s = held, b = e.target.closest('.fp-day[data-day]');
    if (!s) return;
    e.preventDefault();
    drop();
    if (b) relocate(s, b.dataset.day);
  });
  cal.addEventListener('dragend', drop);
  // …without the mouse, from its sheet
  function pickDay(s) {
    const m = modal({ title: `${s.title} : changer de jour`, content: `<p class="muted">Aujourd’hui prévue ${esc(when(s))}. S’il y a déjà une séance ce jour-là, les deux s’échangent.</p><div class="row gap wrap"><input class="input" type="date" id="fpDay" min="${[today, start].sort()[1]}" max="${addDays(planEnd(plan, PLAN.length), -1)}" value="${s.date < today ? today : s.date}"><button class="btn primary" id="fpDayOk">Déplacer</button></div>` });
    m.body.querySelector('#fpDayOk').onclick = () => {
      const key = m.body.querySelector('#fpDay').value;
      if (!/^20\d\d-\d\d-\d\d$/.test(key)) return;
      m.close();
      relocate(s, key);
    };
  }
  // What was really ridden, and what the plan made of it
  function facts(s) {
    const r = done[s.id] && done[s.id].sent;
    return `${s.note && !done[s.id] ? `<div class="notice fp-why"><div>${esc(s.note)}</div>${s.eased ? '<button class="btn sm" id="fpKeep">Garder la séance prévue</button>' : ''}</div>` : ''}${r ? `<div class="notice fp-why"><div>Envoyée le ${esc(short(at(r.date)))} : ${[fmtDuration(r.min * 60), r.km ? `${fmtNum(r.km, 1)} km` : '', r.up ? `${r.up} m` : '', r.hr ? `${r.hr} bpm` : '', `charge ${r.load}`].filter(Boolean).join(' · ')}</div><button class="btn sm" id="fpSent">Voir le détail</button><button class="btn sm" id="fpUnsend">Retirer</button></div>` : done[s.id] && done[s.id].ride ? `<div class="notice fp-why"><div>Faite le ${esc(short(new Date(done[s.id].ride.createdAt)))} sur le logiciel.</div><button class="btn sm" id="fpDone">Voir la sortie</button></div>` : ''}`;
  }
  root.querySelectorAll('.fp-day[data-id], .fp-notes [data-id]').forEach((b) => (b.onclick = () => detail(SESSIONS.find((s) => s.id === b.dataset.id))));

  function detail(s) {
    const st = stats.get(s.id), ok = done[s.id], meta = ok ? routeOf(ok) : chosenRoute(s);
    const pick = (ok ? '' : `<button class="btn" id="fpMove">${icon('swap', 14)} Changer de jour</button>`) + (s.kind === 'test' ? '' : `<button class="btn" id="fpMap">${icon('map', 14)} ${!ok && meta ? 'Voir ou changer le parcours' : 'Choisir le parcours'}</button>`);
    const road = !ok && meta ? `<div class="fp-chosen">Parcours choisi : <b>${roadLine(s)}</b>${asRidden(s) ? `, environ <b>${fmtDuration(asRidden(s).sec)}</b> et <b>${fmtNum(asRidden(s).dist / 1000, 1)} km</b>` : ''}</div>` : s.kind === 'test' && !ok ? '<div class="fp-chosen">Le test se fait toujours sur la même montée, pour pouvoir comparer.</div>' : '';
    let leave = () => {};
    const m = modal({
      title: `${s.title} · ${when(s)}`,
      wide: true,
      onClose: () => {
        hideWorkoutHover();
        leave();
      },
      content: s.out ? `<div class="fp-detail"><div class="muted">Dehors · ${fmtDuration(st.total)}</div>${facts(s)}${road}${meta ? trackHtml : ''}<p>${esc(s.text)}</p>${guide(s)}
        <div class="row end gap wrap"><button class="btn" id="fpMark">${icon('check', 14)} ${ok ? 'Marquer comme non faite' : 'Marquer comme faite'}</button>${pick}<button class="btn primary" id="fpSendIt">${icon('upload', 14)} Envoyer cette sortie</button></div></div>` : `<div class="fp-detail">${facts(s)}${road}${meta ? trackHtml : ''}<canvas class="editor-chart"></canvas>
        <div class="muted">${!ok && meta && choiceOf(s).whole ? 'La séance du plan, avant de l’adapter au parcours entier : ' : ''}${fmtDuration(st.total)} · ~${Math.round(st.tss)} TSS · IF ${fmtNum(st.if, 2)} · ${Math.round(st.avg)} W de moyenne</div>
        <p>${esc(s.text)}</p>
        <div class="fp-steps">${s.workout.segments.map((b) => `<div><span>${esc(b.label || '')}</span><b>${esc(words(b))}</b></div>`).join('')}</div>
        <div class="row end gap wrap"><button class="btn" id="fpMark">${icon('check', 14)} ${ok ? 'Marquer comme non faite' : 'Marquer comme faite'}</button>${pick}<button class="btn primary" id="fpGo">${icon('play', 14)} Rouler</button></div></div>`,
    });
    if (meta) leave = mountTrack(m.body, meta);
    m.body.querySelector('#fpMark').onclick = () => {
      m.close();
      mark(s.id, ok);
    };
    const press = (q, f) => m.body.querySelector(q) && (m.body.querySelector(q).onclick = () => {
      m.close();
      f();
    });
    press('#fpSendIt', () => send(s));
    press('#fpMap', () => prepare(s));
    press('#fpMove', () => pickDay(s));
    press('#fpUnsend', () => unsend(ok.sent.id));
    press('#fpSent', () => openSent(ok.sent, { title: s.title, meta, power: (riddenOf(ok) || {}).power, remove: () => unsend(ok.sent.id), changed: () => render(root) }));
    press('#fpDone', () => openRideDetails(ok.ride.id));
    press('#fpKeep', () => {
      plan.keep = { ...plan.keep, [s.id]: true };
      state.save();
      render(root);
    });
    if (s.out) return;
    const c = m.body.querySelector('.editor-chart');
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
