// The sessions a plan is made of, inside (powers in % of the FTP) and outside
// (a duration, a feeling out of 10 and a heart rate). See ftpplan.js and planmake.js.
export const S = (min, power, label) => ({ type: 'steady', duration: Math.round(min * 60), power, unit: '%', label });
export const R = (min, from, to, label) => ({ type: 'ramp', duration: Math.round(min * 60), from, to, unit: '%', label });
export const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)).flat();
export const WARM = () => [R(10, 45, 75, 'Échauffement'), ...rep(3, () => [S(0.5, 105, 'Accélération'), S(1, 55, 'Souple')])];
export const COOL = (min = 8) => R(min, 58, 40, 'Retour au calme');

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
export const efforts = (n, min, power, rest, label) => rep(n, (i) => [S(min, power, `${label} ${i + 1}/${n}`), ...(i < n - 1 ? [S(rest, 50, 'Récupération')] : [])]);
// blocks that cross the threshold: 2 min under it, 1 min over it
export const overs = (n, sets, low, high) => rep(n, (i) => [...rep(sets, () => [S(2, low, `Bloc ${i + 1}/${n} · tenir`), S(1, high, `Bloc ${i + 1}/${n} · relancer`)]), ...(i < n - 1 ? [S(5, 50, 'Récupération')] : [])]);
export const shorts = (sets, n, on) => rep(sets, (i) => [{ type: 'intervals', repeat: n, onDuration: 30, onPower: on, offDuration: 15, offPower: 50, unit: '%', label: `Série ${i + 1}/${sets}` }, ...(i < sets - 1 ? [S(5, 50, 'Récupération')] : [])]);

export const test = () => ({ kind: 'test', name: 'Test 20 min en côte', segments: [...WARM(), S(3, 50, 'Souple'), S(4, 100, 'Ouverture'), S(6, 50, 'Récupération'), { type: 'free', duration: 1200, label: 'TEST : 20 min à fond' }, COOL(10)], text: 'Toujours le même test, sur la même montée, pour comparer ce qui est comparable. Pendant 20 min la puissance est libre : la résistance suit la pente. Partez un peu en dessous de ce que vous croyez tenir, puis accélérez toutes les 5 min. FTP = 95 % de la moyenne. Mêmes conditions à chaque fois : reposé, ventilateur, même heure.' });
export const endu = (min) => ({ kind: 'endu', name: `Endurance ${min} min`, segments: [R(10, 45, 63, 'Échauffement'), S(min - 18, 66, 'Endurance, on peut parler'), COOL()], text: 'Facile du début à la fin : on doit pouvoir parler. C’est elle qui fait encaisser les séances dures.' });
export const vo2 = (n, min, power, rest) => ({ kind: 'vo2', name: `VO2max ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Effort'), COOL()], text: 'Très dur mais régulier. Cadence 90 à 100. Le but est de respirer à fond pendant la fin de chaque effort. Si vous ne finissez pas, baissez de 3 % plutôt que de raccourcir.' });
export const seuil = (n, min, power, rest, cool = 8) => ({ kind: 'seuil', name: `Seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, rest, 'Montée au seuil'), COOL(cool)], text: 'La séance qui fait monter la FTP. Effort dur mais maîtrisé, respiration profonde et régulière, cadence 75 à 85 comme dans un col.' });
export const tempo = (n, min, power) => ({ kind: 'tempo', name: `Sous le seuil ${n} × ${min} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...efforts(n, min, power, 5, 'Rythme de long col'), COOL()], text: 'Juste sous le seuil : beaucoup de temps utile pour une fatigue raisonnable. Cadence 75 à 85, mains en haut du cintre.' });
export const over = (n, sets, low, high) => ({ kind: 'overs', name: `Relances en côte ${n} × ${sets * 3} min`, segments: [...WARM(), S(3, 50, 'Souple'), ...overs(n, sets, low, high), COOL()], text: `2 min à ${low} %, 1 min à ${high} %, sans pause dans le bloc : comme un col où la pente change sans arrêt. Montez en danseuse sur les relances si vous voulez.` });
export const easy = (min) => ({ kind: 'recup', name: `Récupération ${min} min`, segments: [R(8, 40, 55, 'Tout doux'), S(min - 14, 57, 'Jambes légères'), R(6, 55, 40, 'Retour au calme')], text: 'Vraiment facile, sans forcer, cadence 85 à 95. Cette semaine sert à progresser : c’est au repos que le corps s’adapte.' });
export const wake = () => ({ kind: 'recup', name: 'Déblocage', segments: [R(15, 45, 70, 'Échauffement'), ...efforts(4, 1, 112, 3, 'Ouverture'), S(14, 60, 'Souple'), COOL(8)], text: 'Court : réveiller les jambes sans les fatiguer, deux jours avant le test.' });

// Outside: steps { label, time, feel (out of 10), hr (% of the highest heart rate) }
export const step = (label, time, feel, lo, hi) => ({ label, time, feel, hr: [lo, hi] });
export const hours = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`);
export const outside = (kind, name, min, steps, text) => ({ kind, name, text, out: { min, steps } });
export const calm = (min) => outside('endu', `Endurance ${hours(min)}`, min, [step('Du début à la fin', hours(min), '3 à 4', 65, 75), step('Dans les bosses, au plus', 'à chaque côte', '5', 75, 80)], 'Facile : vous devez pouvoir parler sans chercher votre souffle, même en côte. C’est cette sortie qui fait encaisser les séances dures de la semaine.');
export const spin = (min) => outside('recup', `Balade ${hours(min)}`, min, [step('Jambes légères, terrain plat', hours(min), '2', 50, 65)], 'Vraiment tranquille. Si vous hésitez entre rouler et vous reposer, reposez-vous.');
export const long = (h, text) => outside('long', `Sortie longue ${hours(h * 60)}`, h * 60, [step('Première heure, retenez-vous', '1 h', '3', 60, 70), step('Le reste, régulier', hours(h * 60 - 60), '3 à 4', 65, 75), step('Dans les côtes, au plus', 'à chaque côte', '5 à 6', 75, 82)], text);
export const climbs = (kind, name, min, n, each, feel, lo, hi, rest, text) => outside(kind, name, min, [step('Échauffement', '20 à 30 min', '3', 60, 75), step(n > 1 ? `${n} montées` : 'La montée', n > 1 ? `${n} × ${each}` : each, feel, lo, hi), ...(rest ? [step('Entre deux', rest, '2', 55, 70)] : []), step('Le reste de la sortie', 'jusqu’au bout', '3', 65, 75)], text);
