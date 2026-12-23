// The plan: first the long ride (its date decides of the first four weeks and of
// the one of rest), then seven weeks for the FTP on climbs. All the sessions are
// ready to ride. Powers in % of the FTP: they follow it when a test changes it.
// The same test comes back all along: 20 minutes flat out, on the same climb.
import { workoutStats } from './workout.js';

const S = (min, power, label) => ({ type: 'steady', duration: Math.round(min * 60), power, unit: '%', label });
const R = (min, from, to, label) => ({ type: 'ramp', duration: Math.round(min * 60), from, to, unit: '%', label });
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
const WARM = () => [R(10, 45, 75, 'Échauffement'), ...rep(3, () => [S(0.5, 105, 'Accélération'), S(1, 55, 'Souple')])];
const COOL = (min = 8) => R(min, 58, 40, 'Retour au calme');

export const KINDS = {
  test: { name: 'Test', color: '#a855f7' },
  tempo: { name: 'Sous le seuil', color: '#22c55e' },
  seuil: { name: 'Seuil', color: '#eab308' },
  overs: { name: 'Autour du seuil', color: '#f59e0b' },
  vo2: { name: 'VO2max', color: '#ef4444' },
  col: { name: 'Col', color: '#ff6a2b' },
  endu: { name: 'Endurance', color: '#3b82f6' },
  recup: { name: 'Léger', color: '#8a94a6' },
  long: { name: 'Sortie longue', color: '#22d3ee' },
  event: { name: 'Objectif', color: '#ff6a2b' },
};

// n efforts of so many minutes, with their rests between them
const efforts = (n, min, power, rest, label) => rep(n, (i) => [S(min, power, `${label} ${i + 1}/${n}`), ...(i < n - 1 ? [S(rest, 50, 'Récupération')] : [])]);
// blocks that cross the threshold: 2 min under it, 1 min over it
const overs = (n, sets, low, high) => rep(n, (i) => [...rep(sets, () => [S(2, low, `Bloc ${i + 1}/${n} · tenir`), S(1, high, `Bloc ${i + 1}/${n} · relancer`)]), ...(i < n - 1 ? [S(5, 50, 'Récupération')] : [])]);
const shorts = (sets, n, on) => rep(sets, (i) => [{ type: 'intervals', repeat: n, onDuration: 30, onPower: on, offDuration: 15, offPower: 50, unit: '%', label: `Série ${i + 1}/${sets}` }, ...(i < sets - 1 ? [S(5, 50, 'Récupération')] : [])]);

