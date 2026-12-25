// « Que faire aujourd'hui ? »: three things to ride now, from the time there is, the plan,
// the tiredness of the last days and the routes of the library.
import { buildCustomWorkout } from '../workout/builder.js';
import { workoutStats } from '../workout/workout.js';
import { adapt, loadOfRide } from '../workout/planadapt.js';
import { addDays, dayKey, doneOf, rideDay, startOf } from '../workout/ftpplan.js';
import { BikePhysics } from '../sim/physics.js';
import { loadSeries } from './progress.js';
import { counts } from './palmares.js';
import { nextStage } from './tour.js';

const DAY = 864e5, HARD = 0.85;
export const TIMES = [30, 45, 60, 90, 120];
const hours = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);

// Seconds to ride a route at some watts, from the small profile of its card
export function rideTime(meta, watts, bike) {
  const g = meta.prof && meta.prof.g;
  if (!g || g.length < 2 || !meta.distance) return Infinity;
  const phys = new BikePhysics(bike), step = meta.distance / g.length, known = new Map();
  let t = 0;
  for (const x of g) {
    const k = Math.max(-15, Math.min(25, Math.round(x * 2) / 2));
    if (!known.has(k)) {
      let lo = 0.8, hi = 19;
      for (let i = 0; i < 20; i++) {
        const m = (lo + hi) / 2;
        if (phys.powerFor(m, k, 300) > watts) hi = m;
        else lo = m;
      }
      known.set(k, lo);
    }
    t += step / known.get(k);
  }
  return t;
}

// How the legs are: 'tired' | 'even' | 'fresh', and why
export function legsNow(metas, S, now = new Date()) {
  const rides = metas.filter(counts), today = dayKey(now), sent = ((S.ftpPlan || {}).sent || []).filter((x) => x.date && x.min && !x.ride);
  // (the rides outside sent to the plan have no watts, but they tire as well)
  const all = [...rides.map((m) => ({ createdAt: m.createdAt, tss: m.tss || 0, hard: m.ftp && m.np ? m.np / m.ftp > HARD : false })), ...sent.map((x) => ({ createdAt: `${x.date}T12:00:00`, tss: loadOfRide(x, (S.profile || {}).maxHr || 190), hard: x.feel > 2 }))].filter((m) => +new Date(m.createdAt) <= +now);
  if (!all.length) return { form: 'even', tsb: 0, days: null, why: 'Pas encore de sortie enregistrée : on commence en douceur.' };
  const last = all.reduce((a, m) => (new Date(m.createdAt) > new Date(a.createdAt) ? m : a)), days = Math.round((Date.parse(today) - Date.parse(dayKey(new Date(last.createdAt)))) / DAY);
  const series = loadSeries(all), tsb = Math.round((series[series.length - 1] || { tsb: 0 }).tsb), of = (k) => all.filter((m) => dayKey(new Date(m.createdAt)) === k), sum = (l) => l.reduce((a, m) => a + m.tss, 0);
  const y = of(addDays(today, -1)), t = of(today), hard = y.some((m) => m.hard) || sum(y) > 110;
  if (sum(t) > 40) return { form: 'tired', tsb, days, why: 'Vous avez déjà roulé aujourd’hui : le reste, c’est du bonus, tranquille.' };
  if (hard) return { form: 'tired', tsb, days, why: 'Grosse journée hier : aujourd’hui, on laisse les jambes se refaire.' };
  if (tsb < -25) return { form: 'tired', tsb, days, why: `Fatigue accumulée (fraîcheur ${tsb}) : une journée facile vous fera progresser plus qu’une dure.` };
  if (days >= 7) return { form: 'even', tsb, days, why: `${days} jours sans rouler : on reprend sans se mettre dans le rouge.` };
  if (tsb > 5 || (days >= 2 && tsb > -10)) return { form: 'fresh', tsb, days, why: days >= 2 ? `${days} jours depuis votre dernière sortie : les jambes sont fraîches.` : `Vous êtes frais (fraîcheur +${tsb}) : c’est le jour pour appuyer.` };
  return { form: 'even', tsb, days, why: 'Forme équilibrée : on peut travailler, sans forcer la dose.' };
}

