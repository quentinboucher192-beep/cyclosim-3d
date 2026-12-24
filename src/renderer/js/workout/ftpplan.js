// The plan: first the long ride (its date decides of the first four weeks and of
// the one of rest), then seven weeks for the FTP on climbs. All the sessions are
// The week is ridden here, on the trainer: powers in % of the FTP, which follow it
// when a test changes it. The same test comes back all along: 20 minutes flat out,
// on the same climb. The weekend is ridden outside, without a power meter: those
// sessions have a duration, a feeling out of 10 and a heart rate, but no workout.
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
const endu = (min) => ({ kind: 'endu', name: `Endurance ${min} min`, segments: [R(10, 45, 63, 'Échauffement'), S(min - 18, 66, 'Endurance, on peut parler'), COOL()], text: 'Facile du début à la fin : on doit pouvoir parler. C’est elle qui fait encaisser les séances dures.' });
const vo2 = (n, min, power, rest) => ({ kind: 'vo2', name: `VO2max ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Effort'), COOL()], text: 'Très dur mais régulier. Cadence 90 à 100. Le but est de respirer à fond pendant la fin de chaque effort. Si vous ne finissez pas, baissez de 3 % plutôt que de raccourcir.' });
const seuil = (n, min, power, rest, cool = 8) => ({ kind: 'seuil', name: `Seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Montée au seuil'), COOL(cool)], text: 'La séance qui fait monter la FTP. Effort dur mais maîtrisé, respiration profonde et régulière, cadence 75 à 85 comme dans un col.' });
const tempo = (n, min, power) => ({ kind: 'tempo', name: `Sous le seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, 5, 'Rythme de long col'), COOL()], text: 'Juste sous le seuil : beaucoup de temps utile pour une fatigue raisonnable. Cadence 75 à 85, mains en haut du cintre.' });
const over = (n, sets, low, high) => ({ kind: 'overs', name: `Relances en côte ${n} × ${sets * 3} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...overs(n, sets, low, high), COOL()], text: `2 min à ${low} %, 1 min à ${high} %, sans pause dans le bloc : comme un col où la pente change sans arrêt. Montez en danseuse sur les relances si vous voulez.` });
const easy = (min) => ({ kind: 'recup', name: `Récupération ${min} min`, segments: [R(8, 40, 55, 'Tout doux'), S(min - 14, 57, 'Jambes légères'), R(6, 55, 40, 'Retour au calme')], text: 'Vraiment facile, sans forcer, cadence 85 à 95. Cette semaine sert à progresser : c’est au repos que le corps s’adapte.' });
const wake = () => ({ kind: 'recup', name: 'Déblocage', segments: [R(15, 45, 70, 'Échauffement'), ...efforts(4, 1, 112, 3, 'Ouverture'), S(14, 60, 'Souple'), COOL(8)], text: 'Court : réveiller les jambes sans les fatiguer, deux jours avant le test.' });

// Outside: steps { label, time, feel (out of 10), hr (% of the highest heart rate) }
const step = (label, time, feel, lo, hi) => ({ label, time, feel, hr: [lo, hi] });
const hours = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`);
const outside = (kind, name, min, steps, text) => ({ kind, name, text, out: { min, steps } });
const calm = (min) => outside('endu', `Endurance ${hours(min)}`, min, [step('Du début à la fin', hours(min), '3 à 4', 65, 75), step('Dans les bosses, au plus', 'à chaque côte', '5', 75, 80)], 'Facile : vous devez pouvoir parler sans chercher votre souffle, même en côte. C’est cette sortie qui fait encaisser les séances dures de la semaine.');
const spin = (min) => outside('recup', `Balade ${hours(min)}`, min, [step('Jambes légères, terrain plat', hours(min), '2', 50, 65)], 'Vraiment tranquille. Si vous hésitez entre rouler et vous reposer, reposez-vous.');
const long = (h, text) => outside('long', `Sortie longue ${h} h`, h * 60, [step('Première heure, retenez-vous', '1 h', '3', 60, 70), step('Le reste, régulier', hours(h * 60 - 60), '3 à 4', 65, 75), step('Dans les côtes, au plus', 'à chaque côte', '5 à 6', 75, 82)], text);
const climbs = (kind, name, min, n, each, feel, lo, hi, rest, text) => outside(kind, name, min, [step('Échauffement', '20 à 30 min', '3', 60, 75), step(n > 1 ? `${n} montées` : 'La montée', n > 1 ? `${n} × ${each}` : each, feel, lo, hi), ...(rest ? [step('Entre deux', rest, '2', 55, 70)] : []), step('Le reste de la sortie', 'jusqu’au bout', '3', 65, 75)], text);

const D = { mar: 1, mer: 2, jeu: 3, ven: 4, sam: 5, dim: 6 };
const week = (title, goal, days) => ({ title, goal, days });
const vo2short = { ...vo2(1, 1, 1, 1), name: 'VO2max 3 × (10 × 30 s / 15 s)', segments: [...WARM(), S(3, 50, 'Souple'), ...shorts(3, 10, 122), COOL()], text: '30 s fort, 15 s souple, dix fois de suite, puis 5 min de repos. Le souffle reste haut tout au long de la série. Cadence 95 et plus.' };
const EAT = 'Mangez dès la première demi-heure : 60 à 90 g de glucides par heure, et un bidon par heure.';
export const GOAL_WEEK = 3; // (the one of the long ride)
const FRESH = {
  mar: { ...seuil(3, 5, 95, 4, 10), name: 'Rappel 3 × 5 min', text: 'Court, juste pour garder le rythme. La forme est déjà là : on ne gagne plus rien à forcer cette semaine.' },
  jeu: { ...wake(), text: 'Court : réveiller les jambes. À partir d’aujourd’hui, mangez plus de glucides et dormez le plus possible.' },
};
// Every session here takes 50 to 75 minutes; Sundays 2 h to 2 h 30, less only to
// recover. Six sessions a week, then five: two big rides outside, two hard sessions here,
// and easy ones between them. Lighter around the long ride only.
const WEEKS = [
  week('Départ', 'Premier gros week-end', { jeu: endu(60), sam: long(3, `Première étape vers le grand jour. ${EAT}`), dim: calm(120) }),
  week('Volume', 'Le premier test, puis la plus longue sortie', { mar: test(), mer: easy(50), jeu: tempo(3, 12, 90), ven: easy(50), sam: long(5, `La sortie la plus importante de la préparation : même vélo, même selle, même nourriture que le jour J. ${EAT}`), dim: calm(150) }),
  week('Dernière longue', 'Garder du rythme, puis lever le pied', { mar: seuil(3, 10, 97, 5), mer: endu(60), jeu: endu(60), sam: long(4, `Répétition générale : tenue, sacoches, éclairage, ravitaillement. Finissez avec de la réserve. ${EAT}`), dim: calm(120) }),
  week('Le grand jour', 'Fraîcheur avant tout', FRESH),
  week('Récupérer', 'Laisser le corps encaisser', { jeu: easy(50), sam: spin(90), dim: calm(90) }),
  week('Nouveau départ', 'Le test qui règle la suite', { mar: wake(), mer: easy(50), jeu: test(), sam: climbs('tempo', 'Force en côte 4 × 8 min', 150, 4, '8 min', '6 à 7', 75, 85, 'la descente', 'Gros braquet, assis, cadence 55 à 65, buste immobile. On pousse longtemps sans être essoufflé. Arrêtez la basse cadence si un genou fait mal.'), dim: calm(150) }),
  week('Construire', 'Passer du temps près du seuil', { mar: seuil(3, 12, 97, 5), mer: endu(60), jeu: over(3, 3, 93, 104), ven: easy(50), sam: climbs('col', 'Côtes 5 × 5 min', 150, 5, '5 min', '8', 85, 92, 'la descente', 'Une côte régulière de 5 min environ, ou plusieurs qui se suivent. Partez en dedans : la dernière montée doit être aussi rapide que la première. Chronométrez-les, c’est votre repère sans capteur.'), dim: calm(150) }),
  week('Charger', 'Des cols longs au train', { mar: vo2(5, 4, 111, 4), mer: endu(60), jeu: seuil(3, 15, 97, 4, 4), sam: climbs('col', 'Longues montées 2 × 20 min', 180, 2, '20 min', '7', 80, 87, 'la descente', 'Deux longues montées au train, ou des côtes enchaînées. Trouvez la cadence que vous pourriez tenir une heure : on peut dire quelques mots, pas une phrase.'), dim: calm(150) }),
  week('Assimiler et mesurer', 'Des séances faciles, et le test', { mar: wake(), mer: easy(50), jeu: test(), ven: easy(50), sam: climbs('tempo', 'Vallonné 3 × 12 min', 150, 3, '12 min', '6 à 7', 78, 85, '5 min', 'Un parcours vallonné, soutenu mais jamais dur : on doit finir en ayant envie d’en faire plus.'), dim: calm(150) }),
  week('Pousser le plafond', 'VO2max, avec la nouvelle FTP', { mar: vo2short, mer: endu(60), jeu: seuil(4, 10, 98, 4, 5), sam: climbs('col', 'Côtes avec attaques 3 × 12 min', 165, 3, '12 min', '7, attaques à 9', 80, 92, 'la descente', 'Au train, avec deux attaques de 30 s par montée. L’important est de revenir au rythme après l’attaque, sans s’arrêter.'), dim: calm(150) }),
  week('Semaine clé', 'La plus dure : tout se joue ici', { mar: vo2(6, 4, 113, 4), mer: endu(60), jeu: seuil(2, 20, 97, 8), ven: easy(50), sam: climbs('col', 'Le grand col 40 min', 210, 1, '40 min', '7, puis 8 à la fin', 80, 90, '', 'Votre plus longue montée, de plus en plus fort. Sans col près de chez vous, enchaînez des côtes pour cumuler 40 min. Mangez et buvez comme pour un vrai grand col.'), dim: calm(150) }),
  week('Récolter', 'Fraîcheur, puis le test final', { mar: wake(), mer: easy(50), jeu: test(), sam: calm(120), dim: calm(120) }),
];

// The long ride can wait for a better wind: one week, or two. What comes before
// it does not change until the day itself, so that it can be put off the evening
// before. A week that is added keeps the legs fresh, and the first one opens on a
// test (four days before the ride at the closest: 20 minutes do not tire so long).
export const WAITS = 2;
const WAITING = ['On attend le vent', 'On attend encore'];
const KEEP = { sam: long(3, `Garder l’habitude des longues heures, sans se fatiguer. ${EAT}`), dim: calm(90) };
const plans = [];
// { weeks: [{ title, goal, label, sessions }], sessions, tests }, the ride put off by `wait` weeks
export function planOf({ wait = 0 }) {
  if (plans[wait]) return plans[wait];
  const last = WEEKS[GOAL_WEEK], list = WEEKS.map((w, i) => ({ ...w, tag: `${i + 1}`, label: `Semaine ${i + 1}` }));
  const turns = Array.from({ length: wait + 1 }, (_, k) => {
    const more = ['', ' bis', ' ter'][k], days = k === 1 ? { ...FRESH, mar: test() } : FRESH;
    const w = k < wait ? { title: WAITING[k], goal: 'Rester frais', days: { ...days, ...KEEP } } : { ...last, days };
    return { ...w, tag: `${GOAL_WEEK + 1}${['', 'b', 't'][k]}`, label: `Semaine ${GOAL_WEEK + 1}${more}` };
  });
  list.splice(GOAL_WEEK, 1, ...turns);
  let tests = 0;
  const weeks = list.map((w, i) => ({
    title: w.title,
    goal: w.goal,
    label: w.label,
    sessions: Object.entries(w.days).map(([day, s], k) => ({
      id: `p4-s${w.tag}-${day}`,
      week: i,
      day: D[day],
      kind: s.kind,
      title: s.name + (s.kind === 'test' ? ` n° ${++tests}` : ''),
      text: s.text,
      out: s.out || null,
      // (its name in the history says which one it was)
      code: `Plan S${w.tag}.${k + 1} · `,
      workout: s.out ? null : { id: `p4-s${w.tag}-${day}`, preset: true, name: `Plan S${w.tag}.${k + 1} · ${s.name}`, description: s.text, segments: s.segments },
    })),
  }));
  const sessions = weeks.flatMap((w) => w.sessions);
  return (plans[wait] = { weeks, sessions, tests: sessions.filter((s) => s.kind === 'test') });
}

// A session changed by what was ridden before it (planadapt.js), in place
function put(s, by) {
  s.kind = by.kind;
  s.title = by.name;
  s.text = by.text;
  s.out = by.out || null;
  s.workout = by.out ? null : { ...s.workout, name: s.code + by.name, description: by.text, segments: by.segments };
}
export function easier(s, level) {
  if (!s.out) return put(s, level > 1 ? easy(50) : endu(60));
  if (s.kind === 'long') return put(s, long(Math.max(2, s.out.min / 60 - 1), s.text));
  return put(s, level > 1 ? spin(60) : calm(90));
}
export const longer = (s, min) => put(s, long(min / 60, s.text));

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

// Which sessions are done: { ride } found in the history (ridden for most of
// their length, in their form or an easier one), { sent } from a file of the
// rider, or ticked by hand ({}).
export function doneOf(plan, rides, ftp) {
  const done = {}, from = addDays(startOf(plan.event), -7);
  for (const s of planOf(plan).sessions) {
    if (s.out) continue;
    const long = workoutStats(s.workout, ftp).total * (s.kind === 'test' ? 0.8 : 0.7);
    const r = rides.find((x) => x.workout && (x.workout === s.workout.name ? x.duration >= long : s.kind !== 'test' && x.workout.startsWith(s.code) && x.duration >= 1700) && dayKey(new Date(x.createdAt)) >= from);
    if (r) done[s.id] = { ride: r };
  }
  const day = rides.find((x) => x.distance >= plan.km * 900 && Math.abs(new Date(x.createdAt) - fromKey(rideDay(plan))) < 2 * 864e5);
  if (day) done.event = { ride: day };
  for (const r of plan.sent || []) if (r.for) done[r.for] = { sent: r, ...(r.ride && rides.some((x) => x.id === r.ride) ? { ride: rides.find((x) => x.id === r.ride) } : {}) };
  for (const [id, v] of Object.entries(plan.marks || {})) {
    if (v) done[id] = done[id] || {};
    else delete done[id];
  }
  return done;
}

// The evolution: the best 20 minutes of the six weeks before the first test (what
// the rider starts from), then each test. { title, date, w, ftp, session }
export function evolution(TESTS, rides, done) {
  const w20 = (r) => (r && r.curve && r.curve[1200]) || 0, first = done[TESTS[0].id];
  const limit = first && first.ride ? dayKey(new Date(first.ride.createdAt)) : TESTS[0].date;
  let before = null;
  for (const r of rides) {
    const d = dayKey(new Date(r.createdAt));
    if (d < limit && d >= addDays(limit, -42) && !TESTS.some((s) => s.workout.name === r.workout) && w20(r) > w20(before)) before = r;
  }
  const point = (r) => ({ date: dayKey(new Date(r.createdAt)), w: w20(r), ftp: Math.round(w20(r) * 0.95), kg: r.weightKg });
  return [{ title: 'Avant le plan', ...(before ? point(before) : {}) }, ...TESTS.map((s, i) => {
    const r = done[s.id] && done[s.id].ride;
    return { title: `Test ${i + 1}`, date: s.date, session: s, passed: !!done[s.id], ...(w20(r) ? point(r) : {}) };
  })];
}
