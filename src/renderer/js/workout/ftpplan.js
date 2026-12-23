// The plan « FTP en côte »: eight weeks, four sessions a week, all of them ready
// to ride. Powers in % of the FTP: they follow it when a test changes it.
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
};

// n efforts of so many minutes, with their rests between them
const efforts = (n, min, power, rest, label) => rep(n, (i) => [S(min, power, `${label} ${i + 1}/${n}`), ...(i < n - 1 ? [S(rest, 50, 'Récupération')] : [])]);
// blocks that cross the threshold: 2 min under it, 1 min over it
const overs = (n, sets, low, high) => rep(n, (i) => [...rep(sets, () => [S(2, low, `Bloc ${i + 1}/${n} · tenir`), S(1, high, `Bloc ${i + 1}/${n} · relancer`)]), ...(i < n - 1 ? [S(5, 50, 'Récupération')] : [])]);
const shorts = (sets, n, on) => rep(sets, (i) => [{ type: 'intervals', repeat: n, onDuration: 30, onPower: on, offDuration: 15, offPower: 50, unit: '%', label: `Série ${i + 1}/${sets}` }, ...(i < sets - 1 ? [S(5, 50, 'Récupération')] : [])]);

const test = () => ({ kind: 'test', name: 'Test FTP en rampe', segments: [R(8, 40, 55, 'Échauffement'), { type: 'ramptest', label: 'Rampe' }, R(8, 50, 35, 'Retour au calme')], text: 'La puissance monte de 20 W chaque minute jusqu’à l’épuisement. Restez assis, cadence régulière. Arrivez reposé : c’est ce résultat qui règle toutes les séances suivantes.' });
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
const WEEKS = [
  week('Prise de repères', 'Mesurer la FTP, installer le rythme', { mar: test(), jeu: tempo(3, 12, 90), sam: force(4, 8, 85), dim: endu(75) }),
  week('Construire', 'Passer du temps près du seuil', { mar: seuil(3, 10, 97, 5), jeu: vo2(5, 3, 114, 3), sam: over(3, 3, 93, 104), dim: endu(90) }),
  week('Charger', 'La plus grosse semaine du premier bloc', { mar: seuil(3, 12, 98, 5), jeu: vo2(5, 4, 111, 4), sam: col('Long col 2 × 20 min', efforts(2, 20, 92, 6, 'Le col'), 'Deux longs cols au train. Trouvez la cadence que vous pourriez tenir une heure, buvez toutes les 10 min.'), dim: endu(90) }),
  week('Assimiler', 'Récupérer, puis nouveau test', { mar: easy(45), jeu: wake(), sam: test(), dim: endu(60) }),
  week('Pousser le plafond', 'VO2max, avec la nouvelle FTP', { mar: { ...vo2(1, 1, 1, 1), name: 'VO2max 3 × (10 × 30 s / 15 s)', segments: [...WARM(), S(3, 50, 'Souple'), ...shorts(3, 10, 122), COOL()], text: '30 s fort, 15 s souple, dix fois de suite, puis 5 min de repos. Le souffle reste haut tout au long de la série. Cadence 95 et plus.' }, jeu: seuil(4, 10, 98, 4), sam: over(3, 4, 94, 106), dim: endu(90) }),
  week('Tenir plus longtemps', 'Allonger les efforts au seuil', { mar: vo2(5, 4, 113, 4), jeu: seuil(3, 15, 97, 5), sam: col('Col avec attaques 3 × 12 min', rep(3, (i) => [S(5, 93, `Col ${i + 1}/3 · au train`), S(0.5, 135, 'Attaque !'), S(4, 93, `Col ${i + 1}/3 · au train`), S(0.5, 135, 'Attaque !'), S(2, 97, `Col ${i + 1}/3 · jusqu’au sommet`), ...(i < 2 ? [S(5, 50, 'Descente')] : [])]), 'Au train, avec deux attaques de 30 s par col. L’important est de revenir au rythme après l’attaque, sans s’arrêter.'), dim: endu(105) }),
  week('Semaine clé', 'La plus dure : tout se joue ici', { mar: vo2(6, 4, 113, 4), jeu: seuil(2, 20, 97, 8), sam: col('Le grand col 40 min', [S(30, 92, 'Le grand col · au train'), S(8, 96, 'Le grand col · on accélère'), S(2, 108, 'Dernier kilomètre !')], 'Un seul col de 40 min, de plus en plus fort. La répétition générale : mangez et buvez comme pour un vrai grand col.'), dim: endu(90) }),
  week('Récolter', 'Fraîcheur, puis le test final', { mar: easy(45), jeu: wake(), sam: test(), dim: endu(60) }),
];

export const PLAN = WEEKS.map((w, i) => ({
  title: w.title,
  goal: w.goal,
  sessions: Object.entries(w.days).map(([day, s], k) => ({
    id: `ftp-s${i + 1}-${k + 1}`,
    week: i,
    day: D[day],
    kind: s.kind,
    title: s.name,
    // (its name in the history says which one it was)
    workout: { id: `ftp-s${i + 1}-${k + 1}`, preset: true, name: `Plan FTP S${i + 1}.${k + 1} · ${s.name}`, description: s.text, segments: s.segments },
  })),
}));
export const SESSIONS = PLAN.flatMap((w) => w.sessions);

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
// (the coming Monday, or today when it is one)
export const nextMonday = (key) => (mondayOf(key) === key ? key : addDays(mondayOf(key), 7));
export const dateOf = (start, s) => addDays(start, s.week * 7 + s.day);

// Which sessions are done: those ticked by hand, and those found in the history
// (ridden for most of their length, since the plan began or the week before).
export function doneOf(plan, rides, ftp) {
  const done = {}, from = addDays(plan.start, -7);
  for (const s of SESSIONS) {
    const long = s.kind === 'test' ? 600 : workoutStats(s.workout, ftp).total * 0.7;
    const r = rides.find((x) => x.workout === s.workout.name && x.duration >= long && dayKey(new Date(x.createdAt)) >= from);
    if (r) done[s.id] = { ride: r.id };
  }
  for (const [id, v] of Object.entries(plan.marks || {})) {
    if (v) done[id] = done[id] || {};
    else delete done[id];
  }
  return done;
}