const GOAL = {
  tired: ['recup', 'endurance'], even: ['sweetspot', 'tempo', 'endurance'], fresh: ['vo2', 'seuil', 'overunder', 'sweetspot'],
};
const SAY = {
  recup: 'Faire tourner les jambes, rien de plus.', endurance: 'Facile, on peut parler : la base de tout.', tempo: 'De longs blocs soutenus, sans exploser.',
  sweetspot: 'Beaucoup de travail pour une fatigue raisonnable.', seuil: 'Pour repousser votre FTP.', overunder: 'Juste sous le seuil, puis juste au-dessus.', vo2: 'Court et très dur : le moteur.',
};

/**
 * @param o { minutes, metas, routes, S, bike: { riderKg, bikeKg, cda, crr }, now, turn: other ideas asked for }
 * @returns { legs, plan: null | { rest | out | session }, list: [{ kind, title, why, minutes, tss, workout, routeId, extra }] }
 */
export function ideas({ minutes = 60, metas, routes, S, bike, now = new Date(), turn = 0 }) {
  const legs = legsNow(metas, S, now), ftp = (S.profile || {}).ftp || 200, today = dayKey(now), seed = Math.floor(Date.parse(today) / DAY) + turn, list = [], P = S.ftpPlan;
  const mine = metas.filter(counts), add = (q) => list.push(q);

  // 1. the plan first
  let plan = null;
  if (P && P.event && today >= startOf(P.event) && today <= rideDay(P)) {
    const done = doneOf(P, metas, ftp), all = adapt(P, metas, done, ftp, today).sessions.filter((s) => !s.gone), s = all.find((q) => q.date === today), next = all.filter((q) => q.date > today && !done[q.id]).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    plan = !s ? { rest: true, next } : done[s.id] ? { done: true, session: s, next } : { session: s, out: !!s.out, next };
    if (plan.session && !plan.done && !plan.out) {
      const st = workoutStats(s.workout, ftp), min = Math.round(st.total / 60);
      add({ kind: 'plan', title: s.title || s.workout.name, why: `La séance prévue aujourd’hui dans votre plan.${min > minutes + 5 ? ` Elle demande ${hours(min)} : si vous ne les avez pas, faites-la demain plutôt que de la couper.` : ''}`, minutes: min, tss: Math.round(st.tss), workout: s.workout });
    }
    if (plan.out) add({ kind: 'out', title: s.title, why: `Votre plan prévoit une sortie dehors aujourd’hui (${hours(s.out.min)}). Si le temps ne s’y prête pas, voici de quoi rouler ici.`, minutes: s.out.min });
  }

  // 2. a session made for today. Beside a plan, only easy ones: the hard work is in it
  const goals = plan ? (legs.form === 'tired' || (plan.next && plan.next.date === addDays(today, 1)) ? ['recup'] : ['endurance', 'recup']) : GOAL[legs.form], before = mine.length ? mine.reduce((a, m) => (m.createdAt > a.createdAt ? m : a)).workout || '' : '';
  const open = goals.filter((g) => !before || !before.toLowerCase().startsWith({ vo2: 'vo2', seuil: 'seuil', overunder: 'sur', sweetspot: 'sweet', tempo: 'tempo', endurance: 'endurance', recup: 'récup' }[g])), goal = (open.length ? open : goals)[seed % (open.length || goals.length)];
  const w = buildCustomWorkout({ goal, minutes: goal === 'recup' ? Math.min(minutes, 45) : minutes, level: 2, ftp }), st = workoutStats(w, ftp);
  add({ kind: 'work', title: w.name, why: SAY[goal], minutes: Math.round(st.total / 60), tss: Math.round(st.tss), workout: { id: `today-${today}-${goal}`, ...w } });

  // 3. a route that takes the time there is, rather one that was not ridden lately
  const easy = plan || legs.form === 'tired', watts = ftp * (easy ? 0.62 : legs.form === 'fresh' ? 0.8 : 0.72), last = (r) => mine.reduce((a, m) => (m.routeId === r.id && m.createdAt > a ? m.createdAt : a), '');
  const fit = routes.map((r) => ({ r, sec: rideTime(r, watts, bike), last: last(r) })).filter((q) => q.sec > minutes * 60 * 0.6 && q.sec < minutes * 60 * 1.1 && (!easy || !q.r.ascent || q.r.ascent / (q.r.distance / 1000) < 22));
  // (how near the time wished, never ridden, not for a month, in the favourites)
  const mark = (q) => Math.abs(q.sec / 60 / minutes - 0.95) * 3 - (q.last ? Math.min(1, (now - new Date(q.last)) / DAY / 45) : 1.2) - (q.r.fav ? 0.5 : 0);
  fit.sort((a, b) => mark(a) - mark(b));
  if (fit.length) {
    const q = fit[turn % Math.min(fit.length, 4)], n = q.last ? Math.round((now - new Date(q.last)) / DAY) : null;
    add({ kind: 'route', title: q.r.name, why: `${n == null ? 'Vous ne l’avez jamais roulé.' : n > 13 ? `Vous n’y êtes pas passé depuis ${n} jours.` : 'Il tient pile dans votre temps.'} À ${Math.round(watts)} W, ${easy ? 'tranquillement' : legs.form === 'fresh' ? 'en appuyant' : 'à allure soutenue'}.`, minutes: Math.round(q.sec / 60), routeId: q.r.id, meta: q.r });
  }

  // 4. to play, or to rest
  if (plan && plan.rest) list.unshift({ kind: 'rest', title: 'Vous reposer', why: `Rien au programme aujourd’hui, et c’est voulu${plan.next ? ` : ${plan.next.date === addDays(today, 1) ? 'demain' : 'ensuite'}, ${plan.next.title.toLowerCase()}` : ''}. C’est au repos que l’entraînement porte ses fruits.`, minutes: 0 });
  else if (legs.form === 'tired') add({ kind: 'rest', title: 'Ne rien faire', why: 'Sérieusement : une vraie journée de repos est une bonne séance.', minutes: 0 });
  else if (!plan && S.tour && nextStage(S.tour) >= 0) {
    const i = nextStage(S.tour), s = S.tour.stages[i];
    list.unshift({ kind: 'tour', title: `${S.tour.name}, étape ${i + 1}`, why: `${s.name} : la prochaine étape vous attend, et vos adversaires aussi.`, minutes: Math.round(s.time / 60), extra: { tour: true } });
  } else if (!plan) {
    const flat = routes.filter((r) => r.prof && r.distance > 5000).map((r) => ({ r, sec: rideTime(r, ftp * 0.85, bike) })).filter((q) => q.sec > 900 && q.sec < minutes * 60).sort((a, b) => b.sec - a.sec), q = flat[seed % Math.min(flat.length || 1, 5)];
    if (q) add(seed % 2 ? { kind: 'race', title: `Une course sur ${q.r.name}`, why: 'Contre des coureurs virtuels de votre niveau : on se surprend toujours un peu.', minutes: Math.round(q.sec / 60), routeId: q.r.id, extra: { race: true } } : { kind: 'chase', title: `Une échappée sur ${q.r.name}`, why: 'Le peloton part vingt secondes derrière vous. Combien de temps tiendrez-vous ?', minutes: Math.round(q.sec / 60), routeId: q.r.id, extra: { chase: true } });
  }
  return { legs, plan, list: list.slice(0, 4) };
}