const test = () => ({ kind: 'test', name: 'Test 20 min en côte', segments: [...WARM(), S(3, 50, 'Souple'), S(4, 100, 'Ouverture'), S(6, 50, 'Récupération'), { type: 'free', duration: 1200, label: 'TEST : 20 min à fond' }, COOL(10)], text: 'Toujours le même test, sur la même montée, pour comparer ce qui est comparable. Pendant 20 min la puissance est libre : la résistance suit la pente. Partez un peu en dessous de ce que vous croyez tenir, puis accélérez toutes les 5 min. FTP = 95 % de la moyenne. Mêmes conditions à chaque fois : reposé, ventilateur, même heure.' });
const long = (h, power, text) => ({ kind: 'long', name: `Sortie longue ${String(h).replace('.', ',')} h`, segments: [R(15, 45, power, 'Échauffement'), ...rep(Math.round(h * 2 - 1), (i) => [S(25, power, `Endurance · ${i % 2 ? 'mangez et buvez' : 'on peut parler'}`), S(5, 52, 'Relâchez, changez de position')]), R(15, power, 42, 'Retour au calme')], text });
const endu = (min) => ({ kind: 'endu', name: `Endurance ${min} min`, segments: [R(10, 45, 63, 'Échauffement'), S(min - 18, 66, 'Endurance, on peut parler'), COOL()], text: 'Facile du début à la fin : on doit pouvoir parler. C’est elle qui fait encaisser les séances dures. Une sortie dehors de même durée la remplace très bien.' });
const vo2 = (n, min, power, rest) => ({ kind: 'vo2', name: `VO2max ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Effort'), COOL()], text: 'Très dur mais régulier. Cadence 90 à 100. Le but est de respirer à fond pendant la fin de chaque effort. Si vous ne finissez pas, baissez de 3 % plutôt que de raccourcir.' });
const seuil = (n, min, power, rest) => ({ kind: 'seuil', name: `Seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Montée au seuil'), COOL()], text: 'La séance qui fait monter la FTP. Effort dur mais maîtrisé, respiration profonde et régulière, cadence 75 à 85 comme dans un col.' });
const force = (n, min, power) => ({ kind: 'tempo', name: `Force en côte ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, 4, 'Assis, cadence 55 à 65'), COOL()], text: 'Gros braquet, cadence 55 à 65, assis, buste immobile. On pousse longtemps sans être essoufflé. Arrêtez la basse cadence si un genou fait mal.' });
const tempo = (n, min, power) => ({ kind: 'tempo', name: `Sous le seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, 5, 'Rythme de long col'), COOL()], text: 'Juste sous le seuil : beaucoup de temps utile pour une fatigue raisonnable. Cadence 75 à 85, mains en haut du cintre.' });
const over = (n, sets, low, high) => ({ kind: 'overs', name: `Relances en côte ${n} × ${sets * 3} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...overs(n, sets, low, high), COOL()], text: `2 min à ${low} %, 1 min à ${high} %, sans pause dans le bloc : comme un col où la pente change sans arrêt. Montez en danseuse sur les relances si vous voulez.` });
const col = (name, segments, text) => ({ kind: 'col', name, segments: [...WARM(), S(3, 50, 'Souple'), ...segments, COOL()], text });
const easy = (min) => ({ kind: 'recup', name: `Récupération ${min} min`, segments: [R(8, 40, 55, 'Tout doux'), S(min - 14, 57, 'Jambes légères'), R(6, 55, 40, 'Retour au calme')], text: 'Vraiment facile, sans forcer, cadence 85 à 95. Cette semaine sert à progresser : c’est au repos que le corps s’adapte.' });
const wake = () => ({ kind: 'recup', name: 'Déblocage', segments: [R(12, 45, 70, 'Échauffement'), ...efforts(4, 1, 112, 3, 'Ouverture'), S(5, 60, 'Souple'), COOL(6)], text: 'Court : réveiller les jambes sans les fatiguer, deux jours avant le test.' });

const D = { mar: 1, jeu: 3, sam: 5, dim: 6 };
const week = (title, goal, days) => ({ title, goal, days });
const vo2short = { ...vo2(1, 1, 1, 1), name: 'VO2max 3 × (10 × 30 s / 15 s)', segments: [...WARM(), S(3, 50, 'Souple'), ...shorts(3, 10, 122), COOL()], text: '30 s fort, 15 s souple, dix fois de suite, puis 5 min de repos. Le souffle reste haut tout au long de la série. Cadence 95 et plus.' };
const EAT = 'Dehors de préférence. Mangez dès la première demi-heure : 60 à 90 g de glucides par heure, et un bidon par heure.';
export const GOAL_WEEK = 3; // (the one of the long ride)
const WEEKS = [
  week('Départ', 'Premier test, première sortie longue', { jeu: endu(60), sam: test(), dim: long(3, 63, `Première étape vers le grand jour. ${EAT}`) }),
  week('Volume', 'La plus grosse semaine avant le grand jour', { mar: tempo(3, 12, 90), jeu: endu(75), sam: long(5, 63, `La sortie la plus importante de la préparation : même vélo, même selle, même nourriture que le jour J. ${EAT}`), dim: endu(90) }),
  week('Dernière longue', 'Garder du rythme, puis lever le pied', { mar: seuil(3, 10, 97, 5), jeu: endu(75), sam: long(4, 64, `Répétition générale : tenue, sacoches, éclairage, ravitaillement. Finissez avec de la réserve. ${EAT}`), dim: easy(45) }),
  week('Le grand jour', 'Fraîcheur avant tout', { mar: { ...seuil(3, 5, 95, 4), name: 'Rappel 3 × 5 min', text: 'Court, juste pour garder le rythme. La forme est déjà là : on ne gagne plus rien à forcer cette semaine.' }, jeu: { ...wake(), text: 'Court : réveiller les jambes. À partir d’aujourd’hui, mangez plus de glucides et dormez le plus possible.' } }),
  week('Récupérer', 'Laisser le corps encaisser', { jeu: easy(45), sam: easy(45), dim: endu(60) }),
  week('Nouveau départ', 'Le test qui règle la suite', { mar: wake(), jeu: test(), sam: force(4, 8, 85), dim: endu(90) }),
  week('Construire', 'Passer du temps près du seuil', { mar: seuil(3, 12, 97, 5), jeu: vo2(5, 3, 114, 3), sam: over(3, 3, 93, 104), dim: endu(90) }),
  week('Charger', 'Des cols longs au train', { mar: vo2(5, 4, 111, 4), jeu: seuil(3, 15, 97, 5), sam: col('Long col 2 × 20 min', efforts(2, 20, 92, 6, 'Le col'), 'Deux longs cols au train. Trouvez la cadence que vous pourriez tenir une heure, buvez toutes les 10 min.'), dim: endu(105) }),
  week('Assimiler et mesurer', 'Moins de volume, puis le test', { mar: wake(), jeu: test(), sam: tempo(3, 12, 90), dim: endu(90) }),
  week('Pousser le plafond', 'VO2max, avec la nouvelle FTP', { mar: vo2short, jeu: seuil(4, 10, 98, 4), sam: col('Col avec attaques 3 × 12 min', rep(3, (i) => [S(5, 93, `Col ${i + 1}/3 · au train`), S(0.5, 135, 'Attaque !'), S(4, 93, `Col ${i + 1}/3 · au train`), S(0.5, 135, 'Attaque !'), S(2, 97, `Col ${i + 1}/3 · jusqu’au sommet`), ...(i < 2 ? [S(5, 50, 'Descente')] : [])]), 'Au train, avec deux attaques de 30 s par col. L’important est de revenir au rythme après l’attaque, sans s’arrêter.'), dim: endu(90) }),
  week('Semaine clé', 'La plus dure : tout se joue ici', { mar: vo2(6, 4, 113, 4), jeu: seuil(2, 20, 97, 8), sam: col('Le grand col 40 min', [S(30, 92, 'Le grand col · au train'), S(8, 96, 'Le grand col · on accélère'), S(2, 108, 'Dernier kilomètre !')], 'Un seul col de 40 min, de plus en plus fort. Mangez et buvez comme pour un vrai grand col.'), dim: endu(90) }),
  week('Récolter', 'Fraîcheur, puis le test final', { mar: wake(), jeu: test(), sam: easy(45), dim: endu(60) }),
];

// The long ride can wait for a better wind: one week, or two. What comes before
// it does not change until the day itself, so that it can be put off the evening
// before; the week that is added keeps the legs fresh, with a test the first time.
export const WAITS = 2;
const WAITING = [
  { title: 'On attend le vent', goal: 'Rester frais, et mesurer', days: { sam: test(), dim: long(3, 63, `Garder l’habitude des longues heures, sans se fatiguer. ${EAT}`) } },
  { title: 'On attend encore', goal: 'Rester frais', days: { sam: tempo(3, 12, 90), dim: long(3, 63, `Garder l’habitude des longues heures, sans se fatiguer. ${EAT}`) } },
];
const plans = [];
// { weeks: [{ title, goal, label, sessions }], sessions, tests }, the ride put off by `wait` weeks
export function planOf({ wait = 0 }) {
  if (plans[wait]) return plans[wait];
  const last = WEEKS[GOAL_WEEK], list = WEEKS.map((w, i) => ({ ...w, tag: `${i + 1}`, label: `Semaine ${i + 1}` }));
  const turns = Array.from({ length: wait + 1 }, (_, k) => {
    const more = ['', ' bis', ' ter'][k], w = k < wait ? { ...WAITING[k], days: { ...last.days, ...WAITING[k].days } } : last;
    return { ...w, tag: `${GOAL_WEEK + 1}${['', 'b', 't'][k]}`, label: `Semaine ${GOAL_WEEK + 1}${more}` };
  });
  list.splice(GOAL_WEEK, 1, ...turns);
  let tests = 0;
  const weeks = list.map((w, i) => ({
    title: w.title,
    goal: w.goal,
    label: w.label,
    sessions: Object.entries(w.days).map(([day, s], k) => ({
      id: `p2-s${w.tag}-${k + 1}`,
      week: i,
      day: D[day],
      kind: s.kind,
      title: s.name + (s.kind === 'test' ? ` n° ${++tests}` : ''),
      // (its name in the history says which one it was)
      workout: { id: `p2-s${w.tag}-${k + 1}`, preset: true, name: `Plan S${w.tag}.${k + 1} · ${s.name}`, description: s.text, segments: s.segments },
    })),
  }));
  const sessions = weeks.flatMap((w) => w.sessions);
  return (plans[wait] = { weeks, sessions, tests: sessions.filter((s) => s.kind === 'test') });
}

// ------------------------------------------------------------------ dates ---
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10), 12);
export const addDays = (key, n) => {
  const d = fromKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};
export const mondayOf = (key) => addDays(key, -((fromKey(key).getDay() + 6) % 7));
// The Monday the plan starts: three weeks before the one of the long ride (a
// ride early in a week counts with the week before, that of the rest)
export const startOf = (event) => addDays(mondayOf(addDays(event, -3)), -7 * GOAL_WEEK);
// The date proposed first: mid-January 2027, then a Saturday in four weeks.
export const firstEvent = (today) => (today <= '2027-01-09' ? '2027-01-16' : addDays(mondayOf(today), 26));
// The day of the ride: the first possible date (plan.event), or one put off
export const rideDay = (plan) => addDays(plan.event, 7 * (plan.wait || 0));
export const dateOf = (event, s) => addDays(startOf(event), s.week * 7 + s.day);

// Which sessions are done: those ticked by hand, and those found in the history
// (ridden for most of their length, since the plan began or the week before).
export function doneOf(plan, rides, ftp) {
  const done = {}, from = addDays(startOf(plan.event), -7);
  for (const s of planOf(plan).sessions) {
    const long = workoutStats(s.workout, ftp).total * (s.kind === 'test' ? 0.8 : 0.7);
    const r = rides.find((x) => x.workout === s.workout.name && x.duration >= long && dayKey(new Date(x.createdAt)) >= from);
    if (r) done[s.id] = { ride: r };
  }
  const day = rides.find((x) => x.distance >= plan.km * 900 && Math.abs(new Date(x.createdAt) - fromKey(rideDay(plan))) < 2 * 864e5);
  if (day) done.event = { ride: day };
  for (const [id, v] of Object.entries(plan.marks || {})) {
    if (v) done[id] = done[id] || {};
    else delete done[id];
  }
  return done;
}

// The evolution: the best 20 minutes of the six weeks before the first test (what
// the rider starts from), then each test. { title, date, w, ftp, session }
export function evolution(plan, rides, done) {
  const TESTS = planOf(plan).tests;
  const w20 = (r) => (r && r.curve && r.curve[1200]) || 0, begin = dateOf(plan.event, TESTS[0]), first = done[TESTS[0].id];
  const limit = first && first.ride ? dayKey(new Date(first.ride.createdAt)) : begin;
  let before = null;
  for (const r of rides) {
    const d = dayKey(new Date(r.createdAt));
    if (d < limit && d >= addDays(limit, -42) && !TESTS.some((s) => s.workout.name === r.workout) && w20(r) > w20(before)) before = r;
  }
  const point = (r) => ({ date: dayKey(new Date(r.createdAt)), w: w20(r), ftp: Math.round(w20(r) * 0.95), kg: r.weightKg });
  return [{ title: 'Avant le plan', ...(before ? point(before) : {}) }, ...TESTS.map((s, i) => {
    const r = done[s.id] && done[s.id].ride;
    return { title: `Test ${i + 1}`, date: dateOf(plan.event, s), session: s, passed: !!done[s.id], ...(w20(r) ? point(r) : {}) };
  })];
}
